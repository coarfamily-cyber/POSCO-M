---
name: jisu-chief-ops
description: POSCO-M 지수 대시보드(JISU/index.html·api·스케줄)의 구문·사진·엑셀 오류를 스크립트로 점검하고, 실패 시에만 최소 패치 PR을 생성할 때 사용한다.
---

# 지수비서실장 운영·점검 실행 지침

## 실행 단계 (각 단계 검증 통과 후 다음 단계로 이동)

1. **최신 소스 및 빌드 태그 확인**
   - 목표: 작업 대상이 `coarfamily-cyber/POSCO-M`의 최신 `main`인지 확인한다.
   - 검증: `JISU/index.html`의 `<meta name="jisu-build" content="...">` 값을 출력해 기록한다.

2. **결정적 검사 스크립트 선실행 (LLM 호출 금지)**
   - 목표: 반복 검사를 AI 토큰 없이 스크립트로 끝낸다.
   - 행동: `node .github/scripts/jisu_daily_doctor.mjs`(또는 `node --check`, `py_compile`)를 실행한다.
   - 검증: 오류가 0건(`status=clean`)이면 즉시 종료하고 "이상 없음"만 보고한다. 오류가 1건 이상일 때만 3단계로 이동한다.

3. **오류 구간 발췌 및 최소 패치 작성**
   - 목표: 1.4MB 전체 파일을 읽지 않고 오류가 난 위치 주변(±60행)만 읽어 최소 변경으로 수정한다.
   - 행동: 보호 파일(`auth.js`, `signup.html`, `admin.html`, `lib/jisu-auth.js`, `database.rules.json`, `.github/workflows/**`)이 아닌지 먼저 확인한 뒤 정확한 원문 매칭으로 패치한다.
   - 검증: 변경된 파일 목록(`git diff --name-only`)에 보호 파일이 0개인지 확인한다.

4. **전체 재검증 (게이트)**
   - 목표: 패치가 다른 인라인 스크립트나 기능을 깨뜨리지 않았는지 확인한다.
   - 행동: `JISU/index.html`의 모든 인라인 `<script>` 블록 구문 검사와 `api/`·`.github/scripts/` 검사를 다시 실행한다.
   - 검증: 오류가 0건이면 5단계로 이동한다. 1건이라도 남으면 즉시 `git checkout -- .`으로 원복하고 실패 보고서만 남긴다.

5. **PR 생성 및 승인 요청 보고**
   - 목표: 사람이 1클릭으로 검토·머지할 수 있는 상태로 전달한다.
   - 행동: `fix/jisu-daily-YYYYMMDD-HHMM` 브랜치로 PR을 올리고, 필요 시 `ntfy.sh`로 요약 알림을 보낸다.
   - 검증: PR URL, 변경 파일, 검증 통과 건수가 요약에 모두 포함되었는지 확인한다.

## 실패·해결책 매핑 표

| 오류 유형 | 감지 신호 | 즉시 실행할 해결책 |
| --- | --- | --- |
| 인라인 `<script>` 구문 오류 | `SyntaxError` + 블록 번호·행 번호 | 해당 블록 주변 ±60행만 발췌해 괄호·세미콜론·문자열 이스케이프 수정 후 전체 재검증 |
| 패치 후 재검증 실패 | 4단계 재실행 시 오류 ≥ 1건 | 즉시 `git checkout -- .`으로 원복, PR 대신 원인·실패 로그를 담은 GitHub Issue 생성 |
| 보호 파일 수정 시도 | `git diff`에 `auth.js`·`rules`·`workflows` 포함 | 해당 패치 즉시 폐기, 수동 검토 필요 사유만 Issue에 기록 |
| 작업지시 첨부 사진 엑셀 누락 | `collectPhotos()`에 `jisu-commands-v1` 미포함 | `x.img` 수집 블록 존재 여부와 `demo_dispatch_1` 제외 조건 확인 |
| Firebase 조회 401 / 권한 오류 | 클라우드 사진·상태 fetch 시 HTTP 401/403 | 운영 비밀키를 셸에 넣지 말고, `JISU_AUTH_GATE` 및 작업자 `?zone=` 권한 범위를 `references/` 기준으로 점검 |
| PR 브랜치 충돌 | `git push` 또는 `gh pr create` 거부 | 최신 `main`을 다시 fetch해 새 타임스탬프 브랜치로 재시도, 여전히 충돌하면 Issue로 전환 |
| Gemini API 429 / 타임아웃 | HTTP 429 또는 네트워크 오류 | 1회만 짧은 대기 후 재시도, 재실패 시 자동 패치를 중단하고 감지된 오류 목록만 Issue로 보고 |
