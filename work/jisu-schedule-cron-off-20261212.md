# jisu-schedule.yml 크론 끄기 — 적용 대기 (2026-12-12)

매일 08:00 크론(`0 23 * * *`)이 남아 있어 서비스 계정 시크릿/규칙 문제로 **매일 실패 메일**이 쌓였다.
실제 08·18시 예약 반영은 Pickle 예약작업(`scheduled-actions/jisu-0800-schedule-apply`)이 수행하므로
워크플로는 **수동 실행(workflow_dispatch)만** 남기면 된다.

## 왜 바로 못 올렸나
GitHub App(Pickle)에 `workflows` 권한이 없어 `.github/workflows/*` 커밋이 거절된다:
`refusing to allow a GitHub App to create or update workflow ... without workflows permission`

## 적용 방법 (둘 중 하나)
1. **사용자가 직접** GitHub 웹 편집기에서 `.github/workflows/jisu-schedule.yml` 를 아래처럼 고친다.
   - `on:` 아래 `schedule:`/`cron` 2줄 삭제 (workflow_dispatch 만 남김)
   - `pip install ... || echo "..."` 에서 `|| echo ...` 제거(설치 실패를 성공으로 넘기지 않게)
   - `JISU_APPLY_BY: gh-actions-0800` → `gh-actions-manual`
2. 또는 Pickle GitHub App 권한에 **Workflows** 를 추가한 뒤 `work/jisu-schedule-cron-off-20261212.patch` 를 적용한다:
   `git apply work/jisu-schedule-cron-off-20261212.patch && git commit -am "..." && git push`

적용 전까지 `tests/chief-visual-20261211.test.js` ⑦ 은 이 항목만 **skip** 한다(나머지는 그대로 검사).
