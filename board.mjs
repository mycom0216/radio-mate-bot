// Public community board, with verified Spoon authors and explicit directory opt-in.
import {randomUUID} from 'node:crypto';
const pageSize=20;
const categories=new Set(['자유','질문','방송 홍보','건의']);
const fail=(message,status=400)=>{throw Object.assign(Error(message),{status});};
export function memberNickname(db,room){
 if(typeof room!=='string'||!room||room==='demo'||room.startsWith('preview-'))return null;
 const row=db.prepare("SELECT CASE WHEN json_valid(data) THEN json_extract(data,'$.djProfile.nickname') END AS nickname FROM rooms WHERE id=?").get(room);
 return typeof row?.nickname==='string'&&row.nickname.trim()?row.nickname.trim().slice(0,40):null;
}
export function setupCommunity(db){
 db.exec(`CREATE TABLE IF NOT EXISTS community_posts(
  id TEXT PRIMARY KEY, room TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  nickname TEXT NOT NULL, category TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL,
  created INTEGER NOT NULL, updated INTEGER NOT NULL);
 CREATE INDEX IF NOT EXISTS community_posts_created ON community_posts(created DESC,id DESC);
 CREATE INDEX IF NOT EXISTS community_posts_room ON community_posts(room,created);
 CREATE TABLE IF NOT EXISTS community_directory(room TEXT PRIMARY KEY REFERENCES rooms(id) ON DELETE CASCADE, nickname TEXT NOT NULL);
 CREATE TRIGGER IF NOT EXISTS community_directory_nickname_changed AFTER UPDATE OF data ON rooms
 BEGIN
  DELETE FROM community_directory WHERE room=NEW.id AND nickname IS NOT
   (CASE WHEN json_valid(NEW.data) THEN trim(json_extract(NEW.data,'$.djProfile.nickname')) END);
 END;`);
}
function paginate(total,page,size){
 if(!Number.isSafeInteger(page)||page<0)fail('올바른 페이지를 입력해 주세요.');
 const pages=Math.max(1,Math.ceil(total/size));return {total,page:Math.min(page,pages-1),pages};
}
function serialize(row,room,admin){
 return {id:row.id,nickname:row.nickname,category:row.category,title:row.title,body:row.body,created:row.created,updated:row.updated,
 canEdit:!!room&&row.room===room,canDelete:!!room&&(row.room===room||admin===true)};
}
export function listPosts(db,{page=0,category='',room=null,admin=false}={}){
 if(category!==''&&!categories.has(category))fail('올바른 분류를 선택해 주세요.');
 const where=category?' WHERE category=?':'',args=category?[category]:[];
 const result=paginate(db.prepare('SELECT count(*) n FROM community_posts'+where).get(...args).n,page,pageSize);
 return {...result,posts:db.prepare('SELECT * FROM community_posts'+where+' ORDER BY created DESC,id DESC LIMIT ? OFFSET ?').all(...args,pageSize,result.page*pageSize).map(row=>serialize(row,room,admin))};
}
function postFields(input){
 const clean=(key,max)=>{
  if(typeof input[key]!=='string')fail('제목과 내용을 입력해 주세요.');
  const value=input[key].trim();
  if(!value||value.length>max||/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(value))fail(key==='title'?'제목은 1~100자입니다.':'내용은 1~3000자입니다.');
  return value;
 };
 if(!categories.has(input.category))fail('올바른 분류를 선택해 주세요.');
 return {category:input.category,title:clean('title',100),body:clean('body',3000)};
}
export function memberState(db,room,admin=false){
 const nickname=memberNickname(db,room);
 const published=nickname?db.prepare('SELECT nickname FROM community_directory WHERE room=?').get(room)?.nickname===nickname:false;
 return {signedIn:!!room,nickname,canPost:!!nickname,canManage:!!room&&admin,visible:published};
}
export function updateDirectory(db,room,visible){
 if(typeof visible!=='boolean')fail('공개 여부를 선택해 주세요.');
 const nickname=memberNickname(db,room);
 if(visible&&!nickname)fail('스푼에서 확인된 닉네임이 필요합니다.',403);
 if(visible)db.prepare('INSERT INTO community_directory(room,nickname) VALUES(?,?) ON CONFLICT(room) DO UPDATE SET nickname=excluded.nickname').run(room,nickname);
 else db.prepare('DELETE FROM community_directory WHERE room=?').run(room);
 return memberState(db,room);
}
export function publicDirectory(db,page=0){
 // Only publish the explicitly consented nickname, and suppress it if the Spoon nickname has changed.
 const from=`FROM community_directory d JOIN rooms r ON r.id=d.room
  WHERE r.id <> 'demo' AND r.id NOT LIKE 'preview-%' AND json_valid(r.data)
  AND trim(json_extract(r.data,'$.djProfile.nickname'))=d.nickname`;
 const result=paginate(db.prepare('SELECT count(*) n '+from).get().n,page,50);
 return {...result,members:db.prepare('SELECT d.nickname '+from+' ORDER BY d.nickname,d.room LIMIT 50 OFFSET ?').all(result.page*50)};
}
export function writePost(db,room,input,{admin=false,now=Date.now()}={}){
 const nickname=memberNickname(db,room);
 const action=input.action;
 if(!nickname&&!(admin&&action==='delete'))fail('스푼에서 확인된 닉네임으로 로그인해 주세요.',403);
 if(action==='create'){
  if(input.publish!==true)fail('게시글과 작성자 닉네임 공개에 동의해 주세요.');
  const fields=postFields(input);
  if(db.prepare('SELECT count(*) n FROM community_posts WHERE room=? AND created>?').get(room,now-86400000).n>=20)fail('하루에 게시글 20개까지 작성할 수 있습니다.',429);
  if(db.prepare('SELECT count(*) n FROM community_posts').get().n>=100000)fail('게시판 저장 한도에 도달했습니다.',507);
  const id=randomUUID();
  db.prepare('INSERT INTO community_posts VALUES(?,?,?,?,?,?,?,?)').run(id,room,nickname,fields.category,fields.title,fields.body,now,now);
  return serialize(db.prepare('SELECT * FROM community_posts WHERE id=?').get(id),room,admin);
 }
 if(!['edit','delete'].includes(action)||typeof input.id!=='string'||!/^[a-f0-9-]{36}$/.test(input.id))fail('올바른 게시글 요청이 필요합니다.');
 const row=db.prepare('SELECT * FROM community_posts WHERE id=?').get(input.id);
 if(!row)fail('게시글을 찾을 수 없습니다.',404);
 if(row.room!==room&&!(admin&&action==='delete'))fail('게시글을 변경할 권한이 없습니다.',403);
 if(action==='delete'){db.prepare('DELETE FROM community_posts WHERE id=?').run(row.id);return {deleted:true};}
 if(input.updated!==row.updated)fail('다른 곳에서 변경된 글입니다. 목록을 새로고침해 주세요.',409);
 const fields=postFields(input);
 db.prepare('UPDATE community_posts SET category=?,title=?,body=?,updated=? WHERE id=?').run(fields.category,fields.title,fields.body,Math.max(now,row.updated+1),row.id);
 return serialize(db.prepare('SELECT * FROM community_posts WHERE id=?').get(row.id),room,admin);
}
