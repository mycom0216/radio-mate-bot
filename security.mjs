// 인증 경계에서 사용하는 부작용 없는 검증 및 제한 도구.
// 실제로 발급한 32-byte hex 쿠키만 허용하고 중복 쿠키(순서에 따른 해석 차이)는 거부한다.
import {createHash} from 'node:crypto';
import {isIP} from 'node:net';
export function studioSessionKey(header){
  const values=String(header||'').split(';').map(v=>v.trim()).filter(v=>v.startsWith('studio=')).map(v=>v.slice(7));
  return values.length===1&&/^[a-f0-9]{64}$/.test(values[0])?createHash('sha256').update(values[0]).digest('hex'):null;
}
// 신뢰 프록시는 가장 가까운 주소만 사용하며 임의 문자열은 속도 제한 키로 쓰지 않는다.
export function trustedClientIp(remote,forwarded,trustProxy=false){
  const last=String(forwarded||'').split(',').at(-1).trim();
  const ip=trustProxy&&isIP(last)?last:remote;
  return isIP(ip)?ip:'unknown';
}
// 브라우저의 다른 출처를 거부한다. 네이티브 앱/CLI처럼 Origin·Fetch Metadata가 없는 요청은
// 기존 세션·CSRF 토큰 또는 별도 인증 수단으로 검증한다. OAuth 콜백 자체에는 적용하지 않는다.
export function crossOriginBrowser(headers,origin){
  const source=headers.origin,site=headers['sec-fetch-site'];
  return (source!==undefined&&source!==origin)||site==='cross-site'||site==='same-site';
}
export class BoundedRateLimits{
  constructor({maxKeys=2000,windowMs=60000,now=Date.now}={}){
    this.maxKeys=maxKeys;this.windowMs=windowMs;this.now=now;this.scopes=new Map();
  }
  prune(){
    const now=this.now();
    for(const entries of this.scopes.values())for(const [key,value] of entries)if(value.until<=now)entries.delete(key);
  }
  // 범위를 서버 코드에서 고정하므로 한 종류의 트래픽이 다른 종류 제한 저장소를 고갈시키지 않는다.
  take(scope,key,limit){
    const now=this.now();let entries=this.scopes.get(scope);
    if(!entries){entries=new Map();this.scopes.set(scope,entries);}
    let current=entries.get(key);
    if(!current||current.until<=now){
      if(entries.size>=this.maxKeys&&!entries.has(key)){
        for(const [k,v] of entries)if(v.until<=now)entries.delete(k);
        if(entries.size>=this.maxKeys)return {allowed:false,retryAfter:Math.ceil(this.windowMs/1000)};
      }
      current={until:now+this.windowMs,count:0};entries.set(key,current);
    }
    const allowed=current.count<limit;if(allowed)current.count++;
    return {allowed,retryAfter:Math.max(1,Math.ceil((current.until-now)/1000))};
  }
}
