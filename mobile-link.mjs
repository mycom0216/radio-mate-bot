// [mobile-link.mjs] PC에서 로그인한 DJ가 폰으로 로그인을 넘기기 위한 짧은 일회용 코드(예: M-XXXXX-XXXXX).
// 주요 export: MobileLink 클래스 (issue / preview / redeem / revoke).
// 연결: server.mjs의 모바일 연결 라우트가 사용합니다. 공개 봇 호출 코드(bot-call.mjs)와는 의도적으로 분리된 권한입니다.
// 보안: 코드는 해시로만 보관, 3분 유효, 한 번 쓰면 폐기, 방당 1개(새로 발급하면 이전 코드 무효), 연결 동의가 사라진 방의 코드는 자동 삭제. 메모리 저장입니다.
import {randomBytes,createHash} from 'node:crypto';

// A short-lived, single-use login handoff issued only by an authenticated DJ.
// This is deliberately separate from public bot-call capabilities.
export class MobileLink {
  // now: 시계, lifetime: 유효 시간(ms), limit: 최대 보관 개수, authorized: 방이 아직 연결 동의 상태인지 알려 주는 함수.
  constructor({now=Date.now,lifetime=180000,limit=500,authorized=()=>true}={}){Object.assign(this,{now,lifetime,limit,authorized});this.codes=new Map();}
  // 입력 코드를 정규화(NFKC·대문자·공백/하이픈 제거)하고 형식이 맞을 때만 SHA-256 해시 키로 바꿉니다. 형식이 틀리면 null. 맨 앞 "M"은 봇 호출 코드와 구분하는 표지입니다.
  key(value){const code=String(value||'').normalize('NFKC').toUpperCase().replace(/[\s-]/g,'');if(!/^M[2-9A-HJ-NP-Z]{10}$/.test(code))return null;return createHash('sha256').update(code).digest('hex');}
  // 만료됐거나 더 이상 권한이 없는 방의 코드를 지웁니다.
  prune(){for(const [key,entry] of this.codes)if(entry.expiresAt<=this.now()||!this.authorized(entry.room))this.codes.delete(key);}
  // 그 방의 모든 모바일 코드를 즉시 무효화합니다(로그아웃·연결 해제 시).
  revoke(room){for(const [key,entry] of this.codes)if(entry.room===room)this.codes.delete(key);}
  // 새 코드를 발급해 {code, expiresAt}를 돌려줍니다. 헷갈리는 글자(0/O/1/I)를 뺀 32글자 알파벳을 씁니다.
  issue(room){
    this.prune();if(!this.authorized(room))throw Error('PC에서 DJ 계정을 먼저 연결해주세요.');
    for(const [key,entry] of this.codes)if(entry.room===room)this.codes.delete(key);
    if(this.codes.size>=this.limit)throw Error('모바일 연결 요청이 많습니다. 잠시 후 다시 시도해주세요.');
    const alphabet='23456789ABCDEFGHJKLMNPQRSTUVWXYZ',raw='M'+[...randomBytes(10)].map(byte=>alphabet[byte%32]).join(''),code='M-'+raw.slice(1,6)+'-'+raw.slice(6),expiresAt=this.now()+this.lifetime;
    this.codes.set(this.key(code),{room,expiresAt});return {code,expiresAt};
  }
  // 코드를 소모하지 않고 유효성과 대상 방만 확인합니다(확인 화면용).
  preview(code){this.prune();const key=this.key(code),entry=key&&this.codes.get(key);if(!entry)throw Error('모바일 연결 코드가 올바르지 않거나 만료되었습니다. PC에서 새 모바일 연결 코드를 발급해주세요. 봇 호출 코드와는 다릅니다.');return {...entry};}
  // 코드를 확인한 뒤 폐기하고 방 ID를 돌려줍니다(일회용).
  redeem(code){const entry=this.preview(code);this.codes.delete(this.key(code));return entry.room;}
}
