// 배포 후 컨테이너 내부에서 실행한다. OAuth 리디렉션을 따라가지 않으므로
// 외부 로그인이나 실제 DJ 계정 없이도 도메인과 설치 파일 누락을 점검할 수 있다.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';

export async function verifyCloud(address, publicUrl) {
  async function get(path, status = 200) {
    const response = await fetch(address + path, {
      redirect: 'manual', signal: AbortSignal.timeout(10000)
    });
    assert.equal(response.status, status, path + ' HTTP ' + response.status);
    return response;
  }

  assert.deepEqual(await (await get('/ready')).json(), {ready: true});
  const session = await (await get('/api/session')).json();
  assert.equal(session.configured, true);
  assert.equal(session.demo, false);
  assert.equal(session.loggedIn, false);
  assert.match(await (await get('/start')).text(), /<html\b/i);

  const login = await get('/oauth/start', 302);
  const destination = new URL(login.headers.get('location'));
  assert.equal(destination.searchParams.get('redirect_uri'), publicUrl + '/oauth/callback');
  // HTTP 200만 확인하면 HTML 오류 페이지가 ZIP 대신 내려온 경우를 놓친다.
  for (const file of ['profile-bridge', 'donation-capture']) {
    const response = await get('/extensions/' + file + '.zip');
    assert.equal(response.headers.get('content-type'), 'application/zip');
    assert.equal(Buffer.from(await response.arrayBuffer()).readUInt32LE(), 0x04034b50);
  }
}

// SSH 설치기는 현재 빌드에 포함된 스크립트를 표준 입력으로 넘긴다.
// 테스트에서 모듈만 import할 때는 서버를 조회하지 않는다.
if (!process.argv[1] || process.argv[1] === '-' || import.meta.url === pathToFileURL(process.argv[1]).href) {
  await verifyCloud('http://127.0.0.1:4310', process.env.PUBLIC_URL);
  console.log('RadioMate: DB, production settings, DJ entry, redirect and downloads OK');
}
