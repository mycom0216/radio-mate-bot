// public/dining-ui.mjs — 맛집·카페 '전국 바로 찾기' 안내 상자(HTML 생성 + 이벤트 연결)
// community.mjs 의 생활 정보 화면에서 사용하며, 데이터는 dining-guide.mjs 에서 가져옵니다. 이 파일은 직접 서버를 호출하지 않고 검색 폼 값만 채웁니다.
import {diningRegions,diningAreaCount,foodTypes,cafeTypes,foodTourIdeas,foodTourSource} from './dining-guide.mjs';
// HTML 이스케이프(community.mjs 와 같은 규칙). 템플릿에 들어가는 모든 문자열 값에 사용합니다.
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// 음식/카페 종류 <option> 목록 HTML. kind 가 '카페'면 카페 종류, 아니면 음식 종류.
export const foodOptions=(kind='맛집')=>'<option value="">종류 전체</option>'+(kind==='카페'?cafeTypes:foodTypes).map(x=>`<option>${esc(x)}</option>`).join('');
// '전국 17개 시·도 바로 찾기' 상자 HTML(시·도 선택 + 지역 버튼 + 음식 여행 예시).
// 이 상자의 id/data 속성(dining-province, dining-areas, dining-selection, data-food-tour)은 아래 bindDiningGuide 가 찾는 이름과 같아야 합니다. 상자는 open 으로 기본 펼침 상태입니다.
export function diningGuideHTML(){
 return `<details class="dining-guide" open><summary>전국 17개 시·도 · ${diningAreaCount}개 지역 바로 찾기</summary><p class="small">여행할 지역을 골라 검색칸에 넣어보세요. 지역 목록은 검색 출발점이며 업체 추천·평가 목록이 아닙니다.</p><label class="field">시·도<select id="dining-province">${diningRegions.map(x=>`<option>${esc(x.name)}</option>`).join('')}</select></label><div id="dining-areas" class="dining-chips" aria-label="세부 지역"></div><p class="small">음식 여행 아이디어 · <a href="${foodTourSource}" target="_blank" rel="noopener noreferrer">문체부·한국관광공사 발표 참고 ↗</a></p><div class="dining-chips">${foodTourIdeas.map(x=>`<button type="button" data-food-tour="${esc(x.region+' '+x.food)}">${esc(x.region+' '+x.food)}</button>`).join('')}</div><p id="dining-selection" class="small" role="status"></p></details>`;
}
// diningGuideHTML 이 그린 상자에 이벤트를 연결: 시·도를 고르면 지역 버튼이 바뀌고, 지역 버튼을 누르면 검색 폼(region)에 값을 채웁니다.
// host 안에 #places-form(community.mjs 의 검색 폼)과 diningGuideHTML 상자가 이미 그려져 있어야 합니다(없으면 null 접근 오류). 이 함수는 폼 값만 채우고 검색 자체는 사용자가 '추천 장소 찾기'를 눌러야 실행됩니다.
export function bindDiningGuide(host){
 const form=host.querySelector('#places-form'),province=host.querySelector('#dining-province'),areas=host.querySelector('#dining-areas');
 // 선택한 지역을 검색 폼의 region 칸과 안내 문구에 반영합니다.
 const fill=value=>{form.elements.region.value=value;host.querySelector('#dining-selection').textContent=`${value} 선택 · 아래 추천 장소 찾기를 눌러주세요.`;};
 // 선택한 시·도의 세부 지역 버튼을 다시 그립니다(버튼의 data-dining-region 은 '시도 지역' 형태).
 const paint=()=>{const entry=diningRegions.find(x=>x.name===province.value);areas.innerHTML=entry.areas.map(x=>`<button type="button" data-dining-region="${esc(entry.name+' '+x)}">${esc(x)}</button>`).join('');};
 province.addEventListener('change',()=>{paint();fill(province.value);});
 // 지역 버튼은 동적으로 다시 그려지므로 각 버튼이 아닌 컨테이너 하나에서 이벤트 위임으로 처리합니다.
 areas.addEventListener('click',e=>{const button=e.target.closest('[data-dining-region]');if(button)fill(button.dataset.diningRegion);});
 // 음식 여행 예시 버튼: 종류를 '맛집'으로 고정하고 음식 선택 목록을 전체로 되돌린 뒤 '지역 음식' 문구를 검색칸에 넣습니다.
 host.querySelectorAll('[data-food-tour]').forEach(button=>button.addEventListener('click',()=>{form.elements.placeKind.value='맛집';form.elements.foodType.innerHTML=foodOptions();fill(button.dataset.foodTour);}));
 // 찾을 곳을 맛집/카페로 바꾸면 음식 종류 목록도 해당 종류로 바꿉니다.
 form.elements.placeKind.addEventListener('change',()=>{form.elements.foodType.innerHTML=foodOptions(form.elements.placeKind.value);});
 // 처음 선택된 시·도의 지역 버튼을 한 번 그려 둡니다.
 paint();
}
