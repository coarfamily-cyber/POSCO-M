# 테스트 실행 방법

모든 테스트는 네트워크(운영 Firebase·푸시 서버)에 쓰지도, 알림을 보내지도 않습니다. 필요한 도구는 저장소 밖(또는 `--no-save`)에 설치합니다.

| 무엇 | 명령 |
| --- | --- |
| 서버·블록 단위 테스트 | `node --test tests/*.test.js` |
| 예약 스크립트 | `python3 tests/schedule_mirror_test.py` |
| 화면 통합(지금 방식) | `node tests/integration/run.js JISU/index.html` |
| 화면 통합(v2 여러 기기) | `node tests/integration/v2.js JISU/index.html` |
| 18시 마감 rollover 회귀(#28279 — 부족 완료·판단 대기 유지) | `node tests/integration/rollover-pending-short.js JISU/index.html` |
| 2026-11-23 코드감사 수정 회귀(A-1~A-17·#28145) | `node tests/bugfix-20261123.test.js JISU/index.html` |
| 사이드바 '지수 비서실장' — 지도 위 **따뜻한 종이 질감** 말풍선(크림 #F6F2EA→#EBE4D6·섬유 노이즈·1px 웜 림·drop-shadow, 검정 그림자 path OFF, 모바일도 같은 종이) · Gemini API(모델명·무료 횟수 표기 없음) · 코드 집계 · [적용 확인] 전 무쓰기 · 실제 현장 녹화본 섀도잉 (`tests/fixtures/chief-scene-20261122.json`) · 데스크탑 꼬리 = 왼쪽 위 모서리, 모바일 = 캐릭터 아래 28px 고정·넘치면 높이만 축소 · **모바일 360·412·600·768·820·890px 모두 꼬리 끝 = 캐릭터 아이콘 중심(1px 이내)** · 11-28 3차: 승인된 **크림 그라데이션**(#FDFBF7→#FAF5ED→#F3E6D6→#E5D1BB·순백 카드·먹색 #231B15·라임 #D7FE01 전송) 정식 반영 + **데스크탑 상단 검색창 오른쪽 끝 = 말풍선 오른쪽 끝** · 11-29: 캐릭터 아래 **'비서실장' 알약 제거(3D 캐릭터만)** · 상단 알약은 **'대시보드 연동'**(무료 Flash-Lite 표기 제거) · 키 안내 'Gemini API 키를 …'(`syncSearchWidth`, 1920·1600·1366·1280 에서 1px 이내, 시계·로그인 칩 침범 없음) (2026-11-28) | `node --test tests/chief-assistant-20261128.test.js` |
| 비서실장 **07:40·17:40 자동 브리핑**(`jisu-chief-briefing-v1`) — 관리자 말풍선 자동 오픈·✕ 닫으면 같은 회차 재오픈 방지(`seen`)·만료 무시·새 회차 재오픈, `?zone=`·`?kiosk=1` 미오픈, 보고서 확인창과 겹치면 닫힌 뒤 오픈, 강조는 **검정 글씨 + 노란 형광펜**(초록/청록 금지), 사진 썸네일(`photos`/`photoIds`) → `jisuOpenPhotoById` (2026-11-28) | `node --test tests/chief-assistant-20261128.test.js` |
| 비서실장 **연속 대화 기억**(2026-11-29 수뽕 님 선택 ③) — 최근 질문·답을 최대 10턴(16메시지)·24시간·8,000자로 유지, Gemini `contents` 에 user/model 교대 턴으로 전달(직전 질문·답 순서·마지막은 이번 질문), 07:40·17:40 자동 브리핑 요지도 model 턴으로 포함, 10턴 초과·24시간 경과 자동 트림, localStorage(`jisu-chief-history-v1`)로 새로고침 복원, '새 대화' 초기화, 숫자는 항상 새 [집계] 우선, [적용 확인] 전 무쓰기 유지 | `node --test tests/chief-memory-20261129.test.js` |
| **2026-11-29 외부 감사 8건 수정 회귀** — ①카드 ID 랜덤 접미사(같은 ms 다건 등록 충돌 방지) ②비서실장 `addMemo` 즉시 화면 갱신(새로고침 없이 특이사항 카드·배지 반영) ③엑셀 사진 수집이 `JISU_FIREBASE_CONFIG.databaseURL` + `jisuAuthInfo()` 토큰(`?auth=`) 사용 ④실행 계획 카드별 개별 바인딩(여러 계획·닫았다 열어도 자기 계획만 실행) ⑤비서실장 등록이 사이드바 작성 글·대기 사진·대상 선택을 건드리지 않음(`jisuChiefBridge.addCommand`) ⑥`callGemini`·이미지 읽기 400/401/403 즉시 중단(다른 모델 재요청 없음, 500 은 기존 폴백) ⑦`jisu-schedule.yml` `JISU_PUSH_AUTH_TOKEN`(워크플로 파일은 App workflow 권한이 없어 아직 대기 — `work/jisu-push-auth-token-workflow.patch` 적용 시 자동 검사) ⑧`api/approve.js` 계정 조회 장애 502(fail-open 금지) · 화면 문구 `Flash-Lite`/하루 500회 제거 | `node --test tests/audit-fixes-20261129.test.js` |
| 비서실장 **캐릭터 팔·다리 걸침** + **작업자 구역 사진 분기**(2026-11-29 수뽕 님 지시, `tmp/patch-20261129-final` 에서 두 가지만 병합) — 데스크탑(>900px) `#jisuChiefBtn` 을 body 직속 fixed(z-index 9990)로 옮겨 `#cmdSide` 오른쪽 위 테두리에 걸침(머리 잘림 0 = 캐릭터 높이만큼 내려 고정), 모바일(≤900px) 사이드바(position:relative·margin-top:52px) 안 absolute top:-52px/right:8px, 키오스크·작업자 화면은 제목줄 그대로, '비서실장' 글자·알약 없음 · 엑셀 `collectPhotos()` 가 `claims.role!=='admin' && claims.zone` 이면 `/jisu/photos/{구역}.json` 만 조회(토큰 `?auth=`, 주소는 `JISU_FIREBASE_CONFIG.databaseURL`), 관리자·게이트 꺼짐은 기존 `/photos.json` (2026-11-29) | `node --test tests/chief-ledge-20261129.test.js` |
| **이월(carry-over) 카드 사진 승계**(2026-11-30 수뽕 님 지시) — ①`rollover()`·`[잔량 이월]`·`[날짜 변경]`이 새 카드·예약에 `img`·`tonText`를 그대로 넘김 ②이미 사진 없이 이월된 카드는 이월 사슬(`carryFrom`) → 원본 카드(`originId`) → 원본 달력 예약(`jisu-schedule-v1`, 카드 id `s`+예약 id) 순으로 찾아 카드·확대창에 표시(읽기 전용, 저장소 무쓰기) ③이미 있는 이월 카드에 사진이 빠졌으면 다음 이월에서 보완 ④`[잔량 이월]`로 넘긴 카드는 다음 날 중복 이월하지 않고 마감 | `node --test tests/carry-img-20261130.test.js` |
| 08시 예약 반영 스크립트가 예약의 사진(`img`)·톤수(`tonText`)를 카드·특이사항으로 그대로 옮기는지(오전/오후 분리는 첫 카드만) (2026-11-30) | `python3 tests/carry_img_apply_test.py` |
| **2026-11-30 3종 병합 회귀** — ①비서실장 Chirp 3 HD 음성(7종 여성 음성·미리듣기·Cloud TTS v1/text:synthesize MP3·SSML 없음·키 없거나 실패 시 브라우저 음성 폴백) ②Smart Context(`selectSmartContext`·`snapshotBrief(s, query, hist)`·`lastCtxStats`, 질문별 섹션·구역만 싣고 1줄 전체 요약 유지, 기존 규칙 보존) ③4K UHD 지도 3장(11-30 4차: 수뽕 님 첨부 **진짜 4K 정렬 지도 3종 원근 수정본 webp**로 교체 — 맑음 3840×2143 · 비 3840×2144 · 눈 3840×2143, 업스케일 아님)·`#jisu-4k-uhd-css`(2400·3200px)·DPR 상한 3·캐시 버스팅 v=202611302305 (2026-11-30) | `node --test tests/merge-3in1-20261130.test.js` |
| **구역 버튼 3D 유리 기둥(2안 · 11-30 2차)** — 버튼은 제자리에 고정(이동 0)하고, 완료 건수/비율만큼 반투명 프로스트 유리 기둥이 버튼 뒤(세로 중심)에서 위로만 솟는다(0건이면 기둥 없이 바닥, 1/3·2/3·3/3 을 고르게 = 비율^0.82). 완료 숫자는 기둥 위 배지가 아니라 캡슐 오른쪽 안쪽 `.cmd-count`(done/total), 상태색·10초 깜빡임 규칙은 그대로. 구역마다 높이 상한(hCap)을 실측해 위쪽 이웃 버튼 아랫변과 PC 3px/폰 2.5px 여백이 남게 자동 제한하고, 같은 줄 캡슐이 닿으면 좌우로만 밀어낸다(동 라벨 자리는 피한다). 3동 라벨은 2동과 같은 건물 위쪽(69.4%/66.8%), 포장(3동) 버튼은 3동 라벨을 따라가지 않는다(place3 분리). 큰 화면 `--ui-z` zoom 보정 (2026-11-30) · **11-30 3차** 기둥 폭을 2배로 굵게(1920 24px · 1366 17px · 412 10px) · 첨부 '건물·버튼 정렬' 좌표 5열(출고·입고 45.5 · 생산A·E 55.6 · 포장·B·F 64.8 · 피치·C·G 74.0 · D·H 83.2%) 적용 · 2동·3동 라벨 69.4% · **11-30 4차** place3 가 포장(2동)·피치·포장(3동)을 실제 생산B·C·F 캡슐 중심에 맞춰 폰에서도 5세로열 유지(입고는 45.5% 열, 겹치면 spreadRows 가 0px 보장) | `node --test tests/pillar-3d-20261130.test.js` |
| **2026-11-30 전수 점검 수정 회귀** — ①작업자 `?zone=` 화면을 데스크탑 폭으로 열 때 지도 팝업 자리계산(인라인 `transform`·`width`)이 붙어 카드가 16px 밀리고 가로 스크롤이 생기던 결함(실측 1920 문서 폭 1936 → 1920) ②달력을 열면 `czText` 포커스가 창을 스크롤해 월 제목·앞 주가 사라지던 결함(1280×800 scrollTop 307 → 0, `focus({preventScroll})`) ③`syncChiefDock()` 이 없는 함수 `headerBottom()` 을 불렀다가 빈 catch 에 삼켜져 모바일에서 인라인 top·열린 말풍선 재배치가 건너뛰어지던 결함(`hdrBottomEdge()`) ④푸시 구독 zone 고정(전체 화면 `*`, `?zone=` 그 구역, 로그인 작업자는 자기 구역) | `node tests/audit-fixes-20261130.test.js` |
| 상단 정리 — **LIVE 배지 제거**(마크업·전용 규칙 모두, #jisuDbBadge 오색 방지) · **상단 검색창 왼쪽 +20px**(오른쪽 끝선은 말풍선 오른쪽 끝에 그대로, 폭만 20px 줄어듦) · **좁은 화면(≲1800px)에서 캐릭터가 제목·'!' 버튼을 가리지 않게**(제목 묶음과 가로로 겹치면 헤더 아래로 내려 사이드바 안쪽 위 테두리에 앉음) · **데스크탑 말풍선 top = 검색창 아래+10 · 최소 헤더 아래+6**(검색창을 덮지 않고 꼬리는 캐릭터 손을 가리킴) (2026-11-29) | `node --test tests/header-clean-20261129.test.js` |
| **데스크탑 관리자 로그인 카드(④ 시안)** — 상단 👤 로그인을 누르면 밝은 프로스트 글래스 카드가 화면 가운데 열린다(✕·배경 클릭·ESC 닫기, 아이디+비밀번호 눈 토글, 진한 검정 알약 로그인). 가입·등록 버튼/링크 없음, 하단 `관리자 단일 계정 전용 · 계정 등록/연동 준비 중`, 로그인을 눌러도 Firebase Auth 등록·변경 없이 `아직 관리자 계정이 연결되지 않았습니다. (단일 계정 연동 준비 중)` 만 표시. 기존 대시보드는 잠그지 않음(`JISU_AUTH_GATE` 꺼짐), 모바일(≤900px)·키오스크·`?zone=` 은 예전 이름 로그인 그대로 (2026-11-29) | `node --test tests/login-modal-20261129.test.js` |
| 비서실장 자동 브리핑 생성 스크립트 — 시간대 비·눈·강풍·영하 × 이동작업 회피, 시각 있는 정비 예정, 특이사항 본문 판단, 입고 중량 중복(LOT 코드), 환경 호기 미완료, 사진 참조(본문 미독), 핵심 5개 압축 (2026-11-28) | `python3 scheduled-actions/jisu-chief-briefing/test_briefing.py` |
| 이동동선 **3D 입체 쉐브론(>) 화살표 파도** — 기존 점선(`.move-path`)·펄스 러너 제거, 경로 18px 간격·진행 방향(atan2) 정렬·3겹(아래 두께 rgba(0,0,0,.55) y+1.5 · 메인 stroke 2.8 · 위 하이라이트 rgba(255,255,255,.45) 1) · `mvChevWave` 대기 3.8s/작업중 2.8s·0/16/38/64/100% · 음수 지연 출발→도착 파도 · 중앙 라벨·?zone= 숨김 유지 (2026-11-28) | `node tests/move-chevron-3d-20261128.test.js JISU/index.html` |
| 오전·오후 공백 없는 표기("오전 HH 54 TON, 오후HH 36 TON") 분리 — 화면·예약·08시 스크립트 공통, 이미 저장된 카드·Firebase 사본까지 두 건 (2026-11-27) | `node --test tests/ampm-nospace-20261127.test.js` |
| 특이사항·새 사진 등록 → 그 구역 버튼 전체 10초 녹색 깜빡임 · 작업중은 투명 유리+회색 점 · 작업지시 저장에는 안 울림 · 범례 회귀 (2026-11-26 2차) | `node tests/flash-dot.test.js JISU/index.html` |
| 일일보고서 엑셀(구역 버튼별 16시트: 작업 내역·구역 특이사항·현장 사진, 입고 중량일지·피치 현황·환경 호기 표) + 일간·주간·월간 다운로드 전 확인 요청(자동 저장 금지) (2026-11-26) | `node tests/daily-report-20261126.test.js JISU/index.html` |
| 주간·월간 실적 보고서 구역별 색을 달력 색상 범례(출고 #FF8A00 · 입고 #0686EF · 포장 #CBD5E1 · 생산 #EC4899 · 환경 #059669 · 피치 #9A5219)와 통일 — 03 달성률·비중, 04 누적 스택, 09 생산 A~H, 10 구역 표, PPT 11장 도형까지 (2026-11-27) | `node tests/perf-zone-colors-20261127.test.js JISU/index.html` |
| 주간·월간 실적 보고서 페이퍼 덱 11시트(표지·하이라이트·물량 추이 점선·구역 달성률·100% 비중·주차 누적 스택·출고/이월 비교·이월 추이·4조 2교대·완료율 균형·생산 A~H·구역 표) + PPT 11장 (2026-11-26) | `node tests/perf-report-full-20261126.test.js JISU/index.html` |
| 구역 버튼 상태 — 일부 완료(st-part)=점만 파란불 · 작업중=투명 유리+회색 점 · 모두 완료=버튼 전체 파란불 · 긴급(st-urgent)=버튼 전체 빨간불 · 특이사항·사진 등록 때만 버튼 전체 10초 깜빡 · 하단 상태 범례 '정비' 노란 점(#facc15) (2026-11-26, 11-28) | `node tests/zone-partial-done.test.js JISU/index.html` |
| 지도 '환경' 파란불 기준 = 가장 최근 08:00/18:00(KST) 마감 (07:59·08:00·12:20·17:59·18:00·20:43 경계) (2026-11-26) | `node tests/env-shift-cutoff.test.js JISU/index.html` |
| 날씨 눈·비 교차확인(met.no 맑음 + wttr.in 눈/비 · 오탐 필터 유지) | `node tests/weather-crosscheck.test.js JISU/index.html` |
| ?zone= 없는 구역 → 관리자 화면 · 저장값 자동 복구(로컬·DB 수신) · 생산 작업자 화면 격자 해제 (2026-11-25) | `node tests/zone-and-recovery.test.js JISU/index.html` |
| 일괄등록 집중 시뮬레이션(날짜·구역·톤수·분류·저장·미리보기 체크/구역 변경) 회귀 (2026-11-25) | `node tests/batch-simulation.test.js JISU/index.html` |
| 일괄등록 미래 예약 → 08시 스크립트 반영(톤수·공지·특이사항·오전/오후·파렛트) (2026-11-25) | `python3 tests/batch_0800_apply_test.py` |
| 배차 지시서 일괄등록 — 차종·구간·하차지 제거 후 '차량번호 · 수량 · 시간 · 톤수' 한 줄 (2026-11-25 #29184) | `node tests/dispatch-clean-20261125.test.js JISU/index.html` |
| 실제 SDK + 에뮬레이터 종단 간 | `npx firebase emulators:exec --only database,auth --project demo-jisu \"node tests/integration/e2e-emulator.js JISU/index.html\"` |
| 보안 규칙 | `npx firebase emulators:exec --only database --project demo-jisu \"node --test tests/rules/rules.test.js\"` |

준비: `npm i --no-save jsdom@24 fake-indexeddb@6 firebase@10.14.1 firebase-tools@13 @firebase/rules-unit-testing@3` (에뮬레이터는 Java 11 이상 필요)

## 예약 스크립트 테스트가 지키는 범위

- 실행 주체: `.github/scripts/jisu_apply_schedule.py` 한 벌(예약 실행본은 같은 파일의 복사본, SHA256 동일).
- 검사 항목: 오전/오후 분리(index.html 과 교차검증)·파렛트 환산·구역 복사·v2 묶음·08시 완료 마감·입고 입력칸 초기화·Web Push 내용·바뀐 것 없을 때 무쓰기·412 재계산·dry-run 무쓰기·08시 시간대(06:00~09:59 KST) 밖 동작.
- **실제 알림 금지**: `_request` 를 가짜 DB로 바꾸고 `urllib.request.urlopen` 을 막아 둡니다. 실제 푸시 서버(`posco-m.vercel.app/api/push`)로 나가면 수뽕 님 폰에 알림이 가므로, 테스트에서 실발송을 시도하지 마세요(2026-11-22 사고).
