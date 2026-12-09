// 신규 청취자 자동 안내: 방에 처음 온(프로필이 없는) 청취자가 첫 채팅을 하면, 봇이 "!시작" 3단계 안내를 딱 한 번 보냅니다.
//
// 왜 기본이 꺼져 있나: 봇이 말을 더 하게 되는 기능이라서, 말수가 많다는 의견이 있었던 방에서는 DJ가 직접 켜야 합니다.
//   · 켜기/끄기/확인: 방송 채팅 !신규안내 켜기|끄기|상태 (DJ 전용)  →  r.newcomerGuide (true/false)
//   · 한 사람에게는 평생 한 번만: r.guided = { 사용자ID: 날짜 } 로 기억(최대 GUIDED_MAX 명, 넘으면 오래된 순으로 정리)
//   · 선택적 발언: outbox 키가 'guide:...' 라서 시간당 상한(!봇상한)이 차면 자동으로 건너뜁니다. (bot-volume.mjs OPTIONAL_PREFIXES)
//
// 조건(shouldGuide): 꺼져 있지 않고 · DJ 아님 · 조용 모드·봇 꺼짐 아님 · 아직 안내받지 않음 ·
//   방금 메시지가 명령어(!)가 아님 · 이 메시지를 처리하기 "전"에 프로필이 없었음(명령어로 이미 시작한 사람에게는 필요 없으니까).

import {startText} from './easy-help.mjs';

/** 안내받은 사람을 기억하는 최대 인원. 방송이 아주 오래돼도 방 데이터가 끝없이 커지지 않게 합니다. */
export const GUIDED_MAX=3000;

/** outbox 키: 같은 사람에게 두 번 쌓이지 않도록 사용자 ID 를 넣습니다. */
export function guideKey(userId){
  return 'guide:'+userId;
}

/**
 * 이 채팅에 신규 안내를 보낼까요?
 * @param {object} r      방 상태(r.newcomerGuide, r.guided, r.settings.quiet/botOff 를 읽음)
 * @param {object} info   {userId, message, isDj, hadProfile(처리 전 프로필 유무)}
 */
export function shouldGuide(r,{userId,message,isDj,hadProfile}){
  if(!r.newcomerGuide||isDj||hadProfile||!userId)return false;
  if(r.settings?.quiet||r.settings?.botOff)return false;
  const text=String(message||'').trim();
  if(!text||text.startsWith('!'))return false;
  return !(r.guided&&Object.hasOwn(r.guided,userId));
}

/** 안내했다고 기록합니다. 인원이 GUIDED_MAX 를 넘으면 가장 오래된 기록부터 지웁니다. */
export function markGuided(r,userId,day){
  const guided=r.guided&&typeof r.guided==='object'?r.guided:(r.guided={});
  guided[userId]=day;
  const ids=Object.keys(guided);
  if(ids.length>GUIDED_MAX){
    // 값이 날짜('YYYY-MM-DD')라 사전순이 곧 오래된 순. 초과분만큼 앞에서부터 삭제합니다.
    ids.sort((a,b)=>String(guided[a]).localeCompare(String(guided[b])));
    for(const id of ids.slice(0,ids.length-GUIDED_MAX))delete guided[id];
  }
}

/** 보낼 안내 문구: 쉬운 도움말의 3단계 안내와 같은 문구입니다. */
export function guideText(){
  return startText();
}
