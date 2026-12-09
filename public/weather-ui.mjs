// public/weather-ui.mjs — 날씨 결과 HTML 생성(현재/주간 예보, 출처 표기)
// 서버 /api/lifestyle 의 응답을 받아 그리는 순수 함수입니다. 연결: community.mjs, travel-ui.mjs
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// 날씨 응답(data)을 HTML 로 만듭니다. 현재 날씨 또는 기간별(주간) 예보, 출처(기상청·Open-Meteo) 링크 포함. 서버 글자는 esc() 로 이스케이프합니다.
export function weatherHTML(data){
 const links={'기상청':'<a href="https://www.weather.go.kr/" target="_blank" rel="noopener noreferrer">기상청</a>','Open-Meteo':'<a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">Open-Meteo</a>'};
 const names=data.sources?.length?data.sources:[data.source||'Open-Meteo'],source=names.map(name=>links[name]||esc(name)).join(' + '),mixed=names.length>1;
 if(!data.period||data.period==='current')return `<p class="small">${esc(data.note)} 출처: ${source} · ${esc(data.items[0]?.time?.replace('T',' '))} KST</p><div class="weather-grid">${data.items.map(x=>`<article><strong>${esc(x.region)}</strong><span>${esc(x.temperature)}℃</span><small>${esc(x.condition)}</small></article>`).join('')}</div>`;
 const heading=`${data.label} ${data.scope==='districts'?'전국 지역별':'전국'} 날씨 · ${data.start} ~ ${data.end}`;
 const cell=day=>!day?.available?'<span class="weather-unavailable">예보 미제공</span>':`<strong>${esc(day.condition)}</strong><span>${esc(day.min)}~${esc(day.max)}℃</span><small>강수 ${day.rainChance===null?'미제공':esc(day.rainChance)+'%'}${day.partial?' · 남은 시간 기준':''}${day.past?(day.stored?' · 저장된 예보값':' · 과거 모델자료'):(mixed&&day.source==='Open-Meteo'?' · Open-Meteo':'')}</small>`;
 const note=`<p class="small">${esc(data.note)} 출처: ${source} · 한국 시간 기준 · 조회 ${esc(new Date(data.updatedAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'}))}</p>`;
 if(data.dates.length===1)return `<h3>${esc(heading)}</h3>${note}<div class="weather-grid">${data.items.map(item=>`<article><strong>${esc(item.displayName||item.region)}</strong>${cell(item.days[0])}</article>`).join('')}</div>`;
 return `<h3>${esc(heading)}</h3>${note}<p class="small">휴대폰에서는 표를 좌우로 밀어 일주일 예보를 확인하세요. 각 칸은 최저~최고 기온과 강수확률입니다.</p><div class="weather-week-scroll" role="region" aria-label="주간 전국 날씨 표, 좌우로 이동" tabindex="0"><table class="weather-week"><thead><tr><th scope="col">지역</th>${data.dates.map(date=>`<th scope="col">${esc(date.slice(5))}<br>${esc(new Date(date+'T00:00:00Z').toLocaleDateString('ko-KR',{weekday:'short',timeZone:'UTC'}))}</th>`).join('')}</tr></thead><tbody>${data.items.map(item=>`<tr><th scope="row">${esc(item.displayName||item.region)}</th>${item.days.map(day=>`<td${day.past?' class="weather-past"':''}>${cell(day)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}
