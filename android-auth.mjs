// [android-auth.mjs] 안드로이드 앱 로그인 핸드오프(PKCE 방식과 같은 원리)의 일회용 코드 저장소.
// 주요 export: AndroidAuth 클래스 (issue / redeem / challenge / validChallenge).
// 흐름: 앱이 verifier(비밀 난수)를 만들고 그 해시(challenge)를 서버에 보냄 -> 서버가 일회용 code 발급 -> 앱이 code+verifier를 제출하면 해시가 맞을 때만 방 ID를 돌려주고 code는 폐기.
// 연결: server.mjs의 앱 연결 라우트가 사용합니다.
// 보안: code는 해시(SHA-256)만 메모리에 두고, 유효시간 2분, 최대 500개. 스푼 토큰은 앱으로 전달되지 않습니다. 메모리 저장이라 서버 재시작 시 사라지는 것이 의도입니다.
import {randomBytes,createHash,timingSafeEqual} from 'node:crypto';

// The callback code is useless without the app's locally held verifier.
// Only hashes of one-time codes are stored; no Spoon token reaches the app.
export class AndroidAuth {
  // now: 시계, lifetime: code 유효 시간(ms), limit: 동시에 보관할 최대 개수(메모리 폭주 방지).
  constructor({now=Date.now,lifetime=120000,limit=500}={}){this.now=now;this.lifetime=lifetime;this.limit=limit;this.codes=new Map();}
  // 43자 base64url(= SHA-256 32바이트) 형식인지 검사.
  static validChallenge(value){return typeof value==='string'&&/^[A-Za-z0-9_-]{43}$/.test(value);}
  // verifier의 SHA-256을 base64url로 만든 challenge 값(PKCE S256과 동일).
  static challenge(verifier){return createHash('sha256').update(verifier).digest('base64url');}
  // code 원문 대신 해시를 Map 키로 써서, 메모리가 노출돼도 code를 재사용할 수 없게 합니다.
  key(code){return createHash('sha256').update(code).digest('hex');}
  // 만료된 code를 청소합니다.
  prune(){for(const [key,value]of this.codes)if(value.expires<=this.now())this.codes.delete(key);}
  // 일회용 code를 발급합니다. challenge 형식이 틀리거나 보관 한도를 넘으면 거절합니다.
  issue(room,challenge){
    this.prune();
    if(!AndroidAuth.validChallenge(challenge)||this.codes.size>=this.limit)throw Error('앱 연결 요청을 다시 시작해주세요.');
    const code=randomBytes(32).toString('base64url');
    this.codes.set(this.key(code),{room,challenge,expires:this.now()+this.lifetime});return code;
  }
  // code와 verifier를 검증해 방 ID를 돌려줍니다. 해시 비교는 상수 시간이며, 성공한 code는 즉시 삭제(재사용 불가)합니다.
  redeem(code,verifier){
    this.prune();
    if(!AndroidAuth.validChallenge(code)||typeof verifier!=='string'||!/^[A-Za-z0-9_-]{43,128}$/.test(verifier))throw Error('앱 연결 요청이 올바르지 않습니다.');
    const key=this.key(code),entry=this.codes.get(key);
    if(!entry||!timingSafeEqual(Buffer.from(entry.challenge),Buffer.from(AndroidAuth.challenge(verifier))))throw Error('앱 연결이 만료되었거나 확인값이 일치하지 않습니다.');
    this.codes.delete(key);return entry.room;
  }
}
