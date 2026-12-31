# RadioMate 24시간 검사 결과

이 문서는 2026-12-31 대화에서 보고된 검사 결과를 보존한다. 문서 등록 시 원본 작업 기록을 별도로 재검증하지 않았다.

- [GitHub Actions 실행](https://github.com/mycom0216/radio-mate-bot/actions/runs/52470126615): completed / success
- [Jobs API](https://api.github.com/repos/mycom0216/radio-mate-bot/actions/runs/52470126615/jobs?per_page=100): total_count=74 (sample00~sample72 73개 및 report 1개)
- 일반 cron 지연 대신 유한한 대기 타이머 기반 검사 사용.

| 항목 | 보고 결과 |
|---|---|
| 첫 표본 | sample00 — 2026-12-29 16:08:27 KST |
| 마지막 표본 | sample72 — 2026-12-30 16:34:37 KST |
| 관측 시간 | 24시간 26분 10초 |
| Test production without credentials 실제 실행 | 73/73 |
| 통과 / 실패 / 미측정 | 73 / 0 / 0 |
| Recovered after retry 성공 / 건너뜀 | 0 / 73 |
| 최대 검사 간격 | 20분 37초 |
| 최소 검사 간격 | 20분 13초 |

모든 표본 job과 테스트 단계는 completed / success로 보고되었으며 재시도 복구 단계는 모두 skipped였다.

## 운영 엔드포인트

- [/start](https://radiomate-mycom0216.gallanttamarind4.chatgpt.site/start)
- [/ready](https://radiomate-mycom0216.gallanttamarind4.chatgpt.site/ready): 읽기 전용 확인 결과 `{"ready":true}`로 보고됨.

## 절전 후 자동 복귀 (별도 기록)

[2026-12-29 기록](https://github.com/mycom0216/radio-mate-bot/blob/main/deploy/availability-2026-12-29.md), 모든 시각 KST:

- 15:23:20 Railway SLEEPING
- 15:23:21 /start HTTP 200, X-RadioMate-Source: edge
- 15:23:28 /ready HTTP 200, ready=true, 첫 응답 7,310ms
- 15:23:29 배포 SUCCESS, 인스턴스 RUNNING
- 수동 재시작 및 재배포 없이 복귀했다고 기록됨.

[별도 Actions 실행](https://github.com/mycom0216/radio-mate-bot/actions/runs/52466479849): 2026-12-29 15:42:05~15:42:17 KST, Test production without credentials 성공. 이 실행은 SLEEPING 상태를 직접 관측한 것이 아니라 복귀 후 독립 테스트 성공 기록이다.

## 검증 범위 및 한계

공개 엔드포인트 준비 상태 및 인증정보 없는 운영 HTTP/DB 검사에 대한 표본 결과이며, 검사 사이 무중단 운영, 실제 방송 채팅 송수신 또는 Spoon 로그인 성공을 보장하지 않는다. 검사에 PC, 비공개 키, 유료 변경, 운영 데이터 수정 및 Spoon 로그인을 사용하지 않았다고 보고되었다. 이번 문서 등록은 운영 코드나 설정을 변경하지 않는다.
