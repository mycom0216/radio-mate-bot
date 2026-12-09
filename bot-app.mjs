// [bot-app.mjs] DJ별 "내 봇 앱"(Client ID/Secret) 입력 검증.
// 주요 export: validateBotApp(input) -> {clientId, clientSecret, saved}, botAppHint(app) -> 화면 표시용 힌트.
// 연결: server.mjs의 봇 앱 저장 라우트가 검증 후 TOKEN_KEY로 봉인(spoon.mjs seal)해 저장합니다.
// 보안: Secret은 화면·로그·응답에 되돌려 주지 않습니다. 힌트에는 Client ID 앞 4글자만 씁니다.
// DJ별 봇 계정: DJ가 자기 봇 계정으로 스푼 개발자 사이트에 등록한 앱(Client ID·Secret)을 쓰면,
// 그 방송의 봇 채팅은 DJ의 봇 계정 닉네임·사진으로 보입니다. 앱 정보가 없으면 서버 공용 앱(공용 봇 계정)을 씁니다.
// Secret은 TOKEN_KEY로 암호화해 서버에만 보관하고, 화면에는 Client ID 앞 4글자만 보여 줍니다.
// 입력을 trim 후 형식 검사(ID: 영문·숫자·._- 4~100자, Secret: 공백 없는 출력 가능 ASCII 8~200자). 형식이 틀리면 사용자용 한국어 Error. saved는 저장 시각(ms).
export function validateBotApp(input){
  const clientId=String(input?.clientId||'').trim(),clientSecret=String(input?.clientSecret||'').trim();
  if(!/^[A-Za-z0-9._-]{4,100}$/.test(clientId))throw Error('Client ID를 확인해주세요. (영문·숫자·._- 4~100자)');
  if(!/^[\x21-\x7e]{8,200}$/.test(clientSecret))throw Error('Client Secret을 확인해주세요. (공백 없이 8~200자)');
  return {clientId,clientSecret,saved:Date.now()};
}
// 저장된 앱이 있으면 Client ID 앞 4글자+"…" 를 돌려줍니다(전체 노출 방지).
export function botAppHint(app){return app?app.clientId.slice(0,4)+'…':'';}
