# Vercel 불필요 빌드 스킵 (`vercel.json` 의 `ignoreCommand`) — 2026-12-18

수뽕 님 `"ㅇㅇ"` 승인으로 적용했다. `vercel.json` 을 이 저장소에 처음 넣은 커밋은 `a8bf21a`.

## 왜

`posco-m-jisu` Vercel 무료 팀의 배포 저장공간(10GB)이 75%에 도달했다는 메일이 왔다.
원인은 `JISU/` 정적 화면 커밋(당시 898건)마다 Vercel 이 서버리스 함수용 빌드를 통째로 새로 만들어
스냅샷을 쌓은 것이다. 실제로 Vercel 에서 쓰는 것은 함수뿐이다.

- 라이브 대시보드: GitHub Pages `https://coarfamily-cyber.github.io/POSCO-M/JISU/`
- Vercel 이 쓰이는 곳: `https://posco-m.vercel.app/api/session` · `/api/push` · `/api/enroll` ·
  `/api/approve` · `/api/mail-bridge` (앱 코드에서 확인한 주소는 `session`·`push`)

그래서 함수에 영향을 주는 경로가 바뀔 때만 빌드한다.

## 규칙

```json
{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "ignoreCommand": "b=\"${VERCEL_GIT_PREVIOUS_SHA:-HEAD^}\"; if ! git rev-parse --verify --quiet \"$b\" >/dev/null 2>&1; then exit 1; fi; if git diff --quiet \"$b\" HEAD -- api/ lib/ package.json package-lock.json vercel.json; then exit 0; else exit 1; fi"
}
```

| 바뀐 것 | exit | Vercel |
| --- | --- | --- |
| `api/` · `lib/` · `package.json` · `package-lock.json` · `vercel.json` | 1 | 빌드 |
| `JISU/` · `tests/` · `work/` · `.github/` · `README` 등 문서 | 0 | 빌드 취소(배포 상태 `CANCELED`) |

- 비교 기준은 `VERCEL_GIT_PREVIOUS_SHA`(그 브랜치의 마지막 성공 배포 SHA · Vercel 이 Ignored Build Step
  에 줄 때만 준다), 값이 비어 있으면 `HEAD^`. 여러 커밋을 한 번에 올려도 중간의 `api/` 변경을 놓치지 않는다.
- Vercel 은 `git clone --depth=10` 얕은 클론에서 이 명령을 프로젝트 루트에서 돌린다.

## 안전장치 — 실수로 스킵되지 않게

- 비교 기준을 `git rev-parse --verify` 로 먼저 확인하고, 없거나 diff 가 실패하면 **무조건 `exit 1`**(빌드).
  첫 배포·알 수 없는 SHA·얕은 클론에서 `HEAD^` 가 없을 때 함수 변경이 조용히 배포되지 않는 쪽이 더 위험하다.
- 모든 경로가 0 또는 1 로만 끝난다(128 같은 git 오류 코드가 새지 않는다).

## 강제로 빌드해야 할 때

- Vercel 대시보드 › Deployments › 그 배포 `⋯` › Redeploy 에서 **Use project's Ignore Build Step** 체크를 끄고
  재배포하면 무조건 빌드한다.
- 또는 **감시 경로에 손을 대는** 커밋(예: `api/` 아래 파일에 의미 없는 변경)은 만들지 말고,
  저장공간이 급하면 대시보드에서 오래된 배포를 지운다.

## 주의

- 취소된 빌드도 Vercel 문서상 **배포 횟수(쿼터)·동시 빌드 슬롯**에는 잡힌다(산출물 스냅샷은 쌓이지 않는다).
  하루 배포 한도가 걸릴 만큼 커밋이 많아지면 그때 다시 본다.
- Vercel 이 서빙하는 `JISU/` 정적 사본은 이제 마지막 빌드 시점에 멈춘다. 라이브는 GitHub Pages 이므로 무관하다.

## 검증

- `python3 -m unittest tests.vercel_ignore_build_20261218_test -v` — 14검사(임시 git 저장소 + `file://`
  `--depth 1/2` 얕은 클론을 실제로 만들어 `sh -c` 로 명령을 돌리고 exit code 확인)
- 배포 후: `gh api repos/coarfamily-cyber/POSCO-M/commits/<sha>/status` 의 `Vercel` 상태
