// [weather-extras.mjs] 날씨 부가 기능: 체감온도, 시간별 예보, 우산·옷차림 안내, 어제 비교, 방송 브리핑, 일출·일몰, 도움말, 자동 안내 문구의 날씨 자리표시자 치환.
// 순수 함수만 두고(자료 조회는 lifestyle.mjs가 맡습니다) 모든 답은 스푼 채팅 200자 안에 들어오게 만듭니다. 시각은 모두 KST입니다.
// 주요 export: feelsLike, currentLine, outfitFor, outfitReply, nationalOutfitReply, hourlyReply, umbrellaReply, yesterdayReply, briefingReply,
// sunTimes/sunReply, weatherHelp, hasWeatherTokens/expandWeatherTokens
// 입력 자료 모양: rows = weather-kma.mjs의 시간별 예보 행 {date,hour(1~24),temp,pop,pty,wf,…}, item = 현재 날씨 {region,temperature,condition,feels,humidity,wind,…}
// 연결: lifestyle.mjs(weatherExtra·districtExtra·compareRegions)가 자료를 모아 이 함수들로 문장을 만들고, weather-kma.mjs(feelsLike 사용)와 travel.mjs(outfitFor 사용)도 가져다 씁니다.
// 날씨 부가 기능: 체감온도, 시간별 예보, 우산·옷차림 안내, 일출·일몰, 도움말.
// 순수 함수만 두고(자료 조회는 lifestyle.mjs가 맡습니다) 모든 답은 스푼 채팅 200자 안에 들어오게 만듭니다.
import {koreaDate,shiftDate} from './weather-periods.mjs';
// 시간별 예보 행의 시각(epoch ms). 예보의 hour는 1~24이고 24는 "다음 날 0시"이며, 날짜는 KST이므로 UTC로 환산하려고 9시간을 뺍니다.
const rowTime=row=>Date.parse(row.date+'T00:00:00Z')+row.hour*3600000-9*3600000; // hour 24 = 다음 날 0시
// 시각 숫자 두 자리 문자열. 24시는 00으로 표시합니다. 예: clock(9) → '09', clock(24) → '00'
const clock=hour=>String(hour===24?0:hour).padStart(2,'0');
// "12-10(목)" 같은 날짜 표시(월-일 + 요일 한 글자).
const dayLabel=date=>`${date.slice(5)}(${'일월화수목금토'[new Date(date+'T00:00:00Z').getUTCDay()]})`;
// 가장 많이 나온 값(동률이면 먼저 센 것). 비 오는 시간대 중 대표 날씨 문구를 고를 때 씁니다.
const commonest=values=>{const counts=new Map();for(const value of values)counts.set(value,(counts.get(value)||0)+1);return [...counts].sort((a,b)=>b[1]-a[1])[0]?.[0]??'';};
// !날씨 도움말 문구(스푼 채팅 한 건에 들어가도록 짧게 유지). 명령을 추가하면 이 문구도 함께 고치세요.
export const weatherHelp='날씨 안내 ♡ !날씨 서울 · !날씨 서울 부산 제주(여러 지역) · !날씨 서울 내일 / 이번주 / 다음주 · !브리핑 · !시간별 · !우산 · !옷차림 · !미세먼지 · !특보 · !어제 · !일출 (뒤에 지역을 붙여요) · !전국날씨. 지역을 빼면 기본 지역(서울)이에요.';

// 겨울철 체감온도(기상청 공식): 기온 10℃ 이하, 풍속 1.3m/s 이상일 때 13.12+0.6215T-11.37V^0.16+0.3965V^0.16T (V: km/h). 그 밖에는 null.
// 기상청 겨울철 체감온도 공식: 기온 10℃ 이하, 풍속 1.3m/s 이상일 때만 계산합니다(그 밖에는 null).
// 13.12+0.6215T-11.37V^0.16+0.3965V^0.16·T 에서 V는 시속(km/h)이라 풍속(m/s)에 3.6을 곱합니다. 소수 첫째 자리까지 반올림.
// 예: feelsLike(0, 5) → 약 -3.9, feelsLike(15, 5) → null(기온이 높음)
export function feelsLike(temp,wind){
 if(!Number.isFinite(temp)||!Number.isFinite(wind)||temp>10||wind<1.3)return null;
 const power=(wind*3.6)**0.16;return Math.round((13.12+0.6215*temp-11.37*power+0.3965*power*temp)*10)/10;
}
// 현재 날씨 한 줄. 지역 하나를 조회할 때(detail)만 체감온도(2℃ 이상 차이 아닌 1℃ 이상)·습도·바람을 덧붙입니다.
// 현재 날씨 한 줄. 예: "서울 3℃(체감 0.8℃) 맑음 · 습도 50% · 바람 3m/s". 체감·습도·바람은 지역 하나를 조회할 때(detail)만 덧붙이며,
// 체감온도는 실제 기온과 1℃ 이상 차이 날 때만 표시합니다.
export function currentLine(item,detail=false){
 const feels=detail&&Number.isFinite(item.feels)&&Math.abs(item.temperature-item.feels)>=1?`(체감 ${item.feels}℃)`:'';
 const extra=detail&&Number.isFinite(item.humidity)?` · 습도 ${item.humidity}%${Number.isFinite(item.wind)?` · 바람 ${item.wind}m/s`:''}`:'';
 return `${item.region} ${item.temperature}℃${feels} ${item.condition}${extra}`;
}

// 옷차림 구간표: [기준 기온(이상), 추천 옷]. 위에서부터 더운 순서이고 마지막은 -Infinity라 어떤 기온이든 맞습니다.
const OUTFITS=[[28,'민소매·반팔·반바지'],[23,'반팔·얇은 셔츠·반바지·면바지'],[20,'얇은 가디건·긴팔·면바지·청바지'],[17,'얇은 니트·맨투맨·가디건·청바지'],[12,'자켓·가디건·야상·스타킹·청바지'],[9,'자켓·트렌치코트·야상·니트·청바지'],[5,'코트·가죽자켓·히트텍·니트·레깅스'],[-Infinity,'패딩·두꺼운 코트·목도리·기모 제품']];
// 기온(체감이 있으면 체감)에 맞는 옷차림 문구. 예: outfitFor(25) → '반팔·얇은 셔츠·반바지·면바지', outfitFor(3) → '패딩·두꺼운 코트·목도리·기모 제품'
export const outfitFor=temp=>OUTFITS.find(([min])=>temp>=min)[1];
// 전국 옷차림: 시·도 대표 지점의 현재 기온(체감이 있으면 체감)으로 옷차림 구간별 지역을 묶어 보여 줍니다.
// 스푼 채팅은 200자까지라서, 길어지면 구간별 추천 문구를 줄이고(처음 항목만), 그래도 길면 맨 끝 출처 줄을 뺍니다.
export function nationalOutfitReply(items){
 const rows=items.map(item=>({region:item.region,temp:Number.isFinite(item.feels)?item.feels:item.temperature,raw:item.temperature})).filter(row=>Number.isFinite(row.temp));
 if(!rows.length)return null;
 const groups=new Map();
 for(const row of rows){const text=outfitFor(row.temp);if(!groups.has(text))groups.set(text,[]);groups.get(text).push(row.region);}
 // 따뜻한 구간부터 보여 주려고 OUTFITS 순서(더운 것 → 추운 것)를 따릅니다.
 const order=OUTFITS.map(([,text])=>text).filter(text=>groups.has(text));
 const temps=rows.map(row=>row.raw).filter(Number.isFinite),low=Math.min(...temps),high=Math.max(...temps);
 const build=(pick,footer)=>`전국 옷차림 · 지금 ${low}~${high}℃\n${order.map(text=>`${pick(text)} 추천: ${groups.get(text).join('·')}`).join('\n')}${footer?'\n기상청 · 시·도 대표 지점':''}`;
 for(const [pick,footer] of [[text=>text.split('·').slice(0,2).join('·'),true],[text=>text.split('·')[0],true],[text=>text.split('·')[0],false]]){
  const text=build(pick,footer);if([...text].length<=200)return text;
 }
 return [...build(text=>text.split('·')[0],false)].slice(0,199).join('')+'…';
}
// 한 지역의 옷차림 답변. 기준 기온은 체감온도(있으면)이고, 오늘 최저·최고 차이가 10℃ 이상이면 "일교차가 커요" 안내를 붙입니다.
export function outfitReply(name,{temp,feels,min,max}){
 const reference=Number.isFinite(feels)?feels:temp,now=`${temp}℃${Number.isFinite(feels)&&Math.abs(temp-feels)>=1?`(체감 ${feels}℃)`:''}`;
 const range=Number.isFinite(min)&&Number.isFinite(max)?` · 오늘 ${min}~${max}℃${max-min>=10?' · 일교차가 커요, 겉옷을 챙기세요':''}`:'';
 return `${name} 옷차림 · 지금 ${now}\n${outfitFor(reference)} 추천${range}\n기상청 · KST`;
}

// 앞으로 count개(기본 6개)를 step시간(기본 3시간) 간격으로 보여 줍니다. 자료가 없으면 null.
// 지금 이후의 예보만 쓰며 날짜가 오늘이 아니면 "내일 "/"MM-DD " 접두를 붙입니다.
export function hourlyReply(name,rows,now,{step=3,count=6}={}){
 const future=rows.filter(row=>rowTime(row)>now).sort((a,b)=>rowTime(a)-rowTime(b)),today=koreaDate(now),tomorrow=shiftDate(today,1);
 if(!future.length)return null;
 const picks=[];for(let i=0;i<future.length&&picks.length<count;i+=step)picks.push(future[i]);
 const label=row=>{const date=row.hour===24?shiftDate(row.date,1):row.date;return `${date===today?'':date===tomorrow?'내일 ':date.slice(5)+' '}${clock(row.hour)}시`;};
 return `${name} 시간별 예보 · ${today.slice(5)}\n${picks.map(row=>`${label(row)} ${row.temp}℃ ${row.wf}${Number.isFinite(row.pop)?' '+row.pop+'%':''}`).join('\n')}\n기상청 · KST`;
}

// 비·눈이 오는(pty>0) 시간대의 대표 날씨 문구와 시작·끝 시각. 없으면 null.
const wetSpan=items=>{const wet=items.filter(row=>row.pty>0);return wet.length?{word:commonest(wet.map(row=>row.wf)),from:wet[0].hour,to:wet.at(-1).hour}:null;};
// 하루 중 최대 강수확률(%) / 비 구간 문구 "비 09~15시".
const maxPop=items=>Math.max(0,...items.map(row=>row.pop).filter(Number.isFinite)),when=s=>`${s.word} ${clock(s.from)}${s.from===s.to?'':'~'+clock(s.to)}시`;
// 오늘 남은 시간의 우산 판단. 남은 예보가 없으면 null.
// 비·눈이 예보되면 "우산 챙기세요"(눈만이면 "미끄럼 조심"), 강수확률 40% 이상이면 "접이식 우산 하나", 그 외 "우산은 필요 없어요". 남은 예보가 없으면 null.
function todayVerdict(rows,now){
 const today=koreaDate(now),left=rows.filter(row=>row.date===today&&rowTime(row)>now);if(!left.length)return null;
 const span=wetSpan(left),pop=maxPop(left);
 return {span,pop,text:span?(/눈/.test(span.word)&&!/비/.test(span.word)?'눈이 와요, 미끄럼 조심하세요':'우산 챙기세요 ☂'):pop>=40?'접이식 우산 하나 챙기면 좋아요':'우산은 필요 없어요'};
}
// 우산 안내: 오늘 남은 시간·내일은 시간별 예보(rows)로, 그 뒤는 주간 예보에서 고른 비·눈 날짜(wetDays, 못 구했으면 null)로 알려 줍니다.
export function umbrellaReply(name,rows,now,wetDays=null){
 const today=koreaDate(now),tomorrow=shiftDate(today,1),next=rows.filter(row=>row.date===tomorrow),b=wetSpan(next),verdict=todayVerdict(rows,now),lines=[];
 if(!verdict)lines.push(`${name} 우산 · 오늘은 남은 예보가 없어요`);
 else lines.push(`${name} 우산 · 오늘 ${verdict.text} (${verdict.span?when(verdict.span)+' · ':'남은 시간 '}강수확률 최대 ${verdict.pop}%)`);
 if(next.length)lines.push(`내일 ${b?when(b):'비·눈 소식 없음'} (강수확률 최대 ${maxPop(next)}%)`);
 if(wetDays){const later=wetDays.filter(day=>day.date>tomorrow).slice(0,4);lines.push(later.length?'이후 비·눈: '+later.map(day=>dayLabel(day.date)).join(' · '):'이번 주·다음 주 이후 비·눈 소식은 없어요');}
 return lines.join('\n')+'\n기상청 · KST';
}

// 오늘-어제 기온 차이 문구. gap은 "4.5℃ 높아요/낮아요/같아요", vsYesterday는 "어제보다 2℃ 높음/낮음/어제와 같음".
const gap=(a,b)=>{const d=Math.round((a-b)*10)/10;return d===0?'같아요':`${Math.abs(d)}℃ ${d>0?'높아요':'낮아요'}`;};
const vsYesterday=(a,b)=>{const d=Math.round((a-b)*10)/10;return d===0?'어제와 같음':`어제보다 ${Math.abs(d)}℃ ${d>0?'높음':'낮음'}`;};
// 어제와 오늘 비교. yesterday: {min,max,source}(없으면 null), today: {min,max}.
// 어제 기록이 없으면 서버가 저장하기 시작한 날부터 비교할 수 있다고 안내합니다.
export function yesterdayReply(name,{yesterday,today}){
 if(!yesterday)return `${name} 어제 기록이 아직 없어요. 서버가 날씨를 저장한 날부터 비교할 수 있어요.`;
 const head=`${name} 어제 ${yesterday.min}~${yesterday.max}℃ (${yesterday.source})`;
 return today?`${head}\n오늘 ${today.min}~${today.max}℃ · 최고는 어제보다 ${gap(today.max,yesterday.max)}, 최저는 ${gap(today.min,yesterday.min)}\n기상청 · KST`:head;
}
// 방송 시작용 한 줄 브리핑: 현재(실황)·오늘 최저/최고(어제와의 차이)·우산 판단·일출/일몰·옷차림. 구하지 못한 항목은 건너뜁니다.
// 특보(alert)와 미세먼지(dust)는 이미 만들어진 한 줄 문구를 받아 그대로 넣습니다. 옷차림 기준 기온은 체감 → 현재 기온 → 오늘 최저·최고 평균 순으로 고릅니다.
export function briefingReply(name,{now,item,day,rows=[],lat,lon,yesterday=null,dust=null,alert=null}){
 const today=koreaDate(now),clockOf=minutes=>{const m=Math.round(minutes);return `${String(Math.floor(m/60)).padStart(2,'0')}:${String(m%60).padStart(2,'0')}`;};
 const feels=item&&Number.isFinite(item.feels)&&Math.abs(item.temperature-item.feels)>=1?`(체감 ${item.feels}℃)`:'';
 const verdict=todayVerdict(rows,now),sun=Number.isFinite(lat)&&Number.isFinite(lon)?sunTimes(lat,lon,today):null;
 const reference=item?(Number.isFinite(item.feels)?item.feels:item.temperature):day?(day.min+day.max)/2:null;
 return [`${name} 오늘 브리핑 · ${dayLabel(today)}`,alert||'',
  [item?`지금 ${item.temperature}℃${feels} ${item.condition}`:'',day?`최저 ${day.min} · 최고 ${day.max}℃${yesterday?` (${vsYesterday(day.max,yesterday.max)})`:''}`:''].filter(Boolean).join(' · '),
  [verdict?verdict.text+(verdict.span?` (${when(verdict.span)})`:''):'',sun?`일출 ${clockOf(sun.sunrise)} · 일몰 ${clockOf(sun.sunset)}`:''].filter(Boolean).join(' · '),
  dust||'',
  reference===null?'':`${outfitFor(reference)} 추천${day&&day.max-day.min>=10?' · 일교차 큼':''}`,
  '기상청 · KST'].filter(Boolean).join('\n');
}

// 일출·일몰(NOAA 태양 위치 계산식, 오차 1~2분). 반환은 자정부터의 분(KST 기준), 백야·극야이면 null.
// 계산 흐름: 현지 정오의 율리우스 세기(jc) → 태양 평균 황경·이심률·태양 중심차 → 겉보기 황경·황도 경사 → 적위(declination)와 균시차(equation)
// → 태양 고도 -0.833°(=90.833° 천정각, 대기 굴절·태양 반지름 보정)가 되는 시각각(half)을 구해 정오 ± half 가 일몰·일출입니다.
// cosine이 -1~1을 벗어나면 해가 지지 않거나 뜨지 않는 날입니다.
export function sunTimes(lat,lon,date,zone=9){
 const rad=Math.PI/180,deg=180/Math.PI,[year,month,day]=date.split('-').map(Number);
 const jc=(Date.UTC(year,month-1,day,12-zone)/86400000+2440587.5-2451545)/36525; // 현지 정오 기준 율리우스 세기
 const l0=(280.46646+jc*(36000.76983+jc*0.0003032))%360,mean=357.52911+jc*(35999.05029-0.0001537*jc),ecc=0.016708634-jc*(0.000042037+0.0000001267*jc);
 const center=Math.sin(mean*rad)*(1.914602-jc*(0.004817+0.000014*jc))+Math.sin(2*mean*rad)*(0.019993-0.000101*jc)+Math.sin(3*mean*rad)*0.000289;
 const omega=(125.04-1934.136*jc)*rad,apparent=l0+center-0.00569-0.00478*Math.sin(omega);
 const obliquity=23+(26+(21.448-jc*(46.815+jc*(0.00059-jc*0.001813)))/60)/60+0.00256*Math.cos(omega);
 const declination=Math.asin(Math.sin(obliquity*rad)*Math.sin(apparent*rad))*deg,y=Math.tan(obliquity*rad/2)**2;
 const equation=4*deg*(y*Math.sin(2*l0*rad)-2*ecc*Math.sin(mean*rad)+4*ecc*y*Math.sin(mean*rad)*Math.cos(2*l0*rad)-0.5*y*y*Math.sin(4*l0*rad)-1.25*ecc*ecc*Math.sin(2*mean*rad));
 const cosine=Math.cos(90.833*rad)/(Math.cos(lat*rad)*Math.cos(declination*rad))-Math.tan(lat*rad)*Math.tan(declination*rad);
 if(!(cosine>=-1&&cosine<=1))return null;
 const half=Math.acos(cosine)*deg*4,noon=720-4*lon-equation+zone*60;
 return {sunrise:noon-half,sunset:noon+half};
}
// 자동 안내 문구의 날씨 자리표시자를 보낼 때 실시간 정보로 바꿉니다. 예) "좋은 아침이에요 {브리핑 서울}" · "{미세먼지 부산}" · "{전국날씨}"
// 조회가 실패한 자리는 비우고, 전부 비면 빈 문자열(보내지 않음)을 돌려줍니다. 자리표시자가 없으면 문구를 그대로 돌려줍니다.
// {낱말 인자} 형태. 낱말은 아래 목록 중 하나여야 하며 중괄호 안에 다른 중괄호는 쓸 수 없습니다.
const TOKEN=/\{\s*(전국날씨|날씨|브리핑|우산|옷차림|시간별|일출|일몰|미세먼지|특보)([^{}]*)\}/gu;
// g(전역) 플래그가 붙은 정규식은 test()가 lastIndex를 기억해 결과가 번갈아 달라지므로, 검사용으로 g 없는 복사본을 따로 둡니다.
const TOKEN_TEST=new RegExp(TOKEN.source,'u');
export const hasWeatherTokens=text=>TOKEN_TEST.test(String(text)); // 자리표시자가 없으면 기다리지 않고 바로 보내도록(전송 타이밍을 바꾸지 않음) 먼저 확인합니다.
// answer(request)는 lifestyle.answer를 넘겨받아 자리표시자마다 !날씨 명령과 같은 요청({kind,arg})으로 조회합니다. 낱말이 '브리핑' 등이면 "인자 낱말" 꼴로 부가 기능 mode를 만듭니다.
// 결과는 200자(스푼 채팅 한도)로 잘라 돌려줍니다.
export async function expandWeatherTokens(text,answer){
 const source=String(text),matches=[...source.matchAll(TOKEN)];if(!matches.length)return source;
 let out='',last=0;
 for(const match of matches){
  out+=source.slice(last,match.index);last=match.index+match[0].length;
  const word=match[1],arg=match[2].trim();
  try{out+=String(await answer({kind:word==='전국날씨'?'전국날씨':'날씨',arg:['날씨','전국날씨'].includes(word)?arg:`${arg} ${word}`.trim()})??'');}catch{/* 조회 실패: 이 자리는 비웁니다 */}
 }
 return (out+source.slice(last)).trim().slice(0,200);
}
// 일출·일몰 안내 문구. 예: "서울 오늘 일출 07:35 · 일몰 17:20 · 낮 9시간 45분". 극야·백야면 계산할 수 없다고 안내합니다.
export function sunReply(name,lat,lon,date,label){
 const sun=sunTimes(lat,lon,date);if(!sun)return `${name} ${label} 해가 뜨고 지는 시각을 계산할 수 없어요.`;
 const at=minutes=>{const m=Math.round(minutes);return `${String(Math.floor(m/60)).padStart(2,'0')}:${String(m%60).padStart(2,'0')}`;},length=Math.round(sun.sunset-sun.sunrise);
 return `${name} ${label} 일출 ${at(sun.sunrise)} · 일몰 ${at(sun.sunset)} · 낮 ${Math.floor(length/60)}시간 ${length%60}분\n${date.slice(5)} · 천문 계산값(오차 1~2분)`;
}
