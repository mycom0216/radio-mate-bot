// demo: 로컬 연습 모드, configured/hasToken: 스푼 앱 설정·동의 토큰 보관 여부, room: 방 데이터, backups: 설정 백업 개수, logs: 최근 활동 기록, publicUrl: 공유용 주소, weather: 날씨 수집 상태.
// [diagnostics.mjs] 관리 화면 "상태 점검" 카드 목록을 만드는 순수 함수.
// 주요 export: buildDiagnostics(...) -> {checkedAt, checks:[{id,status,title,detail}]}. status는 pass(정상)/info(참고)/warn(주의).
// 연결: server.mjs의 진단 API가 방 상태·설정·최근 로그를 넘겨 호출합니다. 네트워크·DB 접근이 없는 순수 함수라 테스트하기 쉽습니다.
// 알아둘 점: "설정되어 있음"만 확인할 뿐 실제 방송에서 동작함을 보증하지 않으므로 문구도 그렇게 씁니다. 토큰·키 값 자체는 절대 detail에 넣지 않고 설정 여부만 다룹니다.
export function buildDiagnostics({demo,configured,hasToken,room,backups=0,logs=[],now=Date.now(),publicUrl='',voiceEnabled=false,youtubeConfigured=false,weather=null}){
 // 공유 주소가 localhost가 아닌 HTTPS인지 판정(외부 기기에서 마이크·접속이 되려면 필요).
 let publicHttps=false;try{const url=new URL(publicUrl);publicHttps=url.protocol==='https:'&&!['localhost','127.0.0.1','[::1]'].includes(url.hostname);}catch{}
 const checks=[
  {id:'mode',status:demo?'info':'pass',title:demo?'지금은 로컬 연습 공간이에요':'DJ 방송 관리 공간이에요',detail:demo?'여기서 실행한 테스트 명령은 실제 스푼 채팅에 전송되지 않습니다.':'연결 동의한 방송의 상태를 확인합니다.'},
  {id:'account',status:configured&&hasToken?'pass':demo?'info':'warn',title:configured&&hasToken?'스푼 연결 동의 정보가 저장되어 있어요':'스푼 연결 준비가 필요해요',detail:configured&&hasToken?'저장 여부를 확인했습니다. 실제 토큰 갱신과 채팅 송신 성공은 방송에서 별도 확인하세요.':demo?'연습은 바로 사용할 수 있습니다. 실방송에는 개발자 앱 설정과 DJ 계정 동의가 필요합니다.':'개발자 앱 설정과 DJ 계정 연결을 확인해 주세요.'},
  {id:'live',status:room.live?'pass':'info',title:room.live?'방송 이벤트를 수신 중이에요':'현재 연결된 실방송이 없어요',detail:room.live?'실제 채팅 수신·전송은 연결 상태와 권한에 따라 달라집니다.':'방송 시작과 연결 상태를 확인하세요. 연습 모드에서는 정상적인 상태입니다.'},
  {id:'quiet',status:room.settings.quiet?'warn':'pass',title:room.settings.quiet?'조용 모드가 켜져 있어요':'게임·자동 안내가 응답할 수 있는 설정이에요',detail:room.settings.quiet?'게임 명령과 주기 안내가 멈춥니다. 필요할 때 조용 모드를 해제하세요.':'개별 게임의 ON/OFF와 개인 대기시간은 별도로 적용됩니다.'},
  {id:'golden',status:room.settings.fishing&&room.settings.goldenPolicy==='pending'?'warn':'info',title:room.settings.goldenPolicy==='pending'?'황금주사위 보상 정책이 보류 상태예요':'황금주사위 보상 한도 정책이 선택되어 있어요',detail:room.settings.goldenPolicy==='pending'?'해당 물고기를 잡아도 보상은 자동 지급되지 않습니다. 게임 설정에서 정책을 확인하세요.':'선택한 낚시·전체 PT 한도에 따라 처리됩니다.'},
  {id:'public',status:publicHttps?'pass':'info',title:publicHttps?'공유용 주소가 HTTPS로 설정되어 있어요':'다른 기기에서 쓸 공유 주소가 필요해요',detail:publicHttps?'주소 형식만 확인했습니다. 실제 외부 접속과 마이크 동작은 별도 확인이 필요합니다.':'localhost 접수 링크는 같은 PC에서만 쓸 수 있습니다. 외부 접수에는 공용 HTTPS가 필요합니다.'},
  {id:'backups',status:backups?'pass':'info',title:backups?`설정 백업 ${backups}개가 있어요`:'아직 설정 백업이 없어요',detail:'설정 백업에는 청취자 잔액과 음성 파일이 포함되지 않습니다. 전체 복구에는 별도 데이터 백업이 필요합니다.'}
 ];
 // 최근 24시간 내 채팅 전송 실패 기록 수.
 const failures=logs.filter(l=>l.type==='chat-send-failed'&&l.time>=now-86400000).length;
 checks.push({id:'delivery',status:failures?'warn':'info',title:failures?`최근 기록에서 전송 실패 ${failures}건을 확인했어요`:'최근 기록에서 채팅 전송 실패를 찾지 못했어요',detail:'최근 200개 활동 기록 중 24시간 이내 건을 확인합니다. 실패가 없다는 사실만으로 실방송 검증 완료를 뜻하지는 않습니다.'});
 checks.push({id:'voice',status:voiceEnabled?'pass':'info',title:voiceEnabled?'음성메시지 접수가 열려 있어요':'음성메시지 접수가 닫혀 있어요',detail:voiceEnabled?'청취자는 !보이스카드로 접수 링크를 받을 수 있습니다. 마이크 녹음과 실제 청취는 기기에서 확인해 주세요.':'음성메시지 메뉴에서 접수 시작을 누르세요. 스푼 앱 내부 보이스카드와는 별도 수신함입니다.'});
 checks.push({id:'youtube',status:youtubeConfigured?'pass':'info',title:youtubeConfigured?'YouTube 제목 검색 키가 설정되어 있어요':'YouTube 제목 자동 검색 키가 없어요',detail:youtubeConfigured?'설정 여부만 확인했습니다. 키의 권한과 검색 한도는 실제 검색 시 확인합니다.':'YouTube 링크 신청은 재생할 수 있습니다. 제목만 신청한 곡은 검색 후 영상 연결을 하거나 서버에 검색 키를 설정하세요.'});
 // 날씨 출처가 기상청(kma)일 때만 RSS/API/중기예보 상태를 세분해 안내합니다. KST는 UTC+9 시간 더하기로 표시.
 if(weather?.source==='kma'){
  const kst=ms=>ms?new Date(ms+9*3600000).toISOString().slice(5,16).replace('T',' ')+' KST':'아직 없음';
  const failing=weather.hourly.failing||[],viaApi=weather.hourly.viaApi||[],bad=!weather.hourly.ok,apiOnly=bad&&failing.every(id=>viaApi.includes(id)),midBad=weather.mid.enabled&&!weather.mid.ok;
  checks.push({id:'weather',status:bad&&!apiOnly||midBad?'warn':apiOnly?'info':'pass',title:apiOnly?'기상청 RSS 대신 단기예보 API로 날씨를 받고 있어요':bad?'기상청 날씨 자료를 받지 못하고 있어요':midBad?'기상청 중기예보를 받지 못하고 있어요':'날씨는 기상청 자료로 안내하고 있어요',detail:apiOnly?`RSS 오류(${failing.slice(0,3).join('·')}): ${weather.hourly.lastError}. 서비스키로 단기예보 API가 대신 받고 있어 안내에는 문제가 없고, RSS가 돌아오면 자동으로 되돌아갑니다.`:bad?`최근 오류(${failing.slice(0,3).join('·')}): ${weather.hourly.lastError}. 저장된 자료나 Open-Meteo로 보충하며 채팅에 출처가 표시됩니다.`:midBad?`최근 오류: ${weather.mid.lastError}. 다음 주 이후 날짜는 Open-Meteo로 보충합니다.`:`동네예보 마지막 수집 ${kst(weather.collectedAt||weather.hourly.lastOk)} · 중기예보 ${weather.mid.enabled?'정상(서비스키로 단기예보 API·현재 기온 실황도 사용)':'서비스키가 없어 다음 주 이후는 Open-Meteo로 보충'}.`});
 }else if(weather?.source==='openmeteo')checks.push({id:'weather',status:'info',title:'날씨는 Open-Meteo 모델 자료예요',detail:'WEATHER_SOURCE를 kma로 바꾸면 기상청 자료를 사용합니다.'});
 return {checkedAt:now,checks};
}
