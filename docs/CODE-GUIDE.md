# RadioMate 코드 가이드 (유지보수·공부용)

이 문서는 코드를 처음 읽는 사람을 위한 **지도**예요. 각 파일 맨 위에는 그 파일의 역할·연결 관계·주의점을 적은 한국어 헤더 주석이 있어요. 여기서는 "어디부터 읽을지"와 "무엇이 어디에 있는지"만 짧게 정리해요.

## 1. 큰 그림

```
스푼 채팅방 ──(spoon.mjs: 웹소켓/API)──▶ core.mjs Engine
                                            │  handleAsync → handle → command()
                                            ▼
                                  방 상태 r (Store/SQLite에 저장)
                                            │
                                            ▼
                      outbox.mjs (전송 대기열 · 말투 변환 · 중복/속도 제한)
                                            │
                                            ▼
                               spoon.mjs → 스푼 채팅방에 전송

관리 화면(public/app.js) ──HTTP──▶ server.mjs ──▶ Engine / Store
```

- **채팅 한 줄이 들어오면**: `spoon.mjs`가 받아 `Engine.handleAsync`로 넘기고, 도배 방지 → 명령어 분기(`command()`) → 자연 대화(`converse.mjs`/`ai-chat.mjs`) 순으로 처리해요.
- **봇이 말할 때는 항상** `Outbox.enqueue(room, key, text)`를 거쳐요. 말투 변환(귀여운 말투)과 200자 제한, 같은 말 반복 방지가 여기서 일어나요.
- **상태는 방(room)마다 하나의 객체 `r`** 로 들고 있고, 바꿀 때는 `store.transaction` 안에서 읽고-고치고-저장해요.

## OBS 오버레이의 데이터 흐름

`spoon.mjs`는 실제 방송에서 받은 명령·입장·좋아요·후원 이벤트를 `broadcast-overlay.mjs`에 넘깁니다. 이 모듈은 닉네임, 채팅 내용, 명령 인수와 후원 금액을 버리고 방송에 보여 줄 짧은 이벤트만 메모리에 담아요. `server.mjs`는 DJ가 발급한 비밀 링크에 대해서만 화면과 조회 API를 열고, 저장소의 `core.mjs`에서 미리 허용한 실제 명령 분기 코드를 잘라 제공합니다. `public/broadcast-overlay.mjs`는 이 데이터를 `textContent`로 그려 HTML 삽입을 막으며, OBS에서 읽기 쉬운 투명 카드 모양은 `public/broadcast-overlay.css`가 정합니다. 설정 카드와 링크 버튼은 `public/broadcast-overlay-ui.mjs`와 `public/app.js`에 있어요.

## 2. 처음 읽는 순서 (추천)

1. `core.mjs` 맨 위 헤더 주석 — 섹션 지도와 데이터 흐름이 있어요.
2. `core.mjs`의 `command()` — 모든 채팅 명령어가 모여 있어요. `// ── 묶음 ──` 구분 주석으로 찾아가세요.
3. `outbox.mjs`, `cute-tone.mjs` — 봇 말이 나가는 길과 말투.
4. 관심 있는 기능 모듈(아래 표).
5. `server.mjs` 헤더의 라우트 지도, `public/app.js` 헤더의 화면 구조 지도.

## 3. 파일 지도

### 엔진·저장
| 파일 | 역할 |
|---|---|
| `core.mjs` | 엔진 본체: 설정 기본값/검증, Store(SQLite), Engine, 모든 채팅 명령 |
| `outbox.mjs` | 봇 발언 대기열, 말투 변환 적용, 전송 간격 |
| `spoon.mjs` | 스푼 연결(채팅 수신/전송, 방송 상태, 후원·좋아요 이벤트) |
| `server.mjs` | HTTP 서버: 관리자 API, 공개 페이지, 확장 프로그램용 API |
| `sessions.mjs`, `oauth-flow.mjs`, `android-auth.mjs` | 로그인·세션·기기 연결 |
| `backup.mjs`, `privacy.mjs`, `diagnostics.mjs` | 백업, 개인정보 보호, 진단 |

### 방송 기능 (청취자·DJ 명령)
| 파일 | 기능 |
|---|---|
| `broadcast-tools.mjs` | 로또·타로·날짜·새해·별명·위로·연애운/금전운/건강운·커피·출석 기념일·지난 방송 요약 |
| `quiz.mjs`, `chosung.mjs`, `word-chain.mjs`, `chat-race.mjs` | 퀴즈, 초성 퀴즈, 끝말잇기, 채팅 레이스 |
| `lottery.mjs`, `raffle.mjs`, `cheer.mjs`, `balance.mjs`, `goal.mjs` | 복권, 추첨, 응원, 밸런스 게임, 목표 |
| `song-queue.mjs`, `song-library.mjs`, `song-deletion.mjs`, `music-links.mjs` | 신청곡 |
| `spam-guard.mjs` | 도배 방지(같은 말 5번 / 5초 8번 → 1분 제한) |
| `cute-tone.mjs` | 귀여운 말투·애교, 강도(약하게·보통·강하게) |
| `easy-help.mjs` | 쉬운 도움말(!시작·주제별·오타 추천) |
| `bot-volume.mjs` | 봇 말수 통계·시간당 상한(!봇통계·!봇상한), 킵 초기화 임박 알림 |
| `command-usage.mjs` | 명령어 사용 횟수 날짜별 집계(!사용현황, 기록 탭 카드) |
| `newcomer-guide.mjs` | 신규 청취자 !시작 자동 안내(!신규안내) 조건·기억 |
| `backup-diff.mjs` | 백업 이름표와 복원 미리보기 문장 |
| `plans.mjs` | 요금제(무료·프로): 프로 기능 잠금, 부여·만료, 운영자 API가 쓰는 함수 |
| `donation-stats.mjs` | 스푼 후원 API(donations.read) 읽기·요약: 이번 방송 후원 합계 카드 |
| `fun-pack4.mjs` | 가볍게 즐기기 3(MBTI·사자성어·영어 한마디) 순수 함수. 저장 상태 없음 |
| `fun-pack5.mjs` | 가볍게 즐기기 4(혈액형·우리말·감성 한 줄) 순수 함수. 저장 상태 없음 |
| `fun-pack6.mjs` | 가볍게 즐기기 5(칭호·도전·행운의 장소) 순수 함수. 저장 상태 없음 |
| `fun-pack7.mjs` | 가볍게 즐기기 6(운동·간식·노래 분위기) 순수 함수. 저장 상태 없음 |
| `fun-pack8.mjs` | 가볍게 즐기기 7(영화 장르·취미·꿈 풀이) 순수 함수. 저장 상태 없음 |
| `fun-pack9.mjs` | 가볍게 즐기기 8(이름 풀이·하루 점수·색 조합) 순수 함수. 저장 상태 없음 |
| `fun-pack10.mjs` | 가볍게 즐기기 9~10(계산·단위 변환·나이/띠·글자 수·거꾸로·윷·별점·행운 번호·이름 궁합·올해·순서 정하기) 순수 함수. 저장 상태 없음 |
| `human-touch.mjs` | 사람처럼 말하기 순수 로직(문구 반복 피하기·타자 지연·두 줄 나누기·6시간 기억·감정 공감) |
| `source-viewer.mjs` | 소스 뷰어 목록·읽기와 안전 규칙(git 추적 파일만·비밀 제외·경로 조작 차단) |
| `public/source.html`·`public/source.mjs` | 방송 화면용 소스코드 보기 페이지(`/source`)와 동작(방송 모드 자동 스크롤) |
| `fun-catalog.mjs` | 가볍게 즐기기 카탈로그: 표(데이터)로 정의한 100개+ 명령의 공통 구조. 항목 하나 = 명령 하나 |
| `fun-catalog-data-a~f.mjs` | 카탈로그 문구 데이터(주제별 6개 파일, 146개 명령). 명령을 늘릴 때 여기만 고치면 돼요 |
| `fun-pack3.mjs` | 가볍게 즐기기 2(별자리 운세·닮은 동물·오늘의 속담) 순수 함수. 저장 상태 없음 |
| `fun-pack2.mjs` | 가볍게 즐기기 3종(삼행시·오늘의 컬러·소라고둥) 순수 함수. 저장 상태 없음 |
| `fun-pack.mjs` | 같이 놀기 3종(마니또·릴레이 소설·이모지 퀴즈) 순수 함수, 문제·미션 목록 |
| `speech-style.mjs` | 봇 말씨(존댓말·반말·반항·섞기·친해지기) 말끝 변환, outbox 에서 귀염 다음에 적용 |
| `quick-setup.mjs` | 빠른 설정(!빠른설정·!설정점검, 관리 화면 "처음 시작" 카드) |
| `dj-status.mjs`, `dj-tools.mjs`, `regular-schedule.mjs` | 자리비움·DJ 도구·정기 방송 |
| `chat-level.mjs`, `visits.mjs`, `birthday.mjs`, `fortune.mjs` 등 | 레벨, 방문, 생일, 운세 등 |

### 대화·생활 정보
| 파일 | 역할 |
|---|---|
| `converse.mjs`, `ai-chat.mjs` | 자연 대화(규칙 기반 + AI), 말수 단계 |
| `lifestyle.mjs`, `dining.mjs`, `travel.mjs` | 생활 정보, 맛집, 여행 |
| `weather-*.mjs`, `air-korea.mjs` | 기상청 날씨, 특보, 동네 예보, 미세먼지 |

### 관리 화면 (`public/`)
| 파일 | 역할 |
|---|---|
| `app.js` | 관리 화면 전체(페이지 렌더링, 설정 저장, 명령어 목록 `commandGroups`) |
| `*.mjs` | 화면 부품(재생기, 초대, 음성 알림, 여행 화면 등) |
| `sw.js`, `pwa.mjs` | 설치형 앱(PWA)·오프라인 |

## 4. 새 명령어를 추가할 때 체크리스트

1. `core.mjs`의 `command()`에 `if(cmd==='이름')` 분기를 추가하고, `KNOWN_COMMANDS`에도 이름을 넣어요(없으면 "알 수 없는 명령"으로 처리돼요).
2. 방 상태에 새 필드가 필요하면 `r.필드`로 저장하고 기본값을 `?? / ||`로 안전하게 처리해요(옛 데이터에는 없어요).
3. 봇 답은 `answer()`로 돌려줘요. 말투 변환은 자동이에요.
4. `public/app.js`의 `commandGroups`에 설명을 추가해요.
5. `node docs/build-commands.mjs`로 `docs/COMMANDS.md`를 다시 만들고, `docs/BOT-GUIDE.md`·`docs/NEW-FEATURES.md`도 갱신해요(테스트가 COMMANDS.md와 commandGroups 일치를 검사해요).
6. `test/`에 테스트를 추가하고 `node --test test/*.test.mjs`를 돌려요.
7. 사용 설명서·명령어 PDF를 다시 만들어요(`docs/build-guide-pdf.py`, `docs/build-commands-pdf.py`).

## 5. 주의할 점 (자주 헷갈리는 곳)

- **줄바꿈은 LF**: 저장소 파일은 LF예요. CRLF가 섞이면 소스 문자열을 검사하는 일부 테스트가 깨져요.
- **`public/app.js` 주석에 주의**: `docs/build-commands.mjs`가 이 파일에서 `commandGroups` 선언 문자열을 처음 만나는 곳부터 읽어요. 선언보다 위쪽 주석에 그 문자열을 그대로 쓰지 마세요.
- **시간은 한국 시간(KST)** 기준이에요(`dates(now).day` 등). 날짜 경계 버그가 나면 가장 먼저 의심하세요.
- **응답 간격·쿨다운**(기본 3초/20초) 때문에 테스트에서 연속 호출이 무시될 수 있어요. 테스트에서는 시간을 앞으로 돌려서(`advance`) 확인해요.
- **비밀값**(토큰, API 키, `deploy/temporary.env`)은 코드·주석·문서·로그에 쓰지 않아요.
- **한 번 더 확인할 동작**: 코드를 읽다 보면 `!게임/!낚시/!홀짝 on`이 DJ가 아니어도 켜지고(끄기만 DJ 전용), `!랭크`·`!초이스` 조회가 누구에게나 열려 있어요. 의도된 동작인지 운영하면서 확인해 보세요. (`core.mjs`의 해당 부분에 같은 메모가 있어요.)

## 6. 테스트

- 전체: `node --test test/*.test.mjs` (현재 796개)
- 서버를 띄우는 테스트(`*-http`, `*-e2e`)는 부하가 크면 가끔 시간 초과가 나요. 실패하면 그 파일만 단독으로 다시 돌려 보고, 진짜 실패인지 확인하세요.
