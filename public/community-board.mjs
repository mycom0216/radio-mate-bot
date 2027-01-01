// Community UI: all user strings are assigned as textContent, never interpreted as HTML.
export const communityHTML=`
<section id="rm-board" class="rm-panel rm-board" aria-label="자유 게시판">
 <div class="rm-heading"><div><h3>라디오메이트 게시판</h3><p>방송 이야기, 질문, 건의사항을 나눠 보세요.</p></div><button type="button" data-board-refresh>새로고침</button></div>
 <div class="rm-board-tools"><label>게시글 분류 <select data-board-filter><option value="">전체</option><option>자유</option><option>질문</option><option>방송 홍보</option><option>건의</option></select></label><button type="button" data-board-new class="primary" disabled>글쓰기</button></div>
 <p class="rm-status-foot" data-board-auth role="status">로그인 확인 중…</p>
 <form data-board-form class="rm-board-form" hidden>
   <h4 data-board-editor>새 게시글</h4>
   <label>분류<select name="category"><option>자유</option><option>질문</option><option>방송 홍보</option><option>건의</option></select></label>
   <label>제목<input name="title" maxlength="100" required placeholder="제목을 입력하세요"></label>
   <label>내용<textarea name="body" rows="5" maxlength="3000" required placeholder="방송 이야기 또는 질문을 작성하세요"></textarea></label>
   <label data-board-consent class="rm-consent"><input name="publish" type="checkbox" required> 게시글과 내 스푼 닉네임을 공개하는 데 동의합니다. 글은 서버에 저장되며 언제든 삭제할 수 있습니다.</label>
   <div class="rm-board-actions"><button class="primary" type="submit">저장</button><button type="button" data-board-cancel>취소</button></div>
 </form>
 <p data-board-message class="rm-status-foot" role="status"></p><div data-board-list class="rm-board-list"></div>
 <div class="rm-directory-pages"><button data-board-prev type="button" disabled>이전</button><span data-board-page>—</span><button data-board-next type="button" disabled>다음</button></div>
</section>`;
export const directoryHTML=`
<div class="rm-public-members">
 <div class="rm-heading"><h4>공개 가입자 닉네임</h4><button type="button" data-public-refresh>새로고침</button></div>
 <p class="rm-status-foot">스푼에서 확인된 닉네임 중 공개에 동의한 회원만 표시합니다. 다음 로그인 확인 시 변경된 닉네임은 다시 동의해야 합니다.</p>
 <p data-public-status class="rm-status-foot" role="status">명단 조회 중…</p>
 <ul class="rm-member-list" data-public-list aria-label="공개 가입자 닉네임"></ul>
 <div class="rm-directory-pages" data-public-pages hidden><button type="button" data-public-prev>이전</button><span data-public-page></span><button type="button" data-public-next>다음</button></div>
 <div data-visibility-panel hidden><label class="rm-consent"><input type="checkbox" data-member-visible> 내 스푼 닉네임을 공개 가입자 목록에 표시</label><button type="button" data-visibility-save>공개 설정 저장</button><p data-visibility-status class="rm-status-foot" role="status"></p></div>
</div>`;
async function read(path){
 const res=await fetch(path,{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(15000)});
 let data;try{data=await res.json();}catch{throw Error('서버 응답을 확인하지 못했습니다.');}
 if(!res.ok)throw Error(data.error||'조회하지 못했습니다.');
 return data;
}
async function write(path,data){
 const session=await read('/api/session');
 if(!session.loggedIn||session.testing||!session.csrf)throw Error('실제 스푼 계정으로 다시 로그인해 주세요.');
 const res=await fetch(path,{method:'POST',credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(15000),headers:{'Content-Type':'application/json','X-CSRF-Token':session.csrf},body:JSON.stringify(data)});
 let result;try{result=await res.json();}catch{throw Error('서버 응답을 확인하지 못했습니다. 새로고침 후 확인해 주세요.');}
 if(!res.ok)throw Error(result.error||'요청을 처리하지 못했습니다.');
 return result;
}
const stamp=n=>new Date(n).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',dateStyle:'medium',timeStyle:'short'});
const node=(tag,txt,cls)=>{const e=document.createElement(tag);if(txt!==undefined)e.textContent=txt;if(cls)e.className=cls;return e;};
export function mountCommunityBoard(root,{onAdmin=()=>{}}={}){
 const q=s=>root.querySelector(s),form=q('[data-board-form]'),list=q('[data-board-list]'),message=q('[data-board-message]'),newButton=q('[data-board-new]');
 const filter=q('[data-board-filter]'),visibility=q('[data-member-visible]'),visibilityStatus=q('[data-visibility-status]'),visibilityPanel=q('[data-visibility-panel]');
 let viewer={},page=0,pubPage=0,revision=0,pubRevision=0,authRevision=0,editing=null,busy=false,wasAdmin=false;
 const setBusy=value=>{busy=value;form.querySelector('button[type=submit]').disabled=value;newButton.disabled=value||!viewer.canPost;};
 function closeEditor(){editing=null;form.hidden=true;form.reset();form.elements.publish.required=true;}
 function openEditor(post=null){
   if(!viewer.canPost)return;
   editing=post;form.hidden=false;form.reset();
   q('[data-board-editor]').textContent=post?'게시글 수정':'새 게시글';
   q('[data-board-consent]').hidden=!!post;form.elements.publish.required=!post;
   form.elements.category.value=post?.category||'자유';form.elements.title.value=post?.title||'';form.elements.body.value=post?.body||'';
   form.elements.title.focus();message.textContent='';
 }
 async function refreshViewer(){
   const id=++authRevision;
   try{const next=await read('/api/community/self');if(id!==authRevision)return;viewer=next;
    q('[data-board-auth]').textContent=viewer.canPost?'작성자: '+viewer.nickname+' · 스푼 인증 회원':viewer.signedIn?'스푼 닉네임 확인 후 글을 작성할 수 있습니다.':'누구나 글을 읽을 수 있으며, 글쓰기는 스푼 로그인 후 가능합니다.';
    newButton.disabled=busy||!viewer.canPost;visibilityPanel.hidden=!viewer.canPost;visibility.checked=viewer.visible===true;
    if(!viewer.canPost)closeEditor();
    if(viewer.canManage&&!wasAdmin)onAdmin();
    wasAdmin=viewer.canManage===true;
   }catch{if(id!==authRevision)return;viewer={};newButton.disabled=true;visibilityPanel.hidden=true;closeEditor();q('[data-board-auth]').textContent='로그인 상태를 확인할 수 없습니다. 새로고침해 주세요.';}
 }
 async function loadPosts(next=0){
   const seq=++revision;message.textContent='게시글 조회 중…';list.replaceChildren();q('[data-board-prev]').disabled=q('[data-board-next]').disabled=true;
   try{
    const data=await read('/api/community/posts?page='+next+'&category='+encodeURIComponent(filter.value));if(seq!==revision)return;
    page=data.page;message.textContent='전체 '+data.total+'개 게시글';
    q('[data-board-page]').textContent=(page+1)+' / '+data.pages;
    q('[data-board-prev]').disabled=page===0;q('[data-board-next]').disabled=page+1>=data.pages;
    if(!data.posts.length)list.append(node('p','등록된 게시글이 없습니다. 첫 글을 작성해 보세요.','rm-board-empty'));
    for(const post of data.posts){
      const item=node('article',undefined,'rm-board-item'),head=node('div',undefined,'rm-board-item-head');
      head.append(node('span',post.category,'rm-board-category'),node('h4',post.title));
      const meta=node('p',post.nickname+' · '+stamp(post.created)+(post.updated!==post.created?' · 수정됨':''),'rm-status-foot');
      const body=node('p',post.body,'rm-board-body');item.append(head,meta,body);
      const actions=node('div',undefined,'rm-board-actions');
      if(post.canEdit){const edit=node('button','수정');edit.type='button';edit.onclick=()=>openEditor(post);actions.append(edit);}
      if(post.canDelete){const del=node('button','삭제');del.type='button';del.onclick=async()=>{
       if(busy||!window.confirm('이 게시글을 삭제할까요?'))return;
       setBusy(true);del.disabled=true;
       try{await write('/api/community/posts',{action:'delete',id:post.id});closeEditor();await loadPosts(page);message.textContent='게시글을 삭제했습니다.';}
       catch(e){message.textContent=e.message;del.disabled=false;}finally{setBusy(false);}
      };actions.append(del);}
      if(actions.children.length)item.append(actions);list.append(item);
    }
   }catch(e){if(seq===revision)message.textContent=e.message;}
 }
 async function loadPublic(next=0){
   const seq=++pubRevision,ul=q('[data-public-list]'),status=q('[data-public-status]');ul.replaceChildren();status.textContent='명단 조회 중…';q('[data-public-pages]').hidden=true;
   try{
    const data=await read('/api/community/directory?page='+next);if(seq!==pubRevision)return;pubPage=data.page;
    status.textContent=data.total?'공개 동의 회원 '+data.total+'명':'닉네임 공개에 동의한 회원이 아직 없습니다.';
    for(const member of data.members)ul.append(node('li',member.nickname));
    q('[data-public-pages]').hidden=data.pages<=1;q('[data-public-page]').textContent=(pubPage+1)+' / '+data.pages;
    q('[data-public-prev]').disabled=pubPage===0;q('[data-public-next]').disabled=pubPage+1>=data.pages;
   }catch(e){if(seq===pubRevision)status.textContent=e.message;}
 }
 form.onsubmit=async e=>{
  e.preventDefault();if(busy||!viewer.canPost)return;setBusy(true);
  const post=editing,data={action:post?'edit':'create',category:form.elements.category.value,title:form.elements.title.value,body:form.elements.body.value,publish:form.elements.publish.checked,...(post?{id:post.id,updated:post.updated}:{})};
  try{await write('/api/community/posts',data);closeEditor();filter.value='';await loadPosts(0);message.textContent=post?'게시글을 수정했습니다.':'게시글을 등록했습니다.';}
  catch(e){message.textContent=e.message;}finally{setBusy(false);}
 };
 newButton.onclick=()=>openEditor();q('[data-board-cancel]').onclick=()=>closeEditor();
 filter.onchange=()=>loadPosts(0);
 q('[data-board-refresh]').onclick=async()=>{await refreshViewer();await loadPosts(page);};
 q('[data-board-prev]').onclick=()=>loadPosts(Math.max(0,page-1));q('[data-board-next]').onclick=()=>loadPosts(page+1);
 q('[data-public-refresh]').onclick=()=>loadPublic(0);q('[data-public-prev]').onclick=()=>loadPublic(Math.max(0,pubPage-1));q('[data-public-next]').onclick=()=>loadPublic(pubPage+1);
 q('[data-visibility-save]').onclick=async e=>{
   const button=e.currentTarget;button.disabled=true;
   try{await write('/api/community/directory',{visible:visibility.checked});await refreshViewer();await loadPublic(0);visibilityStatus.textContent='닉네임 공개 설정을 저장했습니다.';}
   catch(err){visibilityStatus.textContent=err.message;}finally{button.disabled=false;}
 };
 async function refresh(){await refreshViewer();await Promise.all([loadPosts(page),loadPublic(pubPage)]);}
 window.addEventListener('pageshow',event=>{if(event.persisted)void refresh();});
 void refresh();
 return {refresh};
}
