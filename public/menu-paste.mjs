// 후원 메뉴판을 한 번에 붙여 넣을 때 쓰는 해석기입니다. (관리 화면·테스트 공용)
// 예)  🩷 Spoon Reaction 🩷        → 제목 (금액 줄보다 앞에 있는 첫 줄)
//      10─ 오이데 오이데🩷          → 10스푼: 오이데 오이데🩷
//      1,000 스푼 - 귀요미송        → 1000스푼: 귀요미송
export const MENU_TITLE_MAX=40;
export const MENU_TEXT_MAX=100;
const LINE=/^([0-9][0-9,]*)\s*(?:스푼|spoon)?\s*[─━—–\-:：·.)\]>~=|/]*\s*(.*)$/iu;

export function parseMenuPaste(input){
  const items=[],skipped=[];let title='';
  for(const raw of String(input??'').split(/\r?\n/u)){
    const line=raw.trim();if(!line)continue;
    const m=LINE.exec(line);
    if(m){
      const amount=m[1].replace(/,/gu,''),text=m[2].trim();
      if(!/^[1-9]\d*$/u.test(amount)||!Number.isSafeInteger(Number(amount)))skipped.push({line,reason:'금액'});
      else if(!text)skipped.push({line,reason:'문구 없음'});
      else if([...text].length>MENU_TEXT_MAX)skipped.push({line,reason:`${MENU_TEXT_MAX}자 초과`});
      else{const at=items.findIndex(item=>item.amount===amount);if(at>=0)items.splice(at,1);items.push({amount,text});}
      continue;
    }
    if(!title&&!items.length&&[...line].length<=MENU_TITLE_MAX)title=line;
    else skipped.push({line,reason:'금액으로 시작하지 않음'});
  }
  return {title,items,skipped};
}

// 기존 메뉴에 붙여 넣은 항목을 더하거나(같은 금액은 새 문구로), replace=true면 통째로 바꿉니다.
export function mergeMenu(current,items,{replace=false}={}){
  const menu=replace?{}:{...(current||{})};
  for(const {amount,text} of items)menu[amount]=text;
  return menu;
}
