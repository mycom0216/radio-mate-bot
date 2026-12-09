// DJ 방송 연결 상태를 사람이 바로 이해할 수 있는 문장과 다음 할 일로 바꿉니다.
// 스푼 API(/v1/me)는 내부 계정 번호만 주므로, 화면에는 DJ가 입력한 @아이디나 방송 채팅에서 확인한 닉네임을 보여 줍니다.
// 방송 대기가 이 초 이상 이어지면 "다른 계정으로 동의했을 수 있음" 안내를 추가합니다.
export const WRONG_ACCOUNT_HINT_AFTER=60; // 방송을 기다린 지 이 초가 지나면 '다른 계정으로 동의했을 수 있음' 안내를 띄웁니다.

// 화면에 보여 줄 DJ 이름: 직접 입력한 @아이디 > 방송에서 확인한 태그 > 닉네임 > 방 이름 순.
export function djLabel(r){
  if(!r)return '연결된 DJ';
  if(r.spoonHandle)return '@'+r.spoonHandle;
  if(r.djProfile?.tag)return '@'+r.djProfile.tag;
  if(r.djProfile?.nickname)return r.djProfile.nickname;
  return r.name||'연결된 DJ';
}

// 연결 단계(phase)별 사용자 안내 문구. 값은 DJ 라벨을 받아 문장을 만드는 함수입니다.
const MESSAGES={
  connected:dj=>`${dj} 방송에 봇이 연결됐어요. 방송 채팅에 !도움말을 쳐 보세요.`,
  waiting:dj=>`${dj} 계정의 방송을 기다리는 중이에요. 방송을 켜면 10초 안에 자동으로 연결돼요.`,
  reconsent:()=>'스푼 연결 동의가 끝났거나 권한이 부족해요. 아래 "스푼 계정으로 연결하기"로 다시 동의해 주세요.',
  blocked:()=>'이 방송에서 봇이 강퇴·차단돼 있어요. 스푼 방송의 차단 목록에서 봇을 풀면 10초 안에 자동으로 다시 연결돼요.',
  replaced:()=>'다른 서버가 이 방송에 먼저 연결돼 있어요. "지금 바로 다시 확인"을 누르면 이 서버로 다시 연결해요.',
  retrying:()=>'스푼 서버와 연결이 잠시 불안정해요. 자동으로 다시 시도하고 있어요.',
  starting:()=>'연결을 준비하고 있어요…',
};

// info: spoon.connectionInfo(room) → {phase, since, lastCheck}
// 방 데이터(r)와 spoon.mjs의 연결 정보(info)를 합쳐 화면용 상태 객체를 만듭니다. 알 수 없는 phase는 starting으로 취급. waitingSeconds는 대기 경과 시간, hint는 오래 기다릴 때만 붙습니다.
export function connectionView(r,info,now=Date.now()){
  const dj=djLabel(r),connected=!!r?.live;
  const phase=connected?'connected':MESSAGES[info?.phase]?info.phase:'starting';
  const waitingSeconds=phase==='waiting'&&info?.since?Math.max(0,Math.round((now-info.since)/1000)):0;
  const view={dj,connected,phase,state:MESSAGES[phase](dj),waitingSeconds,managerReady:!!r?.presenceSeenAt,botFollowed:r?.botFollow?.status==='followed'};
  if(phase==='waiting'&&waitingSeconds>=WRONG_ACCOUNT_HINT_AFTER)view.hint=`방송을 이미 켰는데도 연결이 안 되면, 동의할 때 방송 계정이 아닌 다른 스푼 계정으로 로그인했을 수 있어요. 스푼에 ${r?.spoonHandle?'@'+r.spoonHandle:'방송하는 계정'}으로 로그인돼 있는지 확인한 뒤 "다른 계정으로 연결하기"로 다시 동의해 주세요.`;
  return view;
}
