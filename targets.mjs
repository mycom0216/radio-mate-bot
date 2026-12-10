// [targets.mjs] 채팅 명령에서 "대상 청취자"를 찾는 규칙 모음.
// 주요 export: emailAlias(이메일 -> 방별 HMAC 별칭), nicknameKey/coreKey(닉네임 비교용 정규화), parseTicketGrant(복권 지급 인자 해석), spoonHandle/userTag(@아이디 검증·추출), cleanAccountAlias, resolveTarget(최종 대상 결정).
// 연결: 명령 처리 모듈들(복권 지급, 계정 연결 등)과 server.mjs가 사용합니다.
// 보안: 이메일은 평문으로 저장하지 않고 방 ID와 섞은 HMAC-SHA256 해시(별칭)만 저장해, 다른 방과 대조되거나 DB 유출 시 복원되지 않게 합니다.
// 주의: 대상이 모호하면(여러 명 일치) 절대 임의로 고르지 않고 후보를 보여 주며 거절합니다. 포인트·복권 지급 같은 돈과 직결되는 동작이 잘못된 사람에게 가지 않게 하기 위함입니다.
import {createHmac} from 'node:crypto';
// 항상 던지는 헬퍼(식 안에서 예외를 던지기 위해 사용).
const fail=message=>{throw Error(message);};
// 이메일을 소문자 정규화 후 HMAC(key, 방+구분자+이메일) 해시로 바꿉니다. key(비공개 연결 키)가 없거나 형식이 틀리면 오류.
export function emailAlias(email,key,room){
 // 'en-US' 기준 소문자화: 실행 환경의 언어 설정과 상관없이 항상 같은 결과를 내서 같은 이메일이 같은 해시가 되게 합니다. (254자는 이메일 주소의 일반적인 최대 길이)
 const value=String(email||'').trim().toLocaleLowerCase('en-US');
 // 정규식 /^\S+@[^\s@]+\.[^\s@]+$/ : 공백 없는 글자 + @ + (공백·@ 없는 글자) + 점 + (공백·@ 없는 글자). 아주 느슨한 "이메일처럼 생겼는지" 검사입니다.
 if(!key||value.length>254||!/^\S+@[^\s@]+\.[^\s@]+$/u.test(value))fail('이메일 형식 또는 비공개 연결 설정을 확인하세요.');
 // HMAC: 비밀 키를 섞은 해시입니다. 해시는 되돌릴 수 없고(원본 이메일 복원 불가), 비밀 키가 없으면 같은 이메일로도 같은 값을 만들 수 없습니다.
 // room+'\0'(널 문자 구분자)을 섞어 방마다 값이 달라지게 하고, 방 ID와 이메일의 경계가 모호해지는 것도 막습니다. digest('hex')는 결과를 16진수 문자열로 냅니다.
 return createHmac('sha256',key).update(room+'\0'+value).digest('hex');
}
// 닉네임 비교용 키: 유니코드 정규화(NFKC), 보이지 않는 글자 제거, 공백 정리, 소문자화.
export const nicknameKey=value=>String(value||'').normalize('NFKC').replace(/[\u200b-\u200d\u2060\ufeff\ufe0e\ufe0f]/gu,'').trim().replace(/\s+/gu,' ').toLocaleLowerCase('ko-KR');
// 이모지·기호·공백을 뺀 글자·숫자만 남긴 키입니다. '코나 N9'로 '🔒코나N9ღ ★'를 찾는 것처럼 꾸밈이 달라도 닉네임 일부로 찾기 위해 씁니다.
export const coreKey=value=>nicknameKey(value).replace(/[^\p{L}\p{N}]/gu,'');
// 양끝이 같은 따옴표로 감싸져 있으면 벗깁니다.
// 정규식 설명: ^(["']) 는 따옴표로 시작하고(그룹 1), .* 는 아무 글자나 이어지며, \1 은 "그룹 1과 같은 따옴표"로 끝나야 한다는 뜻입니다(s 플래그: .이 줄바꿈도 포함).
const unquote=value=>/^(["']).*\1$/su.test(value)?value.slice(1,-1):value;
// "!복권지급" 인자를 {target, countText}로 나눕니다. 따옴표로 감싼 닉네임(공백 포함 가능)과 마지막 토큰이 수량인 형태를 지원하고, 수량을 생략하면 1장입니다. 수량의 범위 검사는 호출하는 쪽 몫입니다.
export function parseTicketGrant(arg){
 const usage='사용법: !복권지급 닉네임 수량 (@·고유 ID 없이 닉네임 일부만 써도 돼요 · 수량 생략 시 1장)';
 const input=String(arg||'').trim();if(!input)fail(usage);
 // 따옴표 형태: "닉네임 공백 가능" 뒤에 선택적으로 공백+정수(부호 허용). .*? 는 가장 짧게 맞추는(게으른) 매칭이라 닫는 따옴표를 첫 번째에서 멈춥니다.
 const quoted=/^(["'])(.*?)\1(?:\s+([+-]?\d+))?$/su.exec(input);
 if(quoted){if(!quoted[2].trim())fail(usage);return {target:quoted[2],countText:quoted[3]||'1'};}
 // 따옴표가 없으면 공백으로 쪼개 "마지막 조각이 정수면 수량, 나머지는 닉네임"으로 해석합니다. 조각이 하나뿐이면 닉네임만 쓴 것이므로 수량은 1.
 const bits=input.split(/\s+/u);if(bits.length===1)return {target:input,countText:'1'};
 const countText=bits.pop();if(!/^[+-]?\d+$/.test(countText))fail(bits.length>1?usage:'복권 수량은 정수로 입력해주세요.');
 return {target:bits.join(' '),countText};
}
// DJ가 연결하려는 스푼 프로필의 @아이디를 검사해 저장용 글자(앞의 @ 제거)로 돌려줍니다.
// 웹 관리 화면의 '계정 ID 연결'과 채팅의 !계정연결 명령이 같은 규칙을 쓰도록 한곳에 모았습니다.
// 글자·숫자·_ . - 만 1~100자까지 허용하고, 다른 청취자의 고유 ID·닉네임·연결한 아이디와 겹치면 거부합니다.
// 스푼 @아이디 형식 검사. 맞으면 앞의 @를 뗀 값, 아니면 null.
export function spoonHandle(raw){
 const value=String(raw??'').trim().replace(/^@/u,'');
 return /^[\p{L}\p{N}_.-]{1,100}$/u.test(value)?value:null;
}
// 스푼 채팅·후원 이벤트의 보낸 사람 정보에 프로필 @아이디가 들어 있으면 꺼냅니다. (필드 이름이 바뀌어도 받을 수 있도록 여러 후보를 봅니다.)
// 이 값을 자동으로 기억해 두면 DJ가 !계정연결 없이 '!복권지급 @아이디 3'으로 지급할 수 있습니다.
// 이벤트의 사용자 객체에서 @아이디 후보 필드들을 차례로 살펴 처음 유효한 값을 돌려줍니다.
export function userTag(user){
 for(const key of ['tag','handle','userTag','user_tag','username','spoonId','spoon_id']){const value=user?.[key];if(typeof value==='string'&&value.trim()){const tag=spoonHandle(value);if(tag)return tag;}}
 return null;
}
// !계정연결용 별칭 검증. 형식이 틀리거나 다른 청취자의 ID·닉네임·별칭과 겹치면 거부(대상 오인 방지).
export function cleanAccountAlias(users,user,raw){
 const alias=spoonHandle(raw);
 if(!alias)fail('계정 ID가 중복되었거나 형식이 올바르지 않습니다.');
 const taken=Object.values(users).some(other=>other.id!==user.id&&(other.id===alias||nicknameKey(other.name)===nicknameKey(alias)||other.accountAlias&&nicknameKey(other.accountAlias)===nicknameKey(alias)));
 if(taken)fail('계정 ID가 중복되었거나 형식이 올바르지 않습니다.');
 return alias;
}
// 대상 결정 순서: 고유 ID 정확히 일치 -> 이메일 별칭 -> 연결한 @아이디 -> 닉네임 정확 일치 -> 닉네임 부분 일치 -> 꾸밈 제거(coreKey) 비교. 정확히 1명일 때만 ID를 돌려주고, 0명/여러 명이면 안내 문구와 함께 예외를 던집니다.
export function resolveTarget(users,target,{identityKey='',room=''}={}){
 // users는 {고유ID: 사용자객체} 형태입니다. 따옴표와 맨 앞 @를 벗긴 입력이 그대로 고유 ID(키)이면 가장 확실한 일치이므로 바로 돌려줍니다.
 const value=unquote(String(target||'').trim()).replace(/^@/u,'');
 if(Object.hasOwn(users,value))return value;
 if(/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(value)){
  const hash=emailAlias(value,identityKey,room),hits=Object.values(users).filter(user=>user.emailAlias===hash);
  if(hits.length===1)return hits[0].id;fail('연결된 이메일이 없습니다. DJ 관리 화면에서 청취자와 이메일을 먼저 비공개 연결하세요.');
 }
 const aliases=Object.values(users).filter(user=>user.accountAlias&&nicknameKey(user.accountAlias)===nicknameKey(value));if(aliases.length===1)return aliases[0].id;if(aliases.length>1)fail('연결한 계정 ID가 중복됩니다. DJ 관리 화면에서 연결을 확인하세요.');
 // 닉네임 검색: 정확히 같은 닉네임이 있으면 그것만, 없으면 "포함하는" 닉네임 전체가 후보입니다. query가 빈 문자열이면 모든 닉네임에 포함되어 버리므로 query&& 로 막습니다.
 const query=nicknameKey(value);let exact=Object.values(users).filter(user=>query&&nicknameKey(user.name)===query);
 let hits=exact.length?exact:Object.values(users).filter(user=>query&&nicknameKey(user.name).includes(query));
 // 못 찾으면 이모지·기호·공백을 뺀 글자만으로 다시 비교합니다. (2글자 이상)
 if(!hits.length){const core=coreKey(value);if(core.length>=2){exact=Object.values(users).filter(user=>coreKey(user.name)===core);hits=exact.length?exact:Object.values(users).filter(user=>coreKey(user.name).includes(core));}}
 if(hits.length===1)return hits[0].id;
 const describe=user=>`${[...user.name].slice(0,14).join('')} → @${user.id}`;
 if(hits.length>1)fail(exact.length>1?`닉네임이 중복됩니다. 같은 닉네임은 대상을 고유 ID로 지정해주세요. ${hits.slice(0,2).map(describe).join(' / ')}`:`여러 명과 일치합니다. @닉네임을 더 길게 입력하세요. 후보: ${hits.slice(0,3).map(user=>'@'+[...user.name].slice(0,24).join('')).join(' / ')}`);
 // @로 시작한 입력이면, 스푼 프로필의 @아이디는 먼저 연결해야 한다는 안내를 덧붙입니다.
 const linkHint=String(target||'').trim().startsWith('@')?' 그 청취자가 방송 채팅을 한 번 하면 @아이디로도 찾을 수 있어요. 지금 바로 주려면 닉네임 일부로 지급하세요(또는 !계정연결 닉네임 @아이디).':'';
 fail('일치하는 청취자가 없습니다. 닉네임 일부만 입력해도 돼요(@·고유 ID 불필요). 청취자가 채팅이나 후원을 한 번 하면 찾을 수 있어요.'+linkHint);
}
