# jisu-schedule.yml — 시크릿 env 2줄 (적용 대기 · 2026-12-22 P0)

P0 긴급 묶음에서 `.github/workflows/jisu-schedule.yml` 의 `예약 반영 실행` 스텝 env 에
`JISU_PUSH_AUTH_TOKEN` · `JISU_NTFY_PREFIX` 를 넘기는 변경이 필요하다.

Pickle(GitHub App)에 `workflows` 권한이 없어 `.github/workflows/*` 를 포함한 푸시가 GitHub 에서
거절된다(`refusing to allow a GitHub App to create or update workflow ... without workflows permission`).
그래서 코드·테스트·패치 파일은 `main` 에 올라갔고, 워크플로 파일만 아래 방법 중 하나로 수뽕 님이 적용하면 된다.
(2026-12-17 의 `work/jisu-push-auth-token-workflow-20261217.patch` 는 `JISU_PUSH_AUTH_TOKEN` 한 줄만 있던
이전 패치이며, 이 2026-12-22 패치가 그 내용 + `JISU_NTFY_PREFIX` 를 함께 담는다.)

## 적용 방법 (둘 중 하나)

1. **GitHub 웹 편집기**(가장 빠름): https://github.com/coarfamily-cyber/POSCO-M/edit/main/.github/workflows/jisu-schedule.yml
   `예약 반영 실행` 스텝의 `env:` 에 아래 두 줄을 넣고 Commit.

   ```yaml
           JISU_PUSH_AUTH_TOKEN: ${{ secrets.JISU_PUSH_AUTH_TOKEN }}
           JISU_NTFY_PREFIX: ${{ secrets.JISU_NTFY_PREFIX }}
   ```

2. **패치 그대로 적용**: `work/jisu-schedule-secrets-workflow-20261222.patch` 를 `git apply` (워크플로 권한이 있는
   토큰/계정으로).

## 적용 전/후

- GitHub Actions `JISU 달력 예약 자동 반영` 워크플로는 현재 `workflow_dispatch` 수동 실행만 연결돼 있고,
  매일 08:00 실행은 워크스페이스 예약 작업(`scheduled-actions/jisu-0800-schedule-apply`, 스크립트 사본 동일)이 맡는다.
  예약 작업 쪽 스크립트는 이번 커밋과 같이 수정 완료(412 재시도 알림 누락 수정).
- 저장소 Settings > Secrets 에 `JISU_PUSH_AUTH_TOKEN`(Vercel `api/push.js` 의 `PUSH_REQUIRE_AUTH=1` 과 같은 값)과
  `JISU_NTFY_PREFIX`(선택: `api/push.js` 의 값과 같게)를 등록해야 워크플로에서 실제로 채워진다.
  비어 있으면 빈 문자열이며 기존처럼 미설정과 동일하게 동작한다(Web Push 401 시 스케줄러 경고 로그).
- 적용 뒤 `node tests/p0-security-20261222.test.js` 와 `node tests/audit-fixes-20261129.test.js` 감사⑦ 이
  워크플로 원문 기준으로 실제 통과한다.
