// 이번 방송 후원 합계: 스푼 donations API 읽기(쪽 넘기기·오류 처리)와 요약을 검사합니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchAllDonations, summarizeDonations, MAX_PAGES, NO_SCOPE_MESSAGE } from '../donation-stats.mjs';
import { oauthScope, BASE_SCOPES } from '../bot-follow.mjs';

const d = (id, nickname, stickerName, amount, time = '2026-12-09T03:00:00.000Z') => ({ user: { id, nickname }, stickerName, amount, time });
const json = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

test('요약: 사람별·스티커별 합산, 최근 닉네임, 이상한 항목 건너뜀, 식별자 비노출', () => {
  const list = [
    d('u1', '새닉', '하트', 300, '2026-12-09T05:00:00.000Z'),   // 최신순 → 처음 보이는 닉네임이 최신
    d('u2', '달빛', '왕관', 1000, '2026-12-09T04:00:00.000Z'),
    d('u1', '옛닉', '하트', 100, '2026-12-09T03:00:00.000Z'),
    d('u3', null, '하트', 50),
    { user: { id: 'u4', nickname: 'x' }, stickerName: '하트', amount: 'abc', time: 'x' },
    d('u5', '무효', '하트', 0),
  ];
  const sum = summarizeDonations(list, { limit: 2 });
  assert.equal(sum.total, 1450);
  assert.equal(sum.count, 4);
  assert.deepEqual(sum.donors, [{ name: '달빛', amount: 1000, count: 1 }, { name: '새닉', amount: 400, count: 2 }]);
  assert.deepEqual(sum.stickers.map(x => [x.name, x.amount, x.count]), [['왕관', 1000, 1], ['하트', 450, 3]]);
  assert.equal(sum.first, '2026-12-09T03:00:00.000Z');
  assert.equal(sum.last, '2026-12-09T05:00:00.000Z');
  assert.ok(!JSON.stringify(sum).includes('u1'), '암호화 식별자는 내보내지 않음');
  assert.deepEqual(summarizeDonations([]), { total: 0, count: 0, donors: [], stickers: [], first: null, last: null });
});

test('읽기: nextCursor 를 이어 모든 쪽을 읽고 첫 쪽엔 cursor 가 없다', async () => {
  const calls = [];
  const pages = { '': { donations: [d('a', 'A', '하트', 1)], nextCursor: 'c1' }, c1: { donations: [d('b', 'B', '하트', 2)], nextCursor: 'c2' }, c2: { donations: [d('c', 'C', '하트', 3)], nextCursor: null } };
  const fetchImpl = async (url, init) => { calls.push({ cursor: url.searchParams.get('cursor'), auth: init.headers.Authorization, path: url.pathname }); return json(200, pages[url.searchParams.get('cursor') || '']); };
  const out = await fetchAllDonations({ base: 'https://kr-openapi.spooncast.net', token: 'TOK', fetchImpl });
  assert.equal(out.donations.length, 3);
  assert.equal(out.truncated, false);
  assert.deepEqual(calls.map(c => c.cursor), [null, 'c1', 'c2']);
  assert.ok(calls.every(c => c.auth === 'Bearer TOK' && c.path === '/v1/live/donations'));
});

test('읽기: 순환 cursor·쪽 수 초과는 중단하고 truncated, 형식 오류는 거절', async () => {
  const loop = async () => json(200, { donations: [d('a', 'A', '하트', 1)], nextCursor: 'same' });
  const out = await fetchAllDonations({ base: 'https://x', token: 't', fetchImpl: loop });
  assert.equal(out.truncated, true);
  assert.equal(out.donations.length, 2, '같은 cursor 가 두 번째로 나오면 멈춤');
  let n = 0;
  const endless = async () => json(200, { donations: [], nextCursor: 'c' + (++n) });
  const big = await fetchAllDonations({ base: 'https://x', token: 't', fetchImpl: endless });
  assert.equal(big.truncated, true);
  assert.equal(n, MAX_PAGES);
  await assert.rejects(() => fetchAllDonations({ base: 'https://x', token: 't', fetchImpl: async () => json(200, { donations: 'no', nextCursor: null }) }), /형식/);
  await assert.rejects(() => fetchAllDonations({ base: 'https://x', token: 't', fetchImpl: async () => json(200, { donations: [], nextCursor: 5 }) }), /형식/);
});

test('오류 상태: 404 는 방송 중 아님 표시, 401·403·429·502 는 안내 문장', async () => {
  const run = (status) => fetchAllDonations({ base: 'https://x', token: 't', fetchImpl: async () => json(status, {}) });
  await assert.rejects(() => run(404), (e) => e.notLive === true && /방송 중이 아니에요/.test(e.message));
  await assert.rejects(() => run(401), /다시 연결/);
  await assert.rejects(() => run(403), (e) => e.message === NO_SCOPE_MESSAGE);
  await assert.rejects(() => run(429), /한도/);
  await assert.rejects(() => run(502), /불안정/);
  await assert.rejects(() => run(500), /\(500\)/);
});

test('권한: donations.read 는 기본 요청에 없고 환경변수로만 추가된다', () => {
  assert.equal(BASE_SCOPES.includes('donations.read'), false);
  assert.equal(oauthScope({}).includes('donations.read'), false);
  assert.ok(oauthScope({ SPOON_EXTRA_SCOPES: 'donations.read' }).split(' ').includes('donations.read'));
});
