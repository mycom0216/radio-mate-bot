// [live-preview-server.mjs] 개발용: 환경변수를 로컬 미리보기용으로 고정(포트 4322, 외부 키 비움)한 뒤 server.mjs를 불러와 실행합니다.
// 스푼·OpenAI 키를 빈 값으로 덮어써서 실제 서비스에 연결되지 않게 합니다. DATA_DIR은 개발 PC의 임시 폴더를 가리키므로 다른 PC에서는 값을 바꿔야 합니다.
process.env.PORT='4322';process.env.HOST='127.0.0.1';
process.env.PUBLIC_URL='http://127.0.0.1:4322';process.env.NODE_ENV='development';
process.env.DATA_DIR='C:/Users/LMS/OneDrive/Documents/ChatGPT/radiomate/tmp/travel-preview';
process.env.PUBLIC_DEMO='0';process.env.AUTO_OPERATIONS='0';
process.env.SPOON_CLIENT_ID='';process.env.SPOON_CLIENT_SECRET='';process.env.OPENAI_API_KEY='';
await import('./server.mjs');
