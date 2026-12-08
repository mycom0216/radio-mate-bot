// DJ별 봇 계정: DJ가 자기 봇 계정으로 스푼 개발자 사이트에 등록한 앱(Client ID·Secret)을 쓰면,
// 그 방송의 봇 채팅은 DJ의 봇 계정 닉네임·사진으로 보입니다. 앱 정보가 없으면 서버 공용 앱(공용 봇 계정)을 씁니다.
// Secret은 TOKEN_KEY로 암호화해 서버에만 보관하고, 화면에는 Client ID 앞 4글자만 보여 줍니다.
export function validateBotApp(input){
  const clientId=String(input?.clientId||'').trim(),clientSecret=String(input?.clientSecret||'').trim();
  if(!/^[A-Za-z0-9._-]{4,100}$/.test(clientId))throw Error('Client ID를 확인해주세요. (영문·숫자·._- 4~100자)');
  if(!/^[\x21-\x7e]{8,200}$/.test(clientSecret))throw Error('Client Secret을 확인해주세요. (공백 없이 8~200자)');
  return {clientId,clientSecret,saved:Date.now()};
}
export function botAppHint(app){return app?app.clientId.slice(0,4)+'…':'';}
