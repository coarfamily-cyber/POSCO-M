---
title: POSCO-M 지수 대시보드 MOC (홈)
aliases:
  - 지수 대시보드 홈
  - JISU MOC
  - POSCO-M JISU
tags:
  - jisu
  - moc
  - posco-m
  - dashboard
build: "202701021545"
updated: 2027-01-02
status: active
---

# 🏭 POSCO-M 지수(JISU) 대시보드 — Obsidian 지식 보관함 (MOC)

> [!info] 라이브 서비스 & 최신 빌드 상태
> - **라이브 URL**: https://coarfamily-cyber.github.io/POSCO-M/JISU/
> - **GitHub 저장소**: https://github.com/coarfamily-cyber/POSCO-M
> - **현재 빌드 버전**: `202701021545` (`be16c76` / `JISU/version.json`)
> - **최신 반영 내역**: 감사 P0/P1/P2 수정 · 3대 기능 업그레이드(일괄처리·비서실장·이메일→달력) · DOPELY 뮤트 10색 · 구역별 인원 담당 공정 엄격 분리 · TBM/달력/PPT 리넨 베이지 통일

---

## 🧭 핵심 문서 지도 (Map of Content)

### 1. 아키텍처 & 기반 구조
- [[01_시스템_아키텍처_및_파일맵]] — 전체 폴더 구조(`JISU/`, `api/`, `lib/`, `tests/`), Firebase RTDB, Vercel API, GitHub Pages, PWA 구조
- [[07_인증_보안_알림_KPI_및_PWA]] — 로그인 게이트, 권한, Service Worker, 웹 푸시(`api/push.js`), 4조 교대 KPI(`api/kpi-rollup.js`), TBM, 3D 창고, z-index 보안 계층

### 2. 핵심 운영 모듈 (현장 실무)
- [[02_달력_및_일괄처리]] — 달력 스케줄(`#calModal`), 일괄등록(`#czBatchView`), DOPELY 10색 팔레트, 인라인 편집(`✏️`), 원클릭 실행 취소(`↩ 되돌리기`)
- [[03_이메일_자동등록_브릿지]] — `JISU/gmail-bridge.txt` Apps Script 파서, 전달 메일 복구, 상대 날짜 인식, `#calMailSyncPill` 실시간 달력 연동
- [[04_지수_비서실장_AI]] — `#chiefBubble` AI 비서실장, 실시간 음성 통화(`#cb-live-js`), 원클릭 메일→달력 적용 카드, 제로 레이턴시 UI 제어
- [[05_근무조_편성관리_및_구역배치]] — `shift-manager.html`, 4조2교대(`주주휴휴야야`), RTDB 실시간 동기화(`roster-sync.js`), 구역별 담당 공정 엄격 분리
- [[06_에디토리얼_PPT_V3_및_일일보고서]] — 19장 에디토리얼 PPT V3(`ppt-editorial-v3.js`), 예시↔실데이터 전환, 1:1 편집 매핑, 18시트 엑셀 일일보고서

### 3. 이력 & 운영 관리
- [[08_감사_업그레이드_및_변경이력]] — 2027-01-02 전체 버그·에러 감사(P0/P1/P2), 최근 커밋 이력, 전수 검증 결과
- [[09_운영_배포_및_점검_체크리스트]] — 배포 절차, Gmail Apps Script 동기화 가이드, 캐시 버스팅 규칙, 회귀 테스트 명령어

---

## ⚡ 빠른 링크 & 서브페이지

| 페이지 / 모듈 | 경로 | 주요 용도 |
|---|---|---|
| **메인 대시보드** | `JISU/index.html` | 공장 배치도, 15개 구역 핫스팟, 달력, 일괄처리, 비서실장, PPT, TBM |
| **근무조 편성관리** | `JISU/shift-manager.html` | 4조2교대·상주 인원 편성, 초상화·담당 공정 수정, RTDB 동기화 |
| **관리자 승인 콘솔** | `JISU/admin.html` | 신규 가입 승인/거절, 계정 권한 관리 |
| **KPI·카카오 리포트** | `JISU/admin-kpi-kakao.html` | 교대조별 SLA·병목 KPI 및 카카오 공유 보고서 |
| **3D 창고 뷰어** | `JISU/warehouse-3d.html` | 창고 적재 현황 3D 시각화 |
| **신규 가입 페이지** | `JISU/signup.html` | 작업자·관리자 계정 신청 |
| **Gmail 자동등록 스크립트** | `JISU/gmail-bridge.txt` | Google Apps Script 이메일 파서 → 달력 자동 등록 |

---

## 🗂️ Obsidian 보관함 활용 팁

> [!tip] 이 폴더를 Obsidian 보관함으로 여는 방법
> 1. Obsidian 실행 → **보관함 열기(Open folder as vault)** 클릭
> 2. 저장소의 `docs/obsidian-jisu` 폴더 선택 (또는 폴더째 복사해서 기존 보관함에 붙여넣기)
> 3. **그래프 보기(`Ctrl/Cmd + G`)**를 열면 지수 대시보드 전체 모듈 간의 연결 구조를 한눈에 볼 수 있습니다.
