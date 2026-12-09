// 디데이·골라줘·동전·응원·신청접수 명령을 검사합니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine, Store } from '../core.mjs';
import { parseDday, ddayLabel, parsePicks } from '../broadcast-tools.mjs';

const NOW = Date.parse('2026-12-09T03:00:00Z'); // 한국 시간 2026-12-09 12:00
function setup(int = (a, b) => a) {
  const store = new Store(); let time = NOW, seq = 0;
  const engine = new Engine(store, { now: () => time, int });
  store.create('a', 'A');
  const say = (message, user = 'u1', nickname = '하늘') => { time += 21000; return engine.handle('a', { id: 'm' + (++seq), user: { id: user, nickname }, message, isDj: user === 'dj' }).text || ''; };
  return { store, say, advance: ms => { time += ms; } };
}

test('디데이 날짜 해석: 여러 형식, 지난 날짜(MM-DD)는 내년, 없는 날짜는 거절', () => {
  assert.equal(parseDday('2027-01-01', NOW), '2027-01-01');
  assert.equal(parseDday('2027/1/5', NOW), '2027-01-05');
  assert.equal(parseDday('12-25', NOW), '2026-12-25');
  assert.equal(parseDday('1월 1일', NOW), '2027-01-01', '올해 지난 날짜는 다가오는 해로');
  assert.equal(parseDday('12-09', NOW), '2026-12-09', '오늘은 오늘로');
  for (const bad of ['', '내일', '2027-02-30', '13-01', '2027-13-01']) assert.equal(parseDday(bad, NOW), null, bad);
  assert.equal(ddayLabel('2026-12-25', NOW), 'D-16');
  assert.equal(ddayLabel('2026-12-09', NOW), 'D-DAY 🎉');
  assert.equal(ddayLabel('2026-12-01', NOW), 'D+8');
});

test('!디데이: DJ만 설정·삭제, 날짜순 목록, 같은 이름은 덮어쓰기, 최대 5개', () => {
  const f = setup();
  assert.match(f.say('!디데이'), /아직 DJ가 디데이를 정하지 않았어요/);
  assert.match(f.say('!디데이', 'dj', 'DJ'), /!디데이 설정/);
  assert.match(f.say('!디데이 설정 12-25 크리스마스'), /DJ만/);
  assert.match(f.say('!디데이 설정 12-25 크리스마스', 'dj', 'DJ'), /크리스마스 D-16 \(2026-12-25\) 으로 저장/);
  f.say('!디데이 설정 2027-01-01 새해', 'dj', 'DJ');
  f.say('!디데이 설정 12-10 정규방송', 'dj', 'DJ');
  const list = f.say('!디데이');
  assert.ok(list.indexOf('정규방송 D-1') < list.indexOf('크리스마스 D-16') && list.indexOf('크리스마스') < list.indexOf('새해 D-23'), list);
  f.say('!디데이 설정 12-24 크리스마스', 'dj', 'DJ');
  assert.match(f.say('!디데이'), /크리스마스 D-15/, '같은 이름은 날짜만 바뀜');
  assert.match(f.say('!디데이 설정 내일 오늘', 'dj', 'DJ'), /사용법/);
  assert.match(f.say('!디데이 설정 3-1 ' + '가'.repeat(21), 'dj', 'DJ'), /20자/);
  f.say('!디데이 설정 3-1 봄', 'dj', 'DJ'); f.say('!디데이 설정 4-1 만우절', 'dj', 'DJ');
  assert.match(f.say('!디데이 설정 5-5 어린이날', 'dj', 'DJ'), /최대 5개/);
  assert.match(f.say('!디데이 삭제 1', 'dj', 'DJ'), /정규방송 디데이를 지웠어요/);
  assert.match(f.say('!디데이 삭제 봄', 'dj', 'DJ'), /봄 디데이를 지웠어요/);
  assert.match(f.say('!디데이 삭제 9', 'dj', 'DJ'), /못 찾았어요/);
  assert.match(f.say('!디데이 삭제 1'), /DJ만/);
});

test('!골라줘: 띄어쓰기·쉼표 구분, 개수·길이 제한, 항목 중 하나를 돌려줍니다', () => {
  assert.deepEqual(parsePicks('치킨 피자 족발'), ['치킨', '피자', '족발']);
  assert.deepEqual(parsePicks('떡볶이 라면, 순대 국밥'), ['떡볶이 라면', '순대 국밥'], '쉼표가 있으면 쉼표로만 나눔');
  assert.deepEqual(parsePicks('a a b'), ['a', 'b'], '중복 제거');
  assert.throws(() => parsePicks('하나'), /사용법/);
  assert.throws(() => parsePicks('1 2 3 4 5 6 7 8 9 10 11'), /최대 10개/);
  assert.throws(() => parsePicks('가 ' + '나'.repeat(21)), /20자/);
  const first = setup((a, b) => a), last = setup((a, b) => b);
  assert.match(first.say('!골라줘 치킨 피자 족발'), /하늘님, 저는 "치킨" 추천해요! \(3개 중\)/);
  assert.match(last.say('!골라줘 치킨 피자 족발'), /"족발" 추천/);
  assert.match(first.say('!골라줘 하나'), /사용법/);
});

test('!동전: 앞면 또는 뒷면', () => {
  assert.match(setup((a, b) => a).say('!동전'), /하늘님의 동전 던지기 결과: 뒷면!/);
  assert.match(setup((a, b) => b).say('!동전'), /결과: 앞면!/);
});

test('!응원: 하루 단위로 응원 횟수를 세고 다음 날 새로 시작합니다', () => {
  const f = setup();
  assert.match(f.say('!응원'), /하늘님이 DJ를 응원해요! 오늘 응원 1번$/);
  assert.match(f.say('!응원', 'u2', '바다'), /바다님이 DJ를 응원해요! 오늘 응원 2번$/);
  assert.match(f.say('!응원'), /오늘 응원 3번 \(내 응원 2번\)/);
  f.advance(24 * 3600000);
  assert.match(f.say('!응원'), /오늘 응원 1번$/);
});

test('!신청접수: 누구나 상태 확인, DJ만 켜고 끄며 설정이 바뀝니다', () => {
  const f = setup();
  assert.match(f.say('!신청접수'), /지금 (열려|닫혀) 있어요\.$/);
  assert.match(f.say('!신청접수 off'), /DJ만/);
  assert.match(f.say('!신청접수 off', 'dj', 'DJ'), /닫았어요/);
  assert.equal(f.store.load('a').settings.requests, false);
  f.say('!내정보 생성');
  assert.match(f.say('!신청곡 아이유 - 좋은 날', 'u1'), /닫혀 있습니다/);
  assert.match(f.say('!신청접수', 'dj', 'DJ'), /닫혀 있어요\. \(!신청접수 on \/ off\)/);
  assert.match(f.say('!신청접수 켜기', 'dj', 'DJ'), /사용법/);
  assert.match(f.say('!신청접수 on', 'dj', 'DJ'), /열었어요/);
  assert.equal(f.store.load('a').settings.requests, true);
});

test('!규칙·!소개·!링크: DJ가 정하고 누구나 보며, 150자 제한·지우기·카드별 따로 저장', () => {
  const f = setup();
  assert.match(f.say('!규칙'), /📜 방송 규칙: 아직 DJ가 적어 두지 않았어요\./);
  assert.match(f.say('!규칙', 'dj', 'DJ'), /비어 있어요\. !규칙 설정 내용/);
  assert.match(f.say('!규칙 설정 욕설 금지'), /DJ만 바꿀 수 있어요/);
  assert.match(f.say('!규칙 설정 욕설 금지,   서로 존중해요', 'dj', 'DJ'), /방송 규칙 저장 완료/);
  assert.match(f.say('!소개 설정 매일 밤 10시 노래하는 DJ입니다', 'dj', 'DJ'), /DJ 소개 저장 완료/);
  assert.match(f.say('!링크 설정 인스타 @radiomate'), /DJ만/);
  f.say('!링크 설정 인스타 @radiomate', 'dj', 'DJ');
  assert.equal(f.say('!규칙'), '📜 방송 규칙: 욕설 금지, 서로 존중해요');
  assert.equal(f.say('!소개'), '🙋 DJ 소개: 매일 밤 10시 노래하는 DJ입니다');
  assert.equal(f.say('!링크'), '🔗 DJ 링크: 인스타 @radiomate');
  assert.match(f.say('!규칙 설정 ' + '가'.repeat(151), 'dj', 'DJ'), /150자/);
  assert.match(f.say('!규칙 설정', 'dj', 'DJ'), /사용법/);
  assert.match(f.say('!규칙 욕설 금지', 'dj', 'DJ'), /사용법/);
  assert.match(f.say('!규칙 지우기'), /DJ만/);
  assert.match(f.say('!규칙 지우기', 'dj', 'DJ'), /방송 규칙 삭제 완료/);
  assert.match(f.say('!규칙'), /아직 DJ가 적어 두지 않았어요/);
  assert.equal(f.say('!소개'), '🙋 DJ 소개: 매일 밤 10시 노래하는 DJ입니다', '다른 카드는 그대로');
});

test('!출석현황: 오늘 출석한 사람 수와 최장 연속 출석', () => {
  const f = setup();
  assert.match(f.say('!출석현황'), /오늘은 아직 출석한 청취자가 없어요/);
  f.say('!내정보 생성'); f.say('!출석');
  assert.match(f.say('!출석현황'), /오늘 출석 1명$/);
  f.say('!내정보 생성', 'u2', '바다'); f.say('!출석', 'u2', '바다');
  f.store.transaction('a', r => { r.users.u2.attendStreak = 5; r.users.u2.attendance = '2026-12-09'; });
  const text = f.say('!출석현황', 'u3', '구름');
  assert.match(text, /오늘 출석 2명 · 최장 연속 출석 바다님 5일/);
  f.say('!내정보 생성', 'u3', '구름');
  assert.match(f.say('!출석현황', 'u3', '구름'), /!출석 으로 나도 출석해요/);
});

import { lottoNumbers, parseRange, QUOTES, GOODNIGHTS } from '../broadcast-tools.mjs';

test('로또 번호: 6개, 1~45, 중복 없음, 작은 수부터 (어떤 난수가 와도)', () => {
  for (const int of [(a, b) => a, (a, b) => b, (a, b) => Math.floor((a + b) / 2)]) {
    const nums = lottoNumbers(int);
    assert.equal(nums.length, 6); assert.equal(new Set(nums).size, 6);
    assert.ok(nums.every(x => x >= 1 && x <= 45)); assert.deepEqual(nums, [...nums].sort((a, b) => a - b));
  }
  assert.deepEqual(lottoNumbers((a, b) => a), [1, 2, 3, 4, 5, 6]);
  assert.match(setup((a, b) => a).say('!로또'), /하늘님의 행운 번호: 1 · 2 · 3 · 4 · 5 · 6/);
});

test('!랜덤: 1~N 또는 최소~최대, 잘못된 값은 사용법', () => {
  assert.deepEqual(parseRange('100'), { min: 1, max: 100 });
  assert.deepEqual(parseRange('5 10'), { min: 5, max: 10 });
  assert.deepEqual(parseRange('5~10'), { min: 5, max: 10 });
  assert.deepEqual(parseRange('5-10'), { min: 5, max: 10 });
  for (const bad of ['', 'abc', '10 5', '5 5', '1 2 3', '1000000001']) assert.throws(() => parseRange(bad), /사용법|작아야|10억/, bad);
  assert.match(setup((a, b) => b).say('!랜덤 100'), /하늘님, 1~100 중에서 100!/);
  assert.match(setup((a, b) => a).say('!랜덤 5 10'), /5~10 중에서 5!/);
  assert.match(setup().say('!랜덤 가나다'), /사용법/);
});

test('!건배: 하루 단위로 건배 횟수를 세고 다음 날 새로 시작', () => {
  const f = setup();
  assert.match(f.say('!건배'), /하늘님이 건배! 오늘 건배 1번/);
  assert.match(f.say('!건배', 'u2', '바다'), /바다님이 건배! 오늘 건배 2번/);
  f.advance(24 * 3600000);
  assert.match(f.say('!건배'), /오늘 건배 1번/);
});

test('!굿나잇·!잘자·!명언: 준비된 문구 중에서 골라 줍니다', () => {
  assert.equal(setup((a, b) => a).say('!굿나잇'), `🌙 하늘님, ${GOODNIGHTS[0]}`);
  assert.equal(setup((a, b) => b).say('!잘자'), `🌙 하늘님, ${GOODNIGHTS.at(-1)}`);
  assert.equal(setup((a, b) => a).say('!명언'), `💬 ${QUOTES[0]}`);
  assert.equal(setup((a, b) => b).say('!명언'), `💬 ${QUOTES.at(-1)}`);
  assert.ok(QUOTES.length >= 20 && new Set(QUOTES).size === QUOTES.length);
});

import { popularSongs, topRequesters, cleanTarget } from '../broadcast-tools.mjs';

test('!인기곡·!신청왕: 최근 재생 기록으로 순위를 만듭니다', () => {
  const hist = [
    { title: '좋은 날', user: 'a', name: '하늘' }, { title: '좋은날', user: 'b', name: '바다' }, { title: '좋은 날', user: 'a', name: '하늘' },
    { title: '밤편지', user: 'a', name: '하늘' }, { title: '봄날', user: 'c', name: '구름' }, { title: '', user: 'z', name: '무명' },
  ];
  assert.deepEqual(popularSongs(hist).map(x => [x.title, x.count]), [['좋은 날', 3], ['밤편지', 1], ['봄날', 1]], '띄어쓰기·대소문자 무시, 빈 제목 제외');
  assert.equal(popularSongs(hist, 2).length, 2);
  assert.deepEqual(topRequesters(hist).map(x => [x.name, x.count]), [['하늘', 3], ['구름', 1], ['바다', 1]]);
  assert.deepEqual(popularSongs([]), []);
  const f = setup();
  assert.match(f.say('!인기곡'), /아직 재생을 마친 곡이 없어요/);
  f.store.transaction('a', r => { r.songHistory = hist; });
  assert.match(f.say('!인기곡'), /🔥 인기 신청곡 TOP 3: 1\. 좋은 날 ×3 · 2\. 밤편지 · 3\. 봄날 \(최근 6곡 기준\)/);
  assert.match(f.say('!신청왕'), /🎤 신청왕: 🥇 하늘 3곡 · 🥈 구름 1곡 · 🥉 바다 1곡/);
});

test('!하이파이브·!축하: 이름만 불러 주고, 자기 자신·빈 이름·긴 말은 거절', () => {
  assert.equal(cleanTarget('@바다님'), '바다');
  assert.throws(() => cleanTarget(''), /닉네임/);
  assert.throws(() => cleanTarget('가'.repeat(21)), /닉네임/);
  const f = setup();
  assert.equal(f.say('!하이파이브 바다'), '🙌 하늘님과 바다님이 하이파이브! 짝~');
  assert.equal(f.say('!하이파이브 @구름님'), '🙌 하늘님과 구름님이 하이파이브! 짝~');
  assert.match(f.say('!하이파이브 하늘'), /혼자서는 하이파이브가 어려워요/);
  assert.match(f.say('!하이파이브'), /닉네임을 적어/);
  assert.equal(f.say('!축하 바다 생일 축하해요'), '🎉 하늘님이 바다님을 축하해요! "생일 축하해요" 다 같이 짝짝짝!');
  assert.equal(f.say('!축하 바다'), '🎉 하늘님이 바다님을 축하해요! 다 같이 짝짝짝!');
  assert.match(f.say('!축하 하늘'), /스스로를 축하/);
  assert.match(f.say('!축하 바다 ' + '가'.repeat(41)), /40자/);
});

import { compatibility, compatLabel, moodTally } from '../broadcast-tools.mjs';

test('!궁합: 이름 순서와 상관없이 같은 날은 같은 점수(0~100), 날이 바뀌면 달라질 수 있음', () => {
  const s = compatibility('하늘', '바다', '2026-12-09');
  assert.ok(Number.isInteger(s) && s >= 0 && s <= 100);
  assert.equal(compatibility('바다', '하늘', '2026-12-09'), s);
  assert.equal(compatibility('@바다님', '하늘', '2026-12-09'), s, '@·님 무시');
  assert.equal(compatibility('하늘', '바다', '2026-12-09'), s);
  assert.ok([...Array(30).keys()].some(i => compatibility('하늘', '바다', `2026-12-${String(i + 1).padStart(2, '0')}`) !== s));
  assert.match(compatLabel(95), /천생연분/); assert.match(compatLabel(0), /알아 가는 중/);
  const f = setup();
  const text = f.say('!궁합 바다');
  assert.match(text, /^💘 하늘님과 바다님의 오늘 궁합은 \d+점! /);
  assert.equal(f.say('!궁합 바다'), text, '같은 날 같은 결과');
  assert.match(f.say('!궁합 하늘'), /스스로와의 궁합은 100점/);
  assert.match(f.say('!궁합'), /닉네임을 적어/);
});

test('!기분: 하루 단위로 기분을 모으고 집계하며, 목록에 없는 기분은 거절', () => {
  assert.deepEqual(moodTally({a: '신남', b: '신남', c: '피곤'}), [{ mood: '신남', count: 2 }, { mood: '피곤', count: 1 }]);
  const f = setup();
  assert.match(f.say('!기분'), /기분을 남긴 분이 아직 없어요/);
  assert.match(f.say('!기분 신남'), /🥳 기분 기록 완료! 오늘의 기분 \(1명\): 🥳신남 1/);
  assert.match(f.say('!기분 신남', 'u2', '바다'), /\(2명\): 🥳신남 2/);
  assert.match(f.say('!기분 피곤', 'u2', '바다'), /\(2명\): 🥳신남 1 · 😴피곤 1/, '다시 고르면 바뀜');
  assert.match(f.say('!기분 화남'), /신남 · 좋음 · 설렘 · 보통 · 피곤 · 우울 중에서/);
  assert.match(f.say('!기분'), /^오늘의 기분 \(2명\)/);
  f.advance(24 * 3600000);
  assert.match(f.say('!기분'), /아직 없어요/, '다음 날 새로 시작');
});

test('!추천곡: 최근 재생한 곡 중에서 하나를 골라 줍니다', () => {
  const f = setup((a, b) => b);
  assert.match(f.say('!추천곡'), /아직 추천할 곡이 없어요/);
  f.store.transaction('a', r => { r.songHistory = [{ title: '봄날' }, { title: '좋은 날' }, { title: '봄날' }, { title: '' }]; });
  assert.equal(f.say('!추천곡'), '🎵 오늘의 추천곡: 좋은 날', '중복·빈 제목 제외 후 마지막 곡');
});

import { luckScore, COFFEES } from '../broadcast-tools.mjs';
import { kstDateLabel, daysToNewYear, nicknameToday, COMFORTS } from '../broadcast-tools.mjs';
import { luckyToday, tarotToday, kstClock, LUCKY_COLORS, LUCKY_ITEMS, TAROT } from '../broadcast-tools.mjs';

test('!럭키·!타로: 같은 사람은 같은 날 같은 결과, 값은 목록 안에서만', () => {
  const l = luckyToday('u1', '2026-12-09');
  assert.deepEqual(luckyToday('u1', '2026-12-09'), l);
  assert.ok(LUCKY_COLORS.includes(l.color) && LUCKY_ITEMS.includes(l.item) && l.number >= 1 && l.number <= 99);
  assert.ok([...Array(20).keys()].some(i => luckyToday('u1', `2026-12-${String(i + 1).padStart(2, '0')}`).color !== l.color || luckyToday(`x${i}`, '2026-12-09').item !== l.item));
  const t = tarotToday('u1', '2026-12-09');
  assert.deepEqual(tarotToday('u1', '2026-12-09'), t);
  assert.ok(TAROT.some(([name]) => name === t.name));
  const f = setup();
  const lucky = f.say('!럭키'), tarot = f.say('!타로');
  assert.match(lucky, /^🍀 하늘님의 오늘 럭키: 색 \S+ · 숫자 \d+ · 아이템 \S+$/);
  assert.match(tarot, /^🔮 하늘님의 오늘의 타로: .+ — .+/);
  assert.equal(f.say('!럭키'), lucky); assert.equal(f.say('!타로'), tarot);
});

test('!몇시: 한국 시간을 오전/오후로 알려 줍니다', () => {
  assert.equal(kstClock(Date.UTC(2026, 11, 9, 6, 7)), '오후 3시 07분'); // 15:07 KST
  assert.equal(kstClock(Date.UTC(2026, 11, 9, 15, 0)), '오전 12시 00분'); // 00:00 KST
  assert.equal(kstClock(Date.UTC(2026, 11, 9, 3, 30)), '오후 12시 30분'); // 12:30 KST
  assert.match(setup().say('!몇시'), /^🕒 지금은 한국 시간 (오전|오후) \d+시 \d{2}분이에요\.$/);
});

test('!날짜·!새해: 한국 시간 기준 날짜와 새해까지 남은 날수', () => {
  assert.equal(kstDateLabel(NOW), '2026년 12월 9일 수요일');
  assert.equal(kstDateLabel(Date.UTC(2026, 11, 31, 15, 0)), '2027년 1월 1일 금요일', '한국 시간 자정 넘김');
  assert.deepEqual(daysToNewYear(NOW), { days: 23, year: 2027 });
  assert.deepEqual(daysToNewYear(Date.UTC(2026, 11, 31, 3, 0)), { days: 1, year: 2027 });
  assert.deepEqual(daysToNewYear(Date.UTC(2026, 11, 31, 15, 0)), { days: 0, year: 2027 });
  assert.deepEqual(daysToNewYear(Date.UTC(2027, 0, 2, 3, 0)), { days: 364, year: 2028 });
  const f = setup();
  assert.equal(f.say('!날짜'), '📅 오늘은 2026년 12월 9일 수요일이에요.');
  assert.equal(f.say('!새해'), '🎍 2027년 새해까지 D-23!');
});

test('!별명·!위로: 별명은 사람·날짜별로 고정, 위로는 목록에서 하나', () => {
  assert.equal(nicknameToday('u1', '2026-12-09'), nicknameToday('u1', '2026-12-09'));
  const f = setup();
  const a = f.say('!별명');
  assert.match(a, /^🏷️ 하늘님의 오늘 별명: \S+ \S+$/);
  assert.equal(f.say('!별명'), a);
  assert.equal(f.say('!위로'), `🤍 ${COMFORTS[0]}`);
});

test('!연애운·!금전운·!건강운: 사람·날짜·종류별 고정 점수(1~100)', () => {
  const s = luckScore('u1', '2026-12-09', '연애운');
  assert.deepEqual(luckScore('u1', '2026-12-09', '연애운'), s);
  assert.ok(s.score >= 1 && s.score <= 100 && s.note);
  assert.equal(luckScore('u', 'd', 'k').note === '' , false);
  const f = setup();
  for (const [cmd, icon] of [['연애운', '💘'], ['금전운', '💰'], ['건강운', '💪']]) {
    const a = f.say('!' + cmd);
    assert.match(a, new RegExp(`^${icon} 하늘님의 오늘 ${cmd}: \\d+점 — .+`));
    assert.equal(f.say('!' + cmd), a);
  }
});

test('!박수·!커피: 박수는 하루 누적, 다음 날 새로 시작 / 커피는 목록에서 하나', () => {
  const f = setup();
  assert.match(f.say('!박수'), /오늘 박수 1번/);
  assert.match(f.say('!박수', 'u2', '바다'), /^👏 바다님이 박수! 오늘 박수 2번/);
  f.advance(24 * 3600000);
  assert.match(f.say('!박수'), /오늘 박수 1번/);
  assert.equal(f.say('!커피'), `☕ 하늘님께 오늘의 한 잔: ${COFFEES[0]}`);
});
