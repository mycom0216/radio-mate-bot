// ==============================================================================
// chat-room.mjs : 청취자 대화방 (웹 링크로 들어오는 방송별 간이 채팅방)
// ==============================================================================
// DJ가 "대화방 링크"를 열면(enable) 링크 토큰을 아는 사람은 로그인 없이 이름만 정해 메시지를 보낼 수 있고, DJ도 같은 방에서 말합니다.
// 방 상태: r.chat = {enabled, token(43자 base64url), messages:[{id,actor(해시),text,name,role:'dj'|'guest',time}]}
// 규칙
//   - 메시지 1~400자, 표시 이름 1~30자, 메시지 id 는 36자 UUID 형식(중복 전송 방지에 사용)
//   - 같은 사람(actor)은 2초 간격 (429), 방송에서 금지한 단어(settings.bannedWords) 포함 시 거부
//   - 메시지는 7일 보관, 최대 100개, 같은 id 재전송은 중복으로 보고 "ok + duplicate" 만 돌려줌(멱등)
//   - actor(보낸 사람 식별)는 방+actor 문자열을 sha256 으로 해시해 저장 -> 원본 식별자 노출 방지
//   - 링크 토큰은 32바이트 난수. rotate 하면 이전 링크가 무효화됩니다.
// 오류는 status 가 붙은 Error(404 방/링크 없음, 429 너무 빠름, 400 입력 오류).
// 호출 위치: server.mjs 의 대화방 API (store: 방 데이터 저장소, transaction 은 원자적 읽기-수정-쓰기).
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {activeDjStatus} from './dj-status.mjs';
// status 가 붙은 Error 생성 도우미(기본 400).
const error=(text,status=400)=>Object.assign(Error(text),{status});
// 대화방 기능 묶음. store = 방 저장소(load/transaction/ids), now = 현재 시각 함수(테스트에서 교체), rates = 사용자별 마지막 전송 시각(메모리, 최대 5000개).
export class RoomChat{
 constructor(store,{now=Date.now}={}){this.store=store;this.now=now;this.rates=new Map();}
 // 방 데이터에서 대화방 상태를 읽음(없으면 기본값: 꺼짐, 토큰 없음, 메시지 없음).
 state(room){return room.chat||{enabled:false,token:'',messages:[]};}
 // 대화방 조회: 이름, 켜짐 여부, DJ 상태(자리비움 등), 최근 7일 중 마지막 100개 메시지. 방이 없으면 404.
 list(room){const r=this.store.load(room);if(!r)throw error('방송이 없습니다.',404);const chat=this.state(r);return {name:r.name,enabled:chat.enabled,djStatus:activeDjStatus(r,this.now()),messages:chat.messages.filter(x=>x.time>this.now()-7*86400000).slice(-100)};}
 // 링크 관리. action: enable(켜기, 토큰 없으면 생성) / disable(끄기, 토큰 유지) / rotate(새 토큰으로 교체하며 켬). 현재 토큰을 반환.
 link(room,action){let token;this.store.transaction(room,r=>{r.chat=this.state(r);if(!['enable','disable','rotate'].includes(action))throw error('잘못된 채팅 설정입니다.');if(action!=='disable'&&(!r.chat.token||action==='rotate'))r.chat.token=randomBytes(32).toString('base64url');r.chat.enabled=action!=='disable';token=r.chat.token;});return token;}
 // 토큰으로 방 id 찾기. 형식(43자)이 틀리거나 켜진 방 중 일치하는 것이 없으면 404 (닫힘/만료 구분 없이 같은 문구 - 정보 노출 최소화).
 // 모든 방을 순회하므로 방 수가 많아지면 비용이 커지는 점에 유의.
 resolve(token){if(!/^[A-Za-z0-9_-]{43}$/.test(token))throw error('채팅방 링크가 만료되었거나 닫혔습니다.',404);for(const id of this.store.ids()){const c=this.store.load(id).chat;if(c?.enabled&&c.token===token)return id;}throw error('채팅방 링크가 만료되었거나 닫혔습니다.',404);}
 // 메시지 전송. actor 가 "dj" 면 닫힌 방에도 보낼 수 있고 이름이 "DJ"로 고정, 그 외는 게스트.
 // 순서: 입력 검증 -> (트랜잭션) 닫힘 검사 -> 같은 id 중복이면 성공 처리 -> 2초 제한(429) -> 금지어 -> 저장.
 // 전송 시각 기록(rates)은 트랜잭션이 성공한 뒤에만(중복 요청은 제한 시간에 포함 안 함).
 send(room,{text,name,id},actor){
  if(typeof text!=='string'||!text.trim()||[...text].length>400)throw error('메시지는 1~400자로 입력해주세요.');
  if(typeof id!=='string'||!/^[a-f0-9-]{36}$/.test(id))throw error('메시지 ID를 확인해주세요.');
  if(typeof name!=='string'||!name.trim()||[...name].length>30)throw error('표시 이름은 1~30자로 입력해주세요.');
  const key=createHash('sha256').update(room+'|'+actor).digest('hex'),now=this.now();let result;
  this.store.transaction(room,r=>{r.chat=this.state(r);if(actor!=='dj'&&!r.chat.enabled)throw error('닫힌 채팅방입니다.',404);
   if(r.chat.messages.some(m=>m.id===id&&m.actor===key)){result={ok:true,duplicate:true};return;}
   if(now-(this.rates.get(key)??-Infinity)<2000)throw error('2초 뒤에 다시 보내주세요.',429);
   const banned=r.settings.bannedWords||[];if(banned.some(word=>word&&text.includes(word)))throw error('방송에서 제한한 단어가 포함되어 있습니다.');
   r.chat.messages=r.chat.messages.filter(m=>m.time>now-7*86400000);r.chat.messages.push({id,actor:key,text:text.trim(),name:actor==='dj'?'DJ':name.trim(),role:actor==='dj'?'dj':'guest',time:now});r.chat.messages=r.chat.messages.slice(-100);result={ok:true};
  });if(!result.duplicate){if(this.rates.size>=5000)this.rates.delete(this.rates.keys().next().value);this.rates.set(key,now);}return result;
 }
 // 메시지 1개 삭제(관리용).
 remove(room,id){this.store.transaction(room,r=>{if(r.chat)r.chat.messages=r.chat.messages.filter(m=>m.id!==id);});}
 // 공개용 목록: 내부 식별 해시(actor)를 제거한 메시지.
 publicList(room){const data=this.list(room);return {...data,messages:data.messages.map(({actor,...m})=>m)};}
}
