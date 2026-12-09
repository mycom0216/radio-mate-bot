// [sessions.mjs] DJ 관리 화면(스튜디오) 로그인 세션 저장소.
// 주요 export: Sessions 클래스 (set / get / delete / 반복자).
// 연결: server.mjs가 로그인 쿠키 값을 key로 세션을 저장·조회합니다. 암호화(seal/unseal)는 spoon.mjs의 함수를 씁니다.
// 알아둘 점:
//  - 세션 본문은 TOKEN_KEY 기반 키로 봉인(AES-GCM)되어 DB(studio_sessions)에 들어가므로 DB 파일만 유출돼도 내용을 읽을 수 없습니다.
//  - volatile(room)이 true인 방(연습/데모 방)은 DB에 쓰지 않고 메모리에만 둡니다. 서버를 재시작하면 사라집니다.
import {seal,unseal} from './spoon.mjs';
export class Sessions {
 // db: SQLite 연결, key: 봉인용 비밀 키(Buffer), volatile: 방별 "메모리 전용 여부" 판정 함수, now: 시계(테스트에서 교체 가능). 테이블이 없으면 만듭니다.
 constructor(db,{key,volatile=()=>false,now=Date.now}){Object.assign(this,{db,key,volatile,now});this.memory=new Map();db.exec('CREATE TABLE IF NOT EXISTS studio_sessions(key TEXT PRIMARY KEY,room TEXT NOT NULL,expires INTEGER NOT NULL,data TEXT NOT NULL)');}
 // 세션을 저장합니다(같은 key면 덮어씀). 메모리 전용 방이면 Map에, 아니면 봉인해서 DB에 upsert합니다.
 set(key,session){
  if(this.volatile(session.room)){this.memory.set(key,session);return this;}
  this.db.prepare('INSERT INTO studio_sessions VALUES(?,?,?,?) ON CONFLICT(key) DO UPDATE SET room=excluded.room,expires=excluded.expires,data=excluded.data').run(key,session.room,session.expires,seal(session,this.key));return this;
 }
 // 복원된 세션을 DB의 방과 만료 정보와 대조한다. 읽기 실패나 일치하지 않는 레코드는 유효한 로그인으로 돌려주지 않는다.
 decode(row){try{const session=unseal(row.data,this.key);return session.room===row.room&&session.expires===row.expires&&typeof session.csrf==='string'?session:undefined;}catch{return undefined;}}
 // 세션을 꺼냅니다. 메모리 우선, 없으면 DB에서 복원. 만료(expires)가 지났으면 없는 것으로 취급합니다.
 get(key){const row=this.db.prepare('SELECT * FROM studio_sessions WHERE key=?').get(key),session=this.memory.get(key)||(row&&this.decode(row));return session&&session.expires>this.now()?session:undefined;}
 // 로그아웃 등으로 세션을 지웁니다. 메모리·DB 어느 쪽이든 지웠으면 true.
 delete(key){const removed=this.memory.delete(key),result=this.db.prepare('DELETE FROM studio_sessions WHERE key=?').run(key);return removed||result.changes>0;}
 // 모든 유효 세션을 [key, session]으로 훑습니다(예: 방 삭제 시 해당 방 세션 정리). 복호화에 실패한 깨진 레코드는 발견 즉시 삭제합니다.
 *[Symbol.iterator](){
  yield* this.memory;
  for(const row of this.db.prepare('SELECT * FROM studio_sessions').all()){const session=this.decode(row);if(session)yield [row.key,session];else this.delete(row.key);}
 }
}
