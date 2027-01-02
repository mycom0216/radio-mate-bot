/**
 * core.mjs — RadioMate(스푼 라디오 방송용 봇)의 핵심 엔진
 *
 * ■ 이 파일의 역할
 *   스푼 방송 채팅·후원·입장 이벤트를 받아 "어떤 답을 할지"와 "방 상태(r)를 어떻게 바꿀지"를 결정합니다.
 *   네트워크 연결(스푼 접속)·웹 화면은 다른 파일이 맡고, 여기는 규칙(게임·복권·신청곡·후원 보상 등)만 담당합니다.
 *   모든 상태는 SQLite(Store)에 방(room)별 JSON 한 덩어리로 저장되며, 변경은 항상 트랜잭션 안에서 합니다.
 *
 * ■ 섹션 지도 (파일 안에서 "═══ 번호." 로 검색하면 바로 갑니다)
 *   ═══ 1. 상수·기본 설정 : LIMIT(일일 한도), ITEMS, defaults()(새 방 기본 설정), dates()(한국 시간 날짜),
 *                          넥스트초이스 등급표, validateSettings()(설정 검증·이전 버전 값 보정)
 *   ═══ 2. 작은 도우미     : 출석 연속일수, 방송 요약 집계, freshUser(새 청취자), KNOWN_COMMANDS(명령어 목록)
 *   ═══ 3. Store          : SQLite 저장소(방 JSON 저장·불러오기·트랜잭션·로그·백업·정리)
 *   ═══ 4. Engine         : 봇 두뇌. 아래 순서로 배치되어 있습니다.
 *        - handleAsync()  : 외부 호출(AI·음원 검색)이 필요한 채팅의 사전 처리 → 끝에서 handle() 호출
 *        - handle()       : 중복 검사 + 트랜잭션 + command() 실행 + 오류 롤백 + 응답 outbox 적재
 *        - command()      : ★ 채팅 명령어 라우팅(가장 큼). [1]전원 → [2]도배 방지 → [3]일반 말 → [4]파싱
 *                           → [5]DJ 설정 명령 → [6]게이트(조용·쿨다운) → [7]정보 명령 → [8]프로필 필요 명령
 *        - 좋아요 인사·청취자 찾기·방문 기록, 후원 처리(processDonation 등), DJ 랭킹·초이스,
 *          방송 시간 집계, 후원 대결(개인전·팀전), 복권 전체 지급
 *   ═══ 5. 모듈 바닥 도우미 : RuleError/fail/rule, whoLabel, prizeText, positive
 *
 * ■ 데이터 흐름
 *   스푼 채팅 수신 → (명령이 아니거나 외부 호출이 필요하면) handleAsync → handle(roomId,event)
 *     → store.transaction 안에서 command(r,e,now) 실행 → 방 상태 r 변경 + 감사 로그(store.log)
 *     → {text, more?} 결과 → event.delivery(실제 스푼 채팅)이면 Outbox.enqueue 로 응답 대기열에 적재
 *     → 별도 전송 루프가 대기열에서 꺼내 응답 간격(settings.responseGap)을 지키며 스푼 채팅으로 보냄.
 *   명령 규칙 위반은 fail('안내 문구')로 던지고, handle()이 잡아서 그 변경을 되돌린 뒤 안내 문구를 응답으로 씁니다.
 *   같은 이벤트가 두 번 들어와도(재연결 등) events 테이블의 event.id 로 걸러 한 번만 처리합니다.
 *
 * ■ 주요 상태 (방 하나 = r, 저장은 JSON)
 *   r.id / r.name / r.settings(DJ가 정한 모든 설정) / r.month(현재 달) / r.live(방송 중 여부)
 *   r.users[청취자ID]  → freshUser() 구조: exp, pt, tickets(복권), attendance(마지막 출석일), daily(하루 한도 카운터),
 *                        bag(아이템 개수), buffs(버프 만료 시각 ms), book(도감), keeps(킵 보유), lastCommand(쿨다운 기준 시각)
 *   r.songs(신청곡 대기열) / r.current / r.previous / r.songHistory / r.songSelection / r.playbackControl
 *   r.lastResponse(봇이 마지막으로 답한 시각 → 응답 간격 계산) / r.settingsRevision(설정이 바뀔 때마다 +1, 웹 화면 충돌 방지)
 *   r.report(방송 요약 집계) / r.liveSession·r.liveStats·r.liveSlots(방송 시간 집계) / r.battle·r.lastBattle(후원 대결)
 *   r.poll(투표) / r.spoonGoal(스푼 목표) / r.seen(최근 본 청취자) / r.special(황금주사위 등 특별 보상 대기)
 *   봇 인스턴스(Engine) 메모리: spam(도배 감시) · conversation(대화 맥락) · diningPrompts(지역 되묻기 대기) · bulk(여러 쪽 답 도배 방지)
 *
 * ■ 읽는 요령
 *   코드는 한 줄에 여러 문장을 붙인 압축 스타일입니다. 주석은 코드 위 줄에 달았고, 문자열·실행 코드는 건드리지 않았습니다.
 */
// ── 모듈 가져오기(import) ── ESM(ES Module) 문법: 다른 파일에서 export 한 함수·상수를 이름으로 꺼내 씁니다.
// 이 파일(core.mjs)은 명령어를 분배하는 "교통정리" 역할이고, 실제 기능(운세·퀴즈·끝말잇기 등)은 아래의 작은 모듈들이 맡습니다.
// 이렇게 나누면 파일 하나가 너무 커지지 않고 기능별로 따로 테스트할 수 있습니다. './public/…' 는 웹 화면과 함께 쓰는 공용 코드입니다.
// 자동 운영 프로필(퀴즈·복권·출석 등을 한꺼번에 켜고 끄기)
import {setAutomation} from './automation.mjs';
// 메뉴판(후원 리액션) 붙여넣기 문장 분석
import {parseMenuPaste} from './public/menu-paste.mjs';
import {parseDday,ddayLines,ddayLabel,parsePicks,DDAY_MAX,DDAY_NAME_MAX,INFO_CARDS,cleanInfo,lottoNumbers,parseRange,GOODNIGHTS,QUOTES,popularSongs,topRequesters,cleanTarget,compatibility,compatLabel,MOODS,moodIcon,moodTally,luckyToday,tarotToday,kstClock,kstDateLabel,daysToNewYear,nicknameToday,COMFORTS,LUCK_KINDS,luckScore,COFFEES,recentPlayNote,closingText,CLOSING_RE,attendanceMilestone,kstStamp,saveBroadcastLog,broadcastLogLine} from './broadcast-tools.mjs';
// 날씨·맛집·여행 같은 "어시스턴트 요청"(외부 호출이 필요한 말)인지 판별 / 자연 대화(AI) / 맛집·여행 질의 분석
import {assistantRequest} from './lifestyle.mjs';
import {Conversation,squash,callsBot,botNames,talkOf,fallbackChat} from './converse.mjs';
// 사람처럼 말하기: 청취자 기억(ViewerNotes) · 타자 치는 시간(typingDelayMs) · 긴 답 두 줄 나누기(splitIntoLines)
import {ViewerNotes,typingDelayMs,splitIntoLines} from './human-touch.mjs';
import {diningQuery,diningPrompt,normalizeCommand} from './dining.mjs';
import {travelKinds,travelQuery,travelPrompt} from './travel.mjs';
import {DEFAULT_CHARGE_NOTICE,LEGACY_CHARGE_NOTICE,spoonChargeReply} from './public/spoon-charge.mjs';
import {touchQueue,applySongAction} from './song-queue.mjs';
import {rewardListening} from './listening.mjs';
import {recordLiveSlot,autoRegularSchedule,nextRegularBroadcast,untilText} from './regular-schedule.mjs';
import {pickBalance,BALANCE_MINUTES} from './balance.mjs';
import {pickManitto,manittoText,relayActive,relayStart,relayAdd,relayText,relayFinish,emojiActive,emojiStart,emojiQuestionText,emojiHint,emojiGuess,emojiGiveUp} from './fun-pack.mjs';
// 가벼운 재미 명령 묶음(fun-pack ~ fun-pack9, fun-catalog): 저장 상태가 거의 없고 문구만 만들어 돌려주는 모듈들
import {poemText,colorText,conchText} from './fun-pack2.mjs';
import {horoscopeText,animalText,proverbText} from './fun-pack3.mjs';
import {mbtiText,idiomText,englishText} from './fun-pack4.mjs';
import {bloodText,wordText,lineText} from './fun-pack5.mjs';
import {titleText,challengeText,placeText} from './fun-pack6.mjs';
import {workoutText,snackText,moodText} from './fun-pack7.mjs';
import {genreText,hobbyText,dreamText} from './fun-pack8.mjs';
// 이름 풀이 · 하루 점수 · 오늘의 색 조합 (이름/날짜로 정해지는 한 줄 문구를 만드는 순수 함수들)
import {nameText,dayScoreText,colorSetText} from './fun-pack9.mjs';
import {FUN_CATALOG,CATALOG_COMMANDS,catalogText} from './fun-catalog.mjs';
// 칭찬·아재개그 / 끝말잇기 / 도배 방지(SpamGuard) / 초성 퀴즈 / 귀여운 말투 단계 / 스푼 목표 / 봇 이름 / 봇 수다 단계 / 채팅왕 / 먹튀 감지 / 추첨
import {compliment,joke} from './cheer.mjs';
import {startChain,chainStatus,stopChain,playChain,finishIdle,chainBoard} from './word-chain.mjs';
import {SpamGuard,SPAM_SAME_COUNT,SPAM_BURST_COUNT,SPAM_MUTE_MS} from './spam-guard.mjs';
import {startChosung,answerChosung,giveUpChosung,finishIdleChosung,chosungBoard,addChosungWord,removeChosungWord,listChosungWords} from './chosung.mjs';
import {CUTE_LEVELS} from './cute-tone.mjs';
import {parseGoal,setGoal,clearGoal,goalText,addGoalDonation} from './goal.mjs';
import {parseBotName} from './bot-tag.mjs';
import {parseLevel,applyLevel,currentLevel,LEVEL_TEXT,botStatusText} from './chat-level.mjs';
import {countChat,rankText,myChatText,ranking,rankOf,resetRace} from './chat-race.mjs';
import {trackJoin,noteGreeting,checkLeavers} from './hit-run.mjs';
import {noteChatter,parseRaffle,drawRaffle,raffleText,pickMenu} from './raffle.mjs';
// 사연함 / DJ 도구(타이머·휴방일) / 방문 기록 / 생일 / 대상 지정(@아이디·닉네임) / 곡 삭제 / 애청지수 계산
import {addStory,takeStory,cancelStory,storyPreview,storyCount,clearStories} from './stories.mjs';
import {parseTimer,durationText,addTimer,timerList,cancelTimers,parseOffDay,addOffDay,removeOffDay,upcomingOffDays,offDayLabel,offDayNotice} from './dj-tools.mjs';
import {recordVisit,welcomeText,visitSummary} from './visits.mjs';
import {parseBirthday,birthdayLabel,setBirthday,birthdayGreeting,birthdaysToday} from './birthday.mjs';
import {parseTicketGrant,resolveTarget,cleanAccountAlias,userTag,spoonHandle} from './targets.mjs';
import {deleteSongCommand} from './song-deletion.mjs';
import {affinityScore,affinityRank,creditChat,collectAffinityNotices} from './public/affinity.mjs';
import {temperatureEvent,officialTemperature,temperatureSummary} from './public/affinity.mjs';
// 곡 영상 저장소 / 페이지 나누기(chatPage) / DJ 상태 / 운세 / 실드·선물 / 말투 훈련 / 응답 대기열(Outbox) / 복권 / 퀴즈 / 쉬운 도움말 / 빠른 설정
import {savedSongVideo,rememberSongVideo} from './song-library.mjs';
import {chatPage} from './pagination.mjs';
import {customGame,quickCommandField} from './public/game-rules.mjs';
import {gameDefaults,validateGames,cooldownText,changeCooldown,adjustReward,grantSponsorReward,
  sponsorOdds,spinSponsor,rewardSummary,playArcade,arcadeStats} from './studio-games.mjs';
import {DJ_STATUS_PRESETS,DJ_STATUS_CLEAR,DJ_STATUS_MAX,setDjStatus,djStatusLine,djElapsed,parseAway} from './dj-status.mjs';
import {fortuneReply} from './fortune.mjs';
import {shieldText,parseShield,applyShield,parseGift,giftPt} from './shield-gift.mjs';
import {parseToneExample,addExample,addAvoid,listTone,removeExample,TONE_MAX,AVOID_MAX} from './tone-training.mjs';
import {Outbox} from './outbox.mjs';
import {LOTTERY_RANKS,drawLottery,lotteryPrize,lotteryRewardTable} from './lottery.mjs';
import {playQuiz,plainQuizAnswer,activeQuizRound} from './quiz.mjs';
import {isHelpAsk,startText,helpTopic,helpTopicName,suggestCommand,suggestText} from './easy-help.mjs';
import {quickSetup,setupChecklist} from './quick-setup.mjs';
// 봇 발언량 상한 / 명령 사용 통계 / 신규 청취자 안내 / 설정 백업 비교 / 요금제(기능 잠금) / 말투 스타일 / 키워드 응답 확장 / 신청곡 문자열 분석
import {BOT_CAP_MIN,BOT_CAP_MAX,botStats,sentLastHour,capReached,statsText,keepResetWarning,recommendCap,recommendText} from './bot-volume.mjs';
import {recordUsage,usageText} from './command-usage.mjs';
import {greetingDefaults,validateGreetings,queueFirstChat,observeDepartures,cancelPendingDeparture} from './broadcast-greetings.mjs';
import {shouldGuide,markGuided,guideKey,guideText} from './newcomer-guide.mjs';
import {backupLabel,historyText,diffMessage} from './backup-diff.mjs';
import {hasFeature,lockedText,planText,trialBlock,startTrial,TRIAL_DAYS} from './plans.mjs';
import {STYLES,styleStatusText,styleSampleText,applyStyle} from './speech-style.mjs';
import {extraDefaults,normalizeExtras,validateExtras,keywordReply,keywordMatches,playMiniGame} from './extras.mjs';
import {parseSongRequest,songVideoId,youtubeId,musicPlatform,groupKeeps,keepName,keepExpiryLabel} from './public/song-utils.mjs';
// ── Node 내장 모듈 ── (외부 패키지 없이 SQLite·암호·파일 기능을 씁니다)
// node:sqlite=저장소 / node:crypto=난수·UUID·해시 / node:fs·path=DB 스냅샷 백업 파일 관리
import { DatabaseSync } from 'node:sqlite';
import { randomInt, randomUUID,randomBytes,createHash } from 'node:crypto';
import { mkdirSync, renameSync, rmSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// ═══ 1. 상수·기본 설정 ═══
// 하루(한국 시간 기준) 획득 한도입니다. 포인트·경험치 무한 적립(어뷰징)을 막기 위한 안전장치로, credit()·낚시에서 적용합니다.
//   exp=낚시 EXP/일 · fish=낚시 PT/일 · odd=홀짝 이익 PT/일 · total=모든 출처 합계 PT/일(이 값에 닿으면 achievers에 기록)
export const LIMIT = { exp: 200000, fish: 200000, odd: 500000, total: 1000000 };
export const RARITIES = ['일반', '고급', '희귀', '영웅', '전설'];
// 물고기 희귀도(0 일반 ~ 4 전설)별로 허용되는 [최소 PT, 최대 PT] 범위. validateSettings가 물고기 설정을 이 범위로 검사합니다.
const ranges = [[50,2000],[2050,5000],[5050,10000],[10050,50000],[50050,80000]];
// 상점 기본 상품 3종(id 고정: rare=희귀 확률 UP / exp=낚시 EXP 2배 / odd=홀 확률 UP). price는 PT, 효과는 minutes(20분) 지속.
// 설정(settings.items)에서는 가격·판매 여부·재고만 바꿀 수 있고 id·지속시간(20분)은 validateSettings가 고정합니다.
export const ITEMS = [
  { id:'rare', name:'희귀 물고기 확률 UP', price:10000, minutes:20, enabled:true, stock:null },
  { id:'exp', name:'낚시 EXP 2배', price:20000, minutes:20, enabled:true, stock:null },
  { id:'odd', name:'홀 확률 UP', price:50000, minutes:20, enabled:true, stock:null },
];
/**
 * 새 방의 기본 설정을 만들어 돌려줍니다. (Store.create 와 설정 초기화·보정에서 사용)
 * 새 설정 항목을 추가할 때는 ① 여기 기본값 ② NEW_SETTING_KEYS ③ validateSettings 검증, 세 곳을 함께 고쳐야
 * 이미 운영 중인 방(저장된 옛 설정)에서도 안전하게 동작합니다.
 * 응답 관련 핵심 값: cooldown=한 사람이 명령을 다시 칠 수 있기까지 20초, responseGap=봇 응답 사이 최소 간격 3초(도배 방지).
 */
export function defaults() {
  return {
    ...extraDefaults(),...gameDefaults(),...greetingDefaults(),
    pauseItems:false, cooldown:20, responseGap:3, quiet:false, botOff:false, fishing:false, odd:false,
    roulette:false, rouletteRewards:[{id:'miss',name:'꽝',weight:1,miss:true}],
    spoonNotice:DEFAULT_CHARGE_NOTICE,
    introEnabled:true,introText:'🤖 방송 도우미 메이트예요! 신청곡·출석·게임을 돕고, 명령어 없이 말을 걸어도 대답해요 ♡ 명령어는 !도움말로 확인하세요.',
    likeGreetingEnabled:true,likeGreeting:'{name}님, 좋아요 감사합니다 ♥',
    attendance:true, requests:true, duplicateSongs:false, requestMax:10,
    expPerCast:60, miss:0, payout:'random', goldenPolicy:'pending',
    betMin:100, betMax:50000, levelStep:10000,
    notice:'하트를 눌러주세요 ♥', welcome:'{name}님, 어서 오세요!',
    // donation은 기본 감사 인사입니다. donationReactions에는 {"10": "하트 💖"}처럼 금액별 문구를 저장합니다.
    donation:'{name}님, {amount} 스푼 감사합니다!', donationReactions:{}, donationMenuTitle:'', regularSchedule:'', smartWelcome:true, bannedWords:[],
    // 큰 후원 복권 전체 지급: 기본은 꺼짐. 켜면 후원 스푼이 기준 이상일 때 등록된 모든 청취자에게 복권을 지급합니다.
    donationTicketEnabled:false, donationTicketMin:100, donationTicketCount:1,
    // 복권 등수별 보상: 1등(3개 일치)은 EXP+PT, 2등(2개)은 EXP만, 3등(1개)은 PT만 줍니다. 값은 관리 화면에서 바꿀 수 있습니다.
    // 낚시 결과에 '누가 잡았는지' 표시하는 방식: both(닉네임+고유 ID) / nickname / id / off(표시 안 함)
    fishingWho:'both',
    // 화면 캡처 기준: 후원 한 건이 이 스푼 이상일 때만 확장 기능이 방송 화면을 캡처합니다. (기본 200스푼, 예전 기본값은 300)
    // screenCaptureMinApplied: 기본값을 300에서 200으로 낮춘 변경을 이미 적용했다는 표시입니다. 이 표시가 없는 예전 방은 불러올 때 한 번만 처리합니다.
    screenCaptureMin:200,screenCaptureMinApplied:true,
    // DJ 랭킹(일라디·월라디): 스푼이 순위를 API로 알려 주지 않아 DJ가 직접 입력합니다. 빈 값(null)은 미등록입니다. 넥스트초이스 등급은 월라디 순위로 자동 계산합니다.
    // 날짜·월 표시(…Date/…Month)는 값을 입력한 때를 기록해, 오래된 값에 '(기준일)'을 붙이는 데 씁니다.
    djRankDaily:null, djRankDailyDate:'', djRankMonthly:null, djRankMonthlyMonth:'',
    // 지난달 월라디 순위: 새 달의 순위를 처음 입력하면 이전 달 값이 자동으로 옮겨 오고, !랭킹등록 지난달 85로 직접 넣을 수도 있습니다.
    djRankPrevMonthly:null, djRankPrevMonth:'',
    // 낚시 행운 보너스(%): 고급 이상 물고기(황금주사위 제외)의 가중치를 이만큼 늘려 PT가 큰 물고기가 더 자주 나오게 합니다. 0이면 보너스 없음.
    fishingLuck:100,
    // 후원 레벨 보상: 한 번에 기준 스푼 이상 후원한 청취자에게 '스푼 수 × 스푼당 EXP'를 줘서 레벨이 오르게 합니다.
    donationExpEnabled:true, donationExpMin:20, donationExpPerSpoon:20,
    // 후원자 복권 지급: 한 번에 기준 스푼 이상 후원한 '후원자 본인'에게 복권을 줍니다. (모든 청취자에게 주는 donationTicket*과는 별개입니다)
    donationDonorTicketEnabled:true, donationDonorTicketMin:10, donationDonorTicketCount:1,
    // 후원할 때마다 지급(기본 켜짐): 켜면 후원 스푼 수와 상관없이 DJ에게 후원할 때마다 후원자에게 복권을 줍니다. 끄면 위 기준 스푼 이상일 때만 줍니다.
    donationDonorTicketEvery:true,
    // 후원 대결: !대결로 참가한 사람들이 정해진 시간 동안 DJ에게 후원한 스푼 합계로 1·2·3등을 겨룹니다. 순위별 보상(PT·EXP)은 자동 지급하고,
    // 실제 스푼 선물(battleGiftSpoons, 0이면 안내 없음)은 봇이 옮길 수 없어서 채팅으로 안내만 합니다.
    battleEnabled:true, battleMinutes:5, battleGiftSpoons:10,
    // 팀 대결(청팀·백팀): 목표 스푼을 먼저 모은 팀이 이기고, 진 팀이 이긴 팀에 줄 스푼은 '선물 약속' 안내만 합니다. (0이면 안내 없음)
    battleTargetSpoons:100, battleTeamGiftSpoons:100,
    battleFirstPt:300, battleFirstExp:300, battleSecondPt:150, battleSecondExp:150, battleThirdPt:50, battleThirdExp:50,
    lotteryFirstExp:300, lotteryFirstPt:300, lotterySecondExp:150, lotterySecondPt:0, lotteryThirdExp:0, lotteryThirdPt:50,
    monthlyRank:'', monthlyRankMonth:'', playlistMode:false, playlistTitle:'플레이리스트 방송',
    fish:[
      ['붕어',0,35,10,40],['피라미',0,25,5,15],['잉어',1,20,30,100],
      ['붕어(희귀)',2,12,20,50],['참치',3,6,100,250],['황금잉어',4,1,40,100],
      ['황금주사위',4,1,5,10],
    ].map(([name,rarity,weight,minSize,maxSize],i)=>({id:`fish-${i}`,name,rarity,weight,minSize,maxSize,minPt:ranges[rarity][0],maxPt:ranges[rarity][1],golden:name==='황금주사위'})),
    items:structuredClone(ITEMS),
    announcements:[{id:'heart',enabled:false,minutes:10,text:'하트를 눌러주세요 ♥'}],
    pending:['기본 물고기·확률은 예시값','물고기 PT 무작위 지급은 임시값','황금주사위 한도 정책 미정: 보상 보류','복권 1장·독립 추첨은 임시값','베팅 100~50,000 PT·레벨당 10,000 EXP는 임시값'],
  };
}
/**
 * 한국 시간(UTC+9) 기준 날짜를 돌려줍니다. 서버 시간대와 상관없이 항상 KST 하루/한 달로 일일 한도·월간 초기화를 셉니다.
 * 반환: {day:'2026-12-09', month:'2026-12'}
 */
export function dates(ms=Date.now()) {
  const day = new Date(ms+9*3600000).toISOString().slice(0,10);
  return {day,month:day.slice(0,7)};
}
// 넥스트초이스 등급(스푼 공식 안내 기준): 월간 DJ 순위 410위 이내에서 정해지고, 등급마다 필요한 방송일수·방송시간이 다릅니다.
// settle=정산 비율(%), payoutDays=환전 처리일(영업일), benefits=등급별 혜택입니다. (스푼 Choice DJ 안내 기준, 선정 결과는 매월 1일 오후 6~7시 사이 갱신)
export const CHOICE_TIERS=[
  {key:'top',name:'Top Choice',min:1,max:10,days:20,hours:45,settle:70,payoutDays:1,benefits:['라이브 시 스푼이 선정한 DJ 상단 번들 노출','시그니처 스티커','최초 선정 시 순금 명함 지급','1위 선정 시 순금 숟가락 지급','랭킹 부스터 10개','방송시간 연장 10개','고정매니저+3 30일','퀵메시지+3 30일']},
  {key:'star',name:'Star Choice',min:11,max:110,days:20,hours:45,settle:65,payoutDays:2,benefits:['라이브 시 스푼이 선정한 DJ 상단 번들 노출','방송시간 연장 5개','고정매니저+3 15일','퀵메시지+3 15일']},
  {key:'normal',name:'Normal Choice',min:111,max:410,days:15,hours:30,settle:60,payoutDays:2,benefits:['방송시간 연장 5개','고정매니저+3 7일','퀵메시지+3 7일']},
];
// 순위에 해당하는 등급을 돌려줍니다. 410위 밖이거나 순위가 없으면 null입니다.
export const choiceTier=rank=>Number.isSafeInteger(rank)&&rank>=1?CHOICE_TIERS.find(tier=>rank>=tier.min&&rank<=tier.max)||null:null;
// 한 단계 위 등급과, 거기까지 몇 등을 더 올라가야 하는지 돌려줍니다. 이미 Top Choice이거나 순위가 없으면 null입니다.
// 예) 45위(Star) → Top Choice까지 35등, 411위(선정권 밖) → Normal Choice까지 1등
export function choiceNext(rank){
  if(!Number.isSafeInteger(rank)||rank<1)return null;
  const current=choiceTier(rank),next=current?CHOICE_TIERS[CHOICE_TIERS.indexOf(current)-1]:CHOICE_TIERS.at(-1);
  return next?{tier:next,left:rank-next.max}:null;
}
// '2026-01' → '2025-12' 처럼 바로 전 달을 문자열로 구합니다. (지난달 월라디 순위 표시용)
const previousMonth=month=>{const [year,mon]=String(month).split('-').map(Number);return mon===1?`${year-1}-12`:`${year}-${String(mon-1).padStart(2,'0')}`;};
// DJ가 입력한 순위가 바뀌면 '언제 입력했는지'를 기록합니다. 오래된 값에는 답변에 (기준일)을 붙이기 위해서입니다.
// 웹 설정 저장과 채팅의 !랭킹등록이 같은 함수를 씁니다. prev는 바뀌기 전 설정, next는 바뀐 설정입니다.
export function stampDjRank(prev,next,ms=Date.now()){
  const {day,month}=dates(ms),changed=key=>next[key]!==prev[key];
  if(next.djRankDaily===null)next.djRankDailyDate='';else if(changed('djRankDaily')||!next.djRankDailyDate)next.djRankDailyDate=day;
  if(next.djRankMonthly===null)next.djRankMonthlyMonth='';
  else if(changed('djRankMonthly')||!next.djRankMonthlyMonth){
    // 새 달의 순위를 처음 입력하면, 이전 달에 입력해 둔 순위가 '지난달' 순위가 됩니다. (지난달 값을 직접 고쳤다면 그대로 둠)
    if(changed('djRankMonthly')&&!changed('djRankPrevMonthly')&&prev.djRankMonthly!==null&&prev.djRankMonthlyMonth&&prev.djRankMonthlyMonth!==month){next.djRankPrevMonthly=prev.djRankMonthly;next.djRankPrevMonth=prev.djRankMonthlyMonth;}
    next.djRankMonthlyMonth=month;
  }
  if(next.djRankPrevMonthly===null)next.djRankPrevMonth='';
  else if(!next.djRankPrevMonth||(changed('djRankPrevMonthly')&&next.djRankPrevMonth===prev.djRankPrevMonth))next.djRankPrevMonth=previousMonth(month);
  return next;
}
/**
 * 설정 객체를 검증하고 보정해 돌려줍니다. 웹 관리 화면 저장·백업 복원·시작할 때 공통으로 씁니다.
 * 두 단계로 동작합니다: ① 값이 없으면(이 기능이 생기기 전에 저장된 설정) 기본값을 채움 ② 범위·형식이 틀리면 Error를 던짐.
 * 던진 메시지는 관리 화면에 그대로 보이므로 DJ가 읽을 수 있는 한국어 문장입니다. 주의: 받은 s를 직접 수정(??=, 대입)합니다.
 */
export function validateSettings(s) {
  validateGames(s);
  validateGreetings(s);
  // 이 기능이 생기기 전에 저장한 설정에는 메뉴판이 없으므로 빈 메뉴판부터 시작합니다.
  s.donationReactions??={};
  // 메뉴판 제목(비어 있으면 '후원 메뉴판')은 한 줄, 40자 이내입니다.
  s.donationMenuTitle??='';
  // DJ 정규 방송 시간(예: 매주 월·수·금 밤 10시~12시) · 한 줄 100자 이내, 비어 있으면 미등록
  s.regularSchedule??='';
  // 입장 인사를 첫 방문·오랜만·N번째 방문에 맞게 바꿀지 (기본 켬)
  s.smartWelcome??=true;
  if(typeof s.regularSchedule!=='string'||[...s.regularSchedule.trim()].length>100||/[\r\n]/.test(s.regularSchedule))throw Error('정규시간은 100자 이내 한 줄로 입력하세요.');
  s.regularSchedule=s.regularSchedule.trim();
  if(typeof s.donationMenuTitle!=='string'||[...s.donationMenuTitle.trim()].length>40||/[\r\n]/.test(s.donationMenuTitle))throw Error('메뉴판 제목은 40자 이내 한 줄로 입력하세요.');
  s.donationMenuTitle=s.donationMenuTitle.trim();
  // 저장하거나 백업을 복원할 때도 채팅에서 등록할 때와 같은 개수, 금액, 문구 길이 제한을 확인합니다.
  if(!s.donationReactions||typeof s.donationReactions!=='object'||Array.isArray(s.donationReactions)||Object.keys(s.donationReactions).length>50||Object.entries(s.donationReactions).some(([amount,reaction])=>!validReactionAmount(amount)||typeof reaction!=='string'||!reaction.trim()||reaction.length>100||/[\r\n]/.test(reaction)))throw Error('메뉴판은 최대 50개이며, 각 항목은 양의 정수 스푼과 1~100자 한 줄 문구가 필요합니다.');
  // 큰 후원 복권 전체 지급 설정입니다. 이 기능이 생기기 전에 저장한 설정에는 없으므로 꺼진 상태로 시작합니다.
  s.donationTicketEnabled??=false;s.donationTicketMin??=100;s.donationTicketCount??=1;
  if(typeof s.donationTicketEnabled!=='boolean'||!Number.isSafeInteger(s.donationTicketMin)||s.donationTicketMin<1||s.donationTicketMin>100000000||!Number.isSafeInteger(s.donationTicketCount)||s.donationTicketCount<1||s.donationTicketCount>ALL_TICKET_GRANT_MAX)throw Error(`큰 후원 복권 지급은 켜기/끄기, 기준 스푼(1 이상 정수), 복권 수(1~${ALL_TICKET_GRANT_MAX}장 정수)로 설정하세요.`);
  // 낚시 결과 표시 방식은 정해진 네 가지 중 하나여야 합니다. 이전 설정에는 없으므로 기본값(닉네임+고유 ID)을 채웁니다.
  if(s.fishingWho===undefined)s.fishingWho='both';
  if(!['both','nickname','id','off'].includes(s.fishingWho))throw Error('낚시 결과 표시 방식은 닉네임+고유 ID, 닉네임만, 고유 ID만, 표시 안 함 중에서 고르세요.');
  // 후원 대결 설정: 켜기/끄기, 기본 시간(1~120분), 실제 스푼 선물 안내 수량(0~1000), 순위별 PT·EXP(0~1,000,000). 이전 설정에는 값이 없을 때만 기본값을 채웁니다.
  for(const [key,fallback] of [['battleEnabled',true],['battleMinutes',5],['battleGiftSpoons',10],['battleFirstPt',300],['battleFirstExp',300],['battleSecondPt',150],['battleSecondExp',150],['battleThirdPt',50],['battleThirdExp',50]])if(s[key]===undefined)s[key]=fallback;
  if(typeof s.battleEnabled!=='boolean'||!Number.isSafeInteger(s.battleMinutes)||s.battleMinutes<1||s.battleMinutes>120)throw Error('후원 대결은 켜기/끄기와 기본 시간(1~120분 정수)으로 설정하세요.');
  if(!Number.isSafeInteger(s.battleGiftSpoons)||s.battleGiftSpoons<0||s.battleGiftSpoons>1000)throw Error('후원 대결 스푼 선물 안내는 0~1000 사이의 정수로 입력하세요. (0이면 안내하지 않습니다)');
  for(const key of ['battleFirstPt','battleFirstExp','battleSecondPt','battleSecondExp','battleThirdPt','battleThirdExp'])if(!Number.isSafeInteger(s[key])||s[key]<0||s[key]>1000000)throw Error('후원 대결 순위 보상은 0~1,000,000 사이의 정수로 입력하세요.');
  // DJ 랭킹: 비어 있거나 0이면 미등록(null)으로 봅니다. 순위는 1~1,000,000의 정수입니다.
  for(const [key,label] of [['djRankDaily','일라디 순위'],['djRankMonthly','월라디 순위'],['djRankPrevMonthly','지난달 월라디 순위']]){
    if(s[key]===undefined||s[key]===0||s[key]==='')s[key]=null;
    if(s[key]!==null&&(!Number.isSafeInteger(s[key])||s[key]<1||s[key]>1000000))throw Error(`${label}은(는) 1~1,000,000 사이의 정수로 입력하거나 비워 두세요.`);
  }
  for(const key of ['djRankDailyDate','djRankMonthlyMonth','djRankPrevMonth']){
    if(s[key]===undefined)s[key]='';
    if(typeof s[key]!=='string'||s[key].length>10)throw Error('DJ 랭킹 기준 날짜 값이 올바르지 않습니다.');
  }
  // 팀 대결 목표 스푼(1~1,000,000)과 진 팀이 이긴 팀에 줄 선물 약속 스푼(0~100,000, 0이면 안내 없음)
  if(s.battleTargetSpoons===undefined)s.battleTargetSpoons=100;
  if(s.battleTeamGiftSpoons===undefined)s.battleTeamGiftSpoons=100;
  if(!Number.isSafeInteger(s.battleTargetSpoons)||s.battleTargetSpoons<1||s.battleTargetSpoons>1000000)throw Error('후원 팀 대결 목표 스푼은 1~1,000,000 사이의 정수로 입력하세요.');
  if(!Number.isSafeInteger(s.battleTeamGiftSpoons)||s.battleTeamGiftSpoons<0||s.battleTeamGiftSpoons>100000)throw Error('후원 팀 대결 선물 약속 스푼은 0~100,000 사이의 정수로 입력하세요. (0이면 안내하지 않습니다)');
  // 화면 캡처 기준 스푼(1 이상 정수). 이 기능이 생기기 전에 저장한 설정에는 없으므로 값이 없을 때만 기본값을 채웁니다.
  if(s.screenCaptureMin===undefined)s.screenCaptureMin=200;
  s.screenCaptureMinApplied??=true; // 설정을 저장하는 시점부터는 DJ가 정한 값(300 포함)을 그대로 유지합니다.
  if(!Number.isSafeInteger(s.screenCaptureMin)||s.screenCaptureMin<1||s.screenCaptureMin>100000000)throw Error('화면 캡처 기준 스푼은 1 이상의 정수로 입력하세요.');
  // 낚시 행운 보너스(0~1000%)와 후원 레벨 보상 설정입니다. 이전 설정에는 없으므로 값이 없을 때만 기본값을 채웁니다.
  if(s.fishingLuck===undefined)s.fishingLuck=100;
  if(s.donationExpEnabled===undefined)s.donationExpEnabled=true;
  if(s.donationExpMin===undefined)s.donationExpMin=20;
  if(s.donationExpPerSpoon===undefined)s.donationExpPerSpoon=20;
  if(s.donationDonorTicketEnabled===undefined)s.donationDonorTicketEnabled=true;
  if(s.donationDonorTicketMin===undefined)s.donationDonorTicketMin=10;
  if(s.donationDonorTicketCount===undefined)s.donationDonorTicketCount=1;
  if(s.donationDonorTicketEvery===undefined)s.donationDonorTicketEvery=true;
  if(typeof s.donationDonorTicketEvery!=='boolean')throw Error('후원할 때마다 복권 지급 설정은 켬/끔이어야 합니다.');
  if(typeof s.donationDonorTicketEnabled!=='boolean'||!Number.isSafeInteger(s.donationDonorTicketMin)||s.donationDonorTicketMin<1||s.donationDonorTicketMin>100000000||!Number.isSafeInteger(s.donationDonorTicketCount)||s.donationDonorTicketCount<1||s.donationDonorTicketCount>ALL_TICKET_GRANT_MAX)throw Error(`후원자 복권 지급은 켜기/끄기, 기준 스푼(1 이상 정수), 복권 수(1~${ALL_TICKET_GRANT_MAX}장 정수)로 설정하세요.`);
  if(!Number.isSafeInteger(s.fishingLuck)||s.fishingLuck<0||s.fishingLuck>1000)throw Error('낚시 행운 보너스는 0~1000 사이의 정수(%)로 입력하세요.');
  if(typeof s.donationExpEnabled!=='boolean'||!Number.isSafeInteger(s.donationExpMin)||s.donationExpMin<1||s.donationExpMin>100000000||!Number.isSafeInteger(s.donationExpPerSpoon)||s.donationExpPerSpoon<1||s.donationExpPerSpoon>100000)throw Error('후원 레벨 보상은 켜기/끄기, 기준 스푼(1 이상 정수), 스푼당 EXP(1~100,000 정수)로 설정하세요.');
  // 복권 등수별 보상(EXP·PT)은 0~1,000,000 사이의 정수입니다. 이 기능이 생기기 전에 저장한 설정에는 기본값을 채웁니다.
  for(const [key,fallback] of [['lotteryFirstExp',300],['lotteryFirstPt',300],['lotterySecondExp',150],['lotterySecondPt',0],['lotteryThirdExp',0],['lotteryThirdPt',50]]){
    // 값이 아예 없을 때(이전 설정)만 기본값을 채웁니다. null이나 글자는 잘못된 값으로 거부합니다.
    if(s[key]===undefined)s[key]=fallback;
    if(!Number.isSafeInteger(s[key])||s[key]<0||s[key]>1000000)throw Error('복권 등수 보상은 0~1,000,000 사이의 정수로 입력하세요.');
  }
  // 게임 확장 설정(퀴즈·가위바위보·키워드 응답 등)은 extras.mjs 가 따로 검증합니다. 아래부터는 낚시·상점·룰렛·응답 간격 등 기본 설정입니다.
  validateExtras(s);s.pauseItems??=false;if(typeof s.pauseItems!=='boolean')throw Error('아이템 일시정지 설정을 확인하세요.');
  s.spoonNotice??=defaults().spoonNotice;if(typeof s.spoonNotice!=='string'||!s.spoonNotice.trim()||s.spoonNotice.length>200)throw Error('스푼 충전 안내는 1~200자로 입력하세요.');
  s.introEnabled??=true;s.introText??=defaults().introText;if(typeof s.introEnabled!=='boolean'||typeof s.introText!=='string'||!s.introText.trim()||s.introText.length>200)throw Error('프로그램 소개 문구는 1~200자로 입력하세요.');
  s.roulette??=false;s.rouletteRewards??=defaults().rouletteRewards;s.likeGreetingEnabled??=true;s.likeGreeting??=defaults().likeGreeting;
  if(typeof s.roulette!=='boolean'||typeof s.likeGreetingEnabled!=='boolean'||typeof s.likeGreeting!=='string'||!s.likeGreeting.trim()||s.likeGreeting.length>200)throw Error('룰렛·좋아요 인사 설정을 확인하세요.');
  if(!Array.isArray(s.rouletteRewards)||!s.rouletteRewards.length||s.rouletteRewards.length>30)throw Error('룰렛 항목은 1~30개로 설정하세요.');
  const rewardIds=new Set();for(const item of s.rouletteRewards){if(typeof item.id!=='string'||!item.id||rewardIds.has(item.id)||typeof item.name!=='string'||!item.name.trim()||item.name.length>100||!Number.isSafeInteger(item.weight)||item.weight<1||item.weight>100000||typeof item.miss!=='boolean')throw Error('룰렛 보상 이름·가중치·꽝 여부를 확인하세요.');rewardIds.add(item.id);}
  if(s.roulette&&!s.rouletteRewards.some(i=>!i.miss))throw Error('룰렛을 켜려면 당첨 보상을 하나 이상 등록하세요.');
  // 기본 숫자 설정 검사: cooldown(개인 명령 쿨다운 초) · responseGap(봇 응답 간격 초) · requestMax(1인 신청곡 대기 한도) ·
  // expPerCast(낚시 1회 EXP, 60 고정) · betMin/betMax(홀짝 베팅 범위) · levelStep(레벨당 필요 EXP)
  const integer=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
  for (const [k,min,max] of [['cooldown',1,3600],['responseGap',1,120],['requestMax',1,100],['expPerCast',60,60],['betMin',1,500000],['betMax',1,500000],['levelStep',1,100000000]])
    if(!integer(s[k],min,max)) throw Error(`${k}: ${min}~${max} 사이 정수가 필요합니다.`);
  if(s.betMin>s.betMax) throw Error('최소 베팅이 최대 베팅보다 큽니다.');
  if(!Number.isFinite(s.miss)||s.miss<0||s.miss>100) throw Error('꽝 확률은 0~100입니다.');
  if(!['random','fixed'].includes(s.payout)||!['pending','fishing','special'].includes(s.goldenPolicy)) throw Error('보상 정책이 잘못되었습니다.');
  for(const k of ['quiet','botOff','fishing','odd','attendance','requests','duplicateSongs','playlistMode','smartWelcome']) if(typeof s[k]!=='boolean') throw Error(`${k}: ON/OFF 값이 필요합니다.`);
  for(const k of ['notice','welcome','donation','monthlyRank','monthlyRankMonth','playlistTitle']) if(typeof s[k]!=='string'||s[k].length>500) throw Error(`${k}: 500자 이하 문구가 필요합니다.`);
  // 물고기 목록 검증: 1~100종, ID 중복 금지, 희귀도별 PT 범위(ranges) 준수, 황금주사위는 전설 등급만 가능.
  // 마지막 줄은 '희귀 확률 UP' 아이템이 의미 있으려면 희귀 이상·미만 물고기가 각각 하나 이상 필요하다는 조건입니다.
  if(!Array.isArray(s.fish)||!s.fish.length||s.fish.length>100) throw Error('물고기는 1~100종을 등록하세요.');
  const ids=new Set();
  for(const f of s.fish) {
    if(!f.id||ids.has(f.id)||typeof f.name!=='string'||!f.name.trim()||f.name.length>40) throw Error('물고기 ID·이름이 잘못되었습니다.');
    ids.add(f.id);
    if(!integer(f.rarity,0,4)||!Number.isFinite(f.weight)||f.weight<=0||f.weight>100000) throw Error('희귀도·가중치를 확인하세요.');
    for(const k of ['minPt','maxPt']) if(!integer(f[k],ranges[f.rarity][0],ranges[f.rarity][1])) throw Error(`${f.name}: 등급별 PT 범위를 벗어났습니다.`);
    if(f.minPt>f.maxPt||!integer(f.minSize,1,100000)||!integer(f.maxSize,f.minSize,100000)) throw Error('크기·보상 범위를 확인하세요.');
    if(f.golden&&f.rarity!==4) throw Error('황금주사위는 전설 등급이어야 합니다.');
  }
  if(!s.fish.some(f=>f.rarity>=2)||!s.fish.some(f=>f.rarity<2)) throw Error('확률 아이템을 위해 희귀 이상·미만 물고기가 각각 필요합니다.');
  // 상점 상품: 기본 3종 고정(ITEMS와 같은 id), 가격 1~1억 PT, 지속시간 20분 고정, 재고 null(무제한) 또는 0~100만.
  if(!Array.isArray(s.items)||s.items.length!==3||new Set(s.items.map(i=>i.id)).size!==3) throw Error('상점 기본 상품 3종이 필요합니다.');
  for(const i of s.items) {
    if(i.stock===undefined)i.stock=null;
    if(!ITEMS.some(x=>x.id===i.id)||typeof i.name!=='string'||!i.name.trim()||i.name.length>40||!integer(i.price,1,100000000)||i.minutes!==20||typeof i.enabled!=='boolean'||i.stock!==null&&!integer(i.stock,0,1000000)) throw Error('상품 설정을 확인하세요.');
  }
  // 자동 안내 문구(주기적으로 채팅에 올리는 공지): 최대 30개, 1~1440분(하루) 간격, 문구 200자 이내.
  if(!Array.isArray(s.announcements)||s.announcements.length>30) throw Error('자동 안내는 최대 30개입니다.');
  const notices=new Set();
  for(const a of s.announcements) {
    if(typeof a.id!=='string'||notices.has(a.id)||!integer(a.minutes,1,1440)||typeof a.text!=='string'||!a.text.trim()||a.text.length>200||typeof a.enabled!=='boolean') throw Error('안내 ID·간격·문구를 확인하세요.');
    notices.add(a.id);
  }
  if(!Array.isArray(s.bannedWords)||s.bannedWords.length>100||s.bannedWords.some(x=>typeof x!=='string'||!x||x.length>40)) throw Error('금칙어 목록을 확인하세요.');
  // 'pending'은 화면에 보여 주는 "아직 임시값인 항목" 안내입니다. 저장값과 관계없이 항상 최신 기본 문구로 덮어씁니다.
  s.pending=defaults().pending;
  return s;
}
// ═══ 2. 작은 도우미 함수 · 명령어 목록 ═══
// 출석 연속일수: 어제 또는 오늘 출석했다면 이어진 것이고, 하루라도 빠지면 0으로 봅니다. (한국 시간 기준)
export function attendanceStreak(u,now){const day=dates(now).day;return u.attendance===day||u.attendance===dates(now-86400000).day?Math.max(1,u.attendStreak||0):0;}
// 분 → "1시간 5분" / "42분" 형태의 한국어 문구
const minutesText=minutes=>{const total=Math.max(0,Math.floor(minutes)),h=Math.floor(total/60),m=total%60;return h?`${h}시간 ${m}분`:`${m}분`;};
// 방송 요약(!방송요약) 집계: 방송이 새로 시작될 때부터 신청곡 수와 후원을 셉니다. 사람별 후원 합계는 최대 300명까지만 보관합니다.
const newReport=since=>({since,requests:0,donations:0,spoons:0,donors:{},seen:[]});
/**
 * 후원 1건을 방송 요약(r.report)에 더합니다. (!방송요약 · !후원순위 · !내후원이 이 값을 읽음)
 * hash(후원을 구별하는 값)를 최근 200개까지 기억해 같은 후원 알림이 다시 와도 한 번만 셉니다. 잘못된 금액은 무시합니다.
 */
function tallyDonation(r,hash,amount,user,now){
  if(!Number.isSafeInteger(amount)||amount<1)return;
  r.report??=newReport(r.liveSession?.start||now);
  const rep=r.report;if(rep.seen.includes(hash))return;
  rep.seen.push(hash);if(rep.seen.length>200)rep.seen.shift();
  rep.donations++;rep.spoons=Math.min(Number.MAX_SAFE_INTEGER,rep.spoons+amount);
  const id=String(user?.id??'');if(!id)return;
  if(!rep.donors[id]&&Object.keys(rep.donors).length>=300)return;
  const d=rep.donors[id]??={name:String(user?.nickname||'청취자').slice(0,20),spoons:0};d.spoons+=amount;
}
// 투표 현황 한 줄 문구: "🗳 제목 · 1.보기 3표 · 2.보기 1표"
const pollText=poll=>`🗳 ${poll.title?`${poll.title} · `:''}${poll.options.map((o,i)=>`${i+1}.${o.text} ${o.votes}표`).join(' · ')}`;
// 처음 보는 청취자의 빈 프로필. month는 PT·복권·킵의 월간 초기화 기준 달입니다. (필드 설명은 파일 맨 위 '주요 상태' 참고)
const freshUser=(id,name,month)=>({id,name,month,exp:0,pt:0,tickets:0,wheelTickets:0,attendance:'',daily:{day:'',fishExp:0,fishPt:0,oddPt:0,totalPt:0},bag:{},buffs:{},book:{},keeps:[],lastCommand:0});
// 숫자에 천 단위 쉼표(1,234)를 붙입니다. 채팅 문구 전반에서 사용하는 짧은 이름이라 n 이라고 지었습니다.
const n=x=>Number(x).toLocaleString('ko-KR');
// 느낌표 뒤 첫 낱말이 이 목록에 있으면 진짜 명령어입니다. "!간호사"처럼 정답만 입력한 말과 구분하는 데 쓰며, 겹치면 명령어가 우선입니다.
const KNOWN_COMMANDS=['봇상태','봇수다','봇이름','채팅순위','채팅랭킹','채팅왕','내채팅','칭찬','아재개그','끝말잇기','잇기','목표','추첨','뭐먹지','메뉴추천','밸런스','밸런스게임','사연','익명사연','타이머','휴방','방문','생일','다음방송','정규시간','채팅방','전국날씨','날씨','맛집','카페','채팅','대화','내정보','출석','낚시','홀','짝','홀짝','복권','랭킹','랭킹조회','애청랭킹','경험치랭킹','애청지수','애청온도','온도','라디오메이트','봇호출','랭크','랭크조회','랭킹등록','랭크등록','초이스','초이스조회','초이스안내','초이스등급','초이스기준','방송기록','신청곡','신청취소','신청곡취소','신청곡목록','현재곡','다음곡','이전곡','재생','멈춤','삭제','도감','아이템','가방','버프','킵','룰렛','가위바위보','묵찌빠','주사위','숫자맞히기','퀴즈','정답','보이스카드','운세','방송시간','출석랭킹','내순번','순번','투표','방송요약','스푼','도움말','공지','낚시정보'];
// 여러 낱말로 된 명령도 퀴즈 정답보다 먼저 인식합니다.
KNOWN_COMMANDS.push('메뉴판','전체','전체애청지수','실드','쉴드','선물','명령어','말투','말투학습','말투좋아','말투별로','말투목록','말투삭제','말투초기화','후원순위','내후원','주제','디데이','골라줘','동전','응원','신청접수','규칙','소개','링크','출석현황','로또','랜덤','건배','굿나잇','잘자','명언','인기곡','신청왕','하이파이브','축하','궁합','기분','추천곡','럭키','타로','몇시','날짜','새해','별명','위로','연애운','금전운','건강운','박수','커피','봇점검','도배방지','초성','초성순위','끝말순위','언제','마무리','귀염','초성등록','초성삭제','초성목록','지난방송','도배기록','도배해제','마니또','릴레이','이모지퀴즈','삼행시','오늘의컬러','소라고둥','별자리','닮은동물','오늘의속담','mbti','MBTI','엠비티아이','사자성어','영어한마디','혈액형','우리말','감성한줄','오늘의칭호','오늘의도전','행운의장소','오늘의운동','오늘의간식','오늘의노래분위기','오늘의영화','오늘의취미','꿈풀이','이름풀이','하루점수','오늘의색조합','사람처럼','내기억','내기억지우기','소스',...CATALOG_COMMANDS);
// DJ 상태(자리비움·화장실 등)입니다. DJ가 '!화장실'처럼 바로가기로 정하고, 청취자가 같은 말을 입력하면 지금 상태를 알려 줍니다.
KNOWN_COMMANDS.push('상태','디제이상태','복귀',...Object.keys(DJ_STATUS_PRESETS));
// 쉬운 도움말: !시작/!처음(3단계 안내), !DJ도움말(DJ 필수 명령)
KNOWN_COMMANDS.push('보상함','코인','룰렛권','후원룰렛권','후원룰렛','후원돌림판','후원확률','룰렛권지급','쿨타임','게임대기','슬롯','게임전적');
KNOWN_COMMANDS.push('시작','처음','DJ도움말','디제이도움말','빠른설정','설정점검','봇통계','봇상한','사용현황','신규안내','설정이력','설정되돌리기','플랜','말씨','반말','존댓말','반항','친해지기');
// 아래 설정은 해당 기능이 생기기 전에 저장된 방에는 없습니다. Store.load가 없는 값을 기본값으로 채워서,
// 웹 관리 화면에서 설정을 한 번 저장하기 전에도 기능이 정상 동작하게 합니다.
const NEW_SETTING_KEYS=[...Object.keys(gameDefaults()),...Object.keys(greetingDefaults()),'donationDonorTicketEvery','djRankDaily','djRankDailyDate','djRankMonthly','djRankMonthlyMonth','djRankPrevMonthly','djRankPrevMonth','battleTargetSpoons','battleTeamGiftSpoons','screenCaptureMin','fishingWho','fishingLuck','donationTicketEnabled','donationTicketMin','donationTicketCount','donationExpEnabled','donationExpMin','donationExpPerSpoon','donationDonorTicketEnabled','donationDonorTicketMin','donationDonorTicketCount','lotteryFirstExp','lotteryFirstPt','lotterySecondExp','lotterySecondPt','lotteryThirdExp','lotteryThirdPt','battleEnabled','battleMinutes','battleGiftSpoons','battleFirstPt','battleFirstExp','battleSecondPt','battleSecondExp','battleThirdPt','battleThirdExp'];
// 명령어(!) 없이 "정규시간", "정규 시간 언제야?", "정규방송 시간 알려줘"처럼 물어봐도 정규시간을 알려 줍니다.
export function asksRegularSchedule(text){const t=String(text||'').trim();return [...t].length<=25&&/^정규\s*(?:방송\s*)?시간\s*(?:이|은|좀)?\s*(?:언제\S*|몇\s*시\S*|알려\S*|뭐\S*)?\s*[?？!~.ㅎㅋ]*$/u.test(t);}
// '!봇끄기', '!봇 끄기', '!봇 off' → 'off' / '!봇켜기', '!봇 켜기', '!봇 on' → 'on' / 그 밖은 null
// '!강퇴', '!봇강퇴', '!봇 나가' 도 봇 끄기로 받습니다. (스푼에서 실제로 강퇴하지 않아도 봇이 조용히 물러남 · '!강퇴 닉네임'처럼 뒤에 글이 있으면 해당 없음)
export function botPowerCommand(text){const t=String(text||'').trim();if(/^!\s*강퇴\s*$/u.test(t))return 'off';const m=/^!\s*봇\s*(끄기|꺼|off|강퇴|나가|켜기|켜|on)\s*$/iu.exec(t);return m?(/^(끄기|꺼|off|강퇴|나가)$/i.test(m[1])?'off':'on'):null;}
// 일반 말을 "정답 입력"으로 볼지 판단할 때(handleAsync) '진짜 명령어'로 취급할 낱말 모음입니다.
// KNOWN_COMMANDS 에 DJ 전용·별칭 명령을 더했습니다. 여기 있는 말은 정답으로 오인하지 않고 명령으로 처리합니다.
const COMMAND_WORDS=new Set([...KNOWN_COMMANDS,'자동운영','자동퀴즈','복권초기화','복권지급','계정연결','대결','조용','봇','봇끄기','봇켜기','봇강퇴','강퇴','게임','구매','포기','취소']);
// 0, 음수, 소수는 받지 않습니다. 컴퓨터가 정확하게 기억할 수 있는 양의 정수만 허용합니다.
const validReactionAmount=amount=>/^[1-9]\d*$/.test(amount)&&Number.isSafeInteger(Number(amount));
// ═══ 3. Store (SQLite 저장소) ═══
/**
 * 방 데이터를 SQLite 에 저장하는 얇은 계층입니다. 테이블:
 *   rooms(방 전체 JSON) · events(처리한 이벤트 ID → 중복 처리 방지) · outbox(보낼 채팅 대기열) ·
 *   audit(감사 로그) · tokens(스푼 연결 토큰) · backups(설정 백업)
 * 방 하나가 JSON 한 덩어리라서 항상 "load → 수정 → save"를 transaction() 안에서 해야 동시 수정으로 덮어쓰는 일이 없습니다.
 */
export class Store {
  // path 를 생략하면 메모리 DB(테스트용). WAL 모드 + busy_timeout 5초로 여러 작업이 겹쳐도 잠금 오류를 줄입니다.
  constructor(path=':memory:') {
    this.db=new DatabaseSync(path);
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS outbox(id TEXT PRIMARY KEY,room TEXT NOT NULL,event_key TEXT NOT NULL,text TEXT NOT NULL,created INTEGER NOT NULL,due INTEGER NOT NULL,attempts INTEGER NOT NULL,status TEXT NOT NULL,UNIQUE(room,event_key));
      CREATE INDEX IF NOT EXISTS outbox_due ON outbox(room,status,due);
      CREATE TABLE IF NOT EXISTS rooms(id TEXT PRIMARY KEY, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS events(room TEXT,id TEXT,result TEXT,PRIMARY KEY(room,id));
      CREATE TABLE IF NOT EXISTS audit(seq INTEGER PRIMARY KEY AUTOINCREMENT,room TEXT,time INTEGER,user TEXT,type TEXT,data TEXT);
      CREATE TABLE IF NOT EXISTS tokens(room TEXT PRIMARY KEY,data TEXT);
      CREATE TABLE IF NOT EXISTS backups(id TEXT PRIMARY KEY,room TEXT,time INTEGER,data TEXT);`);
    // 백업 이름표(이유) 열 추가: 예전 데이터베이스에는 없으므로 한 번만 덧붙입니다. 기존 백업은 reason 이 비어 있고, 화면에서 '자동 백업'으로 보입니다.
    if(!this.db.prepare("SELECT 1 FROM pragma_table_info('backups') WHERE name='reason'").get())this.db.exec('ALTER TABLE backups ADD COLUMN reason TEXT');
  }
  // 저장된 모든 방 ID 목록
  ids(){return this.db.prepare('SELECT id FROM rooms').all().map(r=>r.id);}
  // 방을 불러옵니다(없으면 null). 단순 읽기가 아니라 '옛 데이터 보정'도 함께 합니다:
  //   · users 는 프로토타입 없는 객체로 복원('__proto__' 같은 ID 공격 방지)
  //   · 이후 추가된 설정 키(NEW_SETTING_KEYS)가 없으면 defaults()로 채움 → 웹에서 한 번도 저장하지 않은 방도 새 기능이 동작
  //   · 옛 스푼 충전 안내 문구는 새 문구로 교체, 캡처 기준 300→200스푼 변경은 한 번만 적용(아래 줄)
  load(id){const row=this.db.prepare('SELECT data FROM rooms WHERE id=?').get(id);if(!row)return null;const room=JSON.parse(row.data);room.users=Object.assign(Object.create(null),room.users);normalizeExtras(room.settings);room.settings.botOff??=false;room.settings.pending=defaults().pending;room.settings.spoonNotice??=defaults().spoonNotice;if(room.settings.spoonNotice===LEGACY_CHARGE_NOTICE)room.settings.spoonNotice=DEFAULT_CHARGE_NOTICE;room.settings.introEnabled??=true;room.settings.introText??=defaults().introText;room.settings.roulette??=false;room.settings.rouletteRewards??=defaults().rouletteRewards;room.settings.likeGreetingEnabled??=true;room.settings.likeGreeting??=defaults().likeGreeting;const base=defaults();for(const key of NEW_SETTING_KEYS)if(room.settings[key]===undefined&&base[key]!==undefined)room.settings[key]=base[key];
    // 캡처 기준 기본값을 300에서 200스푼으로 낮췄습니다. 예전 기본값(300)이 그대로 저장돼 있는 방은 한 번만 200으로 바꾸고, DJ가 직접 정한 다른 값(예: 500)은 그대로 둡니다.
    if(room.settings.screenCaptureMinApplied===undefined){if(room.settings.screenCaptureMin===300)room.settings.screenCaptureMin=200;room.settings.screenCaptureMinApplied=true;}
    return room;}
  // 방이 없으면 기본 설정으로 새로 만들고, 있으면 그대로 불러옵니다.
  create(id,name) {
    if(!this.load(id))this.save({id,name,settings:defaults(),month:dates().month,users:{},songs:[],current:null,previous:null,lastRequester:null,streak:0,lastResponse:0,live:false,noticeTimes:{},achievers:[],special:[]});
    return this.load(id);
  }
  // 방 JSON 전체를 덮어씁니다(upsert). 반드시 transaction() 또는 최신 load 직후에 호출하세요.
  save(room){this.db.prepare('INSERT INTO rooms VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data').run(room.id,JSON.stringify(room));}
  // 감사 로그(누가·언제·무슨 일을 했는지) 기록. 관리 화면의 운영 기록과 문제 추적에 쓰입니다. 90일 지나면 prune이 지웁니다.
  log(room,user,type,data,now=Date.now()){this.db.prepare('INSERT INTO audit(room,time,user,type,data) VALUES(?,?,?,?,?)').run(room,now,user,type,JSON.stringify(data));}
  // (용어) 트랜잭션 = 여러 DB 작업을 "전부 성공하거나 전부 취소"로 묶는 단위. COMMIT 은 확정, ROLLBACK 은 되돌리기입니다.
  // BEGIN IMMEDIATE 는 시작하자마자 쓰기 잠금을 얻어, 같은 방을 동시에 고치려는 다른 작업이 끝날 때까지 기다리게 합니다.
  // 방 하나를 안전하게 수정하는 표준 방법입니다. BEGIN IMMEDIATE로 쓰기 잠금 → load → fn(room) → save → COMMIT.
  // fn 안에서 예외가 나면 ROLLBACK 되어 아무것도 저장되지 않습니다. fn 의 반환값을 그대로 돌려줍니다.
  transaction(id,fn){this.db.exec('BEGIN IMMEDIATE');try{const room=this.load(id);if(!room)throw Error('방송을 찾을 수 없습니다.');const result=fn(room);this.save(room);this.db.exec('COMMIT');return result;}catch(e){this.db.exec('ROLLBACK');throw e;}}
  // 설정(settings)만 백업합니다. 메뉴판 초기화 같은 위험한 편집 직전에 호출해 되돌릴 수 있게 합니다. 백업 ID를 돌려줍니다.
  // 설정 백업 1개를 만듭니다. reason 은 "왜 백업했는지"(예: '빠른 설정 직전')로, 복원 화면에서 어느 시점인지 알아보는 이름표입니다(40자 이내).
  backup(id,reason=''){const r=this.load(id);if(!r)throw Error('방송이 없습니다.');const key=randomUUID();this.db.prepare('INSERT INTO backups(id,room,time,data,reason) VALUES(?,?,?,?,?)').run(key,id,Date.now(),JSON.stringify(r.settings),backupLabel(reason));return key;}
  // 오래된 데이터 정리(주기 실행). 보관 기준: 처리 이벤트 최근 20만 건 · 감사 로그 90일 · 설정 백업 방마다 50개 ·
  // 방 채팅 기록 7일 · 보낸 지 오래된 outbox 7일. 10분 넘게 못 보낸 대기 메시지는 'expired'(만료) 처리해 뒤늦게 엉뚱한 때 나가지 않게 합니다.
  prune({eventsKeep=200000,auditDays=90,backupsKeep=50}={},now=Date.now()){
    for(const value of [eventsKeep,auditDays,backupsKeep])if(!Number.isSafeInteger(value)||value<1)throw Error('보관 한도는 양의 안전한 정수여야 합니다.');
    this.db.prepare("UPDATE outbox SET status='expired' WHERE status='pending' AND created<?").run(now-600000);
    this.db.prepare("DELETE FROM outbox WHERE status NOT IN ('pending','sending') AND created<?").run(now-7*86400000);
    const cutoff=now-auditDays*86400000;
    this.db.prepare('DELETE FROM audit WHERE time<?').run(cutoff);
    this.db.prepare('DELETE FROM events WHERE rowid NOT IN (SELECT rowid FROM events ORDER BY rowid DESC LIMIT ?)').run(eventsKeep);
    for(const id of this.ids()){
      const room=this.load(id);if(room.chat?.messages.some(m=>m.time<now-7*86400000)){room.chat.messages=room.chat.messages.filter(m=>m.time>=now-7*86400000);this.save(room);}
    }
    for(const {room} of this.db.prepare('SELECT DISTINCT room FROM backups').all())
      this.db.prepare('DELETE FROM backups WHERE room=? AND id NOT IN (SELECT id FROM backups WHERE room=? ORDER BY time DESC LIMIT ?)').run(room,room,backupsKeep);
  }
  // DB 전체를 하루 1개 파일(studio-날짜.sqlite)로 백업하고 keep(기본 7)개만 남깁니다. 임시 파일에 먼저 만든 뒤 이름을 바꿔 중간에 깨진 파일이 남지 않게 합니다.
  snapshot(dir,{keep=7,now=Date.now()}={}){
    if(!Number.isSafeInteger(keep)||keep<1)throw Error('백업 보관 수는 양의 안전한 정수여야 합니다.');
    mkdirSync(dir,{recursive:true});
    const stamp=new Date(now+9*3600000).toISOString().slice(0,10),file=join(dir,`studio-${stamp}.sqlite`);
    const pending=join(dir,`.snapshot-${randomUUID()}.tmp`);
    try{
      this.db.exec(`VACUUM INTO '${pending.replaceAll("'","''")}'`);
      renameSync(pending,file);
    }finally{rmSync(pending,{force:true});}
    const old=readdirSync(dir).filter(f=>/^studio-\d{4}-\d{2}-\d{2}\.sqlite$/.test(f)).sort().reverse().slice(keep);
    for(const f of old)rmSync(join(dir,f),{force:true});
    return file;
  }
  // 최근 감사 로그 200건(최신순). 관리 화면용.
  logs(id){return this.db.prepare('SELECT * FROM audit WHERE room=? ORDER BY seq DESC LIMIT 200').all(id).map(r=>({...r,data:JSON.parse(r.data)}));}
}
// ═══ 4. Engine (봇 두뇌) ═══
// 방송 주인(DJ)이 보낸 채팅은 isDj 필드가 없을 수 있어 delivery 이벤트의 사용자 ID가 방 ID와 같으면 DJ로 봅니다.
function withDj(roomId,event){return event.isDj===true||!(event.delivery===true&&String(event.user?.id)===String(roomId))?event:{...event,isDj:true};}
/**
 * 봇 엔진. Store 하나를 받아 이벤트를 처리합니다.
 * 생성 옵션: now(현재 시각 함수, 테스트에서 시간 고정용) · int(a,b 사이 난수 정수, 테스트에서 고정 가능) ·
 *            region(지역 기본값 'kr') · identityKey(청취자 지정용 서명 키)
 * 인스턴스 메모리(재시작하면 사라지는 임시 상태): spam=도배 감시 / conversation=대화 맥락 / diningPrompts=지역을 되묻는 중인 사람 /
 *            aiNotes=AI 오류 기록 주기 제한 / bulk=여러 쪽 답을 연달아 요청하는 도배 제한
 * lifestyle·searchSong·resolveMusicLink·publicUrl·spoonBotName 등은 생성 후 바깥(서버 조립 코드)에서 붙여 주는 선택 기능이며,
 * 없으면 해당 기능만 조용히 빠집니다.
 */
export class Engine {
  // 생성자: 기본값 now=()=>Date.now() 는 "현재 시각(ms)을 돌려주는 함수"이고, int=(a,b)=>randomInt(a,b+1) 은 a~b(양 끝 포함) 난수 정수입니다.
  // (crypto.randomInt 는 끝값을 포함하지 않아서 b+1 을 넘깁니다.) 시각·난수를 바깥에서 바꿔 끼울 수 있게 해 두면 테스트에서 결과를 고정할 수 있습니다.
  // identityKey 는 32바이트 난수를 16진수 문자열로 바꾼 값입니다(서명 키 용도).
  constructor(store,{now=()=>Date.now(),int=(a,b)=>randomInt(a,b+1),region='kr',identityKey=randomBytes(32).toString('hex')}={}){this.store=store;this.spam=new SpamGuard();this.now=()=>Number(now());this.int=int;this.region=region;this.identityKey=identityKey;this.diningPrompts=new Map();this.conversation=new Conversation({int});this.aiNotes=new Map();this.bulk=new Map();
    // 청취자가 한 말에서 뽑은 짧은 기억(6시간·메모리 전용). 사람처럼 이어 말하기에 씁니다. !내기억 으로 보고 !내기억지우기 로 지울 수 있어요.
    this.notes=new ViewerNotes();}
  // DJ가 입력한 메뉴판 항목을 넣습니다. 같은 금액이면 문구를 바꿉니다. 결과 안내 문장을 돌려줍니다.
  addMenuItems(r,e,items,now){
    const s=r.settings,reactions=s.donationReactions??={};
    const added=items.filter(x=>!Object.hasOwn(reactions,x.amount)).length;
    if(Object.keys(reactions).length+added>50)fail('메뉴판에는 리액션을 최대 50개 등록할 수 있습니다.');
    this.store.backup(r.id,'메뉴판 추가 직전');
    for(const {amount,text} of items)reactions[amount]=text;
    r.settingsRevision=(r.settingsRevision||0)+1;
    this.store.log(r.id,e.user.id,'donation-menu-settings',{action:'추가',amounts:items.map(x=>Number(x.amount))},now);
    if(items.length===1)return `${n(Number(items[0].amount))}스푼 리액션을 ${added?'등록':'수정'}했습니다.`;
    return `리액션 ${items.length}개를 메뉴판에 넣었어요: ${items.map(x=>n(Number(x.amount))+'스푼').join('·')} (새로 ${added}개, 수정 ${items.length-added}개) !메뉴판 으로 확인해 보세요.`;
  }
  // 신청곡 삭제 공통 처리(!삭제 · !이전곡 삭제 · !다음곡 삭제). DJ 전용입니다. 곡이 재생 중이면 멈춤 신호(playbackControl)도 함께 보냅니다.
  // scope: 'previous'(이전곡)·'queue'(대기열)·undefined(문맥에 따라 DJ가 번호 선택)
  deleteSong(r,event,input,scope,now){
    if(event.isDj!==true)fail('신청곡 삭제는 DJ 전용입니다. 본인 신청곡은 !신청취소를 사용하세요.');
    let result;try{result=deleteSongCommand(r,event.user.id,input,scope,now);}catch(error){fail(error.message);}
    if(result.stopped)r.playbackControl={id:randomUUID(),action:'pause',time:now};
    this.store.log(r.id,event.user.id,'song-delete-command',{input,scope:scope||'context',result:result.text},now);r.lastResponse=now;return {text:result.text};
  }
  // 인사 없이 나간 청취자 기록(설정에서 켠 경우): 입장 이벤트를 받으면 기다리기 시작합니다.
  trackJoin(room,user,now=this.now()){return this.store.transaction(room,r=>{r.presenceSeenAt=now;cancelPendingDeparture(r,user.id);return trackJoin(r,user,now);});}
  // 청취자 목록 스냅샷(스푼에서 약 1분마다 받음) 처리: ① 인사 없이 나간 사람 확인 ② 청취 시간 보상·애청지수 계산
  // ③ 애청지수가 오른 사람들을 한 메시지(200자 이내, 넘으면 나눠서)로 묶어 outbox 에 안내. 안내 키에 시각을 넣어 같은 스냅샷이 중복 전송되지 않게 합니다.
  listenerSnapshot(room,listeners,now=this.now()){
    return this.store.transaction(room,r=>{this.reset(r);checkLeavers(r,listeners,now);const rewards=rewardListening(r,listeners,now,(id,name)=>freshUser(id,name,dates(now).month));for(const reward of rewards)this.store.log(room,reward.user,'listening-reward',reward,now);
      const notices=collectAffinityNotices(r,now),header='라디오메이트 자체 애청지수 상승',footer='※ 스푼 공식 애청온도와 별개';let lines=[],batch=0;
      const flush=()=>{if(lines.length)new Outbox(this.store).enqueue(room,'affinity-notice:'+now+':'+batch++,[header,...lines,footer].join('\n'),now);lines=[];};
      for(const notice of notices){const line=[...notice.name].slice(0,14).join('')+'님 +'+notice.gain+'점 → '+notice.total+'점';if([header,...lines,line,footer].join('\n').length>200)flush();lines.push(line);this.store.log(room,notice.user,'affinity-notice',{gain:notice.gain,total:notice.total},now);}flush();r.listeningStatus='청취자 목록 확인 중 · 1분 간격으로 접속 시간을 추정합니다.';
      return observeDepartures(this,r,listeners,now);
    });
  }
  // 스푼이 입장 때 알려 주는 공식 '애청온도'를 청취자 프로필에 저장합니다. 더 오래된 관측값(observedAt)이면 덮어쓰지 않습니다. 저장했으면 true.
  recordSpoonTemperature(room,data,now=this.now()){
    const snapshot=temperatureEvent(data,now);if(!snapshot)return false;let updated=false;
    this.store.transaction(room,r=>{
      const id=data.user.id,existing=Object.hasOwn(r.users,id)?r.users[id]:null,previous=officialTemperature(existing);
      if(previous&&snapshot.observedAt<=previous.observedAt)return;
      const user=existing||freshUser(id,data.user.nickname||'청취자',dates(now).month);
      user.spoonTemperature=snapshot;if(data.user.nickname)user.name=data.user.nickname;r.users[id]=user;updated=true;
    });return updated;
  }
  /**
   * 아이템 버프 시간을 '일시정지' 규칙에 맞춥니다. (settings.pauseItems 가 켜진 경우)
   * 방송이 꺼졌거나 조용 모드이거나 해당 게임(낚시/홀짝)이 꺼져 있으면 버프를 멈춘 것으로 보고(buffPaused[아이템]=멈춘 시각),
   * 다시 풀릴 때 멈춰 있던 시간만큼 만료 시각을 뒤로 미룹니다. 즉 게임이 꺼진 시간 동안 버프가 아깝게 줄지 않습니다.
   */
  syncBuffs(r,now=this.now()){
    r.itemCheckedAt=now;
    for(const u of Object.values(r.users)){
      u.buffPaused??={};
      for(const item of r.settings.items){
        const paused=r.settings.pauseItems&&(r.id!=='demo'&&!r.demo&&!r.live||r.settings.quiet||!(item.id==='odd'?r.settings.odd:r.settings.fishing));
        const since=u.buffPaused[item.id];
        // 이전에 멈춰 있던 버프(since=멈춘 시각, ms)가 다시 풀리는 순간이면, 멈춰 있던 시간(elapsed)만큼 만료 시각을 뒤로 밉니다.
        // (이미 멈추기 전에 만료된 버프는 건드리지 않고, MAX_SAFE_INTEGER 로 숫자 범위를 넘지 않게 막습니다)
        if(since!==undefined){const elapsed=Math.max(0,now-since);if(u.buffs[item.id]>since)u.buffs[item.id]=Math.min(Number.MAX_SAFE_INTEGER,u.buffs[item.id]+elapsed);}
        if(paused)u.buffPaused[item.id]=now;else delete u.buffPaused[item.id];
      }
    }
  }
  /**
   * 월·일 경계 정리. 명령·점검 때마다 호출합니다.
   *  - 달이 바뀌면 청취자의 PT·복권·킵을 0으로(ticketRevision +1) · 날이 바뀌면 하루 한도 카운터(daily)를 0으로.
   *  - 한국 시간 기준이라 자정(00:00 KST)에 일일 한도가, 매월 1일에 월간 값이 초기화됩니다.
   */
  reset(r){
    this.syncBuffs(r);
    const {day,month}=dates(this.now());
    this.resetKeeps(r,month);
    for(const u of Object.values(r.users)) {
      if(u.month!==month){u.pt=0;u.tickets=0;u.ticketRevision=(u.ticketRevision||0)+1;u.keeps=[];u.month=month;}
      if(u.daily.day!==day)u.daily={day,fishExp:0,fishPt:0,oddPt:0,totalPt:0};
    }
    if(r.month!==month){r.month=month;this.store.log(r.id,'system','monthly-reset',{month},this.now());}
  }
  // 킵 강제 초기화: 말일 23:59:59(한국 시간)가 지나면 그 방송의 모든 청취자 킵을 사용 여부와 상관없이 비웁니다.
  // 보유 킵·사용 완료·꽝 기록을 모두 지우고 새 달을 빈 킵으로 시작합니다. 스케줄러(spoon.tick)가 5초마다 모든 방송에 실행하므로
  // 방송을 켜지 않았거나 그 청취자가 오지 않아도 초기화됩니다. 처음 보는 방(keepMonth 없음)은 이번 달로 표시만 합니다.
  resetKeeps(r,month=dates(this.now()).month){
    if(r.keepMonth===month)return false;
    const first=r.keepMonth===undefined;r.keepMonth=month;
    if(first)return false;
    let held=0,history=0;
    for(const u of Object.values(r.users||{})){held+=(u.keeps||[]).length;history+=(u.keepHistory||[]).length;u.keeps=[];u.keepHistory=[];}
    if(held||history){try{this.store.backup(r.id,'킵 월말 초기화 직전');}catch{}}
    this.store.log(r.id,'system','keep-reset',{month,held,history},this.now());
    return true;
  }
  /**
   * PT 지급의 단일 창구입니다. 일일 한도(전체 total, 출처별 fish/odd)를 적용해 한도 안에서만 지급합니다.
   * source: 'fish'(낚시) · 'odd'(홀짝 이익) · 그 외(예: 'golden')는 전체 한도만 적용.
   * 반환: 실제 지급한 PT(한도 때문에 요청보다 적을 수 있음). 전체 한도에 정확히 도달하면 달성자(achievers)에 기록합니다.
   */
  credit(r,u,amount,source){
    let allowed=Math.min(amount,Math.max(0,LIMIT.total-u.daily.totalPt));
    if(source==='fish')allowed=Math.min(allowed,Math.max(0,LIMIT.fish-u.daily.fishPt));
    if(source==='odd')allowed=Math.min(allowed,Math.max(0,LIMIT.odd-u.daily.oddPt));
    if(!Number.isSafeInteger(u.pt+allowed))fail('포인트가 정확히 처리 가능한 정수 범위를 초과합니다.');
    u.pt+=allowed;u.daily.totalPt+=allowed;
    if(source==='fish')u.daily.fishPt+=allowed;
    if(source==='odd')u.daily.oddPt+=allowed;
    if(u.daily.totalPt===LIMIT.total&&!r.achievers.some(a=>a.day===u.daily.day&&a.user===u.id))r.achievers.push({day:u.daily.day,user:u.id,name:u.name,time:this.now()});
    this.store.log(r.id,u.id,'pt-reward',{source,requested:amount,paid:allowed},this.now());return allowed;
  }
  ensurePlayer(r,id,name,now=this.now()){
    let u=r.users[id];
    if(!u){u=freshUser(id,name||'청취자',dates(now).month);r.users[id]=u;this.reset(r);}
    else if(typeof name==='string'&&name.trim())u.name=name;
    return u;
  }
  // 룰렛 한 번 돌리기: 당첨이면 킵에 넣고, 꽝이면 사용내역에 남깁니다. (!룰렛 과 채팅왕 보상이 함께 씀)
  spinRoulette(r,u,now,source='command',rewards=r.settings.rouletteRewards){
    const reward=this.weighted(rewards,source==='sponsor');const name=reward.name.trim().normalize('NFC');
    // 꽝(miss)은 킵 보유 목록에 넣지 않고 사용내역(keepHistory)에 kind:'miss' 로만 남기며, 꽝 기록은 최근 100개까지만 보관합니다(오래된 것부터 삭제).
    if(reward.miss){u.keepHistory??=[];u.keepHistory.push({id:randomUUID(),text:name,kind:'miss',time:now,actor:u.id});{const misses=u.keepHistory.filter(k=>k.kind==='miss');if(misses.length>100){const drop=new Set(misses.slice(0,misses.length-100));u.keepHistory=u.keepHistory.filter(k=>!drop.has(k));}}}
    else u.keeps.push(name);
    this.store.log(r.id,u.id,'roulette',{name,miss:reward.miss,source},now);
    return {name,reward};
  }
  // 채팅왕 보상용 룰렛: 프로필이 없으면 만들어서 킵에 넣습니다. 룰렛이 꺼져 있거나 보상 설정이 꺼져 있으면 null.
  chatRoulette(r,id,nickname,now,source){
    const s=r.settings;if(!s.roulette||!s.chatRaceRoulette)return null;
    // 보안: 객체의 키로 쓰면 위험한 이름('__proto__' 등, 프로토타입 오염)이면서 아직 등록된 사용자가 아니면 프로필을 만들지 않습니다.
    if(!Object.hasOwn(r.users,id)&&['__proto__','constructor','prototype'].includes(id))return null;
    const u=Object.hasOwn(r.users,id)?r.users[id]:(r.users[id]=freshUser(id,nickname||'청취자',dates(now).month));
    const {name,reward}=this.spinRoulette(r,u,now,source);
    return reward.miss?`🎰 룰렛 찬스: ${name}`:`🎰 룰렛 찬스: ${name} 당첨! 킵에 등록했어요`;
  }
  // 채팅 수를 세고, 기념 개수·1위 변경을 채팅으로 알립니다. (설정에서 끌 수 있음)
  chatRaceTick(r,event,now){
    const s=r.settings;if(!s.chatRaceEnabled)return;
    const id=String(event.user?.id||''),res=countChat(r,{id,name:event.user?.nickname},event.message,now);
    if(!res||!s.chatRaceNotices||s.quiet)return;
    const name=res.name,outbox=new Outbox(this.store),since=r.chatRace.since;
    if(res.milestone){
      const rank=rankOf(r,id)?.rank,prize=this.chatRoulette(r,id,name,now,'chat-milestone');
      outbox.enqueue(r.id,`chat-race:${since}:${id}:${res.milestone}`,`🎉 ${name}님 채팅 ${res.milestone}개 돌파! (지금 ${rank}위)${prize?' · '+prize:''}`,now);
    }
    if(res.newLeader)outbox.enqueue(r.id,`chat-leader:${since}:${id}:${now}`,`👑 ${name}님이 채팅 1위로 올라섰어요! (${res.newLeader.n}개) · 순위는 !채팅순위`,now);
  }
  // 가중치 추첨: 각 항목의 weight 비율대로 하나를 고릅니다. (낚시 물고기·룰렛 보상) this.int 를 쓰므로 테스트에서 결과를 고정할 수 있습니다.
  // 동작 원리: 0~0.999999 난수에 총 가중치를 곱해 "룰렛 바늘 위치"를 만든 뒤, 항목을 차례로 지나가며 가중치를 빼서 처음 음수가 되는 항목을 고릅니다.
  // (예: 35·25·20 중 바늘이 40이면 35를 지나고 25 구간에서 멈춤) 부동소수점 오차로 끝까지 못 찾으면 마지막 항목을 돌려줍니다.
  weighted(list,integerWeights=false){
    const total=list.reduce((s,f)=>s+f.weight,0);
    // 정수 가중치인 후원 룰렛은 모든 티켓에 동등한 확률을 준다. 기존 소수 가중치 게임도 지원한다.
    let pick=integerWeights?this.int(0,total-1):this.int(0,999999)/1000000*total;
    for(const f of list){pick-=f.weight;if(pick<0)return f;}
    return list.at(-1);
  }
  /**
   * 채팅 한 건의 "사전 처리 + 위임" 입구입니다. 외부 호출(AI 대화·날씨·맛집·음원 검색)은 DB 트랜잭션 밖에서 해야 하므로
   * 비동기(await)로 먼저 결과를 만들어 두고, 마지막에 동기 함수 handle()에 {assistantText 등} 형태로 넘겨 확정합니다.
   * 처리 순서: 봇 꺼짐 확인 → DJ !재생 영상 미리 검색 → 음원 링크 신청 변환 → 명령 없이 입력한 퀴즈 정답 →
   *            지역 되묻기 이어받기 → 날씨·맛집 같은 어시스턴트 요청 → 명령어 아닌 자연 대화 → 그 외는 handle()
   */
  // (용어) async/await = 비동기 처리: 네트워크 응답처럼 오래 걸리는 일을 기다리는 동안 프로그램 전체를 멈추지 않고, 끝나면 이어서 실행하는 문법입니다.
  // 이 함수는 "기다려야 하는 일(AI·음원 검색)"을 모두 끝낸 뒤 동기 함수 handle()을 부릅니다. (handle() 안에서는 await 를 쓰지 않아 DB 트랜잭션이 짧게 유지됩니다)
  async handleAsync(roomId,event){
    event=withDj(roomId,event);
    const r=this.store.load(roomId),user=r?.users[event.user?.id],now=this.now();
    // 봇이 꺼져 있으면 AI·음원 검색 없이 바로 처리합니다. (DJ의 !봇켜기만 받음)
    if(r?.settings.botOff)return this.handle(roomId,event);
    // DJ가 '!재생'을 칠 때, 선택된 곡에 YouTube 영상이 아직 없으면 제목으로 미리 검색해 채워 둡니다. (검색이 안 돼도 플레이어가 다시 시도하므로 오류는 무시)
    if(event.isDj===true&&/^!\s*재생\s*$/u.test(String(event.message||'').trim())&&this.searchSong){
      if(this.store.db.prepare('SELECT 1 FROM events WHERE room=? AND id=?').get(roomId,event.id))return {text:null,duplicate:true};
      const selected=r.songSelection,target=selected?.kind==='queue'?r.songs.find(song=>song.id===selected.id):selected?.kind==='previous'?r.previous:r.current||r.songs[0];
      if(target&&!songVideoId(target))try{
        const videoId=await this.searchSong(target.title);
        // 검색을 기다리는 동안 대기열이 바뀌었을 수 있어, 트랜잭션 안에서 같은 곡(id·제목 동일)을 다시 찾아 아직 영상이 없을 때만 영상 ID를 채웁니다.
        this.store.transaction(roomId,current=>{const song=[current.current,current.previous,...current.songs].find(song=>song?.id===target.id);if(song&&song.title===target.title&&!songVideoId(song)){song.videoId=videoId;rememberSongVideo(current,song,videoId);touchQueue(current);}});
      }catch{/* The request still works when search is unavailable; the player can retry. */}
    }
    // 멜론·스포티파이·애플뮤직 등 음원 링크 신청: 링크에서 "가수 - 제목"을 읽고, 가능하면 YouTube 영상까지 찾아 일반 신청곡으로 바꿉니다.
    // 곡 정보를 못 읽으면 메시지를 그대로 두어 신청곡 처리에서 "가수 - 제목"으로 다시 신청하라는 안내가 나갑니다.
    const songLink=/^!\s*신청곡\s+([\s\S]+)$/u.exec(String(event.message||'').trim());
    if(songLink&&user&&r?.settings?.requests&&this.resolveMusicLink){
      const urls=songLink[1].match(/https?:\/\/\S+/g)||[];
      if(urls.length===1&&!youtubeId(urls[0])&&musicPlatform(urls[0])){
        if(this.store.db.prepare('SELECT 1 FROM events WHERE room=? AND id=?').get(roomId,event.id))return {text:null,duplicate:true};
        try{
          const info=await this.resolveMusicLink(urls[0]);
          let videoId=savedSongVideo(this.store.load(roomId),info.title);
          if(!videoId&&this.searchSong)try{videoId=await this.searchSong(info.title);}catch{/* 제목만으로 접수하고 재생 기기가 다시 검색합니다. */}
          event={...event,message:`!신청곡 ${videoId?'https://youtu.be/'+videoId+' ':''}${info.title}`};
        }catch{/* 아래 신청곡 처리에서 안내합니다. */}
      }
    }
    // ── 여기서부터 "명령어가 아닌/특수 입력" 분류 ──
    // text=정규화한 메시지(띄어쓰기·'!' 변형 보정) / promptKey=이 방·이 사람이 지역을 되묻는 중인지 찾는 열쇠
    const text=normalizeCommand(event.message),promptKey=JSON.stringify([roomId,event.user?.id]);
    // 정답만 입력해도 인정합니다: "간호사"처럼 그냥 입력하거나 "!간호사"처럼 느낌표만 붙여도 됩니다. 진행 중인 문제의 정답과 같은 말만 정답 처리하고(대기시간에 걸려 놓치지 않음),
    // 틀린 말이나 일반 대화에는 반응하지 않습니다. 느낌표를 붙인 말이 진짜 명령어·키워드 규칙·날씨/맛집 요청이면 그쪽이 우선입니다. DJ 본인도 진행 중인 문제의 정답과 똑같이 입력하면 인정합니다(봇 답변이 DJ 계정으로 되돌아와도 정답과 완전히 같은 말은 아니라 안전).
    if(r&&event.user?.id){
      const bang=text.startsWith('!'),word=bang?text.slice(1).trim().split(/\s+/u)[0]:'',listener=event.isDj!==true&&String(event.user.id)!==String(roomId);
      const answerLike=bang?!COMMAND_WORDS.has(word)&&!assistantRequest(text)&&!keywordMatches(r.settings,text):true;
      if(answerLike&&plainQuizAnswer(r,user,event.message,now)!==null)return this.handle(roomId,event,{plainQuiz:true,followup:true});
      // "!의사"처럼 느낌표를 붙인 틀린 한 낱말은, 본인이 !퀴즈로 받은 개인 문제가 진행 중일 때만 예전 "!정답 의사"와 같이 초성 힌트로 알려 줍니다(DJ 제외).
      // 모두 함께 푸는 자동 퀴즈 중이거나 일반 채팅의 틀린 말에는 답하지 않습니다(다른 봇용 명령어나 잡담에 끼어들지 않도록).
      if(answerLike&&bang&&listener&&word&&[...word].length<=20&&text.slice(1).trim()===word&&user?.quizRound&&activeQuizRound(r,user,now))return this.handle(roomId,{...event,message:'!정답 '+word});
    }
    // 지역 되묻기 상태 정리: 봇이 "어느 지역이요?"라고 물어 둔 사람의 다음 말을 이어서 처리하기 위한 장치입니다. 2분(expires)이 지나면 버립니다.
    const pending=this.diningPrompts.get(promptKey);
    for(const [key,value] of this.diningPrompts)if(value.expires<=now)this.diningPrompts.delete(key);
    let request=assistantRequest(text),followup=false,cancel=false,expired=false;
    // A region reply belongs only to the listener and room that opened the prompt.
    // DJ song deletion keeps priority over plain text while its own prompt is active.
    if(pending&&(!text.startsWith('!')||/^!\s*취소$/u.test(text))&&!(event.isDj&&r.songDeletePrompt?.actor===event.user?.id)){
      // 지역을 묻는 중에 "취소"뿐 아니라 "아니", "됐어요"처럼 말해도 그만둔 것으로 봅니다.
      request={kind:pending.kind,arg:[pending.arg,text].filter(Boolean).join(' ')};followup=true;cancel=/^!?(?:취소|아니(?:야|요)?|됐어(?:요)?|괜찮아(?:요)?|그만|패스)$/u.test(text);expired=pending.expires<=now;
    }
    if(request&&(['맛집','카페'].includes(request.kind)||travelKinds.has(request.kind))&&request.arg==='취소')cancel=true;
    // ── 어시스턴트 요청(날씨·맛집·카페·여행 등) 경로 ──
    // 중복 이벤트 확인 → 응답 간격·쿨다운·도배(bulk)로 막을지 판단(blocked) → 막히지 않으면 외부 서비스에서 답을 받아 handle()에 전달
    if(request){
      if(this.store.db.prepare('SELECT 1 FROM events WHERE room=? AND id=?').get(roomId,event.id))return {text:null,duplicate:true};
      const bulk=this.bulkBlocked(roomId,event,now);
      // 스푼 채팅(delivery)은 응답 간격에 걸려도 버리지 않고 대기열로 보내므로, 대기열이 가득 찼을 때만 막습니다.
      const gapBlocked=event.delivery?this.replyQueueFull(roomId):now-r.lastResponse<r.settings.responseGap*1000;
      const blocked=r.settings.quiet||(!followup&&!event.isDj&&(gapBlocked||user&&now-user.lastCommand<r.settings.cooldown*1000))||bulk;
      let needsRegion;try{needsRegion=travelKinds.has(request.kind)?!travelQuery(request.arg,now).region:['맛집','카페'].includes(request.kind)&&!diningQuery(request.arg,request.kind).region;}catch(error){return this.handle(roomId,event,{assistantRequest:request,assistantText:error.message,promptKey});}
      let assistantText='',assistantMore=[];
      if(!blocked){
        if(cancel)assistantText='검색 지역 입력을 취소했어요.';
        else if(expired)assistantText='지역 입력 시간이 지났어요. !맛집추천 또는 !카페추천으로 다시 시작해주세요.';
        else if(needsRegion)assistantText=travelKinds.has(request.kind)?travelPrompt(request.kind):diningPrompt(request.kind);
        else try{[assistantText,...assistantMore]=await this.assistantParts(request,this.chatContext(roomId,event,r.settings));if(assistantMore.length)this.markBulk(roomId,event,now,r.settings.cooldown);}
        catch{assistantText='검색·대화 서비스를 연결하지 못했어요. 잠시 후 같은 명령을 다시 입력해주세요.';}
      }
      return this.handle(roomId,event,{assistantText,assistantMore,assistantRequest:request,followup,promptKey,needsRegion,cancel,expired,bulk});
    }
    // 명령어(!)가 아닌 말: 방 설정이 허락하면 사람처럼 알아듣고 대답합니다(청취자의 날씨·맛집 질문, 인사, 부름, 이어 말하기).
    // 대화 판단 중 어떤 오류가 나도 스푼 연결 루프가 끊기지 않도록 여기서 막고, 평소처럼 일반 채팅으로 처리합니다.
    if(!text.startsWith('!')){
      let natural=null;
      try{natural=await this.naturalReply(roomId,event,r,text,now);}catch(error){this.noteAiProblem(roomId,'natural-chat: '+error.message,now);}
      if(natural)return this.handle(roomId,event,natural);
    }
    // 대량 복권(!복권 자동)도 여기서 미리 계산할 필요가 없습니다. 합산 방식으로 handle 안에서 바로 추첨합니다.
    return this.handle(roomId,event);
  }
  // 명령어 없이 입력한 정답을 '!정답 X' 이벤트로 바꿉니다. 이미 끝난 문제 등으로 정답이 아니면 null.
  plainQuizEvent(r,event,now){const answer=plainQuizAnswer(r,r.users[event.user?.id],event.message,now);return answer===null?null:{...event,message:'!정답 '+answer};}
  // ───── 명령어 없는 대화 ─────
  // talk: 수다 정도(조용히·보통·활발)에 따라 AI 답변의 길이와 말투가 달라집니다. (settings.chatTalk, 기본 조용히)
  chatContext(roomId,event,settings,extra={}){return {store:this.store,room:roomId,user:event.user?.id,channel:'spoon',nickname:event.user?.nickname,botName:settings.chatName,persona:settings.chatPersona,tone:{examples:settings.chatToneExamples||[],avoid:settings.chatToneAvoid||[]},talk:['quiet','normal','lively','hyper'].includes(settings.chatTalk)?settings.chatTalk:'quiet',int:this.int,...extra};}
  // 생활정보·AI 서비스(lifestyle)에서 답을 받아 여러 쪽(parts) 배열로 돌려줍니다. 서비스가 없으면 준비 중 안내.
  async assistantParts(request,context){
    if(!this.lifestyle)return ['대화 도우미가 준비 중입니다.'];
    const parts=this.lifestyle.answerParts?await this.lifestyle.answerParts(request,context):[await this.lifestyle.answer(request,context)];
    return parts.length?parts:[''];
  }
  // 방송 마무리 인사: 방송 시간·신청곡·후원·출석·인기곡을 짧게 모아 감사 인사와 함께 보냅니다.
  closingText(r,now){
    const rep=r.report,day=dates(now).day,parts=['🌙 오늘도 함께해 주셔서 고마워요! 💜'];
    if(rep){
      const end=r.live&&!rep.end?now:(rep.end||r.liveSession?.last||now),songs=(r.songHistory||[]).filter(x=>x.completedAt>=rep.since);
      parts.push(`방송 ${minutesText((end-rep.since)/60000)}`);
      if(rep.requests||songs.length)parts.push(`신청 ${rep.requests}곡 · 재생 ${songs.length}곡`);
      const top=popularSongs(songs,1)[0];if(top)parts.push(`인기곡 ${[...top.title].slice(0,25).join('')}`);
      if(rep.donations)parts.push(`후원 ${rep.donations}건 · ${n(rep.spoons)}스푼`);
    }
    const attended=Object.values(r.users||{}).filter(x=>x.attendance===day).length;if(attended)parts.push(`오늘 출석 ${n(attended)}명`);
    parts.push('다음 방송은 !다음방송 으로 확인해요 · 잘 자요 🌙');
    return closingText(parts);
  }
  // 한 사람이 여러 쪽짜리 답(예: 이번주 지역별 날씨)을 연달아 요청해 채팅을 도배하지 못하게 합니다. DJ는 제외합니다.
  bulkBlocked(roomId,event,now){return event.isDj!==true&&(this.bulk.get(roomId+'|'+event.user?.id)??0)>now;}
  // markBulk: 여러 쪽 답을 보낸 사람에게 "이 시각(ms)까지 다시 요청하지 말 것" 표시를 남깁니다. 최소 30초(없으면 쿨다운 초)이며, 표시가 2000개를 넘으면 가장 오래된 것부터 지웁니다(Map 은 넣은 순서를 기억).
  markBulk(roomId,event,now,seconds){if(this.bulk.size>=2000)this.bulk.delete(this.bulk.keys().next().value);this.bulk.set(roomId+'|'+event.user?.id,now+Math.max(30,seconds||0)*1000);}
  // 봇은 DJ 계정으로 채팅을 보내므로 자기 답변이 다시 들어올 수 있습니다. 방금 보낸 문구와 같으면 무시해 대화가 꼬리를 물지 않게 합니다.
  isBotEcho(roomId,text,now){
    const key=squash(text);
    // 같은 문구이거나, 스푼이 끝을 자르거나 다듬어 돌려준 경우(앞 20글자 이상이 같음)도 되돌아온 답변으로 봅니다.
    // same(a,b): 두 문장이 같거나, 둘 다 20글자 이상이고 한쪽의 앞 20글자가 다른 쪽의 시작과 같으면 같은 문구로 봅니다. [...문자열]은 한글·이모지를 글자 단위로 안전하게 셉니다.
    const same=(a,b)=>a===b||([...a].length>=20&&[...b].length>=20&&(a.startsWith([...b].slice(0,20).join(''))||b.startsWith([...a].slice(0,20).join(''))));
    // 최근 3분(180000ms) 안에 보낸/보내는 중/결과 불확실한 봇 메시지 최대 30개 중 하나라도 같은 문구면 "되돌아온 답변(에코)"입니다.
    return this.store.db.prepare("SELECT text FROM outbox WHERE room=? AND status IN ('sent','sending','uncertain') AND created>? ORDER BY created DESC LIMIT 30").all(roomId,now-180000).some(row=>same(squash(row.text),key));
  }
  // 최근 ms 안에 봇이 이 방에 보냈거나 보내는 중인 메시지가 있는지 확인합니다. (DJ 계정으로 되돌아오는 답변을 거르는 보조 장치)
  botSpokeRecently(roomId,now,ms){
    return !!this.store.db.prepare("SELECT 1 FROM outbox WHERE room=? AND status IN ('sent','sending','uncertain') AND created>? LIMIT 1").get(roomId,now-ms);
  }
  // AI 호출이 막혀도 채팅방에는 오류 문구를 흘리지 않고(규칙 기반 대답으로 대체), 이유만 운영 기록에 10분에 한 번 남깁니다.
  noteAiProblem(roomId,message,now){
    if(now-(this.aiNotes.get(roomId)??0)<600000)return;
    if(this.aiNotes.size>=500)this.aiNotes.delete(this.aiNotes.keys().next().value);
    this.aiNotes.set(roomId,now);
    try{this.store.log(roomId,'system','ai-chat-unavailable',{message:String(message||'').slice(0,120)},now);}catch{/* 기록 실패가 대화를 막지 않게 */}
  }
  // 대답할 말이면 {natural,assistantText,...}를, 가만히 있어야 하면 null을 돌려줍니다. 외부 호출(AI·날씨)은 DB 트랜잭션 밖에서 합니다.
  async naturalReply(roomId,event,r,text,now){
    const s=r?.settings,user=event.user?.id;
    if(!this.lifestyle||!s||!user||!text||s.chatMode==='off'||typeof event.id!=='string')return null;
    // DJ 본인과 봇이 DJ 계정으로 보낸 답변(되돌아온 것)에는 기본적으로 끼어들지 않습니다. (봇 답변이 DJ 계정으로 되돌아오기 때문에, 막지 않으면 봇이 자기 말에 계속 대답할 수 있음)
    // 다만 DJ가 봇 이름을 직접 부른 짧은 말(예: "라메야 안녕")에는 대답합니다. (설정 chatDjCall, 기본 켜짐) 이미 처리한 이벤트도 다시 AI를 부르지 않습니다.
    // 설정 chatDjAll(DJ 본인의 모든 채팅에도 대답, 기본 켜짐)이면 이름을 부르지 않은 평범한 말에도 대답합니다. 둘 다 100자 이하의 짧은 말만 대상입니다.
    if(asksRegularSchedule(text))return null; // 정규시간 질문은 AI 대신 등록된 정규시간으로 답합니다.
    const fromDj=event.isDj===true||String(user)===String(roomId);
    const opener=this.conversation.recentOpener(roomId,s,now);
    if(fromDj){
      const short=[...text].length<=100,called=s.chatDjCall&&callsBot(squash(text).toLowerCase(),botNames(s));
      // 조용히 모드에서도 DJ는 봇 이름을 부르거나 봇이 건넨 질문에 답할 수 있습니다.
      if(!short||!((s.chatDjAll&&(talkOf(s).plainAll||opener))||called))return null;
      // 먼저 말을 건 직후에는 DJ의 빠른 답변을 받되, 바로 아래에서 봇이 보낸 문구를 계속 걸러냅니다.
      if(!opener&&this.botSpokeRecently(roomId,now,4000))return null;
    }
    if(this.isBotEcho(roomId,text,now))return null; // 방금 봇이 보낸 문구와 같으면(되돌아온 답변) 무시
    if(keywordMatches(s,text))return null; // DJ가 만든 키워드 응답이 우선
    // 스푼 채팅은 답장이 8개 이상 밀려 있으면 AI도 부르지 않고 건너뜁니다. (쓸모없는 호출과 도배 방지)
    if(event.delivery&&this.replyQueueFull(roomId))return null;
    if(this.store.db.prepare('SELECT 1 FROM events WHERE room=? AND id=?').get(roomId,event.id))return null;
    // 맥락 기억: 청취자(DJ 제외)가 "나는 치킨 좋아해" 같은 말을 하면 6시간 동안 기억하고, 이어 말할 때 가끔 "아까 ~ 얘기했죠"라고 해요.
    // 방금 새로 기억한 말(learned)이면 바로 되풀이하지 않고, 아니면 4번 중 1번 꼴(this.int(0,3)===0)로만 기억 한마디(note)를 준비합니다.
    const learned=!fromDj?this.notes.learn(roomId,user,text,now):null;
    const note=!fromDj&&!learned&&this.int(0,3)===0?this.notes.followUp(roomId,user,now,event.user?.nickname):'';
    const plan=this.conversation.plan({roomId,event,settings:s,now,opener,note,isRegion:token=>!!this.lifestyle.resolveRegion?.(token),lastResponse:event.delivery?0:r.lastResponse}); // 스푼 채팅은 응답 간격에 걸려도 대기열로 보내므로 간격 때문에 건너뛰지 않음
    if(!plan||plan.kind==='service'&&this.bulkBlocked(roomId,event,now))return null;
    // 시간당 발언 상한(!봇상한)이 찼으면, 봇을 직접 부른 말(call)·이어 말하기(session)만 대답하고 평범한 말에 끼어드는 대답은 건너뜁니다.
    if(plan.trigger!=='call'&&plan.trigger!=='session'&&capReached(this.store.db,r,now))return null;
    const context=this.chatContext(roomId,event,s,{natural:true,mayskip:plan.mayskip,song:r.current?.title,isDj:fromDj,opener,notes:fromDj?[]:this.notes.recall(roomId,user,now),mood:plan.mood}),promptKey=JSON.stringify([roomId,user]),started=Date.now();
    let parts,request={kind:'chat',arg:''},needsRegion=false;
    if(plan.kind==='service'){
      request=plan.request;needsRegion=['맛집','카페'].includes(request.kind)&&!diningQuery(request.arg,request.kind).region;
      if(needsRegion)parts=[`어느 지역 ${request.kind}${request.kind==='카페'?'를':'을'} 찾아볼까요? "광주 동명동"처럼 말해 주세요 ♡ (2분 안에 답해주세요)`];
      else try{parts=await this.assistantParts(request,context);}catch{parts=['지금은 알아오지 못했어요. 잠시 뒤에 다시 물어봐주세요 ♡'];}
      if(parts.length>1)this.markBulk(roomId,event,now,s.cooldown);
      if(this.lifestyle.ai?.configured)this.lifestyle.ai.remember?.(context,text,parts.join(' '));
    }else{
      const result=this.lifestyle.converse?await this.lifestyle.converse(plan.text,context):{text:null,reason:'unavailable'};
      if(result.reason==='skipped'){this.conversation.record(roomId,user,now,text,{open:false});return null;} // AI가 "내게 한 말이 아니다"라고 판단
      if(result.reason==='error')this.noteAiProblem(roomId,result.message,now);
      const reply=result.text||plan.fallback||(plan.trigger==='opener'?'이야기 들려줘서 고마워요. 편하게 이야기 나눠요.':plan.trigger==='call'?fallbackChat:null);
      if(!reply)return null;parts=[reply];
    }
    this.conversation.record(roomId,user,now,text,{sessionMs:talkOf(s).sessionMs}); // 호출 없이 이어 말하는 시간도 수다 정도에 따라 다름
    if(!fromDj)this.conversation.noteSpeaker(roomId,user,event.user?.nickname,now,{talked:true});
    // human: 사람처럼 속도 조절(타자 시간 지연 + 긴 말 두 줄 나누기)을 할 답인지. 서비스 답(날씨·맛집)은 빨리 주는 게 좋아서 제외, DJ가 !사람처럼 끄기 하면 제외.
    return {natural:true,human:plan.kind!=='service'&&!r.humanOff,trigger:plan.trigger,assistantRequest:request,assistantText:parts[0],assistantMore:parts.slice(1),promptKey,needsRegion,aiMs:Date.now()-started};
  }
  // naturalReply 가 미리 만든 대화 답변을 트랜잭션 안에서 확정합니다: 조용 모드 확인, 지역 되묻기 대기 등록/해제,
  // lastResponse·말투 훈련용 lastTalk 기록, 로그. 한 메시지는 200자로 자르고 남는 쪽은 more 로 이어 보냅니다.
  naturalCommand(r,e,now,prepared){
    if(r.settings.quiet&&prepared.trigger!=='call')return {text:null,suppressed:'quiet'}; // 조용 모드: 봇 이름을 직접 부를 때만 대답(이어 말하기도 안 함)
    if(prepared.promptKey){
      this.diningPrompts.delete(prepared.promptKey);
      if(prepared.needsRegion){if(this.diningPrompts.size>=1000)this.diningPrompts.delete(this.diningPrompts.keys().next().value);this.diningPrompts.set(prepared.promptKey,{kind:prepared.assistantRequest.kind,arg:'',expires:now+120000});}
    }
    let [text,...more]=[prepared.assistantText,...(prepared.assistantMore||[])].map(part=>String(part||'').trim()).filter(Boolean);
    if(!text)return {text:null};
    // 사람처럼 두 줄 나누기: 긴 한 덩어리 답(more 가 없을 때만)을 문장 경계에서 두 번의 채팅으로 나눕니다. 둘째 줄은 응답 간격(responseGap) 뒤에 나가요.
    if(prepared.human&&!more.length){const lines=splitIntoLines(text);if(lines.length>1)[text,...more]=lines;}
    r.lastResponse=now;
    // 말투 훈련용: 봇이 방금 한 말과 그 말을 끌어낸 청취자 말 (DJ가 !말투좋아 / !말투별로 로 평가)
    r.lastTalk={q:String(e.message||'').slice(0,60),a:text.slice(0,120),at:now};
    // aiMs: AI·날씨 등 답을 만드는 데 걸린 시간(밀리초). 반응이 느릴 때 어디서 걸리는지 운영 기록에서 확인할 수 있습니다.
    this.store.log(r.id,e.user.id,'natural-chat',{trigger:prepared.trigger,kind:prepared.assistantRequest.kind,aiMs:prepared.aiMs},now);
    // humanDelayMs: 사람이 읽고 타자 치는 시간만큼 보낼 시각을 미루는 값(밀리초). handle() 이 outbox 에 쌓을 때 due 로 반영해요.
    return {text:text.slice(0,200),...(more.length?{more:more.map(part=>part.slice(0,200))}:{}),...(prepared.human?{humanDelayMs:typingDelayMs(text,this.int)}:{})};
  }
  /**
   * 채팅 이벤트를 "한 번만, 원자적으로" 처리하는 핵심 동기 함수입니다. (preparedLottery 는 handleAsync 가 만들어 준 사전 결과 묶음 — 이름은 옛 흔적)
   * 하는 일: 월·일 리셋 → 중복 이벤트 확인 → 채팅 기록(애청지수·추첨 후보·채팅왕) → command() 실행 →
   *          RuleError 면 변경을 되돌리고 안내 문구로 응답 → (실제 스푼 채팅이면) outbox 에 응답 적재 → events 에 처리 완료 기록
   * 반환: {text, more?, suppressed?, duplicate?, ...}. text 가 null 이면 아무 말도 하지 않습니다.
   */
  handle(roomId,event,preparedLottery=null){
    event=withDj(roomId,event);
    const now=this.now();
    return this.store.transaction(roomId,r=>{
      this.reset(r);
      if(!event.id||typeof event.id!=='string')throw Error('이벤트 ID가 필요합니다.');
      // 중복 방지: 스푼이 같은 채팅을 다시 보내도(재연결 등) 이미 처리한 event.id 가 events 표에 있으면 아무것도 하지 않고 duplicate 로 돌려줍니다. ('SELECT 1 … get()'은 한 줄이라도 있으면 값이 나옴)
      // 이 확인은 트랜잭션 안에서 하므로, 거의 동시에 같은 이벤트가 두 번 와도 한 번만 처리됩니다.
      if(this.store.db.prepare('SELECT 1 FROM events WHERE room=? AND id=?').get(roomId,event.id))return {text:null,duplicate:true};
      // 신규 청취자 안내(!신규안내)용: 이 메시지를 처리하기 "전"에 프로필이 있었는지 기억해 둡니다.
      const hadProfile=Object.hasOwn(r.users,event.user?.id);
      if(event.delivery&&event.user?.id)cancelPendingDeparture(r,event.user.id);
      if(Object.hasOwn(r.users,event.user?.id)){
        const actor=r.users[event.user.id];if(typeof event.user.nickname==='string'&&event.user.nickname.trim())actor.name=event.user.nickname;
        if(String(event.message||'').trim()&&creditChat(r,actor,now))this.store.log(r.id,actor.id,'affinity-chat',{points:5},now);
      }
      // !추첨 후보: 최근에 채팅한 청취자 (DJ 제외)
      if(event.isDj!==true&&String(event.user?.id)!==String(roomId)&&String(event.message||'').trim()){noteChatter(r,{id:event.user?.id,name:event.user?.nickname},now);noteGreeting(r,event.user?.id);this.chatRaceTick(r,event,now);}
      // 안전장치: 명령이 도중에 규칙 위반(RuleError)을 던지면 SAVEPOINT 롤백 + 방 객체를 checkpoint(실행 전 JSON)로 복원해
      // 반쯤 바뀐 상태가 남지 않게 합니다. 단, 잘못 입력한 사람도 쿨다운은 적용되도록 lastCommand 만 다시 기록합니다.
      let result;const checkpoint=JSON.stringify(r);
      this.store.db.exec('SAVEPOINT command_effects');
      // 명령어 없이 입력한 정답은 트랜잭션 안에서 한 번 더 확인합니다(동시에 정답이 들어와 이미 끝난 문제라면 오류 문구 없이 조용히 넘어갑니다).
      const commandEvent=preparedLottery?.plainQuiz?this.plainQuizEvent(r,event,now):event;
      try{result=commandEvent?this.command(r,commandEvent,now,preparedLottery):{text:null,suppressed:'quiz-closed'};this.store.db.exec('RELEASE command_effects');}
      catch(e){
        if(!(e instanceof RuleError))throw e;
        const attempted=r.users[event.user?.id],commandTime=attempted?.lastCommand,commandName=attempted?.name;
        this.store.db.exec('ROLLBACK TO command_effects; RELEASE command_effects');
        for(const key of Object.keys(r))delete r[key];Object.assign(r,JSON.parse(checkpoint));
        r.users=Object.assign(Object.create(null),r.users);
        // Invalid attempts still obey the existing per-listener cooldown.
        const original=r.users[event.user?.id];if(original&&commandTime===now){original.lastCommand=now;original.name=commandName;}
        result={text:e.message};
      }
      this.syncBuffs(r,now);
      // 명령어 사용 현황(!사용현황): 봇이 실제로 답한 "알려진 명령어"만 센다. 키워드 응답·모르는 말·막힌 요청은 제외.
      {const used=normalizeCommand(event.message);if(result.text&&used.startsWith('!')){const word=used.slice(1).trim().split(/\s+/u)[0];if(word&&KNOWN_COMMANDS.includes(word))recordUsage(r,word,now);}}
      // 신규 청취자 안내: 켜져 있고(!신규안내 켜기) 처음 채팅한 청취자에게 !시작 안내를 한 번만 쌓습니다. 스푼 실채팅(delivery)에서만 동작합니다.
      const firstChat=!result.suppressed&&queueFirstChat(this,r,event,now);
      if(firstChat)result.queuedGreeting=true;
      if(!firstChat&&event.delivery&&hasFeature(r,'newcomer',now)&&shouldGuide(r,{userId:event.user?.id,message:event.message,isDj:event.isDj===true||String(event.user?.id)===String(roomId),hadProfile})){markGuided(r,event.user.id,dates(now).day);new Outbox(this.store).enqueue(roomId,guideKey(event.user.id),guideText(),now);}
      if(result.text&&!preparedLottery?.assistantRequest&&normalizeCommand(event.message).startsWith('!'))this.diningPrompts.delete(JSON.stringify([roomId,event.user?.id]));
      // 실제 스푼 채팅(delivery)이면 응답을 outbox 에 쌓습니다. 키=event.id 라서 같은 이벤트가 다시 와도 중복 전송되지 않으며,
      // 여러 쪽 답(more)은 'event.id:2', ':3' … 키로 따로 쌓아 차례로 보냅니다. 봇 전원 명령은 별도 키 접두어('bot-power:')를 씁니다.
      if(event.delivery&&result.text){const outbox=new Outbox(this.store);const pace={delayMs:result.humanDelayMs||0};outbox.enqueue(roomId,result.botPower?'bot-power:'+event.id:event.id,result.text,now,pace);result.more?.forEach((part,i)=>outbox.enqueue(roomId,event.id+':'+(i+2),part,now,pace));}
      // 처리 완료 기록: (방, 이벤트 ID, 결과 JSON)을 events 표에 넣어 위의 중복 검사가 다음에 이 이벤트를 알아보게 합니다. 어시스턴트 요청이면 긴 답 대신 {assistant:true} 만 저장합니다.
      this.store.db.prepare('INSERT INTO events VALUES(?,?,?)').run(roomId,event.id,JSON.stringify(preparedLottery?.assistantRequest||assistantRequest(event.message)?{text:null,assistant:true}:result));
      // 여러 쪽 답변은 전송 큐가 쪽마다 따로 보내고, 테스트 화면처럼 큐를 안 쓰는 곳에는 한 덩어리로 돌려줍니다.
      if(result.more){const {more,...rest}=result;return {...rest,text:[result.text,...more].join('\n')};}
      return result;
    });
  }
  /**
   * ★ 채팅 명령어 라우터. 이 파일에서 가장 큰 함수입니다. 입력: 방 r, 이벤트 e(e.user, e.message, e.isDj …), 현재 시각 now.
   * 반환: {text} (보낼 답) 또는 {text:null, suppressed:이유} (조용히 무시). 규칙 위반은 fail('안내')로 던집니다(handle 이 잡음).
   *
   * 진행 순서(위에서 아래로 첫 번째로 맞는 곳에서 return):
   *   [1] 봇 전원(!봇끄기/켜기) → [2] 도배 방지 → [3] 명령어가 아닌 말(정규시간 질문·자연 대화·메뉴판 입력·키워드 응답)
   *   [4] 명령어 파싱(cmd=첫 낱말, bits=나머지 낱말들, arg=나머지 전체) → [5] DJ 설정 명령(메뉴판·자동운영·복권지급·대결·상태·게임 on/off)
   *   [6] 게이트(조용 모드·게임 꺼짐·응답 간격·개인 쿨다운·모르는 명령) → [7] 프로필 없이 가능한 안내·정보·재미 명령
   *   [8] 프로필이 필요한 명령(선물·퀴즈·출석·복권·낚시·홀짝·룰렛·킵·아이템·신청곡)
   * 변수: dj=DJ 여부(방 주인 계정 포함) / u=이 청취자 프로필(없을 수 있음) / answer(t)=문구를 돌려주며 lastResponse 갱신
   * 명령 주석 표기: (누구나) = 모든 청취자 / (DJ 전용) = dj 가 아니면 fail.
   */
  command(r,e,now,preparedLottery=null){
    const s=r.settings,text=normalizeCommand(e.message),request=preparedLottery?.assistantRequest||assistantRequest(text);
    // ── [1] 봇 전원 ── (DJ 전용) !봇끄기 · !봇켜기 · !봇 off/on · !강퇴 · !봇 나가
    // 꺼진 동안은 DJ의 켜기 명령 외에는 아무 응답도 하지 않습니다. (후원·복권 기록은 계속됨)
    // !봇끄기 / !봇켜기 (또는 !봇 off·on): 봇이 꺼져 있으면 DJ의 켜기 명령 말고는 아무 응답도 하지 않습니다.
    const power=botPowerCommand(text);
    if(power||s.botOff){
      const isDj=e.isDj===true||(e.delivery===true&&String(e.user?.id)===String(r.id));
      if(power&&isDj){
        if(power==='on'&&!s.botOff)return {text:'봇은 이미 켜져 있어요.',botPower:true};
        if(power==='off'&&s.botOff)return {text:null,suppressed:'bot-off'};
        s.botOff=power==='off';r.settingsRevision=(r.settingsRevision||0)+1;r.lastResponse=now;
        this.store.log(r.id,e.user?.id||'dj','bot-power',{on:!s.botOff},now);
        return {text:s.botOff?'봇을 껐어요. 다시 켤 때는 !봇켜기 (후원·복권 기록은 계속돼요)':'봇을 다시 켰어요! 🎙',botPower:true};
      }
      if(s.botOff)return {text:null,suppressed:'bot-off'};
      fail('DJ 전용 명령어입니다.');
    }
    // ── [2] 도배 방지 ── 청취자만 대상(DJ 제외). SpamGuard가 같은 말 반복·짧은 시간에 연타를 감지하면 잠시 무응답(처음 한 번만 경고 문구).
    // 끄기/켜기는 !도배방지(DJ 전용). 제한 기록은 r.spamLog(최근 30건)에 남습니다.
    // 채팅 도배 방지: 같은 말을 연달아 보내거나 너무 빨리 많이 보내는 청취자는 잠시 응답하지 않습니다. (DJ 제외, !도배방지 끄기 로 끌 수 있어요)
    if(!r.spamOff&&!s.botOff&&e.isDj!==true&&String(e.user?.id)!==String(r.id)){
      const verdict=this.spam.check(r.id,e.user?.id,text,now,e.user?.nickname);
      if(verdict.block){
        if(!verdict.warn)return {text:null,suppressed:'spam'};
        this.store.log(r.id,e.user?.id,'spam-mute',{ms:verdict.mutedMs},now);r.lastResponse=now;
        r.spamLog=[{at:now,id:String(e.user?.id),name:String(e.user?.nickname||'청취자').slice(0,20),reason:verdict.reason},...(r.spamLog||[])].slice(0,30);
        return {text:verdict.warn};
      }
    }
    // ── [3] 명령어(!)가 아닌 말 ── "정규시간 언제야?" 같은 자연어 질문 → 정규시간 안내 / handleAsync 가 만든 자연 대화 → naturalCommand
    if(!text.startsWith('!')&&asksRegularSchedule(text)){r.lastResponse=now;return {text:this.regularScheduleReply(r,false,now)};}
    if(preparedLottery?.natural)return this.naturalCommand(r,e,now,preparedLottery);
    // 느낌표 없이 "도움말" "사용법"만 쳐도 3단계 안내를 보냅니다. (진행 중인 퀴즈 정답 입력은 handleAsync 에서 먼저 걸러져 여기까지 오지 않음)
    if(!text.startsWith('!')&&!request&&isHelpAsk(text)){r.lastResponse=now;return {text:startText()};}
    if(!text.startsWith('!')&&!request){
      // 메뉴판 입력 모드(!메뉴판 입력): DJ가 '1 힝구', '5스푼 구구까까'처럼 적으면 바로 메뉴판에 들어갑니다.
      const djTyping=e.isDj===true||(e.delivery===true&&String(e.user?.id)===String(r.id));
      // DJ가 '오늘 방송은 여기까지' 처럼 마무리 인사를 하면 방송 요약을 곁들인 마무리 인사를 자동으로 보냅니다. (30분에 한 번)
      if(djTyping&&!s.quiet&&CLOSING_RE.test(text)&&now-(r.closingAt||0)>1800000){r.closingAt=now;r.lastResponse=now;return {text:this.closingText(r,now)};}
      if(djTyping&&r.menuInput?.actor===e.user?.id){
        if(r.menuInput.expires<=now)delete r.menuInput;
        else if(/^[0-9][0-9,]*\s*(?:스푼)?\s*\S/u.test(text.trim())){
          const {title,items,skipped}=parseMenuPaste(text);
          if(!title&&items.length&&!skipped.length){
            r.lastResponse=now;r.menuInput.expires=now+10*60000;
            try{return {text:`${this.addMenuItems(r,e,items,now)} (계속 적거나, 다 했으면 !메뉴판 완료)`};}catch(error){return {text:error.message};}
          }
        }
      }
      if(e.isDj&&r.songDeletePrompt?.actor===e.user?.id){
        if(r.songDeletePrompt.expires<=now){delete r.songDeletePrompt;return {text:'삭제 선택 시간이 지났습니다. !삭제로 새 목록을 열어주세요.'};}
        return this.deleteSong(r,e,text,undefined,now);
      }
      const out=keywordReply(r,e,now);if(out.text)this.store.log(r.id,e.user.id,'keyword-reply',{ruleId:out.ruleId},now);return out;
    }
    // ── [4] 명령어 파싱 ── "!낚시정보 abc" → cmd='낚시정보', bits=['abc'], arg='abc'
    // 별칭 정리: !구매 → !아이템 구매 / !포기 → !퀴즈 포기 / 어시스턴트 요청이면 cmd 를 그 종류(날씨·맛집 등)로 바꿈
    const bits=text.slice(1).trim().split(/\s+/);let cmd=bits.shift()||'';
    if(request)cmd=request.kind==='greeting'?'채팅':request.kind;
    if(cmd==='구매'){cmd='아이템';bits.unshift('구매');}
    if(cmd==='포기'){cmd='퀴즈';bits.unshift('포기');} // !포기 = !퀴즈 포기
    const arg=bits.join(' ');
    // 실제 스푼 채팅에서는 보낸 사람의 계정 ID를 방송 주인의 ID와 비교해 메뉴판을 편집할 DJ인지 확인합니다.
    // 실제 스푼 스트림(delivery)에서 온 메시지는 보낸 사람의 계정 ID가 방송 주인(r.id)과 같으면 DJ로 인정합니다. (!메뉴판·!복권지급·!대결 시작 등 모든 DJ 전용 명령)
    const dj=e.isDj===true||(e.delivery===true&&String(e.user?.id)===String(r.id));
    if(dj&&r.songDeletePrompt?.actor===e.user?.id&&!['삭제','이전곡','다음곡'].includes(cmd))delete r.songDeletePrompt;
    // 정상 응답을 만드는 도우미: 응답 시각(lastResponse)을 갱신해야 다음 응답 간격(responseGap) 계산이 맞습니다. 이후 대부분의 return answer(...)가 이 함수를 씁니다.
    const answer=t=>{r.lastResponse=now;return {text:t};};
    // ── [5] DJ 설정 명령 ──
    // ── 메뉴판 편집 (DJ 전용) ── 후원 스푼 금액별 리액션 문구 목록. 조회(누구나)는 아래 [7]의 !메뉴판.
    //   !메뉴판 제목 문구 / !메뉴판 입력(한 줄씩 입력 모드)·완료 / !메뉴판 추가 10 하트 / !메뉴판 삭제 10 / !메뉴판 초기화 확인
    //   편집 전에 store.backup 으로 설정 백업, 편집 후 settingsRevision +1 (웹 화면이 옛 설정으로 덮어쓰는 것을 막음)
    // '!메뉴판 제목 🩷 Spoon Reaction 🩷' → 메뉴판 맨 위에 보일 제목 / '!메뉴판 제목 지우기' → 기본 제목(후원 메뉴판)
    if(cmd==='메뉴판'&&bits[0]==='제목'){
      if(!dj)fail('메뉴판 편집은 DJ 전용입니다.');
      const title=bits.slice(1).join(' ').trim(),reset=!title||title==='지우기'||title==='기본';
      if(!reset&&[...title].length>40)fail('메뉴판 제목은 40자 이내로 입력해 주세요.');
      s.donationMenuTitle=reset?'':title;r.settingsRevision=(r.settingsRevision||0)+1;
      this.store.log(r.id,e.user.id,'donation-menu-settings',{action:'title'},now);
      return answer(reset?'메뉴판 제목을 기본(후원 메뉴판)으로 바꿨어요.':`메뉴판 제목을 "${title}"(으)로 바꿨어요. !메뉴판 으로 확인해 보세요.`);
    }
    // '!메뉴판 추가 1 힝구 / 5 구구까까 / 30 토리토리도토리' → 여러 개를 한 번에. '1스푼 힝구'처럼 '스푼'을 붙여도 됩니다.
    // 메뉴판은 DJ가 직접 입력해서 만듭니다. (봇이 미리 넣어 두는 항목은 없습니다)
    // '!메뉴판 입력' → 입력 모드: 이어서 '1 힝구' '5 구구까까'처럼 한 줄씩 적으면 추가, '!메뉴판 완료'로 끝
    if(cmd==='메뉴판'&&['입력','등록'].includes(bits[0])&&bits.length===1){
      if(!dj)fail('메뉴판 편집은 DJ 전용입니다.');
      r.menuInput={actor:e.user.id,expires:now+10*60000};
      return answer('📝 메뉴판 입력을 시작해요! 이제 "1 힝구", "5 구구까까", "30 토리토리도토리"처럼 금액과 리액션을 한 줄씩 채팅에 적어 주세요. 다 했으면 !메뉴판 완료 (10분 동안 입력이 없으면 자동 종료)');
    }
    if(cmd==='메뉴판'&&['완료','끝','종료'].includes(bits[0])&&bits.length===1){
      if(!dj)fail('메뉴판 편집은 DJ 전용입니다.');
      const was=!!r.menuInput;delete r.menuInput;
      const count=Object.keys(s.donationReactions||{}).length;
      return answer(`${was?'메뉴판 입력을 마쳤어요.':'입력 중인 메뉴판이 없어요.'} 지금 메뉴판에 ${count}개가 있어요.${count?' 청취자는 !메뉴판 으로 볼 수 있어요.':''}`);
    }
    if(cmd==='메뉴판'&&bits[0]==='초기화'){
      if(!dj)fail('메뉴판 편집은 DJ 전용입니다.');
      if(bits[1]!=='확인')return answer('메뉴판의 리액션을 모두 지우려면 !메뉴판 초기화 확인 이라고 입력해 주세요. (제목은 그대로예요)');
      this.store.backup(r.id,'메뉴판 초기화 직전');s.donationReactions={};r.settingsRevision=(r.settingsRevision||0)+1;
      this.store.log(r.id,e.user.id,'donation-menu-settings',{action:'초기화'},now);
      return answer('메뉴판을 비웠어요. !메뉴판 입력 으로 다시 적어 주세요.');
    }
    // '!메뉴판 추가 1 힝구 / 5 구구까까 / 30 토리토리도토리' 또는 줄바꿈으로 여러 개를 한 번에. '1스푼 힝구'처럼 '스푼'을 붙여도 됩니다.
    if(cmd==='메뉴판'&&['추가','입력','등록'].includes(bits[0])){
      if(!dj)fail('메뉴판 편집은 DJ 전용입니다.');
      const body=text.slice(1).trim().replace(/^\S+\s+\S+\s*/u,'');
      const {title,items,skipped}=parseMenuPaste(body.split(/\s+\/\s*(?=[0-9])/u).join('\n'));
      if(title||!items.length||skipped.length||items.some(x=>!validReactionAmount(x.amount)))fail('사용법: !메뉴판 추가 10 하트 리액션 / 여러 개는 !메뉴판 추가 1 힝구 / 5 구구까까 / 30 토리토리도토리 / 한 줄씩 적으려면 !메뉴판 입력 (문구 최대 100자)');
      return answer(this.addMenuItems(r,e,items,now));
    }
    if(cmd==='메뉴판'&&bits[0]==='삭제'&&bits[1])bits[1]=bits[1].replace(/스푼$/u,'').replace(/,/gu,'');
    if(cmd==='메뉴판'&&['추가','삭제'].includes(bits[0])){
      if(!dj)fail('메뉴판 편집은 DJ 전용입니다.');
      // 예를 들어 '추가 10 하트 리액션'을 받으면 할 일은 '추가', 금액은 '10', 문구는 '하트 리액션'입니다.
      const [action,amount,...words]=bits;
      const reaction=words.join(' ');
      if(!validReactionAmount(amount)||(action==='추가'?!reaction||reaction.length>100:words.length)){
        fail('사용법: !메뉴판 추가 10 하트 리액션 / !메뉴판 삭제 10 / !메뉴판 제목 내 메뉴판 (문구 최대 100자)');
      }
      const reactions=s.donationReactions??={};
      const exists=Object.hasOwn(reactions,amount);
      // 없는 항목은 지울 수 없습니다. 이미 있는 금액의 문구를 바꾸면 항목 수는 늘지 않습니다.
      if(action==='삭제'&&!exists)return answer(`${amount}스푼에 등록된 리액션이 없습니다.`);
      if(action==='추가'&&!exists&&Object.keys(reactions).length>=50)fail('메뉴판에는 리액션을 최대 50개 등록할 수 있습니다.');
      // 잘못 바꿨을 때 돌아갈 수 있도록 편집하기 전에 현재 설정을 백업합니다.
      this.store.backup(r.id,'메뉴판 수정 직전');
      if(action==='삭제')delete reactions[amount];
      else reactions[amount]=reaction;
      // 설정 버전을 올리면 이전 설정을 열어 둔 화면에서 방금 편집한 내용을 덮어쓰는 일을 막을 수 있습니다.
      r.settingsRevision=(r.settingsRevision||0)+1;
      // 나중에 확인할 수 있도록 누가 어떤 금액을 추가하거나 삭제했는지 기록합니다.
      this.store.log(r.id,e.user.id,'donation-menu-settings',{action,amount:Number(amount)},now);
      return answer(`${amount}스푼 리액션을 ${action==='삭제'?'삭제':exists?'수정':'등록'}했습니다.`);
    }
    // ── 자동 운영 (DJ 전용) ── 예: !자동운영 on / off / 상태   (퀴즈·청취 복권·출석·인사·신청곡 접수를 프로필로 한꺼번에 켬)
    if(cmd==='자동운영'){
      if(!dj)fail('자동 운영 설정은 DJ 전용입니다.');
      if(arg==='상태')return answer('자동 운영 '+(r.automation?.enabled?'ON':'OFF')+' · 퀴즈 '+(s.autoQuizEnabled?s.autoQuizMinutes+'분':'OFF')+' · 청취 복권 '+(s.listenRewards?s.listenMinutes+'분마다 '+s.listenTickets+'장':'OFF'));
      if(!['on','off'].includes(arg))fail('사용법: !자동운영 on / off / 상태');this.store.backup(r.id,'자동 운영 변경 직전');setAutomation(r,arg==='on',now);return answer(arg==='on'?'자동 운영 ON · 퀴즈 10분 · 청취 복권 5분마다 1장 · 출석·인사·신청곡 접수':'자동 운영 OFF · 프로필 적용 전 설정을 복원했습니다.');
    }
    // ── 자동 퀴즈 (DJ 전용) ── 예: !자동퀴즈 on 10 (10분 간격) / !자동퀴즈 off / !자동퀴즈 상태   (퀴즈 문제가 먼저 등록돼 있어야 함)
    if(cmd==='자동퀴즈'){
      if(!dj)fail('자동 퀴즈 설정은 DJ 전용 명령어입니다.');
      if(arg==='상태')return answer('자동 퀴즈 '+(s.autoQuizEnabled?'ON':'OFF')+' · '+s.autoQuizMinutes+'분 간격 · '+(r.autoQuizRound?'문제 진행 중':'다음 출제 대기'));
      if(!/^(on(?: \d+)?|off)$/.test(arg))fail('사용법: !자동퀴즈 on [간격 분] / !자동퀴즈 off / !자동퀴즈 상태');
      const minutes=bits[1]===undefined?s.autoQuizMinutes:Number(bits[1]);
      if(!Number.isInteger(minutes)||minutes<1||minutes>1440)fail('자동 퀴즈 간격은 1~1440분입니다.');
      if(bits[0]==='on'&&!s.quizQuestions.length)fail('게임 설정에서 퀴즈 문제를 먼저 등록하세요.');
      s.autoQuizEnabled=bits[0]==='on';s.autoQuizMinutes=minutes;
      delete r.autoQuizPending;
      if(s.autoQuizEnabled){s.quiz=true;if(!r.autoQuizRound)r.autoQuizDueAt=now;}else{delete r.autoQuizRound;delete r.autoQuizDueAt;}
      r.settingsRevision=(r.settingsRevision||0)+1;
      this.store.log(r.id,e.user.id,'auto-quiz-settings',{enabled:s.autoQuizEnabled,minutes},now);
      return answer(s.autoQuizEnabled?'자동 퀴즈 ON · '+minutes+'분 간격 · 방송 중 다음 출제부터 자동으로 진행합니다.':'자동 퀴즈 OFF · 진행 중인 자동 문제도 종료했습니다.');
    }
    if(cmd==='룰렛권지급'){
      if(!dj)fail('후원 룰렛권 지급·회수는 DJ 전용입니다.');
      const qty=bits.at(-1),target=bits.slice(0,-1).join(' ');
      if(!target||target==='전체'||!/^[-+]?[1-9]\d*$/.test(qty))fail('사용법: !룰렛권지급 닉네임 3 · 회수는 -3 · 한 명씩 지정');
      const user=r.users[this.target(r,target)];
      return answer(rule(()=>adjustReward(this,r,user,{kind:'wheelTickets',amount:Number(qty),
        reason:'DJ 채팅 명령',source:'chat',actor:e.user.id},now)).text);
    }
    if((cmd==='쿨타임'||cmd==='게임대기')&&arg&&arg!=='상태'){
      if(!dj)fail('게임 대기 시간 변경은 DJ 전용입니다.');
      return answer(rule(()=>changeCooldown(this,r,e.user.id,bits,now)));
    }
    // ── 복권 초기화 (DJ 전용) ── 예: !복권 초기화 닉네임 · !복권초기화 @고유ID   (EXP·PT는 유지, 복권만 0장)
    const ticketReset=cmd==='복권초기화'||cmd==='복권'&&bits[0]==='초기화';
    if(ticketReset){
      if(!dj)fail('복권 초기화는 DJ 전용 명령어입니다.');
      const targets=cmd==='복권초기화'?bits:bits.slice(1);
      if(!targets.length||targets.slice(1).some(target=>target.startsWith('@')))fail('사용법: !복권 초기화 닉네임 또는 !복권초기화 @고유ID (한 명만 지정)');
      const uid=this.target(r,targets.join(' ')),user=r.users[uid],previous=user.tickets;
      user.tickets=0;user.ticketRevision=(user.ticketRevision||0)+1;
      this.store.log(r.id,uid,'ticket-reset',{previous,balance:0,actor:e.user.id},now);
      return answer(`${user.name}님 복권 초기화 · ${n(previous)}장 → 0장 (EXP·PT 유지)`);
    }
    // ── DJ 전용 블록 ── !조용 on/off · !계정연결 닉네임 @스푼ID · !복권지급 닉네임 3 / !복권지급 전체 3 (아래에서 각각 설명)
    if(dj){
      if(cmd==='조용'){if(!['on','off'].includes(arg))fail('사용법: !조용 on/off');s.quiet=arg==='on';r.settingsRevision=(r.settingsRevision||0)+1;return answer(`조용 모드 ${arg.toUpperCase()}`);}
      // '!계정연결 닉네임 @스푼아이디' → 스푼 프로필에 보이는 @아이디를 그 청취자와 연결합니다.
      // 연결해 두면 이후 '!복권지급 @스푼아이디 3'처럼 아이디로 지급할 수 있습니다. (스푼 공식 API는 @아이디를 알려 주지 않아 DJ가 한 번 연결합니다.)
      if(cmd==='계정연결'){
        const idText=bits.at(-1)||'',nameText=bits.slice(0,-1).join(' ');
        // '!계정연결 @아이디'처럼 닉네임을 빠뜨리면: 이미 연결된 아이디면 누구인지, 아니면 그대로 따라 칠 수 있는 문장을 알려 줍니다.
        const onlyHandle=!nameText&&idText.startsWith('@')?spoonHandle(idText):null;
        if(onlyHandle){
          const key=onlyHandle.toLowerCase(),owner=Object.values(r.users).find(u=>u.accountAlias&&String(u.accountAlias).toLowerCase()===key);
          if(owner)return answer(`@${onlyHandle}는 이미 ${owner.name}님에게 연결돼 있어요. 바로 !복권지급 @${onlyHandle} 3 처럼 쓰면 돼요.`);
          fail(`누구의 아이디인지 닉네임을 앞에 써 주세요 → !계정연결 닉네임 @${onlyHandle} (예: !계정연결 콰앙 @${onlyHandle}) · 그 청취자가 이 방송에서 채팅한 적이 있어야 찾을 수 있어요.`);
        }
        // 마지막 낱말이 @로 시작하는 아이디여야 하고, 그 앞에는 대상 청취자의 닉네임(일부 가능)이나 고유 ID가 있어야 합니다.
        if(!nameText||!idText.startsWith('@')||idText.length<2)fail('사용법: !계정연결 닉네임 @스푼아이디 (예: !계정연결 콰앙 @kwaang)');
        const uid=this.target(r,nameText),user=r.users[uid];
        let alias;try{alias=cleanAccountAlias(r.users,user,idText);}catch(error){fail(error.message);}
        user.accountAlias=alias;
        this.store.log(r.id,'dj','identity-alias',{user:uid,hasEmail:!!user.emailAlias,hasAccount:true,actor:e.user.id},now);
        return answer(`${user.name}님에게 스푼 ID @${alias}를 연결했어요. 이제 !복권지급 @${alias} 3 처럼 아이디로 지급할 수 있어요.`);
      }
      if(cmd==='복권지급'){
        // '!복권지급 전체 3' → 등록된 모든 청취자에게 3장씩 지급합니다.
        // 수량을 빼먹은 '!복권지급 전체'는 실수로 전원에게 지급되지 않도록 사용법만 알려 줍니다.
        // 닉네임이 '전체'인 청취자는 '@전체'나 고유 ID로 지정하면 기존처럼 한 명에게만 지급됩니다.
        const everyone=/^전체(?:\s+([+-]?\d+))?$/u.exec(String(arg||'').trim());
        if(everyone){
          if(everyone[1]===undefined)fail('사용법: !복권지급 전체 수량 (예: !복권지급 전체 3)');
          const count=Number(everyone[1]);
          const people=this.grantTicketsToAll(r,count,user=>this.store.log(r.id,user.id,'ticket-grant',{count,actor:e.user.id,balance:user.tickets,all:true},now));
          return answer(`전체 ${n(people)}명에게 복권 ${n(count)}장씩 지급 · 총 ${n(people*count)}장`);
        }
        let parsed;try{parsed=parseTicketGrant(arg);}catch(error){fail(error.message);}
        const {target,countText}=parsed;
        if(!/^[+-]?\d+$/.test(countText))fail('복권 수량은 정수로 입력해주세요.');
        const count=Number(countText);if(!Number.isSafeInteger(count))fail('복권 수량이 정확히 처리 가능한 정수 범위를 초과합니다.');
        const uid=this.target(r,target),user=r.users[uid],next=user.tickets+count;
        if(next<0)fail(`보유 복권 ${n(user.tickets)}장보다 많이 회수할 수 없습니다.`);
        if(!Number.isSafeInteger(next))fail('복권 보유량이 처리 가능한 범위를 초과합니다.');
        user.tickets=next;if(count!==0)user.ticketRevision=(user.ticketRevision||0)+1;this.store.log(r.id,uid,'ticket-grant',{count,actor:e.user.id,balance:next},now);
        return answer(count===0?`${user.name}님 복권 수량 변경 없음 · 보유 ${n(next)}장`:`${user.name}님 복권 ${n(Math.abs(count))}장 ${count<0?'회수':'지급'} · 보유 ${n(next)}장`);
      }
    }
    // 위 DJ 블록은 dj 일 때만 실행되므로, 여기까지 내려온 위 세 명령은 DJ가 아닌 사람이 친 것입니다.
    if(['조용','복권지급','계정연결'].includes(cmd))fail('DJ 전용 명령어입니다.');
    // ── 후원 대결 ── (참가·현황 누구나 / 시작·종료·취소 DJ 전용) 예: !대결 청 · !대결 현황 · DJ: !대결 시작 5 100 → battleCommand
    // !대결: 참가·현황은 누구나, 시작·종료·취소는 DJ만 (자세한 규칙은 battleCommand)
    if(cmd==='대결')return this.battleCommand(r,e,bits,dj,now,answer);
    // ── DJ 랭킹 등록 (DJ 전용) ── 예: !랭킹등록 일 12 · !랭킹등록 월 45 · !랭킹등록 지난달 85 · !랭킹등록 초기화 (조회는 아래 [7] !랭크)
    // DJ가 자기 방송의 순위·초이스 레벨을 채팅으로 입력합니다. (스푼이 순위를 API로 주지 않아 직접 입력)
    if(cmd==='랭킹등록'||cmd==='랭크등록'){
      if(!dj)fail('DJ 전용 명령어입니다.');
      return answer(this.registerDjRank(r,bits,now,e));
    }
    // ── DJ 상태 설정 (DJ 전용) ── 예: !상태 화장실 · !자리비움 10분 · !복귀   (조회는 누구나, 아래 [7])
    // DJ가 자기 상태를 정하거나 해제합니다: !상태 화장실 · !화장실 · !자리비움 · !통화중 · !일중 · !식사중 / !복귀 · !상태 해제
    // 상태 알림은 게임이 아니므로 조용 모드에서도 답합니다.
    if(dj&&(cmd==='상태'&&arg||cmd==='복귀'||Object.hasOwn(DJ_STATUS_PRESETS,cmd))){
      if(cmd==='복귀'||cmd==='상태'&&DJ_STATUS_CLEAR.includes(arg.toLowerCase())){
        const prev=setDjStatus(r,null,now).previous;
        if(!prev)return answer('설정된 DJ 상태가 없습니다. 지금은 방송 중입니다.');
        this.store.log(r.id,e.user?.id,'dj-status',{text:null},now);
        return answer(`DJ 복귀했습니다! (${prev.text} · ${djElapsed(now-prev.since)})`);
      }
      const away=parseAway(arg),status=DJ_STATUS_PRESETS[cmd]||away.text.replace(/\s+/gu,' ').trim();
      if(!status||[...status].length>DJ_STATUS_MAX)fail('사용법: !상태 화장실 (30자 이내) / !자리비움 10분 · !잠시 · !화장실 · !통화중 · !일중 · !식사중 (끝에 분을 적으면 복귀 예정 시간 안내) / 해제: !복귀');
      setDjStatus(r,status,now,away.minutes);
      this.store.log(r.id,e.user?.id,'dj-status',{text:status,minutes:away.minutes},now);
      return answer(`DJ 상태: ${status}${away.minutes?` · ${away.minutes}분 뒤 복귀 예정`:''} · 잠시만 기다려 주세요! (돌아오면 !복귀)`);
    }

    // ── 게임 켜기/끄기/상태 ── 예: !게임 on · !낚시 off · !홀짝 on · !게임 상태
    // 코드 기준: 끄기(off)는 DJ 전용, 켜기(on)·상태 조회는 누구나(개인 쿨다운 적용). !게임 on 은 낚시·홀짝·가위바위보·주사위·숫자맞히기·(문제가 있으면)퀴즈를 한꺼번에 켭니다.
    const gameToggle=['게임','낚시','홀짝','주사위','슬롯'].includes(cmd)&&['on','off'].includes(arg),gameStatus=cmd==='게임'&&arg==='상태';
    if(gameToggle&&!dj&&(s.gameControlDjOnly||['슬롯','주사위'].includes(cmd)))fail('게임 설정 변경은 DJ 전용입니다.');
    if(gameToggle&&arg==='off'&&!dj)fail('게임을 끄는 OFF 명령은 DJ 전용입니다.');
    if(gameToggle||gameStatus){
      if(!e.user?.id)fail('청취자 식별 정보가 없습니다.');
      const actor=r.users[e.user.id];
      const wait=Math.max(0,r.lastResponse+s.responseGap*1000-now,actor?actor.lastCommand+s.cooldown*1000-now:0);
      if(!dj&&wait>0)return {text:null,suppressed:'cooldown',retryAfterMs:wait};
      if(actor){actor.name=e.user.nickname||actor.name;actor.lastCommand=now;}
      if(gameStatus)return answer(`낚시 ${s.fishing?'ON':'OFF'} / 홀짝 ${s.odd?'ON':'OFF'} / 가위바위보 ${s.rps?'ON':'OFF'} / 주사위 ${s.dice?'ON':'OFF'} / 슬롯 ${s.slots?'ON':'OFF'} / 후원룰렛 ${s.sponsorWheel?'ON':'OFF'} / 숫자맞히기 ${s.numberGuess?'ON':'OFF'} / 퀴즈 ${s.quiz?'ON':'OFF'} / 조용 모드 ${s.quiet?'ON':'OFF'}`);
      if(cmd==='게임'||cmd==='낚시')s.fishing=arg==='on';if(cmd==='게임'||cmd==='홀짝')s.odd=arg==='on';
      if(cmd==='주사위')s.dice=arg==='on';
      if(cmd==='슬롯'||(cmd==='게임'&&(arg==='off'||dj)))s.slots=arg==='on';
      if(cmd==='게임')for(const key of ['rps','dice','numberGuess','quiz'])s[key]=arg==='on'&&(key!=='quiz'||s.quizQuestions.length>0);
      r.settingsRevision=(r.settingsRevision||0)+1;
      this.store.log(r.id,e.user.id,'game-control',{command:cmd,enabled:arg==='on'},now);
      return answer(`${cmd} ${arg.toUpperCase()}${cmd==='게임'&&arg==='on'&&!s.quiz?' · 퀴즈는 문제를 등록한 후 켜 주세요.':''}${s.quiet?' · 조용 모드 중에는 게임 응답이 중지됩니다.':''}`);
    }

    // ── [6] 게이트: 이 명령을 지금 처리해도 되는가 ──
    // ① 조용 모드: 게임 계열 명령은 무응답(룰렛이 꺼져 있을 땐 !룰렛이 메뉴판 보기라서 예외) ② 꺼진 낚시·홀짝은 무응답
    // ③ 응답 간격(responseGap, 기본 3초): 봇이 너무 자주 말하지 않게 함. DJ·이어 말하기는 면제. 실제 스푼 채팅은 버리지 않고 outbox 대기열로 보냄(대기열 8개 이상이면 건너뜀)
    // 룰렛 게임이 꺼져 있으면 !룰렛은 게임이 아니라 메뉴판 보기이므로 조용 모드에서도 답합니다.
    // !복권(자동 포함)은 이 목록에서 뺐습니다: 내가 가진 복권을 쓰는 개인 명령이라 조용 모드에서도 바로 답해야 "반응이 없다"는 오해가 없습니다.
    if(s.quiet&&['낚시','홀','짝','홀짝','슬롯','후원룰렛','후원돌림판','룰렛','가위바위보','묵찌빠','주사위','숫자맞히기','퀴즈','정답','초성'].includes(cmd)&&!(cmd==='룰렛'&&!s.roulette))return {text:null,suppressed:'quiet'};
    if(cmd==='낚시'&&!s.fishing||['홀','짝','홀짝'].includes(cmd)&&!s.odd)return {text:null,suppressed:'disabled'};
    // 스푼 채팅(delivery)은 응답 간격 안에 들어온 명령도 버리지 않고 대기열에서 차례로 보냅니다. (대기열이 가득 찼을 때만 건너뜀)
    if(!dj&&!preparedLottery?.followup&&(e.delivery?this.replyQueueFull(r.id):now-r.lastResponse<s.responseGap*1000))return {text:null,suppressed:'cooldown',retryAfterMs:Math.max(0,r.lastResponse+s.responseGap*1000-now)};
    // 알려진 명령어가 아니면 DJ가 만든 키워드 응답 규칙(예: '!공지사항' 같은 사용자 정의 말)을 찾아봅니다.
    const known=KNOWN_COMMANDS;
    if(!known.includes(cmd)&&!request){
      const out=keywordReply(r,e,now);if(out.text)this.store.log(r.id,e.user.id,'keyword-reply',{ruleId:out.ruleId},now);
      // 키워드 규칙도 없는데 진짜 명령어와 한 글자쯤 다르면(!출선) "혹시 !출석 인가요?" 하고 알려 줍니다. 비슷한 게 없으면 계속 조용히 무시합니다.
      if(!out.text){const guess=suggestCommand(cmd,known);if(guess)return answer(suggestText(guess));}
      return out;
    }
    // 여기부터는 말한 사람(e.user.id)이 반드시 필요합니다. u=이 방에 등록된 프로필(없을 수 있음).
    if(!e.user?.id)fail('청취자 식별 정보가 없습니다.');
    let u=r.users[e.user.id];
    // 개인 쿨다운(cooldown초, 기본 20초): 한 사람이 명령을 연달아 치지 못하게 합니다. DJ·이어 말하기(followup)는 면제.
    // 킵·아이템 계열은 상점·보관함을 연달아 조작하는 일이 많아 별도 키(interactionKey)로 1초 쿨다운만 적용합니다.
    const game=customGame(s,cmd);
    const interactionKey=quickCommandField(cmd);
    if(u&&game&&!dj&&u.gameTimes?.[game]!=null){
      const left=u.gameTimes[game]+s.gameCooldowns[game]*1000-now;
      if(left>0)return {text:null,suppressed:'cooldown',retryAfterMs:left};
    }
    if(u&&!game&&!dj&&!preparedLottery?.followup&&!interactionKey&&now-u.lastCommand<s.cooldown*1000)return {text:null,suppressed:'cooldown',retryAfterMs:Math.max(u.lastCommand+s.cooldown*1000-now,r.lastResponse+s.responseGap*1000-now)};
    if(u&&!dj&&interactionKey&&now-(u[interactionKey]||0)<1000)return {text:null,suppressed:'cooldown',retryAfterMs:1000-(now-u[interactionKey])};
    // !내정보 생성 (누구나): 프로필을 직접 만드는 명령. 프로필이 없는 사람은 이 명령이나 !출석 등으로 시작합니다.
    if(cmd==='내정보'&&arg==='생성'){
      if(!u){u=freshUser(e.user.id,e.user.nickname||'청취자',dates(now).month);r.users[u.id]=u;this.reset(r);}
      u.lastCommand=now;return answer(`${u.name}님 프로필이 준비되었습니다. !출석으로 복권을 받으세요.`);
    }
    // 닉네임이 바뀌었으면 갱신하고, 쿨다운 기준 시각(lastCommand)을 지금으로 기록합니다.
    const markCommand=user=>{
      if(game)(user.gameTimes??={})[game]=now;
      else if(interactionKey)user[interactionKey]=now;
      else user.lastCommand=now;
    };
    if(u){u.name=e.user.nickname||u.name;markCommand(u);}
    if(cmd==='쿨타임'||cmd==='게임대기')return answer(cooldownText(s));
    if(cmd==='후원확률')return answer(sponsorOdds(s,arg));
    // 어시스턴트 요청(날씨·맛집·대화 등)의 응답 확정: handleAsync 가 미리 받아 둔 답(assistantText)을 200자 단위로 돌려줍니다.
    // 지역을 되묻는 경우 diningPrompts 에 2분짜리 대기 상태를 등록해 다음 말을 이어받습니다.
    if(request){
      if(s.quiet)return {text:null,suppressed:'quiet'};
      if(preparedLottery?.bulk)return {text:null,suppressed:'bulk'}; // 여러 쪽 답을 연달아 요청하는 도배는 조용히 넘김
      if(preparedLottery?.promptKey){
        this.diningPrompts.delete(preparedLottery.promptKey);
        if(preparedLottery.needsRegion&&!preparedLottery.cancel&&!preparedLottery.expired){
          if(this.diningPrompts.size>=1000)this.diningPrompts.delete(this.diningPrompts.keys().next().value);
          this.diningPrompts.set(preparedLottery.promptKey,{kind:request.kind,arg:request.arg,expires:now+120000});
        }
      }
      const reply=answer(String(preparedLottery?.assistantText||'대화 도우미를 다시 요청해주세요.').slice(0,200));
      if(preparedLottery?.assistantMore?.length)reply.more=preparedLottery.assistantMore.map(part=>String(part).slice(0,200));
      return reply;
    }
    // ── [7] 안내·정보 명령 ── (프로필 없이도 사용 가능, 대부분 누구나)
    // !도움말 [2] / !명령어 · !채팅방 · !보이스카드 · !스푼(충전 안내) · !애청온도 · !공지
    if(cmd==='명령어')cmd='도움말'; // !명령어 도 도움말로
    // 쉬운 도움말 (누구나): !시작 · !처음 = 처음 온 사람용 3단계 / !도움말 신청곡|게임|정보|DJ = 주제별 한 줄 / !DJ도움말 = DJ 필수 명령
    if(cmd==='시작'||cmd==='처음')return answer(startText());
    // 빠른 설정 (DJ 전용): 메뉴판·퀴즈·게임을 한 번에 시작 세트로 채웁니다. 이미 만든 것은 건드리지 않고(멱등), 적용 전에 자동 백업합니다.
    // 설정점검 (DJ 전용): 메뉴판·퀴즈·게임·신청곡·정규시간이 준비됐는지 한 줄로 알려 줍니다.
    if(cmd==='빠른설정'||cmd==='설정점검'){
      if(!dj)fail('DJ 전용 명령어입니다.');
      if(cmd==='설정점검')return answer(setupChecklist(s));
      this.store.backup(r.id,'빠른 설정 직전');
      const result=quickSetup(s);
      if(result.changed.length){r.settingsRevision=(r.settingsRevision||0)+1;this.store.log(r.id,e.user?.id||'dj','quick-setup',{changed:result.changed},now);}
      return answer(result.text);
    }
    if(cmd==='DJ도움말'||cmd==='디제이도움말')return answer(helpTopic('DJ',s));
    if(cmd==='도움말'&&helpTopicName(arg))return answer(helpTopic(helpTopicName(arg),s));
    if(cmd==='도움말'&&arg==='2')return answer('더보기 | 신청곡 !내순번(내 대기 순서) | 후원 !메뉴판(리액션 목록) | DJ상태 !상태 · DJ !화장실·!자리비움·!통화중 → !복귀 | 투표 !투표 번호 · !투표 결과 · DJ !투표 시작 보기1 | 보기2 · !투표 종료 | !전체 애청지수 [페이지] | DJ !방송요약(신청·후원 집계) | 게임 !묵찌빠 가위/바위/보 → 묵/찌/빠');
    if(cmd==='도움말')return answer(`시작 !내정보 · !출석 | 신청곡 !신청곡 · !이전곡 · !현재곡 · !다음곡 · DJ !재생 !멈춤 !삭제 | 정보 !랭킹 · !킵 · !스푼 · !운세 · !방송시간 · !출석랭킹 · !보이스카드 | 게임 !복권${s.fishing?' · !낚시':''}${s.odd?' · !홀/!짝':''}${s.roulette?' · !룰렛':''}${s.rps?' · !가위바위보':''}${s.dice?' · !주사위':''}${s.numberGuess?' · !숫자맞히기':''}${s.quiz?' · !퀴즈 → 정답만 입력 · !포기':''} | !도움말 2`);
    // 기기 단독 실행 중에는 이전 서버의 링크와 비공개 접수 코드를 채팅에 보내지 않는다.
    // 저장된 URL과 설정은 건드리지 않아 나중에 웹 서버로 복귀할 수 있다.
    if(this.deviceOnly){
      if(cmd==='채팅방'||cmd==='보이스카드')return answer('기기 단독 모드에서는 웹 채팅방과 음성 접수를 이용할 수 없습니다.');
      if(cmd==='라디오메이트'||cmd==='봇호출')return answer('기기 단독 모드입니다. 이미 연결에 동의한 방송만 운영합니다.');
      if(cmd==='소스')return answer('봇 소스코드 https://github.com/mycom0216/radio-mate-bot');
    }
    if(cmd==='채팅방')return answer(r.chat?.enabled&&r.chat.token?`우리 방송 대화방 ♡ ${this.publicUrl}/chat/${r.chat.token} (스푼과 별도 채팅방)`:'DJ가 아직 앱 채팅방을 열지 않았습니다.');
    if(cmd==='보이스카드')return answer(r.voiceInboxUrl?`음성 보내기(링크를 눌러 녹음): ${r.voiceInboxUrl}\n휴대폰·PC에서 녹음·전송할 수 있습니다. 스푼 앱 내부 자동 녹음은 지원되지 않습니다.`:'DJ가 아직 음성메시지 접수를 열지 않았습니다.');
    if(cmd==='스푼')return answer(spoonChargeReply(s.spoonNotice,this.region));
    if(cmd==='애청온도'||cmd==='온도')return answer(temperatureSummary(r.users[e.user.id])+'\n'+(officialTemperature(r.users[e.user.id])?'마지막 입장 시 스푼이 제공한 값입니다. 이후 변동은 다음 입장 이벤트 수신 시 갱신됩니다.':'events.presence 권한과 봇 매니저 지정 후 입장 이벤트 수신 시 표시합니다.'));
    if(cmd==='공지')return answer(s.notice);
    // ── DJ 상태 조회 (누구나) ── 예: !상태 · !화장실 · !언제  → DJ의 현재 상태와 경과 시간
    // 청취자가 !상태(또는 !화장실 같은 상태 이름)를 입력하면 DJ의 지금 상태를 알려 줍니다.
    if(cmd==='상태'||cmd==='디제이상태'||cmd==='언제'||cmd==='복귀'||Object.hasOwn(DJ_STATUS_PRESETS,cmd)){
      return answer(djStatusLine(r,now));
    }
    // ── 메뉴판 보기 (누구나) ── 예: !메뉴판 · !메뉴판 2 (페이지)
    // 룰렛 게임을 켜지 않은 방송에서는 !룰렛도 DJ가 등록한 리액션 메뉴판을 보여 줍니다('!룰렛 2'는 두 번째 페이지).
    if(cmd==='메뉴판'||(cmd==='룰렛'&&!s.roulette)){
      // 2스푼이 10스푼보다 앞에 오도록 글자 순서가 아닌 금액 순서로 정렬합니다.
      const entries=Object.entries(s.donationReactions??{}).sort(([a],[b])=>Number(a)-Number(b));
      // 목록이 길면 여러 페이지로 나눕니다. '!메뉴판 2'를 입력하면 두 번째 페이지를 보여줍니다.
      // DJ가 제목을 정했으면 한 페이지짜리 메뉴판에도 맨 위에 제목을 보여 줍니다.
      const title=typeof s.donationMenuTitle==='string'&&s.donationMenuTitle.trim()?s.donationMenuTitle.trim():'';
      return answer(chatPage(title||'후원 메뉴판',entries.map(([amount,reaction])=>`${n(Number(amount))}스푼 · ${reaction}`),arg,cmd,(dj?'아직 메뉴판이 비어 있어요. !메뉴판 입력 을 쓰고 "1 힝구"처럼 한 줄씩 적거나, !메뉴판 추가 1 힝구 / 5 구구까까 로 등록해 주세요.':'아직 DJ가 후원 메뉴판을 등록하지 않았어요.'),{showTitle:!!title}));
    }
    // ── DJ 랭킹·초이스 조회 ── (코드상 DJ 확인 없음 = 누구나 조회 가능. 입력은 DJ 전용 !랭킹등록)
    // !랭크 · !랭킹조회 → 일라디·월라디·등급 / !초이스 · !방송기록 → 이번 달 방송일수·시간 비교 / !초이스안내 → 등급표
    // DJ 전용 정보: 이 방송 DJ의 일라디·월라디 순위와 넥스트초이스 레벨 (!랭크·!랭킹조회·!랭크조회)
    if(['랭크','랭킹조회','랭크조회'].includes(cmd))return answer(this.djRankReply(r,now));
    // 이번 달 방송일수·방송시간과 넥스트초이스 등급별 기준 비교 (!초이스·!초이스조회·!방송기록)
    if(['초이스','초이스조회','방송기록'].includes(cmd))return answer(this.choiceReport(r,now));
    // 넥스트초이스(Choice DJ) 티어별 선정 순위·정산 비율·환전 처리일 안내 (!초이스안내·!초이스등급·!초이스기준)
    if(['초이스안내','초이스등급','초이스기준'].includes(cmd))return answer(this.choiceGuide());
    // ── 애청지수·경험치 순위 (누구나) ── 예: !랭킹 [페이지] · !애청랭킹 · !전체애청지수 [페이지] (또는 !전체 애청지수) · !경험치랭킹
    const allAffinity=cmd==='전체애청지수'||cmd==='전체'&&bits[0]==='애청지수';
    if(allAffinity||['랭킹','애청랭킹'].includes(cmd)){
      const ranked=affinityRank(r.users),entries=ranked.map((v,i)=>`${i+1}. ${[...v.name].slice(0,25).join('')} ${n(affinityScore(v))}점`);
      if(!allAffinity)return answer(chatPage('애청지수 순위',entries,arg,'랭킹','등록된 청취자가 없습니다.'));
      const total=n(ranked.reduce((sum,user)=>sum+affinityScore(user),0));
      const page=cmd==='전체'?bits.slice(1).join(' '):arg;
      return answer(chatPage(`전체 애청지수 · ${total}점`,entries,page,'전체 애청지수','전체 애청지수 0점 · 등록된 청취자가 없습니다.',{showTitle:true}));
    }
    if(cmd==='경험치랭킹')return answer(chatPage('경험치 순위',Object.values(r.users).sort((a,b)=>b.exp-a.exp||a.id.localeCompare(b.id)).map((v,i)=>`${i+1}. ${[...v.name].slice(0,25).join('')} ${n(v.exp)} EXP`),arg,cmd,'등록된 청취자가 없습니다.'));
    // !라디오메이트 · !봇호출 (누구나): 봇 연결 안내
    if(['라디오메이트','봇호출'].includes(cmd))return answer('라디오메이트 명령 수신 중입니다. 다른 DJ 방송 연결은 라디오메이트 공용 HTTPS 화면에서 해당 DJ 계정으로 스푼 연결에 동의해 주세요. 방송이 시작되면 봇이 자동 접속합니다.');
    // !이전곡 (누구나 조회): DJ가 치면 그 곡이 '선택'되어 !재생으로 다시 틀 수 있음 / !이전곡 삭제 [번호] 는 DJ 전용
    if(cmd==='이전곡'){
      if(arg==='삭제'||arg.startsWith('삭제 '))return this.deleteSong(r,e,arg.slice(2).trim(),'previous',now);
      if(dj){delete r.songDeletePrompt;if(r.previous)r.songSelection={kind:'previous',id:r.previous.id,title:r.previous.title};else delete r.songSelection;}
      return answer(r.previous?`이전곡: ${r.previous.title}${dj?' · 선택됨. !재생으로 재생하세요.':''}`:'이전에 재생한 곡이 없습니다.');
    }
    // ── 생일·방문 (누구나) ──
    // !생일 → 내 생일 확인 / !생일 12-25 → 등록(월·일만) / !생일 지우기 / !생일 오늘 → 오늘 생일인 청취자
    // !방문 → 지금까지 방문한 날 수와 첫 기록 날짜, 다음 기념 방문까지 남은 날
    if(cmd==='방문'){if(arg)fail('사용법: !방문');return answer(visitSummary(r.visits?.[String(e.user.id)],e.user.nickname||'청취자'));}
    if(cmd==='생일'){
      if(!arg){const mine=r.birthdays?.[String(e.user.id)];return answer(mine?`🎂 ${e.user.nickname||mine.name}님 생일은 ${birthdayLabel(mine.md)}로 등록돼 있어요. 그날 채팅하면 축하해 드릴게요!`:'생일을 등록하면 그날 봇이 축하해 드려요 🎂 예: !생일 12-25 (월·일만)');}
      if(arg==='오늘'){const names=birthdaysToday(r,now);return answer(names.length?`🎂 오늘 생일: ${names.slice(0,10).map(name=>name+'님').join(', ')}${names.length>10?` 외 ${names.length-10}명`:''} — 다 같이 축하해 주세요!`:'오늘 생일로 등록된 청취자가 없어요.');}
      if(arg==='지우기'||arg==='삭제'){setBirthday(r,e.user,null);return answer('등록한 생일을 지웠어요.');}
      const md=parseBirthday(arg);if(!md)fail('사용법: !생일 12-25 (월-일) · !생일 지우기 · !생일 오늘');
      rule(()=>setBirthday(r,e.user,md));this.store.log(r.id,e.user.id,'birthday',{set:true},now);
      return answer(`🎂 ${e.user.nickname||'청취자'}님 생일을 ${birthdayLabel(md)}로 등록했어요! 그날 방송에서 채팅하면 축하해 드릴게요.`);
    }
    // ── 다음 방송 안내 (누구나) ──
    // !다음방송 → 최근 방송 기록으로 알아낸 다음 정규 방송 요일·시각과 남은 시간
    if(cmd==='다음방송'){
      if(arg)fail('사용법: !다음방송');
      if(r.live)return answer('지금 방송 중이에요! 🎙️ 함께 들어요.');
      const next=nextRegularBroadcast(r.liveSlots,now,{offDays:upcomingOffDays(r,now)}),manual=typeof s.regularSchedule==='string'?s.regularSchedule.trim():'',off=offDayNotice(r,now);
      if(next)return answer(`📅 다음 정규 방송은 ${next.day}요일 ${next.clock}쯤이에요 (약 ${untilText(next.at-now)} 뒤)${manual?` · 정규시간: ${manual}`:''}${off?`\n${off}`:''}`);
      return answer((manual?`📅 정규 방송 시간: ${manual}`:'아직 다음 방송 시간을 알 수 없어요. DJ가 같은 요일에 두 번 이상 방송하면 자동으로 알려 드릴게요.')+(off?`\n${off}`:''));
    }
    // ── 타이머 ── 조회: 누구나 / 맞추기·취소: DJ 전용
    // DJ: !타이머 10분 [메모] → 시간이 되면 "⏰ 타이머 끝!" / !타이머 → 남은 시간 / !타이머 취소 [번호]
    if(cmd==='타이머'){
      if(!arg)return answer(timerList(r,now));
      if(!dj)fail('타이머는 DJ만 맞출 수 있어요. 남은 시간은 !타이머 로 볼 수 있어요.');
      if(bits[0]==='취소'){const n=rule(()=>cancelTimers(r,bits[1]));return answer(n?`타이머 ${n}개를 취소했어요.`:'취소할 타이머가 없어요.');}
      const parsed=parseTimer(arg);if(!parsed)fail('사용법: !타이머 10분 노래 끝 (30초~3시간) · !타이머 취소');
      const timer=rule(()=>addTimer(r,parsed.ms,parsed.memo,now,e.id||String(now)));
      return answer(`⏰ ${durationText(parsed.ms)} 타이머 시작!${timer.memo?` (${timer.memo})`:''} 시간이 되면 알려 드릴게요.`);
    }
    // ── 사연함 ── 청취자: !사연 내용 / !익명사연 내용 / !사연 취소 / !사연(대기 수 확인)
    //        DJ: !사연 → 가장 오래된 사연을 채팅에 띄움(다음 사연 읽기) / !사연 목록 / !사연 비우기
    if(cmd==='사연'||cmd==='익명사연'){
      const sub=cmd==='사연'?bits[0]:'';
      if(dj){
        if(cmd==='익명사연'||(arg&&!['목록','비우기'].includes(sub)))fail('DJ는 !사연 으로 다음 사연을 읽어요. (!사연 목록 · !사연 비우기)');
        if(sub==='목록')return answer(storyPreview(r));
        if(sub==='비우기'){const n=clearStories(r);return answer(n?`사연 ${n}개를 비웠어요.`:'비울 사연이 없어요.');}
        const text=takeStory(r);if(text)this.store.log(r.id,e.user.id,'story-read',{},now);
        return answer(text||'대기 중인 사연이 없어요. 청취자가 !사연 내용 으로 보낼 수 있어요.');
      }
      if(!arg){const n=storyCount(r);return answer(`📮 사연함${n?`에 ${n}개가 기다리고 있어요`:'이 비어 있어요'}. 보내기: !사연 내용 · 이름 없이: !익명사연 내용`);}
      if(sub==='취소'&&bits.length===1)return answer(cancelStory(r,e.user)?'보낸 사연을 취소했어요.':'취소할 사연이 없어요.');
      const order=rule(()=>addStory(r,e.user,arg,{anon:cmd==='익명사연',id:e.id||String(now),now}));
      this.store.log(r.id,e.user.id,'story',{anon:cmd==='익명사연'},now);
      return answer(`📮 ${cmd==='익명사연'?'익명 ':''}사연이 접수됐어요! (대기 ${order}번째) DJ가 곧 읽어 줄 거예요.`);
    }
    // ── 휴방일 ── 조회: 누구나 !휴방 → 앞으로의 휴방일 / 등록·취소: DJ 전용 !휴방 12-10 · !휴방 내일 · !휴방 취소 12-10
    if(cmd==='휴방'){
      if(!arg){const list=upcomingOffDays(r,now);return answer(list.length?`🌙 휴방 예정: ${list.slice(0,10).map(offDayLabel).join(', ')}`:'예정된 휴방일이 없어요.');}
      if(!dj)fail('휴방일은 DJ만 등록할 수 있어요. 예정된 휴방일은 !휴방 으로 볼 수 있어요.');
      const cancel=bits[0]==='취소',day=parseOffDay(cancel?bits.slice(1).join(' '):arg,now);
      if(!day)fail('사용법: !휴방 12-10 / !휴방 내일 · !휴방 취소 12-10');
      if(cancel)return answer(removeOffDay(r,day,now)?`${offDayLabel(day)} 휴방을 취소했어요.`:`${offDayLabel(day)}은 휴방일로 등록돼 있지 않아요.`);
      rule(()=>addOffDay(r,day,now));this.store.log(r.id,e.user.id,'off-day',{day},now);
      return answer(`🌙 ${offDayLabel(day)}을 휴방일로 등록했어요. !다음방송·!정규시간 안내에 함께 알려 드릴게요.`);
    }
    // !운세 (누구나): 닉네임+ID+날짜로 하루 동안 같은 재미용 결과
    if(cmd==='운세'){if(arg)fail('사용법: !운세');return answer(fortuneReply(e.user.nickname,e.user.id,dates(now).day));}
    // !내순번 (누구나): 내 신청곡이 대기열 몇 번째인지 알려 줍니다.
    if(cmd==='내순번'||cmd==='순번'){
      if(arg)fail('사용법: !내순번');
      const mine=r.songs.map((x,i)=>({x,i})).filter(o=>o.x.user===e.user.id),playing=r.current?.user===e.user.id;
      if(!mine.length&&!playing)return answer('대기 중인 내 신청곡이 없어요. !신청곡 가수 - 제목 으로 신청해 보세요.');
      const parts=[];if(playing)parts.push(`▶ 재생 중: ${[...r.current.title].slice(0,30).join('')}`);
      for(const o of mine.slice(0,3))parts.push(`${o.i+1}번째(앞에 ${o.i}곡) ${[...o.x.title].slice(0,30).join('')}`);
      return answer(`🎵 ${parts.join(' · ')}${mine.length>3?` 외 ${mine.length-3}곡`:''} / 전체 대기 ${r.songs.length}곡`);
    }
    // ── 말투 훈련 ── 조회 누구나(!말투) / 나머지 DJ 전용: !말투학습 · !말투좋아 · !말투별로 · !말투목록 · !말투삭제 번호 · !말투초기화 확인
    // 가르치기 예: !말투학습 청취자 말 => 봇 대답 (방금 봇 말은 !말투좋아/!말투별로로 평가)
    if(cmd==='말투'||cmd.startsWith('말투')&&['말투학습','말투좋아','말투별로','말투목록','말투삭제','말투초기화'].includes(cmd)){
      const count=()=>`예시 ${(s.chatToneExamples||[]).length}/${TONE_MAX} · 피할 말투 ${(s.chatToneAvoid||[]).length}/${AVOID_MAX}`;
      if(cmd==='말투')return answer(`🎙 말투 훈련: ${count()}${dj?' | 가르치기 !말투학습 졸려 => 노래 듣고 푹 자요~ | 방금 봇 말 평가 !말투좋아 · !말투별로 | !말투목록':''}`);
      if(!dj)fail('봇 말투는 DJ가 가르쳐요.');
      const touch=type=>{r.settingsRevision=(r.settingsRevision||0)+1;this.store.log(r.id,e.user.id,'tone-training',{type},now);};
      if(cmd==='말투학습'){const example=rule(()=>parseToneExample(arg));addExample(s,example);touch('example');return answer(`🎙 배웠어요! "${example.q}"에는 "${example.a}" 같은 말투로 말할게요. (${count()})`);}
      if(cmd==='말투좋아'||cmd==='말투별로'){
        const last=r.lastTalk;
        if(!last||now-last.at>30*60000)fail('평가할 봇의 최근 대화가 없어요. 봇이 대화한 뒤 30분 안에 써 주세요.');
        if(cmd==='말투좋아'){addExample(s,{q:last.q,a:last.a});touch('like');return answer(`🎙 좋아요! "${last.a.slice(0,40)}" 같은 말투를 더 쓸게요. (${count()})`);}
        rule(()=>addAvoid(s,last.a));touch('dislike');return answer(`🎙 알겠어요. "${last.a.slice(0,40)}" 같은 말투는 피할게요. (${count()})`);
      }
      if(cmd==='말투목록')return answer(chatPage('말투 훈련',listTone(s),arg,'말투목록','아직 가르친 말투가 없어요. !말투학습 청취자 말 => 봇 대답'));
      if(cmd==='말투삭제'){const gone=rule(()=>removeExample(s,Number(arg)));touch('remove');return answer(`🎙 "${gone.q} → ${gone.a}" 예시를 지웠어요. (${count()})`);}
      if(cmd==='말투초기화'){if(arg!=='확인')fail('가르친 말투를 모두 지우려면 !말투초기화 확인');s.chatToneExamples=[];s.chatToneAvoid=[];touch('reset');return answer('🎙 가르친 말투를 모두 지웠어요.');}
    }
    // ── 실드 ── 조회 누구나 / 변경 DJ 전용
    // !실드 → 지금 실드 개수 · DJ: !실드 +3 / -1 / 초기화
    if(cmd==='실드'||cmd==='쉴드'){
      if(!arg)return answer(shieldText(r));
      if(!dj)fail('실드는 DJ가 늘리고 줄여요. 개수는 !실드 로 볼 수 있어요.');
      const change=rule(()=>applyShield(r,rule(()=>parseShield(arg)),e.user.id,now));
      this.store.log(r.id,e.user.id,'shield',{change:change.change,count:change.count},now);
      return answer(change.change===0?`🛡 실드는 그대로 ${change.count}개예요.`:`🛡 실드 ${change.change>0?'+':''}${change.change} → 지금 ${change.count}개`);
    }
    // ── 스푼 목표 ── 조회: 누구나 !목표 / 설정·종료: DJ 전용 !목표 1000 이름 · !목표 끝
    if(cmd==='목표'){
      if(!arg)return answer(goalText(r.spoonGoal));
      if(!dj)fail('스푼 목표는 DJ가 정해요. 진행 상황은 !목표 로 볼 수 있어요.');
      if(/^(끝|종료|지우기|취소)$/u.test(arg)){const old=clearGoal(r);if(!old)fail('진행 중인 스푼 목표가 없어요.');return answer(`스푼 목표를 마쳤어요. 최종 ${goalText(old).replace(/^🎯 /u,'')}`);}
      const goal=setGoal(r,rule(()=>parseGoal(arg)),now);
      this.store.log(r.id,e.user.id,'spoon-goal',{target:goal.target},now);
      return answer(`${goalText(goal)} · 지금부터 들어오는 후원을 모을게요!`);
    }
    // ── 추첨 (DJ 전용) ── 예: !추첨 · !추첨 3 · !추첨 3 10 (최근 채팅한 청취자 중 무작위 당첨)
    // DJ: !추첨 [명] [분] → 최근 채팅한 청취자 중 무작위 당첨자
    if(cmd==='추첨'){
      if(!dj)fail('추첨은 DJ만 할 수 있어요.');
      const options=rule(()=>parseRaffle(arg));
      const drawn=rule(()=>drawRaffle(r,options,now,(min,max)=>this.int(min,max)));
      this.store.log(r.id,e.user.id,'raffle',{count:drawn.winners.length,total:drawn.total},now);
      return answer(raffleText(drawn,options));
    }
    // ── 봇 설정 보기·바꾸기 ── !봇상태(누구나) · !봇수다(조회 누구나/변경 DJ) · !봇이름(조회 누구나/변경 DJ)
    // !봇상태 → 봇이 왜 말을 안 하는지 한 줄로: 수다 단계·대화 방식·조용 모드·먼저 말 걸기·부르는 이름 (누구나)
    if(cmd==='봇상태')return answer(botStatusText(s,{dj}));
    // !봇수다 → 지금 봇 수다 단계 · DJ: !봇수다 끄기/조용/보통/활발 (대답·먼저 말 걸기를 한꺼번에 조절)
    if(cmd==='봇수다'){
      if(!arg){const now_=currentLevel(s);return answer(`🤖 봇 수다: ${now_}${LEVEL_TEXT[now_]?` (${LEVEL_TEXT[now_]})`:''}${dj?' · 바꾸기: !봇수다 끄기 / 조용 / 보통 / 활발 / 최고':''}`);}
      if(!dj)fail('봇 수다는 DJ만 바꿀 수 있어요.');
      const level=rule(()=>parseLevel(arg));
      applyLevel(s,level);r.settingsRevision=(r.settingsRevision||0)+1;this.conversation?.resetOpener?.(r.id);this.store.log(r.id,e.user.id,'chat-level',{level},now);
      return answer(`🤖 봇 수다를 '${level}'(으)로 바꿨어요. ${LEVEL_TEXT[level]}.`);
    }
    // !봇이름 → 이 방송의 봇 이름 · DJ: !봇이름 별이봇 (이름 바꾸기) · !봇이름 표시 on/off (채팅 앞에 [봇이름] 붙이기)
    if(cmd==='봇이름'){
      const shown=()=>s.botNameTag?`채팅 앞에 [${s.chatName}] 표시 중`:'채팅 앞 이름 표시 꺼짐';
      if(!arg)return answer(`🤖 이 방송의 봇 이름은 ${s.chatName}예요. (${shown()})${dj?' · 바꾸기: !봇이름 새이름 · 표시: !봇이름 표시 on/off':''}`);
      if(!dj)fail('봇 이름은 DJ만 바꿀 수 있어요.');
      const toggle=arg.match(/^표시\s*(on|off)$/iu);
      if(toggle){s.botNameTag=toggle[1].toLowerCase()==='on';r.settingsRevision=(r.settingsRevision||0)+1;this.store.log(r.id,e.user.id,'bot-name-tag',{on:s.botNameTag},now);return answer(s.botNameTag?`이제 봇 채팅 앞에 [${s.chatName}]을 붙일게요.`:'봇 채팅 앞 이름 표시를 껐어요.');}
      if(/^표시/u.test(arg))fail('사용법: !봇이름 표시 on/off');
      const name=rule(()=>parseBotName(arg));
      s.chatName=name;r.settingsRevision=(r.settingsRevision||0)+1;this.store.log(r.id,e.user.id,'bot-name',{name},now);
      // 이름은 이 방송에만 적용됩니다. 스푼 닉네임(공유 봇 계정)과 다르면 채팅 앞에 [이름]을 자동으로 붙여 바로 보이게 합니다.
      if(r.ownBot){s.botNameTag=false;return answer(`🤖 이제 제 이름은 ${name}예요! 스푼 닉네임도 같게 하려면 스푼에서 내 봇 계정 닉네임을 ${name}(으)로 바꿔 주세요.`);}
      if(this.spoonBotName&&name===this.spoonBotName){s.botNameTag=false;return answer(`🤖 이제 제 이름은 ${name}예요! 스푼 닉네임과 같아서 이름표는 뗄게요.`);}
      s.botNameTag=true;
      return answer(`🤖 이 방송에서 제 이름은 이제 ${name}예요! 채팅 앞에 [${name}]을 붙여서 말할게요. (끄기: !봇이름 표시 off)`);
    }
    // ── 채팅왕 ── 누구나: !채팅순위 · !내채팅 / DJ 전용: !채팅왕(1위 발표+룰렛 보상) · !채팅순위 초기화
    // 채팅왕: !채팅순위 · !내채팅 · DJ: !채팅왕 (1위 발표 + 룰렛 보상) · !채팅순위 초기화
    if(['채팅순위','채팅랭킹','채팅왕','내채팅'].includes(cmd)){
      if(!s.chatRaceEnabled)fail('채팅 순위가 꺼져 있어요. DJ가 관리 화면 게임 설정에서 켤 수 있어요.');
      if(cmd==='내채팅'){if(arg)fail('사용법: !내채팅');return answer(myChatText(r,e.user.id,e.user.nickname));}
      if(arg==='초기화'){if(!dj)fail('채팅 순위 초기화는 DJ만 할 수 있어요.');resetRace(r,now);this.store.log(r.id,e.user.id,'chat-race-reset',{},now);return answer('💬 채팅 순위를 처음부터 다시 셉니다. 지금부터 시작!');}
      if(arg)fail('사용법: !채팅순위 · !내채팅 · DJ: !채팅왕 · !채팅순위 초기화');
      if(cmd==='채팅왕'&&dj){
        const top=ranking(r)[0];if(!top)fail('아직 채팅 순위가 없어요.');
        const prize=this.chatRoulette(r,top.id,top.name,now,'chat-king');
        this.store.log(r.id,e.user.id,'chat-king',{winner:top.id,count:top.n},now);
        return answer(`👑 이번 방송 채팅왕은 ${top.name}님! 채팅 ${top.n}개${prize?' · '+prize:''} 축하드려요!`);
      }
      return answer(rankText(r));
    }
    // ── 가벼운 재미 (누구나) ── !칭찬 · !아재개그
    // !칭찬 [이름] → 칭찬 한마디 (이름이 없으면 본인) · !아재개그 [정답]
    if(cmd==='칭찬'){const {name,text}=rule(()=>compliment(r,arg,(min,max)=>this.int(min,max)));return answer(text.replace('{n}',name||e.user.nickname||'청취자'));}
    if(cmd==='아재개그')return answer(rule(()=>joke(r,arg,(min,max)=>this.int(min,max),now)));
    // ── 끝말잇기 ── 누구나 / 종료는 DJ 전용
    // 끝말잇기: !끝말잇기 (시작·현황) · !잇기 단어 · DJ: !끝말잇기 종료
    if(cmd==='끝말잇기'||cmd==='잇기'){
      const ended=finishIdle(r,now),prefix=ended?ended+' · ':'';
      if(cmd==='잇기'){
        if(!arg)fail('사용법: !잇기 단어 (끝말잇기는 !끝말잇기 로 시작)');
        if(ended)fail(ended+' · 새로 하려면 !끝말잇기');
        return answer(rule(()=>playChain(r,{id:e.user.id,name:e.user.nickname},arg,now)));
      }
      if(/^(종료|끝|그만)$/u.test(arg)){if(!dj)fail('끝말잇기 종료는 DJ만 할 수 있어요.');return answer(rule(()=>stopChain(r,now)));}
      if(arg)fail('사용법: !끝말잇기 (시작·현황) · !잇기 단어 · DJ: !끝말잇기 종료');
      if(r.wordChain)return answer(chainStatus(r,now));
      return answer(prefix+startChain(r,now,(min,max)=>this.int(min,max)));
    }
    // !뭐먹지 · !메뉴추천 [아침|점심|저녁|야식|간식] (누구나) → 메뉴 추천
    if(cmd==='뭐먹지'||cmd==='메뉴추천')return answer(rule(()=>pickMenu(r,arg,(min,max)=>this.int(min,max))));
    // ── 밸런스 게임·투표 ── 밸런스: 시작은 DJ 전용(참여는 !투표 와 동일) / 투표: 참여·결과 누구나, 시작·종료 DJ 전용
    // DJ: !밸런스 → 둘 중 하나를 고르는 질문으로 10분짜리 투표를 엽니다. (참여·결과·종료는 !투표 와 같음)
    if(cmd==='밸런스'||cmd==='밸런스게임'){
      if(arg)fail('사용법: !밸런스 (직접 보기를 정하려면 !투표 시작 보기1 | 보기2)');
      const open=r.poll?.status==='open'&&r.poll.expiresAt>now;
      if(!dj){if(open)return answer(`진행 중 ${pollText(r.poll)} · !투표 번호 로 참여하세요`);fail('밸런스 게임은 DJ가 !밸런스 로 시작해요.');}
      if(open)fail('이미 진행 중인 투표가 있어요. !투표 종료 후 다시 시작해 주세요.');
      const [a,b]=pickBalance(r,(min,max)=>this.int(min,max));
      r.poll={id:randomUUID(),status:'open',startedAt:now,expiresAt:now+BALANCE_MINUTES*60000,title:'⚖️ 밸런스 게임',options:[{text:a,votes:0},{text:b,votes:0}],votes:{}};
      this.store.log(r.id,e.user.id,'balance-game',{},now);
      return answer(`⚖️ 밸런스 게임! 둘 중 하나만 고른다면? 1. ${a} vs 2. ${b} · !투표 1 또는 !투표 2 (${BALANCE_MINUTES}분)`);
    }
    // !투표: 한 사람 1표(다른 번호로 바꿀 수 있음), 최대 5,000명, 기본 30분 뒤 만료. 예: !투표 시작 보기1 | 보기2 · !투표 2 · !투표 결과 · !투표 종료
    if(cmd==='투표'){
      const text=arg.trim(),poll=r.poll;
      if(/^시작(\s|$)/u.test(text)){
        if(!dj)fail('투표 시작은 DJ 전용입니다.');
        const options=text.slice(2).split(text.includes('|')?'|':',').map(x=>x.trim()).filter(Boolean);
        if(options.length<2||options.length>5||options.some(x=>[...x].length>30)||new Set(options).size!==options.length)fail('사용법: !투표 시작 보기1 | 보기2 | 보기3 (2~5개, 각 30자 이하, 중복 없음)');
        r.poll={id:randomUUID(),status:'open',startedAt:now,expiresAt:now+30*60000,options:options.map(x=>({text:x,votes:0})),votes:{}};
        return answer(`🗳 투표 시작! !투표 번호 로 참여하세요 (30분) · ${options.map((x,i)=>`${i+1}.${x}`).join(' · ')}`);
      }
      if(text==='종료'){
        if(!dj)fail('투표 종료는 DJ 전용입니다.');
        if(!poll||poll.status!=='open')fail('진행 중인 투표가 없습니다.');
        poll.status='closed';poll.endedAt=now;const top=Math.max(...poll.options.map(o=>o.votes)),winners=poll.options.filter(o=>o.votes===top);
        return answer(`${pollText(poll)}
${top===0?'참여한 사람이 없어요.':winners.length>1?`동점: ${winners.map(o=>o.text).join(' · ')}`:`🏆 ${winners[0].text} 선택!`}`);
      }
      if(!text||text==='결과'){
        if(!poll)fail('진행 중인 투표가 없습니다. DJ가 !투표 시작 보기1 | 보기2 로 열 수 있어요.');
        return answer(`${poll.status==='open'&&poll.expiresAt>now?'진행 중':'마감'} ${pollText(poll)}`);
      }
      if(!/^[1-9]$/.test(text))fail('사용법: !투표 번호 · !투표 결과');
      if(!poll||poll.status!=='open'||poll.expiresAt<=now)fail('진행 중인 투표가 없습니다.');
      const index=Number(text)-1;if(index>=poll.options.length)fail(`보기는 1~${poll.options.length}번입니다.`);
      const uid=String(e.user.id),before=poll.votes[uid];
      if(before===index)return answer(`이미 ${index+1}번에 투표했어요.`);
      if(before===undefined&&Object.keys(poll.votes).length>=5000)fail('투표 참여 인원이 가득 찼습니다.');
      if(before!==undefined)poll.options[before].votes--;
      poll.options[index].votes++;poll.votes[uid]=index;
      return answer(`${index+1}번 ${poll.options[index].text} ${before===undefined?'투표 완료':'로 투표를 바꿨어요'}! (현재 ${poll.options[index].votes}표)`);
    }
    // ── 재미 명령 (누구나) ── 모두 상태를 거의 저장하지 않는 가벼운 명령입니다.
    // 재미 명령(누구나): !로또(번호 6개) · !랜덤 100 · !건배(오늘 건배 횟수) · !굿나잇 · !명언
    {
      const who=u?.name||e.user?.nickname||'청취자';
      if(cmd==='로또')return answer(`🍀 ${who}님의 행운 번호: ${lottoNumbers(this.int).join(' · ')} (재미로만 봐 주세요!)`);
      if(cmd==='랜덤'){const {min,max}=rule(()=>parseRange(arg));return answer(`🎲 ${who}님, ${n(min)}~${n(max)} 중에서 ${n(this.int(min,max))}!`);}
      if(cmd==='건배'){
        const day=dates(now).day;if(r.toast?.day!==day)r.toast={day,total:0};
        r.toast.total++;return answer(`🥂 ${who}님이 건배! 오늘 건배 ${n(r.toast.total)}번 · 다 같이 짠~`);
      }
      if(cmd==='굿나잇'||cmd==='잘자')return answer(`🌙 ${who}님, ${GOODNIGHTS[this.int(0,GOODNIGHTS.length-1)]}`);
      if(cmd==='명언')return answer(`💬 ${QUOTES[this.int(0,QUOTES.length-1)]}`);
    }
    // ── 하루 고정형 운세·날짜 (누구나) ── 같은 사람·같은 날은 같은 결과 (!럭키 · !타로 · !몇시 · !날짜 · !새해 · !별명 · !위로 · !연애운 · !금전운 · !건강운 · !박수 · !커피)
    // 오늘의 럭키(!럭키) · 타로(!타로) · 몇시(!몇시): 사람과 날짜가 같으면 하루 동안 같은 재미용 결과가 나와요.
    if(cmd==='럭키'||cmd==='타로'){
      const who=u?.name||e.user?.nickname||'청취자',day=dates(now).day;
      if(cmd==='럭키'){const l=luckyToday(e.user.id,day);return answer(`🍀 ${who}님의 오늘 럭키: 색 ${l.color} · 숫자 ${n(l.number)} · 아이템 ${l.item}`);}
      const t=tarotToday(e.user.id,day);return answer(`🔮 ${who}님의 오늘의 타로: ${t.name} — ${t.text}`);
    }
    if(cmd==='몇시')return answer(`🕒 지금은 한국 시간 ${kstClock(now)}이에요.`);
    // 날짜·새해·별명·위로: 가볍게 즐기는 안내 명령이에요.
    if(cmd==='날짜')return answer(`📅 오늘은 ${kstDateLabel(now)}이에요.`);
    if(cmd==='새해'){const {days,year}=daysToNewYear(now);return answer(days===0?`🎆 새해 복 많이 받으세요! ${year}년이 밝았어요.`:`🎍 ${year}년 새해까지 D-${n(days)}!`);}
    if(cmd==='별명'){const who=u?.name||e.user?.nickname||'청취자';return answer(`🏷️ ${who}님의 오늘 별명: ${nicknameToday(e.user.id,dates(now).day)}`);}
    if(cmd==='위로')return answer(`🤍 ${COMFORTS[this.int(0,COMFORTS.length-1)]}`);
    // 연애운·금전운·건강운(하루 고정 점수) · 박수(하루 누적) · 커피(랜덤 추천)
    if(LUCK_KINDS[cmd]){const who=u?.name||e.user?.nickname||'청취자',l=luckScore(e.user.id,dates(now).day,cmd);return answer(`${LUCK_KINDS[cmd]} ${who}님의 오늘 ${cmd}: ${n(l.score)}점 — ${l.note}`);}
    if(cmd==='박수'){
      const who=u?.name||e.user?.nickname||'청취자',day=dates(now).day;if(r.clap?.day!==day)r.clap={day,total:0};
      r.clap.total++;return answer(`👏 ${who}님이 박수! 오늘 박수 ${n(r.clap.total)}번 · 짝짝짝`);
    }
    if(cmd==='커피'){const who=u?.name||e.user?.nickname||'청취자';return answer(`☕ ${who}님께 오늘의 한 잔: ${COFFEES[this.int(0,COFFEES.length-1)]}`);}
    // ── 가볍게 즐기기 3종 (fun-pack2.mjs) ── 삼행시 · 오늘의 컬러 · 마법의 소라고둥. 저장하는 상태가 없고 누구나 쓸 수 있어요.
    // !삼행시 단어(2~5글자) · !오늘의컬러(사람+날짜로 고정) · !소라고둥 질문(예/아니오에 재미로 답). 잘못된 입력은 rule() 이 채팅 답변으로 바꿔요.
    if(cmd==='삼행시')return answer(rule(()=>poemText(arg,dates(now).day)));
    if(cmd==='오늘의컬러')return answer(colorText(u?.name||e.user?.nickname||'청취자',e.user.id,dates(now).day));
    if(cmd==='소라고둥')return answer(rule(()=>conchText(arg,(lo,hi)=>this.int(lo,hi))));
    // ── 가볍게 즐기기 3종 더하기 (fun-pack3.mjs) ── 별자리 운세 · 닮은 동물 · 오늘의 속담. 저장 상태 없음, 누구나 사용.
    // !별자리 양자리|3/21 (오늘 운세 + 행운 숫자) · !닮은동물 [이름] (인자 없으면 나) · !오늘의속담 (방 전체가 같은 속담)
    if(cmd==='별자리')return answer(rule(()=>horoscopeText(arg,dates(now).day)));
    if(cmd==='닮은동물')return answer(animalText(arg||u?.name||e.user?.nickname||'청취자',dates(now).day));
    if(cmd==='오늘의속담')return answer(proverbText(dates(now).day));
    // ── 가볍게 즐기기 3종 더하기 2 (fun-pack4.mjs) ── MBTI 한마디 · 오늘의 사자성어 · 오늘의 영어 한마디. 저장 상태 없음, 누구나 사용.
    // !mbti ENFP (유형 설명, 대소문자 무관; !엠비티아이 도 같음) · !mbti (오늘의 내 유형) · !사자성어 · !영어한마디 (방 전체가 같은 것)
    if(cmd==='mbti'||cmd==='MBTI'||cmd==='엠비티아이')return answer(rule(()=>mbtiText(arg,e.user.id,dates(now).day)));
    if(cmd==='사자성어')return answer(idiomText(dates(now).day));
    if(cmd==='영어한마디')return answer(englishText(dates(now).day));
    // ── 가볍게 즐기기 3종 더하기 3 (fun-pack5.mjs) ── 혈액형 한마디 · 오늘의 우리말 · 감성 한 줄. 저장 상태 없음, 누구나 사용.
    // !혈액형 A (A·B·O·AB, 대소문자·'형' 무관) · !혈액형 (오늘의 내 혈액형) · !우리말 (방 전체가 같은 낱말) · !감성한줄 (사람+날짜별 문구)
    if(cmd==='혈액형')return answer(rule(()=>bloodText(arg,e.user.id,dates(now).day)));
    if(cmd==='우리말')return answer(wordText(dates(now).day));
    if(cmd==='감성한줄')return answer(lineText(u?.name||e.user?.nickname||'청취자',e.user.id,dates(now).day));
    // ── 가볍게 즐기기 5종 (fun-pack6.mjs) ── 오늘의 칭호 · 오늘의 도전 · 행운의 장소. 저장 상태 없음, 누구나 사용.
    // !오늘의칭호 [이름] (이름+날짜별 칭호, 이름 없으면 나) · !오늘의도전 (방 전체가 같은 도전) · !행운의장소 (사람+날짜별 장소)
    if(cmd==='오늘의칭호')return answer(titleText(arg||u?.name||e.user?.nickname||'청취자',dates(now).day));
    if(cmd==='오늘의도전')return answer(challengeText(dates(now).day));
    if(cmd==='행운의장소')return answer(placeText(u?.name||e.user?.nickname||'청취자',e.user.id,dates(now).day));
    // ── 가볍게 즐기기 6종 (fun-pack7.mjs) ── 오늘의 운동 · 오늘의 간식 · 오늘의 노래 분위기. 저장 상태 없음, 누구나 사용.
    // !오늘의운동 (방 전체가 같은 운동) · !오늘의간식 [이름] (이름+날짜별, 이름 없으면 나) · !오늘의노래분위기 (사람+날짜별 신청곡 힌트)
    if(cmd==='오늘의운동')return answer(workoutText(dates(now).day));
    if(cmd==='오늘의간식')return answer(snackText(arg||u?.name||e.user?.nickname||'청취자',dates(now).day));
    if(cmd==='오늘의노래분위기')return answer(moodText(u?.name||e.user?.nickname||'청취자',e.user.id,dates(now).day));
    // ── 가볍게 즐기기 7종 (fun-pack8.mjs) ── 오늘의 영화 장르 · 오늘의 취미 · 꿈 풀이. 저장 상태 없음, 누구나 사용.
    // !오늘의영화 [이름] (이름+날짜별 장르, 이름 없으면 나) · !오늘의취미 (방 전체가 같은 취미) · !꿈풀이 [소재] (소재 풀이, 없으면 오늘의 내 꿈)
    if(cmd==='오늘의영화')return answer(genreText(arg||u?.name||e.user?.nickname||'청취자',dates(now).day));
    if(cmd==='오늘의취미')return answer(hobbyText(dates(now).day));
    if(cmd==='꿈풀이')return answer(dreamText(arg,e.user.id,dates(now).day));
    // ── 가볍게 즐기기 8종 (fun-pack9.mjs) ── 이름 풀이 · 하루 점수 · 오늘의 색 조합. 저장 상태 없음, 누구나 사용.
    // 공통 규칙: 이름(arg)을 쓰면 그 이름으로, 안 쓰면 명령을 친 사람 이름(프로필 이름 → 채팅 닉네임 → '청취자' 순)으로 계산해요.
    // !이름풀이 [이름] : 이름만으로 정해지는 성격 한마디(날짜 무관, 같은 이름은 항상 같은 풀이)
    if(cmd==='이름풀이')return answer(nameText(arg||u?.name||e.user?.nickname||'청취자'));
    // !하루점수 [이름] : 이름+날짜(dates(now).day)로 정해지는 60~100점. 하루가 바뀌면 점수도 새로 정해져요.
    if(cmd==='하루점수')return answer(dayScoreText(arg||u?.name||e.user?.nickname||'청취자',dates(now).day));
    // !오늘의색조합 : 날짜만으로 정해져서 방 전체가 같은 색 조합과 코디 팁을 봐요.
    if(cmd==='오늘의색조합')return answer(colorSetText(dates(now).day));
    // ── 가볍게 즐기기 카탈로그 (fun-catalog.mjs) ── 표(데이터)로 정의한 100개 이상의 가벼운 놀이 명령. 저장 상태 없음, 누구나 사용.
    // 항목의 scope 에 따라 날짜(방 전체)/사람+날짜/이름+날짜로 결과가 정해집니다. 문구를 늘리려면 fun-catalog-data-*.mjs 에 항목만 추가하세요.
    const funEntry=FUN_CATALOG.get(cmd);
    if(funEntry)return answer(catalogText(funEntry,{arg,me:u?.name||e.user?.nickname||'청취자',userId:e.user.id,day:dates(now).day}));
    // ── 같이 놀기 3종 (fun-pack.mjs) ── 마니또 · 릴레이 소설 · 이모지 퀴즈. 프로필이 없어도 쓸 수 있고, 규칙 위반은 rule() 이 채팅 답변으로 바꿔 줍니다.
    // !마니또: 오늘 하루 나만 아는 비밀 친구와 가벼운 미션(같은 날은 같은 짝). 후보는 최근 2시간 안에 채팅한 사람.
    if(cmd==='마니또'){
      const who=u?.name||e.user?.nickname||'청취자';
      const pick=pickManitto(r,{id:e.user.id,name:who},now,dates(now).day,(a,b)=>this.int(a,b));
      return answer(manittoText(who,pick));
    }
    // !릴레이: 한 사람이 한 문장씩 이어 쓰는 이야기. DJ: 시작 제시어 / 끝 · 누구나: 문장 · 결과(또는 인자 없음)
    if(cmd==='릴레이'){
      const sub=bits[0]||'';
      if(sub==='시작'){
        if(!dj)fail('릴레이는 DJ만 시작할 수 있어요. 시작되면 !릴레이 문장 으로 이어 쓰세요.');
        rule(()=>relayStart(r,bits.slice(1).join(' '),now));this.store.log(r.id,e.user.id,'relay-start',{title:r.relay.title},now);
        return answer(relayText(r,now));
      }
      if(sub==='끝'){
        if(!dj)fail('릴레이 마무리는 DJ만 할 수 있어요.');
        const text=rule(()=>relayFinish(r,now));this.store.log(r.id,e.user.id,'relay-end',{},now);
        return answer(text);
      }
      if(!sub||sub==='결과')return answer(relayText(r,now));
      const who=u?.name||e.user?.nickname||'청취자';
      const added=rule(()=>relayAdd(r,{id:e.user.id,name:who},arg,now));
      // 문장 수가 가득 차면 자동으로 완성 문구를 보내고 상태를 닫습니다.
      if(added.done){const text=relayText(r,now,{done:true});delete r.relay;return answer(text);}
      return answer(relayText(r,now));
    }
    // !이모지퀴즈: DJ가 시작하면 누구나 !이모지퀴즈 단어 로 맞힙니다. 인자 없이 치면 지금 문제 다시 보기. 10분 지나면 자동 종료.
    if(cmd==='이모지퀴즈'){
      const sub=bits[0]||'';
      if(sub==='시작'){
        if(!dj)fail('이모지 퀴즈는 DJ만 낼 수 있어요. 문제가 나오면 !이모지퀴즈 단어 로 맞혀 보세요.');
        const q=emojiStart(r,now,(a,b)=>this.int(a,b));this.store.log(r.id,e.user.id,'emoji-quiz',{index:r.emojiQuiz.index},now);
        return answer(emojiQuestionText(r.emojiQuiz));
      }
      if(sub==='포기'){
        if(!dj)fail('문제 닫기는 DJ만 할 수 있어요.');
        return answer(rule(()=>emojiGiveUp(r,now)));
      }
      const q=emojiActive(r,now);
      if(!sub){return answer(q?emojiQuestionText(q):'🧩 진행 중인 이모지 퀴즈가 없어요. DJ가 !이모지퀴즈 시작 으로 낼 수 있어요.');}
      if(sub==='힌트'){if(!q)fail('진행 중인 이모지 퀴즈가 없어요.');return answer(emojiHint(q));}
      const who=u?.name||e.user?.nickname||'청취자';
      const result=rule(()=>emojiGuess(r,arg,now));
      if(result.correct)return answer(`🎉 ${who}님 정답! "${result.answer}" 맞아요! 다음 문제는 DJ가 !이모지퀴즈 시작`);
      return answer(`🤔 아쉬워요, "${arg.slice(0,20)}"는 아니에요. 힌트: !이모지퀴즈 힌트`);
    }
    // ── 청취자 상호작용 (누구나) ── !궁합 닉네임 · !기분 신남 · !추천곡 · !인기곡 · !신청왕 · !하이파이브 닉네임 · !축하 닉네임 [말]
    // 궁합(!궁합 바다): 나와 상대 이름, 그리고 오늘 날짜로 정해지는 재미용 점수예요. 하루 동안은 같은 값입니다.
    if(cmd==='궁합'){
      const who=u?.name||e.user?.nickname||'청취자',target=rule(()=>cleanTarget(bits[0]));
      if(target===who)fail('스스로와의 궁합은 100점이에요! 😄 다른 분의 닉네임을 적어 주세요.');
      const score=compatibility(who,target,dates(now).day);
      return answer(`💘 ${who}님과 ${target}님의 오늘 궁합은 ${n(score)}점! ${compatLabel(score)}`);
    }
    // 오늘의 기분(!기분 신남 / !기분): 하루 단위로 청취자들의 기분을 모아서 보여 줘요.
    if(cmd==='기분'){
      const day=dates(now).day;if(r.mood?.day!==day)r.mood={day,votes:{}};
      if(bits.length){
        const mood=bits[0];if(!MOODS.includes(mood))fail(`기분은 ${MOODS.join(' · ')} 중에서 골라 주세요. 예: !기분 신남`);
        r.mood.votes[String(e.user.id)]=mood;
      }
      const tally=moodTally(r.mood.votes),total=Object.keys(r.mood.votes).length;
      if(!total)return answer('🙂 오늘 기분을 남긴 분이 아직 없어요. !기분 신남 처럼 남겨 보세요!');
      return answer(`${bits.length?`${moodIcon(bits[0])} 기분 기록 완료! `:''}오늘의 기분 (${n(total)}명): ${tally.map(x=>`${moodIcon(x.mood)}${x.mood} ${n(x.count)}`).join(' · ')}`);
    }
    // 추천곡(!추천곡): 최근 재생한 곡 중에서 하나를 골라 다시 들려 드릴 만한 곡으로 추천해요.
    if(cmd==='추천곡'){
      const titles=[...new Set((r.songHistory||[]).map(s=>String(s?.title||'').trim()).filter(Boolean))];
      if(!titles.length)return answer('🎵 아직 추천할 곡이 없어요. 신청곡이 재생되면 그 곡들 중에서 골라 드릴게요!');
      return answer(`🎵 오늘의 추천곡: ${titles[this.int(0,titles.length-1)].slice(0,40)}`);
    }
    // 신청곡 기록 통계: !인기곡(많이 불린 곡 TOP 5) · !신청왕(신청을 많이 한 청취자 TOP 3) — 최근 재생을 마친 곡(최대 100곡) 기준
    if(cmd==='인기곡'||cmd==='신청왕'){
      const hist=r.songHistory||[];
      if(!hist.length)return answer('🎵 아직 재생을 마친 곡이 없어요. !신청곡 으로 첫 곡을 신청해 보세요!');
      if(cmd==='인기곡')return answer(`🔥 인기 신청곡 TOP ${Math.min(5,popularSongs(hist).length)}: ${popularSongs(hist).map((x,i)=>`${i+1}. ${x.title.slice(0,30)}${x.count>1?` ×${x.count}`:''}`).join(' · ')} (최근 ${hist.length}곡 기준)`);
      const medal=['🥇','🥈','🥉'];
      return answer(`🎤 신청왕: ${topRequesters(hist).map((x,i)=>`${medal[i]} ${x.name} ${x.count}곡`).join(' · ')} (최근 ${hist.length}곡 기준)`);
    }
    // 청취자끼리 인사: !하이파이브 바다 · !축하 바다 [말] — 이름만 불러 줍니다(멘션·링크 없음)
    if(cmd==='하이파이브'||cmd==='축하'){
      const who=u?.name||e.user?.nickname||'청취자';
      const target=rule(()=>cleanTarget(bits[0]));
      if(target===who)fail(cmd==='축하'?'스스로를 축하하는 것도 좋지만, 다른 분의 닉네임을 적어 주세요!':'혼자서는 하이파이브가 어려워요. 다른 분의 닉네임을 적어 주세요!');
      if(cmd==='하이파이브')return answer(`🙌 ${who}님과 ${target}님이 하이파이브! 짝~`);
      const note=bits.slice(1).join(' ').replace(/\s+/gu,' ').trim();
      if([...note].length>40)fail('축하 말은 40자 이내로 적어 주세요.');
      return answer(`🎉 ${who}님이 ${target}님을 축하해요!${note?` "${note}"`:''} 다 같이 짝짝짝!`);
    }
    // ── 초성 퀴즈 ── 누구나: !초성 · !초성 정답 · !초성순위 · !초성목록 / DJ 전용: !초성 포기 · !초성등록 단어 힌트 · !초성삭제 단어
    // 초성 퀴즈(!초성 · !초성 정답 · !초성 힌트 · !초성 포기[DJ] · !초성순위)
    if(cmd==='초성'||cmd==='초성순위'){
      if(cmd==='초성순위')return answer(chosungBoard(r));
      const timedOut=finishIdleChosung(r,now),prefix=timedOut?timedOut+' · ':'';
      if(!arg)return answer(prefix+startChosung(r,now,(a,b)=>this.int(a,b)));
      if(timedOut)fail(timedOut+' · 새로 하려면 !초성');
      if(arg==='포기'||arg==='종료'){if(!dj)fail('초성 퀴즈 종료는 DJ만 할 수 있어요.');return answer(rule(()=>giveUpChosung(r,now)));}
      return answer(rule(()=>answerChosung(r,{id:e.user.id,name:e.user.nickname||u?.name},arg,now)));
    }
    if(cmd==='초성목록')return answer(listChosungWords(r));
    if(cmd==='초성등록'||cmd==='초성삭제'){
      if(!dj)fail('방 전용 초성 문제는 DJ만 관리할 수 있어요.');
      const text=cmd==='초성등록'?rule(()=>addChosungWord(r,bits[0],bits.slice(1).join(' '))):rule(()=>removeChosungWord(r,bits[0]));
      r.settingsRevision=(r.settingsRevision||0)+1;this.store.log(r.id,e.user.id,'chosung-words',{cmd},now);return answer(text);
    }
    // !끝말순위 (누구나)
    if(cmd==='끝말순위')return answer(chainBoard(r));
    // ── DJ 운영 도구 (DJ 전용) ── !도배기록 · !도배해제 닉네임|전체 · !지난방송 [번호]
    // DJ 전용: !도배기록(최근 도배 제한) · !도배해제 닉네임(또는 전체) · !지난방송 [번호](방송이 끝날 때 남긴 요약)
    if(cmd==='도배기록'||cmd==='도배해제'||cmd==='지난방송'){
      if(!dj)fail('DJ 전용 명령어입니다.');
      if(cmd==='지난방송'){
        const logs=r.broadcastLogs||[];
        if(!logs.length)return answer('아직 저장된 지난 방송 요약이 없어요. 방송이 끝나면 자동으로 남아요.');
        if(arg){const i=Number(arg)-1;if(!Number.isInteger(i)||!logs[i])fail(`사용법: !지난방송 번호 (1~${logs.length})`);return answer(logs[i].text);}
        return answer(`📚 지난 방송 ${logs.length}개 · 자세히는 !지난방송 번호 | ${logs.slice(0,3).map(broadcastLogLine).join(' | ')}`.slice(0,200));
      }
      if(cmd==='도배기록'){
        const log=r.spamLog||[];
        return answer(log.length?`🛡️ 최근 도배 제한 ${log.length}건 | ${log.slice(0,4).map(x=>`${x.name} ${kstStamp(x.at)} (${x.reason})`).join(' | ')} | 풀기: !도배해제 닉네임`.slice(0,200):'최근 도배로 제한된 청취자가 없어요.');
      }
      if(!arg)fail('사용법: !도배해제 닉네임 (모두 풀려면 !도배해제 전체)');
      if(arg==='전체'){this.spam.clear(r.id);this.store.log(r.id,e.user.id,'spam-release',{all:true},now);return answer('🛡️ 도배 제한을 모두 풀었어요.');}
      const hit=(r.spamLog||[]).find(x=>x.name===arg||x.name.toLowerCase()===arg.toLowerCase());
      if(!hit)fail('도배 제한 기록에서 그 닉네임을 찾지 못했어요. !도배기록 으로 확인해 주세요.');
      const released=this.spam.release(r.id,hit.id);this.store.log(r.id,e.user.id,'spam-release',{user:hit.id},now);
      return answer(released?`🛡️ ${hit.name}님의 도배 제한을 풀었어요.`:`${hit.name}님은 지금 제한 중이 아니에요.`);
    }
    // ── 귀여운 말투 (DJ 전용) ──
    // 명령어 사용 현황 (DJ 전용): !사용현황 = 최근 7일 인기 명령 TOP5와 안 쓰인 기능 / !신규안내 켜기·끄기·상태 = 처음 온 청취자에게 !시작 안내를 한 번 자동 발송(기본 꺼짐)
    if(cmd==='사용현황'||cmd==='신규안내'){
      if(!dj)fail('DJ 전용 명령어입니다.');
      if(cmd==='사용현황')return answer(hasFeature(r,'usage',now)?usageText(r,now):lockedText('usage'));
      if(arg==='켜기'&&!hasFeature(r,'newcomer',now))return answer(lockedText('newcomer'));
      if(arg==='켜기'||arg==='끄기'){r.newcomerGuide=arg==='켜기';r.settingsRevision=(r.settingsRevision||0)+1;this.store.log(r.id,e.user.id,'newcomer-guide',{on:r.newcomerGuide},now);}
      else if(arg&&arg!=='상태')fail('사용법: !신규안내 켜기 · 끄기 · 상태');
      return answer(r.newcomerGuide?'신규 청취자 안내가 켜져 있어요. 처음 채팅한 분께 !시작 안내를 한 번만 보내요. 끄려면 !신규안내 끄기':'신규 청취자 안내가 꺼져 있어요. 켜면 처음 채팅한 분께 !시작 안내를 한 번만 보내요 (봇 말수가 조금 늘어요). 켜려면 !신규안내 켜기');
    }
    // 봇 말수 관리 (DJ 전용): !봇통계 = 최근 1시간·24시간 발언 수 / !봇상한 N = 시간당 상한(5~500, 선택적 발언만 멈춤) · 끄기 · 상태
    if(cmd==='봇통계'||cmd==='봇상한'){
      if(!dj)fail('DJ 전용 명령어입니다.');
      if(cmd==='봇통계')return answer(statsText(botStats(this.store.db,r.id,now),Number(r.botCap)||0));
      const cap=Number(r.botCap)||0;
      if(arg==='추천'&&!hasFeature(r,'capAdvice',now))return answer(lockedText('capAdvice'));
      if(arg==='추천')return answer(recommendText(recommendCap(this.store.db,r.id,now)));
      if(!arg||arg==='상태')return answer(cap>0?`봇 발언 상한: 시간당 ${cap}개 (최근 1시간 ${sentLastHour(this.store.db,r.id,now)}개). 넘으면 먼저 말 걸기·끼어들기만 쉬고 명령어 답은 계속해요. 끄려면 !봇상한 끄기`:'봇 발언 상한이 없어요. 정하려면 !봇상한 20 (한 시간에 20개까지) · 지금 말수는 !봇통계');
      if(['끄기','없음','해제','off'].includes(arg.toLowerCase())){r.botCap=0;r.settingsRevision=(r.settingsRevision||0)+1;this.store.log(r.id,e.user.id,'bot-cap',{cap:0},now);return answer('봇 발언 상한을 껐어요.');}
      const n=Number(arg.replace(/개$/u,''));
      if(!Number.isInteger(n)||n<BOT_CAP_MIN||n>BOT_CAP_MAX)fail(`사용법: !봇상한 ${BOT_CAP_MIN}~${BOT_CAP_MAX} 사이 숫자 (예: !봇상한 20) · 추천: !봇상한 추천 · 끄기: !봇상한 끄기`);
      r.botCap=n;r.settingsRevision=(r.settingsRevision||0)+1;this.store.log(r.id,e.user.id,'bot-cap',{cap:n},now);
      return answer(`봇 발언 상한을 시간당 ${n}개로 정했어요. 넘으면 먼저 말 걸기·끼어들기만 쉬고, 명령어 답과 봇을 부른 말에는 계속 답해요.`);
    }
    // 요금제 확인 (DJ 전용): !플랜 = 지금 플랜·만료일·프로 전용 기능 목록. 플랜 부여는 운영자 API(server.mjs POST /api/operator/plan)로만 합니다.
    if(cmd==='플랜'){
      if(!dj)fail('DJ 전용 명령어입니다.');
      if(arg==='체험'){
        const why=trialBlock(r,now);if(why)fail(why);
        const granted=startTrial(r,now);r.settingsRevision=(r.settingsRevision||0)+1;
        this.store.log(r.id,e.user.id,'plan-trial',{until:granted.until},now);
        return answer(`🎁 프로 ${TRIAL_DAYS}일 무료 체험을 시작했어요! 끝나면 자동으로 무료로 돌아가요. 확인: !플랜`);
      }
      return answer(planText(r,now));
    }
    // 설정 이력·되돌리기 (DJ 전용): !설정이력 = 최근 백업 목록 / !설정되돌리기 = 가장 최근 백업(마지막 변경 직전)으로 복원 미리보기, "확인"을 붙여야 실제 복원.
    // 복원 전 현재 설정도 '되돌리기 직전'으로 백업하므로 한 번 더 치면 다시 앞으로 돌아갈 수 있습니다. 청취자 잔액·EXP 는 건드리지 않고 방송 설정만 바뀝니다.
    if(cmd==='설정이력'||cmd==='설정되돌리기'){
      if(!dj)fail('DJ 전용 명령어입니다.');
      // 이 방의 설정 백업 중 최신 5개(time 내림차순)를 읽습니다. rows[0]이 가장 최근(= 마지막 변경 직전) 백업이며, data 는 설정 JSON 문자열입니다.
      const rows=this.store.db.prepare('SELECT data,reason,time FROM backups WHERE room=? ORDER BY time DESC LIMIT 5').all(r.id);
      if(cmd==='설정이력')return answer(historyText(rows));
      if(!hasFeature(r,'undo',now))return answer(lockedText('undo'));
      if(!rows.length)return answer('되돌릴 백업이 아직 없어요.');
      const target=validateSettings(JSON.parse(rows[0].data));
      if(arg!=='확인')return answer(`↩️ "${backupLabel(rows[0].reason)}" 시점으로 되돌리면: ${diffMessage(s,target).replace('복원하면 이렇게 바뀌어요: ','')} — 진행: !설정되돌리기 확인`.slice(0,200));
      this.store.backup(r.id,'되돌리기 직전');
      r.settings=target;this.syncBuffs(r,now);r.settingsRevision=(r.settingsRevision||0)+1;
      this.store.log(r.id,e.user.id,'settings-undo',{reason:rows[0].reason},now);
      return answer(`↩️ "${backupLabel(rows[0].reason)}" 시점의 설정으로 되돌렸어요. 다시 앞으로 가려면 !설정되돌리기 확인`);
    }
    // 귀여운 말투(!귀염 켜기·끄기·상태): 봇이 보내는 답을 해요체·'~'·이모티콘으로 다듬고, 먼저 말 걸 때는 애교를 더해요. (DJ 전용, 기본 켜짐)
    // !소스 (누구나): 봇 소스코드가 공개된 GitHub 주소를 알려 줍니다. 웹으로 방송 화면에 띄우는 페이지는 봇 주소 뒤에 /source 를 붙이면 열려요(읽기 전용).
    if(cmd==='소스')return answer('봇 소스코드는 누구나 볼 수 있어요 💻 https://github.com/mycom0216/radio-mate-bot (웹 뷰어는 봇 주소 뒤에 /source)');
    // ── 사람처럼 말하기 (human-touch.mjs) ──
    // !사람처럼 켜기|끄기|상태 (DJ 전용): 자연스러운 대화 답에 "타자 치는 시간 지연 + 긴 말 두 줄 나누기"를 쓸지. 기본 켜짐(r.humanOff 없음).
    if(cmd==='사람처럼'){
      if(!dj)fail('DJ 전용 명령어입니다.');
      if(arg==='켜기'||arg==='끄기'){r.humanOff=arg==='끄기';r.settingsRevision=(r.settingsRevision||0)+1;this.store.log(r.id,e.user.id,'human-pace',{on:!r.humanOff},now);}
      else if(arg&&arg!=='상태')fail('사용법: !사람처럼 켜기 · 끄기 · 상태');
      return answer(r.humanOff?'사람처럼 말하기(대답 전 잠깐 뜸 들이기·두 줄로 나눠 말하기)가 꺼져 있어요. 켜려면 !사람처럼 켜기':'사람처럼 말하기가 켜져 있어요~ 대화 답은 타자 치듯 잠깐 뜸을 들이고, 긴 말은 두 줄로 나눠 말해요. 끄려면 !사람처럼 끄기');
    }
    // !내기억 (누구나): 봇이 내가 최근에 한 말에서 기억해 둔 것을 보여 줍니다(6시간·메모리 전용). !내기억지우기 로 내가 직접 지울 수 있어요.
    if(cmd==='내기억'){const memo=this.notes.summary(r.id,e.user.id,now);return answer(memo?`제가 기억하고 있는 건: ${memo} (6시간 뒤 자동으로 잊어요 · 지우려면 !내기억지우기)`:'아직 기억해 둔 게 없어요. 대화하다가 "나는 치킨 좋아해"처럼 말해 주면 잠깐 기억할게요 ♡');}
    // !내기억지우기 (누구나): 내 기억을 모두 지웁니다.
    if(cmd==='내기억지우기'){const n=this.notes.forget(r.id,e.user.id);return answer(n?`기억해 둔 ${n}가지를 모두 지웠어요 ♡`:'지울 기억이 없어요. 아무것도 기억하고 있지 않아요 ㅎㅎ');}
    if(cmd==='귀염'){
      if(!dj)fail('DJ 전용 명령어입니다.');
      if(arg==='켜기'||arg==='끄기'){r.cuteOff=arg==='끄기';r.settingsRevision=(r.settingsRevision||0)+1;this.store.log(r.id,e.user.id,'cute-tone',{on:!r.cuteOff},now);}
      else if(CUTE_LEVELS.includes(arg)){r.cuteOff=false;r.cuteLevel=arg;r.settingsRevision=(r.settingsRevision||0)+1;this.store.log(r.id,e.user.id,'cute-tone',{on:true,level:arg},now);}
      else if(arg&&arg!=='상태')fail('사용법: !귀염 켜기 · 끄기 · 약하게 · 보통 · 강하게 · 최강 · 상태');
      return answer(r.cuteOff?'귀여운 말투가 꺼져 있어요. 켜려면 !귀염 켜기':`귀여운 말투가 켜져 있어요~ (${r.cuteLevel||'보통'}) 세기는 !귀염 약하게·보통·강하게·최강, 끄려면 !귀염 끄기`);
    }
    // 봇 말씨 (DJ 전용): !말씨 존댓말|반말|반항|섞기|상태, 줄여서 !반말 · !존댓말 · !반항 도 같은 뜻. 기본은 존댓말(r.speechStyle 없음).
    // 실제 말끝 변환은 outbox.mjs → speech-style.mjs 가 보내기 직전에 합니다. (귀여운 말투 !귀염 과 함께 쓸 수 있음)
    if(cmd==='말씨'||cmd==='반말'||cmd==='존댓말'||cmd==='반항'||cmd==='친해지기'){
      if(!dj)fail('DJ 전용 명령어입니다.');
      const wanted=cmd==='말씨'?arg:cmd;
      if(wanted==='미리보기')return answer(styleSampleText());
      if(wanted&&wanted!=='상태'){
        if(!STYLES.includes(wanted))fail('사용법: !말씨 존댓말 · 반말 · 반항 · 섞기 · 친해지기 · 상태 · 미리보기');
        applyStyle(r,wanted,now);
        r.settingsRevision=(r.settingsRevision||0)+1;this.store.log(r.id,e.user.id,'speech-style',{style:wanted},now);
      }
      return answer(styleStatusText(r.speechStyle,{now,since:r.speechSince||0}));
    }
    // ── 점검·마무리 (DJ 전용) ──
    // DJ 전용 점검·설정: !봇점검(연결·전송 상태 한눈에) · !도배방지 켜기/끄기/상태 · !마무리(방송 마무리 인사)
    if(cmd==='봇점검'||cmd==='도배방지'||cmd==='마무리'){
      if(!dj)fail('DJ 전용 명령어입니다.');
      if(cmd==='마무리'){if(arg)fail('사용법: !마무리');r.closingAt=now;return answer(this.closingText(r,now));}
      if(cmd==='도배방지'){
        if(arg==='끄기'||arg==='켜기'){r.spamOff=arg==='끄기';if(r.spamOff)this.spam.clear(r.id);r.settingsRevision=(r.settingsRevision||0)+1;this.store.log(r.id,e.user.id,'spam-guard',{on:!r.spamOff},now);}
        else if(arg&&arg!=='상태')fail('사용법: !도배방지 켜기 · 끄기 · 상태');
        return answer(`🛡️ 도배 방지 ${r.spamOff?'꺼짐':'켜짐'} · 같은 말 ${SPAM_SAME_COUNT}번 또는 ${SPAM_BURST_COUNT}번 연속이면 ${SPAM_MUTE_MS/60000}분 동안 응답 중지 · 지금 제한 중 ${this.spam.mutedCount(r.id,now)}명`);
      }
      if(arg)fail('사용법: !봇점검');
      // 최근 30분(1800000ms) 동안 쌓인 전송 대기열을 상태(pending/sending/failed/uncertain/expired)별로 센 뒤,
      // waiting(아직 못 보낸 수)·failed(실패·불확실·만료 수)를 계산합니다. 대기 5건 이상이거나 가장 오래된 대기가 60초 넘으면 '밀리는 중(backlog)'으로 봅니다.
      const counts={};for(const row of this.store.db.prepare('SELECT status,COUNT(*) c FROM outbox WHERE room=? AND created>? GROUP BY status').all(r.id,now-1800000))counts[row.status]=row.c;
      const waiting=(counts.pending||0)+(counts.sending||0),failed=(counts.failed||0)+(counts.uncertain||0)+(counts.expired||0);
      const oldest=this.store.db.prepare("SELECT MIN(created) c FROM outbox WHERE room=? AND status='pending'").get(r.id)?.c,backlog=waiting>=5||(oldest&&now-oldest>60000);
      const last=r.lastResponse?`${djElapsed(now-r.lastResponse)} 전`:'기록 없음';
      return answer(`🩺 봇 점검: 방송 ${r.live?'연결됨':'연결 안 됨'} · 봇 ${s.botOff?'꺼짐':'켜짐'}${s.quiet?' · 조용 모드':''} · 전송 대기 ${waiting}건${backlog?' ⚠ 답이 밀리고 있어요':''} · 최근 30분 실패 ${failed}건 · 마지막 응답 ${last} · 도배 방지 ${r.spamOff?'꺼짐':'켜짐'}${failed?' ⚠ 전송 기록을 확인하세요':''}`.slice(0,200));
    }
    // ── 출석 현황 (누구나) ──
    // 출석 현황(!출석현황): 오늘 출석한 청취자 수와 가장 길게 이어 간 연속 출석을 보여 줘요. (누구나)
    if(cmd==='출석현황'){
      const day=dates(now).day,all=Object.values(r.users||{}),today=all.filter(x=>x.attendance===day);
      if(!today.length)return answer('📋 오늘은 아직 출석한 청취자가 없어요. !출석 으로 첫 출석의 주인공이 되어 보세요!');
      const best=today.map(x=>({name:x.name,streak:attendanceStreak(x,now)})).sort((a,b)=>b.streak-a.streak||a.name.localeCompare(b.name))[0];
      return answer(`📋 오늘 출석 ${n(today.length)}명${best.streak>1?` · 최장 연속 출석 ${best.name}님 ${n(best.streak)}일`:''}${u&&u.attendance!==day?' · !출석 으로 나도 출석해요!':''}`);
    }
    // ── 안내 카드 ── 조회: 누구나 !규칙 · !소개 · !링크 / 설정·삭제: DJ 전용 !규칙 설정 내용 · !규칙 지우기
    // DJ 안내 카드(!규칙 · !소개 · !링크): DJ가 '!규칙 설정 욕설 금지, 서로 존중해요' 처럼 정해 두면 누구나 볼 수 있어요. (150자)
    if(Object.hasOwn(INFO_CARDS,cmd)){
      const cards=r.infoCards??={},title=INFO_CARDS[cmd];
      if(!bits.length){
        const card=cards[cmd];
        if(!card?.text)return answer(dj?`${title}: 비어 있어요. !${cmd} 설정 내용 으로 적어 주세요.`:`${title}: 아직 DJ가 적어 두지 않았어요.`);
        return answer(`${title}: ${card.text}`);
      }
      if(!dj)fail(`${title}: DJ만 바꿀 수 있어요. !${cmd} 로 볼 수 있어요.`);
      if(['지우기','삭제','초기화'].includes(bits[0])&&bits.length===1){delete cards[cmd];return answer(`${title} 삭제 완료!`);}
      if(!['설정','등록','수정'].includes(bits[0])||bits.length<2)fail(`사용법: !${cmd} 설정 내용 / !${cmd} 지우기`);
      const text=rule(()=>cleanInfo(bits.slice(1).join(' ')));
      cards[cmd]={text,time:now};
      this.store.log(r.id,e.user.id,'info-card',{card:cmd,length:[...text].length},now);
      return answer(`${title} 저장 완료! 청취자는 !${cmd} 로 볼 수 있어요.`);
    }
    // ── 디데이 ── 조회: 누구나 / 설정·삭제: DJ 전용
    // 디데이(!디데이): 기념일·정규 방송 등 날짜까지 남은 날. DJ가 '!디데이 설정 2027-01-01 새해' / '!디데이 삭제 1' (최대 5개)
    if(cmd==='디데이'){
      const list=r.ddays??=[];
      if(bits[0]==='설정'||bits[0]==='추가'){
        if(!dj)fail('디데이 설정은 DJ만 할 수 있어요. 날짜는 !디데이 로 볼 수 있어요.');
        const day=parseDday(bits[1],now),name=bits.slice(2).join(' ').trim();
        if(!day||!name)fail('사용법: !디데이 설정 2027-01-01 새해 (또는 !디데이 설정 12-25 크리스마스)');
        if([...name].length>DDAY_NAME_MAX)fail(`이름은 ${DDAY_NAME_MAX}자 이내로 적어 주세요.`);
        const at=list.findIndex(x=>x.name===name);
        if(at<0&&list.length>=DDAY_MAX)fail(`디데이는 최대 ${DDAY_MAX}개예요. !디데이 삭제 번호 로 정리해 주세요.`);
        if(at>=0)list[at]={name,day};else list.push({name,day});
        list.sort((a,b)=>a.day.localeCompare(b.day));
        this.store.log(r.id,e.user.id,'dday',{action:'set',day},now);
        return answer(`📅 ${name} ${ddayLabel(day,now)} (${day}) 으로 저장했어요!`);
      }
      if(bits[0]==='삭제'||bits[0]==='지우기'){
        if(!dj)fail('디데이 삭제는 DJ만 할 수 있어요.');
        const key=bits.slice(1).join(' ').trim();
        const at=/^[1-9]\d*$/u.test(key)?Number(key)-1:list.findIndex(x=>x.name===key);
        if(!list[at])fail('지울 디데이를 못 찾았어요. !디데이 로 번호를 확인해 주세요.');
        const [gone]=list.splice(at,1);return answer(`📅 ${gone.name} 디데이를 지웠어요.`);
      }
      if(bits.length)fail('사용법: !디데이 · DJ: !디데이 설정 2027-01-01 새해 / !디데이 삭제 1');
      return answer(list.length?chatPage('📅 디데이',ddayLines(list,now),arg,cmd,''):(dj?'등록된 디데이가 없어요. !디데이 설정 2027-01-01 새해 처럼 정해 보세요.':'아직 DJ가 디데이를 정하지 않았어요.'));
    }
    // ── 선택·응원 (누구나) ── !골라줘 · !동전 · !응원
    // 골라줘(!골라줘 치킨 피자 족발) · 동전(!동전): 누구나, 결정 못 할 때 봇이 대신 골라 줘요
    if(cmd==='골라줘'){
      const picks=rule(()=>parsePicks(arg));
      return answer(`🎯 ${u?.name||e.user.nickname||'청취자'}님, 저는 "${picks[this.int(0,picks.length-1)]}" 추천해요! (${picks.length}개 중)`);
    }
    if(cmd==='동전')return answer(`🪙 ${u?.name||e.user.nickname||'청취자'}님의 동전 던지기 결과: ${this.int(0,1)?'앞면':'뒷면'}!`);
    // 응원(!응원): 청취자가 DJ를 응원하면 오늘 응원 횟수를 세어 알려 줘요 (한국 시간 하루 기준)
    if(cmd==='응원'){
      const day=dates(now).day;
      if(r.cheer?.day!==day)r.cheer={day,total:0,by:{}};
      const c=r.cheer,id=String(e.user?.id||'');
      c.total++;if(id&&(c.by[id]||Object.keys(c.by).length<500))c.by[id]=(c.by[id]||0)+1;
      return answer(`💪 ${u?.name||e.user.nickname||'청취자'}님이 DJ를 응원해요! 오늘 응원 ${n(c.total)}번${id&&c.by[id]>1?` (내 응원 ${n(c.by[id])}번)`:''}`);
    }
    // ── 신청곡 접수 ── 조회 누구나 / 켜기·끄기 DJ 전용: !신청접수 on · !신청접수 off
    // 신청곡 접수 켜기·끄기(!신청접수 on/off): 관리 화면의 '신청곡 받기' 스위치를 채팅으로 바꿉니다.
    if(cmd==='신청접수'){
      if(!arg)return answer(`🎵 신청곡 접수는 지금 ${s.requests?'열려 있어요':'닫혀 있어요'}.${dj?' (!신청접수 on / off)':''}`);
      if(!dj)fail('신청곡 접수는 DJ만 바꿀 수 있어요.');
      if(!['on','off'].includes(arg))fail('사용법: !신청접수 on / off');
      s.requests=arg==='on';r.settingsRevision=(r.settingsRevision||0)+1;
      this.store.log(r.id,e.user.id,'requests-toggle',{on:s.requests},now);
      return answer(s.requests?'🎵 신청곡 접수를 열었어요! !신청곡 가수 - 제목':'🎵 신청곡 접수를 닫았어요. 다시 받으려면 !신청접수 on');
    }
    // ── 후원 순위 (누구나) ── !후원순위 [페이지] · !내후원
    // 이번 방송 후원 순위(!후원순위 [페이지]) · 내 후원(!내후원): 방송 요약과 같은 집계(r.report.donors)를 씁니다.
    if(cmd==='후원순위'||cmd==='내후원'){
      const rep=r.report,donors=rep?Object.entries(rep.donors):[];
      const ranked=donors.map(([id,d])=>({id,name:d.name,spoons:d.spoons})).sort((a,b)=>b.spoons-a.spoons||a.name.localeCompare(b.name));
      if(cmd==='내후원'){
        const at=ranked.findIndex(x=>x.id===String(e.user?.id));
        if(at<0)return answer(`${u?.name||e.user?.nickname||'청취자'}님은 이번 방송에서 아직 후원 기록이 없어요.`);
        const me=ranked[at],ahead=ranked[at-1];
        return answer(`💝 ${me.name}님 이번 방송 후원 ${n(me.spoons)}스푼 · ${at+1}위${ahead?` (앞 순위까지 ${n(ahead.spoons-me.spoons+1)}스푼)`:' 🥇 1위예요!'}`);
      }
      const medal=['🥇','🥈','🥉'];
      return answer(chatPage('💝 이번 방송 후원 순위',ranked.map((x,i)=>`${medal[i]||`${i+1}위`} ${x.name} ${n(x.spoons)}스푼`),arg,cmd,'아직 이번 방송 후원이 없어요. 첫 후원의 주인공이 되어 보세요!',{showTitle:true}));
    }
    // ── 오늘의 주제 ── 조회: 누구나 / 설정·삭제: DJ 전용
    // 오늘의 주제(!주제): DJ가 정하고 누구나 확인합니다. '!주제 오늘은 여행 이야기' / '!주제 지우기'
    if(cmd==='주제'){
      if(!arg){
        const t=r.topic;
        if(!t?.text)return answer(dj?'정해 둔 주제가 없어요. !주제 오늘은 여행 이야기 처럼 정해 보세요.':'아직 DJ가 오늘의 주제를 정하지 않았어요.');
        const ago=Math.max(0,Math.floor((now-t.time)/60000));
        return answer(`📌 오늘의 주제: ${t.text} (${ago<1?'방금':ago<60?`${ago}분 전`:`${Math.floor(ago/60)}시간 전`} 설정)`);
      }
      if(!dj)fail('주제는 DJ만 정할 수 있어요. 지금 주제는 !주제 로 볼 수 있어요.');
      if(/^(지우기|삭제|끝|종료|초기화)$/u.test(arg)){delete r.topic;return answer('오늘의 주제를 지웠어요.');}
      const text=arg.replace(/\s+/gu,' ').trim();
      if([...text].length>60)fail('주제는 60자 이내로 적어 주세요.');
      r.topic={text,time:now,by:e.user.id};
      this.store.log(r.id,e.user.id,'topic',{length:[...text].length},now);
      return answer(`📌 오늘의 주제를 "${text}"(으)로 정했어요! 청취자는 !주제 로 볼 수 있어요.`);
    }
    // ── 방송 요약 (DJ 전용) ── !방송요약 → 방송 시간·신청·재생·후원 집계 한 줄
    if(cmd==='방송요약'){
      if(!dj)fail('방송 요약은 DJ 전용입니다.');if(arg)fail('사용법: !방송요약');
      const rep=r.report;if(!rep)return answer('아직 집계된 방송이 없어요. 방송이 시작되면 신청곡·후원을 세기 시작합니다.');
      const end=r.live&&!rep.end?now:(rep.end||r.liveSession?.last||now),played=(r.songHistory||[]).filter(x=>x.completedAt>=rep.since).length;
      const top=Object.values(rep.donors).sort((a,b)=>b.spoons-a.spoons)[0];
      return answer(`📋 ${r.live?'이번':'지난'} 방송 ${minutesText((end-rep.since)/60000)} | 신청 ${rep.requests}곡 · 재생 ${played}곡 | 후원 ${rep.donations}건 · ${n(rep.spoons)}스푼${top?` | 최고 후원 ${top.name} ${n(top.spoons)}스푼`:''}`);
    }
    // ── 정규 시간 ── 조회: 누구나 / 설정·삭제: DJ 전용
    // !정규시간 → 정규 방송 시간 안내 / DJ: !정규시간 설정 매주 월·수·금 밤 10시 / !정규시간 지우기
    if(cmd==='정규시간'){
      const [action,...rest]=bits;
      if(action==='설정'||action==='지우기'){
        if(!dj)fail('정규시간 설정은 DJ 전용입니다.');
        const value=action==='지우기'?'':rest.join(' ').trim();
        if(action==='설정'&&!value)fail('사용법: !정규시간 설정 매주 월·수·금 밤 10시~12시');
        if([...value].length>100)fail('정규시간은 100자 이내로 입력해 주세요.');
        s.regularSchedule=value;r.settingsRevision=(r.settingsRevision||0)+1;
        this.store.log(r.id,e.user.id,'regular-schedule',{set:!!value},now);
        return answer(value?`정규시간을 등록했어요 📅 ${value}`:'정규시간을 지웠어요.');
      }
      if(arg)fail('사용법: !정규시간 (DJ: !정규시간 설정 시간 / !정규시간 지우기)');
      return answer(this.regularScheduleReply(r,dj,now));
    }
    // !방송시간 (누구나): 방송 중 여부와 이번 방송·오늘·이번 달 방송 시간을 알려 줍니다. (뒤에 다른 글이 붙으면 사용법 안내)
    if(cmd==='방송시간'){if(arg)fail('사용법: !방송시간');return answer(this.broadcastTimeReply(r,now));}
    // !출석랭킹 (누구나): 연속 출석일 순위
    if(cmd==='출석랭킹'){
      const ranked=Object.values(r.users).map(v=>({v,streak:attendanceStreak(v,now)})).filter(x=>x.streak>0).sort((a,b)=>b.streak-a.streak||(b.v.attendBest||0)-(a.v.attendBest||0)||a.v.id.localeCompare(b.v.id));
      return answer(chatPage('출석 연속 순위',ranked.map((x,i)=>`${i+1}. ${[...x.v.name].slice(0,25).join('')} ${x.streak}일`),arg,cmd,'아직 출석 연속 기록이 없습니다. !출석으로 시작하세요.'));
    }
    // ── 신청곡·재생 제어 ──
    // !현재곡 · !다음곡 · !신청곡목록 (누구나 조회) / !재생 · !멈춤 · !삭제 (DJ 전용, 플레이어에 playbackControl 신호를 보냄)
    if(cmd==='현재곡')return answer(r.current?`현재곡: ${r.current.title}`:'현재곡이 없습니다.');
    if(cmd==='다음곡'){
      if(arg==='삭제'||arg.startsWith('삭제 '))return this.deleteSong(r,e,arg.slice(2).trim(),'queue',now);
      if(dj){delete r.songDeletePrompt;if(r.songs[0])r.songSelection={kind:'queue',id:r.songs[0].id,title:r.songs[0].title};else delete r.songSelection;}
      return answer(r.songs[0]?`다음곡: ${r.songs[0].title}${dj?' · 선택됨. !재생으로 재생하세요.':''}`:'다음 신청곡이 없습니다.');
    }
    if(cmd==='신청곡목록'||cmd==='신청곡'&&!arg)return answer(chatPage('신청곡',r.songs.map((v,i)=>`${i+1}. ${[...v.title].slice(0,70).join('')} (${[...v.name].slice(0,20).join('')})`),arg,'신청곡목록','대기 중인 신청곡이 없습니다. !신청곡 가수 - 제목으로 신청하세요.'));
    if(cmd==='재생'||cmd==='멈춤'){
      if(!dj)fail('재생·멈춤은 DJ 전용 명령입니다.');
      if(this.deviceOnly)return answer('기기 단독 모드에서는 웹 플레이어를 제어할 수 없습니다.');
      if(arg)fail('사용법: !재생 또는 !멈춤');
      // !재생: 재생할 곡(현재곡·대기열·선택된 곡)이 있을 때만 대기열 규칙(applySongAction 'start')으로 곡을 시작시킵니다. 규칙 위반이면 선택을 지우고 그 안내를 답으로 씁니다.
      // 이후 playbackControl(고유 id+동작+시각)을 기록하면 웹 플레이어가 그것을 읽어 실제 재생/일시정지합니다. (봇이 직접 음악을 틀지는 않음)
      if(cmd==='재생'&&(r.current||r.songs.length||r.songSelection)){try{applySongAction(r,{action:'start'},now);}catch(e){delete r.songSelection;fail(e.message);}}
      r.playbackControl={id:randomUUID(),action:cmd==='재생'?'play':'pause',time:now};
      r.playbackState=cmd==='재생'?'requested':'paused';
      this.store.log(r.id,e.user.id,'playback-control',{action:r.playbackControl.action},now);
      return answer(cmd==='멈춤'?'멈춤 요청을 보냈습니다. 연결된 휴대폰·PC 플레이어를 일시정지합니다.':`재생 요청: ${(r.current?.title||'새 신청곡 대기').slice(0,45)}${songVideoId(r.current)?'\nhttps://youtu.be/'+songVideoId(r.current):''}\n${this.publicUrl?'플레이어: '+this.publicUrl+'/player':'휴대폰·PC 플레이어에서 재생합니다.'}`);
    }
    if(cmd==='삭제'){
      return this.deleteSong(r,e,arg,undefined,now);
    }
    // !아이템 상점 (누구나): 판매 중 상품 목록
    if(cmd==='아이템'&&bits[0]==='상점'&&!s.items.some(i=>i.enabled))return answer('판매 중인 아이템이 없습니다.');
    if(cmd==='아이템'&&bits[0]==='상점')return answer(chatPage('아이템 상점',[
      '구매: !구매 번호 또는 이름 · 사용: !아이템 사용 번호 (20분)',
      ...s.items.flatMap((i,index)=>i.enabled?[`${index+1}. ${i.name.slice(0,28)} ${n(i.price)} PT${i.stock===0?' · 품절':''}`]:[])
    ],bits.slice(1).join(' '),'아이템 상점','판매 중인 아이템이 없습니다.'));
    // ── [8] 프로필이 필요한 명령 ──
    // 첫 신청곡·출석·게임과 보상 조회 등의 명령은 내정보 생성 단계를 자동으로 처리한다.
    if(!u&&(['내정보','애청지수','킵','보상함','코인','후원룰렛권','룰렛권','게임전적','후원룰렛','후원돌림판','주사위','슬롯','낚시','출석','신청곡'].includes(cmd)||cmd==='아이템'&&bits[0]==='구매'||cmd==='정답'&&r.autoQuizRound||dj)){
      u=this.ensurePlayer(r,e.user.id,e.user.nickname,now);markCommand(u);
    }
    if(!u)fail('먼저 !내정보 를 입력하면 프로필이 자동으로 만들어집니다.');
    if(['보상함','코인','룰렛권','후원룰렛권'].includes(cmd))return answer(rewardSummary(u));
    if(cmd==='게임전적')return answer(arcadeStats(u));
    if(cmd==='후원룰렛'||cmd==='후원돌림판')return answer(spinSponsor(this,r,u,arg,now,fail));
    const arcade=playArcade(this,r,u,cmd,arg,now,LIMIT,fail);
    if(arcade!==null)return answer(arcade);
    // ── 선물 (누구나) ── 예: !선물 닉네임 100  (내 PT를 다른 청취자에게, 한도는 giftPt 규칙: 1회·하루 상한)
    // !선물 닉네임 100 → 내 PT를 다른 청취자에게 (한 번 1만 · 하루 1만PT까지)
    if(cmd==='선물'){
      const gift=rule(()=>parseGift(arg));
      const to=r.users[this.target(r,gift.target)];
      const result=rule(()=>giftPt(u,to,gift.amount,dates(now).day));
      this.store.log(r.id,u.id,'pt-gift',{to:to.id,amount:gift.amount},now);
      return answer(`🎁 ${u.name}님이 ${to.name}님에게 ${n(gift.amount)}PT 선물! (내 PT ${n(result.left)})`);
    }
    // 퀴즈(!퀴즈·!정답·!포기 → quiz.mjs)와 미니게임(!가위바위보·!묵찌빠·!주사위·!숫자맞히기 → extras.mjs)은 별도 모듈에 맡깁니다. 해당 명령이 아니면 null.
    const quiz=playQuiz(this,r,u,cmd,arg,now,fail);if(quiz!==null)return answer(quiz);
    const mini=playMiniGame(this,r,u,cmd,arg,now,fail);if(mini!==null)return answer(mini);
    // 버프가 지금 유효한지: 일시정지 중이 아니고 만료 시각이 아직 남아 있음
    const active=id=>u.buffPaused?.[id]===undefined&&(u.buffs[id]||0)>now;
    // !애청지수 · !내정보 (누구나): 내 EXP·PT·복권·레벨·애청지수·출석 연속
    if(cmd==='애청지수')return answer(u.name+'님 라디오메이트 애청지수 '+affinityScore(u)+'점\n최근 집계 상승분 +'+(u.affinityLastNotifiedGain||0)+'점\n청취 '+Math.floor((u.listeningMs||0)/60000)+'분 · 채팅 기여 '+(u.chatAffinityPoints||0)+'점\n자체 지수이며 스푼 공식 애청온도와 별개입니다.');
    if(cmd==='내정보')return answer(`${u.name} · Lv.${Math.floor(u.exp/s.levelStep)+1}\n${n(u.exp)} EXP / ${n(u.pt)} PT / 복권 ${n(u.tickets)}장\n${temperatureSummary(u)}\n자체 애청지수 ${affinityScore(u)}점 · 청취 ${Math.floor((u.listeningMs||0)/60000)}분 · 채팅 ${u.chatAffinityPoints||0}점\n출석 연속 ${attendanceStreak(u,now)}일 (최고 ${u.attendBest||0}일)\n다음 레벨까지 ${n(s.levelStep-u.exp%s.levelStep)} EXP`);
    // !출석 (누구나, 하루 1회·한국 시간 기준): 복권 20장 지급. 어제 이어서 출석하면 연속일수 +1, 하루 빠지면 1부터. 최고 기록은 attendBest.
    if(cmd==='출석'){
      if(!s.attendance)fail('출석 기능이 꺼져 있습니다.');if(u.attendance===dates(now).day)fail(`오늘은 이미 출석했습니다. (연속 ${attendanceStreak(u,now)}일)`);
      if(!Number.isSafeInteger(u.tickets+20))fail('복권 보유량이 정확히 처리 가능한 정수 범위를 초과합니다.');
      const streak=attendanceStreak(u,now)>0?Math.min(99999,Math.max(1,u.attendStreak||0)+1):1;u.attendStreak=streak;u.attendBest=Math.max(u.attendBest||0,streak);
      u.attendance=dates(now).day;u.tickets+=20;u.ticketRevision=(u.ticketRevision||0)+1;this.store.log(r.id,u.id,'attendance',{tickets:20,streak},now);return answer(`${u.name}님 출석! 복권 20장 지급 · 연속 ${streak}일${attendanceMilestone(streak)||'째예요'}`);
    }
    // ── 복권 ── !복권 자동 · !복권 3 6 9 (누구나). 1~9 중 중복 없는 3개를 고르고 당첨 숫자 3개와 비교합니다.
    //   일치 3개=1등(EXP+PT) · 2개=2등(EXP) · 1개=3등(PT) · 0개=꽝. 보상은 설정(lottery*)에서 바꿈.
    //   직접 고르거나 복권이 1장뿐이면 1장당 1회 추첨하고, '!복권 자동'은 복권이 2장 이상이면 가진 장수 전부를 한 번에 추첨합니다.
    if(cmd==='복권'){
      const auto=bits.length===1&&bits[0]==='자동';
      if(!auto&&(bits.length!==3||bits.some(x=>!/^\d$/.test(x)||x==='0')||new Set(bits).size!==3))fail('사용법: !복권 자동 또는 !복권 3 6 9 (1~9 중 중복 없는 숫자 3개)');
      if(u.tickets<1)fail('복권이 부족합니다.');
      // '!복권 자동' 을 복권 2장 이상 가진 사람이 치면 가진 장수 전부를 한 번에 추첨해 합산 결과를 알려 줍니다.
      if(auto&&u.tickets>1){
        const used=u.tickets;if(!Number.isSafeInteger(used))fail('복권 보유 수량을 확인해주세요.');
        // 몇 장이든 바로 추첨합니다: 1,000장까지는 한 장씩, 그 이상은 합산 방식(0.1ms 안팎, 같은 확률 분포).
        // 등수별 당첨 횟수에 설정한 보상(EXP·PT)을 곱해 총 보상을 계산합니다.
        const counts=drawLottery(used,(min,max)=>this.int(min,max)),{exp,pt}=lotteryPrize(counts,lotteryRewardTable(s));
        if(!Number.isSafeInteger(u.exp+exp))fail('경험치가 정확히 처리 가능한 정수 범위를 초과합니다. 복권은 차감하지 않았습니다.');
        if(!Number.isSafeInteger(u.pt+pt))fail('포인트가 정확히 처리 가능한 정수 범위를 초과합니다. 복권은 차감하지 않았습니다.');
        u.tickets=0;u.ticketRevision=(u.ticketRevision||0)+1;u.exp+=exp;u.pt+=pt;this.store.log(r.id,u.id,'lottery',{auto:true,used,counts,exp,pt,remaining:0},now);
        return answer(`자동 복권 ${n(used)}장 사용 · 1등(3개 일치) ${n(counts[3])}회 / 2등(2개) ${n(counts[2])}회 / 3등(1개) ${n(counts[1])}회 / 꽝 ${n(counts[0])}회 · ${prizeText(exp,pt)} · 남은 복권 0장`);
      }
      // pick(): 1~9 숫자 풀에서 하나 뽑아(splice) 풀에서 제거하는 방식으로 "중복 없는 3개"를 만듭니다. (뽑은 숫자는 다시 뽑히지 않음)
      const pick=()=>{const pool=[1,2,3,4,5,6,7,8,9],numbers=[];for(let i=0;i<3;i++)numbers.push(pool.splice(this.int(0,pool.length-1),1)[0]);return numbers;};
      const selected=auto?pick():bits.map(Number),draw=pick();
      // 맞힌 개수(matches)로 등수를 정하고, 설정한 등수별 보상(EXP·PT)을 찾습니다.
      const matches=selected.filter(x=>draw.includes(x)).length,{exp,pt}=lotteryRewardTable(s)[matches];
      if(!Number.isSafeInteger(u.exp+exp))fail('경험치가 정확히 처리 가능한 정수 범위를 초과합니다. 복권은 차감하지 않았습니다.');
      if(!Number.isSafeInteger(u.pt+pt))fail('포인트가 정확히 처리 가능한 정수 범위를 초과합니다. 복권은 차감하지 않았습니다.');
      u.tickets--;u.ticketRevision=(u.ticketRevision||0)+1;u.exp+=exp;u.pt+=pt;
      this.store.log(r.id,u.id,'lottery',{draw,input:selected.map(String),auto,matches,rank:LOTTERY_RANKS[matches],exp,pt,used:1,remaining:u.tickets},now);
      return answer(`${auto?`자동 선택 ${selected.join(' ')} · `:''}당첨 숫자 ${draw.join(' ')} · ${matches}개 일치 · ${matches?`${LOTTERY_RANKS[matches]}! ${prizeText(exp,pt)}`:'꽝'}${auto?` · 1장 사용 · 남은 복권 ${n(u.tickets)}장`:''}`);
    }
    // ── 낚시 (누구나, 낚시가 켜져 있을 때) ── !낚시: EXP는 항상 지급(하루 한도 LIMIT.exp), 꽝이 아니면 물고기를 뽑아 PT 지급(credit)
    //   버프: 'EXP 2배' · '희귀 확률 UP' / 설정: miss(꽝 %) · fishingLuck(행운 보너스) · payout(random/fixed) · goldenPolicy(황금주사위 처리)
    if(cmd==='낚시'){
      if(arg)fail('사용법: !낚시');
      // 결과 맨 앞에 붙일 '누가 잡았는지' 표시입니다. (설정 fishingWho: 닉네임+고유 ID / 닉네임 / 고유 ID / 표시 안 함)
      const fishWho=whoLabel(u,s.fishingWho);
      // 이번 낚시 EXP: 하루 한도의 남은 만큼까지만, 'EXP 2배' 버프가 있으면 2배. 꽝이어도 EXP는 받습니다.
      const exp=Math.min(LIMIT.exp-u.daily.fishExp,s.expPerCast*(active('exp')?2:1));
      if(!Number.isSafeInteger(u.exp+exp))fail('경험치가 정확히 처리 가능한 정수 범위를 초과합니다.');
      u.exp+=exp;u.daily.fishExp+=exp;
      // 꽝 판정: miss(%)를 만분율로 바꿔 비교합니다. (예: 5% → 1~10000 중 500 이하면 꽝)
      if(this.int(1,10000)<=s.miss*100){this.store.log(r.id,u.id,'fishing-miss',{exp},now);return answer(`${fishWho?fishWho+' · ':''}이번엔 꽝! +${exp} EXP`);}
      let list=s.fish;
      // '희귀 확률 UP' 버프: 70% 확률로 희귀(등급 2) 이상 물고기만, 30%는 그 미만만 후보로 놓고 뽑습니다.
      if(active('rare')){const rare=this.int(1,100)<=70;list=list.filter(f=>(f.rarity>=2)===rare);}
      // 행운 보너스: 고급 이상 물고기(황금주사위 제외)의 가중치를 (1 + 행운%)배로 늘려서 뽑습니다.
      const luck=1+s.fishingLuck/100,odds=luck===1?list:list.map(x=>x.rarity>=1&&!x.golden?{...x,weight:x.weight*luck}:x);
      const f=this.weighted(odds),size=this.int(f.minSize,f.maxSize),base=s.payout==='fixed'?f.minPt:this.int(f.minPt,f.maxPt);
      const key=`${f.id}:${f.rarity}`;u.book[key]??={name:f.name,rarity:f.rarity,count:0};u.book[key].count++;
      // 황금주사위: 기본 PT × 주사위(1~6). goldenPolicy → pending=지급 보류(r.special 에 기록만) / fishing=낚시 PT 한도에 포함 / special='golden' 출처로 지급(낚시 한도 제외)
      // 하루 낚시 PT 한도에 이미 도달한 상태에서 전설 물고기를 잡으면 지급하지 않고 '특별 보상 대기(special)'로 기록합니다.
      let die=0,wanted=base,source='fish',paid=0,held=false;
      if(f.golden){die=this.int(1,6);wanted=base*die;if(s.goldenPolicy==='pending')held=true;else if(s.goldenPolicy==='special')source='golden';}
      if(held)r.special.push({id:randomUUID(),user:u.id,name:u.name,fish:f.name,day:dates(now).day,time:now,base,die,amount:wanted,status:'policy-pending'});
      else if(u.daily.fishPt>=LIMIT.fish&&f.rarity===4&&!f.golden)r.special.push({id:randomUUID(),user:u.id,name:u.name,fish:f.name,day:dates(now).day,time:now,amount:0,status:'pending'});
      else paid=this.credit(r,u,wanted,source);
      this.store.log(r.id,u.id,'fishing',{fish:f.name,rarity:f.rarity,size,exp,base,die,paid,held},now);
      return answer(`🎣 ${fishWho?fishWho+' · ':''}${f.name} (${RARITIES[f.rarity]}) ${size}cm\n+${exp} EXP · ${held?`🎲 ${base} × ${die} = ${wanted} PT (정책 미정·보류)`:`${die?`🎲 ${n(base)} × ${die} · `:''}+${n(paid)} PT`}`);
    }
    // ── 홀짝 (누구나, 홀짝이 켜져 있을 때) ── 예: !홀 20000 · !짝 5000 · !홀짝 홀 1000
    // 베팅 PT를 먼저 차감하고, 맞히면 원금 반환 + 같은 금액 이익(이익은 하루 홀짝 한도 LIMIT.odd 적용). 기본 확률 50%, '홀 확률 UP' 버프는 홀 65%.
    if(['홀','짝','홀짝'].includes(cmd)){
      // '!홀 20000'은 명령어 자체가 선택(side)이고 arg 가 금액이며, '!홀짝 홀 1000'은 bits=['홀','1000'] 을 구조분해 대입으로 나눠 받습니다.
      // positive()는 금액을 양의 정수·betMax 이하로 검사합니다. 베팅 금액은 먼저 차감하고, 맞히면 되돌려 받은 뒤 같은 금액을 이익으로 credit 합니다.
      let side=cmd,stakeText=arg;if(cmd==='홀짝'){[side,stakeText]=bits;}
      if(!['홀','짝'].includes(side))fail('사용법: !홀 20000 또는 !짝 20000');
      const stake=positive(stakeText,s.betMax);if(stake<s.betMin)fail(`최소 ${n(s.betMin)} PT부터 가능합니다.`);
      if(u.pt<stake)fail('보유 PT가 부족합니다.');
      // 이겼을 때 받을 이익이 하루 한도를 넘지 않도록, 남은 한도보다 큰 금액은 처음부터 베팅을 막습니다.
      if(stake>Math.min(LIMIT.odd-u.daily.oddPt,LIMIT.total-u.daily.totalPt))fail('남은 일일 당첨 이익 한도보다 큰 금액은 걸 수 없습니다.');
      u.pt-=stake;const rolled=this.int(1,100)<= (active('odd')?65:50)?'홀':'짝',win=rolled===side;
      if(win){u.pt+=stake;this.credit(r,u,stake,'odd');}
      this.store.log(r.id,u.id,'odd-even',{stake,side,rolled,win},now);return answer(`${rolled}! ${win?`성공 · 원금 포함 ${n(stake*2)} PT 반환`:`실패 · ${n(stake)} PT 차감`} / 잔액 ${n(u.pt)} PT`);
    }
    // !낚시정보 (누구나): 오늘 낚시 EXP·PT와 전체 PT 획득량(한도 대비)  /  !도감 (누구나): 잡은 물고기 목록
    if(cmd==='낚시정보')return answer(`오늘 낚시 ${n(u.daily.fishExp)}/200,000 EXP · ${n(u.daily.fishPt)}/200,000 PT\n전체 획득 ${n(u.daily.totalPt)}/1,000,000 PT`);
    if(cmd==='도감')return answer(chatPage('도감',Object.values(u.book).map(b=>`${b.name} ×${b.count}`),arg,cmd,'아직 잡은 물고기가 없습니다.'));
    // ── 룰렛 (누구나, 설정에서 켠 경우) ── !룰렛: 가중치 추첨. 당첨은 킵(보관함)에 등록, 꽝은 사용내역에만 기록. (꺼진 방의 !룰렛 = 메뉴판 보기)
    if(cmd==='룰렛'){
      if(arg)fail('사용법: !룰렛');
      if(!s.roulette)fail('룰렛이 꺼져 있습니다. DJ가 보상과 확률을 설정한 뒤 켜 주세요.');
      const {name,reward}=this.spinRoulette(r,u,now);
      return answer(reward.miss?`${u.name}님 룰렛 결과: ${name} · 보유 킵에는 추가되지 않으며 사용내역에 기록했습니다.`:`${u.name}님 룰렛 당첨: ${name} · 킵에 자동 등록했습니다.`);
    }
    // ── 킵(룰렛 당첨 보상 보관함) ── 누구나: !킵 · !킵 사용 번호|이름 · !킵 완료(사용 내역) · !킵 취소(되돌리기: 본인 사용분, DJ는 모두)
    // 매월 말일(한국 시간) 지나면 보유 킵과 내역이 모두 초기화됩니다(resetKeeps).
    if(cmd==='킵'){
      if(bits[0]==='취소'){
        // 취소 대상 고르기: 번호/이름을 생략하면 "내가 처리한(DJ는 누구 것이든) 가장 최근 사용 완료"를, 번호면 최신순 목록의 그 번째를, 아니면 이름이 같은 내역을 고릅니다.
        const selector=keepName(bits.slice(1).join(' '));
        const completed=[...(u.keepHistory||[])].filter(k=>k.kind==='used').reverse();
        const entry=!selector?completed.find(k=>dj||k.actor===u.id):/^[1-9]\d*$/.test(selector)?completed[Number(selector)-1]:completed.find(k=>keepName(k.text)===selector);
        if(!entry)fail('취소할 사용 완료 내역이 없습니다. !킵 완료로 확인하세요.');
        if(!dj&&entry.actor!==u.id)fail('DJ가 처리한 킵은 DJ에게 취소를 요청하세요.');
        if(dates(entry.time).month!==dates(now).month)fail('지난달 사용 내역은 월간 초기화 후 복원할 수 없습니다.');
        entry.kind='cancelled';entry.cancelledAt=now;entry.cancelledBy=u.id;
        u.keeps.push(keepName(entry.text));
        this.store.log(r.id,u.id,'keep-update',{action:'cancel-use',id:entry.id,text:entry.text,actor:u.id,source:'chat'},now);
        return answer(`${u.name}님 킵 사용 취소: ${entry.text}\n보유 킵 목록으로 1개를 돌려놓았습니다. !킵으로 확인하세요.`);
      }
      if(bits[0]==='사용'){
        const selector=keepName(bits.slice(1).join(' '));
        if(!selector)fail('사용법: !킵 사용 번호 또는 !킵 사용 보상명 · !킵으로 내 목록을 확인하세요.');
        const grouped=groupKeeps(u.keeps);
        const selected=/^[1-9]\d*$/.test(selector)?grouped[Number(selector)-1]:grouped.find(k=>k.name===selector);
        if(!selected)fail('내 보유 킵에서 해당 보상을 찾을 수 없습니다. !킵으로 현재 번호를 확인하세요.');
        const index=u.keeps.findIndex(k=>keepName(k)===selected.name);
        u.keeps.splice(index,1);u.keepHistory??=[];
        u.keepHistory.push({id:randomUUID(),text:selected.name,kind:'used',time:now,actor:u.id});
        this.store.log(r.id,u.id,'keep-update',{action:'use',text:selected.name,actor:u.id,source:'chat'},now);
        return answer(`${u.name}님 킵 사용 완료: ${selected.name} · 남은 수량 ${selected.count-1}개\n완료 내역으로 옮겼습니다. !킵 완료 · 되돌리기: !킵 취소`);
      }
      if(bits[0]==='꽝')return answer(chatPage('룰렛 꽝 기록',[...(u.keepHistory||[])].filter(k=>k.kind==='miss').reverse()
        .map(k=>k.text+' · '+new Date(k.time).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})),bits.slice(1).join(' '),'킵 꽝','이번 달 꽝 기록이 없습니다.'));
      if(bits[0]==='완료')return answer(chatPage('킵 사용 완료', [...(u.keepHistory||[])].filter(k=>k.kind==='used').reverse().map((k,i)=>`${i+1}. ${k.text} · ${new Date(k.time).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})}`),bits.slice(1).join(' '),'킵 완료','사용 완료한 킵이 없습니다.'));
      // 말일 3일 전부터는 "곧 초기화" 경고를 맨 앞에 붙입니다. (bot-volume.mjs keepResetWarning)
      const expiry=(keepResetWarning(now)?keepResetWarning(now)+'\n':'')+'유효: '+keepExpiryLabel(now)+' · 말일이 지나면 보유 킵과 사용 내역 모두 초기화';
      return answer(chatPage('보유 킵',u.keeps.length?[expiry,...groupKeeps(u.keeps).map((k,i)=>`${i+1}. ${k.name} ×${k.count}`)]:[],arg,cmd,`${expiry}\n보관 중인 킵이 없습니다.`));
    }
    // !가방(내 아이템 개수) · !버프(남은 시간) (누구나)
    if(cmd==='가방')return answer(s.items.map((i,index)=>`${index+1}. ${i.name} ×${u.bag[i.id]||0}`).join('\n'));
    if(cmd==='버프')return answer(s.items.filter(i=>(u.buffs[i.id]||0)>now).map(i=>`${i.name}: ${Math.ceil((u.buffs[i.id]-now)/60000)}분 남음${u.buffPaused?.[i.id]!==undefined?' (일시정지)':''}`).join('\n')||'적용 중인 효과가 없습니다.');
    // ── 아이템 상점 (누구나) ── !아이템 구매 번호|이름 (= !구매) · !아이템 사용 번호 → 20분 버프(같은 효과는 시간 연장) · 목록은 !아이템 상점
    // 번호나 이름(일부만 써도 한 개로 정해지면 OK)으로 고릅니다. 구매는 PT 차감+재고 감소, 사용은 가방에서 1개 소모.
    if(cmd==='아이템'){
      const action=bits[0],selector=keepName(bits.slice(1).join(' '));
      // 상점에 보이는 번호(1, 2, 3)나 아이템 이름으로 고릅니다. 이름은 띄어쓰기·대소문자를 무시하고, 한 개만 맞으면 일부만 써도 됩니다(예: !구매 희귀).
      const squeeze=value=>keepName(value).replace(/\s+/gu,'').toLowerCase(),wanted=squeeze(selector);
      // 1차: 번호(/^[1-9]\d*$/ = 0으로 시작하지 않는 양의 정수)면 상점 순서, 아니면 이름 완전 일치. 2차: 못 찾았을 때만 "이름에 포함" 검색. 결국 정확히 1개여야 합니다.
      let matches=/^[1-9]\d*$/.test(selector)?s.items.filter((i,index)=>String(index+1)===selector):s.items.filter(i=>wanted&&squeeze(i.name)===wanted);
      if(!matches.length&&wanted&&!/^[1-9]\d*$/.test(selector))matches=s.items.filter(i=>squeeze(i.name).includes(wanted));
      if(matches.length!==1)fail('아이템을 하나만 정확히 지정하세요. 예: !구매 1 / !구매 희귀 물고기 확률 UP / !아이템 사용 2 · 목록: !아이템 상점');
      const item=matches[0],itemNo=s.items.indexOf(item)+1;
      if(action==='구매'){
        if(!item.enabled)fail('판매 중지 상품입니다.');if(item.stock===0)fail('품절 상품입니다.');if(u.pt<item.price)fail(`포인트가 부족합니다. 필요 ${n(item.price)} PT / 보유 ${n(u.pt)} PT`);
        if(!Number.isSafeInteger((u.bag[item.id]||0)+1))fail('아이템 보유량을 더 늘릴 수 없습니다.');
        u.pt-=item.price;if(item.stock!==null&&item.stock!==undefined){item.stock--;r.settingsRevision=(r.settingsRevision||0)+1;}u.bag[item.id]=(u.bag[item.id]||0)+1;this.store.log(r.id,u.id,'purchase',{item:item.id,price:item.price},now);return answer(`${item.name} 구매 완료 · ${n(item.price)} PT 차감\n잔액 ${n(u.pt)} PT · 가방 ${u.bag[item.id]}개\n사용: !아이템 사용 ${itemNo}`);
      }
      if(action==='사용'){
        if(!(u.bag[item.id]>0))fail('보유 아이템이 없습니다.');if(item.id==='odd'?!s.odd:!s.fishing)fail('관련 게임이 꺼져 있습니다.');
        if(item.id==='exp'&&u.daily.fishExp>=LIMIT.exp)fail('오늘 낚시 EXP 한도에 도달했습니다.');
        u.bag[item.id]--;u.buffs[item.id]=Math.max(now,u.buffs[item.id]||0)+20*60000;this.store.log(r.id,u.id,'item-use',{item:item.id,until:u.buffs[item.id]},now);return answer(`${item.name} 20분 적용! 같은 효과는 시간이 연장됩니다.`);
      }
      fail('사용법: !아이템 구매 번호 / !아이템 사용 번호');
    }
    // ── 신청곡 취소 (누구나, 본인 곡만) ── !신청취소 (내 마지막 곡) · !신청취소 대기열번호. 재생 중인 곡은 취소 불가.
    if(cmd==='신청취소'||cmd==='신청곡취소'){
      // 인자가 없으면 내가 신청한 마지막 대기곡(findLastIndex), 숫자면 그 번호(1부터 보이는 번호 → 배열은 0부터라 -1)의 곡을 고릅니다.
      let index;
      if(!arg){index=r.songs.findLastIndex(x=>x.user===u.id);}
      else{if(!/^[1-9]\d*$/.test(arg)||!Number.isSafeInteger(Number(arg)))fail('사용법: !신청취소 또는 !신청취소 대기열번호');index=Number(arg)-1;}
      const song=r.songs[index];if(!song)fail('취소할 대기 신청곡이 없습니다. 현재 재생 중인 곡은 취소할 수 없습니다.');
      if(song.user!==u.id)fail('본인이 신청한 대기곡만 취소할 수 있습니다.');
      touchQueue(r);r.songs.splice(index,1);if(r.songSelection?.id===song.id)delete r.songSelection;this.store.log(r.id,u.id,'song-cancel',{songId:song.id,title:song.title},now);return answer('신청 취소: '+song.title);
    }
    // ── 신청곡 접수 (누구나) ── !신청곡 가수 - 제목 / YouTube·멜론·스포티파이·애플뮤직 링크
    // 제한: 접수가 열려 있어야 함 · 연속 신청 최대 2곡 · 1인 대기 한도(requestMax) · 중복곡 금지(duplicateSongs 설정으로 허용 가능) · 제목 150자
    if(cmd==='신청곡'){

      if(!s.requests)fail('신청곡 접수가 닫혀 있습니다.');
      if(!arg||arg.length>500)fail('사용법: !신청곡 가수 - 제목 또는 YouTube·멜론·스포티파이·애플뮤직 곡 링크');
      let song;try{song=parseSongRequest(arg);}catch(e){fail(e.message);}
      song.videoId||=savedSongVideo(r,song.title);
      if(song.title.length>150)fail('곡 제목은 150자 이내로 입력하세요.');
      if(r.lastRequester===u.id&&r.streak>=2)fail('연속 신청은 최대 2곡입니다. 다른 분의 신청 후 다시 신청해주세요.');
      if(r.songs.filter(x=>x.user===u.id).length>=s.requestMax)fail('1인당 대기열 한도에 도달했습니다.');
      // 중복 검사: 현재곡+대기열 안에 같은 제목(대소문자 무시)이나 같은 영상 ID가 있으면 거절합니다. (duplicateSongs 설정이 켜져 있으면 허용)
      if(!s.duplicateSongs&&[r.current,...r.songs].some(x=>x&&(x.title.toLowerCase()===song.title.toLowerCase()||song.videoId&&songVideoId(x)===song.videoId)))fail('이미 등록된 곡입니다.');
      if(song.videoId)rememberSongVideo(r,song,song.videoId);
      // 접수 확정: 같은 사람이 이어서 신청하면 연속 횟수(streak)를 +1, 다른 사람이면 1로 되돌립니다. 곡에는 고유 id(UUID)를 붙여 대기열 끝에 넣고, 방송 요약의 신청 수도 +1 합니다.
      const recentNote=recentPlayNote(r.songHistory,song,now);
      r.streak=r.lastRequester===u.id?r.streak+1:1;r.lastRequester=u.id;touchQueue(r);r.songs.push({id:randomUUID(),user:u.id,name:u.name,...song});if(r.report)r.report.requests++;return answer(`신청 완료: ${song.title.slice(0,65)} · 대기 ${r.songs.length}번째.${recentNote} 열린 재생 기기의 자동재생 설정에 따라 순서대로 재생됩니다.${song.videoId?' https://youtu.be/'+song.videoId:''}`);
    }
    // 어느 명령에도 해당하지 않으면 아무 말도 하지 않습니다.
    return {text:null};
  }
  // ── 좋아요 인사 · 청취자 찾기 · 방문 기록 ──
  // 무료 하트(FREE 후원 이벤트)에 감사 인사를 만듭니다. 조건: 설정이 켜짐 · 조용 모드 아님 · 같은 사람은 10분에 한 번 · 응답 간격 준수.
  // commit=false 면 문구만 만들고 기록하지 않습니다(실제로 보낸 뒤 recordLike 로 확정하려는 용도).
  likeGreeting(roomId,event,{commit=true}={}){
    const now=this.now(),r=this.store.load(roomId),s=r?.settings,user=event.user;
    if(!r||!s.likeGreetingEnabled||s.quiet||!event.id||!user?.id||event.type!=='FREE'||event.combo!==null||!Number.isFinite(event.totalAmount)||event.totalAmount<=0)return {text:null};
    const eventId=`like:${event.id}`;
    if(this.store.db.prepare('SELECT 1 FROM events WHERE room=? AND id=?').get(roomId,eventId))return {text:null};
    const last=r.likeGreetings&&Object.hasOwn(r.likeGreetings,user.id)?r.likeGreetings[user.id]:undefined;if(last!==undefined&&now-last<600000)return {text:null};
    if(now-r.lastResponse<s.responseGap*1000)return {text:null};
    const result={text:s.likeGreeting.replaceAll('{name}',user.nickname||'청취자').replaceAll('{amount}',String(event.totalAmount)),receipt:{id:eventId,user:user.id,time:now}};
    if(commit)this.recordLike(roomId,result.receipt);return result;
  }
  // 좋아요 인사를 보냈다고 기록합니다(같은 사람 10분 제한·중복 방지·lastResponse 갱신).
  recordLike(roomId,receipt){
    this.store.transaction(roomId,r=>{if(this.store.db.prepare('SELECT 1 FROM events WHERE room=? AND id=?').get(roomId,receipt.id))return;
      // defineProperty 로 값을 넣는 이유: 사용자 ID 가 '__proto__' 같은 특수 이름이어도 일반 대입처럼 객체의 프로토타입을 바꾸지 않고 평범한 키로 저장되기 때문입니다.
      r.likeGreetings??={};Object.defineProperty(r.likeGreetings,receipt.user,{value:receipt.time,enumerable:true,writable:true,configurable:true});r.lastResponse=receipt.time;
      this.store.db.prepare('INSERT INTO events VALUES(?,?,?)').run(roomId,receipt.id,JSON.stringify({greeted:true}));
      this.store.log(roomId,receipt.user,'like-greeting',{},receipt.time);
    });
  }
  // 닉네임·@스푼ID·고유 ID 문구로 청취자를 찾아 고유 ID를 돌려줍니다. 못 찾으면 최근에 본 청취자(seen)에서 한 번 더 찾고, 그래도 없으면 안내 오류.
  target(r,target){
    try{return resolveTarget(r.users,target,{identityKey:this.identityKey,room:r.id});}
    catch(error){
      // 아직 프로필이 없어도 최근 채팅·후원으로 본 청취자라면 닉네임 일부만으로 찾아 프로필을 만들어 줍니다.
      if(/일치하는 청취자가 없습니다/u.test(error.message)){const id=this.seenTarget(r,target);if(id!==null)return id;}
      fail(error.message);
    }
  }
  // (바로 위 target 의 보조 단계)
  // 최근에 채팅·후원한 청취자 중에서 찾습니다. 한 명으로 정해지면 프로필을 만들어 그 고유 ID를 돌려주고, 아니면 null입니다.
  seenTarget(r,target){
    const pool=Object.entries(r.seen||{}).filter(([id])=>!r.users[id]).map(([id,seen])=>({id,name:seen.name,...(seen.tag?{accountAlias:seen.tag}:{})}));
    if(!pool.length)return null;
    try{
      const id=resolveTarget(Object.fromEntries(pool.map(user=>[user.id,user])),target,{}),found=pool.find(user=>user.id===id);
      r.users[id]=freshUser(id,found.name,dates(this.now()).month);if(found.accountAlias)try{r.users[id].accountAlias=cleanAccountAlias(r.users,r.users[id],found.accountAlias);}catch{}
      return id;
    }catch(error){
      // 최근 본 청취자 중에 여러 명이 겹치면 '없다'가 아니라 겹친다는 안내를 그대로 보여 줍니다.
      if(/여러 명과 일치|중복됩니다/u.test(error.message))fail(error.message);
      return null;
    }
  }
  // 방문을 기록하고 입장 인사 문구를 돌려줍니다. (DJ 본인은 기록하지 않음) greet=false면 기록만 합니다.
  visit(roomId,user,now=this.now(),{greet=true}={}){
    if(!user?.id||String(user.id)===String(roomId)||!this.store.load(roomId))return '';
    return this.store.transaction(roomId,r=>{const info=recordVisit(r,user,now);return greet&&r.settings.welcomeEnabled?welcomeText(r.settings,info,user.nickname||'청취자'):'';});
  }
  // 오늘 생일인 청취자가 오늘 처음 채팅·입장하면 축하 문구를 돌려줍니다. (방송 중 · 조용 모드·봇 끄기가 아닐 때만, 하루 한 번)
  birthdayGreeting(roomId,user,now=this.now()){
    const room=this.store.load(roomId);
    if(!user?.id||!room?.live||room.settings.quiet||room.settings.botOff||String(user.id)===String(roomId)||!room.birthdays?.[String(user.id)])return null;
    return this.store.transaction(roomId,r=>birthdayGreeting(r,user,now));
  }
  // 채팅·후원으로 본 청취자의 고유 ID와 닉네임을 r.seen 에 기억합니다. (프로필이 없어도 !복권지급 닉네임 으로 지급할 수 있도록)
  // 같은 사람은 10분에 한 번만 기록하고, 방당 최근 300명까지만 보관하며, 방 주인(DJ) 본인은 제외합니다.
  // 프로필이 있는 사람은 @스푼ID(accountAlias)도 자동 연결합니다.
  noteSeen(roomId,user,now=this.now()){
    const id=user?.id,name=String(user?.nickname||'').trim().slice(0,40),tag=userTag(user);
    if(id===undefined||id===null||String(id)===''||!name||String(id)===String(roomId))return;
    this.seenAt??=new Map();
    const key=roomId+'|'+id,last=this.seenAt.get(key);
    if(last&&now-last<600000)return;
    this.seenAt.set(key,now);if(this.seenAt.size>5000)this.seenAt.delete(this.seenAt.keys().next().value);
    if(!this.store.load(roomId))return;
    // 스푼이 보낸 사람 정보에 어떤 항목을 주는지(값이 아닌 항목 이름만) 방마다 한 번 기록해, @아이디 자동 인식이 되는지 확인할 수 있게 합니다.
    this.userFieldsLogged??=new Set();
    if(!this.userFieldsLogged.has(roomId)&&user&&typeof user==='object'){this.userFieldsLogged.add(roomId);this.store.log(roomId,'system','chat-user-fields',{keys:Object.keys(user).sort().slice(0,30),tag:!!tag},now);}
    this.store.transaction(roomId,r=>{
      r.seen??={};r.seen[String(id)]={name,at:now,...(tag?{tag}:{})};
      // 이미 프로필이 있는 청취자는 @아이디를 자동으로 연결합니다. (DJ가 직접 연결한 아이디는 바꾸지 않음, 다른 사람과 겹치면 건너뜀)
      const known=r.users?.[String(id)];if(tag&&known&&!known.accountAlias)try{known.accountAlias=cleanAccountAlias(r.users,known,tag);}catch{}
      const ids=Object.keys(r.seen);
      if(ids.length>300)for(const old of ids.sort((a,b)=>r.seen[a].at-r.seen[b].at).slice(0,ids.length-300))delete r.seen[old];
    });
  }
  // ── 후원 처리 ──
  // 후원 알림 한 건을 처리합니다. 실제 방송(spoon.mjs)과 로컬 테스트의 '모의 후원'이 같은 코드를 써서, 모의 시험이 실제 동작과 같도록 합니다.
  // 순서: 후원 대결 합산 → 감사 인사(메뉴판 문구가 있으면 그 문구) → 후원 레벨·후원자 복권 보상 → 큰 후원 전체 복권.
  // 채팅으로 보낼 메시지 목록([{key,text}])을 돌려줍니다. key는 같은 후원이 다시 들어와도 한 번만 보내기 위한 구별값입니다.
  // id가 없는 후원 알림은 내용 전체(data)로 같은 후원을 구별합니다.
  processDonation(roomId,{id,data}){
    const room=this.store.load(roomId);
    if(!room)return {messages:[],battleCounted:false};
    const s=room.settings,hash=createHash('sha256').update(id||JSON.stringify(data)).digest('hex'),event={id:hash,amount:data.amount,user:data.user},messages=[];
    // 후원 대결 중이면 참가자의 후원 스푼을 합산합니다. (참가 후의 후원만, 같은 후원은 한 번만)
    const battle=this.battleDonationDetail(roomId,event),battleCounted=battle.counted;
    // 후원 금액 10을 메뉴판의 '10' 항목에서 찾고, 없으면 기본 감사 인사를 씁니다. 후원자 이름을 모르면 '청취자'라고 부릅니다.
    const amount=String(data.amount),name=data.user?.nickname||'청취자',reactions=s.donationReactions??{};
    const template=Object.hasOwn(reactions,amount)?reactions[amount]:s.donation;
    if(template)messages.push({key:'donation:'+hash,text:template.replace(/\{name\}|\{amount\}/g,token=>token==='{name}'?name:amount)});
    // 후원 레벨 보상과 후원자 복권은 한 메시지(둘째 줄)로 묶습니다.
    const reward=[this.donationLevelUp(roomId,event).text,this.donationDonorTickets(roomId,event).text].filter(Boolean).join('\n');
    if(reward)messages.push({key:'donation-reward:'+hash,text:reward});
    // 후원 집계(후원 순위·내후원용)와 스푼 목표(!목표) 누적을 한 번에 저장하고, 목표 알림이 있으면 받아 둡니다.
    let goalNotice=null;
    const wheel=this.store.transaction(roomId,rr=>{
      const now=this.now(),value=Number(data.amount);
      tallyDonation(rr,hash,value,data.user,now);
      goalNotice=addGoalDonation(rr,hash,value,data.user);
      return grantSponsorReward(this,rr,hash,value,data.user,now);
    });
    if(wheel)messages.push({key:'wheel-grant:'+hash,text:wheel.text+' · !후원룰렛 1'});
    // 스푼 목표(!목표)의 절반·달성 알림
    if(goalNotice)messages.push({key:'goal:'+hash,text:goalNotice});
    // 큰 후원이면 등록된 모든 청취자에게 복권을 지급합니다. (설정에서 켠 경우에만)
    const bonus=this.donationTicketsToAll(roomId,event);
    if(bonus.text)messages.push({key:'donation-tickets:'+hash,text:bonus.text});
    // 이 후원으로 팀 대결의 승부가 났다면 결과 발표를 맨 끝에 붙입니다.
    if(battle.ended)messages.push({key:'battle-end:'+battle.ended.id,text:battle.ended.text});
    return {messages,battleCounted,battleEnded:!!battle.ended};
  }
  // 한 번에 기준 스푼 이상 후원한 청취자에게 EXP를 주어 레벨이 오르게 합니다. (설정에서 켠 경우에만 동작합니다.)
  // event: { id: 후원을 구별하는 값, amount: 후원 스푼 수, user: 후원자 { id, nickname } }
  // 받는 EXP = 후원 스푼 수 × 스푼당 EXP. 같은 후원 알림이 다시 들어와도 한 번만 지급하고, 지급했을 때만 안내 문구를 돌려줍니다.
  donationLevelUp(roomId,event){
    const none={text:null};
    const room=this.store.load(roomId),s=room?.settings;
    if(!room||!s.donationExpEnabled)return none;
    const amount=Number(event.amount),uid=event.user?.id;
    // 후원 스푼이 기준보다 적거나, 후원자를 알 수 없으면 아무것도 하지 않습니다.
    if(!event.id||uid===undefined||uid===null||String(uid)===''||!Number.isSafeInteger(amount)||amount<s.donationExpMin)return none;
    const exp=amount*s.donationExpPerSpoon,eventId=`donation-exp:${event.id}`,now=this.now();
    if(!Number.isSafeInteger(exp))return none;
    let result=null;
    try{
      this.store.transaction(roomId,r=>{
        // 이미 처리한 후원이면 다시 지급하지 않습니다.
        if(this.store.db.prepare('SELECT 1 FROM events WHERE room=? AND id=?').get(roomId,eventId))return;
        this.reset(r);
        const id=String(uid),nickname=typeof event.user.nickname==='string'&&event.user.nickname.trim()?event.user.nickname:'';
        // 아직 프로필이 없는 후원자는 프로필을 만들어서 EXP를 받게 합니다.
        let u=r.users[id];
        if(!u){u=freshUser(id,nickname||'청취자',dates(now).month);r.users[id]=u;}
        else if(nickname)u.name=nickname;
        if(!Number.isSafeInteger(u.exp+exp))fail('경험치가 정확히 처리 가능한 정수 범위를 초과합니다.');
        const levelBefore=Math.floor(u.exp/r.settings.levelStep)+1;
        u.exp+=exp;
        const levelAfter=Math.floor(u.exp/r.settings.levelStep)+1;
        this.store.log(roomId,id,'donation-exp',{amount,exp,balance:u.exp,levelBefore,levelAfter},now);
        this.store.db.prepare('INSERT INTO events VALUES(?,?,?)').run(roomId,eventId,JSON.stringify({donationExp:true}));
        result={name:[...u.name].slice(0,20).join(''),levelBefore,levelAfter,toNext:r.settings.levelStep-(u.exp%r.settings.levelStep)};
      });
    }catch(error){
      // 후원 처리 전체를 막지 않도록 기록만 남기고 넘어갑니다.
      this.store.log(roomId,'system','donation-exp-failed',{message:error.message},now);
      return none;
    }
    if(!result)return none;
    const head=`${result.name}님 ${n(amount)}스푼 후원! +${n(exp)} EXP`;
    return {text:result.levelAfter>result.levelBefore?`🆙 ${head} · Lv.${result.levelBefore} → Lv.${result.levelAfter} 레벨 업!`:`✨ ${head} · Lv.${result.levelAfter} (다음 레벨까지 ${n(result.toNext)} EXP)`,exp,levelBefore:result.levelBefore,levelAfter:result.levelAfter};
  }
  // ── 응답 대기열 ──
  // 방송 채팅 답장 대기열에 보내지 못한 메시지가 이미 8개 이상 쌓였는지 확인합니다.
  // 스푼 채팅의 명령은 '응답 간격(기본 3초)' 안에 들어와도 버리지 않고 대기열에 쌓아 간격을 지키며 차례로 보내는데,
  // 한꺼번에 몰려 너무 많이 밀리면(8개 이상) 새 명령은 잠시 무시해 도배를 막습니다.
  replyQueueFull(roomId){
    // 1분이 넘은 오래된 항목은 세지 않습니다. (보내다 멈춘 항목 때문에 새 명령이 계속 막히는 일을 방지)
    // SQL: outbox 표에서 이 방의 '대기(pending)·전송 중(sending)' 메시지 중 최근 60초(60000ms) 안에 쌓인 것의 개수(COUNT)를 세어 8 이상인지 비교합니다.
    return this.store.db.prepare("SELECT COUNT(*) n FROM outbox WHERE room=? AND status IN ('pending','sending') AND created>?").get(roomId,this.now()-60000).n>=8;
  }
  // ── (아래 DJ 랭킹·방송 시간·초이스·대결은 command() 가 호출하는 보조 메서드들입니다) ──
  // ── DJ 랭킹 · 넥스트초이스 등급 ──
  // 이 방송 DJ의 일라디(일간)·월라디(월간) 순위와 넥스트초이스 등급을 한 번에 보여 줍니다. (방마다 따로 저장되므로 그 DJ 것만 나옵니다)
  // 등급은 월라디 순위로 자동 계산합니다: 1~10위 Top Choice · 11~110위 Star Choice · 111~410위 Normal Choice · 411위 이후는 선정권 밖.
  // 순서: 일라디 → 월라디 → 이전(지난달) 등급 → 현재 등급 → 다음 등급까지 남은 등수
  djRankReply(r,now){
    const s=r.settings,{day,month}=dates(now),monthLabel=value=>`${Number(String(value).slice(5))}월`;
    const name=[...String(r.name||'방송')].slice(0,20).join('');
    const daily=s.djRankDaily===null?'미등록':`${n(s.djRankDaily)}위${s.djRankDailyDate&&s.djRankDailyDate!==day?`(${s.djRankDailyDate.slice(5)} 기준)`:''}`;
    // 예전 !랭크의 '이번 달 넥스트초이스' 직접 입력 문구가 있으면 월라디 칸에 대신 보여 줍니다.
    const legacy=s.djRankMonthly===null&&s.monthlyRank&&s.monthlyRankMonth===month?s.monthlyRank:null;
    const stale=s.djRankMonthly!==null&&!!s.djRankMonthlyMonth&&s.djRankMonthlyMonth!==month;
    const monthly=s.djRankMonthly!==null?`${n(s.djRankMonthly)}위${stale?`(${monthLabel(s.djRankMonthlyMonth)} 기준)`:''}`:legacy??'미등록';
    const tierName=rank=>rank===null?'미등록':choiceTier(rank)?.name||'선정권 밖';
    const current=s.djRankMonthly===null?'미등록':`${tierName(s.djRankMonthly)}${stale?`(${monthLabel(s.djRankMonthlyMonth)} 기준)`:''}`;
    let next;
    if(s.djRankMonthly===null)next='다음 등급은 월라디 순위를 입력하면 계산해요';
    else if(stale)next='다음 등급까지는 이번 달 월라디 순위를 입력하면 계산해요';
    else{const step=choiceNext(s.djRankMonthly);next=step?`다음 ${step.tier.name}까지 ${n(step.left)}등 남음`:'최고 등급(Top Choice)이에요';}
    return `📻 ${name} 랭킹\n일라디 ${daily} · 월라디 ${monthly}\n초이스 이전 ${tierName(s.djRankPrevMonthly)} → 현재 ${current} → ${next}`;
  }
  // DJ 전용 !랭킹등록: 일라디·월라디·지난달 월라디 순위를 입력합니다. 입력한 값은 설정에 저장되고 !랭킹조회로 보여 줍니다.
  //   !랭킹등록 일 12 · !랭킹등록 월 45 · !랭킹등록 지난달 85 · !랭킹등록 초기화
  registerDjRank(r,bits,now,e){
    const s=r.settings,prev={...s},kind=bits[0];
    const usage='사용법: !랭킹등록 일 12 · !랭킹등록 월 45 · !랭킹등록 지난달 85 · !랭킹등록 초기화 (등급은 월라디 순위로 자동 계산)';
    const num=value=>{const text=String(value);if(!/^\d{1,7}$/.test(text)||Number(text)<1||Number(text)>1000000)fail(usage);return Number(text);};
    if(kind==='초기화'){
      if(bits.length!==1)fail(usage);
      for(const key of ['djRankDaily','djRankMonthly','djRankPrevMonthly'])s[key]=null;
    }else if(['일','일라디','일간'].includes(kind)){
      if(bits.length!==2)fail(usage);s.djRankDaily=num(bits[1]);
    }else if(['월','월라디','월간'].includes(kind)){
      if(bits.length!==2)fail(usage);s.djRankMonthly=num(bits[1]);
    }else if(['지난달','전월','저번달'].includes(kind)){
      if(bits.length!==2)fail(usage);s.djRankPrevMonthly=num(bits[1]);
    }else fail(usage);
    stampDjRank(prev,s,now);
    r.settingsRevision=(r.settingsRevision||0)+1;
    this.store.log(r.id,e.user.id,'dj-rank-update',{kind},now);
    return this.djRankReply(r,now);
  }
  // ── 방송일수·방송시간 집계 (넥스트초이스 활동 기준) ──
  // 봇이 방송에 연결돼 있던 시간만 셉니다. 스푼의 공식 기록이 아니라 참고용입니다.
  // 5분 이상 이어진 방송만 더하고(2분 안에 끊겼다 다시 연결되면 한 방송으로 봄), 방송을 시작한 날(한국 시간) 기준으로 1시간 이상 방송한 날을 1일로 셉니다.
  liveStart(r,now){
    // 이전 세션이 아직 열려 있거나, 닫힌 지 2분(120000ms) 안이면 "끊겼다 다시 연결"로 보고 같은 방송으로 이어 갑니다(새 세션을 만들지 않음).
    const session=r.liveSession;
    if(session&&!session.ended&&(session.open||now-session.last<=120000)){session.open=true;session.touched=now;if(r.report)delete r.report.end;return;}
    this.liveFlush(r,now,true);
    r.liveSession={start:now,last:now,touched:now,open:true};
    r.report=newReport(now); // 새 방송이 시작되면 !방송요약 집계를 처음부터 다시 합니다.
  }
  // 방송 연결이 끊기면 세션을 닫습니다. 확인 신호가 오래 끊겼다면(서버 중단 등) 마지막 확인 시각+3분까지만 인정합니다.
  liveEnd(r,now){
    const session=r.liveSession;if(!session?.open)return;
    session.open=false;session.last=Math.min(now,session.touched+180000);if(r.report)r.report.end=session.last;
    // 방송이 끝나면 방송 요약을 기록으로 남깁니다. (!지난방송 · 관리 화면 '지난 방송 요약')
    try{
      const rep=r.report;
      if(rep){
        const songs=(r.songHistory||[]).filter(x=>x.completedAt>=rep.since),top=popularSongs(songs,1)[0],day=dates(session.last).day;
        saveBroadcastLog(r,{start:rep.since,end:session.last,minutes:Math.floor(Math.max(0,session.last-rep.since)/60000),requests:rep.requests,played:songs.length,donations:rep.donations,spoons:rep.spoons,topSong:top?[...top.title].slice(0,40).join(''):'',attended:Object.values(r.users||{}).filter(x=>x.attendance===day).length,text:this.closingText(r,session.last)});
      }
    }catch{/* 요약 저장 실패가 방송 종료 처리를 막지 않게 */}
  }
  // 점검 때마다 호출: 진행 중인 방송에 '확인 신호'를 남기고, 닫힌 지 2분이 지난 세션을 집계에 더합니다.
  liveMaintain(r,now){
    const session=r.liveSession;if(!session)return;
    if(session.open&&r.live)session.touched=now;
    else if(session.open&&!r.live)this.liveEnd(r,now);
    this.liveFlush(r,now);
  }
  liveFlush(r,now,force=false){
    const session=r.liveSession;if(!session||session.open)return;
    if(!force&&now-session.last<=120000)return;
    delete r.liveSession;this.addLiveMinutes(r,session.start,session.last);
  }
  // start~end 방송 시간을 달별 집계에 더합니다. 5분 미만은 더하지 않고, 최근 3개월만 보관합니다.
  // 스푼의 집계 기준대로 방송 데이터는 **방송을 시작한 날(한국 시간)**의 기록입니다. 자정을 넘겨 끝나도 시작한 날로 세고,
  // 달을 넘겨도 시작한 달로 셉니다. (예: 1월 31일 23:50 시작 ~ 2월 1일 00:10 종료 → 1월 31일 20분)
  addLiveMinutes(r,start,end){
    if(!(end-start>=300000))return;
    recordLiveSlot(r,start,end); // 정규시간 자동 계산용 (시작·끝 시각, 최근 5주)
    r.liveStats??={};
    const day=dates(start).day,bucket=(r.liveStats[day.slice(0,7)]??={days:{}});
    bucket.days[day]=(bucket.days[day]||0)+(end-start)/60000;
    // 달 키('2026-12')를 오름차순 정렬하면 오래된 달이 앞에 옵니다. slice(0,-3)은 "마지막 3개를 뺀 나머지(=더 오래된 달)"라서 그것들을 지웁니다.
    for(const old of Object.keys(r.liveStats).sort().slice(0,-3))delete r.liveStats[old];
  }
  // 이번 달 집계: 방송일수(하루 60분 이상인 날 수)와 방송 분. 진행 중이거나 아직 정산 전인 세션도 포함해서 계산합니다.
  liveSummary(r,now){
    const month=dates(now).month,temp={liveStats:structuredClone(r.liveStats||{})},session=r.liveSession;
    if(session)this.addLiveMinutes(temp,session.start,session.open?now:session.last);
    const days=temp.liveStats[month]?.days||{},minutes=Object.values(days).reduce((sum,value)=>sum+value,0);
    return {days:Object.values(days).filter(value=>value>=60).length,minutes};
  }
  // DJ가 직접 정한 정규시간이 있으면 그것을, 없으면 최근 4주 방송 기록으로 자동 계산한 시간을 알려 줍니다.
  regularScheduleReply(r,dj=false,now=this.now()){
    const value=typeof r.settings.regularSchedule==='string'?r.settings.regularSchedule.trim():'';
    const off=offDayNotice(r,now);
    if(value)return `📅 정규 방송 시간: ${value}${off?`\n${off}`:''}`;
    const auto=autoRegularSchedule(r.liveSlots,now);
    if(auto&&off)return `📅 정규 방송 시간: ${auto} (최근 4주 방송 기준 자동)${dj?' · 직접 정하려면 !정규시간 설정':''}\n${off}`;
    if(auto)return `📅 정규 방송 시간: ${auto} (최근 4주 방송 기준 자동)${dj?' · 직접 정하려면 !정규시간 설정':''}`;
    return dj?'아직 정규시간을 알 수 없어요. 같은 요일에 2번 이상 방송하면 자동으로 정해지고, 바로 정하려면 !정규시간 설정 매주 월·수·금 밤 10시~12시':'아직 정규시간 정보가 없어요. DJ가 같은 요일에 두 번 이상 방송하면 자동으로 알려 드릴게요.';
  }
  // !방송시간: 지금 방송 중인지, 이번 방송·오늘·이번 달 방송 시간을 알려 줍니다. 봇이 연결된 동안만 세는 참고용 값이며,
  // 오늘 값은 오늘(한국 시간) 시작한 방송만 더합니다(5분 미만 방송은 집계에서 제외).
  broadcastTimeReply(r,now){
    const temp={liveStats:structuredClone(r.liveStats||{})},session=r.liveSession;
    if(session)this.addLiveMinutes(temp,session.start,session.open?now:session.last);
    const {day,month}=dates(now),today=temp.liveStats[month]?.days?.[day]||0,sum=this.liveSummary(r,now);
    const on=r.live===true&&session?.open===true;
    const head=on?`📻 방송 중 · 이번 방송 ${minutesText((now-session.start)/60000)}`:'📻 지금은 방송 중이 아니에요';
    return `${head} | 오늘 ${minutesText(today)} | 이번 달 ${sum.days}일 · ${minutesText(sum.minutes)} (봇 연결 기준)`;
  }
  // !초이스안내: Choice DJ 3단계 티어의 선정 순위·정산 비율·환전 처리일을 한 메시지로 안내합니다. (혜택 목록은 웹 관리 화면에서 확인)
  choiceGuide(){
    return `🏅 Choice DJ 티어 (선정 결과는 매월 1일 오후 6~7시 갱신)\n${CHOICE_TIERS.map(tier=>`${tier.name} ${tier.min}~${tier.max}위 · 정산 ${tier.settle}% · 환전 ${tier.payoutDays}영업일`).join('\n')}`;
  }
  // !초이스: 이번 달 방송일수·시간을 넥스트초이스 등급별 기준(Normal 15일·30시간, Top·Star 20일·45시간)과 비교해 보여 줍니다.
  choiceReport(r,now){
    const sum=this.liveSummary(r,now),hours=(minutes,round)=>`${round(minutes/6)/10}시간`;
    const name=[...String(r.name||'방송')].slice(0,20).join('');
    const left=tier=>{const dayLeft=Math.max(0,tier.days-sum.days),minuteLeft=Math.max(0,tier.hours*60-sum.minutes);return dayLeft===0&&minuteLeft===0?'✅ 달성':`${dayLeft}일·${hours(minuteLeft,Math.ceil)} 남음`;};
    const [top,,normal]=CHOICE_TIERS;
    return `📊 ${name} 이번 달 방송 ${sum.days}일 · ${hours(sum.minutes,Math.floor)}\nNormal Choice(${normal.days}일·${normal.hours}시간) ${left(normal)}\nTop·Star Choice(${top.days}일·${top.hours}시간) ${left(top)}\n※ 봇이 연결된 동안만 집계해 공식 기록과 다를 수 있어요`;
  }
  // ── 후원 대결 ──
  // 대결 상태는 방 데이터의 r.battle에 저장합니다: { id, status:'open', startedAt, endsAt, participants:{ 청취자ID:{ name, joinedAt, total, lastAt } } }
  // 끝난 대결은 r.battle을 지우고 요약만 r.lastBattle에 남깁니다.
  // 후원 스푼이 1 이상인 참가자를 많이 후원한 순서로 정렬합니다. 합계가 같으면 그 합계에 먼저 도달한 사람이 앞섭니다.
  battleRanking(battle){
    return Object.entries(battle.participants).map(([id,p])=>({id,name:p.name,total:p.total,lastAt:p.lastAt,joinedAt:p.joinedAt}))
      .filter(p=>p.total>0).sort((a,b)=>b.total-a.total||a.lastAt-b.lastAt||a.joinedAt-b.joinedAt);
  }
  // 대결을 끝내고 순위별 보상(PT·EXP)을 지급합니다. 후원한 참가자가 2명 미만이면 무효 처리하고 보상은 주지 않습니다.
  finishBattle(r,now){
    // 팀 대결은 팀 결과로 끝냅니다. (직접 종료하면 목표에 먼저 닿은 팀이 없으므로 승부 없음)
    if(r.battle.mode==='team')return this.finishTeamBattle(r,now,null);
    const b=r.battle,s=r.settings,ranking=this.battleRanking(b),participants=Object.keys(b.participants).length;
    delete r.battle;
    const short=name=>[...String(name||'청취자')].slice(0,7).join('');
    if(ranking.length<2){
      r.lastBattle={id:b.id,endedAt:now,participants,void:true,ranking:ranking.map(x=>({id:x.id,name:x.name,total:x.total}))};
      this.store.log(r.id,'system','battle-result',{battle:b.id,participants,void:true},now);
      return {id:b.id,text:'⚔️ 후원 대결 종료 · 후원한 참가자가 2명 미만이라 무효예요 (보상 없음)'};
    }
    const rewards=[[s.battleFirstPt,s.battleFirstExp],[s.battleSecondPt,s.battleSecondExp],[s.battleThirdPt,s.battleThirdExp]];
    const parts=ranking.slice(0,3).map((entry,i)=>{
      const u=r.users[entry.id];let [pt,exp]=rewards[i];
      // 보유량이 정수 범위를 넘는 경우에는 그 사람의 보상만 건너뜁니다.
      if(!u||!Number.isSafeInteger(u.pt+pt)||!Number.isSafeInteger(u.exp+exp)){pt=0;exp=0;}else{u.pt+=pt;u.exp+=exp;}
      this.store.log(r.id,entry.id,'battle',{battle:b.id,rank:i+1,total:entry.total,pt,exp},now);
      const prize=`${pt>0?`+${n(pt)}PT`:''}${exp>0?`+${n(exp)}EXP`:''}`;
      return `${i+1}등 ${short(entry.name)} ${n(entry.total)}스푼${prize?' '+prize:''}`;
    });
    r.lastBattle={id:b.id,endedAt:now,participants,ranking:ranking.slice(0,3).map(x=>({id:x.id,name:x.name,total:x.total}))};
    this.store.log(r.id,'system','battle-result',{battle:b.id,participants,winners:ranking.slice(0,3).map(x=>x.id)},now);
    // 실제 스푼 선물은 봇이 옮길 수 없으므로 안내만 합니다. (수량이 0이면 안내하지 않습니다)
    const gift=s.battleGiftSpoons>0?`\n🎁 선물 약속: 1등 외 참가자는 1등에게 ${n(s.battleGiftSpoons)}스푼 (직접 전달)`:'';
    return {id:b.id,text:`🏆 대결 결과 ${parts.join(' · ')}${gift}`,winners:ranking.slice(0,3).map(x=>x.id)};
  }
  // ── 팀 대결(청팀·백팀) ──
  // 팀별 후원 스푼 합계와 인원수. participants의 team 값('blue'=청팀, 'white'=백팀)으로 셉니다.
  teamStats(battle){
    const stats={blue:{total:0,count:0},white:{total:0,count:0}};
    for(const member of Object.values(battle.participants)){const side=stats[member.team];if(side){side.total+=member.total;side.count++;}}
    return stats;
  }
  // 팀 대결을 끝냅니다. winner가 'blue'·'white'이면 그 팀이 먼저 목표 스푼에 닿은 것이고, null이면 승부 없음입니다.
  // 승리 팀에서 후원한 참가자에게는 1등 보상(PT·EXP)을 주고, 진 팀이 이긴 팀에 줄 스푼은 봇이 옮길 수 없어 '선물 약속' 안내만 합니다.
  finishTeamBattle(r,now,winner){
    const b=r.battle,s=r.settings,stats=this.teamStats(b),label={blue:'청팀',white:'백팀'};
    delete r.battle;
    const participants=Object.keys(b.participants).length;
    r.lastBattle={id:b.id,mode:'team',endedAt:now,participants,target:b.target,winner,blue:stats.blue.total,white:stats.white.total};
    if(!winner){
      this.store.log(r.id,'system','battle-result',{battle:b.id,mode:'team',participants,winner:null,blue:stats.blue.total,white:stats.white.total},now);
      return {id:b.id,text:`⚔️ 팀 대결 종료 · ${n(b.target)}스푼에 먼저 닿은 팀이 없어요 (청팀 ${n(stats.blue.total)} · 백팀 ${n(stats.white.total)}) · 보상 없음`};
    }
    let rewarded=0;
    for(const [id,member] of Object.entries(b.participants)){
      if(member.team!==winner||member.total<1)continue;
      const u=r.users[id];let pt=s.battleFirstPt,exp=s.battleFirstExp;
      // 보유량이 정수 범위를 넘는 경우에는 그 사람의 보상만 건너뜁니다.
      if(!u||!Number.isSafeInteger(u.pt+pt)||!Number.isSafeInteger(u.exp+exp)){pt=0;exp=0;}else{u.pt+=pt;u.exp+=exp;}
      this.store.log(r.id,id,'battle',{battle:b.id,mode:'team',team:winner,rank:1,total:member.total,pt,exp},now);
      rewarded++;
    }
    this.store.log(r.id,'system','battle-result',{battle:b.id,mode:'team',participants,winner,blue:stats.blue.total,white:stats.white.total,rewarded},now);
    const prize=`${s.battleFirstPt>0?`+${n(s.battleFirstPt)}PT`:''}${s.battleFirstExp>0?`+${n(s.battleFirstExp)}EXP`:''}`;
    const reward=rewarded&&prize?`\n승리 팀 후원자 ${n(rewarded)}명 ${prize}`:'';
    const gift=s.battleTeamGiftSpoons>0?`\n🎁 선물 약속: 진 팀이 이긴 팀에 ${n(s.battleTeamGiftSpoons)}스푼 (직접 전달·이긴 팀끼리 나눠 가져요)`:'';
    return {id:b.id,text:`🏆 ${label[winner]} 승리! 먼저 ${n(b.target)}스푼 달성 (청팀 ${n(stats.blue.total)} · 백팀 ${n(stats.white.total)})${reward}${gift}`,winner};
  }
  // 시간이 다 된 대결을 끝냅니다. (스케줄 점검에서 주기적으로 호출합니다) 끝낸 경우 결과를, 아니면 null을 돌려줍니다.
  battleTick(r,now){
    if(r.battle?.status==='open'&&now>=r.battle.endsAt)return this.finishBattle(r,now);
    return null;
  }
  // 후원 알림이 들어오면, 후원자가 진행 중인 대결의 참가자일 때만 후원 스푼을 합산합니다.
  // 참가한 뒤의 후원만 합산하고, 같은 후원 알림은 한 번만 반영합니다. 합산했으면 true를 돌려줍니다.
  battleDonation(roomId,event){return this.battleDonationDetail(roomId,event).counted;}
  // 합산했는지(counted)와, 이 후원으로 팀 대결이 끝났다면 그 결과(ended)를 함께 돌려줍니다.
  // 팀 대결은 팀 합계가 목표 스푼 이상이 되고 양 팀에 1명 이상 있을 때 그 팀이 바로 이깁니다.
  battleDonationDetail(roomId,event){
    const none={counted:false,ended:null};
    const room=this.store.load(roomId);
    if(!room||!room.settings.battleEnabled||room.battle?.status!=='open')return none;
    const amount=Number(event.amount),uid=event.user?.id;
    if(!event.id||uid===undefined||uid===null||String(uid)===''||!Number.isSafeInteger(amount)||amount<1)return none;
    const eventId=`battle-donation:${event.id}`,now=this.now();
    let counted=false,ended=null;
    this.store.transaction(roomId,r=>{
      const b=r.battle;
      if(!b||b.status!=='open'||now>=b.endsAt)return;
      const p=b.participants[String(uid)];
      if(!p||this.store.db.prepare('SELECT 1 FROM events WHERE room=? AND id=?').get(roomId,eventId)||!Number.isSafeInteger(p.total+amount))return;
      p.total+=amount;p.lastAt=now;p.donations=(p.donations||0)+1;
      this.store.db.prepare('INSERT INTO events VALUES(?,?,?)').run(roomId,eventId,JSON.stringify({battleDonation:true}));
      counted=true;
      if(b.mode==='team'){
        const stats=this.teamStats(b);
        if(stats[p.team].total>=b.target&&stats.blue.count>0&&stats.white.count>0)ended=this.finishTeamBattle(r,now,p.team);
      }
    });
    return {counted,ended};
  }
  // '!대결' 명령 처리
  //  - 팀 대결(기본): DJ가 !대결 시작 [분] [목표스푼]으로 열고, 청취자가 !대결 청 / !대결 백으로 팀을 골라 참가합니다.
  //    참가한 뒤 DJ에게 후원한 스푼이 팀 합계에 더해지고, 목표 스푼(기본 100)에 먼저 닿은 팀이 이깁니다.
  //  - 개인 대결: !대결 개인 시작 [분]으로 열고, 참가는 !대결, 후원 합계가 큰 순서로 1·2·3등을 정합니다.
  //  - !대결 현황은 누구나, !대결 종료·취소는 DJ 전용입니다.
  battleCommand(r,e,bits,dj,now,answer){
    const s=r.settings;
    let sub=bits[0]||'',solo=false;
    // '!대결 개인 시작 5'처럼 앞에 '개인'이 붙으면 개인 대결 명령으로 봅니다.
    if(sub==='개인'){solo=true;bits=bits.slice(1);sub=bits[0]||'';}
    if(!s.battleEnabled)fail('후원 대결이 꺼져 있습니다. DJ 관리 화면의 게임 설정에서 켤 수 있어요.');
    const short=name=>[...String(name||'청취자')].slice(0,7).join('');
    const left=b=>`${Math.max(1,Math.ceil((b.endsAt-now)/60000))}분`;
    const labels={blue:'청팀',white:'백팀'};
    // 팀 이름 낱말을 청팀('blue')·백팀('white')으로 바꿉니다. 모르는 낱말이면 null입니다.
    // 예: '청팀'→'청'(끝의 '팀' 제거) → 'blue'. 영어는 소문자로 바꿔 비교하므로 'Blue'도 됩니다.
    const teamOf=word=>{const w=String(word||'').replace(/팀$/u,'').toLowerCase();return ['청','파랑','파란','블루','blue'].includes(w)?'blue':['백','흰','하양','화이트','white'].includes(w)?'white':null;};
    // 시간이 지났지만 아직 종료 처리되지 않은 대결은 곧 끝나므로 참가·후원을 받지 않습니다.
    const open=r.battle?.status==='open'&&now<r.battle.endsAt?r.battle:null;
    const usage='사용법: !대결 청 / !대결 백 (팀 선택) · !대결 현황 · DJ: !대결 시작 5 · !대결 종료 · !대결 취소 · !대결 개인 시작 5';
    if(['시작','종료','취소'].includes(sub)){
      if(!dj)fail('대결 시작·종료·취소는 DJ 전용입니다.');
      if(sub==='시작'){
        if(r.battle?.status==='open')fail('이미 진행 중인 대결이 있어요. !대결 종료 또는 !대결 취소 후 다시 시작하세요.');
        const minutes=bits[1]===undefined?s.battleMinutes:Number(bits[1]);
        if(!Number.isSafeInteger(minutes)||minutes<1||minutes>120)fail(`사용법: !대결 시작 5 (1~120분, 분을 생략하면 설정값 ${s.battleMinutes}분) · 목표 스푼: !대결 시작 5 100`);
        if(solo){
          r.battle={id:`battle-${now}`,status:'open',mode:'solo',startedAt:now,endsAt:now+minutes*60000,participants:{}};
          this.store.log(r.id,e.user.id,'battle-start',{minutes,mode:'solo'},now);
          return answer(`⚔️ 후원 대결 시작! ${minutes}분 · 참가는 !대결 · 참가 후 DJ에게 후원한 스푼 합계로 1·2·3등을 정해요`);
        }
        const target=bits[2]===undefined?s.battleTargetSpoons:Number(bits[2]);
        if(!Number.isSafeInteger(target)||target<1||target>1000000)fail(`목표 스푼은 1~1,000,000 사이의 정수로 입력하세요. 예: !대결 시작 5 100 (생략하면 설정값 ${n(s.battleTargetSpoons)}스푼)`);
        r.battle={id:`battle-${now}`,status:'open',mode:'team',startedAt:now,endsAt:now+minutes*60000,target,participants:{}};
        this.store.log(r.id,e.user.id,'battle-start',{minutes,mode:'team',target},now);
        return answer(`⚔️ 청팀 vs 백팀 대결 시작! ${n(target)}스푼을 먼저 모으는 팀이 승리 · ${minutes}분 · 팀 선택: !대결 청 / !대결 백`);
      }
      if(r.battle?.status!=='open')fail('진행 중인 대결이 없습니다.');
      if(sub==='취소'){
        this.store.log(r.id,e.user.id,'battle-cancel',{battle:r.battle.id},now);
        delete r.battle;
        return answer('⚔️ 후원 대결을 취소했어요. 보상은 지급하지 않습니다.');
      }
      return answer(this.finishBattle(r,now).text);
    }
    // 현황: 진행 중이면 현재 상황, 아니면 마지막 대결 결과를 보여 줍니다. DJ가 !대결만 입력해도 현황을 보여 줍니다.
    if(sub==='현황'||sub==='순위'||(dj&&!sub)){
      if(!open){
        const last=r.lastBattle;
        if(r.battle?.status==='open')return answer('⚔️ 대결 시간이 끝나 곧 결과를 발표해요.');
        if(!last)return answer('⚔️ 진행 중인 대결이 없어요. DJ가 !대결 시작으로 열 수 있어요.');
        if(last.mode==='team')return answer(`⚔️ 진행 중인 대결이 없어요 · 지난 팀 대결 ${last.winner?`${labels[last.winner]} 승리`:'승부 없음'} (청팀 ${n(last.blue)} · 백팀 ${n(last.white)} / 목표 ${n(last.target)}스푼)`);
        return answer(`⚔️ 진행 중인 대결이 없어요 · 지난 대결 ${last.void?'무효':last.ranking.map((x,i)=>`${i+1}등 ${short(x.name)} ${n(x.total)}스푼`).join(' · ')}`);
      }
      if(open.mode==='team'){
        const st=this.teamStats(open);
        return answer(`⚔️ 팀 대결 진행 중 · 청팀 ${n(st.blue.total)}/${n(open.target)}스푼(${n(st.blue.count)}명) vs 백팀 ${n(st.white.total)}/${n(open.target)}스푼(${n(st.white.count)}명) · 남은 ${left(open)}`);
      }
      const ranking=this.battleRanking(open),count=Object.keys(open.participants).length;
      return answer(`⚔️ 대결 진행 중 · 남은 ${left(open)} · 참가 ${n(count)}명${ranking.length?' · '+ranking.slice(0,3).map((x,i)=>`${i+1}위 ${short(x.name)} ${n(x.total)}스푼`).join(' / '):' · 아직 후원 없음'}`);
    }
    const team=teamOf(sub);
    if(sub&&!team)fail(usage);
    // 참가: 프로필이 없으면 만들고, 한 사람은 한 번만 참가합니다. DJ는 참가할 수 없습니다.
    if(!open)fail(r.battle?.status==='open'?'대결 시간이 끝나 곧 결과를 발표해요.':'진행 중인 대결이 없어요. DJ가 !대결 시작으로 열 수 있어요.');
    if(dj&&team)fail('DJ는 대결에 참가할 수 없어요. !대결 현황으로 확인하세요.');
    const id=String(e.user.id);
    let u=r.users[id];
    if(!u){u=freshUser(id,e.user.nickname||'청취자',dates(now).month);r.users[id]=u;}
    const joined=open.participants[id];
    if(open.mode==='team'){
      if(solo)fail('이번 대결은 팀전이에요. !대결 청 / !대결 백으로 팀을 골라 주세요.');
      if(!team)return answer('⚔️ 팀 대결에 참가하려면 !대결 청 또는 !대결 백으로 팀을 골라 주세요.');
      if(joined){
        if(joined.team===team)return answer(`${short(u.name)}님은 이미 ${labels[team]}이에요 · 현재 ${n(joined.total)}스푼`);
        if(joined.total>0)fail('이미 후원한 뒤에는 팀을 바꿀 수 없어요.');
        joined.team=team; // 아직 후원하지 않았다면 팀을 바꿀 수 있습니다.
      }else{
        if(Object.keys(open.participants).length>=100)fail('참가자가 가득 찼어요. (최대 100명)');
        open.participants[id]={name:u.name,joinedAt:now,total:0,lastAt:0,team};
      }
      const st=this.teamStats(open);
      // 한 팀이 혼자 목표를 넘겨 둔 상태에서 상대 팀에 첫 참가자가 생기면 바로 승부가 납니다.
      const winner=st.blue.count>0&&st.white.count>0?['blue','white'].find(side=>st[side].total>=open.target):null;
      if(winner)return answer(this.finishTeamBattle(r,now,winner).text);
      return answer(`⚔️ ${short(u.name)}님 ${labels[team]} 참가! 청팀 ${n(st.blue.count)}명 · 백팀 ${n(st.white.count)}명 · ${n(open.target)}스푼 먼저 모으는 팀 승리 · 남은 ${left(open)}`);
    }
    if(team)fail('이번 대결은 개인전이에요. !대결 로 참가하세요.');
    if(joined)return answer(`${short(u.name)}님은 이미 참가 중이에요 · 현재 ${n(joined.total)}스푼`);
    if(Object.keys(open.participants).length>=100)fail('참가자가 가득 찼어요. (최대 100명)');
    open.participants[id]={name:u.name,joinedAt:now,total:0,lastAt:0};
    return answer(`⚔️ ${short(u.name)}님 대결 참가! (참가 ${n(Object.keys(open.participants).length)}명) 지금부터 DJ에게 후원한 스푼이 합산돼요 · 남은 ${left(open)}`);
  }
  // ── 후원 보상 (후원자 복권 · 전체 복권) ──
  // 한 번에 기준 스푼(기본 10) 이상 후원한 '후원자 본인'에게 복권을 지급합니다. (설정에서 켠 경우에만 동작합니다.)
  // event: { id: 후원을 구별하는 값, amount: 후원 스푼 수, user: 후원자 { id, nickname } }
  // 같은 후원 알림이 다시 들어와도 한 번만 지급하고, 지급했을 때만 안내 문구를 돌려줍니다.
  donationDonorTickets(roomId,event){
    const none={text:null};
    const room=this.store.load(roomId),s=room?.settings;
    if(!room||!s.donationDonorTicketEnabled)return none;
    const amount=Number(event.amount),uid=event.user?.id;
    // 후원 스푼이 기준보다 적거나, 후원자를 알 수 없으면 아무것도 하지 않습니다.
    // '후원할 때마다' 지급이 켜져 있으면 1스푼 후원도 대상이고, 꺼져 있으면 기준 스푼 이상일 때만 지급합니다.
    const minimum=s.donationDonorTicketEvery?1:s.donationDonorTicketMin;
    if(!event.id||uid===undefined||uid===null||String(uid)===''||!Number.isSafeInteger(amount)||amount<minimum)return none;
    const count=s.donationDonorTicketCount,eventId=`donation-donor-ticket:${event.id}`,now=this.now();
    let result=null;
    try{
      this.store.transaction(roomId,r=>{
        // 이미 처리한 후원이면 다시 지급하지 않습니다.
        if(this.store.db.prepare('SELECT 1 FROM events WHERE room=? AND id=?').get(roomId,eventId))return;
        this.reset(r);
        const id=String(uid),nickname=typeof event.user.nickname==='string'&&event.user.nickname.trim()?event.user.nickname:'';
        // 아직 프로필이 없는 후원자는 프로필을 만들어서 복권을 받게 합니다.
        let u=r.users[id];
        if(!u){u=freshUser(id,nickname||'청취자',dates(now).month);r.users[id]=u;}
        else if(nickname)u.name=nickname;
        if(!Number.isSafeInteger(u.tickets+count))fail('복권 보유량이 처리 가능한 범위를 초과합니다.');
        u.tickets+=count;u.ticketRevision=(u.ticketRevision||0)+1;
        this.store.log(roomId,id,'ticket-grant',{count,balance:u.tickets,source:'donation',donor:true,amount},now);
        this.store.db.prepare('INSERT INTO events VALUES(?,?,?)').run(roomId,eventId,JSON.stringify({donationDonorTicket:true}));
        result={name:[...u.name].slice(0,20).join(''),balance:u.tickets};
      });
    }catch(error){
      // 후원 처리 전체를 막지 않도록 기록만 남기고 넘어갑니다.
      this.store.log(roomId,'system','donation-donor-ticket-failed',{message:error.message},now);
      return none;
    }
    if(!result)return none;
    return {text:`🎟️ ${result.name}님 ${n(amount)}스푼 후원! 복권 ${n(count)}장 지급 (보유 ${n(result.balance)}장)`,count,balance:result.balance};
  }
  // 큰 후원이 들어오면 등록된 모든 청취자에게 복권을 지급합니다. (설정에서 켠 경우에만 동작합니다.)
  // event: { id: 후원을 구별하는 값, amount: 후원 스푼 수, user: 후원자 }
  // 같은 후원 알림이 다시 들어와도 한 번만 지급하고, 지급했을 때만 채팅에 보낼 안내 문구를 돌려줍니다.
  donationTicketsToAll(roomId,event){
    const none={text:null};
    const room=this.store.load(roomId),s=room?.settings;
    if(!room||!s.donationTicketEnabled)return none;
    const amount=Number(event.amount);
    // 후원 스푼이 기준보다 적으면 아무것도 하지 않습니다.
    if(!event.id||!Number.isSafeInteger(amount)||amount<s.donationTicketMin)return none;
    const eventId=`donation-tickets:${event.id}`,count=s.donationTicketCount;
    let people=0;
    try{
      this.store.transaction(roomId,r=>{
        // 이미 처리한 후원이면 다시 지급하지 않습니다.
        if(this.store.db.prepare('SELECT 1 FROM events WHERE room=? AND id=?').get(roomId,eventId))return;
        people=this.grantTicketsToAll(r,count,user=>this.store.log(roomId,user.id,'ticket-grant',{count,balance:user.tickets,all:true,source:'donation',amount},this.now()));
        // 지급이 끝난 뒤에 '처리함' 표시를 남깁니다. 지급 중 오류가 나면 표시도 지급도 모두 취소됩니다.
        this.store.db.prepare('INSERT INTO events VALUES(?,?,?)').run(roomId,eventId,JSON.stringify({donationTickets:true}));
      });
    }catch(error){
      // 청취자가 없거나 보유 한도를 넘는 경우 등: 후원 처리 전체를 막지 않도록 기록만 남기고 넘어갑니다.
      this.store.log(roomId,'system','donation-tickets-failed',{message:error.message},this.now());
      return none;
    }
    if(!people)return none;
    const name=[...String(event.user?.nickname||'청취자')].slice(0,20).join('');
    return {text:`🎉 ${name}님의 ${n(amount)}스푼 후원! 모든 청취자 ${n(people)}명에게 복권 ${n(count)}장씩 지급했어요 🎟️`,people};
  }
  // 방에 등록된 모든 청취자에게 복권을 같은 수만큼 지급합니다. (채팅 명령과 웹 관리 화면이 함께 사용합니다.)
  // - count: 한 사람에게 줄 복권 수. 실수 방지를 위해 1~1,000장의 양의 정수만 허용합니다(회수는 지원하지 않습니다).
  // - record: 지급이 끝난 청취자마다 한 번씩 호출됩니다. 호출한 쪽이 자기 방식으로 기록(로그)을 남기는 데 씁니다.
  // 한 명이라도 보유량 한도를 넘으면 아무에게도 지급하지 않고 오류를 냅니다. 지급한 인원 수를 돌려줍니다.
  grantTicketsToAll(r,count,record){
    if(!Number.isSafeInteger(count)||count<1||count>ALL_TICKET_GRANT_MAX)fail(`전체 지급은 1~${n(ALL_TICKET_GRANT_MAX)}장 사이의 양의 정수만 가능합니다.`);
    // 달이 바뀌었으면 월간 초기화를 먼저 반영해야 지급한 복권이 바로 사라지지 않습니다.
    this.reset(r);
    const users=Object.values(r.users);
    if(!users.length)fail('지급할 청취자가 없습니다. 청취자가 !내정보를 입력하면 등록됩니다.');
    if(users.some(user=>!Number.isSafeInteger(user.tickets+count)))fail('복권 보유량이 처리 가능한 범위를 넘는 청취자가 있어 아무에게도 지급하지 않았습니다.');
    for(const user of users){
      user.tickets+=count;
      user.ticketRevision=(user.ticketRevision||0)+1;
      record(user);
    }
    return users.length;
  }
}
// ═══ 5. 모듈 바닥 도우미 ═══
// 전체 지급 때 한 사람에게 줄 수 있는 복권 수의 상한입니다. (한 번에 너무 많이 주는 실수를 막습니다.)
const ALL_TICKET_GRANT_MAX=1000;
// RuleError: '사용자에게 보여 줄 안내용' 오류. handle()이 이것만 잡아 안내 문구로 응답하고 변경을 되돌립니다.
// 다른 종류의 오류(진짜 버그)는 잡지 않고 위로 전파되어 트랜잭션이 취소됩니다.
class RuleError extends Error {}
// 규칙 위반을 알립니다: fail('사용법: …') → handle()이 잡아서 그 문구를 채팅 답변으로 사용
function fail(message){throw new RuleError(message);}
// 도우미 함수가 던진 안내 오류(잘못된 입력·개수 초과)를 채팅 답변으로 돌려줍니다.
function rule(fn){try{return fn();}catch(error){fail(error.message);}}
// 낚시 결과에 붙일 '누가 잡았는지' 표시를 만듭니다. 닉네임은 길면 14자까지만 보여 줍니다.
// mode: 'both' → 닉네임(@고유ID) / 'nickname' → 닉네임 / 'id' → @고유ID / 'off' → 표시 안 함(빈 글자)
function whoLabel(u,mode='both'){
  const nickname=[...String(u.name||'청취자')].slice(0,14).join('');
  if(mode==='off')return '';
  if(mode==='nickname')return nickname;
  if(mode==='id')return `@${u.id}`;
  return `${nickname}(@${u.id})`;
}
// 복권 보상 안내 문구입니다. 예: '+300 EXP +300 PT' / EXP·PT 모두 0이면 '보상 없음'
function prizeText(exp,pt){
  const parts=[];
  if(exp>0)parts.push(`+${n(exp)} EXP`);
  if(pt>0)parts.push(`+${n(pt)} PT`);
  return parts.join(' ')||'보상 없음';
}
// 양의 정수 입력 검사(예: 베팅 금액). 숫자가 아니거나 max 초과면 안내 오류를 던지고, 통과하면 숫자로 돌려줍니다.
function positive(text,max){if(!/^[1-9]\d*$/.test(String(text)))fail('양의 정수를 입력해주세요.');const v=Number(text);if(!Number.isSafeInteger(v)||v>max)fail(`최대 ${n(max)}까지 가능합니다.`);return v;}

