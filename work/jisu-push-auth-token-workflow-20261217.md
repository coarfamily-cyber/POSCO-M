# jisu-schedule.yml — 푸시 토큰 env 한 줄 (적용 대기 · 2026-12-17)

`JISU_PUSH_AUTH_TOKEN` 을 워크플로 env 로 넘기는 한 줄은 **Pickle 의 GitHub App 에 `workflows` 권한이 없어
푸시가 거절**된다(GitHub: `refusing to allow a GitHub App to create or update workflow
.github/workflows/jisu-schedule.yml without workflows permission`). 나머지 감사 보완 4건과
`JISU/index.html` 2건은 커밋 `bfe281d`… 로 이미 `main` 에 올라갔다.

## 적용 방법 (둘 중 하나)

1. **GitHub 웹 편집기**(가장 빠름): https://github.com/coarfamily-cyber/POSCO-M/edit/main/.github/workflows/jisu-schedule.yml
   `예약 반영 실행` 스텝의 `env:` 맨 아래에 세 줄을 넣고 Commit.

   ```yaml
           JISU_PUSH_AUTH_TOKEN: ${{ secrets.JISU_PUSH_AUTH_TOKEN }}
   ```

2. **패치 그대로 적용**: `work/jisu-push-auth-token-workflow-20261217.patch` 를 `git apply` (워크플로 권한이 있는
   토큰/계정으로).

## 적용 뒤

- `node tests/audit-fixes-20261129.test.js` 의 감사⑦ 이 skip 에서 **실제 통과**로 바뀐다
  (지금은 워크플로에 이름이 없어 skip).
- 저장소 Settings > Secrets 에 `JISU_PUSH_AUTH_TOKEN` 값이 있어야 실제로 채워진다(없으면 빈 값 → `/api/push` 는 401).
- `api/push.js` 의 `PUSH_REQUIRE_AUTH=1` 과 Vercel 환경변수 토큰이 같은 값이어야 한다.
