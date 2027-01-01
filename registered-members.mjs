// 공개 등록자 수와 운영자 전용 명단은 같은 실제 저장 DB 기준을 사용한다.
// DJ ID는 방의 기본 키이므로 닉네임이 같은 서로 다른 계정도 각각 집계한다.
const registered="id <> 'demo' AND trim(id) <> '' AND id NOT LIKE 'preview-%'";
export const MEMBER_PAGE_SIZE=50;
export function adminIds(value=''){
  return new Set(String(value).split(',').map(id=>id.trim()).filter(id=>id&&id!=='demo'&&!id.startsWith('preview-')));
}
export function registeredMemberCount(db){
  return db.prepare('SELECT COUNT(*) AS n FROM rooms WHERE '+registered).get().n;
}
export function registeredMemberPage(db,page=0){
  if(!Number.isSafeInteger(page)||page<0)throw Error('invalid page');
  const total=registeredMemberCount(db),pages=Math.max(1,Math.ceil(total/MEMBER_PAGE_SIZE));
  page=Math.min(page,pages-1);
  // 닉네임만 반환한다. 이메일, 토큰, ID, 채팅 기록과 사용자 설정은 절대 응답에 포함하지 않는다.
  const rows=db.prepare(`SELECT CASE WHEN json_valid(data) THEN json_extract(data,'$.djProfile.nickname') ELSE NULL END AS nickname
    FROM rooms WHERE ${registered} ORDER BY id LIMIT ? OFFSET ?`).all(MEMBER_PAGE_SIZE,page*MEMBER_PAGE_SIZE);
  return {total,page,pages,memberPageSize:MEMBER_PAGE_SIZE,members:rows.map(({nickname})=>({
    nickname:typeof nickname==='string'&&nickname.trim()?nickname.trim().slice(0,40):null
  }))};
}
