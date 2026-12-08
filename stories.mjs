// 사연함: 청취자가 !사연 으로 보낸 이야기를 모아 두었다가, DJ가 !사연 을 치면 오래된 것부터 하나씩 채팅에 띄워 읽을 수 있게 합니다.
// r.stories = [{id, user, name, anon, text, at}]
export const STORY_MAX=50,STORY_PER_USER=2,STORY_MIN=5,STORY_TEXT_MAX=150;

const clean=text=>String(text??'').replace(/\s+/gu,' ').trim();
const list=r=>Array.isArray(r.stories)?r.stories:(r.stories=[]);
const who=story=>story.anon?'익명':`${story.name}님`;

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
// DJ가 읽을 다음 사연(가장 오래된 것)을 꺼냅니다.
export function takeStory(r){
  const stories=list(r),story=stories.shift();
  return story?`📮 사연 (${who(story)}): ${story.text}${stories.length?` · 남은 사연 ${stories.length}개`:''}`:'';
}
export function cancelStory(r,user){
  const stories=list(r);
  for(let i=stories.length-1;i>=0;i--)if(stories[i].user===String(user.id)){stories.splice(i,1);return true;}
  return false;
}
export function storyPreview(r){
  const stories=list(r);
  if(!stories.length)return '대기 중인 사연이 없어요.';
  return `📮 대기 사연 ${stories.length}개\n`+stories.slice(0,5).map((story,i)=>`${i+1}. ${who(story)} · ${[...story.text].slice(0,15).join('')}${[...story.text].length>15?'…':''}`).join('\n');
}
export function storyCount(r){return list(r).length;}
export function clearStories(r){const n=list(r).length;r.stories=[];return n;}
export function removeUserStories(r,user){if(Array.isArray(r.stories))r.stories=r.stories.filter(story=>story.user!==String(user));}
