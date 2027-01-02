---
title: 인증 · 보안 · 알림 · KPI · TBM 및 PWA
aliases:
  - 보안 및 PWA
  - 알림 및 KPI
  - TBM
tags:
  - jisu
  - auth
  - pwa
  - kpi
  - security
updated: 2027-01-02
---

# 🔐 인증 · 보안 · 알림 · KPI · TBM 및 PWA

상위 인덱스: [[00_홈_지수대시보드_MOC]] · 연관: [[01_시스템_아키텍처_및_파일맵]], [[05_근무조_편성관리_및_구역배치]]

---

## 1. 인증 게이트 & z-index 보안 계층 (`JISU/login-gate.js`, `JISU/auth.js`)

미인증 상태에서 다른 모달·배너가 로그인 게이트를 가리지 못하도록 z-index 계층을 엄격히 고정했습니다 (**P1-2 수정**):

| 우선순위 | 요소 | `z-index` | 비고 |
|---|---|---|---|
| **1 (최상위)** | `#jgGate` (로그인 게이트) | `2147483300` | 미인증 접근 전면 차단 |
| 2 | `.tbm-pad` (TBM 서명 패드) | `2147483260` | TBM 서명 레이어 |
| 3 | `#jisuShiftMgrModal` (편성관리 모달) | `2147483240` | 지도 위 편성관리 |
| 4 | `#jisuWarehouse3dModal` (3D 창고 모달) | `2147483220` | 3D 창고 뷰어 |
| 5 | `#jisuPwaBanner` (PWA 설치 배너) | `2147483180` | 하단 설치 안내 |

- **작업자 카드 리스너 정리 (`login-gate.js`)**: `paintWorkerCard` 재로그인 시 이벤트 리스너 중첩 방지 + 로그아웃 시 클릭 비활성화 (**P1-8 수정**).
- **모달 감지 (`anyOpen()`)**: `#jisuShiftMgrModal`, `#tbmModal`, `#jgAdmin`, `#jgGate` 포함으로 백그라운드 타이머·바깥 클릭 충돌 차단 (**P1-1 수정**).

---

## 2. PWA Service Worker & 웹 푸시 (`JISU/sw.js`, `api/push.js`)

- **대시보드 탭 판별 (`isJisuDashboardPath`)**: `tellAdminClients` 및 `notificationclick`이 메인 대시보드(`/POSCO-M/JISU/` 또는 `index.html`)만 대상으로 삼아 `admin.html`, `signup.html`, `admin-kpi-kakao.html`, `shift-manager.html`, `warehouse-3d.html` 독립 탭을 가로채지 않도록 수정 (**P1-7 수정**).
- **알림 발송 복원**: `jisuSendNtfy`·`notifyNewPhoto`에서 구버전 `JISU_AUTH_GATE===true` 가드 제거 (**P1-3 수정**).
- **환경변수 기반 RTDB 구독 조회 (`api/push.js`)**: 하드코딩 URL 대신 `lib/jisu-auth.js`의 `dbUrl() + '/jisu/pushSubs'` / `'/jisu/push_subs'` 사용 (**P2 수정**).

---

## 3. 4조 교대 KPI 집계 (`lib/jisu-notify-core.js`, `api/kpi-rollup.js`)

- **교대조별 SLA 준수율 정합성 (`P1-9`)**: `aggregateDailyKpi`에서 교대조(`byShift`)별 `sb.compliant`를 추적해 전체 `slaComplianceRate`와 `byShift[조].slaComplianceRate`가 동일한 기준(완료 ∧ 지연 아님)으로 계산되도록 수정.
- **08:00 KST 교대일 기준 임시 패스 집계 (`P1-10`)**: `countTempPasses`가 자정 기준이 아닌 08:00 KST 교대일(`shiftKey` 접두사 또는 `getKstShiftBucket(ts).opDate`)을 사용하고 비활성(`active === false`) 패스를 제외.

---

## 4. TBM 안전점검 & 3D 창고 & 실사 날씨 지도

- **TBM (`#tbmModal`)**: 리넨 베이지 크림 테마 통일(`038be82`), 서명 되돌리기 스냅샷 스택, 저장 실패 보호, DB 자동 재시도, 탭 이동 dirty 보호.
- **실사 공장 지도 (`42c5495`)**: 맑음/눈/비 날씨별 WebP 실사 지도에 사무동 조명 픽셀 직접 합성.
- **3D 창고 (`JISU/warehouse-3d.html`)**: 모달 및 독립 탭 지원.
- **동기화 타이머 누수 방지 (`P1-4`)**: `stopSyncAll()`에서 `__jisuPhotoSyncTimer` 취소 및 `purgeTimer` 재생성 전 정리 보장, `fit()` 리스너 rAF 스로틀링(`P1-6`).

---

## 🔗 관련 노트
- [[01_시스템_아키텍처_및_파일맵]]
- [[05_근무조_편성관리_및_구역배치]]
- [[08_감사_업그레이드_및_변경이력]]
