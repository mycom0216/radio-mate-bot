// ==============================================================================
// stories.mjs : 사연함 (!사연)
// ==============================================================================
// 청취자: "!사연 오늘 시험 끝났어요! 축하해 주세요" 로 사연 제출(취소: !사연 취소). 익명 옵션이 있으면 이름 대신 "익명"으로 표시.
// DJ    : "!사연" 으로 가장 오래된 사연부터 하나씩 꺼내 읽음(꺼내면 목록에서 삭제).
// 방 상태: r.stories = [{id, user, name, anon, text, at}]
// 규칙: 5~150자, 한 사람당 읽지 않은 사연 2개, 사연함 전체 50개.
// 호출 위치: core.mjs 의 !사연 처리, 청취자 데이터 삭제 시 removeUserStories.
// 사연함: 청취자가 !사연 으로 보낸 이야기를 모아 두었다가, DJ가 !사연 을 치면 오래된 것부터 하나씩 채팅에 띄워 읽을 수 있게 합니다.
// r.stories = [{id, user, name, anon, text, at}]
// 전체 50개 / 1인당 2개 / 최소 5자 / 최대 150자.
export const STORY_MAX=50,STORY_PER_USER=2,STORY_MIN=5,STORY_TEXT_MAX=150;

// 줄바꿈·연속 공백을 한 칸으로 줄이고 앞뒤 공백 제거.
const clean=text=>String(text??'').replace(/\s+/gu,' ').trim();
// r.stories 가 배열이 아니면 빈 배열로 만들어 돌려줌(안전한 접근자).
const list=r=>Array.isArray(r.stories)?r.stories:(r.stories=[]);
// 표시 이름: 익명이면 "익명", 아니면 "닉네임님".
const who=story=>story.anon?'익명':`${story.name}님`;

// 사연 추가. 반환: 추가 후 사연함 개수. 길이는 [...body] 코드포인트 기준(이모지 1자).
// 위반 시 Error: 5자 미만 / 150자 초과 / 1인당 2개 초과 / 사연함 50개 가득.
// id·now 는 호출자가 만들어 넘깁니다(테스트에서 고정 가능). 닉네임은 20자로 자름.
export function addStory(r,user,text,{anon=false,id,now}){
  const body=clean(text),length=[...body].length;
  if(length<STORY_MIN)throw Error(`사연은 ${STORY_MIN}자 이상 써 주세요. 예: !사연 오늘 시험 끝났어요! 축하해 주세요`);
  if(length>STORY_TEXT_MAX)throw Error(`사연은 ${STORY_TEXT_MAX}자까지 보낼 수 있어요. (지금 ${length}자)`);
  const stories=list(r),mine=stories.filter(story=>story.user===String(user.id));
  if(mine.length>=STORY_PER_USER)throw Error(`읽지 않은 사연은 한 사람당 ${STORY_PER_USER}개까지예요. DJ가 읽은 뒤 다시 보내 주세요. (취소: !사연 취소)`);
  if(stories.length>=STORY_MAX)throw Error('사연함이 가득 찼어요. DJ가 사연을 읽은 뒤 다시 보내 주세요.');
  stories.push({id,user:String(user.id),name:[...clean(user.nickname||'청취자')].slice(0,20).join(''),anon:!!anon,text:body,at:now});
  return stories.length;
}
// 가장 오래된 사연을 꺼내(삭제) 채팅 문구로 반환. 비어 있으면 "". 남은 개수가 있으면 덧붙임.
// DJ가 읽을 다음 사연(가장 오래된 것)을 꺼냅니다.
export function takeStory(r){
  const stories=list(r),story=stories.shift();
  return story?`📮 사연 (${who(story)}): ${story.text}${stories.length?` · 남은 사연 ${stories.length}개`:''}`:'';
}
// 본인이 보낸 사연 중 "가장 최근 것" 1개 취소. 취소했으면 true.
export function cancelStory(r,user){
  const stories=list(r);
  for(let i=stories.length-1;i>=0;i--)if(stories[i].user===String(user.id)){stories.splice(i,1);return true;}
  return false;
}
// DJ용 미리보기: 대기 개수와 앞 5개(이름 + 앞 15자 + 길면 …). 줄바꿈으로 여러 줄.
export function storyPreview(r){
  const stories=list(r);
  if(!stories.length)return '대기 중인 사연이 없어요.';
  return `📮 대기 사연 ${stories.length}개\n`+stories.slice(0,5).map((story,i)=>`${i+1}. ${who(story)} · ${[...story.text].slice(0,15).join('')}${[...story.text].length>15?'…':''}`).join('\n');
}
// 대기 중인 사연 수.
export function storyCount(r){return list(r).length;}
// 사연함 전체 비우기. 지운 개수 반환.
export function clearStories(r){const n=list(r).length;r.stories=[];return n;}
// 특정 청취자의 사연 전체 삭제(청취자 데이터 삭제용).
export function removeUserStories(r,user){if(Array.isArray(r.stories))r.stories=r.stories.filter(story=>story.user!==String(user));}
