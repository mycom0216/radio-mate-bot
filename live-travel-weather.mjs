// [live-travel-weather.mjs] 개발용 점검 스크립트: 기상청(KMA_SERVICE_KEY)·네이버 검색 키로 날씨 문구와 여행 정보(관광/숙박/교통/옷차림)를 실제로 조회해 소요 시간과 결과를 출력합니다.
// 운영 코드가 아니며 키 값은 출력하지 않습니다.
import assert from 'node:assert/strict';
import {Lifestyle,assistantRequest} from './lifestyle.mjs';
const env=process.env,service=new Lifestyle({weatherSource:'kma',kmaKey:env.KMA_SERVICE_KEY,clientId:env.NAVER_CLIENT_ID,clientSecret:env.NAVER_CLIENT_SECRET,provider:env.NAVER_SEARCH_PROVIDER||'hub'});
for(const phrase of ['!이번주 대한민국 각 지역별 전국날씨','!다음주 각 지역별 전국날씨','!날씨 서울 강남구 다음주']){const start=Date.now(),reply=await service.answer(assistantRequest(phrase));assert.match(reply,/Open-Meteo|기상청/);assert.ok(reply.length<=200);console.log(JSON.stringify({phrase,ms:Date.now()-start,reply}));}
for(const kind of ['관광','숙박','교통','계절옷차림','여행']){const start=Date.now(),data=await service.travel({region:'서울 강남구',kind,period:'nextWeek'});console.log(JSON.stringify({kind,ms:Date.now()-start,sections:data.sections.map(section=>({kind:section.kind,count:section.items.length,first:section.items[0]?.title})),weatherDays:data.weather?.items[0]?.days.filter(day=>day.available).length,clothing:data.clothing.forecastTip,partial:data.partial}));}
