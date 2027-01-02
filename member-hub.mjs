// 가입 신청은 방송 계정과 분리한다. 신청 PIN으로 스푼 방·토큰·제어 권한을 열지 않는다.
import {createHash,createHmac,randomBytes,randomUUID,timingSafeEqual} from 'node:crypto';
import {memberNickname} from './board.mjs';
import {adminIds,registeredMemberCount} from './registered-members.mjs';
import {grantPlan,enforced} from './plans.mjs';

const day=86400000, pageSize=10, lifetime=7*day;
const fail=(message,status=400)=>{throw Object.assign(Error(message),{status});};
const hash=value=>createHash('sha256').update(value).digest('hex');
const clean=value=>typeof value==='string'?value.normalize('NFC').trim():'';
const real=room=>typeof room==='string'&&!!room&&room!=='demo'&&!room.startsWith('preview-');
const connected=(db,room)=>real(room)&&!!db.prepare('SELECT 1 FROM tokens WHERE room=?').get(room);
function validNumber(value,min,max,fallback){
  const n=Number(value);
  return String(n)===String(value)&&Number.isSafeInteger(n)&&n>=min&&n<=max?n:fallback;
}
function pagination(page,total){
  if(!Number.isSafeInteger(page)||page<0)fail('페이지 번호를 다시 확인해 주세요.');
  const pages=Math.max(1,Math.ceil(total/pageSize));
  return {total,pages,page:Math.min(pages-1,page)};
}
export function memberPolicy(env){
  const days=validNumber(env.RADIOMATE_REVIEW_DAYS,1,365,0);
  const window=days?validNumber(env.RADIOMATE_REVIEW_WINDOW,0,Math.min(days-1,30),Math.min(3,days-1)):0;
  const group=String(env.RADIOMATE_OPEN_CHAT||'').trim();
  const admins=adminIds(env.RADIOMATE_ADMIN_SPOON_IDS);
  const staff=adminIds(env.RADIOMATE_STAFF_SPOON_IDS);
  return {
    days,window,admins,staff,manual:env.RADIOMATE_APPROVAL==='manual'&&admins.size>0,
    group:/^https:\/\/open\.kakao\.com\/o\/[A-Za-z0-9_-]{4,64}$/.test(group)?group:'',
    role:room=>admins.has(room)?'운영자':staff.has(room)?'스태프':null
  };
}

export function setupMembers(db){
  db.exec(`CREATE TABLE IF NOT EXISTS member_requests(
    id TEXT PRIMARY KEY, verifier TEXT NOT NULL, nickname TEXT NOT NULL,
    status TEXT NOT NULL, created INTEGER NOT NULL, expires INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS member_req_expire ON member_requests(expires);
  CREATE TABLE IF NOT EXISTS member_team(
    room TEXT PRIMARY KEY REFERENCES rooms(id) ON DELETE CASCADE, nickname TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS member_reviews(
    id TEXT PRIMARY KEY, room TEXT UNIQUE NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
    body TEXT NOT NULL, nickname TEXT, visibility TEXT NOT NULL,
    created INTEGER NOT NULL, updated INTEGER NOT NULL, extended INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS member_reviews_recent ON member_reviews(visibility,updated DESC,id);
  CREATE TABLE IF NOT EXISTS member_renewals(
    room TEXT PRIMARY KEY REFERENCES rooms(id) ON DELETE CASCADE,
    until_ms INTEGER NOT NULL, next_ms INTEGER NOT NULL
  );`);
}
export function expireApplications(db,now=Date.now()){
  return db.prepare('DELETE FROM member_requests WHERE expires<=?').run(now).changes;
}

// 신청 시 발급한 256비트 브라우저 쿠키와 PIN 둘 다 필요하다. 닉네임을 계정 식별자로 사용하지 않는다.
export const applicationAge=lifetime/1000;
export function applicationKey(header){
  const values=String(header||'').split(';').map(s=>s.trim()).filter(s=>s.startsWith('radio_join='));
  const key=values.length===1?values[0].slice('radio_join='.length):'';
  return /^[a-f0-9]{64}$/.test(key)?key:'';
}
const pinTag=(key,pin)=>createHmac('sha256',key).update('radiomate-request:'+pin).digest();
const applicationView=({nickname,status,expires})=>({nickname,status,expires});
export function requestMembership(db,policy,input,previous='',now=Date.now()){
  const nickname=clean(input.nickname),pin=input.pin;
  if(!nickname||Array.from(nickname).length>40||/[\u0000-\u001f\u007f]/.test(nickname))fail('스푼 닉네임을 1~40자로 적어 주세요.');
  if(typeof pin!=='string'||!/^\d{4}$/.test(pin))fail('PIN은 숫자 네 자리로 정해 주세요.');
  expireApplications(db,now);
  if(previous&&db.prepare('SELECT 1 FROM member_requests WHERE id=?').get(hash(previous)))fail('이 브라우저에서 신청한 내역이 있어요. PIN으로 확인하거나 취소해 주세요.',409);
  if(db.prepare('SELECT COUNT(*) AS n FROM member_requests').get().n>=5000)fail('지금은 신청이 많아요. 스푼으로 바로 연결할 수 있어요.',429);
  const key=randomBytes(32).toString('hex'),status=policy.manual?'pending':'approved',expires=now+lifetime;
  db.prepare('INSERT INTO member_requests VALUES(?,?,?,?,?,?)').run(hash(key),pinTag(key,pin).toString('hex'),nickname,status,now,expires);
  return {key,application:{nickname,status,expires}};
}
export function checkMembership(db,key,input,now=Date.now()){
  const row=key&&db.prepare('SELECT * FROM member_requests WHERE id=? AND expires>?').get(hash(key),now);
  if(!row||typeof input.pin!=='string'||!/^\d{4}$/.test(input.pin)||
    !timingSafeEqual(pinTag(key,input.pin),Buffer.from(row.verifier,'hex'))||row.nickname!==clean(input.nickname)){
    fail('신청한 브라우저에서 닉네임과 PIN을 확인해 주세요. 미연결 신청은 7일 뒤 만료됩니다.',403);
  }
  return applicationView(row);
}
export function forgetApplication(db,key){
  if(key)db.prepare('DELETE FROM member_requests WHERE id=?').run(hash(key));
}
export function applicationQueue(db,policy,room,page=0,now=Date.now()){
  if(!policy.admins.has(room)||!connected(db,room))fail('운영자만 신청 명단을 확인할 수 있어요.',403);
  const info=pagination(page,db.prepare('SELECT COUNT(*) AS n FROM member_requests WHERE expires>?').get(now).n);
  return {...info,applications:db.prepare(`SELECT id,nickname,status,created,expires FROM member_requests WHERE expires>?
    ORDER BY (status='pending') DESC,created,id LIMIT ? OFFSET ?`).all(now,pageSize,info.page*pageSize)};
}
export function decideMembership(db,policy,room,{id,decision},now=Date.now()){
  if(!policy.admins.has(room)||!connected(db,room))fail('운영자만 승인할 수 있어요.',403);
  if(!['approved','declined'].includes(decision)||typeof id!=='string')fail('신청과 처리 방법을 확인해 주세요.');
  if(!db.prepare('UPDATE member_requests SET status=? WHERE id=? AND expires>?').run(decision,id,now).changes)fail('만료되거나 취소된 신청입니다.',404);
  return {ok:true};
}

function renewalState(store,policy,r,now){
  const until=Number(r.planUntil)||0;
  if(!enforced())return {reason:'open'};
  if(!policy.days)return {reason:'off'};
  if(r.plan!=='pro'||!Number.isSafeInteger(until)||until<=0)return {reason:'unlimited-or-free'};
  const last=store.db.prepare('SELECT * FROM member_renewals WHERE room=?').get(r.id);
  const available=Math.max(until-policy.window*day,last?.next_ms||0);
  return {reason:now>=available?'ready':'later',available,until,days:policy.days,window:policy.window};
}
const viewReview=row=>row?{id:row.id,body:row.body,nickname:row.nickname,visibility:row.visibility,updated:row.updated,extended:!!row.extended}:null;
export function memberHub(store,policy,{room=null,page=0,active=new Set(),now=Date.now(),key=''}={}){
  const db=store.db,linked=connected(db,room),role=linked?policy.role(room):null;
  const nickname=linked?memberNickname(db,room):null;
  const members=db.prepare("SELECT t.room FROM tokens t JOIN rooms r ON r.id=t.room WHERE r.id<>'demo' AND trim(r.id)<>'' AND r.id NOT LIKE 'preview-%'").all();
  const team=db.prepare('SELECT m.room,m.nickname FROM member_team m JOIN tokens t ON t.room=m.room').all()
    .filter(m=>policy.role(m.room)&&memberNickname(db,m.room)===m.nickname);
  const pub="FROM member_reviews WHERE visibility IN ('public','anonymous')";
  const info=pagination(page,db.prepare('SELECT COUNT(*) AS n '+pub).get().n);
  const reviews=db.prepare('SELECT * '+pub+' ORDER BY updated DESC,id LIMIT ? OFFSET ?').all(pageSize,info.page*pageSize).map(viewReview);
  const own=real(room)?viewReview(db.prepare('SELECT * FROM member_reviews WHERE room=?').get(room)):null;
  return {
    ...info,reviews,own,manual:policy.manual,hasRequest:!!key&&!!db.prepare('SELECT 1 FROM member_requests WHERE id=? AND expires>?').get(hash(key),now),
    signedIn:real(room),linked,role,nickname,teamVisible:team.some(t=>t.room===room),
    team:team.map(m=>({role:policy.role(m.room),nickname:m.nickname})),
    group:linked?policy.group:'',hasGroup:!!policy.group,
    counts:{registered:registeredMemberCount(db),linked:members.length,live:members.filter(m=>active.has(m.room)).length},
    renewal:linked?renewalState(store,policy,store.load(room),now):null
  };
}
export function updateTeam(db,policy,room,visible){
  const nickname=memberNickname(db,room);
  if(typeof visible!=='boolean'||!real(room))fail('공개 여부를 확인해 주세요.');
  if(visible){
    if(!policy.role(room)||!nickname||!connected(db,room))fail('연결된 운영진만 이름을 공개할 수 있어요.',403);
    db.prepare('INSERT INTO member_team VALUES(?,?) ON CONFLICT(room) DO UPDATE SET nickname=excluded.nickname').run(room,nickname);
  }else db.prepare('DELETE FROM member_team WHERE room=?').run(room);
  return {ok:true};
}
export function saveReview(store,policy,room,input,now=Date.now()){
  const db=store.db;
  if(!real(room))fail('스푼으로 로그인해 주세요.',403);
  if(input.action==='delete'){
    const id=typeof input.id==='string'?input.id:'';
    const admin=policy.admins.has(room)&&connected(db,room);
    const row=db.prepare('SELECT room,visibility FROM member_reviews WHERE id=?').get(id);
    if(!row||(row.room!==room&&(!admin||row.visibility==='private')))fail('삭제할 후기를 찾을 수 없어요.',404);
    db.prepare('DELETE FROM member_reviews WHERE id=?').run(id);
    return {deleted:true};
  }
  if(!connected(db,room))fail('먼저 실제 스푼 계정을 연결해 주세요.',403);
  const body=clean(input.body),visibility=input.visibility;
  if(input.action!=='save'||!['public','anonymous','private'].includes(visibility))fail('공개 범위를 선택해 주세요.');
  if(Array.from(body).length<5||Array.from(body).length>500||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(body))fail('이용 후기를 5~500자로 적어 주세요.');
  const nickname=visibility==='public'?memberNickname(db,room):null;
  if(visibility==='public'&&!nickname)fail('확인된 닉네임이 없어요. 익명 또는 비공개를 선택해 주세요.');
  // 같은 방의 저장과 연장을 한 트랜잭션에서 처리한다. 공개 여부나 평가 내용은 연장 조건에 포함하지 않는다.
  return store.transaction(room,r=>{
    const current=db.prepare('SELECT * FROM member_reviews WHERE room=?').get(room);
    if((input.id??null)!==(current?.id??null)||(current&&input.updated!==current.updated))fail('다른 화면에서 후기가 바뀌었어요. 새로고침해 주세요.',409);
    const state=renewalState(store,policy,r,now),extend=input.renew===true&&state.reason==='ready';
    if(extend){
      const {until}=grantPlan(r,'pro',policy.days,now);
      db.prepare(`INSERT INTO member_renewals VALUES(?,?,?) ON CONFLICT(room)
        DO UPDATE SET until_ms=excluded.until_ms,next_ms=excluded.next_ms`).run(room,until,until-policy.window*day);
    }
    const updated=Math.max(now,(current?.updated||0)+1);
    db.prepare(`INSERT INTO member_reviews VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(room)
        DO UPDATE SET body=excluded.body,nickname=excluded.nickname,visibility=excluded.visibility,updated=excluded.updated,extended=excluded.extended`)
      .run(current?.id||randomUUID(),room,body,nickname,visibility,current?.created||now,updated,Number(extend||!!current?.extended));
    return {saved:true,extended:extend,renewal:renewalState(store,policy,r,now)};
  });
}
