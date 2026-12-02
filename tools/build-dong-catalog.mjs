// 기상청 날씨누리의 행정구역(시·도 → 시·군·구 → 읍·면·동) 목록을 내려받아 weather-dongs.json을 만듭니다.
// 개발자가 가끔 한 번 실행하는 도구이며(서버 실행 중에는 호출하지 않음), 요청 사이에 간격을 둡니다.
// 사용: node tools/build-dong-catalog.mjs
import {writeFileSync} from 'node:fs';
const BASE='https://www.weather.go.kr/w/rest/zone/dong.do';
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function zones(params){
  for(let attempt=1;attempt<=4;attempt++){
    try{
      const res=await fetch(`${BASE}?${new URLSearchParams(params)}`,{headers:{Accept:'application/json','X-Requested-With':'XMLHttpRequest'}});
      if(!res.ok)throw Error('HTTP '+res.status);
      const rows=await res.json();if(!Array.isArray(rows))throw Error('배열이 아닌 응답');
      await sleep(120);return rows;
    }catch(error){if(attempt===4)throw error;await sleep(1000*attempt);}
  }
}
const num=value=>{const n=Number(value);return Number.isFinite(n)?n:null;};
const wides=await zones({type:'WIDE'}),rows=[];
for(const wide of wides){
  const cities=await zones({type:'CITY',wideCode:wide.code});
  for(const city of cities){
    const dongs=await zones({type:'DONG',wideCode:wide.code,cityCode:city.code});
    for(const dong of dongs){
      const nx=num(dong.x),ny=num(dong.y),lat=num(dong.lat),lon=num(dong.lon);
      if(nx===null||ny===null||lat===null||lon===null)continue;
      rows.push([wide.name,city.name,dong.name,dong.code,nx,ny,Math.round(lat*1e6)/1e6,Math.round(lon*1e6)/1e6]);
    }
  }
  console.error(wide.name,cities.length,'개 시·군·구 · 누적',rows.length,'개 동');
}
writeFileSync(new URL('../weather-dongs.json',import.meta.url),JSON.stringify({source:BASE,retrievedAt:new Date().toISOString(),columns:['sido','sigungu','dong','code','nx','ny','lat','lon'],rows}));
console.error('완료:',rows.length,'개');
