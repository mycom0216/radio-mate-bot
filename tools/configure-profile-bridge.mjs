import {mkdirSync,existsSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {randomBytes} from 'node:crypto';
const args=process.argv.slice(2),value=key=>{const index=args.indexOf(key);return index<0?null:args[index+1];};
const botId=value('--bot-id'),originValue=value('--origin');
if(!/^[1-9]\d{0,14}$/.test(botId||'')||!originValue)throw Error('--bot-id 숫자 --origin 라디오메이트주소 를 입력하세요.');
const url=new URL(originValue);
if(url.username||url.password||url.pathname!=='/'||url.search||url.hash||!(url.protocol==='https:'||(url.protocol==='http:'&&['localhost','127.0.0.1'].includes(url.hostname))))throw Error('HTTPS 또는 로컬 서버의 기본 주소를 입력하세요.');
const dir=resolve(value('--data-dir')||process.env.DATA_DIR||'data'),path=join(dir,'profile-bridge.json');
mkdirSync(dir,{recursive:true});
if(existsSync(path)&&!args.includes('--rotate')){
  const old=JSON.parse(readFileSync(path,'utf8'));if(old.botId!==botId||old.origin!==url.origin)throw Error('기존 설정과 다릅니다. 변경할 때만 --rotate를 명시하세요.');
}else writeFileSync(path,JSON.stringify({botId,origin:url.origin,key:randomBytes(32).toString('hex')},null,2),{mode:0o600});
console.log('운영자 전용 연결 설정: '+path);
console.log('봇 계정으로 로그인한 운영자 Chrome의 확장 팝업에 이 파일의 값을 입력하세요. 연결 키는 DJ·GitHub·채팅에 공유하지 마세요.');
console.log('이 DATA_DIR을 사용하는 라디오메이트 서버를 재시작해야 설정이 적용됩니다.');
