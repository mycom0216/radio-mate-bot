// [sandbox.mjs] 로그인 없이 써 보는 "공개 체험 공간(미리보기)" 관리자.
// 주요 export: PublicSandbox 클래스 (create / has / remove / expire / close).
// 연결: server.mjs가 /api/demo 계열 라우트에서 사용합니다. 운영 DB·OAuth 토큰과 완전히 분리된 메모리 DB(별도 Store/Engine/Spoon)를 만들어, 체험이 실제 방송이나 운영 데이터에 영향을 줄 수 없습니다.
// 제한: 동시에 최대 30개, 방마다 1시간 뒤 자동 삭제. ID는 "preview-" 접두어로 운영 방과 구분합니다.
import {randomUUID} from 'node:crypto';
import {Store,Engine} from './core.mjs';
import {Spoon} from './spoon.mjs';
import {VoiceInbox} from './voice.mjs';
import {deleteRoom} from './privacy.mjs';

// Public previews never share the production database or OAuth credentials.
export class PublicSandbox {
  // voiceDir: 체험용 음성 파일 폴더, limit: 동시 체험 방 수 한도, region: 지역 설정. Spoon에는 빈 설정({})을 넘겨 실제 스푼과 통신하지 않습니다.
  constructor(voiceDir,{now=()=>Date.now(),limit=30,region='kr'}={}){
    this.now=now;this.limit=limit;this.rooms=new Map();
    const store=new Store(),engine=new Engine(store,{region}),spoon=new Spoon(store,engine,{});
    const voice=new VoiceInbox(store.db,voiceDir);this.services={store,engine,spoon,voice};
  }
  // 새 체험 방을 만들고 ID를 돌려줍니다(demo 표시). 한도를 넘으면 503. 만료된 방을 먼저 정리합니다.
  create(){
    this.expire();if(this.rooms.size>=this.limit)throw Object.assign(Error('테스트 공간이 가득 찼습니다. 잠시 후 다시 열어주세요.'),{status:503});
    const id='preview-'+randomUUID();this.rooms.set(id,this.now()+3600000);
    this.services.store.create(id,'나만의 테스트 라디오');
    this.services.store.transaction(id,r=>{r.demo=true;});return id;
  }
  // 체험 방 ID인지 접두어로 판별합니다(운영 방과 라우팅을 나누기 위함).
  has(id){return typeof id==='string'&&id.startsWith('preview-');}
  // 체험 방과 그 음성 데이터를 삭제합니다(privacy.mjs의 deleteRoom 재사용).
  remove(id){if(this.services.store.load(id))deleteRoom(this.services.store,this.services.voice,id);this.rooms.delete(id);}
  // 유효 시간이 지난 체험 방을 모두 삭제합니다.
  expire(){for(const [id,expires] of this.rooms)if(expires<=this.now())this.remove(id);}
  // 체험용 메모리 DB를 닫습니다(서버 종료 시).
  close(){this.services.store.db.close();}
}
