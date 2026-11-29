# SPEC: jisu-chief-ops (POSCO-M 지수비서실장 운영·점검)

## 1. 목표 및 산출물
- 목표: `coarfamily-cyber/POSCO-M` 지수 대시보드의 구문 오류, 일괄등록 파싱 오류, 현장 사진·엑셀 누락을 조기에 탐지하고 검증된 수정 PR 초안을 생성한다.
- 산출물:
  1. 이상 없음: `status=clean` 로그 1줄 (LLM 호출 0회)
  2. 자동 수정 성공: 재검증을 통과한 `fix/jisu-daily-YYYYMMDD-HHMM` 브랜치 + PR + 한국어 요약
  3. 자동 수정 불가: 변경 원복 후 원인·조치 가이드가 담긴 GitHub Issue

## 2. 권장 모델 및 비용 역할 분리
- 결정적 검사(구문·구조·단위 테스트): Node.js / Python 스크립트 직접 실행 (LLM 미사용)
- 경량 오류 분석·패치 초안: `gemini-2.5-flash`
- 복잡한 구조 리팩토링·수동 심층 점검: 상위 추론 모델

## 3. 반드시 지켜야 할 금지 규칙 (Hard Guardrails)
- `main` 브랜치에 직접 커밋·푸시하거나 PR을 자동 머지하지 않는다.
- 아래 보안·인증·워크플로우 파일은 절대 자동 수정하지 않는다:
  - `JISU/auth.js`, `JISU/signup.html`, `JISU/admin.html`, `lib/jisu-auth.js`, `database.rules.json`, `.github/workflows/**`
- 실행 환경에 `FIREBASE_SERVICE_ACCOUNT_JSON`, `ENROLL_SECRET`, Vercel 프로덕션 토큰을 주입하지 않는다.
- 검증(전체 인라인 `<script>` 구문 검사 + 핵심 테스트)을 통과하지 못한 패치는 즉시 롤백한다.

## 4. 품질 평가 기준 (우버식 혼합 평가)
- 정적 검증(5%): 인라인 `<script>` 전체 구문 통과 + `api/`·`lib/`·`.github/scripts/` 구문 통과
- 과정 검증(80%): 정상 코드에서 불필요한 LLM 호출이 0회인지, 오류 시 보호 파일을 건드리지 않고 PR만 올리는지 채점
- 사람 검토(15%): 실제 발생한 일괄등록·엑셀 버그를 `tests/` 회귀 케이스에 추가하고 PR diff를 최종 승인
