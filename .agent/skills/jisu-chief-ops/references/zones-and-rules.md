# 참고: 구역 키 목록 · 일괄등록 파싱 규칙 (POSCO-M)

> 이 문서는 `SKILL.md` 3~4단계에서 오류 원인을 좁힐 때만 읽는다.
> 기준 스냅샷: `main` @ `1c49f10`, `JISU/index.html` `jisu-build` = **202611291400** (1,446,263 B · 19,468행).
> 행 번호는 이 빌드 기준이며, 함수 이름으로 다시 찾으면 이후 빌드에서도 쓸 수 있다.

## 1. 구역 키

### 1-1. 지도·사이드바 구역 (14개, `const ZONES` in `JISU/index.html`)

| 키 | 표기 | 비고 |
| --- | --- | --- |
| `outbound` | 출고 (OUTBOUND) | 하위 품목 키 있음 (1-3) |
| `inbound` | 입고 (INBOUND) | 하위 품목 키 있음 (1-3) |
| `packaging` | 포장 2동 (PACKAGING · 2) | |
| `packaging-d` | 포장 3동 (PACKAGING · 3) | 키에 `-d` 가 붙어도 3동 |
| `pitch` | 피치 (PITCH) | 부원료 투입·분쇄·원료 이동 |
| `environment` | 환경 (ENVIRONMENT) | 1~14호기·메인통로·분체·충진기·포장기·소성로 |
| `production-a` ~ `production-h` | 생산 A ~ H | 8개 라인 |

- 같은 목록이 세 곳에 복제되어 있다. **한 곳만 고치면 어긋난다.**
  - `ALL_ZONES` (`?zone=` 허용·사진 조회): 위 14개 + **`warehouse`**
  - `V2_ZONES` / `V2_PARTS` (기기별 저장 묶음, `_admin`·`_notice` 추가)
  - `.github/scripts/jisu_apply_schedule.py` `ZONE_MIRROR_KEYS` (위 14개, `warehouse` 없음 → 미러에서는 `_admin` 으로 감)
- `warehouse` 는 화면·사진에는 있지만 V2·예약 미러 목록에는 없다. 작업 카드가 `warehouse` 로 저장되면 미러에서 `_admin` 버킷으로 간다(버그가 아니라 현재 사양).

### 1-2. 건물 상세 (지도에서 상세 창을 여는 키, 구역 카드 대상 아님)

`A` = 1동, `C` = 2동, `D` = 3동 (`bldg:true`).

### 1-3. 출고·입고 하위 품목 키 (`ZONES` 배열 뒷부분)

- `outbound:RAS-2`, `outbound:L1`, `outbound:CP3K`, `outbound:C3B`, `outbound:연구요청`,
  `outbound:분진상차`, `outbound:내화물상차`, `outbound:폐파레트`,
  `outbound:2공장→1공장`, `outbound:1공장→2공장`
- `inbound:SH`, `inbound:HH`, `inbound:16kg 파렛트`, `inbound:알루미늄 파우치백`, `inbound:사각박스`,
  `inbound:분진상차`, `inbound:내화물상차`, `inbound:폐파레트`,
  `inbound:2공장→1공장`, `inbound:1공장→2공장`
- `?zone=` 에 `outbound:RAS-2` 처럼 콜론이 붙어 오면 **콜론 앞 구역만** 권한으로 인정한다(`?zone=` 파싱부 주석 참고).
- 일괄등록 파서가 만드는 그 밖의 대상 값: `*`(전체/공지), `1`·`2`·`3`(동 이동), `W`(창고), `memo` 기본 대상은 `*`+`kind:'memo'`.

## 2. 일괄등록 파싱 규칙 (`parseBatch`, `renderBatchPreview`)

### 2-1. 날짜

- 받는 헤더: `2026-11-20` · `2026.11.20` · `2026/11/20` · `2026년 11월 20일` · `26.11.20`(2자리 연도 20~49) · `11월 20일` · `11/20` · `11-20` · `11.20` · `오늘`·`금일`·`내일`·`명일`·`모레`.
- 요일 표기(`(목)`, `목요일`, 날짜 앞뒤)는 장식으로 제거. **요일만 있는 줄은 작업이 아니다.**
- 앞머리 장식 제거: 이모지·`■▶①1.`·`[]()`·전각 공백·탭. 전각 숫자/슬래시는 반각으로 정규화.
- 쉼표로 여러 날짜(`11/20, 11/21`) → 각 날짜에 같은 작업.
- 기간 헤더(`isDateRangeHeader`): `11/28~12/2`, `11월 25일~27일`, `2026-11-25 ~ 2026-11-27`, `11/25(수)~11/27(금)`, `부터~까지`, `to`.
  - 시작~끝 사이 **모든 날짜**에 같은 작업을 만든다. 최대 **31일**(`RANGE_MAX_DAYS`), 넘으면 앞 31일만 + 경고.
  - 연도 생략 시 `inferBatchYear`, 해를 넘기는 범위(`12/30~1/2`)는 끝 연도를 +1년. 거꾸로 쓴 범위는 바로잡는다.
- 없는 날짜(`11/32`, `2027/2/29`)는 날짜만 버리고 **그 줄 내용은 기준일(오늘 또는 선택 날짜)에 한 번만** 등록 + 경고. 앞의 기간 날짜 수만큼 복사되면 안 된다.
- 날짜가 없으면 기준일(`picked` 또는 오늘 KST)로 등록.
- 분수·설비 표기 방어: `1/2호기`, `3/4라인`, `1/2톤`, `1/2개`, `1.5배` 등은 날짜가 아니다.

### 2-2. 분류

| 입력 | 결과 |
| --- | --- |
| `공지` / `[공지]` / `공지사항` (어느 기본 대상이든) | `target:'*'`, `kind:'notice'` |
| `특이사항` / `[특이사항]` (내용 없이 머리말만) | 등록하지 않음 |
| `특이사항 도색 냄새 심함` | `kind:'memo'`, 대상은 구역 또는 `*` |
| 기본 대상 = `특이사항` | 그 묶음의 모든 줄을 memo 로 (단 공지는 notice) |
| `!` / `[긴급]` / `긴급` 머리말 | `urgent:true`, 글자에서 제거 |
| 차량번호가 있는 배차 줄 | 기본 대상과 무관하게 `outbound` |
| 배차표의 차종·구간·하차지 장식 줄 | 버린다(차량번호 줄이 있는 입력에서만) |
| 구역 표기 없음 | 기본 대상(기본값 `inbound`) |
| `전체` | 공지(`*`/notice) |

- 무시 줄: 기호만 있는 줄(`###`, `◆◆◆`, `---`), 인사·공유·부탁드립니다 같은 서두/맺음말, `이상입니다`.
- 구역 표기: `입고 사각박스 640EA`, `[출고] RAS-2 20 TON`, `(입고) …`, `포장1`→`1라인`, `생산c`, `환경1호기`.
- 이동: `1동→2동 30 TON` → 출발 동(`1`) 대상, 글자 그대로. `2공장→1공장` 은 출고/입고 하위 키.
- 여러 동을 한 줄에(`2~3동`, `1, 2동`) → 첫 동에 **한 건**(물량 두 배 금지).

### 2-3. 수량·톤수

- 단위 정규화: `1,200 kg`→`1,200 KG`, `50t`→`50 TON`, `640EA`→`640 EA`, `12 P` 유지, `1,200,000원`·`1.5배`·`16 KG 파렛트 2대` 원문 유지.
- 톤수(`tonText`)는 **배차 카드 자기 물량만**: `1대 · 13.2 TON`. 사각박스·공지 카드에는 붙지 않는다(예전 날짜 묶음 합계가 전부에 붙던 버그).
- 오전/오후: `오전 HH 54 TON, 오후HH 36 TON` 처럼 **라벨+물량**이 한 줄에 있으면 두 작업으로 나눈다.
  - 나누지 않는 것: `출고 20 TON 오전, 30 TON 오후`(물량이 먼저), `오전에 하지마`, `오전 10시~ 오후 2시~`, 공지(`kind:'notice'`).
  - 이미 나뉜 글자를 다시 나누지 않는다(반복 실행 안전). 첫 항목만 `tonText`·사진을 가진다.
- 같은 날 같은 내용 중복 → 경고(`같은 내용`), 미리보기에서 확인.

### 2-4. 저장 키

`jisu-commands-v1`(금일작업·공지), `jisu-memos-v1`(특이사항), `jisu-schedule-v1`(예약)·`jisu-schedules-v1`, `jisu-photos`·`jisu-inbound-photos`·`jisu-pitch-photos`·`jisu-zone-photos-v1`. 예시 카드 `demo_dispatch_1` 은 집계·삭제·톤수 계산에서 제외한다.

## 3. 08:00 예약 반영 (`.github/scripts/jisu_apply_schedule.py`)

- 실행: `.github/workflows/jisu-schedule.yml` (cron `0 23 * * *`), 피클 예약 작업 `scheduled-actions/jisu-0800-schedule-apply/`. 실행본과 저장소 사본 SHA256 동일해야 한다.
- `s.date == today` → 오늘 카드, 미래 → 예약으로 남김. `closed` 없는 것만.
- **06:00~09:59 KST** 에서만 08시 마감·입고 입력칸 초기화·요약 알림. 시간대 밖이면 예약 반영만.
- 08:00 이전 완료 작업은 `closed=true` 로 숨김. 단 **부족 완료 + 판단 대기(`short`·`review='pending'`)는 숨기지 않는다**(#28279).
- 미래 특이사항은 08시에 유령 작업 카드로 만들지 않는다(종류 유지).
- 입고 입력칸(`jisu-inbound-records-v1`) rows → `archivedRows` 로 옮기고 비움.
- 미러: `zones/{구역}/commands`, `notices`. 바뀐 것이 없으면 무쓰기, 412면 다시 읽고 재계산, `dry` 면 쓰지 않음.
- **실제 알림 금지**: 테스트에서 `PUSH_API_URL` 실발송 금지(2026-11-22 사고). `_request` 를 가짜 DB로 바꾼다.

## 4. 사진·엑셀 (`collectPhotos`)

- 로컬: 출고·입고·피치·구역 사진 저장소 + 피치 완료 아카이브. `data:image/(jpeg|jpg|png|webp);base64,` 만.
- 클라우드: `JISU_FIREBASE_CONFIG.databaseURL` 기준, 로그인 토큰은 `?auth=`.
  - 관리자·게이트 꺼짐: `/{root}/photos.json` 전체
  - 작업자(`claims.role!=='admin'` + `claims.zone`): `/{root}/photos/{구역}.json` **한 구역만** — 전체 조회는 규칙상 401/403.
- 날짜 판정: `p.day===day` 또는 `p.at` 이 `YYYY-MM-DD`/`M. D.` 로 시작/포함.
- 일일보고서 엑셀은 구역 버튼별 16시트(작업 내역·구역 특이사항·현장 사진, 입고 중량일지, 피치 현황, 환경 호기 표). 다운로드 전 확인창 필수(자동 저장 금지).
- `jisu-commands-v1` 의 `x.img`(작업지시 첨부 사진)를 빠뜨리면 엑셀에서 현장 사진이 빈다 — 수집 블록 존재와 `demo_dispatch_1` 제외 조건을 확인한다.

## 5. 보호 파일 · 검증 명령

- 자동 수정 금지: `JISU/auth.js`, `JISU/signup.html`, `JISU/admin.html`, `lib/jisu-auth.js`, `database.rules.json`, `.github/workflows/**`.
- 비밀값 주입 금지: `FIREBASE_SERVICE_ACCOUNT_JSON`, `ENROLL_SECRET`, Vercel 프로덕션 토큰.
- 검증(네트워크·실알림 없음, `tests/README.md` 기준):
  - `node --test tests/*.test.js`
  - `python3 tests/schedule_mirror_test.py`, `python3 tests/batch_0800_apply_test.py`
  - `node tests/integration/run.js JISU/index.html`
  - 일괄등록: `node tests/batch-simulation.test.js JISU/index.html`, `node tests/dispatch-clean-20261125.test.js JISU/index.html`, `node tests/ampm-nospace-20261127.test.js JISU/index.html`
