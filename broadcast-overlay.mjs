// ============================================================================
// broadcast-overlay.mjs : OBS 방송 화면에 봇 활동과 실제 처리 코드 조각을 보여줍니다.
//
// 공개 링크는 DJ가 직접 발급한 32바이트 난수 토큰으로 보호합니다. DB에는 토큰 원문 대신
// SHA-256 해시만 저장하고, 방송 화면에는 명령어 이름만 내보냅니다. 청취자 닉네임, ID,
// 채팅 내용, 명령어 인수, 봇 답변, 후원 금액처럼 개인 정보가 될 수 있는 값은 저장하거나
// 공개하지 않습니다. 최근 활동은 메모리에 최대 24건만 보관해 서버 재시작 때 사라집니다.
//
// 코드 패널은 저장소의 core.mjs에서 미리 정한 명령 처리 줄만 읽습니다. 요청으로 파일 이름이나
// 줄 번호를 지정할 수 없어서 공개 경로가 서버의 다른 파일로 확장되지 않습니다.
// 호출 위치: server.mjs(관리자용 발급·해지 API와 공개 조회 API), spoon.mjs(실시간 이벤트 기록).
// ============================================================================
import {createHash,randomBytes,timingSafeEqual} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';

// 코드 창에 보여줄 명령별 실제 소스 위치입니다. 사용자 입력은 이 표에서 경로를 고를 수 없습니다.
const CODE_MARKERS=new Map([
  ['도움말',"if(cmd==='도움말')"],
  ['출석',"if(cmd==='출석')"],
  ['신청곡',"if(cmd==='신청곡')"],
  ['신청곡목록',"if(cmd==='신청곡목록'"],
  ['현재곡',"if(cmd==='현재곡')"],
  ['다음곡',"if(cmd==='다음곡')"],
  ['후원순위',"if(cmd==='후원순위'"],
  ['내후원',"if(cmd==='후원순위'"],
  ['내정보',"if(cmd==='내정보')return"],
  ['날씨',"if(cmd==='날씨')"],
  ['맛집추천',"if(cmd==='맛집추천')"],
  ['카페추천',"if(cmd==='카페추천')"],
]);

// 방송 화면에 항상 안내할 자주 쓰는 명령입니다. 설명은 짧게 유지해 화면을 가리지 않습니다.
const QUICK_COMMANDS=Object.freeze([
  {command:'!도움말',description:'명령어 보기'},
  {command:'!출석',description:'오늘 출석'},
  {command:'!내정보',description:'내 활동 확인'},
  {command:'!신청곡 가수 - 제목',description:'신청곡 보내기'},
  {command:'!현재곡',description:'지금 듣는 곡'},
  {command:'!후원순위',description:'이번 방송 후원 순위'},
  {command:'!날씨 서울',description:'지역 날씨'},
]);

// 허용한 이벤트 문구만 공개합니다. 이벤트에 원본 채팅이나 닉네임을 실수로 넘기는 일을 막습니다.
const SAFE_SIGNALS=new Set(['청취자 입장','좋아요 도착','후원 도착']);
// 글자 모양만 맞는 오타·임의 문자열은 방송에 올리지 않고, 실제 명령 목록에 있는 것만 표시합니다.
const VISIBLE_COMMANDS=new Set(CODE_MARKERS.keys());
const hiddenLink=()=>Object.assign(Error('방송 오버레이 링크가 만료되었거나 닫혔습니다.'),{status:404});
const digest=token=>createHash('sha256').update(token).digest('hex');

export class BroadcastOverlay{
  // 저장소에서 실제 코드 파일을 한 번만 읽습니다. 이후 공개 요청은 이 메모리 복사본에서만 발췌합니다.
  constructor(store,{root,now=Date.now}={}){
    this.store=store;
    this.now=now;
    this.events=new Map();
    this.source=readFileSync(join(root,'core.mjs'),'utf8').split(/\r?\n/u);
  }

  // 32바이트 난수를 URL에 안전한 43자 토큰으로 만들어 해시만 방송 방 상태에 저장합니다.
  // 새 링크를 발급하면 그 방송에서 이전에 발급한 링크는 즉시 사용할 수 없습니다.
  issue(room){
    const token=randomBytes(32).toString('base64url');
    this.store.transaction(room,state=>{state.broadcastOverlayHash=digest(token);});
    this.events.delete(room);
    return token;
  }

  // 해시를 지워 링크를 즉시 막습니다. 공개 화면에서 보관하던 해당 방의 일시 활동도 비웁니다.
  revoke(room){
    this.store.transaction(room,state=>{delete state.broadcastOverlayHash;});
    this.events.delete(room);
  }

  // 토큰 문법을 먼저 검사한 뒤 각 방의 저장 해시와 상수 시간으로 비교해 해당 방을 찾습니다.
  // 링크가 없거나 해제된 경우 같은 404 문구를 써 방의 존재 여부를 드러내지 않습니다.
  resolve(token){
    if(typeof token!=='string'||!/^[A-Za-z0-9_-]{43}$/u.test(token))throw hiddenLink();
    const candidate=Buffer.from(digest(token),'hex');
    for(const room of this.store.ids()){
      const stored=this.store.load(room)?.broadcastOverlayHash;
      if(typeof stored!=='string'||!/^[a-f0-9]{64}$/u.test(stored))continue;
      if(timingSafeEqual(candidate,Buffer.from(stored,'hex')))return room;
    }
    throw hiddenLink();
  }

  // 실제 스푼 채팅 중 명시적으로 허용한 !명령어만 기록합니다. 인수·사용자·답변은 공개하지 않습니다.
  recordCommand(room,event,result){
    if(!this.enabled(room))return;
    const match=/^\s*!([\p{L}\p{N}_-]{1,24})/u.exec(String(event?.message||''));
    if(!match||!VISIBLE_COMMANDS.has(match[1]))return;
    const command=match[1];
    this.push(room,{
      kind:'command',
      label:`!${command}`,
      detail:typeof result?.text==='string'&&result.text.trim()?'봇 응답 완료':'명령 확인',
      code:this.codeFor(command),
    });
  }

  // 입장·좋아요·후원은 이름, 금액 없이 정해 둔 공개 문구만 시간순 활동에 넣습니다.
  recordSignal(room,label){
    if(SAFE_SIGNALS.has(label)&&this.enabled(room))this.push(room,{kind:'signal',label,detail:'방송 이벤트'});
  }

  // 토큰이 현재 유효한 방송의 활동만 보관하고, 메모리 사용량은 최근 24건으로 고정합니다.
  enabled(room){return typeof this.store.load(room)?.broadcastOverlayHash==='string';}
  push(room,event){
    const list=this.events.get(room)||[];
    list.push({id:randomBytes(6).toString('hex'),time:this.now(),...event});
    this.events.set(room,list.slice(-24));
  }

  // 알려진 명령은 실제 core.mjs 분기 코드를 발췌하고, 다른 명령은 공통 명령 처리부를 보여줍니다.
  // 긴 한 줄은 명령 분기 주변만 잘라 방송 화면에서 읽을 수 있게 하며 원래 줄 번호도 표시합니다.
  codeFor(command){
    let marker=CODE_MARKERS.get(command)||'command(r,e,now';
    let index=this.source.findIndex(line=>line.includes(marker));
    // 해당 명령의 소스 표식이 바뀌어도 공통 명령 처리부를 보여주도록 안전한 대체 위치를 씁니다.
    if(index<0){marker='command(r,e,now';index=this.source.findIndex(line=>line.includes(marker));}
    if(index<0)return {file:'core.mjs',line:1,title:'채팅 명령 처리',text:'명령 처리 코드를 불러오지 못했습니다.'};
    let text=this.source[index];
    if(text.length>520){
      const markerIndex=text.indexOf(marker),start=Math.max(0,markerIndex-100),end=Math.min(text.length,markerIndex+390);
      text=`// … 명령 분기 주변의 실제 코드 …\n${text.slice(start,end)}${end<text.length?' …':''}`;
    }
    return {file:'core.mjs',line:index+1,title:`!${command} 처리 코드`,text};
  }

  // 공개 API의 응답 모양을 제한합니다. 방 내부 설정·청취자 정보·채팅 본문은 응답에 포함하지 않습니다.
  snapshot(token){
    const room=this.resolve(token),state=this.store.load(room),events=(this.events.get(room)||[]).slice(-8).reverse();
    const current=events.find(event=>event.code)?.code||this.codeFor('도움말');
    return {
      live:state.live===true,
      status:state.live===true?'방송 중 · 봇 작동 중':'방송 대기 중',
      events,
      currentCode:current,
      commands:QUICK_COMMANDS,
      updatedAt:this.now(),
    };
  }
}
