// [bot-call.mjs] "봇 호출 링크": 이미 동의가 끝난 방송의 연결을 다시 시도시키는 공개 링크/코드 기능.
// 주요 export: BotCall 클래스 (issue / room / status / deviceCode / resolveCode / summon).
// 연결: server.mjs의 공개 호출 라우트(/call 계열)와 spoon.mjs(summon: 재연결 시도), connection-state.mjs(상태 문구)를 씁니다.
// 보안: 링크 토큰(32바이트 난수, base64url 43자)이 곧 권한이며, 가능한 일은 "이미 승인된 방송 연결 재시도" 하나뿐입니다.
//       토큰 비교는 timingSafeEqual(타이밍 공격 방지), 기기용 코드는 10분 만료·최대 1000개, 같은 방 호출은 15초 간격 제한입니다.
import {connectionView,djLabel} from './connection-state.mjs';
import {randomBytes,timingSafeEqual} from 'node:crypto';

// This capability can only retry one already-authorized broadcast connection.
// It cannot log in, read a DJ dashboard, send chat or choose another DJ.
export class BotCall {
  // store: 상태 저장소, spoon: 스푼 연결 관리자, now: 시계. lastCalls는 방별 마지막 호출 시각(과호출 제한), deviceCodes는 짧은 기기 입력 코드 -> {token, expiresAt} 임시 메모리 맵입니다.
  constructor(store,spoon,{now=Date.now}={}){Object.assign(this,{store,spoon,now});this.lastCalls=new Map();this.deviceCodes=new Map();}
  // 방의 호출 토큰을 돌려줍니다(없으면 새로 만들고, rotate면 교체해 이전 링크를 무효화). DJ가 스푼 연결에 동의해 tokens 행이 있는 방만 발급합니다.
  issue(room,{rotate=false}={}){
    if(!this.store.db.prepare('SELECT 1 FROM tokens WHERE room=?').get(room))throw Error('먼저 DJ 본인 계정으로 스푼 연결에 동의해주세요.');
    // ?. (옵셔널 체이닝): 중간 값이 없으면 오류 대신 undefined가 됩니다. 저장된 토큰이 없으면 아래에서 새로 만듭니다.
    let token=this.store.load(room)?.botCall?.token;
    // 32바이트 난수를 base64url(URL에 안전한 문자만 쓰는 인코딩)로 바꾸면 43자가 됩니다. transaction은 읽기-수정-쓰기를 한 번에 안전하게 저장합니다.
    if(rotate||!token){token=randomBytes(32).toString('base64url');this.store.transaction(room,r=>{r.botCall={token,createdAt:this.now()};});}
    return token;
  }
  // 토큰에서 방 ID를 찾습니다. 형식 검사 후 모든 방과 상수 시간 비교하며, 동의가 철회된 방은 제외합니다. 없으면 null.
  room(token){
    // 정규식: base64url 문자(영문·숫자·_·-)만 정확히 43자여야 통과합니다. 엉뚱한 입력은 비교 전에 바로 거절합니다.
    if(!/^[A-Za-z0-9_-]{43}$/.test(token))return null;
    for(const room of this.store.ids()){
      const stored=this.store.load(room)?.botCall?.token;
      // 길이가 같을 때만 timingSafeEqual을 부릅니다(길이가 다르면 이 함수가 오류를 던지기 때문). 일반 === 비교는 틀린 위치에 따라 걸리는 시간이 달라 토큰을 추측당할 수 있어 쓰지 않습니다.
      if(typeof stored==='string'&&stored.length===token.length&&timingSafeEqual(Buffer.from(token),Buffer.from(stored))&&this.store.db.prepare('SELECT 1 FROM tokens WHERE room=?').get(room))return room;
    }
    return null;
  }
  // 공개 호출 링크에는 연결 대상 표시 이름과 상태 안내만 보여 줍니다(대시보드·청취자 정보는 내보내지 않음).
  // 공개 호출 화면에 내려줄 최소 정보만 만듭니다. 대시보드·청취자 정보는 포함하지 않습니다.
  status(room){const v=connectionView(this.store.load(room),this.spoon.connectionInfo?.(room),this.now());return {dj:v.dj,connected:v.connected,state:v.state,phase:v.phase,waitingSeconds:v.waitingSeconds,...(v.hint?{hint:v.hint}:{})};}
  // TV·다른 기기에서 입력하기 쉬운 10자 코드를 발급(이미 유효한 코드가 있으면 재사용)합니다. 알파벳에서 0/O/1/I 같이 헷갈리는 글자를 뺐고, 만료된 항목은 지나가며 청소합니다.
  deviceCode(room){
    const token=this.store.load(room)?.botCall?.token;
    if(!token||this.room(token)!==room)throw Error('먼저 DJ 연결과 전용 호출 링크를 준비해주세요.');
    for(const [code,entry] of this.deviceCodes){
      if(entry.expiresAt<=this.now())this.deviceCodes.delete(code);
      else if(entry.token===token)return {code,expiresAt:entry.expiresAt,dj:djLabel(this.store.load(room))};
    }
    if(this.deviceCodes.size>=1000)throw Object.assign(Error('호출 코드 발급이 많습니다. 잠시 후 다시 시도해주세요.'),{status:429});
    // 알파벳은 정확히 32글자(0,1,I,O 제외)라 value%32가 모든 글자를 같은 확률로 고르게 합니다(256이 32의 배수라 한쪽으로 쏠리지 않음).
    const alphabet='23456789ABCDEFGHJKLMNPQRSTUVWXYZ';let code;
    // 이미 쓰는 코드와 겹치면 다시 뽑습니다. 만료 시각은 지금부터 10분(10*60000 밀리초)입니다.
    do{code=[...randomBytes(10)].map(value=>alphabet[value%32]).join('');}while(this.deviceCodes.has(code));
    const expiresAt=this.now()+10*60000;this.deviceCodes.set(code,{token,expiresAt});return {code,expiresAt,dj:djLabel(this.store.load(room))};
  }
  // 사용자가 입력한 코드를 정규화(NFKC·대문자·공백/하이픈 제거)한 뒤 토큰으로 바꿉니다. 만료됐거나 방이 사라졌으면 코드를 지우고 null.
  resolveCode(value){
    const code=String(value||'').normalize('NFKC').toUpperCase().replace(/[\s-]/g,'');
    if(!/^[2-9A-HJ-NP-Z]{10}$/.test(code))return null;
    const entry=this.deviceCodes.get(code);if(!entry)return null;
    if(entry.expiresAt<=this.now()||!this.room(entry.token)){this.deviceCodes.delete(code);return null;}
    return entry.token;
  }
  // 연결 재시도 요청. 15초 안에 또 부르면 429. 성공하면 최신 상태 요약을 돌려줍니다.
  async summon(room){
    // 쿨다운(연속 요청 제한): 마지막 호출 시각과 지금의 차이가 15000ms(15초) 미만이면 거절합니다. status 429는 "요청이 너무 많음"을 뜻하는 HTTP 코드입니다.
    const now=this.now(),last=this.lastCalls.get(room);
    if(last!==undefined&&now-last<15000)throw Object.assign(Error('연결을 확인하고 있습니다. 15초 뒤 다시 시도해주세요.'),{status:429});
    this.lastCalls.set(room,now);
    await this.spoon.summon(room);return this.status(room);
  }
}
