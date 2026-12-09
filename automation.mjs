// [automation.mjs] "자동 운영" 프리셋 켜기/끄기.
// 주요 export: setAutomation(room, enabled, now) -> 상태가 실제로 바뀌면 true.
// 연결: server.mjs의 자동 운영 설정 라우트가 방 데이터를 이 함수로 바꿉니다(저장은 호출한 쪽이 트랜잭션으로 처리).
// 알아둘 점: 켤 때 이전 설정값을 previous에, 켠 직후 값을 applied에 보관합니다. 끌 때는 "여전히 applied와 같은 값"인 항목만 previous로 되돌려, 그 사이 DJ가 직접 바꾼 설정은 덮어쓰지 않습니다.
// A DJ can opt into the operating profile without losing their previous settings.
// 자동 운영이 건드리는 설정 항목들. 켜고 끌 때 백업/복원 대상이 되는 목록입니다.
const fields=['attendance','requests','listenRewards','listenMinutes','listenTickets','listenDailyCap','affinityNotices','quiz','autoQuizEnabled','autoQuizMinutes','introEnabled','likeGreetingEnabled'];
// room: 방 데이터 객체(직접 수정됨), enabled: true/false(불리언만 허용), now: 시각. 이미 그 상태면 false(변경 없음). 설정을 바꾸면 settingsRevision을 올려 화면이 변경을 알아채게 합니다.
export function setAutomation(room,enabled,now=Date.now()){
 if(typeof enabled!=='boolean')throw Error('자동 운영 ON/OFF를 확인해주세요.');
 if(enabled){if(room.automation?.enabled)return false;room.automation={enabled:true,previous:Object.fromEntries(fields.map(key=>[key,room.settings[key]])),enabledAt:now};
  Object.assign(room.settings,{attendance:true,requests:true,listenRewards:true,listenMinutes:5,listenTickets:1,listenDailyCap:100,affinityNotices:true,introEnabled:true,likeGreetingEnabled:true});
  if(room.settings.quizQuestions?.length){room.settings.quiz=true;room.settings.autoQuizEnabled=true;room.settings.autoQuizMinutes=10;room.autoQuizDueAt=now;}room.automation.applied=Object.fromEntries(fields.map(key=>[key,room.settings[key]]));
 }else{if(!room.automation?.enabled)return false;for(const [key,value]of Object.entries(room.automation.previous||{}))if(fields.includes(key)&&value!==undefined&&room.settings[key]===room.automation.applied?.[key])room.settings[key]=value;room.automation={enabled:false,disabledAt:now};delete room.autoQuizDueAt;delete room.autoQuizPending;delete room.autoQuizRound;}
 room.settingsRevision=(room.settingsRevision||0)+1;return true;
}
