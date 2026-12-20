// 터널 점검(tools/managed-runtime.mjs 의 tunnelHealthy): 평소 DNS가 새 trycloudflare 주소를 아직 모를 때 공용 DNS로 찾은 IP로 다시 확인하는지 봅니다.
// 실제 네트워크 대신 direct(평소 DNS로 확인)·resolve(공용 DNS)·viaIp(IP로 확인)를 가짜로 바꿔 끼웁니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {tunnelHealthy} from '../tools/managed-runtime.mjs';

const origin='https://fresh-tunnel-name.trycloudflare.com';

test('a tunnel the normal DNS already resolves is healthy without asking public DNS',async()=>{
  let resolved=false;
  assert.equal(await tunnelHealthy(origin,{direct:async url=>url===origin+'/health',resolve:async()=>{resolved=true;return [];},viaIp:async()=>false}),true);
  assert.equal(resolved,false);
});

test('when the ISP DNS does not know a fresh tunnel yet, the public DNS address is checked instead',async()=>{
  const seen=[];
  const ok=await tunnelHealthy(origin,{direct:async()=>false,resolve:async host=>{seen.push(host);return ['104.16.231.132','104.16.230.132'];},viaIp:async(url,ip)=>{seen.push(url+' via '+ip);return ip==='104.16.230.132';}});
  assert.equal(ok,true);
  assert.deepEqual(seen,['fresh-tunnel-name.trycloudflare.com',origin+'/health via 104.16.231.132',origin+'/health via 104.16.230.132']);
});

test('a tunnel that fails both ways, or whose name public DNS cannot resolve, is unhealthy',async()=>{
  const tried=[];
  assert.equal(await tunnelHealthy(origin,{direct:async()=>false,resolve:async()=>['1.1.1.1','2.2.2.2','3.3.3.3'],viaIp:async(url,ip)=>{tried.push(ip);return false;}}),false);
  assert.deepEqual(tried,['1.1.1.1','2.2.2.2'],'at most two addresses are tried so one tick stays short');
  assert.equal(await tunnelHealthy(origin,{direct:async()=>false,resolve:async()=>{throw Object.assign(Error('not found'),{code:'ENOTFOUND'});},viaIp:async()=>true}),false);
  assert.equal(await tunnelHealthy('not a url',{direct:async()=>false,resolve:async()=>['1.1.1.1'],viaIp:async()=>true}),false,'a broken origin never counts as healthy');
});
