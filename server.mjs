// [server.mjs] 라디오메이트 서버의 진입점: 설정 읽기 -> 서비스 객체 조립 -> HTTP 라우팅 -> 주기 작업(스케줄러·정리·백업) -> 종료 처리.
// 실행: node --env-file=.env server.mjs   (운영은 NODE_ENV=production, PUBLIC_URL=https 주소, TOKEN_KEY=64자리 hex 필수)
// 주요 환경변수: PUBLIC_URL, PORT/HOST, DATA_DIR, TOKEN_KEY, SPOON_CLIENT_ID/SECRET, SPOON_REGION, TRUST_PROXY, PUBLIC_DEMO, AUTO_OPERATIONS, VOICE_RETENTION_DAYS, CAPTURE_* , OPENAI_*, NAVER_*, KMA_*, YOUTUBE_API_KEY (값 자체는 이 파일·주석에 적지 않습니다).
// 연결 관계: core.mjs(Store=SQLite 상태 저장, Engine=채팅 명령 처리) / spoon.mjs(스푼 OAuth·SSE·채팅 전송) / sessions.mjs(로그인 세션) / voice.mjs / screen-capture.mjs / bot-call.mjs / profile-bridge.mjs / sandbox.mjs(공개 체험) / privacy.mjs / backup.mjs 등을 여기서 조립해 HTTP로 노출합니다. 화면 파일은 public/ 에 있습니다.
//
// ■ 라우트(HTTP 경로) 한눈에 보기 - 위에서 아래 순서대로 먼저 맞는 것이 처리됩니다(순서가 곧 우선순위).
//  1) 확장·외부 기기용(토큰 인증): /api/profile-bridge/* (Bearer 키), /api/screen-capture/events|upload|video (Bearer 캡처 토큰), /extensions/*.zip (공개 다운로드)
//  2) 공개 링크형(주소 자체가 비밀 토큰): /call/<토큰>, /api/bot-call-public/<토큰>, /api/bot-call-code, /api/chat-public/<토큰>, /chat/<토큰>, /api/voice-public/<토큰>, /broadcast-overlay/<토큰>, /api/broadcast-overlay/<토큰>, /v/<슬러그>
//  3) 공개 페이지·상태: /privacy, /health, /android, /android/RadioMate.apk, /listener/*(청취자 음성 확장 화면)
//  4) 로그인 연결: /api/mobile/preview|exchange(모바일 코드), /api/android/exchange(앱 코드), /api/session, /api/demo(체험/로컬 데모), /oauth/start, /oauth/callback(스푼 OAuth)
//  5) 관리자(DJ) API: /api/* 나머지 전부 - 로그인 세션 쿠키 필수. GET은 조회, POST는 변경(+CSRF·Origin 검사). OBS 링크 발급·해지는 POST /api/broadcast-overlay.
//  6) 정적 파일: 그 외 GET은 public/ 의 허용 목록(files)에 있는 것만 제공, 나머지는 404
//
// ■ 인증 방식 정리
//  - 관리자 세션: 쿠키 "studio"(HttpOnly, SameSite=Lax, 운영은 Secure). 쿠키 값은 SHA-256 해시로 서버 세션 저장소(sessions.mjs)와 대조합니다.
//  - CSRF 방어: GET 이외 요청은 Origin이 PUBLIC_URL과 같아야 하고, X-CSRF-Token 헤더가 세션의 csrf 값과 같아야 합니다(timingSafeEqual).
//  - 토큰형 공개 링크: 32바이트 난수(base64url 43자). 추측이 불가능하다는 점이 인증이며, Referrer-Policy: no-referrer 로 주소 유출을 막습니다.
//  - 확장 프로그램: Authorization: Bearer <키/토큰>. 쿠키를 쓰지 않아 다른 사이트가 대신 요청을 보낼 수 없습니다.
//  - 입력 횟수 제한: attempts Map(IP·쿠키별 분당 횟수)로 코드 입력·체험 생성·앱 연결 시도를 제한합니다.
//
// ■ 알아둘 점
//  - 오류는 throw 로 던지고, 맨 아래 catch 에서 e.status(없으면 400)와 메시지를 JSON으로 응답합니다. 상태 코드를 바꾸려면 Object.assign(Error(..),{status:..}) 패턴을 씁니다.
//  - 같은 DATA_DIR을 두 서버가 쓰지 못하도록 server.lock 파일로 단일 실행을 보장합니다(backup.mjs도 이 잠금을 확인).
//  - 공개 체험(PUBLIC_DEMO)의 방은 sandbox 의 별도 메모리 DB를 쓰므로, 관리자 API에서는 servicesFor(room)으로 어느 쪽 서비스인지 고릅니다.
import {oauthScope} from './bot-follow.mjs';
import {ProfileBridge} from './profile-bridge.mjs';
import {profileExtensionZip} from './profile-extension-zip.mjs';
import {validateBotProfile} from './bot-profile.mjs';
import {setAutomation} from './automation.mjs';
import {AIChat} from './ai-chat.mjs';
import {Lifestyle} from './lifestyle.mjs';
import {WeatherDb} from './weather-db.mjs';
import {RoomChat} from './chat-room.mjs';
import {BroadcastOverlay} from './broadcast-overlay.mjs';
import {connectionView,djLabel} from './connection-state.mjs';
import {setDjStatus,activeDjStatus} from './dj-status.mjs';
import {quickSetup,applySetupStep} from './quick-setup.mjs';
import {backupLabel,diffMessage} from './backup-diff.mjs';
import {manualReward} from './studio-games.mjs';
import {grantPlan,planSummary,operatorRows,enforced as plansEnforced} from './plans.mjs';
import {applyStyle} from './speech-style.mjs';
import {botStats} from './bot-volume.mjs';
import {applySongAction} from './song-queue.mjs';
import {AndroidAuth} from './android-auth.mjs';
import {Sessions} from './sessions.mjs';
import {studioSessionKey,trustedClientIp,crossOriginBrowser,BoundedRateLimits} from './security.mjs';
import {BotCall} from './bot-call.mjs';
import {oauthCookieName,oauthCookieMatches,oauthProviderError,oauthFailurePage} from './oauth-flow.mjs';
import {MobileLink} from './mobile-link.mjs';
import {captureExtensionZip} from './capture-extension-zip.mjs';
import {updateRequestedRules,RULES_VERSION} from './rules-update.mjs';
import {emailAlias,nicknameKey,cleanAccountAlias,spoonHandle} from './targets.mjs';
import {YouTubeSearch} from './youtube-search.mjs';
import {MusicLinkResolver} from './music-links.mjs';
import {savedSongVideo,rememberSongVideo} from './song-library.mjs';
import {youtubeId,musicPlatform} from './public/song-utils.mjs';
import {PublicSandbox} from './sandbox.mjs';
import {readJSON,readBytes,parseRange,publicOrigin} from './http-utils.mjs';
import {builtInTracks} from './public/music-library.mjs';
import {adminIds,registeredMemberPage,registeredMemberCount} from './registered-members.mjs';
import {memberRoutes} from './member-routes.mjs';
import {setupCommunity,listPosts,writePost,publicDirectory,memberState,updateDirectory} from './board.mjs';
import {fullBackup} from './backup.mjs';
import {renameSync,rmSync,readdirSync} from 'node:fs';
import {deleteRoom,deleteListener,expireVoice} from './privacy.mjs';
import {acquireServerLock} from './server-lock.mjs';
import {sendStaticFile} from './static-file.mjs';
import {VoiceInbox,audioRange} from './voice.mjs';
import {keepName} from './public/song-utils.mjs';
import { createServer } from 'node:http';
import { randomBytes,randomUUID,createHash,timingSafeEqual } from 'node:crypto';
import { mkdirSync,readFileSync,existsSync,writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { SourceViewer } from './source-viewer.mjs';
import { dirname,join,resolve } from 'node:path';
import { Store,Engine,defaults,validateSettings,stampDjRank,dates,LIMIT } from './core.mjs';
import { Spoon,spoonRegion } from './spoon.mjs';
import {buildDiagnostics} from './diagnostics.mjs';
import {fetchSpoonBot,adoptSpoonName} from './bot-identity.mjs';
import {validateBotApp} from './bot-app.mjs';
// 프로젝트 루트 폴더(이 파일이 있는 곳). public/, extensions/, deploy/ 등을 여기서 찾습니다.
const ROOT=dirname(fileURLToPath(import.meta.url));
// 방송 화면용 "소스코드 보기"(/source). 프로젝트 폴더에서 코드·문서 파일만 골라 읽기 전용으로 보여 줘요(비밀 파일은 4중으로 제외, source-viewer.mjs 참고).
const sourceViewer=new SourceViewer({root:ROOT});
// 환경변수 복사본. PUBLIC_URL은 끝의 / 를 떼고, 아래에서 형식을 검증해 origin 으로 정규화합니다(OAuth 콜백 주소·Origin 검사의 기준).
const env={...process.env};env.PUBLIC_URL=(env.PUBLIC_URL||'http://localhost:4310').replace(/\/$/,'');
const production=env.NODE_ENV==='production';env.PUBLIC_URL=publicOrigin(env.PUBLIC_URL,{production});spoonRegion(env);
// 리버스 프록시(터널 등) 뒤에서 돌 때만 1로 켭니다. 켜면 X-Forwarded-For의 마지막 값을 클라이언트 IP로 믿습니다(켜지 않은 직접 노출 상태에서 켜면 IP 위조가 가능해지므로 주의).
const trustProxy=env.TRUST_PROXY==='1'||env.TRUST_PROXY==='true';
// 프록시 전용 운영에서는 상태 확인만 외부 원본 주소에서 허용한다.
const proxyKey=env.RADIOMATE_PROXY_KEY;
if(proxyKey!==undefined&&!/^[a-f0-9]{64}$/.test(proxyKey))throw Error('게이트웨이 인증 설정을 확인하세요.');
// 요청의 클라이언트 IP. 속도 제한(attempts)·음성 접수 제한의 키로 쓰입니다.
function clientIp(req){return trustedClientIp(req.socket.remoteAddress,req.headers['x-forwarded-for'],trustProxy);}
// 운영 환경 안전 장치: HTTPS 주소와 올바른 TOKEN_KEY가 없으면 서버를 아예 시작하지 않습니다.
if(production&&(!env.PUBLIC_URL.startsWith('https://')||!/^[a-fA-F0-9]{64}$/.test(env.TOKEN_KEY||'')))throw Error('운영 환경에는 PUBLIC_URL HTTPS와 TOKEN_KEY가 필요합니다.');
// DATA: DB(studio.sqlite)·음성·캡처·백업이 쌓이는 폴더. STATE_DIR: 자동 운영 관리자가 상태 JSON을 두는 폴더.
const DATA=env.DATA_DIR||join(ROOT,'data'),STATE_DIR=env.RADIOMATE_STATE_DIR?resolve(ROOT,env.RADIOMATE_STATE_DIR):join(ROOT,'deploy'); // 자동 운영 관리자가 상태 파일을 두는 폴더(tools/runtime-policy.mjs의 stateDir와 같은 규칙)
mkdirSync(DATA,{recursive:true});
// TOKEN_KEY가 없으면(로컬 개발) DATA 폴더에 임의 키를 한 번 만들어 계속 재사용합니다(권한 0600). 운영에서는 위에서 이미 필수로 막혀 있습니다. 이 키를 잃으면 토큰·세션·백업을 복호화할 수 없습니다.
if(!env.TOKEN_KEY){const p=join(DATA,'local-key');if(!existsSync(p))writeFileSync(p,randomBytes(32).toString('hex'),{mode:0o600});env.TOKEN_KEY=readFileSync(p,'utf8').trim();}
// PID가 재사용되는 Docker에서도 같은 볼륨을 한 서버만 열도록 OS가 회수하는 잠금과 PID 표식을 함께 쓴다.
process.once('exit', acquireServerLock(DATA));
// 음성 메시지 보관 일수(0=DJ가 지울 때까지). 개인정보 처리방침 페이지에도 표시됩니다.
const voiceRetention=Number(env.VOICE_RETENTION_DAYS||0);if(!Number.isSafeInteger(voiceRetention)||voiceRetention<0||voiceRetention>3650)throw Error('VOICE_RETENTION_DAYS는 0~3650 정수여야 합니다.');
// 핵심 서비스 조립: store(SQLite 상태), engine(명령 처리), spoon(스푼 연결). identityKey는 이메일 별칭 해시용 비밀로 TOKEN_KEY를 재사용합니다.
const store=new Store(join(DATA,'studio.sqlite')),engine=new Engine(store,{region:spoonRegion(env),identityKey:env.TOKEN_KEY}),spoon=new Spoon(store,engine,env);
// OBS 방송 화면용 오버레이. 활동은 메모리에만 두고, 코드 화면에는 core.mjs의 허용된 조각만 보여줍니다.
const broadcastOverlay=new BroadcastOverlay(store,{root:ROOT});spoon.broadcastOverlay=broadcastOverlay;
// 실제 스푼 프로필 변경 연동 설정 파일(운영자가 data/profile-bridge.json 에 botId·key를 둠). 없으면 기능이 꺼진 상태입니다.
const profileBridgeConfig=join(DATA,'profile-bridge.json');
const profileBridge=new ProfileBridge(store,existsSync(profileBridgeConfig)?JSON.parse(readFileSync(profileBridgeConfig,'utf8')):null);
// 봇 이름은 방송마다 따로입니다. 스푼에 보이는 닉네임은 봇 계정 하나라 모든 방송이 같고(예: 라봇이),
// 기본 이름(메이트) 그대로인 방송은 한 번만 스푼 닉네임으로 맞춥니다. DJ가 다른 이름을 정하면 그 방송 채팅 앞에만 [이름]이 붙습니다.
const spoonBot={name:'',photo:'',checked:0};
// 스푼의 공개 봇 프로필(닉네임·사진)을 읽어 engine.spoonBotName 과 기본 이름 방송들을 맞춥니다. 실패해도 서버 동작에는 영향이 없도록 오류를 삼킵니다.
async function refreshSpoonBot(){
  if(!profileBridge.enabled)return;
  try{Object.assign(spoonBot,await fetchSpoonBot(profileBridge.config.botId,{base:env.SPOON_USER_API}),{checked:Date.now()});engine.spoonBotName=spoonBot.name;adoptSpoonName(store,spoonBot.name);}catch{}
}
// 프로필 연동이 켜져 있으면 시작 3초 후 한 번, 이후 10분마다 갱신합니다(unref: 이 타이머가 서버 종료를 막지 않음).
if(profileBridge.enabled){setTimeout(()=>void refreshSpoonBot(),3000).unref();setInterval(()=>void refreshSpoonBot(),600000).unref();}
// 후원 순간 캡처를 서버에 보관할 폴더와 한도(환경변수로 조절): 기본 data/captures · 방마다 최근 30일 · 1000장 · 3GB
spoon.captures.configure({dir:join(DATA,'captures'),maxFiles:Math.max(50,Math.min(100000,Number(env.CAPTURE_MAX_FILES)||1000)),retentionDays:Math.max(1,Math.min(3650,Number(env.CAPTURE_RETENTION_DAYS)||30)),maxBytes:Math.max(50*1024**2,(Number(env.CAPTURE_MAX_GB)||3)*1024**3)});
// 공개 "봇 호출 링크" 기능(bot-call.mjs).
const botCall=new BotCall(store,spoon);
const voice=new VoiceInbox(store.db,join(DATA,'voice'));
// PUBLIC_DEMO=1이면 로그인 없이 "나만의 테스트 라디오"를 열 수 있는 공개 체험을 켭니다(실제 방송과 완전히 분리된 sandbox).
const publicDemo=env.PUBLIC_DEMO==='1'||env.PUBLIC_DEMO==='true';
const sandbox=publicDemo?new PublicSandbox(join(DATA,'preview-voice'),{region:spoonRegion(env)}):null;
// 명령어 없는 자유 대화도 이 한도를 씁니다. 방송당 하루 기본 300회, 서버 전체 하루 기본 1,000회이며 한도가 차면 AI 대신 규칙 기반 대답으로 이어갑니다.
// AI 사용 한도 환경값을 1~1000000 정수로 검증합니다(잘못되면 서버 시작 실패). 한도가 차면 AI 대신 규칙 기반 대답으로 넘어갑니다.
const aiLimit=(name,fallback)=>{const value=env[name]===undefined||env[name]===''?fallback:Number(env[name]);if(!Number.isSafeInteger(value)||value<1||value>1000000)throw Error(name+'은 1~1000000 정수여야 합니다.');return value;};
// AI 대화 도우미 설정. 키가 없으면 configured=false 로 동작하며, OPENAI_API_BASE 로 호환 서버도 지정할 수 있습니다.
const ai=new AIChat({key:env.OPENAI_API_KEY,model:env.OPENAI_MODEL||'gpt-4.1-mini',baseUrl:env.OPENAI_API_BASE||'https://api.openai.com',effort:/^(minimal|low|medium|high|none)$/.test(env.OPENAI_REASONING_EFFORT||'')?env.OPENAI_REASONING_EFFORT:'',dailyLimit:aiLimit('AI_DAILY_LIMIT',300),globalLimit:aiLimit('AI_GLOBAL_LIMIT',1000)});
const weatherSource=env.WEATHER_SOURCE||'kma';
// 날씨·맛집·여행 정보 서비스. 기상청 사용 시 DB에 예보를 쌓습니다. 날씨 프록시 키는 배포 폴더의 키 파일에서 읽으며 코드에 적지 않습니다.
const lifestyle=new Lifestyle({clientId:env.NAVER_CLIENT_ID,clientSecret:env.NAVER_CLIENT_SECRET,provider:env.NAVER_SEARCH_PROVIDER||'hub',weatherSource,weatherDb:weatherSource==='kma'?new WeatherDb(store.db):null,kmaKey:env.KMA_SERVICE_KEY||'',kmaBase:env.KMA_API_BASE||'',kmaKeyParam:env.KMA_API_KEY_PARAM||'',defaultRegion:env.WEATHER_DEFAULT_REGION||'',weatherProxyURL:env.WEATHER_PROXY_URL||'',weatherProxyKey:env.WEATHER_PROXY_URL&&existsSync(join(ROOT,'deploy','gateway-router.key'))?readFileSync(join(ROOT,'deploy','gateway-router.key'),'utf8').trim():''});
lifestyle.ai=ai;lifestyle.log=message=>console.warn(new Date().toISOString()+' [weather] '+message);engine.lifestyle=lifestyle;if(sandbox)sandbox.services.engine.lifestyle=lifestyle;
// 기상청 동네예보를 1시간마다 수집해 DB에 스냅샷·일별 기록을 쌓습니다(질문이 없어도 새벽 발표분의 오늘 최저기온을 놓치지 않기 위함).
if(weatherSource==='kma'){const collect=()=>lifestyle.collectWeather().catch(()=>{});setTimeout(collect,15000).unref();setInterval(collect,3600000).unref();}
// 방 채팅(청취자와 DJ의 웹 채팅) 인스턴스를 store별로 하나만 만들어 재사용합니다(체험 sandbox의 store와 섞이지 않게 WeakMap).
const chats=new WeakMap();function chatFor(store){if(!chats.has(store))chats.set(store,new RoomChat(store));return chats.get(store);}
// 실제 방송용 서비스 묶음. 체험 방은 sandbox.services 를 씁니다.
const liveServices={store,engine,spoon,voice};
// 곡 제목 -> YouTube 영상 검색, 음악 링크(멜론·스포티파이 등) 해석기를 engine 에 연결합니다(체험 engine에도 동일하게 연결).
const youtubeSearch=new YouTubeSearch({key:env.YOUTUBE_API_KEY||''});const musicLinks=new MusicLinkResolver();engine.searchSong=title=>youtubeSearch.find(title);engine.resolveMusicLink=url=>musicLinks.resolve(url);engine.publicUrl=env.PUBLIC_URL;if(sandbox){sandbox.services.engine.searchSong=engine.searchSong;sandbox.services.engine.resolveMusicLink=engine.resolveMusicLink;sandbox.services.engine.publicUrl=env.PUBLIC_URL;}
// 방 ID로 서비스 묶음 선택: "preview-"로 시작하는 체험 방이면 sandbox, 아니면 실제 서비스.
const servicesFor=room=>sandbox?.has(room)?sandbox.services:liveServices;
// 데모/체험 방인지 판별(로컬 데모 방 'demo' 또는 sandbox 방). 데모 방에서는 실제 스푼 연동 기능이 막힙니다.
const isDemo=room=>room==='demo'||!!sandbox?.has(room);
// 로컬 개발 모드에서만 'demo' 방을 미리 만듭니다(운영에서는 만들지 않음).
const demoId='demo';if(!production)store.create(demoId,'나의 첫 라디오');
const memberAdmins=adminIds(env.RADIOMATE_ADMIN_SPOON_IDS);
setupCommunity(store.db);
const members=memberRoutes({store,spoon,env,production,session,requireSession,isDemo,rateLimit,reply});
const builtInAudioPaths=new Set(builtInTracks.map(track=>track.url));
// 로그인 세션 저장소, oauth: 진행 중인 스푼 연결 요청(state 해시 -> 정보, 10분 유효), attempts: 요청 횟수 제한용 카운터.
const sessions=new Sessions(store.db,{key:env.TOKEN_KEY,volatile:isDemo}),oauth=new Map(),attempts=new BoundedRateLimits();
function rateLimit(res,scope,key,limit,message='요청이 너무 많습니다. 잠시 후 다시 시도해주세요.'){const result=attempts.take(scope,key,limit);if(!result.allowed){res.setHeader('Retry-After',String(result.retryAfter));throw Object.assign(Error(message),{status:429});}}
// 안드로이드 앱 로그인 일회용 코드.
const androidAuth=new AndroidAuth();
// PC에서 발급해 폰으로 로그인을 넘기는 일회용 코드(스푼 연결 동의가 있는 방만).
const mobileLink=new MobileLink({authorized:room=>!!store.db.prepare('SELECT 1 FROM tokens WHERE room=?').get(room)&&!!store.load(room)});
// SHA-256 hex. 세션 쿠키 값·OAuth state를 서버 저장소에는 해시로만 두기 위해 씁니다(저장소가 유출돼도 쿠키를 재현할 수 없음).
const digest=x=>createHash('sha256').update(x).digest('hex');
// 요청 쿠키의 studio 값을 해시해 세션 저장소 키로 만듭니다.
function sessionKey(req){return studioSessionKey(req.headers.cookie);}
// 현재 요청의 세션(없거나 만료·방 삭제면 null).
function session(req){const key=sessionKey(req);if(!key)return null;const s=sessions.get(key);return s&&s.expires>Date.now()&&servicesFor(s.room).store.load(s.room)?s:null;}
// 새 로그인 세션을 만들고 쿠키를 심습니다. 기본 12시간(체험은 1시간). 쿠키 값은 32바이트 난수, csrf 토큰은 별도 난수입니다.
function newSession(req,res,room,lifetime=12*3600000){const value=randomBytes(32).toString('hex'),s={room,csrf:randomBytes(24).toString('hex'),expires:Date.now()+lifetime};sessions.set(digest(value),s);const old=sessionKey(req);if(old)sessions.delete(old);// 로그인 쿠키를 앞에 두고 앞서 등록한 OAuth 상태 쿠키 만료도 유지한다.
  const login=`studio=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${Math.floor(lifetime/1000)}${production?'; Secure':''}`;
  res.setHeader('Set-Cookie',[login].concat(res.getHeader('Set-Cookie')||[]));return s;}
// JSON 응답 도우미. no-store 로 캐시를 막습니다.
function reply(res,status,data){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data));}
// JSON 본문 읽기(http-utils.mjs)의 별칭.
const body=readJSON;
// 관리자 API 공통 관문: 다른 출처의 브라우저를 거부하며, 유효 세션 및 변경 요청의 CSRF 토큰을 검사한다.
function requireSession(req){if(crossOriginBrowser(req.headers,env.PUBLIC_URL))throw Object.assign(Error('허용되지 않은 출처입니다.'),{status:403});const s=session(req);if(!s)throw Object.assign(Error('로그인이 필요합니다.'),{status:401});if(req.method!=='GET'){
  const a=Buffer.from(req.headers['x-csrf-token']||''),b=Buffer.from(s.csrf);if(a.length!==b.length||!timingSafeEqual(a,b))throw Object.assign(Error('새로고침 후 다시 시도해주세요.'),{status:403});
}return s;}
// 동시 편집 충돌 방지(낙관적 잠금): 화면이 읽은 settingsRevision 이 현재와 다르면 409. 다른 탭·채팅 명령으로 바뀐 설정을 덮어쓰지 않기 위함.
function checkSettingsRevision(room,expected){
  if(!Number.isSafeInteger(expected)||expected!==(room.settingsRevision||0))throw Object.assign(Error('다른 탭이나 채팅에서 설정이 변경되었습니다. 입력 내용을 확인하고 새로고침한 뒤 다시 수정해 주세요.'),{status:409});
}
// 자동 운영 관리자(외부 프로세스)가 남긴 상태 파일을 읽어 화면에 보여 줍니다. 오류 내용은 그대로 노출하지 않고 고정 문구로 바꿉니다.
function automationRuntime(){try{const data=JSON.parse(readFileSync(join(STATE_DIR,'automation-status.json'),'utf8'));return {enabled:data.enabled===true,localHealthy:data.localHealthy===true,tunnelHealthy:data.tunnelHealthy===true,gatewayHealthy:data.gatewayHealthy===true,checkedAt:Number(data.checkedAt)||0,lastError:data.lastError?'복구 또는 연결 확인 중':null};}catch{return {enabled:false};}}
// 화면에 내려줄 방 데이터 조립. 방 상태에 연결 요약·로그·대기열·백업 목록 등을 덧붙이며, 내부 비밀(토큰 등)은 포함하지 않습니다. 체험 방은 실제 연동 정보를 비활성 값으로 바꿉니다.
function safeRoom(room){const {store,spoon,engine:roomEngine}=servicesFor(room);const r=store.load(room);return {...r,guided:undefined,departureWatch:undefined,plan:planSummary(r,Date.now()),botApp:isDemo(room)?{saved:false,active:false,hint:''}:spoon.botAppStatus(room),profileSync:isDemo(room)?{enabled:false,online:false,state:'disabled'}:profileBridge.status(room),choiceProgress:roomEngine.liveSummary(r,Date.now()),captureStatus:isDemo(room)?null:spoon.captures.diagnostics(room),systemAutomation:isDemo(room)?{enabled:false}:automationRuntime(),id:isDemo(room)?'demo':r.id,connection:isDemo(room)?'테스트 모드 · 실제 방송 미연결':spoon.status.get(room)||'미연결',djStatus:activeDjStatus(r,Date.now()),djLabel:djLabel(r),connect:isDemo(room)?null:connectionView(r,spoon.connectionInfo(room)),logs:store.logs(room),botStats:botStats(store.db,room,Date.now()),outbox:spoon.outbox.list(room),backups:store.db.prepare('SELECT id,time,reason FROM backups WHERE room=? ORDER BY time DESC LIMIT 20').all(room).map(x=>({...x,reason:backupLabel(x.reason)}))};}
// HTTP 서버 본체. 모든 요청이 이 하나의 핸들러를 지나며, try 안에서 라우트를 위에서부터 차례로 검사합니다.
const server=createServer(async(req,res)=>{
  res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','strict-origin-when-cross-origin');res.setHeader('X-Frame-Options','DENY');
  res.setHeader('Permissions-Policy','payment=(), usb=()');
  if(production)res.setHeader('Strict-Transport-Security','max-age=31536000');
  if(proxyKey&&!(req.method==='GET'&&['/ready','/health'].includes(req.url))){
    const provided=req.headers['x-radiomate-proxy'];
    if(typeof provided!=='string'||!/^[a-f0-9]{64}$/.test(provided)||!timingSafeEqual(Buffer.from(provided),Buffer.from(proxyKey))){
      res.writeHead(403,{'Cache-Control':'no-store'});res.end();return;
    }
    delete req.headers['x-radiomate-proxy'];
  }
  // CSP(콘텐츠 보안 정책): 같은 출처 + YouTube 플레이어만 허용하고 프레임 삽입·외부 연결을 막습니다. 새 외부 스크립트/이미지를 쓰려면 여기에 추가해야 합니다.
  res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self' https://www.youtube.com https://s.ytimg.com; frame-src https://www.youtube.com https://www.youtube-nocookie.com; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self' blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self'");
  try{
    // 이후 코드(음성 접수 제한 등)가 쓰도록 요청 객체에 클라이언트 IP를 붙입니다.
    req.clientIp=clientIp(req);
    const url=new URL(req.url,env.PUBLIC_URL),path=url.pathname;
    if(path.startsWith('/api/')||path.startsWith('/oauth/')){res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');}
    if(path==='/api/session'||path.startsWith('/api/admin/')||path.startsWith('/api/member/')||path.startsWith('/api/community/')||path==='/api/demo'||path.startsWith('/api/mobile/')||path==='/api/android/exchange'){
      res.setHeader('Cross-Origin-Resource-Policy','same-origin');
      res.setHeader('Vary','Origin, Sec-Fetch-Site');
      if(crossOriginBrowser(req.headers,env.PUBLIC_URL))throw Object.assign(Error('허용되지 않은 출처입니다.'),{status:403});
    }
    // [공개·비밀 링크] /broadcast-overlay/<토큰>은 OBS 브라우저 소스 화면입니다. 토큰이 유효해야 화면을 내려줍니다.
    const broadcastPage=/^\/broadcast-overlay\/([A-Za-z0-9_-]{43})$/.exec(path);
    if(broadcastPage&&req.method==='GET'){
      broadcastOverlay.resolve(broadcastPage[1]);
      res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');
      res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(readFileSync(join(ROOT,'public','broadcast-overlay.html')));return;
    }
    // [공개·비밀 링크] 공개 API에는 개인정보 없는 방송 상태·활동·실제 코드 발췌만 담습니다.
    const broadcastApi=/^\/api\/broadcast-overlay\/([A-Za-z0-9_-]{43})$/.exec(path);
    if(broadcastApi&&req.method==='GET'){
      res.setHeader('Referrer-Policy','no-referrer');reply(res,200,broadcastOverlay.snapshot(broadcastApi[1]));return;
    }
    // ===== 1) 확장 프로그램·외부 기기용 라우트 =====
    // 라우팅 방식: Express 같은 프레임워크 없이 path(요청 주소)와 req.method(GET/POST 등)를 if문으로 차례로 비교합니다. 맞는 곳에서 reply(...)로 응답하고 return 하므로 아래 줄은 실행되지 않습니다.
    // 정규식 {43}은 "43글자"라는 뜻입니다. 32바이트 난수를 base64url로 바꾸면 43자(영문·숫자·-·_)가 되어, 길이와 문자를 먼저 검사해 엉뚱한 주소를 빨리 걸러 냅니다.
    // [운영 PC의 프로필 연동 확장용] POST /api/profile-bridge/claim(작업 가져오기), /result(결과 보고). 인증: Authorization: Bearer <프로필 연동 키>. 키가 없거나 틀리면 401.
    if(path.startsWith('/api/profile-bridge/')){
      if(req.method!=='POST')throw Object.assign(Error('POST 요청이 필요합니다.'),{status:405});
      profileBridge.authorize(req.headers.authorization);
      if(path==='/api/profile-bridge/claim'){await readJSON(req,{limit:1000});reply(res,200,{job:profileBridge.claim()});return;}
      if(path==='/api/profile-bridge/result'){profileBridge.finish(await readJSON(req,{limit:2000}));reply(res,200,{ok:true});return;}
      throw Object.assign(Error('지원하지 않는 요청입니다.'),{status:404});
    }
    // [공개] 프로필 연동 확장 프로그램 ZIP 다운로드(GET).
    if(path==='/extensions/profile-bridge.zip'&&req.method==='GET'){
      const data=profileExtensionZip(ROOT);res.writeHead(200,{'Content-Type':'application/zip','Content-Disposition':'attachment; filename="radiomate-profile-bridge.zip"','Cache-Control':'no-store'});res.end(data);return;
    }
    // [캡처 확장용] GET /api/screen-capture/events?after=N : 새 후원 이벤트 폴링. 인증: Bearer 캡처 토큰(43자). 만료·해제되면 401.
    if(path==='/api/screen-capture/events'){
      if(req.method!=='GET')throw Object.assign(Error('허용되지 않은 요청입니다.'),{status:405});
      const bearer=/^Bearer ([A-Za-z0-9_-]{43})$/.exec(req.headers.authorization||''),room=bearer&&spoon.captures.resolve(bearer[1]);
      if(!room)throw Object.assign(Error('캡처 연결이 만료되었거나 해제되었습니다. DJ 화면에서 다시 연결해주세요.'),{status:401});
      const after=Number(url.searchParams.get('after')||0);if(!Number.isSafeInteger(after)||after<0)throw Error('조회 위치가 올바르지 않습니다.');
      res.setHeader('Referrer-Policy','no-referrer');reply(res,200,spoon.captures.list(room,after));return;
    }
    // [캡처 확장용] POST /api/screen-capture/upload : PNG 업로드(최대 8MB). 메타 정보는 x-capture-* 헤더로 받습니다.
    if(path==='/api/screen-capture/upload'){
      // 확장 기능이 찍은 PNG 한 장을 올립니다. 로그인 쿠키가 아니라 캡처 연결 토큰으로만 인증하므로 다른 사이트가 대신 보낼 수 없습니다.
      if(req.method!=='POST')throw Object.assign(Error('허용되지 않은 요청입니다.'),{status:405});
      const bearer=/^Bearer ([A-Za-z0-9_-]{43})$/.exec(req.headers.authorization||''),room=bearer&&spoon.captures.resolve(bearer[1]);
      if(!room)throw Object.assign(Error('캡처 연결이 만료되었거나 해제되었습니다. DJ 화면에서 다시 연결해주세요.'),{status:401});
      if(String(req.headers['content-type']||'').split(';')[0].trim().toLowerCase()!=='image/png')throw Object.assign(Error('PNG 이미지(Content-Type: image/png)만 올릴 수 있습니다.'),{status:415});
      const header=name=>String(req.headers[name]||''),decode=value=>{try{return decodeURIComponent(value).slice(0,200);}catch{return '';}};
      const bytes=await readBytes(req,{limit:8*1024*1024});
      res.setHeader('Referrer-Policy','no-referrer');
      reply(res,201,spoon.captures.save(room,{eventId:header('x-capture-event'),frame:Number(header('x-capture-frame')),amount:Number(header('x-capture-amount')),time:Number(header('x-capture-time')),nickname:decode(header('x-capture-nick'))},bytes));return;
    }
    // [캡처 확장용] POST /api/screen-capture/video : WebM 영상 업로드(최대 50MB).
    if(path==='/api/screen-capture/video'){
      // 확장 기능이 녹화한 후원 순간 영상(WebM) 한 개를 올립니다. 사진과 같은 연결 토큰으로만 인증합니다.
      if(req.method!=='POST')throw Object.assign(Error('허용되지 않은 요청입니다.'),{status:405});
      const bearer=/^Bearer ([A-Za-z0-9_-]{43})$/.exec(req.headers.authorization||''),room=bearer&&spoon.captures.resolve(bearer[1]);
      if(!room)throw Object.assign(Error('캡처 연결이 만료되었거나 해제되었습니다. DJ 화면에서 다시 연결해주세요.'),{status:401});
      if(String(req.headers['content-type']||'').split(';')[0].trim().toLowerCase()!=='video/webm')throw Object.assign(Error('WebM 영상(Content-Type: video/webm)만 올릴 수 있습니다.'),{status:415});
      const header=name=>String(req.headers[name]||''),decode=value=>{try{return decodeURIComponent(value).slice(0,200);}catch{return '';}};
      const bytes=await readBytes(req,{limit:50*1024*1024});
      res.setHeader('Referrer-Policy','no-referrer');
      reply(res,201,spoon.captures.saveVideo(room,{eventId:header('x-capture-event'),amount:Number(header('x-capture-amount')),time:Number(header('x-capture-time')),nickname:decode(header('x-capture-nick'))},bytes));return;
    }
    // ===== 2) 공개 링크형 라우트(주소의 43자 토큰이 곧 권한) =====
    // [봇 호출] GET /call/<토큰>: 호출 안내 화면(HTML). GET /api/bot-call-public/<토큰>: 연결 상태. POST: 다시 연결 시도 또는 {action:'device-code'}로 기기 입력용 코드 발급(Origin 검사 필수).
    const callPage=/^\/call\/[A-Za-z0-9_-]{43}\/?$/.test(path),publicCall=/^\/api\/bot-call-public\/([A-Za-z0-9_-]{43})$/.exec(path);
    if(callPage){
      if(req.method!=='GET')throw Object.assign(Error('허용되지 않은 요청입니다.'),{status:405});
      res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow'});res.end(readFileSync(join(ROOT,'public','invite.html')));return;
    }
    if(publicCall){
      const room=botCall.room(publicCall[1]);
      if(!room)throw Object.assign(Error('호출 링크가 만료되었거나 연결이 해제되었습니다. DJ가 새 링크를 발급해야 합니다.'),{status:404});
      if(req.method==='GET'){reply(res,200,botCall.status(room));return;}
      if(req.method!=='POST')throw Object.assign(Error('허용되지 않은 요청입니다.'),{status:405});
      if(req.headers.origin!==env.PUBLIC_URL)throw Object.assign(Error('호출 페이지에서 버튼을 눌러주세요.'),{status:403});
      rateLimit(res,'public-call',req.clientIp,30);
      const data=await readJSON(req);
      if(data.action==='device-code'){reply(res,200,botCall.deviceCode(room));return;}
      reply(res,200,await botCall.summon(room));return;
    }
    // [공개] POST /api/bot-call-code : 기기 입력 코드(10자) -> 호출 링크 주소 변환. IP당 분당 10회 제한.
    if(path==='/api/bot-call-code'){
      if(req.method!=='POST')throw Object.assign(Error('허용되지 않은 요청입니다.'),{status:405});
      if(req.headers.origin!==env.PUBLIC_URL)throw Object.assign(Error('호출 코드 입력 화면에서 요청해주세요.'),{status:403});
      // 용도별 제한 저장소를 분리하고 한도 초과 시 Retry-After와 429를 반환한다.
      rateLimit(res,'device-code',req.clientIp,10,'입력 횟수를 초과했습니다. 잠시 후 다시 시도해주세요.');
      const data=await readJSON(req),token=botCall.resolveCode(data.code);
      if(!token)throw Object.assign(Error('호출 코드가 올바르지 않거나 만료되었습니다. DJ가 새 코드를 확인해야 합니다.'),{status:404});
      reply(res,200,{url:env.PUBLIC_URL+'/call/'+token});return;
    }
    // [청취자 웹 채팅] GET/POST /api/chat-public/<토큰>: 공개 채팅 목록 조회/글 쓰기(POST는 Origin 검사, IP 기준 제한은 chat-room 쪽).
    const publicChat=/^\/api\/chat-public\/([A-Za-z0-9_-]{43})$/.exec(path);
    if(publicChat){
      res.setHeader('Referrer-Policy','no-referrer');const chat=chatFor(store),roomId=chat.resolve(publicChat[1]);
      if(req.method==='GET'){reply(res,200,chat.publicList(roomId));return;}
      if(req.method==='POST'){
        if(req.headers.origin!==env.PUBLIC_URL)throw Object.assign(Error('허용되지 않은 출처입니다.'),{status:403});
        const b=await body(req);reply(res,200,chat.send(roomId,b,req.clientIp));return;
      }throw Object.assign(Error('지원하지 않는 요청입니다.'),{status:405});
    }
    // [공개] GET /chat/<토큰> : 청취자 웹 채팅 화면(HTML).
    if(/^\/chat\/[A-Za-z0-9_-]{43}$/.test(path)&&req.method==='GET'){
      res.setHeader('Referrer-Policy','no-referrer');res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});res.end(readFileSync(join(ROOT,'public','chat.html')));return;
    }
    // [음성 접수] GET /api/voice-public/<토큰>: 접수 대상 DJ 이름·최대 크기. POST: 음성 파일 업로드(헤더 x-voice-*, 파일 종류·크기·횟수 검사는 voice.mjs).
    const voicePublic=/^\/api\/voice-public\/([a-f0-9]{64}|[A-Za-z0-9_-]{43})$/.exec(path);
    if(voicePublic){
      res.setHeader('Referrer-Policy','no-referrer');
      if(req.method==='GET'){const roomId=voice.resolve(voicePublic[1]);reply(res,200,{name:store.load(roomId).name,maxBytes:8388608});return;}
      if(req.method==='POST'){
        if(req.headers.origin&&req.headers.origin!==env.PUBLIC_URL)throw Object.assign(Error('허용되지 않은 출처입니다.'),{status:403});
        reply(res,201,await voice.upload(req,voicePublic[1]));return;
      }throw Object.assign(Error('지원하지 않는 요청입니다.'),{status:405});
    }
    // [공개] GET /v/<슬러그>(또는 옛 형식 /voice/<hex>) : 음성 접수 화면(HTML).
    if((/^\/voice\/[a-f0-9]{64}$/.test(path)||/^\/v\/[A-Za-z0-9_-]{43}$/.test(path))&&req.method==='GET'){
      res.setHeader('Referrer-Policy','no-referrer');res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});res.end(readFileSync(join(ROOT,'public','voice.html')));return;
    }
    // ===== 3) 공개 페이지·상태 =====
    // [공개] GET /privacy : 개인정보 처리방침. {{VOICE_DAYS}} 자리에 음성 보관 기간을 채워 넣습니다.
    if(path==='/privacy'&&req.method==='GET'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});res.end(readFileSync(join(ROOT,'public','privacy.html'),'utf8').replaceAll('{{VOICE_DAYS}}',voiceRetention?String(voiceRetention)+'일':'DJ가 삭제할 때까지'));return;}
    // [공개·읽기 전용] GET /api/source/tree : 보여 줄 수 있는 소스 파일 목록. GET /api/source/file?path=… : 목록에 있는 파일 하나의 글자.
    // 로그인 없이 볼 수 있지만(소스는 GitHub 에 공개), 한 IP 가 1분에 120번까지만 — 오래 켜 두는 방송 모드(파일을 이어서 여는 정도)는 넉넉하고 긁어 가기는 막아요.
    // 목록에 없는 경로는 404 라서 ../ 같은 경로 조작이나 .env 요청은 통하지 않아요.
    if((path==='/api/source/tree'||path==='/api/source/file')&&req.method==='GET'){
      rateLimit(res,'source',req.clientIp,120);
      res.setHeader('Cache-Control','no-cache');
      if(path==='/api/source/tree'){reply(res,200,sourceViewer.list());return;}
      const file=sourceViewer.read(url.searchParams.get('path'));if(!file)throw Object.assign(Error('볼 수 없는 파일이에요.'),{status:404});
      reply(res,200,file);return;
    }
    // [공개] GET /health : 살아 있는지 확인(모니터링·터널 점검용).
    if(path==='/health'){reply(res,200,{ok:true});return;}
    // /health는 프로세스 응답, /ready는 공용 서버의 필수 설정과 DB 조회 가능 여부를 구분한다.
    // 실제 Spoon 로그인 성공이나 개별 DJ의 연결 상태를 보장하지 않으며 계정·토큰·방 수를 공개하지 않는다.
    if(path==='/ready' && req.method==='GET'){
      let ready = false;
      try {
        store.db.prepare('SELECT 1 FROM tokens LIMIT 1').get(); // 신규 설치의 빈 테이블도 정상이다.
        ready = production && !publicDemo && spoon.configured();
      } catch { /* 임시 DB 오류는 아래의 503으로만 응답한다. */ }
      res.setHeader('Cache-Control','no-store');
      reply(res,ready?200:503,{ready});
      return;
    }
    // 스푼 OAuth의 userId가 rooms의 기본 키다. 연결 해제 시에는 보존되고 계정 삭제 시 제거된다.
    // 체험 방은 별도의 메모리 DB에 있다. 운영 DB에서는 로컬 데모와 빈 키도 제외한다.
    if(path==='/api/public/member-summary'||path==='/__radiomate/member-summary'){
      if(req.method!=='GET'){res.setHeader('Allow','GET');reply(res,405,{available:false});return;}
      try{
        const registeredDjs=registeredMemberCount(liveServices.store.db);
        reply(res,200,{available:true,registeredDjs,checkedAt:Date.now()});
      }catch{
        reply(res,503,{available:false});
      }
      return;
    }
    if(path.startsWith('/api/member/')){await members.route(req,res,url);return;}
    // 공동체 게시판·공개 동의 회원 명단. 테스트 계정은 운영 DB에 글을 쓸 수 없다.
    if(path.startsWith('/api/community/')){
      const route=path.slice('/api/community/'.length);
      const current=session(req),room=current&&!isDemo(current.room)?current.room:null,admin=!!room&&memberAdmins.has(String(room));
      if(req.method==='GET'){
        rateLimit(res,'community-read',req.clientIp,90);
        const page=Number(url.searchParams.get('page')??0);
        if(route==='posts'){reply(res,200,listPosts(store.db,{page,category:url.searchParams.get('category')??'',room,admin}));return;}
        if(route==='directory'){reply(res,200,publicDirectory(store.db,page));return;}
        if(route==='self'){reply(res,200,memberState(store.db,room,admin));return;}
      }
      if(req.method==='POST'&&(route==='posts'||route==='directory')){
        const active=requireSession(req);
        if(isDemo(active.room)||!room){reply(res,403,{error:'실제 스푼 계정으로 로그인해 주세요.'});return;}
        rateLimit(res,'community-write',room,12);
        rateLimit(res,'community-write-ip',req.clientIp,40);
        const b=await readJSON(req,{limit:16384});
        if(route==='posts'){reply(res,b.action==='create'?201:200,writePost(store.db,room,b,{admin}));return;}
        reply(res,200,updateDirectory(store.db,room,b.visible));return;
      }
      res.setHeader('Allow','GET, POST');reply(res,405,{error:'지원하지 않는 게시판 요청입니다.'});return;
    }
    // 운영자 전용 등록 명단: 공개 집계 API와 분리하고 일반 DJ·체험 계정을 거부한다.
    if(path==='/api/admin/registered-members'){
      if(req.method!=='GET'){res.setHeader('Allow','GET');reply(res,405,{error:'GET 요청만 지원합니다.'});return;}
      const s=requireSession(req);
      if(isDemo(s.room)||!memberAdmins.has(String(s.room))){reply(res,403,{error:'운영자 계정만 가입자 명단을 확인할 수 있습니다.'});return;}
      rateLimit(res,'registered-members',sessionKey(req),30);
      const page=Number(url.searchParams.get('page')??0);
      if(!Number.isSafeInteger(page)||page<0){reply(res,400,{error:'올바른 페이지를 입력해 주세요.'});return;}
      try{reply(res,200,registeredMemberPage(liveServices.store.db,page));}
      catch{reply(res,503,{error:'가입자 명단을 조회할 수 없습니다.'});}
      return;
    }
    // ===== 운영자 전용 (OPERATOR_TOKEN) =====
    // 인증: Authorization: Bearer <OPERATOR_TOKEN 환경변수>. 토큰이 없거나 24자 미만이면 이 주소들 자체가 없는 것처럼(404) 동작합니다.
    // 토큰은 해시로 비교하고 응답·로그에 남기지 않습니다. 인증을 통과하면 true, 아니면 알맞은 응답(404/401)을 보내고 false 를 돌려줍니다.
    const operatorOk=()=>{
      const token=String(env.OPERATOR_TOKEN||'');
      if(token.length<24){reply(res,404,{error:'없는 주소입니다.'});return false;}
      rateLimit(res,'operator',req.clientIp,30);
      const given=/^Bearer (.+)$/.exec(req.headers.authorization||'')?.[1]||'',digest=x=>createHash('sha256').update(x).digest();
      if(!timingSafeEqual(digest(given),digest(token))){reply(res,401,{error:'인증이 필요합니다.'});return false;}
      return true;
    };
    // [운영자 전용] POST /api/operator/plan {room, plan:'pro'|'free', days?} : 방에 프로 플랜을 주거나 거둡니다(days 비우면 무기한, 이미 프로면 만료일에서 연장).
    if(path==='/api/operator/plan'&&req.method==='POST'){
      if(!operatorOk())return;
      const b=await readJSON(req,{limit:2000}),room=String(b.room||'');
      if(room===demoId||!liveServices.store.ids().includes(room))throw Error('방을 찾을 수 없습니다.');
      let result;liveServices.store.transaction(room,r=>{result=grantPlan(r,b.plan,b.days==null?null:Number(b.days));liveServices.store.log(room,'operator','plan-grant',{plan:result.plan,until:result.until},Date.now());});
      reply(res,200,{ok:true,...result});return;
    }
    // [운영자 전용] GET /api/operator/plans : 모든 방(데모 제외)의 방ID·이름·플랜·만료·남은 일수·체험 사용 여부를 만료 임박 순으로. 그 밖의 방 정보는 내보내지 않습니다.
    if(path==='/api/operator/plans'&&req.method==='GET'){
      if(!operatorOk())return;
      const rooms=liveServices.store.ids().filter(id=>id!==demoId).map(id=>liveServices.store.load(id)).filter(Boolean);
      reply(res,200,{ok:true,enforced:plansEnforced(),rooms:operatorRows(rooms,Date.now())});return;
    }
    // [공개] 후원 화면 캡처 확장 프로그램 ZIP 다운로드.
    if(path==='/extensions/donation-capture.zip'&&req.method==='GET'){
      res.writeHead(200,{'Content-Type':'application/zip','Content-Disposition':'attachment; filename="radiomate-donation-capture.zip"','Cache-Control':'no-store'});res.end(captureExtensionZip(ROOT));return;
    }
    // [공개] GET /android : 안드로이드 앱 안내 화면.
    if(path==='/android'&&req.method==='GET'){
      res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});res.end(readFileSync(join(ROOT,'public','android.html')));return;
    }
    // [공개] 안드로이드 설치 파일(APK) 배포(GET/HEAD). 파일이 없으면 404 안내.
    if(path==='/android/RadioMate.apk'&&(req.method==='GET'||req.method==='HEAD')){
      const apk=join(ROOT,'output','android','RadioMate-1.0.0.apk');
      if(!existsSync(apk)){reply(res,404,{error:'앱 배포 파일이 준비되지 않았습니다. 운영자에게 문의해주세요.'});return;}
      const data=readFileSync(apk);res.writeHead(200,{'Content-Type':'application/vnd.android.package-archive','Content-Disposition':'attachment; filename="RadioMate-1.0.0.apk"','Content-Length':data.length,'Cache-Control':'no-store'});res.end(req.method==='HEAD'?undefined:data);return;
    }
    // ===== 4) 로그인 연결 라우트 =====
    // [공개·코드 인증] POST /api/mobile/preview, /api/mobile/exchange : PC에서 발급한 모바일 연결 코드(예: M-XXXXX-XXXXX)로 폰에서 로그인. preview는 확인만, exchange는 코드를 소모하고 세션 쿠키를 발급합니다. IP당 분당 10회 제한, Origin 검사.
    if(['/api/mobile/preview','/api/mobile/exchange'].includes(path)&&req.method==='POST'){
      if(req.headers.origin!==env.PUBLIC_URL)throw Object.assign(Error('모바일 연결 화면에서 요청해주세요.'),{status:403});
      rateLimit(res,'mobile-link',req.clientIp,10);
      const data=await readJSON(req,{limit:2048}),entry=mobileLink.preview(data.code),dj=store.load(entry.room).name;
      if(path==='/api/mobile/preview'){reply(res,200,{dj,expiresAt:entry.expiresAt});return;}
      const room=mobileLink.redeem(data.code);newSession(req,res,room);reply(res,200,{ok:true,dj});return;
    }
    // [공개·코드 인증] POST /api/android/exchange : 앱이 받은 일회용 code와 verifier(PKCE)로 세션 발급. IP당 분당 20회 제한.
    if(path==='/api/android/exchange'&&req.method==='POST'){
      if(req.headers.origin&&req.headers.origin!==env.PUBLIC_URL)throw Object.assign(Error('허용되지 않은 출처입니다.'),{status:403});
      rateLimit(res,'android',req.clientIp,20);
      const b=await body(req),room=androidAuth.redeem(b.code,b.verifier);newSession(req,res,room);reply(res,200,{ok:true});return;
    }
    // [공개] /listener/* : 청취자 음성 확장 화면 파일 목록(허용 목록에 있는 파일만 제공해 경로 조작을 막음).
    const listenerFiles={'/listener/':'panel.html','/listener/panel.css':'panel.css','/listener/panel.mjs':'panel.mjs','/listener/speech.mjs':'speech.mjs','/listener/shared.mjs':'shared.mjs','/listener/icon.png':'icon.png','/listener/guide.html':'guide.html'};
    if(req.method==='GET'&&Object.hasOwn(listenerFiles,path)){
      const name=listenerFiles[path];res.writeHead(200,{'Content-Type':name.endsWith('.mjs')?'text/javascript; charset=utf-8':name.endsWith('.css')?'text/css; charset=utf-8':name.endsWith('.png')?'image/png':'text/html; charset=utf-8','Cache-Control':'no-cache'});res.end(readFileSync(join(ROOT,'extensions','listener-voice',name)));return;
    }
    // [공개] GET /api/session : 로그인 여부·csrf 토큰·기능 설정 요약. 화면이 시작할 때 가장 먼저 부르며, 로그인 안 했으면 loggedIn:false 만 의미 있는 값입니다.
    if(path==='/api/session'&&req.method==='GET'){const s=session(req);reply(res,200,{loggedIn:!!s,room:s?.room,csrf:s?.csrf,demo:!production||publicDemo,testing:isDemo(s?.room),publicDemo,chargeRegion:spoonRegion(env),configured:spoon.configured(),youtubeSearchConfigured:!!env.YOUTUBE_API_KEY,defaults:defaults()});return;}
    // [공개] POST /api/demo : 연습 세션 시작. 공개 체험(PUBLIC_DEMO)이면 sandbox 방을 새로 만들고(IP당 분당 5회), 아니면 로컬 개발 모드에서 이 PC(루프백)에서만 허용합니다. 운영(production)에서 PUBLIC_DEMO가 꺼져 있으면 이 경로는 존재하지 않습니다.
    if(path==='/api/demo'&&req.method==='POST'&&(!production||publicDemo)){
      if(req.headers.origin&&req.headers.origin!==env.PUBLIC_URL)throw Error('허용되지 않은 출처입니다.');
      if(publicDemo){
        const current=session(req);if(current&&sandbox.has(current.room)){reply(res,200,{csrf:current.csrf});return;}
        rateLimit(res,'preview',req.clientIp,5);
        const room=sandbox.create(),s=newSession(req,res,room,3600000);reply(res,200,{csrf:s.csrf});return;
      }
      const remote=req.socket.remoteAddress||'';if(!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(remote))throw Error('테스트 모드는 이 PC에서만 가능합니다.');
      const s=newSession(req,res,demoId);reply(res,200,{csrf:s.csrf});return;
    }
    // [공개] GET /oauth/start : 스푼 OAuth 시작. state(난수)를 만들어 서버에는 해시만 저장하고, 같은 값을 HttpOnly 쿠키(/oauth 경로 한정, 10분)로 브라우저에 심은 뒤 스푼 동의 화면으로 302 이동합니다. 옵션: app_challenge(앱 PKCE), bot=own(내 봇 앱으로 재연결, 로그인 필요), handle(@아이디 표시용), return_to=invite.
    if(path==='/oauth/start'&&req.method==='GET'){
      rateLimit(res,'oauth-start',req.clientIp,20);
      if(!spoon.configured())throw Error('서버의 SPOON_CLIENT_ID와 SPOON_CLIENT_SECRET을 설정해주세요.');
      const appChallenge=url.searchParams.get('app_challenge')||'';
      if(appChallenge&&!AndroidAuth.validChallenge(appChallenge))throw Error('올바르지 않은 앱 연결 요청입니다.');
      // ?bot=own → 로그인한 DJ가 저장해 둔 자기 봇 계정 앱으로 다시 연결
      let ownRoom='';
      if(url.searchParams.get('bot')==='own'){const s=session(req);if(!s||isDemo(s.room))throw Error('먼저 DJ 계정으로 연결한 뒤 관리 화면의 「내 봇 계정」에서 다시 연결해주세요.');if(!spoon.botApp(s.room))throw Error('내 봇 계정 앱의 Client ID·Secret을 먼저 저장해주세요.');ownRoom=s.room;}
      const rawHandle=(url.searchParams.get('handle')||'').trim(),handle=spoonHandle(rawHandle);
      if(rawHandle&&!handle)throw Error('스푼 @아이디를 확인해주세요. 글자, 숫자, _, ., -를 사용할 수 있습니다.');
      if(oauth.size>=2000)throw Object.assign(Error('연결 요청이 많습니다. 잠시 후 다시 시도해주세요.'),{status:429});
      // state = CSRF(다른 사이트가 사용자를 속여 연결을 시작시키는 공격) 방지용 난수. 같은 값이 (a) 스푼 동의 화면 주소와 (b) 브라우저 쿠키로 따로 가서, 콜백에서 둘이 일치해야 "이 브라우저에서 시작한 요청"임을 확인합니다.
      // 서버 메모리(oauth Map)에는 digest(state)만 두고 10분(10*60000ms) 유효하며, 요청 정보(앱 연결 PKCE challenge·@아이디·내 봇 방·돌아갈 주소)를 함께 기억합니다. 쿠키 Max-Age=600은 초 단위 10분입니다.
      // 마지막 줄: client_id는 내 봇 앱이면 DJ의 앱, 아니면 서버 공용 앱 ID. scope는 요청할 권한 목록. 302는 "다른 주소로 이동하라"는 응답 코드이며 Location이 스푼 동의 화면입니다.
      const state=randomBytes(32).toString('hex');oauth.set(digest(state),{expires:Date.now()+10*60000,appChallenge,handle,ownRoom,ownSession:ownRoom?sessionKey(req):null,returnTo:url.searchParams.get('return_to')==='invite'?'/invite':url.searchParams.get('return_to')==='guide'?'/studio-guide#account':'/'});res.setHeader('Set-Cookie',`${oauthCookieName(state)}=${state}; HttpOnly; SameSite=Lax; Path=/oauth; Max-Age=600${production?'; Secure':''}`);console.log('oauth: authorization-started');
      const q=new URLSearchParams({response_type:'code',client_id:ownRoom?spoon.botApp(ownRoom).clientId:env.SPOON_CLIENT_ID,redirect_uri:`${env.PUBLIC_URL}/oauth/callback`,scope:oauthScope(env),state});res.writeHead(302,{Location:`https://developers.spooncast.net/${spoonRegion(env)}/oauth/authorize?${q}`});res.end();return;
    }
    // [공개] GET /oauth/callback : 스푼이 돌려보내는 주소. 순서: state 유효·미사용 확인 -> 쿠키로 같은 브라우저 확인 -> state 즉시 폐기(재사용 방지) -> 오류 처리 -> code를 토큰으로 교환해 방 연결(spoon.connect) -> 앱 흐름이면 일회용 코드가 담긴 안내 화면, 아니면 세션 쿠키 발급 후 이동. 실패 시 맨 아래 catch 에서 전용 실패 페이지를 보여 줍니다.
    if(path==='/oauth/callback'&&req.method==='GET'){
      const state=url.searchParams.get('state')||'';
      const pending=oauthCookieName(state)?oauth.get(digest(state)):null;
      if(!pending||pending.expires<Date.now())throw Object.assign(Error('연결 요청이 만료되었거나 이미 처리되었습니다. DJ 연결을 다시 시작해주세요.'),{oauthReason:'expired-or-used'});
      if(!oauthCookieMatches(req.headers.cookie,state))throw Object.assign(Error('연결을 시작한 브라우저를 확인할 수 없습니다. 앱·다른 브라우저로 이동했거나 쿠키가 차단되었을 수 있습니다. 같은 브라우저에서 DJ 연결을 다시 시작해주세요.'),{oauthReason:'browser-cookie-missing'});
      oauth.delete(digest(state));
      res.appendHeader('Set-Cookie',`${oauthCookieName(state)}=; HttpOnly; SameSite=Lax; Path=/oauth; Max-Age=0${production?'; Secure':''}`);
      if(pending.ownRoom&&(sessionKey(req)!==pending.ownSession||session(req)?.room!==pending.ownRoom))throw Object.assign(Error('DJ 로그인 세션이 변경되었습니다. 다시 연결해주세요.'),{status:403,oauthReason:'session-changed'});
      if(url.searchParams.has('error'))throw oauthProviderError(url.searchParams.get('error'));
      const code=url.searchParams.get('code');if(!code)throw Error('스푼 연결이 취소되었습니다.');
      const room=await spoon.connect(code,{handle:pending.handle,ownRoom:pending.ownRoom});
      console.log('oauth: DJ-authorized');
      if(pending.appChallenge){
        const appCode=androidAuth.issue(room,pending.appChallenge);
        res.setHeader('Referrer-Policy','no-referrer');res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});
        res.end(`<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>라디오메이트 앱 연결</title><body style="font-family:sans-serif;background:#fff4fa;padding:40px;text-align:center"><h1>DJ 계정 연결 완료</h1><p>2분 안에 아래 버튼으로 앱에 돌아가세요.</p><p><a style="display:inline-block;padding:20px;background:#a94778;color:white;border-radius:18px" href="radiomate://auth?code=${appCode}">라디오메이트 앱으로 돌아가기</a></p><p>앱이 열리지 않으면 설치 여부를 확인하고 앱에서 다시 연결해주세요.</p></body></html>`);return;
      }
      newSession(req,res,room);res.writeHead(302,{Location:pending.returnTo||'/'});res.end();return;
    }
    // ===== 5) 관리자(DJ) API =====
    // 여기부터 /api/* 는 모두 로그인 세션 필수입니다(requireSession: 세션 쿠키 + POST는 Origin·CSRF). roomId는 세션이 가리키는 본인 방이며, 다른 방의 데이터는 요청 파라미터로 고를 수 없습니다.
    // [GET 계열: 조회]
    if(path.startsWith('/api/')){
      const s=requireSession(req),roomId=s.room;
      // 실제 방송 방이면 운영 서비스, 체험 방이면 sandbox 서비스로 바꿔 이 블록 안에서 같은 이름(store·engine·spoon·voice)을 씁니다(바깥 변수를 가림).
      // [GET 계열: 조회]
      const {store,engine,spoon,voice}=servicesFor(roomId);
      // 서버에 보관된 후원 캡처: 목록·이미지 보기/내려받기·후원 한 건 ZIP·삭제. 로그인한 DJ 본인 방의 것만 다룹니다. (공개 체험 방에는 없음)
      if(path==='/api/screen-capture/files'&&req.method==='GET'){reply(res,200,isDemo(roomId)?{files:[],usage:{count:0,bytes:0},limits:null}:{files:spoon.captures.files(roomId),usage:spoon.captures.usage(roomId),limits:{maxFiles:spoon.captures.maxFiles,retentionDays:spoon.captures.retentionDays}});return;}
      const captureFile=/^\/api\/screen-capture\/files\/([a-f0-9]{24})$/.exec(path);
      if(captureFile&&req.method==='GET'){
        if(isDemo(roomId))throw Object.assign(Error('공개 체험에는 보관된 캡처가 없습니다.'),{status:404});
        const {data,row,kind,mime}=spoon.captures.file(roomId,captureFile[1]),stamp=new Date(row.created+9*3600000).toISOString().slice(0,19).replace(/[-:T]/g,''),
          name=kind==='video'?`RadioMate_${row.amount}spoon_video_${stamp}.webm`:`RadioMate_${row.amount}spoon_frame${String(row.frame).padStart(2,'0')}_${stamp}.png`;
        // Range 요청 = "파일의 일부 바이트만 달라"는 HTTP 기능(영상 탐색에 필수). 응답 코드: 200 전체, 206 일부(Partial Content, Content-Range에 구간 표시), 416 요청 구간이 잘못됨.
        // Content-Disposition: ?download=1이면 attachment(내려받기), 아니면 inline(브라우저에서 바로 보기). Cache-Control private,no-store는 공유 캐시·브라우저에 저장하지 말라는 뜻입니다.
        const range=parseRange(req.headers.range,data.length),base={'Content-Type':mime,'Accept-Ranges':'bytes','Cache-Control':'private, no-store','Content-Disposition':`${url.searchParams.get('download')==='1'?'attachment':'inline'}; filename="${name}"`,'X-Content-Type-Options':'nosniff'};
        // 영상은 부분 요청(Range)을 지원해야 아이패드(사파리)에서 재생·건너뛰기가 됩니다.
        if(range?.invalid){res.writeHead(416,{'Content-Range':`bytes */${data.length}`});res.end();return;}
        if(range){const part=data.subarray(range.start,range.end+1);res.writeHead(206,{...base,'Content-Range':`bytes ${range.start}-${range.end}/${data.length}`,'Content-Length':part.length});res.end(part);return;}
        res.writeHead(200,{...base,'Content-Length':data.length});res.end(data);return;
      }
      const captureZip=/^\/api\/screen-capture\/zip\/([A-Za-z0-9_-]{1,80})$/.exec(path);
      if(captureZip&&req.method==='GET'){
        if(isDemo(roomId))throw Object.assign(Error('공개 체험에는 보관된 캡처가 없습니다.'),{status:404});
        const {data,name}=spoon.captures.zip(roomId,captureZip[1]);
        res.writeHead(200,{'Content-Type':'application/zip','Content-Length':data.length,'Cache-Control':'private, no-store','Content-Disposition':`attachment; filename="${name}"`,'X-Content-Type-Options':'nosniff'});res.end(data);return;
      }
      if(path==='/api/screen-capture/files/delete'&&req.method==='POST'){
        if(isDemo(roomId))throw Object.assign(Error('공개 체험에서는 지울 캡처가 없습니다.'),{status:404});
        const body=await readJSON(req,{limit:64000});
        if(body.all===true){reply(res,200,{removed:spoon.captures.remove(roomId,null)});return;}
        if(!Array.isArray(body.ids)||!body.ids.length||body.ids.length>1000)throw Object.assign(Error('지울 캡처를 선택해주세요.'),{status:400});
        reply(res,200,{removed:spoon.captures.remove(roomId,body.ids)});return;
      }
      if(path==='/api/screen-capture'&&req.method==='GET'){reply(res,200,isDemo(roomId)?{enabled:false,preview:true}:spoon.captures.status(roomId));return;}
      // [DJ] GET /api/ai : AI 대화 설정·기록·오늘 사용량.
      if(req.method==='GET'&&path==='/api/ai'){
        const context={store,room:roomId,user:'dj',channel:'app'};reply(res,200,{configured:ai.configured&&!sandbox?.has(roomId),model:ai.model,history:ai.history(context),dailyLimit:ai.dailyLimit,used:store.load(roomId).aiUsage?.day===dates().day?store.load(roomId).aiUsage.count:0});return;
      }
      // [DJ] GET /api/chat : 청취자 웹 채팅 목록과 공유 링크.
      if(req.method==='GET'&&path==='/api/chat'){
        const chat=chatFor(store),state=chat.state(store.load(roomId));reply(res,200,{...chat.publicList(roomId),url:state.enabled?env.PUBLIC_URL+'/chat/'+state.token:'',preview:isDemo(roomId)});return;
      }
      // [DJ] GET /api/diagnostics : 상태 점검 카드(diagnostics.mjs).
      if(req.method==='GET'&&path==='/api/diagnostics'){
        reply(res,200,buildDiagnostics({demo:isDemo(roomId),configured:spoon.configured(),hasToken:!!store.db.prepare('SELECT 1 FROM tokens WHERE room=?').get(roomId),room:store.load(roomId),backups:store.db.prepare('SELECT COUNT(*) AS n FROM backups WHERE room=?').get(roomId).n,logs:store.logs(roomId),publicUrl:env.PUBLIC_URL,voiceEnabled:voice.link(roomId).enabled,youtubeConfigured:!!env.YOUTUBE_API_KEY,weather:lifestyle.weatherStatus()}));return;
      }
      // [DJ] GET /api/export : 내 방 데이터 JSON 내보내기(음성 파일 포함). 외부로 새면 안 되는 접수 링크·채팅 토큰·호출 토큰은 제거하고 내려줍니다.
      if(req.method==='GET'&&path==='/api/export'){
        const data={version:1,exportedAt:Date.now(),room:store.load(roomId),logs:store.logs(roomId),voice:voice.list(roomId).map(card=>({...card,data:voice.file(roomId,card.id).data.toString('base64')}))};
        delete data.room.voiceInboxUrl;if(data.room.chat)delete data.room.chat.token;delete data.room.botCall;
        res.writeHead(200,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Content-Disposition':'attachment; filename="radiomate-room.json"'});res.end(JSON.stringify(data));return;
      }
      // [DJ] GET /api/profile-sync-status : 실제 스푼 프로필 연동 진행 상태.
      if(req.method==='GET'&&path==='/api/profile-sync-status'){reply(res,200,isDemo(roomId)?{enabled:false,state:'disabled'}:profileBridge.status(roomId));return;}
      // [DJ] GET /api/donation-voice?after=커서&room=방ID : 후원 음성 읽기 확장이 가져갈 새 항목. 확장이 쓰던 방과 지금 로그인한 방이 다르면 409로 알립니다.
      if(req.method==='GET'&&path==='/api/donation-voice'){
        const expectedRoom=url.searchParams.get('room');
        if(expectedRoom&&expectedRoom!==roomId){reply(res,409,{error:'DJ 계정이 바뀌었습니다. 화면을 새로고침해 주세요.'});return;}
        reply(res,200,spoon.donationVoice.read(roomId,url.searchParams.get('after')));return;
      }
      // 연결 도우미 화면이 3초마다 묻는 가벼운 상태 조회입니다.
      if(req.method==='GET'&&path==='/api/connect-status'){const r=store.load(roomId);reply(res,200,isDemo(roomId)?{dj:'테스트 공간',connected:false,phase:'demo',state:'테스트 공간입니다. 실제 방송에는 연결되지 않아요.',waitingSeconds:0,handle:''}:{...connectionView(r,spoon.connectionInfo(roomId)),handle:r.spoonHandle||'',nickname:r.djProfile?.nickname||''});return;}
      // [DJ] GET /api/room : 화면 전체 상태(safeRoom). 읽기 전에 일일·월간 초기화 규칙을 적용합니다.
      // [DJ] GET /api/donation-summary : 이번 방송 후원 합계·상위 후원자·스티커별(스푼 donations.read 권한 필요, 읽기 전용). 데모 방에서는 사용할 수 없습니다.
      if(req.method==='GET'&&path==='/api/donation-summary'){if(isDemo(roomId))throw Error('데모 방에서는 실제 후원 내역을 볼 수 없어요.');reply(res,200,{ok:true,...await spoon.donationSummary(roomId)});return;}
      if(req.method==='GET'&&path==='/api/room'){store.transaction(roomId,r=>engine.reset(r));reply(res,200,safeRoom(roomId));return;}
      // [DJ] GET /api/voice-inbox : 음성 메시지 수신함과 접수 링크.
      if(req.method==='GET'&&path==='/api/voice-inbox'){
        const link=voice.link(roomId);reply(res,200,{preview:!!sandbox?.has(roomId),enabled:link.enabled,url:voice.url(roomId,env.PUBLIC_URL),cards:voice.list(roomId)});return;
      }
      // [DJ] GET /api/voice-file/<UUID> : 음성 파일 재생(Range 지원: 사파리 등 필수).
      const voiceFile=/^\/api\/voice-file\/([a-f0-9-]{36})$/.exec(path);
      if(voiceFile&&req.method==='GET'){
        const {row,data}=voice.file(roomId,voiceFile[1]),range=audioRange(req.headers.range,data.length);
        if(!range){res.writeHead(416,{'Content-Range':`bytes */${data.length}`});res.end();return;}
        const {start,end}=range,partial=!!req.headers.range;
        res.writeHead(partial?206:200,{'Content-Type':row.mime,'Content-Length':end-start+1,'Accept-Ranges':'bytes',...(partial?{'Content-Range':`bytes ${start}-${end}/${data.length}`} : {}),'Cache-Control':'no-store','Content-Disposition':'inline'});res.end(data.subarray(start,end+1));return;
      }
      // 여기서부터는 변경(POST) 요청만 처리합니다. 같은 세션/IP가 1분에 180회(체험은 60회)를 넘기면 429로 거절하고, 본문은 JSON 객체여야 합니다(설정 저장만 512KB, 나머지 256KB 제한).
      // [POST 계열: 변경]
      if(req.method!=='POST')throw Object.assign(Error('지원하지 않는 요청입니다.'),{status:404});
      // 여기 속도 제한의 키는 IP가 아니라 쿠키 해시입니다(로그인한 DJ 한 명 기준). 체험 방은 분당 60회, 실제 방은 180회까지.
      // 세션의 실제 인증 키만 사용하므로 부가 쿠키를 바꿔도 요청 제한은 초기화되지 않는다.
      if(path!=='/api/logout')rateLimit(res,'dj-write',sessionKey(req),sandbox?.has(roomId)?60:180);
      const b=await readJSON(req,{limit:path==='/api/settings'?512000:256000});
      // [DJ] POST /api/broadcast-overlay {action:'issue'|'revoke'} : OBS 읽기 전용 링크를 발급하거나 즉시 해지합니다.
      // 토큰 원문은 발급 응답에만 담기고 저장소에는 해시만 남습니다. 데모에서는 공개 링크를 만들 수 없습니다.
      if(path==='/api/broadcast-overlay'){
        if(isDemo(roomId))throw Error('실제 DJ 계정에 연결한 뒤 방송 오버레이 링크를 만들 수 있습니다.');
        if(b.action==='issue'){const token=broadcastOverlay.issue(roomId);reply(res,200,{url:`${env.PUBLIC_URL}/broadcast-overlay/${token}`});return;}
        if(b.action==='revoke'){broadcastOverlay.revoke(roomId);reply(res,200,{ok:true});return;}
        throw Error('방송 오버레이 동작을 확인해주세요.');
      }
      // [DJ] POST /api/screen-capture {action:'issue'|'revoke'} : 캡처 확장 연결 토큰 발급(12시간)/해제. 체험 방에서는 사용 불가.
      if(path==='/api/screen-capture'){
        if(isDemo(roomId))throw Error('후원 화면 캡처는 실제 DJ 계정에서 연결해주세요.');
        if(b.action==='issue'){reply(res,200,{origin:env.PUBLIC_URL,...spoon.captures.issue(roomId)});return;}
        if(b.action==='revoke'){spoon.captures.revoke(roomId);reply(res,200,{ok:true});return;}
        throw Error('캡처 연결 동작을 확인해주세요.');
      }
      // 세션이 가리키는 방에서만 보상 지급·회수. 같은 요청 번호는 한 번만 반영한다.
      if(path==='/api/game-reward'){
        const result=manualReward(engine,roomId,b);
        reply(res,200,{ok:true,...result});return;
      }
      // [DJ] POST /api/automation {enabled, expectedRevision} : 자동 운영 프리셋 켜기/끄기. 바꾸기 전 설정 백업을 남기고, 동시 편집 충돌을 검사합니다.
      if(path==='/api/automation'){store.transaction(roomId,r=>{checkSettingsRevision(r,b.expectedRevision);store.backup(roomId);setAutomation(r,b.enabled);store.log(roomId,'dj','automation-settings',{enabled:b.enabled});});reply(res,200,{ok:true});return;}
      // [DJ] POST /api/ai-reset : AI 대화 기록 초기화.
      if(path==='/api/ai-reset'){ai.reset({room:roomId,user:'dj',channel:'app'});reply(res,200,{ok:true});return;}
      // [DJ] POST /api/ai-talk {text} : 관리 화면에서 AI와 대화.
      if(path==='/api/ai-talk'){reply(res,200,{text:await ai.answer(b.text,{store,room:roomId,user:'dj',channel:'app'})});return;}
      // [DJ] POST /api/lifestyle {kind} : 날씨·여행·장소 검색·대화 등 생활정보 조회(kind: weather-locations / travel / weather / places / talk).
      if(path==='/api/lifestyle'){
        const kind=b.kind;if(kind==='weather-locations'){reply(res,200,lifestyle.districtLocations());return;}
        if(kind==='travel'){reply(res,200,await lifestyle.travel({region:b.region,kind:b.travelKind||'여행',period:b.period||'thisWeek',season:b.season||''}));return;}
        if(kind==='weather'){reply(res,200,b.scope==='districts'?await lifestyle.districtForecast(b.period||'thisWeek',{region:b.region||'',page:b.page??1,pageSize:b.pageSize??12}):await lifestyle.weather({period:b.period||'current'}));return;}
        if(kind==='places'){reply(res,200,await lifestyle.places({...b,kind:b.kindPlace}));return;}
        if(kind==='talk'){const {assistantRequest}=await import('./lifestyle.mjs');reply(res,200,{text:await lifestyle.answer(assistantRequest('!채팅 '+String(b.text||'').slice(0,200)))});return;}
        throw Error('지원하지 않는 검색입니다.');
      }
      // [DJ] POST /api/quick-setup : 관리 화면 처음 시작 카드의 한 번에 시작 버튼. 비어 있는 메뉴판·퀴즈를 시작 세트로 채우고 꺼진 게임을 켭니다(이미 만든 것은 그대로). 저장 전 자동 백업.
      // [DJ] POST /api/speech-style {style} : 봇 말씨(존댓말·반말·반항·섞기·친해지기)를 관리 화면 버튼으로 바꿉니다(채팅 !말씨 와 같은 규칙, applyStyle).
      if(path==='/api/speech-style'){store.transaction(roomId,r=>{applyStyle(r,String(b.style||''),Date.now());r.settingsRevision=(r.settingsRevision||0)+1;store.log(roomId,'dj','speech-style',{style:b.style},Date.now());});reply(res,200,{ok:true,style:b.style});return;}
      if(path==='/api/quick-setup'){let result;store.transaction(roomId,r=>{store.backup(r.id,'빠른 설정 직전');result=quickSetup(r.settings);if(result.changed.length){r.settingsRevision=(r.settingsRevision||0)+1;store.log(r.id,'dj','quick-setup',{changed:result.changed},Date.now());}});reply(res,200,{ok:true,changed:result.changed,text:result.text});return;}
      // [DJ] POST /api/setup-step {step:'menu'|'quiz'|'games'|'schedule'|'talk', value?} : 처음 시작 마법사의 "한 단계"만 적용합니다. 저장 전 자동 백업(이름표: 처음 시작 마법사 직전).
      if(path==='/api/setup-step'){let result;store.transaction(roomId,r=>{store.backup(r.id,'처음 시작 마법사 직전');result=applySetupStep(r.settings,String(b.step||''),b.value);if(result.changed.length){r.settingsRevision=(r.settingsRevision||0)+1;store.log(r.id,'dj','setup-step',{step:b.step,changed:result.changed},Date.now());}});reply(res,200,{ok:true,changed:result.changed,text:result.text});return;}
      // 관리 화면의 DJ 상태 버튼: {status:'화장실'}로 설정, {status:null}로 해제합니다.
      if(path==='/api/dj-status'){let result;store.transaction(roomId,r=>{result=setDjStatus(r,b.status,Date.now());});store.log(roomId,'dj','dj-status',{text:result.cleared?null:result.status.text});reply(res,200,{ok:true,djStatus:result.cleared?null:result.status});return;}
      // DJ가 방송하는 스푼 @아이디를 적어 두면 연결 화면에 어떤 계정인지 보여 줍니다(표시용, 연결 권한과는 무관).
      if(path==='/api/spoon-handle'){const raw=typeof b.handle==='string'?b.handle.trim():'',handle=raw?spoonHandle(raw):'';if(raw&&!handle)throw Object.assign(Error('스푼 @아이디를 확인해주세요. 글자, 숫자, _, ., -를 사용할 수 있습니다.'),{status:400});store.transaction(roomId,r=>{if(handle)r.spoonHandle=handle;else delete r.spoonHandle;});reply(res,200,{ok:true,handle,dj:djLabel(store.load(roomId))});return;}
      // [DJ] POST /api/chat-send : DJ가 웹 채팅에 글을 씁니다.
      if(path==='/api/chat-send'){reply(res,200,chatFor(store).send(roomId,{...b,name:'DJ'},'dj'));return;}
      // [DJ] POST /api/chat-link {action} : 청취자 웹 채팅 링크 켜기/끄기/교체.
      if(path==='/api/chat-link'){if(isDemo(roomId))throw Error('테스트에서는 외부 채팅 링크를 만들지 않습니다.');chatFor(store).link(roomId,b.action);reply(res,200,{ok:true});return;}
      // [DJ] POST /api/chat-delete {id} : 웹 채팅 글 삭제.
      if(path==='/api/chat-delete'){chatFor(store).remove(roomId,b.id);reply(res,200,{ok:true});return;}
      // [DJ] POST /api/voice-link {action: enable|disable|rotate} : 음성 접수 링크 관리. 공개 체험에서는 실제 접수를 받지 않습니다.
      if(path==='/api/voice-link'){if(sandbox?.has(roomId))throw Error('공개 테스트에서는 실제 음성을 접수하지 않습니다. DJ 연결 후 사용하세요.');store.transaction(roomId,r=>{voice.setLink(roomId,b.action);r.voiceInboxUrl=voice.url(roomId,env.PUBLIC_URL);store.log(roomId,'dj','voice-link',{action:b.action});});reply(res,200,{ok:true});return;}
      // [DJ] POST /api/voice-action {id, action: read|unread|delete} : 음성 메시지 처리.
      if(path==='/api/voice-action'){voice.action(roomId,b.id,b.action);store.log(roomId,'dj','voice-action',{id:b.id,action:b.action});reply(res,200,{ok:true});return;}
      // [DJ] POST /api/outbox-retry {id, confirm} : 전송 여부가 불확실한 메시지를 다시 보냅니다. 이미 도착했을 수 있어 "중복 가능성 확인" 문구를 직접 확인해야 합니다.
      if(path==='/api/outbox-retry'){if(b.confirm!=='중복 가능성 확인')throw Error('재전송 전 확인이 필요합니다.');spoon.outbox.retry(roomId,b.id);reply(res,200,{ok:true});return;}
      // [DJ] POST /api/outbox-cancel {id} : 대기 중 메시지 취소.
      if(path==='/api/outbox-cancel'){spoon.outbox.cancel(roomId,b.id);reply(res,200,{ok:true});return;}
      // 내 봇 계정 앱 저장·삭제 (DJ). 바꾸거나 지우면 지금 연결은 끊고 다시 연결하게 합니다(토큰은 앱마다 따로라서).
      if(path==='/api/bot-app'){
        if(isDemo(roomId))throw Error('테스트 공간에서는 내 봇 계정을 연결할 수 없어요.');
        const app=b.remove===true?null:validateBotApp(b),active=spoon.usesOwnApp(roomId);
        if(active){mobileLink.revoke(roomId);await spoon.disconnect(roomId);} // 예전 앱 정보로 토큰을 먼저 해지
        if(app)spoon.saveBotApp(roomId,app);else spoon.removeBotApp(roomId);
        store.log(roomId,'dj','bot-app',{remove:b.remove===true},Date.now());
        reply(res,200,{ok:true,disconnected:active});return;
      }
      // [DJ] POST /api/disconnect : 스푼 연결 해제(토큰 폐기 + 모바일 코드·프로필 대기 작업 정리).
      if(path==='/api/disconnect'){mobileLink.revoke(roomId);profileBridge.forget(roomId);const result=await spoon.disconnect(roomId);reply(res,200,{ok:true,...result});return;}
      // [DJ] POST /api/listener-delete {user, confirm} : 청취자 한 명의 개인정보 삭제. 확인 문구 "청취자 삭제" 필요, 되돌릴 수 없습니다.
      if(path==='/api/listener-delete'){
        if(b.confirm!=='청취자 삭제')throw Error('삭제 확인 문구가 일치하지 않습니다.');
        deleteListener(store,roomId,b.user);spoon.donationVoice.forget(roomId,b.user);reply(res,200,{ok:true});return;
      }
      // [DJ] POST /api/account-delete {confirm} : 방송 데이터 전체 영구 삭제(연결 해제, 봇 앱, 캡처, 음성, 세션 포함). 확인 문구 필요, 되돌릴 수 없습니다.
      if(path==='/api/account-delete'){
        if(b.confirm!=='방송 데이터 영구 삭제')throw Error('삭제 확인 문구가 일치하지 않습니다.');
        if(isDemo(roomId))throw Error('테스트 방송은 계정 삭제 대상이 아닙니다.');
        mobileLink.revoke(roomId);profileBridge.forget(roomId);const result=await spoon.disconnect(roomId);spoon.removeBotApp(roomId);spoon.captures.remove(roomId,null);deleteRoom(store,voice,roomId); // 서버에 보관된 후원 캡처도 함께 삭제
        for(const [key,value] of sessions)if(value.room===roomId)sessions.delete(key);
        res.setHeader('Set-Cookie','studio=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0'+(production?'; Secure':''));reply(res,200,{ok:true,...result});return;
      }
      // [DJ] POST /api/logout : 세션 삭제와 쿠키 만료. 체험 방이면 방 자체도 삭제합니다.
      if(path==='/api/logout'){sessions.delete(sessionKey(req));if(sandbox?.has(roomId))sandbox.remove(roomId);res.setHeader('Set-Cookie','studio=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0'+(production?'; Secure':''));reply(res,200,{ok:true});return;}
      // [DJ] POST /api/settings {settings, botProfile?, expectedRevision} : 방 설정 저장. validateSettings로 값을 검증하고, 저장 전 자동 백업, 동시 편집 충돌 검사, 봇 이름이 스푼 닉네임과 다르면 채팅 앞 이름표를 켭니다.
      if(path==='/api/settings'){
        const profile=b.botProfile===undefined?null:validateBotProfile(b.botProfile);const settings=validateSettings(profile?{...b.settings,chatName:profile.name}:b.settings);let oldName='';store.transaction(roomId,r=>{checkSettingsRevision(r,b.expectedRevision);store.backup(roomId);const old=r.settings;oldName=old.chatName;if(profile&&profile.name!==oldName)settings.botNameTag=!r.ownBot&&profile.name!==spoonBot.name;/* 스푼 닉네임과 다른 이름이면 이 방송 채팅 앞에 [이름] */engine.syncBuffs(r);r.settings=settings;if(!settings.farewellEnabled||settings.quiet||settings.botOff)delete r.departureWatch;if(profile)r.botAvatar=profile.avatar;stampDjRank(old,settings);engine.syncBuffs(r);r.settingsRevision=(r.settingsRevision||0)+1;if(JSON.stringify([old.autoChatEnabled,old.autoChatMode,old.autoChatMinutes,old.autoChatMessages])!==JSON.stringify([settings.autoChatEnabled,settings.autoChatMode,settings.autoChatMinutes,settings.autoChatMessages]))delete r.autoChat;if(b.name)r.name=String(b.name).slice(0,50);store.log(roomId,'dj','settings-update',{});});
        reply(res,200,{ok:true});return;
      }
      // [DJ·테스트 전용] POST /api/test-like : 모의 좋아요. 실제 방송 방에서는 거부됩니다.
      if(path==='/api/test-like'){
        if(!isDemo(roomId))throw Error('로컬 테스트 모드에서만 사용할 수 있습니다.');
        const result=engine.likeGreeting(roomId,{id:randomUUID(),user:{id:String(b.user||'listener-1').slice(0,100),nickname:String(b.name||'청취자').slice(0,40)},type:'FREE',combo:null,totalAmount:1});reply(res,200,result);return;
      }
      // [DJ·테스트 전용] POST /api/test-donation : 모의 후원. 실제 방송 방에서는 거부됩니다.
      if(path==='/api/test-donation'){
        // 모의 후원: 결제 없이 후원 알림 한 건을 흉내 내서 실제 방송과 같은 처리(감사 인사·후원 보상·후원 대결 합산·큰 후원 복권)를 시험합니다.
        // 방송에 연결되지 않은 로컬 테스트·공개 테스트 공간에서만 쓸 수 있고, 실제 방송과 청취자에게는 영향을 주지 않습니다.
        if(!isDemo(roomId))throw Error('실제 방송에서는 모의 후원을 보낼 수 없습니다. 로컬 테스트 모드에서만 사용할 수 있습니다.');
        const amount=Number(b.amount);
        if(!Number.isSafeInteger(amount)||amount<1||amount>100000000)throw Error('후원 스푼은 1 이상의 정수로 입력하세요.');
        const userId=String(b.user||'listener-1').slice(0,100);
        if(sandbox?.has(roomId)&&!Object.hasOwn(store.load(roomId).users,userId)&&Object.keys(store.load(roomId).users).length>=100)throw Error('테스트 공간은 청취자 100명까지 만들 수 있습니다.');
        const donation={id:randomUUID(),data:{amount,user:{id:userId,nickname:String(b.name||'청취자').slice(0,40)},time:Date.now()}};
        const result=engine.processDonation(roomId,donation);
        spoon.donationVoice.donation(roomId,donation,store.load(roomId).settings.bannedWords);
        reply(res,200,{messages:result.messages.map(message=>message.text),battleCounted:result.battleCounted});return;
      }
      // [DJ·테스트 전용] POST /api/test {message,user,dj} : 채팅 명령을 가상 청취자로 실행해 봅니다. 실제 방송 방에서는 거부되어 실제 채팅으로 나가지 않습니다.
      if(path==='/api/test'){
        if(!isDemo(roomId))throw Error('실제 방송에서는 테스트 명령을 실행할 수 없습니다.');
        if(sandbox?.has(roomId)&&!Object.hasOwn(store.load(roomId).users,String(b.user||'listener-1').slice(0,100))&&Object.keys(store.load(roomId).users).length>=100)throw Error('테스트 공간은 청취자 100명까지 만들 수 있습니다.');
        const chat={id:randomUUID(),user:{id:String(b.user||'listener-1').slice(0,100),nickname:String(b.name||'청취자').slice(0,40)},message:String(b.message||'').slice(0,500),isDj:b.dj===true};
        if(!chat.isDj&&!store.load(roomId).settings.bannedWords.some(word=>chat.message.includes(word)))spoon.donationVoice.chat(roomId,chat);
        const result=await engine.handleAsync(roomId,chat);reply(res,200,result);return;
      }
      // [DJ] POST /api/song-resolve {id,url?} : 신청곡에 재생할 YouTube 영상을 연결합니다(링크 직접 입력, 다른 음악 서비스 링크 변환, 제목 검색). 그 사이 대기열이 바뀌었으면 거절합니다.
      if(path==='/api/song-resolve'){
        const snapshot=store.load(roomId),song=[snapshot.current,...snapshot.songs].find(x=>x&&x.id===b.id);
        if(!song)throw Error('신청곡이 변경되었습니다. 새로고침해 주세요.');
        // 멜론·스포티파이·애플뮤직 등 곡 링크를 붙여 넣으면 곡 정보를 읽어 YouTube에서 같은 곡을 찾습니다.
        let videoId;
        if(b.url&&!youtubeId(b.url)&&musicPlatform(b.url)){const info=await musicLinks.resolve(String(b.url));videoId=savedSongVideo(snapshot,info.title)||await youtubeSearch.find(info.title);}
        else videoId=b.url?youtubeId(b.url):savedSongVideo(snapshot,song.title)||await youtubeSearch.find(song.title);
        if(!videoId)throw Error('올바른 HTTPS YouTube·멜론·스포티파이·애플뮤직 곡 링크를 입력하세요.');
        store.transaction(roomId,r=>{
          const target=[r.current,...r.songs].find(x=>x&&x.id===b.id);
          if(!target||target.videoId!==song.videoId)throw Error('신청곡이 이미 변경되었습니다. 다시 확인하세요.');
          if(!r.settings.duplicateSongs&&[r.current,...r.songs].some(x=>x&&x.id!==target.id&&x.videoId===videoId))throw Error('이미 대기열에 있는 영상입니다.');
          target.videoId=videoId;target.url=`https://www.youtube.com/watch?v=${videoId}`;
          rememberSongVideo(r,target,videoId);
          r.queueRevision=(r.queueRevision||0)+1;delete r.songUndo;
        });reply(res,200,{ok:true,room:safeRoom(roomId)});return;
      }
      // [DJ] POST /api/song {action,...} : 신청곡 대기열 조작(다음 곡·삭제·비우기 등).
      if(path==='/api/song'){
        store.transaction(roomId,r=>{
          const current=r.current?.id;
          applySongAction(r,b);
          if(b.action==='purge'&&current&&!r.current)r.playbackControl={id:randomUUID(),action:'pause',time:Date.now()};
          store.log(roomId,'dj','song-action',b);
        });reply(res,200,{ok:true,room:safeRoom(roomId)});return;
      }
      // [DJ] POST /api/identity-alias {user, action: set|clear, alias?, email?} : 청취자에게 @아이디/이메일을 비공개 연결(이메일은 해시만 저장).
      if(path==='/api/identity-alias'){
        store.transaction(roomId,r=>{
          const user=r.users[b.user];if(!user)throw Error('청취자를 선택하세요.');
          if(b.action==='clear'){delete user.emailAlias;delete user.accountAlias;}
          else if(b.action==='set'){
            const alias=String(b.alias||'').trim().replace(/^@/u,''),email=String(b.email||'').trim();
            if(!alias&&!email)throw Error('연결할 계정 ID 또는 이메일을 입력하세요.');
            // 형식·중복 검사는 채팅의 !계정연결과 같은 함수를 씁니다.
            if(alias)cleanAccountAlias(r.users,user,alias);
            if(email){const hash=emailAlias(email,engine.identityKey,roomId);if(Object.values(r.users).some(other=>other.id!==user.id&&other.emailAlias===hash))throw Error('이미 다른 청취자에게 연결한 이메일입니다.');user.emailAlias=hash;}
            if(alias)user.accountAlias=alias;
          }else throw Error('연결 동작을 확인하세요.');
          store.log(roomId,'dj','identity-alias',{user:user.id,hasEmail:!!user.emailAlias,hasAccount:!!user.accountAlias});
        });reply(res,200,{ok:true});return;
      }
      // [DJ] POST /api/grant : PT·복권 수동 지급/회수(사유 필수, 기록이 남음). all:true면 전체 청취자에게 복권만 지급.
      if(path==='/api/grant'){
        // 전체 지급: 체크박스를 켠 요청입니다. 복권만, 양수만 가능하며 모든 청취자에게 같은 수를 지급합니다.
        if(b.all===true){
          if(b.kind!=='tickets')throw Error('전체 지급은 복권만 가능합니다.');
          if(typeof b.reason!=='string'||!b.reason.trim()||b.reason.length>200)throw Error('사유를 1~200자로 입력하세요.');
          let people=0;
          store.transaction(roomId,r=>{people=engine.grantTicketsToAll(r,b.amount,user=>store.log(roomId,user.id,'manual-adjust',{kind:'tickets',amount:b.amount,reason:b.reason,all:true}));});
          reply(res,200,{ok:true,people});return;
        }
        if(!Number.isSafeInteger(b.amount)||(b.amount===0&&b.kind!=='tickets')||Math.abs(b.amount)>100000000||!['pt','tickets'].includes(b.kind)||typeof b.reason!=='string'||!b.reason.trim())throw Error('지급 종류·금액·사유를 확인하세요.');
        store.transaction(roomId,r=>{engine.reset(r);if(typeof b.target==='string'&&b.target.trim())b.user=engine.target(r,b.target); /* 닉네임 확인과 프로필 생성을 같은 트랜잭션에서 처리 */ const u=r.users[b.user];if(!u)throw Error('청취자를 찾을 수 없습니다.');const next=u[b.kind]+b.amount;if(next<0)throw Error('보유량보다 많이 회수할 수 없습니다.');if(!Number.isSafeInteger(next))throw Error('변경 후 보유량이 정확히 처리 가능한 정수 범위를 초과합니다.');u[b.kind]=next;if(b.kind==='tickets'&&b.amount!==0)u.ticketRevision=(u.ticketRevision||0)+1;store.log(roomId,u.id,'manual-adjust',{kind:b.kind,amount:b.amount,reason:b.reason});});reply(res,200,{ok:true});return;
      }
      // [DJ] POST /api/keep {user, action: add|use|remove} : 청취자 킵(보관 아이템) 관리.
      if(path==='/api/keep'){
        store.transaction(roomId,r=>{
          engine.reset(r);const u=r.users[b.user];if(!u)throw Error('청취자를 찾을 수 없습니다.');
          if(b.action==='add'){
            if(typeof b.text!=='string'||!b.text.trim()||b.text.length>100)throw Error('킵 이름을 입력하세요.');u.keeps.push(keepName(b.text));
          }else if(b.action==='use'||b.action==='remove'){
            let index=b.index;
            if(b.action==='use'){
              if(typeof b.text!=='string'||!b.text.trim()||!Number.isSafeInteger(b.expectedCount))throw Error('사용할 킵을 확인하세요.');
              const name=keepName(b.text),count=u.keeps.filter(k=>keepName(k)===name).length;
              if(!count||count!==b.expectedCount)throw Object.assign(Error('킵 수량이 변경되었습니다. 새로고침 후 확인하세요.'),{status:409});
              index=u.keeps.findIndex(k=>keepName(k)===name);
            }
            if(!Number.isInteger(index)||index<0||index>=u.keeps.length)throw Error('킵 번호를 확인하세요.');
            const [text]=u.keeps.splice(index,1);u.keepHistory??=[];u.keepHistory.push({id:randomUUID(),text:keepName(text),kind:'used',time:Date.now(),actor:'dj'});
          }else throw Error('잘못된 동작입니다.');
          store.log(roomId,u.id,'keep-update',b);
        });reply(res,200,{ok:true});return;
      }
      // [DJ] POST /api/special {id, action, amount?} : 특별 보상 승인/거절(당일·당월 건만 지급).
      if(path==='/api/special'){
        store.transaction(roomId,r=>{
          engine.reset(r);const reward=r.special.find(x=>x.id===b.id);if(!reward||!['pending','policy-pending'].includes(reward.status))throw Error('이미 처리되었거나 없는 보상입니다.');
          // Never carry an unclaimed reward across a monthly points reset.
          if(reward.day.slice(0,7)!==dates().month)throw Error('지난달 보상은 지급할 수 없습니다.');
          if(b.action==='reject')reward.status='rejected';else {
            if(reward.day!==dates().day)throw Error('일일 한도 집계를 위해 당일 보상만 지급 가능합니다.');
            if(!Number.isSafeInteger(b.amount)||b.amount<1||b.amount>1000000)throw Error('보상 금액을 확인하세요.');
            const u=r.users[reward.user];reward.paid=engine.credit(r,u,b.amount,'legend-special');reward.status='paid';
          }
          store.log(roomId,reward.user,'special-claim',{id:reward.id,status:reward.status,paid:reward.paid});
        });reply(res,200,{ok:true});return;
      }
      // [DJ] POST /api/backup : 설정 백업 지금 만들기(청취자 잔액·음성은 포함되지 않음).
      if(path==='/api/backup'){reply(res,200,{id:store.backup(roomId,'직접 백업')});return;}
      // [DJ] POST /api/restore-preview {id} : 이 백업으로 복원하면 지금 설정에서 무엇이 바뀌는지 문장으로 미리 알려 줍니다(실제로는 아무것도 바꾸지 않음).
      if(path==='/api/restore-preview'){const backup=store.db.prepare('SELECT data,reason,time FROM backups WHERE id=? AND room=?').get(b.id,roomId);if(!backup)throw Error('백업을 찾을 수 없습니다.');reply(res,200,{ok:true,label:backupLabel(backup.reason),time:backup.time,message:diffMessage(store.load(roomId).settings,JSON.parse(backup.data))});return;}
      // [DJ] POST /api/restore {id, expectedRevision} : 설정 백업에서 되돌리기(되돌리기 전 현재 설정도 백업).
      if(path==='/api/restore'){
        const backup=store.db.prepare('SELECT data FROM backups WHERE id=? AND room=?').get(b.id,roomId);if(!backup)throw Error('백업을 찾을 수 없습니다.');const settings=validateSettings(JSON.parse(backup.data));store.transaction(roomId,r=>{checkSettingsRevision(r,b.expectedRevision);store.backup(roomId,'복원 직전');engine.syncBuffs(r);r.settings=settings;engine.syncBuffs(r);r.settingsRevision=(r.settingsRevision||0)+1;store.log(roomId,'dj','settings-restore',{id:b.id});});reply(res,200,{ok:true});return;
      }
      // [DJ] POST /api/notice-draft : 공지 문구 초안 만들기.
      if(path==='/api/notice-draft'){const settings=b.settings?validateSettings(b.settings):store.load(roomId).settings;reply(res,200,{text:`🎵 ${settings.playlistTitle}입니다. ${settings.requests?'신청곡은 !신청곡 가수 - 제목으로 남겨주세요.':'지금은 신청곡을 받지 않아요.'} 하트로 함께해주세요 ♥`.slice(0,200)});return;}
      // [DJ] POST /api/mobile/issue : 폰 로그인용 일회용 코드 발급(3분). 실제 연결된 DJ 계정만 가능.
      if(path==='/api/mobile/issue'){
        if(isDemo(roomId))throw Error('테스트 공간이 아닌 실제 DJ 계정을 PC에서 연결해주세요.');
        reply(res,200,{...mobileLink.issue(roomId),dj:store.load(roomId).name});return;
      }
      // [DJ] POST /api/bot-call-link {rotate?} : 봇 호출 공개 링크 발급(rotate면 이전 링크 무효화).
      if(path==='/api/bot-call-link'){
        if(isDemo(roomId))throw Error('실제 DJ 계정으로 연결한 뒤 발급할 수 있습니다.');
        const token=botCall.issue(roomId,{rotate:b.rotate===true});reply(res,200,{url:env.PUBLIC_URL+'/call/'+token});return;
      }
      // [DJ] POST /api/reconnect : 방송 연결을 지금 바로 다시 확인.
      if(path==='/api/reconnect'){const result=isDemo(roomId)?{preview:true}:await spoon.summon(roomId);reply(res,200,{ok:true,...result});return;}
      // 위 어느 경로도 아니면 404.
      throw Object.assign(Error('기능을 찾을 수 없습니다.'),{status:404});
    }
    // ===== 6) 정적 파일 =====
    // OBS 오버레이용 모듈·스타일은 일반 정적 허용 목록에 들어가기 전에 명시적으로 제공합니다.
    if(req.method==='GET'&&['/broadcast-overlay.mjs','/broadcast-overlay.css','/broadcast-overlay-ui.mjs'].includes(path)){
      const ext=path.endsWith('.mjs')?'text/javascript; charset=utf-8':'text/css; charset=utf-8';
      sendStaticFile(res,join(ROOT,'public',path.slice(1)),{'Content-Type':ext,'Cache-Control':'no-cache'});return;
    }
    // public/ 안에서 제공할 파일의 허용 목록(주소 -> 파일 이름). 목록에 없는 경로는 404이므로 새 화면/스크립트를 추가하면 여기에 등록해야 합니다.
    // 기본 음원 목록만 공개합니다. Safari의 부분 요청도 지원합니다.
    if(builtInAudioPaths.has(path)&&['GET','HEAD'].includes(req.method)){
      const data=readFileSync(join(ROOT,'public',path.slice(1)));
      const range=parseRange(req.headers.range,data.length);
      const headers={'Content-Type':'audio/mpeg','Accept-Ranges':'bytes','Cache-Control':'public, max-age=3600'};
      if(range?.invalid){res.writeHead(416,{...headers,'Content-Range':`bytes */${data.length}`});res.end();return;}
      const part=range?data.subarray(range.start,range.end+1):data;
      if(range)headers['Content-Range']=`bytes ${range.start}-${range.end}/${data.length}`;
      res.writeHead(range?206:200,{...headers,'Content-Length':part.length});
      res.end(req.method==='HEAD'?undefined:part);
      return;
    }
    const files={
      '/studio-guide':'studio-guide.html','/studio-guide/':'studio-guide.html','/studio-guide.mjs':'studio-guide.mjs','/studio-guide.css':'studio-guide.css',
      '/game-rules.mjs':'game-rules.mjs','/live-desk.mjs':'live-desk.mjs','/live-desk.css':'live-desk.css',
      '/portal.mjs':'portal.mjs','/community-board.mjs':'community-board.mjs','/music-library.mjs':'music-library.mjs',
      '/demo-dashboard.webp':'demo-dashboard.webp','/demo-mobile.webp':'demo-mobile.webp','/demo-command.webp':'demo-command.webp',
      '/dj-guide.css':'dj-guide.css','/dj-guide.mjs':'dj-guide.mjs','/source':'source.html','/source/':'source.html','/source.mjs':'source.mjs','/start':'invite.html','/start/':'invite.html','/guide':'guide.pdf','/guide.pdf':'guide.pdf','/commands.pdf':'commands.pdf','/donation-voice.mjs':'donation-voice.mjs','/voice-alert':'voice-alert.html','/voice-alert/':'voice-alert.html','/voice-alert.mjs':'voice-alert.mjs','/bot-profile-ui.mjs':'bot-profile-ui.mjs','/mobile':'mobile.html','/mobile/':'mobile.html','/mobile.mjs':'mobile.mjs','/call':'invite.html','/call/':'invite.html','/invite.css':'invite.css','/invite-tools.mjs':'invite-tools.mjs','/connect-ui.mjs':'connect-ui.mjs','/menu-paste.mjs':'menu-paste.mjs','/invite/':'invite.html','/invite':'invite.html','/invite.mjs':'invite.mjs','/manifest.webmanifest':'manifest.webmanifest','/sw.js':'sw.js','/offline.html':'offline.html','/app-icon.svg':'app-icon.svg','/pwa.css':'pwa.css','/pwa.mjs':'pwa.mjs','/playback-position.mjs':'playback-position.mjs','/affinity.mjs':'affinity.mjs','/spoon-charge.mjs':'spoon-charge.mjs','/weather-ui.mjs':'weather-ui.mjs','/travel-ui.mjs':'travel-ui.mjs','/dining-ui.mjs':'dining-ui.mjs','/dining-guide.mjs':'dining-guide.mjs','/community.mjs':'community.mjs','/community.css':'community.css','/sugar.css':'sugar.css','/bloom.css':'bloom.css','/radio-bloom.webp':'radio-bloom.webp','/radio-bloom-mini.webp':'radio-bloom-mini.webp','/operations-ui.mjs':'operations-ui.mjs','/diagnostics-ui.mjs':'diagnostics-ui.mjs','/request-json.mjs':'request-json.mjs','/petal.css':'petal.css','/radio-petal.png':'radio-petal.png','/radio-mini.png':'radio-mini.png','/minimi.js':'minimi.js','/':'index.html','/player':'index.html','/app.js':'app.js','/studio-state.mjs':'studio-state.mjs','/style.css':'style.css','/workspace.css':'workspace.css','/song-utils.mjs':'song-utils.mjs','/playback.mjs':'playback.mjs','/youtube-player.mjs':'youtube-player.mjs','/voice.js':'voice.js','/extra-ui.mjs':'extra-ui.mjs','/chat-levels.mjs':'chat-levels.mjs','/studio.css':'studio.css','/studio-icons.mjs':'studio-icons.mjs'};if(req.method!=='GET'||!Object.hasOwn(files,path)){reply(res,404,{error:'페이지를 찾을 수 없습니다.'});return;}
    // 확장자별 Content-Type 결정 후 파일을 내려줍니다(no-cache: 갱신 확인은 하되 변경 없으면 재사용).
    sendStaticFile(res,join(ROOT,'public',files[path]),{'Content-Type':files[path].endsWith('.pdf')?'application/pdf':path.endsWith('.webmanifest')?'application/manifest+json; charset=utf-8':path.endsWith('.webp')?'image/webp':path.endsWith('.png')?'image/png':path.endsWith('.svg')?'image/svg+xml':(/\.m?js$/).test(path)?'text/javascript; charset=utf-8':path.endsWith('.css')?'text/css; charset=utf-8':'text/html; charset=utf-8','Cache-Control':'no-cache'});
  // 오류 던지는 두 가지 형태: throw Error('메시지') → 상태 코드 400, throw Object.assign(Error('메시지'),{status:404}) → 지정한 상태 코드. 사용자에게 보여도 되는 문장만 던지는 것이 이 서버의 규칙입니다.
  // 공통 오류 처리: OAuth 콜백 실패는 전용 안내 페이지(oauth-flow.mjs)로, 나머지는 {error: 메시지} JSON + e.status(기본 400). 413(너무 큰 요청)은 연결을 닫아 남은 업로드를 중단합니다. 내부 스택·비밀값은 응답하지 않습니다.
  }catch(e){
    if(res.headersSent){res.destroy();return;}
    if(req.url?.split('?')[0]==='/oauth/callback'){
      console.error('oauth: callback-failed '+(e.oauthReason||'token-or-identity-exchange'));
      res.writeHead(e.status||400,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer'});res.end(oauthFailurePage(e.message));return;
    }
    if(e.status===413)res.setHeader('Connection','close');
    const internal=(e.status>=500||typeof e.code==='string');
    if(internal){console.error('http: internal-error');reply(res,e.status>=500&&e.status<=599?e.status:500,{error:'서버 처리 중 오류가 발생했습니다.'});return;}
    reply(res,e.status||400,{error:e.message});
  }
});
// Bound slow headers/uploads and idle keep-alive sockets on the public server.
// 느린 연결 공격(slowloris) 방어용 타임아웃.
server.headersTimeout=15000;server.requestTimeout=120000;server.keepAliveTimeout=5000;
// 서버 시작 시 모든 방을 한 번 정비합니다: 자동 운영·규칙 버전 마이그레이션(변경 전 백업), 음성 접수 주소 복구, 방송 상태를 꺼짐으로 초기화한 뒤 스푼 이벤트 수신(spoon.start)을 재개합니다.
for(const id of store.ids())if(id!==demoId){store.transaction(id,r=>{if(env.AUTO_OPERATIONS==='1'&&r.automation===undefined&&store.db.prepare('SELECT 1 FROM tokens WHERE room=?').get(id)){store.backup(id);setAutomation(r,true);}if((r.rulesVersion||0)<RULES_VERSION){store.backup(id);updateRequestedRules(r);}r.voiceInboxUrl=voice.url(id,env.PUBLIC_URL);if(r.settings.pauseItems){for(const u of Object.values(r.users)){u.buffPaused??={};for(const item of r.settings.items)u.buffPaused[item.id]??=r.itemCheckedAt||Date.now();}}r.live=false;r.listenerSnapshot={};engine.syncBuffs(r);});spoon.start(id);}
// 5초마다 스케줄러(공지·퀴즈·대결·전송 대기열 등)를 돌립니다. 오류는 서버를 죽이지 않고 로그만 남깁니다.
// (참고: spoon.mjs의 tick 설명에는 "1초 단위"라고 적혀 있으나 실제 호출 간격은 아래 5000ms = 5초입니다. 겹쳐 실행은 tick 안의 ticking 플래그가 막습니다.)
const timer=setInterval(()=>spoon.tick().catch(e=>console.error('scheduler:',e.message)),5000);
// 1분마다 메모리 정리: 체험 방 만료, 오래된 일회용 코드·세션·OAuth state·횟수 카운터 삭제.
const cleanup=setInterval(()=>{sandbox?.expire();sandbox?.services.store.prune({eventsKeep:2000,backupsKeep:5,auditDays:1});sandbox?.services.spoon.donationVoice.prune();androidAuth.prune();mobileLink.prune();spoon.captures.prune();spoon.donationVoice.prune();const now=Date.now();for(const [k,s] of sessions)if(s.expires<now)sessions.delete(k);for(const [k,t]of oauth)if(t.expires<now)oauth.delete(k);attempts.prune();members.cleanup();},60000);
// HTTP 서버 시작. 기본은 127.0.0.1(로컬 전용)이며, 외부 공개는 HOST와 리버스 프록시/터널로 별도 설정합니다.
server.listen(Number(env.PORT||4310),env.HOST||'127.0.0.1',()=>console.log(`Spoon Studio: http://${env.HOST||'127.0.0.1'}:${server.address().port} (${production?'production':'local demo'})`));
// 6시간마다 유지보수 작업(음성 만료, DB 정리, 스냅샷, 전체 백업)을 실행합니다.
const maintenance=setInterval(runMaintenance,6*3600000);
// 유지보수 본체. 아래 step 단위로 실패를 격리합니다. 전체 백업은 암호화된 .rmbak 파일을 data/backups 에 날짜별로 만들고 최근 7개만 남깁니다(임시 파일에 쓴 뒤 rename).
function runMaintenance(){
  // 한 단계가 실패해도 뒤 단계(정리·스냅샷·전체 백업)가 건너뛰어지지 않도록 단계마다 따로 실행합니다.
  const step=(name,fn)=>{try{fn();}catch(e){console.error('maintenance('+name+'):',e.message);}};
  step('voice',()=>expireVoice(store,voice,voiceRetention));
  step('prune',()=>{store.db.prepare("DELETE FROM outbox WHERE created<? AND status!='pending'").run(Date.now()-7*86400000);store.prune();});
  step('snapshot',()=>store.snapshot(join(DATA,'backups')));
  step('full-backup',()=>{
    const backupDir=join(DATA,'backups'),stamp=new Date(Date.now()+9*3600000).toISOString().slice(0,10),pending=join(backupDir,'.full-'+randomUUID()+'.rmbak');
    try{fullBackup(DATA,pending,env.TOKEN_KEY,{allowOwnServer:true});renameSync(pending,join(backupDir,'full-'+stamp+'.rmbak'));}finally{rmSync(pending,{force:true});}
    for(const file of readdirSync(backupDir).filter(x=>/^full-\d{4}-\d{2}-\d{2}\.rmbak$/.test(x)).sort().reverse().slice(7))rmSync(join(backupDir,file));
  });
}
// 시작 30초 후 첫 유지보수를 한 번 실행합니다(unref: 종료를 막지 않음).
const initialMaintenance=setTimeout(runMaintenance,30000);initialMaintenance.unref();
// 예상치 못한 오류 처리: 약속 거부는 로그만 남기고 계속, 동기 예외(uncaughtException)는 정상 종료 절차로 마무리합니다.
process.on('unhandledRejection',e=>console.error('unhandledRejection:',e?.message||e));
process.on('uncaughtException',e=>{console.error('uncaughtException:',e?.message||e);shutdown(1);});
let shuttingDown=false;
// 종료 절차: 타이머 정리 -> 모든 스푼 연결 중지 -> HTTP 서버·DB 닫기. 5초 안에 못 끝나면 강제 종료합니다(중복 호출 방지 플래그 포함).
function shutdown(code=0){if(shuttingDown)return;shuttingDown=true;setTimeout(()=>process.exit(code),5000).unref();clearTimeout(initialMaintenance);clearInterval(maintenance);clearInterval(timer);clearInterval(cleanup);for(const id of spoon.running.keys())spoon.stop(id);server.close(()=>{sandbox?.close();store.db.close();process.exit(code);});}
process.on('SIGINT',()=>shutdown());process.on('SIGTERM',()=>shutdown());


