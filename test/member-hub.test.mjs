import test from 'node:test';
import assert from 'node:assert/strict';
import {Store} from '../core.mjs';
import {deleteRoom} from '../privacy.mjs';
import {
  setupMembers,memberPolicy,applicationQueue,checkMembership,requestMembership,
  applicationKey,expireApplications,forgetApplication,decideMembership,
  memberHub,saveReview,updateTeam
} from '../member-hub.mjs';

const day=86400000,now=Date.UTC(2027,0,2),room='dj-123';
const policy=memberPolicy({RADIOMATE_ADMIN_SPOON_IDS:'admin-012',RADIOMATE_STAFF_SPOON_IDS:'staff-345',
  RADIOMATE_REVIEW_DAYS:'30',RADIOMATE_APPROVAL:'manual',RADIOMATE_OPEN_CHAT:'https://open.kakao.com/o/abcdEF1'});
const input={nickname:' 라디오 디제이 ',pin:'0013'};
const review={action:'save',visibility:'private',body:'비공개 후기입니다. 개선이 필요해요!',renew:true};
function fixture(t){
  const store=new Store(),{db}=store;
  t.after(()=>db.close());setupMembers(db);setupMembers(db);
  for(const [id,nickname] of [[room,'노래별'],['other','다른별'],['admin-012','운영'],['staff-345','도우미'],['demo','체험'],['preview-x','테스트']]){
    store.create(id,nickname);
    store.transaction(id,r=>{r.djProfile={nickname};r.plan='pro';r.planUntil=now+day;});
    db.prepare('INSERT INTO tokens VALUES(?,?)').run(id,'testing-token-never-show');
  }
  store.create('unlinked','옛 계정');
  return store;
}
function enforcement(t,on=true){
  const before=process.env.PLANS_ENFORCED;
  process.env.PLANS_ENFORCED=on?'1':'0';
  t.after(()=>{if(before===undefined)delete process.env.PLANS_ENFORCED;else process.env.PLANS_ENFORCED=before;});
}

test('가입 PIN은 현재 브라우저에서만 확인하고 운영진은 원문 PIN이나 쿠키를 받지 않는다',t=>{
  const store=fixture(t),db=store.db;
  for(const pin of ['-123',' 123',123,'12345','🎶🎶'])assert.throws(()=>requestMembership(db,policy,{...input,pin}),/PIN/);
  const {key,application}=requestMembership(db,policy,input,'',now);
  assert.equal(application.status,'pending');
  assert.equal(applicationKey('a=1; radio_join='+key+'; studio=other'),key);
  assert.equal(applicationKey('radio_join='+key+'; radio_join='+key),'');
  assert.throws(()=>requestMembership(db,policy,input,key,now),/내역/);
  assert.throws(()=>checkMembership(db,'',input,now),/브라우저/);
  assert.throws(()=>checkMembership(db,key,{...input,pin:'1234'},now),/브라우저/);
  assert.throws(()=>checkMembership(db,key,{...input,nickname:'운영'},now),/브라우저/);
  assert.throws(()=>applicationQueue(db,policy,room,0,now),/운영자/);
  assert.throws(()=>applicationQueue(db,policy,'staff-345',0,now),/운영자/);
  const {applications:[row]}=applicationQueue(db,policy,'admin-012',0,now);
  assert.deepEqual(Object.keys(row).sort(),['created','expires','id','nickname','status']);
  assert.notEqual(row.id,key);
  assert.throws(()=>checkMembership(db,row.id,input,now),/브라우저/);
  assert.throws(()=>decideMembership(db,policy,room,{id:row.id,decision:'approved'},now),/운영자/);
  for(const decision of ['approved','declined']){
    decideMembership(db,policy,'admin-012',{id:row.id,decision},now);
    assert.equal(checkMembership(db,key,input,now).status,decision);
  }
  assert.equal(memberHub(store,policy,{key,now}).signedIn,false);
  assert.throws(()=>checkMembership(db,key,input,now+7*day),/브라우저/);
  assert.equal(expireApplications(db,now+7*day),1);
  const auto=requestMembership(db,memberPolicy({}),input);
  assert.equal(auto.application.status,'approved');
  forgetApplication(db,auto.key);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM member_requests').get().n,0);
});

test('일반 공개 페이지에는 집계와 동의한 운영진만 표시하고 승인 전 그룹 URL은 감춘다',t=>{
  const store=fixture(t),{db}=store;
  assert.equal(memberPolicy({RADIOMATE_APPROVAL:'manual'}).manual,false);
  assert.equal(memberPolicy({RADIOMATE_OPEN_CHAT:policy.group+'@malicious.test'}).group,'');
  assert.equal(memberPolicy({RADIOMATE_REVIEW_DAYS:'0'}).days,0);
  assert.equal(memberPolicy({RADIOMATE_REVIEW_DAYS:'1',RADIOMATE_REVIEW_WINDOW:'4'}).window,0);
  const initial=memberHub(store,policy,{active:new Set([room,'preview-x','demo','unlinked'])});
  assert.deepEqual(initial.counts,{registered:5,linked:4,live:1});
  assert.equal(initial.group,'');
  assert.doesNotMatch(JSON.stringify(initial),/dj-123|admin-012|staff-345|testing-token|노래별|abcdEF1/);
  assert.throws(()=>updateTeam(db,policy,room,true),/운영진/);
  updateTeam(db,policy,'staff-345',true);updateTeam(db,policy,'admin-012',true);
  assert.equal(memberHub(store,policy,{room}).group,policy.group);
  assert.equal(memberHub(store,policy).team.length,2);
  store.transaction('staff-345',r=>{r.djProfile.nickname='변경됨';});
  assert.deepEqual(memberHub(store,policy).team,[{role:'운영자',nickname:'운영'}]);
  updateTeam(db,policy,'admin-012',false);
  assert.equal(memberHub(store,policy).team.length,0);
});

test('같은 방 후기 1개, 기본 비공개, 타 DJ 접근 차단, 익명 전환과 공개 삭제',t=>{
  const store=fixture(t);enforcement(t,false);
  for(const id of ['demo','preview-x','unlinked',null])assert.throws(()=>saveReview(store,policy,id,review,now),/스푼/);
  assert.throws(()=>saveReview(store,policy,room,{...review,visibility:undefined},now),/공개/);
  assert.throws(()=>saveReview(store,policy,room,{...review,body:'  별로  '},now),/5~500/);
  assert.equal(saveReview(store,policy,room,review,now).extended,false);
  assert.equal(memberHub(store,policy).total,0);
  assert.equal(memberHub(store,policy,{room:'other'}).own,null);
  const own=memberHub(store,policy,{room}).own;
  const remove={action:'delete',id:own.id};
  assert.throws(()=>saveReview(store,policy,'admin-012',remove,now),/찾을/);
  assert.throws(()=>saveReview(store,policy,room,review,now),e=>e.status===409);
  saveReview(store,policy,room,{...review,...own,visibility:'public'},now);
  const [published]=memberHub(store,policy).reviews;
  assert.equal(published.nickname,'노래별');
  assert.throws(()=>saveReview(store,policy,room,{...review,...own},now),/새로고침/);
  saveReview(store,policy,room,{...review,...published,visibility:'anonymous'},now);
  assert.equal(memberHub(store,policy).reviews[0].nickname,null);
  assert.throws(()=>saveReview(store,policy,'other',remove,now),/찾을/);
  assert.throws(()=>saveReview(store,policy,'staff-345',remove,now),/찾을/);
  saveReview(store,policy,'admin-012',remove,now);
  assert.equal(memberHub(store,policy).total,0);
});

test('만료 3일 전부터 기존 만료일에 연장, 삭제·재등록해도 중복 불가, 다음 회차 허용',t=>{
  const store=fixture(t);enforcement(t);
  const time=now+day;store.transaction(room,r=>{r.planUntil=now+4*day;});
  const first=saveReview(store,policy,room,review,now);
  assert.equal(first.extended,false);assert.equal(first.renewal.available,time);
  const own=memberHub(store,policy,{room,now}).own;
  const extended=saveReview(store,policy,room,{...review,...own},time);
  assert.equal(extended.extended,true);assert.equal(extended.renewal.until,now+34*day);
  saveReview(store,policy,room,{action:'delete',id:own.id},time);
  assert.equal(saveReview(store,policy,room,review,time+1).extended,false);
  const next=memberHub(store,policy,{room,now:time+1}).own;
  assert.equal(saveReview(store,policy,room,{...review,...next},now+31*day).extended,true);
  assert.equal(store.load(room).planUntil,now+64*day);
});
test('이미 만료된 프로는 작성일부터 재개, 무료·무기한·행사 미사용은 상태 유지',t=>{
  const store=fixture(t);enforcement(t);
  store.transaction(room,r=>{r.planUntil=now-day;});
  assert.equal(saveReview(store,policy,room,review,now).renewal.until,now+30*day);
  store.transaction('staff-345',r=>{r.plan='free';r.planUntil=0;});
  store.transaction('other',r=>{r.planUntil=0;});
  for(const id of ['other','staff-345'])assert.equal(saveReview(store,policy,id,review,now).extended,false);
  assert.equal(saveReview(store,memberPolicy({}),'admin-012',review,now).extended,false);
  assert.equal(store.load('other').planUntil,0);
  assert.equal(store.load('staff-345').plan,'free');
});
test('후기 연장과 저장은 함께 롤백되고 방송 삭제 시 남는 정보가 없다',t=>{
  const store=fixture(t);enforcement(t);
  const {db}=store,id='admin-012';
  db.exec("CREATE TRIGGER block_insert BEFORE INSERT ON member_reviews BEGIN SELECT RAISE(ABORT, 'test abort'); END;");
  assert.throws(()=>saveReview(store,policy,id,review,now),/test abort/);
  assert.equal(store.load(id).planUntil,now+day);
  assert.equal(db.prepare('SELECT count(*) AS n FROM member_renewals').get().n,0);
  db.exec('DROP TRIGGER block_insert; CREATE TABLE voice_cards(id TEXT,room TEXT); CREATE TABLE voice_links(room TEXT);');
  updateTeam(db,policy,id,true);
  saveReview(store,policy,id,review,now);
  deleteRoom(store,{},id);
  for(const name of ['member_renewals','member_reviews','member_team'])assert.equal(db.prepare('SELECT COUNT(*) AS n FROM '+name).get().n,0);
});
