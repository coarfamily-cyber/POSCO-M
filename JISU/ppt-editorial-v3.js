/* ============================================================================
 * POSCO-M JISU — 최종 에디토리얼 주간·월간 경영보고서 PPT V3 (19장)
 * · 사이드바 PPT 카드 클릭 시: 업로드된 19장 에디토리얼 예시(샘플) 모드 즉시 오픈
 * · 모달 상단 [📊 PPT] 버튼 클릭 시:
 *     1) 예시 모드 → 실제 대시보드 데이터(선택 주간/월간 · 금일 진행분) 즉시 적용
 *     2) 실데이터 모드 → 동일한 19장 에디토리얼 디자인 + 실데이터 .pptx 다운로드
 * · 상단 배지로 언제든 [예시 ↔ 실데이터] 전환 가능 · 화면 직접 편집(✏️ 편집) 및 PDF 인쇄 호환
 * ============================================================================ */
(function () {
  'use strict';

  const C = {
    bg: '#F3EEE3',
    card: '#F0E8DD',
    card2: '#EAE2D4',
    cardSoft: '#EEDFD3',
    cardSage: '#E3E1D6',
    rule: '#C9C4B8',
    ink: '#2A211B',
    muted: '#5D5249',
    olive: '#4A5635',
    sage: '#737C5A',
    sageLight: '#9AA17A',
    terra: '#8B3F2E',
    terra2: '#B65D37',
    ochre: '#C8872B',
    ochreDark: '#7D4F0C',
    sand: '#D6B48E',
    stone: '#DDD6C8',
    brown: '#6B4E3D',
  };

  /* ── 2027-01-02 WCAG AA 글자 대비 보정 — 슬라이드 배경 #F3EEE3 기준 4.5:1 이상 (#78006 수뽕 님 "[글자 대비 5색만]").
     채움·배경·막대·테두리·테마 색은 기존 값을 그대로 두고, 글자(color·fillText·.pptx para)에만 아래 진한 파생색을 쓴다. */
  const INK_AA = {
    '#9AA17A': '#5A6242', /* 2.34:1 → 5.57:1 (보조 세이지) */
    '#C8872B': '#7D4F0C', /* 2.61:1 → 6.06:1 (2조 오커) */
    '#B9837D': '#824F4A', /* 2.75:1 → 5.73:1 (4조 로즈) */
    '#737C5A': '#4A5635', /* 3.81:1 → 6.79:1 (올리브) */
    '#B65D37': '#8B3F2E', /* 3.94:1 → 6.37:1 (3조 테라코타) */
    /* 2027-01-02 구역 파스텔 ink 글자 전수 보정 (#78067 수뽕 님 "글자만 진하게해줘") — 슬라이드 배경 #F3EEE3·카드 #F0E8DD·강조행 #EEDFD3 기준 4.5:1↑. 채움·점·막대 색은 원본 유지. */
    '#D99B66': '#875021', /* 2.06:1 → 5.67:1 (출고 파스텔) */
    '#78A3C4': '#335875', /* 2.32:1 → 6.50:1 (입고 파스텔) */
    '#9AA098': '#3F4640', /* 2.31:1 → 8.40:1 (포장 테두리 라벨 → 포장 잉크) */
    '#D399A9': '#8F3D54', /* 2.04:1 → 6.12:1 (생산 파스텔) */
    '#7FA08A': '#326744', /* 2.49:1 → 5.75:1 (환경 파스텔) */
    '#9E785D': '#724F37', /* 3.43:1 → 6.28:1 (피치 파스텔) */
    '#9B8AAE': '#64428A', /* 2.73:1 → 6.75:1 (특이사항 파스텔) */
    '#CC7368': '#983F34', /* 2.92:1 → 5.86:1 (긴급 파스텔) */
  };
  const inkAA = (c) => INK_AA[String(c || '').toUpperCase()] || c;

  /* ── 2027-01-02 수뽕 님 승인 '작업(구역)별 공식 10색 — 2안 DOPELY 뮤트' — index.html #cal-zone-palette(.c-*)·달력 범례와 같은 값.
     출고 #D99B66 · 입고 #78A3C4 · 포장 #CBD0C9(테두리 #9AA098·글자 #3F4640) · 생산 #D399A9 · 환경 #7FA08A ·
     피치 #9E785D · 특이사항 #9B8AAE · 공지 #F0E6C8(경계 #C8B978·글자 #4A3F20) · 긴급 #CC7368 · 기록 #545861
     모달(HTML)·캔버스 차트·.pptx(OOXML)가 모두 이 표 하나를 쓴다. */
  const ZC = {
    /* fg = 파스텔 칩(배경 base) 위 글자색 — 2027-01-02 #78067 글자만 진하게: 흰 글자(2.4~3.4:1)를 짙은 먹색으로(4.5:1↑), base 채움색은 그대로. */
    outbound:    { c: '#D99B66', ink: '#D99B66', base: '#D99B66', fg: '#2A211B' },
    inbound:     { c: '#78A3C4', ink: '#78A3C4', base: '#78A3C4', fg: '#2A211B' },
    packaging:   { c: '#CBD0C9', ink: '#3F4640', base: '#CBD0C9', fg: '#3F4640', edge: '#9AA098' },
    production:  { c: '#D399A9', ink: '#D399A9', base: '#D399A9', fg: '#2A211B' },
    environment: { c: '#7FA08A', ink: '#7FA08A', base: '#7FA08A', fg: '#2A211B' },
    pitch:       { c: '#9E785D', ink: '#9E785D', base: '#9E785D', fg: '#16100C' },
    memo:        { c: '#9B8AAE', ink: '#9B8AAE', base: '#9B8AAE', fg: '#2A211B' },
    notice:      { c: '#F0E6C8', ink: '#4A3F20', base: '#F0E6C8', fg: '#4A3F20', edge: '#C8B978' },
    urgent:      { c: '#CC7368', ink: '#CC7368', base: '#CC7368', fg: '#2A211B' },
    record:      { c: '#545861', ink: '#545861', base: '#545861', fg: '#FFFFFF' },
  };
  /* 합산 분류(생산·포장·피치 = 기타) — DOPELY 05 Botanical Warm MUSHROOM 계열 뉴트럴 */
  const ZOTHER = { c: '#B8A99A', ink: '#6B6157' };
  /* 구역 이름 문자열('출고', '생산 D라인', '포장 구역' …)로 구역 키 찾기 */
  function zoneKeyOfLabel(label) {
    const t = String(label || '');
    if (/출고/.test(t)) return 'outbound';
    if (/입고/.test(t)) return 'inbound';
    if (/포장/.test(t)) return 'packaging';
    if (/생산/.test(t)) return 'production';
    if (/환경/.test(t)) return 'environment';
    if (/피치/.test(t)) return 'pitch';
    if (/긴급/.test(t)) return 'urgent';
    if (/특이/.test(t)) return 'memo';
    return '';
  }
  const zoneSty = (key, label) => ZC[key] || ZC[zoneKeyOfLabel(label)] || null;
  /* ── 2027-01-02 조별 색 — DOPELY 어스톤: 1조 #5E6B4A MOSS GREEN · 2조 #C8872B AMBER · 3조 #B65D37 RUST ORANGE · 4조 #B9837D MUTED ROSE
     (4조는 기본안 #7B5645 ROASTED BROWN으로 렌더 후 3조 Rust와 구분이 약해, DOPELY 06 Cocoa & Rose MUTED ROSE로 미세 선택) */
  const CREW_C = { '1조': '#5E6B4A', '2조': '#C8872B', '3조': '#B65D37', '4조': '#B9837D' };
  const CREW_ORDER = ['#5E6B4A', '#C8872B', '#B65D37', '#B9837D'];
  const crewColor = (key, i) => CREW_C[String(key || '').replace(/\s+/g, '')] || CREW_ORDER[(i || 0) % 4];
  const CREW_DAY = '#5E6B4A', CREW_NIGHT = '#B65D37'; /* 주간·야간 도넛 */
  /* ── 2027-01-02 성과·리스크·즉시 조치 배지 — 각각 다른 연한 파스텔(DOPELY 02 Olive Meadow · 09 Amber Dune · 07 Rust Editorial) */
  const TAG_C = {
    '성과':      { bg: '#E5ECDC', fg: '#4A5635' },
    '리스크':    { bg: '#F6E9CE', fg: '#8B5A12' },
    '즉시 조치': { bg: '#F5DDD6', fg: '#8B3F2E' },
  };
  const tagColor = (t) => TAG_C[String(t || '').trim()] || TAG_C['성과'];

  const SLIDE_TITLES_19 = [
    '표지 (The Weekly Operations Report)',
    '금주 운영 요약 (Executive Snapshot)',
    '실적 하이라이트 (Performance Overview)',
    '일자별 물량 추이 (Daily Flow Curve)',
    '출하·물량 매트릭스 (7-Day Strip & Pareto)',
    '구역별 목표 달성률 및 물량 비중 (vs 95% Target)',
    '주차별 구역별 누적 물량 추이 (Cumulative Breakdown)',
    '출고 물량 및 이월 건수 전주 비교 (WoW Slope)',
    '이월·지연 리스크 및 미완료 추적 (Bottleneck Dot Plot)',
    '4조 2교대 운영 밸런스 (Crew & Shift Ratio)',
    '완료율(+) · 이월률(-) 균형 (Mirrored Comparison)',
    '생산 A~H 8개 라인 가동 현황 (Eight Line Rings)',
    '6대 핵심 구역 실적 총괄표 (Zone & Owner Log)',
    'TBM 전자서명 이행률 (Compliance Ring)',
    '환경·청소 호기별 설비 완료율 (Segmented Status)',
    '특이사항·긴급 이슈 모아보기 (Severity Breakdown)',
    '구역별 추세 스몰 멀티플즈 (Six Sparkline Matrix)',
    '차기 스케줄 및 중점 액션 플랜 (Roadmap & Priorities)',
    '클로징 (Executive Takeaway)'
  ];

  const COVER_SRC = './assets/ppt-editorial-cover.webp?v=20270101ed3';

  const esc = (s) =>
    String(s == null ? '' : s)
      .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
      .replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const xEsc = (s) =>
    String(s == null ? '' : s)
      .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F\uFFFE\uFFFF]/g, '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  const hx = (c) => String(c || '2A211B').replace('#', '').toUpperCase();
  const r1 = (n) => {
    const v = Number(n) || 0;
    return Math.round(v * 10) / 10;
  };
  const fmtN = (n) => {
    const v = Number(n) || 0;
    return Math.abs(v - Math.round(v)) < 0.05 ? Math.round(v).toLocaleString('ko-KR') : r1(v).toLocaleString('ko-KR');
  };
  const fmtPct = (n) => (Number(n) || 0).toFixed(1) + '%';
  const signFmt = (n, suf) => {
    const v = r1(n);
    return (v > 0 ? '+' : '') + v + (suf || '');
  };
  /* 품목 약칭 두 줄 표기 — 'CP16G1 (C3B)' → 'CP16G1\n(C3B)', 'L1' → 'L1' (2027-01-02 실제 현장 품목명) */
  const shortItemName = (nm) => {
    const t = String(nm == null ? '' : nm).trim();
    const m = /^(\S+)\s*(\([^)]*\))\s*$/.exec(t);
    if (m) return m[1] + '\n' + m[2];
    return t.length > 5 ? t.slice(0, 4) + '\n' + t.slice(4, 8) : t;
  };

  /* ── 1. 업로드 PPTX 원본 기반 예시(샘플) 19장 데이터 모델 ──────────────── */
  function buildSampleModel() {
    return {
      isSample: true,
      mode: 'week',
      issueTag: 'ISSUE 01  ·  2027.01',
      ymTag: 'POSCO-M JISU · 2027.01',
      periodLabel: '2026-12-26 ~ 2027-01-01',
      periodCover: '2026.12.26 — 2027.01.01  ·  샘플 데이터',
      modeKr: '주간',
      enTitle1: 'The Weekly',
      enTitle2: 'Operations Report',
      krTitle: '지수 주간 운영 보고서',
      footNote: '샘플 데이터 · 상단 [📊 PPT] 버튼 클릭 시 실제 대시보드 데이터 연동 (POSCO-M JISU 최종 에디토리얼 에디션)',
      closingFoot: 'POSCO-M 지수 운영팀 · 주간 경영보고서 (재무 수치 포함 샘플 데이터)  |  감사합니다 · Q&A',
      kpi: {
        pct: 94.2,
        pctDeltaText: '전주 대비 +2.4%p',
        pctGrade: '양호',
        flow: 1428,
        out: 864,
        inT: 564,
        other: 762,
        total: 2190,
        carry: 3,
        carryRate: 5.8,
        carryDeltaText: '전주 대비 -2건',
        done: 49,
        work: 52,
        outDeltaPct: 6.4,
        totalDeltaPct: 6.8,
        outShare: 60.5,
      },
      highlights: [
        { n: '01', tag: '성과', text: '최고 달성 구역 출고 98.0% · 최다 처리 2조 (15건)' },
        { n: '02', tag: '리스크', text: '미완료 이월 3건 — 3조·생산 D라인 집중 (이월률 11.5%)' },
        { n: '03', tag: '즉시 조치', text: '생산 D라인 86.0% 회복 우선 · 차기 마감 2027-01-02 18:00' },
      ],
      daily: [
        { label: '12/26', dow: '토', out: 118, inT: 72, other: 95, total: 285 },
        { label: '12/27', dow: '일', out: 92, inT: 64, other: 84, total: 240 },
        { label: '12/28', dow: '월', out: 138, inT: 88, other: 118, total: 344 },
        { label: '12/29', dow: '화', out: 142, inT: 96, other: 126, total: 364 },
        { label: '12/30', dow: '수', out: 164, inT: 104, other: 132, total: 400 },
        { label: '12/31', dow: '목', out: 128, inT: 78, other: 114, total: 320 },
        { label: '01/01', dow: '금', out: 82, inT: 62, other: 93, total: 237 },
      ],
      strip7: [
        { day: '월 12/28', val: '226t', hi: false },
        { day: '화 12/29', val: '238t', hi: false },
        { day: '수 12/30', val: '268t', hi: true },
        { day: '목 12/31', val: '206t', hi: false },
        { day: '금 01/01', val: '144t', hi: false },
        { day: '토 01/02', val: '–', hi: false },
        { day: '일 01/03', val: '–', hi: false },
      ],
      pareto: [
        { name: '[출고] CN19O1 (RAS)', short: 'CN19O1\n(RAS)', ton: 382, status: '정상 출하', share: 26.8, cum: 27, kind: 'out', hi: false },
        { name: '[출고] CP16G1 (C3B)', short: 'CP16G1\n(C3B)', ton: 294, status: '▲ 이월 1건', share: 20.6, cum: 47, kind: 'out', hi: true },
        { name: '[입고] CP16S1 (HN·TD)', short: 'CP16S1\n(HN·TD)', ton: 268, status: '정상 입고', share: 18.8, cum: 66, kind: 'in', hi: false },
        { name: '[출고] L1', short: 'L1', ton: 188, status: '정상 출하', share: 13.2, cum: 79, kind: 'out', hi: false },
        { name: '[입고] 입고 중량일지', short: '입고\n일지', ton: 164, status: '자동 연동', share: 11.5, cum: 91, kind: 'in', hi: false },
      ],
      zones: [
        { key: 'outbound', label: '출고', n: 14, done: 14, carry: 0, ton: 864, pct: 98.0, share: 39.5, owner: '담당자 A (2조)', spark: [118, 92, 138, 142, 164, 128, 82] },
        { key: 'inbound', label: '입고', n: 10, done: 10, carry: 0, ton: 564, pct: 96.4, share: 25.8, owner: '담당자 B (1조)', spark: [72, 64, 88, 96, 104, 78, 62] },
        { key: 'packaging', label: '포장', n: 9, done: 8, carry: 1, ton: 248, pct: 94.8, share: 11.3, owner: '담당자 C (3조)', spark: [34, 24, 42, 46, 40, 36, 26] },
        { key: 'production', label: '생산(A~H)', n: 11, done: 9, carry: 2, ton: 342, pct: 86.0, share: 15.6, owner: '담당자 D (3조)', spark: [46, 36, 54, 62, 50, 48, 46] },
        { key: 'environment', label: '환경', n: 4, done: 4, carry: 0, ton: 0, pct: 92.0, share: 0, owner: '담당자 E (4조)', spark: [75, 82, 96, 88, 82, 96, 92] },
        { key: 'pitch', label: '피치', n: 4, done: 4, carry: 0, ton: 172, pct: 93.2, share: 7.8, owner: '담당자 F (2조)', spark: [22, 18, 28, 32, 32, 20, 20] },
      ],
      weeks: [
        { label: '1주차', out: 780, inT: 510, other: 680, total: 1970 },
        { label: '2주차', out: 840, inT: 540, other: 710, total: 2090 },
        { label: '3주차', out: 812, inT: 528, other: 695, total: 2035 },
        { label: '4주차(금주)', out: 864, inT: 564, other: 762, total: 2190 },
      ],
      weekDeltaPct: 11.2,
      weekDeltaNote: '월말 물량 집중에도 안정 처리 (+220t)',
      slope: {
        prevLabel: '전주 (3주차)',
        curLabel: '금주 (4주차)',
        prevOut: 812,
        curOut: 864,
        outDiff: 52,
        outPct: 6.4,
        prevCarry: 5,
        curCarry: 3,
        carryDiff: -2,
        note1: '출고 — 전주 812t → 금주 864t (+6.4%) · 정시 완료율 98.0%',
        note2: '이월 — 전주 5건 → 금주 3건 (-2건 개선) · 반복 이월 추적',
      },
      repeatTop3: [
        { no: '01', zone: '생산 D라인', text: 'CP16G1(C3B) 포장 대기 지연', meta: '3회 · 야간' },
        { no: '02', zone: '포장 구역', text: '특수 규격 밴딩 자재 수급', meta: '2회 · 주간' },
        { no: '03', zone: '출고 2도크', text: '배차 대기 및 상차 순연', meta: '2회 · 야간' },
      ],
      bottlenecks: [
        { label: '생산 D라인', rate: 11.5 },
        { label: '포장 구역', rate: 7.2 },
        { label: '출고 구역', rate: 2.0 },
      ],
      crews: [
        { key: '1조', n: 13, done: 12, carry: 1, pct: 92.3, carryRate: 7.7, day: 8, night: 5 },
        { key: '2조', n: 15, done: 15, carry: 0, pct: 100.0, carryRate: 0.0, day: 9, night: 6 },
        { key: '3조', n: 13, done: 11, carry: 2, pct: 84.6, carryRate: 15.4, day: 7, night: 6 },
        { key: '4조', n: 11, done: 11, carry: 0, pct: 100.0, carryRate: 0.0, day: 7, night: 4 },
      ],
      dayNight: { day: 31, night: 21, total: 52 },
      lines: [
        { short: 'LINE A', pct: 100, ton: 52, n: 10, done: 10 },
        { short: 'LINE B', pct: 100, ton: 48, n: 9, done: 9 },
        { short: 'LINE C', pct: 96, ton: 44, n: 8, done: 8 },
        { short: 'LINE D', pct: 86, ton: 38, n: 7, done: 6 },
        { short: 'LINE E', pct: 100, ton: 46, n: 8, done: 8 },
        { short: 'LINE F', pct: 94, ton: 41, n: 8, done: 7 },
        { short: 'LINE G', pct: 100, ton: 39, n: 7, done: 7 },
        { short: 'LINE H', pct: 92, ton: 34, n: 6, done: 5 },
      ],
      tbm: {
        pct: 96.8,
        signed: 122,
        total: 126,
        missing: 4,
        missingNote: '누락 4건 (야간 인계 전 추가 확인)',
        crews: [
          { key: '1조', signed: 31, total: 32, pct: 96.9 },
          { key: '2조', signed: 32, total: 32, pct: 100.0 },
          { key: '3조', signed: 27, total: 30, pct: 90.0 },
          { key: '4조', signed: 32, total: 32, pct: 100.0 },
        ],
      },
      envUnits: [
        { label: '1호기 설비', done: 4, work: 0, total: 4, pct: 100 },
        { label: '2호기 설비', done: 4, work: 0, total: 4, pct: 100 },
        { label: '3호기 설비', done: 3, work: 1, total: 4, pct: 75 },
        { label: '4호기 설비', done: 4, work: 0, total: 4, pct: 100 },
        { label: '메인통로 A', done: 2, work: 0, total: 2, pct: 100 },
        { label: '메인통로 B', done: 1, work: 0, total: 2, pct: 50 },
      ],
      issues: {
        /* 상태 3분류 합계 = total → 미확인(특이사항) 1 + 미완료(긴급 작업) 1 + 확인·완료 2 = 4 */
        total: 4,
        urgent: 1,
        memo: 2,
        env: 1,
        unacked: 1,
        pending: 1,
        acked: 2,
        rows: [
          { kind: '긴급', zone: '생산 D라인', text: 'CP16G1(C3B) 포장 대기 지연 · 야간조 인계 필요', state: '미완료' },
          { kind: '특이', zone: '포장 구역', text: '특수 규격 밴딩 자재 하루 순연 · 대체 확보', state: '확인' },
          { kind: '특이', zone: '출고 2도크', text: '12/30 배차 도착 지연 40분 · 고객사 통보', state: '확인' },
          { kind: '환경', zone: '3호기', text: '호퍼 하부 잔여 분진 청소 연장 · 재점검', state: '미확인' },
        ],
      },
      schedules: [
        { date: '01/02 · 생산', text: 'D라인 집중 가동 점검' },
        { date: '01/04 · 출고', text: '월초 CP16G1(C3B) 출하' },
        { date: '01/05 · 환경', text: '3호기 호퍼 합동 청소' },
        { date: '01/06 · 안전', text: '전 조 TBM 서명 감사' },
      ],
      actions: [
        { p: 'P1 PRIORITY', title: '생산 D라인 회복', sub: '86% → 95% 조기 정상화', pct: 95 },
        { p: 'P2 PRIORITY', title: '포장 자재 버퍼', sub: '안전재고 3일치 유지', pct: 75 },
        { p: 'P3 PRIORITY', title: 'TBM 서명 100%', sub: '교대 직후 5분 내 확인', pct: 100 },
      ],
      finance: [
        { title: 'Monthly Revenue', value: 'Jisu needs to study our key performance indicators.', sub: '월 매출 수동 입력' },
        { title: 'Monthly Expenses', value: 'Jisu needs to study our key performance indicators.', sub: '월 지출 수동 입력' },
        { title: 'Monthly Operating Income', value: 'Jisu needs to study our key performance indicators.', sub: '매출 − 지출 수동 입력' },
      ],
    };
  }

  /* ── 2. 실제 대시보드 데이터 → 19장 에디토리얼 모델 변환 어댑터 ────────── */
  function buildLiveModel(api) {
    const st = api.getState();
    const mode = st.mode || 'week';
    const isWeek = mode === 'week';
    const d = api.dataFor(st.shift);
    const prev = api.dataFor(st.shift - 1);
    const curV = api.volumeBetween(d.s, d.e);
    const prevV = api.volumeBetween(prev.s, prev.e);
    const pct = api.pctOf(d.done, d.work.length);
    const prevPct = api.pctOf(prev.done, prev.work.length);
    const pctDiff = prev.work.length ? r1(pct - prevPct) : null;
    const pctGrade = pct >= 95 ? '우수' : (pct >= 80 ? '양호' : (pct >= 60 ? '주의' : '집중 점검'));
    const carryRate = d.work.length ? r1((d.carry / d.work.length) * 100) : 0;
    const carryDiff = prev.work.length ? d.carry - prev.carry : null;
    const outDeltaPct = prevV.out > 0 ? r1(((curV.out - prevV.out) / prevV.out) * 100) : null;
    const totalDeltaPct = prevV.total > 0 ? r1(((curV.total - prevV.total) / prevV.total) * 100) : null;
    const outShare = curV.flow > 0 ? r1((curV.out / curV.flow) * 100) : 0;

    const groups = api.groupStats(d);
    const crewsRaw = api.crewStats(d);
    const linesRaw = api.lineStats(d);
    const ci = api.carryInsights(d);
    const tbmRaw = api.tbmSummary(d);
    const envRaw = api.envSummary(d);
    const issRaw = api.issuesSummary(d);
    const buckets = api.weekBuckets(d);
    const bkVols = buckets.map((b) => api.volumeBetween(b.from, b.to));

    const DOWS = ['일', '월', '화', '수', '목', '금', '토'];
    const dowOf = (ymd) => {
      try {
        const dt = new Date(ymd + 'T00:00:00Z');
        return DOWS[dt.getUTCDay()] || '';
      } catch (_) {
        return '';
      }
    };

    /* 일자별 / 주차별 곡선 (S02, S04) */
    const daily = isWeek
      ? d.days.slice(0, 7).map((dk) => {
          const dv = api.volumeBetween(dk, dk);
          return {
            label: dk.slice(5).replace('-', '/'),
            dow: dowOf(dk),
            out: r1(dv.out),
            inT: r1(dv.inT),
            other: r1(dv.other),
            total: r1(dv.total),
          };
        })
      : buckets.map((b, i) => ({
          label: b.short || b.label,
          dow: '',
          out: r1(bkVols[i].out),
          inT: r1(bkVols[i].inT),
          other: r1(bkVols[i].other),
          total: r1(bkVols[i].total),
        }));

    /* 7일 달력 스트립 (S05) */
    const strip7 = isWeek
      ? d.days.slice(0, 7).map((dk) => {
          const dv = api.volumeBetween(dk, dk);
          const hasRisk = d.work.some(
            (x) => api.dayOf(x) === dk && (!x.completed || x.urgent || Number(x.carryCount) > 0)
          );
          return {
            day: dowOf(dk) + ' ' + dk.slice(5).replace('-', '/'),
            val: dv.flow > 0 ? fmtN(dv.flow) + 't' : '–',
            hi: hasRisk && dv.flow > 0,
          };
        })
      : buckets.slice(0, 7).map((b, i) => ({
          day: b.short || b.label,
          val: bkVols[i].flow > 0 ? fmtN(bkVols[i].flow) + 't' : '–',
          hi: i === buckets.length - 1 && bkVols[i].flow > 0,
        }));

    /* 상위 5개 출·입고 품목 Pareto (S05) */
    const itemMap = {};
    (d.work || []).forEach((x) => {
      const z = api.zoneOf(x.target);
      if (z !== 'outbound' && z !== 'inbound') return;
      const ton = api.recTon(x);
      if (!(ton > 0)) return;
      const rawNm = api.itemOf(x.target) || String(x.text || '').replace(/^\[[^\]]+\]\s*/, '').slice(0, 14) || '일반 물량';
      const key = z + '|' + rawNm;
      if (!itemMap[key]) {
        itemMap[key] = {
          name: (z === 'outbound' ? '[출고] ' : '[입고] ') + rawNm,
          short: shortItemName(rawNm),
          ton: 0,
          carry: 0,
          kind: z === 'outbound' ? 'out' : 'in',
        };
      }
      itemMap[key].ton += ton;
      if (!x.completed || Number(x.carryCount) > 0) itemMap[key].carry++;
    });
    const inLogTon = r1(curV.inLog || 0);
    if (inLogTon > 0 && !Object.values(itemMap).some((it) => it.kind === 'in')) {
      itemMap['inbound|입고 중량일지'] = {
        name: '[입고] 입고 중량일지',
        short: '입고\n일지',
        ton: inLogTon,
        carry: 0,
        kind: 'in',
        auto: true,
      };
    }
    const sortedItems = Object.values(itemMap).sort((a, b) => b.ton - a.ton).slice(0, 5);
    const pSum = Math.max(1, curV.flow || sortedItems.reduce((a, x) => a + x.ton, 0));
    let pAcc = 0;
    const pareto = sortedItems.map((it) => {
      const sh = r1((it.ton / pSum) * 100);
      pAcc += sh;
      return {
        name: it.name,
        short: it.short,
        ton: r1(it.ton),
        status: it.auto ? '자동 연동' : (it.carry > 0 ? '▲ 미완료 ' + it.carry + '건' : (it.kind === 'out' ? '정상 출하' : '정상 입고')),
        share: sh,
        cum: Math.min(100, Math.round(pAcc)),
        kind: it.kind,
        hi: it.carry > 0,
      };
    });

    /* 6대 구역 데이터 + 스파크라인 (S06, S13, S17, S19) */
    const zTonOf = (k, vObj) => {
      if (k === 'outbound') return r1(vObj.out);
      if (k === 'inbound') return r1(vObj.inT);
      if (k === 'production') return r1(vObj.oProd);
      if (k === 'packaging') return r1(vObj.oPack);
      if (k === 'pitch') return r1(vObj.oPitch);
      return 0;
    };
    const sparkDays = isWeek ? d.days.slice(0, 7) : buckets.map((b) => b);
    const zones = groups.map((g) => {
      const recs = api.zoneRecs(d, g);
      const au = api.lastAuthor(recs);
      const ton = zTonOf(g.key, curV);
      const share = curV.total > 0 ? r1((ton / curV.total) * 100) : 0;
      const spark = sparkDays.map((slot) => {
        const sv = typeof slot === 'string' ? api.volumeBetween(slot, slot) : api.volumeBetween(slot.from, slot.to);
        if (g.key === 'environment') {
          const cnt = (d.work || []).filter((x) => {
            const dk = api.dayOf(x);
            const inSlot = typeof slot === 'string' ? dk === slot : (dk >= slot.from && dk <= slot.to);
            return inSlot && api.zoneOf(x.target) === 'environment' && x.completed;
          }).length;
          return cnt;
        }
        return zTonOf(g.key, sv);
      });
      return {
        key: g.key,
        label: g.key === 'production' ? '생산(A~H)' : g.label,
        n: g.n,
        done: g.done,
        carry: g.carry,
        ton: ton,
        pct: r1(g.pct),
        share: share,
        owner: au && au.name && au.name !== '기록 없음' ? au.name + (au.crew && au.crew !== '미지정' ? ' (' + au.crew + ')' : '') : '기록 없음',
        spark: spark,
      };
    });

    /* 4주 누적 물량 (S07) */
    const weeks = buckets.slice(-4).map((b, i) => {
      const bi = buckets.length - Math.min(4, buckets.length) + i;
      const bv = bkVols[bi] || { out: 0, inT: 0, other: 0, total: 0 };
      return {
        label: b.short || b.label,
        out: r1(bv.out),
        inT: r1(bv.inT),
        other: r1(bv.other),
        total: r1(bv.total),
      };
    });
    const w0 = weeks.length ? weeks[0].total : 0;
    const wLast = weeks.length ? weeks[weeks.length - 1].total : 0;
    const weekDeltaPct = w0 > 0 ? r1(((wLast - w0) / w0) * 100) : null;
    const weekDeltaDiff = r1(wLast - w0);

    /* 반복 이월 TOP 3 & 병목 구역 (S09) */
    const repeatTop3 = (ci.topRepeat || []).slice(0, 3).map((it, idx) => ({
      no: String(idx + 1).padStart(2, '0'),
      zone: it.zoneName || it.zoneLabel || '구역',
      text: String(it.text || '미완료 이월 작업').slice(0, 32),
      meta: (it.carryCount || it.cnt || 1) + '회 · ' + (it.tag || it.shift || '교대'),
    }));
    const bottlenecks = (ci.chronic || []).slice(0, 4).map((z) => {
      const zTot = (d.zones && d.zones[z.zone] && d.zones[z.zone].n) || 0;
      const zRate = zTot > 0 ? (z.n / zTot) * 100 : (d.work.length > 0 ? (z.n / d.work.length) * 100 : 0);
      return {
        label: z.name || z.label || '구역',
        rate: r1(z.rate != null ? z.rate : zRate),
      };
    });

    /* 4조 2교대 (S10, S11) */
    const crews = ['1조', '2조', '3조', '4조'].map((k) => {
      const f = crewsRaw.find((c) => c.key === k) || { key: k, n: 0, done: 0, carry: 0, pct: 0, carryRate: 0, shiftDay: 0, shiftNight: 0 };
      return {
        key: k,
        n: f.n || 0,
        done: f.done || 0,
        carry: f.carry || 0,
        pct: r1(f.pct || 0),
        carryRate: r1(f.carryRate || 0),
        day: f.shiftDay || 0,
        night: f.shiftNight || 0,
      };
    });
    const daySum = crewsRaw.reduce((a, c) => a + (c.shiftDay || 0), 0);
    const nightSum = crewsRaw.reduce((a, c) => a + (c.shiftNight || 0), 0);

    /* 생산 A~H 8개 라인 (S12) */
    const lines = linesRaw.slice(0, 8).map((l) => {
      const lTon = (d.work || [])
        .filter((x) => api.zoneOf(x.target) === l.z)
        .reduce((a, x) => a + api.recTon(x), 0);
      return {
        short: 'LINE ' + String(l.short || '').replace(/[^A-H]/gi, '').toUpperCase(),
        pct: l.n ? Math.round((l.done / l.n) * 100) : 0,
        ton: r1(lTon),
        n: l.n,
        done: l.done,
      };
    });

    /* TBM (S14) */
    const tbmTotalSlots = tbmRaw ? (tbmRaw.totalSlots || 0) : 0;
    const tbmSignedSlots = tbmRaw ? (tbmRaw.signedSlots || 0) : 0;
    const tbmMissingSlots = Math.max(0, tbmTotalSlots - tbmSignedSlots);
    const tbmRateVal = tbmRaw && tbmRaw.rate != null ? r1(tbmRaw.rate) : (tbmTotalSlots > 0 ? r1((tbmSignedSlots / tbmTotalSlots) * 100) : 0);
    const tbm = {
      pct: tbmRateVal,
      signed: tbmSignedSlots,
      total: tbmTotalSlots,
      missing: tbmMissingSlots,
      missingNote: tbmMissingSlots > 0 ? '누락 ' + tbmMissingSlots + '명분 (야간 인계 전 추가 확인)' : (tbmTotalSlots > 0 ? '기간 내 전 교대 서명 완료' : '기간 내 대상 교대 없음'),
      crews: (tbmRaw && tbmRaw.crews ? tbmRaw.crews : []).slice(0, 4).map((c) => {
        const cTot = c.total || 0, cSig = c.signed || 0;
        return {
          key: c.crew || c.key || '조',
          signed: cSig,
          total: cTot,
          pct: cTot > 0 ? r1((cSig / cTot) * 100) : 0,
        };
      }),
    };

    /* 환경 설비 (S15) */
    const envUnits = (envRaw && envRaw.units ? envRaw.units : []).slice(0, 8).map((u) => ({
      label: u.label,
      done: u.done || 0,
      work: u.work || 0,
      total: u.total || 4,
      pct: Math.round(u.pct || 0),
    }));

    /* 특이사항·긴급 이슈 (S16)
       상태 3분류 — 미확인(특이사항 미확인) / 미완료(긴급 작업 미완료) / 확인·완료(확인된 특이사항 + 완료된 긴급 작업).
       합계는 항상 전체 건수(total)와 같다: acked = total − unacked − pending.
       (이전에는 미완료 긴급 작업이 미확인·확인 어느 쪽에도 안 잡혀 막대 합계가 100%가 되지 않았다) */
    const issItems = (issRaw && issRaw.items) ? issRaw.items : [];
    const issUnacked = issItems.filter((x) => x.kind === '특이사항' && !x.ack).length;
    const issPending = issItems.filter((x) => x.kind === '긴급 작업' && !x.ack).length;
    const issues = {
      total: issItems.length,
      urgent: issRaw ? (issRaw.urgent || 0) : 0,
      memo: issRaw ? (issRaw.memos || 0) : 0,
      env: issItems.filter((x) => api.zoneOf(x.target) === 'environment').length,
      unacked: issUnacked,
      pending: issPending,
      acked: Math.max(0, issItems.length - issUnacked - issPending),
      rows: issItems.slice(0, 6).map((it) => ({
        kind: it.urgent ? '긴급' : (api.zoneOf(it.target) === 'environment' ? '환경' : '특이'),
        zone: it.zoneLabel || '전체',
        text: String(it.text || '').slice(0, 46),
        state: it.kind === '긴급 작업' ? (it.ack ? '완료' : '미완료') : (it.ack ? '확인' : '미확인'),
      })),
    };

    /* 차기 일정 & 액션 (S18) */
    const allCmds = api.loadCommands ? api.loadCommands() : [];
    const futureScheds = allCmds
      .filter((x) => x && x.sched && String(x.sched) > d.e && !x.closed)
      .sort((a, b) => String(a.sched).localeCompare(String(b.sched)))
      .slice(0, 4)
      .map((x) => ({
        date: String(x.sched).slice(5).replace('-', '/') + ' · ' + (api.NAMES[api.zoneOf(x.target)] || '현장'),
        text: String(x.text || '예정 작업').slice(0, 28),
      }));

    const bestZone = zones.filter((z) => z.n > 0).sort((a, b) => b.pct - a.pct)[0];
    const worstZone = zones.filter((z) => z.n > 0).sort((a, b) => a.pct - b.pct)[0];
    const bestCrew = crews.filter((c) => c.n > 0).sort((a, b) => b.done - a.done)[0];
    const worstCrew = crews.filter((c) => c.carry > 0).sort((a, b) => b.carry - a.carry)[0];

    const highlights = [
      {
        n: '01',
        tag: '성과',
        text: bestZone
          ? '최고 달성 구역 ' + bestZone.label + ' ' + fmtPct(bestZone.pct) + (bestCrew ? ' · 최다 처리 ' + bestCrew.key + ' (' + bestCrew.done + '건)' : '')
          : '기간 내 완료된 구역 실적이 집계되면 자동 표시됩니다.',
      },
      {
        n: '02',
        tag: '리스크',
        text: d.carry > 0
          ? '미완료 이월 ' + d.carry + '건' + (worstCrew ? ' — ' + worstCrew.key + ' 집중 (이월률 ' + fmtPct(worstCrew.carryRate) + ')' : ' (이월률 ' + fmtPct(carryRate) + ')')
          : '미완료 이월 0건 — 전 구역 무지연 인계 유지',
      },
      {
        n: '03',
        tag: '즉시 조치',
        text: worstZone && worstZone.pct < 95
          ? worstZone.label + ' ' + fmtPct(worstZone.pct) + ' 회복 우선 · 차기 18:00 자동 마감 점검'
          : '전 구역 목표 달성 유지 · 18:00 자동 마감 및 TBM 점검 지속',
      },
    ];

    const actions = [
      {
        p: 'P1 PRIORITY',
        title: worstZone && worstZone.pct < 95 ? worstZone.label + ' 달성률 회복' : '무지연 출하 유지',
        sub: worstZone && worstZone.pct < 95 ? fmtPct(worstZone.pct) + ' → 95% 조기 정상화' : '전 구역 95% 이상 안정 운영',
        pct: 95,
      },
      {
        p: 'P2 PRIORITY',
        title: d.carry > 0 ? '미완료 이월 ' + d.carry + '건 해소' : '예방 점검 및 버퍼 유지',
        sub: repeatTop3.length ? repeatTop3[0].zone + ' · ' + repeatTop3[0].text.slice(0, 18) : '교대 인계 시 잔여 건수 0건 관리',
        pct: d.carry > 0 ? 85 : 75,
      },
      {
        p: 'P3 PRIORITY',
        title: 'TBM 서명 100% 달성',
        sub: tbm.missing > 0 ? '미서명 ' + tbm.missing + '명분 교대 직후 확인' : '전 조 100% 서명 준수 지속',
        pct: 100,
      },
    ];

    const ym = d.e.slice(0, 4) + '.' + d.e.slice(5, 7);
    const liveBadge = st.includeLive ? ' · 금일 진행분 포함' : ' · 18:00 자동마감 확정';
    return {
      isSample: false,
      mode: mode,
      cur: d,
      prev: prev,
      issueTag: (isWeek ? 'WEEKLY' : 'MONTHLY') + '  ·  ' + ym,
      ymTag: 'POSCO-M JISU · ' + ym,
      periodLabel: d.s + ' ~ ' + d.e,
      periodCover: d.s.replace(/-/g, '.') + ' — ' + d.e.replace(/-/g, '.') + '  ·  실데이터' + (st.includeLive ? ' (실시간)' : ''),
      modeKr: isWeek ? '주간' : '월간',
      enTitle1: isWeek ? 'The Weekly' : 'The Monthly',
      enTitle2: 'Operations Report',
      krTitle: api.deckTitle(d) + ' ' + (isWeek ? '주간' : '월간') + ' 운영 보고서',
      footNote: '실제 대시보드 데이터 연동' + liveBadge + ' (POSCO-M JISU 최종 에디토리얼 에디션)',
      closingFoot: 'POSCO-M 지수 운영팀 · ' + (isWeek ? '주간' : '월간') + ' 경영보고서 (실데이터 연동)  |  감사합니다 · Q&A',
      kpi: {
        pct: r1(pct),
        pctDeltaText: pctDiff != null ? (isWeek ? '전주 대비 ' : '전월 대비 ') + signFmt(pctDiff, '%p') : '비교 기록 없음',
        pctGrade: pctGrade,
        flow: r1(curV.flow),
        out: r1(curV.out),
        inT: r1(curV.inT),
        other: r1(curV.other),
        total: r1(curV.total),
        carry: d.carry,
        carryRate: carryRate,
        carryDeltaText: carryDiff != null ? (isWeek ? '전주 대비 ' : '전월 대비 ') + (carryDiff > 0 ? '+' : '') + carryDiff + '건' : '비교 기록 없음',
        done: d.done,
        work: d.work.length,
        outDeltaPct: outDeltaPct,
        totalDeltaPct: totalDeltaPct,
        outShare: outShare,
      },
      highlights: highlights,
      daily: daily,
      strip7: strip7,
      pareto: pareto,
      zones: zones,
      weeks: weeks,
      weekDeltaPct: weekDeltaPct,
      weekDeltaNote: weekDeltaPct != null ? '시작 구간 대비 ' + (weekDeltaDiff >= 0 ? '+' : '') + fmtN(weekDeltaDiff) + 't' : '비교 기록이 없습니다',
      slope: {
        prevLabel: isWeek ? '전주' : '전월',
        curLabel: isWeek ? '금주' : '금월',
        prevOut: r1(prevV.out),
        curOut: r1(curV.out),
        outDiff: r1(curV.out - prevV.out),
        outPct: outDeltaPct,
        prevCarry: prev.carry,
        curCarry: d.carry,
        carryDiff: d.carry - prev.carry,
        note1: '출고 — ' + (isWeek ? '전주 ' : '전월 ') + fmtN(prevV.out) + 't → ' + (isWeek ? '금주 ' : '금월 ') + fmtN(curV.out) + 't' + (outDeltaPct != null ? ' (' + signFmt(outDeltaPct, '%') + ')' : ''),
        note2: '이월 — ' + (isWeek ? '전주 ' : '전월 ') + prev.carry + '건 → ' + (isWeek ? '금주 ' : '금월 ') + d.carry + '건 (' + (d.carry - prev.carry <= 0 ? (d.carry - prev.carry) + '건 개선' : '+' + (d.carry - prev.carry) + '건 증가') + ')',
      },
      repeatTop3: repeatTop3,
      bottlenecks: bottlenecks,
      crews: crews,
      dayNight: { day: daySum, night: nightSum, total: daySum + nightSum },
      lines: lines,
      tbm: tbm,
      envUnits: envUnits,
      issues: issues,
      schedules: futureScheds.length ? futureScheds : [{ date: '예정 일정', text: '달력에 등록된 차기 예약 일정이 없습니다.' }],
      actions: actions,
      finance: [
        { title: 'Monthly Revenue', value: 'Jisu needs to study our key performance indicators.', sub: '월 매출 수동 입력 (✏️ 편집 가능)' },
        { title: 'Monthly Expenses', value: 'Jisu needs to study our key performance indicators.', sub: '월 지출 수동 입력 (✏️ 편집 가능)' },
        { title: 'Monthly Operating Income', value: 'Jisu needs to study our key performance indicators.', sub: '매출 − 지출 수동 입력 (✏️ 편집 가능)' },
      ],
    };
  }

  /* ── 3. 에디토리얼 14종 고해상도 캔버스 차트 렌더러 (모달 img & PPTX 공용) ─ */
  function mkCanvas(w, h) {
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    const ctx = cv.getContext('2d');
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, w, h);
    ctx.textBaseline = 'middle';
    return { cv, ctx, w, h };
  }
  const fSans = (px, bold) => (bold ? '700 ' : '500 ') + px + 'px "Noto Sans KR","Malgun Gothic",sans-serif';

  function drawChartToCanvas(kind, M) {
    if (kind === 's02') {
      const { cv, ctx, w, h } = mkCanvas(1280, 380);
      const pts = M.daily.length ? M.daily : [{ label: '-', out: 0, inT: 0, other: 0, total: 0 }];
      const L = 66, R = 28, T = 52, B = 42, pw = w - L - R, ph = h - T - B;
      const maxBar = Math.max(10, ...pts.map((p) => Math.max(p.out, p.inT, p.other))) * 1.25;
      const maxTot = Math.max(10, ...pts.map((p) => p.total)) * 1.22;
      /* legend */
      [['출고', ZC.outbound.c], ['입고', ZC.inbound.c], ['생산·포장·피치', ZOTHER.c]].forEach((lg, i) => {
        ctx.fillStyle = lg[1];
        ctx.fillRect(L + i * 118, 14, 18, 12);
        ctx.fillStyle = C.ink;
        ctx.font = fSans(15, true);
        ctx.textAlign = 'left';
        ctx.fillText(lg[0], L + i * 118 + 24, 20);
      });
      /* gridlines */
      for (let g = 0; g <= 4; g++) {
        const yy = T + ph - (ph * g) / 4;
        ctx.strokeStyle = g === 0 ? C.rule : '#DFD9CE';
        ctx.lineWidth = g === 0 ? 1.5 : 1;
        ctx.beginPath(); ctx.moveTo(L, yy); ctx.lineTo(w - R, yy); ctx.stroke();
        ctx.fillStyle = C.muted;
        ctx.font = fSans(13, false);
        ctx.textAlign = 'right';
        ctx.fillText(fmtN((maxBar * g) / 4), L - 10, yy);
      }
      const slot = pw / pts.length;
      const bw = Math.min(34, (slot * 0.68) / 3);
      const peakVal = Math.max(...pts.map((p) => p.total));
      const linePts = [];
      pts.forEach((p, i) => {
        const cx = L + slot * (i + 0.5);
        const vals = [[p.out, ZC.outbound.c], [p.inT, ZC.inbound.c], [p.other, ZOTHER.c]];
        vals.forEach((v, vi) => {
          const bh = Math.max(0, (v[0] / maxBar) * ph);
          ctx.fillStyle = v[1];
          ctx.fillRect(cx + (vi - 1.5) * bw, T + ph - bh, bw - 2, bh);
        });
        const ly = T + ph - (p.total / maxTot) * ph * 0.88 - ph * 0.06;
        linePts.push([cx, ly, p.total]);
        ctx.fillStyle = C.ink;
        ctx.font = fSans(14, false);
        ctx.textAlign = 'center';
        ctx.fillText(p.label, cx, h - 18);
      });
      ctx.strokeStyle = C.ink;
      ctx.lineWidth = 3;
      ctx.beginPath();
      linePts.forEach((pt, i) => (i === 0 ? ctx.moveTo(pt[0], pt[1]) : ctx.lineTo(pt[0], pt[1])));
      ctx.stroke();
      linePts.forEach((pt) => {
        ctx.fillStyle = C.bg;
        ctx.strokeStyle = C.ink;
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(pt[0], pt[1], 6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.fillStyle = pt[2] === peakVal && peakVal > 0 ? C.terra : C.ink;
        ctx.font = fSans(15, true);
        ctx.textAlign = 'center';
        ctx.fillText(fmtN(pt[2]) + 't', pt[0], pt[1] - 18);
      });
      return cv;
    }

    if (kind === 's03') {
      const { cv, ctx, w, h } = mkCanvas(720, 310);
      const items = [
        { l1: '달성률', l2: '(' + fmtPct(M.kpi.pct) + ')', v: Math.min(100, M.kpi.pct), top: fmtPct(M.kpi.pct), col: C.sage },
        { l1: '출·입고', l2: '(' + fmtN(M.kpi.flow) + 't)', v: M.kpi.total ? Math.min(100, (M.kpi.flow / M.kpi.total) * 100) : 0, top: fmtN(M.kpi.flow) + 't', col: C.olive },
        { l1: '총처리', l2: '(' + fmtN(M.kpi.total) + 't)', v: M.kpi.total > 0 ? 100 : 0, top: fmtN(M.kpi.total) + 't', col: C.ink },
        { l1: '이월률', l2: '(' + fmtPct(M.kpi.carryRate) + ')', v: Math.max(M.kpi.carry > 0 ? 14 : 0, Math.min(100, M.kpi.carryRate * 2.5)), top: M.kpi.carry + '건', col: C.terra2 },
      ];
      const base = h - 66, topY = 48, ph = base - topY;
      ctx.strokeStyle = C.rule; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(16, base); ctx.lineTo(w - 16, base); ctx.stroke();
      const slot = (w - 40) / 4;
      items.forEach((it, i) => {
        const cx = 20 + slot * (i + 0.5), bw = 88;
        const bh = Math.max(it.v > 0 ? 8 : 0, (it.v / 100) * ph);
        ctx.fillStyle = it.col;
        ctx.fillRect(cx - bw / 2, base - bh, bw, bh);
        ctx.fillStyle = C.ink;
        ctx.font = fSans(19, true);
        ctx.textAlign = 'center';
        ctx.fillText(it.top, cx, base - bh - 16);
        ctx.font = fSans(16, true);
        ctx.fillText(it.l1, cx, base + 24);
        ctx.fillText(it.l2, cx, base + 46);
      });
      return cv;
    }

    if (kind === 's04') {
      const { cv, ctx, w, h } = mkCanvas(920, 530);
      const pts = M.daily.length ? M.daily : [{ label: '-', out: 0, inT: 0, total: 0 }];
      const L = 58, R = 28, T = 56, B = 44, pw = w - L - R, ph = h - T - B;
      const mx = Math.max(10, ...pts.map((p) => p.total)) * 1.18;
      /* legend */
      ctx.strokeStyle = C.ink; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(L, 20); ctx.lineTo(L + 30, 20); ctx.stroke();
      ctx.fillStyle = C.bg; ctx.beginPath(); ctx.arc(L + 15, 20, 6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = C.ink; ctx.font = fSans(15, true); ctx.textAlign = 'left'; ctx.fillText('총 처리량', L + 38, 20);

      ctx.strokeStyle = ZC.outbound.c; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(L + 128, 20); ctx.lineTo(L + 156, 20); ctx.stroke();
      ctx.fillStyle = ZC.outbound.c; ctx.beginPath(); ctx.arc(L + 142, 20, 5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = C.ink; ctx.fillText('출고', L + 164, 20);

      ctx.strokeStyle = ZC.inbound.c; ctx.setLineDash([6, 4]);
      ctx.beginPath(); ctx.moveTo(L + 220, 20); ctx.lineTo(L + 248, 20); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = ZC.inbound.c; ctx.beginPath(); ctx.arc(L + 234, 20, 5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = C.ink; ctx.fillText('입고', L + 256, 20);

      for (let g = 0; g <= 4; g++) {
        const yy = T + ph - (ph * g) / 4;
        ctx.strokeStyle = g === 0 ? C.rule : '#DFD9CE'; ctx.lineWidth = g === 0 ? 1.5 : 1;
        ctx.beginPath(); ctx.moveTo(L, yy); ctx.lineTo(w - R, yy); ctx.stroke();
        ctx.fillStyle = C.muted; ctx.font = fSans(14, false); ctx.textAlign = 'right';
        ctx.fillText(fmtN((mx * g) / 4), L - 10, yy);
      }
      const xAt = (i) => L + (pts.length === 1 ? pw / 2 : (pw * i) / (pts.length - 1));
      const yAt = (v) => T + ph - (v / mx) * ph;
      const peakVal = Math.max(...pts.map((p) => p.total));
      /* fill area under total */
      ctx.fillStyle = 'rgba(214,180,142,0.34)';
      ctx.beginPath();
      ctx.moveTo(xAt(0), T + ph);
      pts.forEach((p, i) => ctx.lineTo(xAt(i), yAt(p.total)));
      ctx.lineTo(xAt(pts.length - 1), T + ph);
      ctx.closePath(); ctx.fill();
      /* inT dashed */
      ctx.strokeStyle = ZC.inbound.c; ctx.lineWidth = 2.5; ctx.setLineDash([7, 5]);
      ctx.beginPath(); pts.forEach((p, i) => (i === 0 ? ctx.moveTo(xAt(i), yAt(p.inT)) : ctx.lineTo(xAt(i), yAt(p.inT)))); ctx.stroke();
      ctx.setLineDash([]);
      pts.forEach((p, i) => { ctx.fillStyle = ZC.inbound.c; ctx.beginPath(); ctx.arc(xAt(i), yAt(p.inT), 5, 0, Math.PI * 2); ctx.fill(); });
      /* out solid */
      ctx.strokeStyle = ZC.outbound.c; ctx.lineWidth = 2.5;
      ctx.beginPath(); pts.forEach((p, i) => (i === 0 ? ctx.moveTo(xAt(i), yAt(p.out)) : ctx.lineTo(xAt(i), yAt(p.out)))); ctx.stroke();
      pts.forEach((p, i) => { ctx.fillStyle = ZC.outbound.c; ctx.beginPath(); ctx.arc(xAt(i), yAt(p.out), 5, 0, Math.PI * 2); ctx.fill(); });
      /* total bold */
      ctx.strokeStyle = C.ink; ctx.lineWidth = 3.5;
      ctx.beginPath(); pts.forEach((p, i) => (i === 0 ? ctx.moveTo(xAt(i), yAt(p.total)) : ctx.lineTo(xAt(i), yAt(p.total)))); ctx.stroke();
      pts.forEach((p, i) => {
        const xx = xAt(i), yy = yAt(p.total);
        ctx.fillStyle = C.bg; ctx.strokeStyle = C.ink; ctx.lineWidth = 3.2;
        ctx.beginPath(); ctx.arc(xx, yy, 7, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.fillStyle = p.total === peakVal && peakVal > 0 ? C.terra : C.ink;
        ctx.font = fSans(16, true); ctx.textAlign = 'center';
        ctx.fillText(fmtN(p.total) + 't', xx, yy - 20);
        ctx.fillStyle = C.ink; ctx.font = fSans(14, false);
        ctx.fillText(p.label, xx, h - 18);
      });
      return cv;
    }

    if (kind === 's05') {
      const { cv, ctx, w, h } = mkCanvas(720, 440);
      const items = M.pareto.length ? M.pareto : [{ short: '기록 없음', ton: 0, cum: 0, kind: 'out' }];
      const L = 58, R = 52, T = 36, B = 64, pw = w - L - R, ph = h - T - B;
      const mx = Math.max(10, ...items.map((x) => x.ton)) * 1.22;
      for (let g = 0; g <= 4; g++) {
        const yy = T + ph - (ph * g) / 4;
        ctx.strokeStyle = g === 0 ? C.rule : '#DFD9CE'; ctx.lineWidth = g === 0 ? 1.5 : 1;
        ctx.beginPath(); ctx.moveTo(L, yy); ctx.lineTo(w - R, yy); ctx.stroke();
        ctx.fillStyle = C.muted; ctx.font = fSans(14, false);
        ctx.textAlign = 'right'; ctx.fillText(fmtN((mx * g) / 4), L - 8, yy);
        ctx.textAlign = 'left'; ctx.fillText(Math.round((100 * g) / 4), w - R + 8, yy);
      }
      ctx.strokeStyle = C.rule; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(w - R, T); ctx.lineTo(w - R, T + ph); ctx.stroke();
      const slot = pw / items.length, bw = Math.min(72, slot * 0.56);
      const lpts = [];
      items.forEach((it, i) => {
        const cx = L + slot * (i + 0.5);
        const bh = Math.max(0, (it.ton / mx) * ph);
        ctx.fillStyle = it.kind === 'in' ? ZC.inbound.c : ZC.outbound.c;
        ctx.fillRect(cx - bw / 2, T + ph - bh, bw, bh);
        const ly = T + ph - (Math.min(100, it.cum) / 100) * ph;
        lpts.push([cx, ly, it.cum]);
        ctx.fillStyle = C.ink; ctx.font = fSans(14, true); ctx.textAlign = 'center';
        String(it.short).split('\n').forEach((ln, li) => ctx.fillText(ln, cx, T + ph + 20 + li * 19));
      });
      if (lpts.length > 0 && M.pareto.length) {
        ctx.strokeStyle = C.ink; ctx.lineWidth = 3.2;
        ctx.beginPath(); lpts.forEach((p, i) => (i === 0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1]))); ctx.stroke();
        lpts.forEach((p) => {
          ctx.fillStyle = C.bg; ctx.strokeStyle = C.ink; ctx.lineWidth = 2.8;
          ctx.beginPath(); ctx.arc(p[0], p[1], 6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          ctx.fillStyle = C.ink; ctx.font = fSans(15, true); ctx.textAlign = 'center';
          ctx.fillText(p[2] + '%', p[0], p[1] - 18);
        });
      }
      return cv;
    }

    if (kind === 's06') {
      const { cv, ctx, w, h } = mkCanvas(720, 530);
      const zs = M.zones.slice().sort((a, b) => b.pct - a.pct);
      const L = 112, R = 28, T = 20, B = 64, pw = w - L - R, ph = h - T - B;
      const diffs = zs.map((z) => r1(z.pct - 95));
      const minD = Math.min(-10, ...diffs) * 1.18;
      const maxD = Math.max(5, ...diffs) * 1.35;
      const span = maxD - minD;
      const xOf = (v) => L + ((v - minD) / span) * pw;
      const zx = xOf(0);
      /* vertical grid */
      for (let t = Math.ceil(minD / 5) * 5; t <= maxD; t += 5) {
        const xx = xOf(t);
        ctx.strokeStyle = t === 0 ? C.ink : '#DFD9CE'; ctx.lineWidth = t === 0 ? 2 : 1;
        ctx.beginPath(); ctx.moveTo(xx, T); ctx.lineTo(xx, T + ph); ctx.stroke();
        ctx.fillStyle = C.muted; ctx.font = fSans(13, false); ctx.textAlign = 'center';
        ctx.fillText(t.toFixed(1), xx, T + ph + 20);
      }
      ctx.strokeStyle = C.rule; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(L, T + ph); ctx.lineTo(w - R, T + ph); ctx.stroke();
      ctx.fillStyle = C.muted; ctx.font = fSans(14, false); ctx.textAlign = 'center';
      ctx.fillText('목표 95.0% 기준 편차 (%p)', L + pw / 2, h - 16);

      const slot = ph / Math.max(1, zs.length), bh = Math.min(42, slot * 0.56);
      zs.forEach((z, i) => {
        const cy = T + slot * (i + 0.5);
        const df = r1(z.pct - 95);
        const x1 = xOf(df);
        /* 2027-01-02 2안 DOPELY 뮤트 — 구역별 공식 10색: 출고 #D99B66 · 입고 #78A3C4 · 포장 #CBD0C9(테두리 #9AA098) · 생산 #D399A9 · 환경 #7FA08A · 피치 #9E785D */
        const zst = zoneSty(z.key, z.label);
        const col = zst ? zst.c : (df >= 0 ? C.sage : (df >= -3 ? C.ochre : C.terra));
        const ink = zst ? inkAA(zst.ink) : inkAA(col); /* 글자색만 AA 보정 — 막대 채움(col)은 기존 색 유지 */
        const bx = Math.min(zx, x1), bw = Math.max(3, Math.abs(x1 - zx));
        ctx.fillStyle = col;
        ctx.fillRect(bx, cy - bh / 2, bw, bh);
        if (zst && zst.edge) { ctx.strokeStyle = zst.edge; ctx.lineWidth = 1.8; ctx.strokeRect(bx + 0.9, cy - bh / 2 + 0.9, bw - 1.8, bh - 1.8); }
        ctx.fillStyle = C.ink; ctx.font = fSans(16, true); ctx.textAlign = 'right';
        ctx.fillText(z.label, L - 14, cy);
        ctx.fillStyle = ink; ctx.font = fSans(15, true);
        if (df >= 0) { ctx.textAlign = 'left'; ctx.fillText(signFmt(df, '%p'), x1 + 8, cy); }
        else { ctx.textAlign = 'right'; ctx.fillText(signFmt(df, '%p'), x1 - 8, cy); }
      });
      return cv;
    }

    if (kind === 's07') {
      const { cv, ctx, w, h } = mkCanvas(820, 530);
      const ws = M.weeks.length ? M.weeks : [{ label: '-', out: 0, inT: 0, other: 0, total: 0 }];
      const L = 66, R = 24, T = 56, B = 48, pw = w - L - R, ph = h - T - B;
      const mx = Math.max(10, ...ws.map((x) => x.total)) * 1.18;
      [['출고', ZC.outbound.c], ['입고', ZC.inbound.c], ['생산·포장·피치', ZOTHER.c]].forEach((lg, i) => {
        ctx.fillStyle = lg[1]; ctx.fillRect(L + i * 116, 16, 22, 13);
        ctx.fillStyle = C.ink; ctx.font = fSans(15, true); ctx.textAlign = 'left';
        ctx.fillText(lg[0], L + i * 116 + 28, 22);
      });
      for (let g = 0; g <= 5; g++) {
        const yy = T + ph - (ph * g) / 5;
        ctx.strokeStyle = g === 0 ? C.rule : '#DFD9CE'; ctx.lineWidth = g === 0 ? 1.5 : 1;
        ctx.beginPath(); ctx.moveTo(L, yy); ctx.lineTo(w - R, yy); ctx.stroke();
        ctx.fillStyle = C.muted; ctx.font = fSans(14, false); ctx.textAlign = 'right';
        ctx.fillText(fmtN((mx * g) / 5), L - 10, yy);
      }
      const slot = pw / ws.length, bw = Math.min(108, slot * 0.56);
      ws.forEach((it, i) => {
        const cx = L + slot * (i + 0.5);
        let y = T + ph;
        [[it.out, ZC.outbound.c], [it.inT, ZC.inbound.c], [it.other, ZOTHER.c]].forEach((seg) => {
          const sh = Math.max(0, (seg[0] / mx) * ph);
          if (sh > 0) { ctx.fillStyle = seg[1]; ctx.fillRect(cx - bw / 2, y - sh, bw, sh); y -= sh; }
        });
        ctx.fillStyle = i === ws.length - 1 ? C.terra : C.ink;
        ctx.font = fSans(17, true); ctx.textAlign = 'center';
        ctx.fillText(fmtN(it.total) + 't', cx, y - 16);
        ctx.fillStyle = C.ink; ctx.font = fSans(15, false);
        ctx.fillText(it.label, cx, h - 20);
      });
      return cv;
    }

    if (kind === 's08') {
      const { cv, ctx, w, h } = mkCanvas(1180, 400);
      const S = M.slope;
      const drawHalf = (ox, hw, title, v1, v2, unit, col, l1, l2) => {
        const x1 = ox + hw * 0.24, x2 = ox + hw * 0.76, top = 66, bot = h - 54, ph = bot - top;
        ctx.fillStyle = C.ink; ctx.font = fSans(18, true); ctx.textAlign = 'center';
        ctx.fillText(title, ox + hw / 2, 26);
        ctx.strokeStyle = C.rule; ctx.lineWidth = 1.4;
        [x1, x2].forEach((xx) => { ctx.beginPath(); ctx.moveTo(xx, top); ctx.lineTo(xx, bot); ctx.stroke(); });
        const hi = Math.max(1, v1, v2) * 1.25;
        const y1 = bot - (v1 / hi) * ph * 0.8 - ph * 0.08;
        const y2 = bot - (v2 / hi) * ph * 0.8 - ph * 0.08;
        ctx.strokeStyle = col; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
        [[x1, y1, v1, 'right', -18], [x2, y2, v2, 'left', 18]].forEach((pt) => {
          ctx.fillStyle = C.bg; ctx.strokeStyle = col; ctx.lineWidth = 4;
          ctx.beginPath(); ctx.arc(pt[0], pt[1], 9, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          ctx.fillStyle = pt[3] === 'left' ? inkAA(col) : C.ink; /* 글자색만 AA 보정 — 선·원 stroke(col)은 기존 색 유지 */
          ctx.font = fSans(22, true); ctx.textAlign = pt[3];
          ctx.fillText(fmtN(pt[2]) + unit, pt[0] + pt[4], pt[1]);
        });
        ctx.fillStyle = C.ink; ctx.font = fSans(15, true); ctx.textAlign = 'center';
        ctx.fillText(l1, x1, h - 22);
        ctx.fillText(l2, x2, h - 22);
      };
      const outTitle = '출고 물량 (TON)  ·  ' + (S.outDiff >= 0 ? '+' : '') + fmtN(S.outDiff) + 't' + (S.outPct != null ? ' (' + signFmt(S.outPct, '%') + ')' : '');
      const carTitle = '미완료 이월 (건)  ·  ' + (S.carryDiff <= 0 ? S.carryDiff + '건 개선' : '+' + S.carryDiff + '건 증가');
      drawHalf(0, w / 2, outTitle, S.prevOut, S.curOut, 't', ZC.outbound.c, S.prevLabel, S.curLabel);
      drawHalf(w / 2, w / 2, carTitle, S.prevCarry, S.curCarry, '건', C.terra2, S.prevLabel, S.curLabel);
      return cv;
    }

    if (kind === 's09') {
      const { cv, ctx, w, h } = mkCanvas(640, 330);
      const bs = M.bottlenecks.length ? M.bottlenecks : [{ label: '병목 없음', rate: 0 }];
      const L = 114, R = 48, T = 26, B = 42, pw = w - L - R, ph = h - T - B;
      const realMx = Math.max(15, Math.ceil(Math.max(...bs.map((b) => b.rate), 1) * 1.25 / 5) * 5);
      for (let t = 0; t <= realMx; t += Math.max(2, Math.round(realMx / 6))) {
        const xx = L + (t / realMx) * pw;
        ctx.strokeStyle = t === 0 ? C.rule : '#DFD9CE'; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(xx, T); ctx.lineTo(xx, T + ph); ctx.stroke();
        ctx.fillStyle = C.muted; ctx.font = fSans(14, false); ctx.textAlign = 'center';
        ctx.fillText(String(t), xx, h - 18);
      }
      ctx.strokeStyle = C.rule; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(L, T + ph); ctx.lineTo(w - R, T + ph); ctx.stroke();
      const slot = ph / bs.length;
      bs.forEach((b, i) => {
        const cy = T + slot * (i + 0.5);
        const xx = L + (Math.min(realMx, b.rate) / realMx) * pw;
        const bst = zoneSty('', b.label);
        ctx.strokeStyle = C.sand; ctx.lineWidth = 6;
        ctx.beginPath(); ctx.moveTo(L, cy); ctx.lineTo(xx, cy); ctx.stroke();
        ctx.fillStyle = bst ? bst.c : C.terra;
        ctx.beginPath(); ctx.arc(xx, cy, 11, 0, Math.PI * 2); ctx.fill();
        if (bst && bst.edge) { ctx.strokeStyle = bst.edge; ctx.lineWidth = 2; ctx.stroke(); }
        ctx.fillStyle = C.ink; ctx.font = fSans(17, true); ctx.textAlign = 'right';
        ctx.fillText(b.label, L - 14, cy);
        ctx.textAlign = 'left'; ctx.fillText(fmtPct(b.rate), xx + 18, cy);
      });
      return cv;
    }

    if (kind === 's10') {
      const { cv, ctx, w, h } = mkCanvas(520, 360);
      const dn = M.dayNight;
      const cx = w / 2, cy = h / 2, ro = 136, ri = 86;
      const tot = Math.max(1, dn.total);
      const dAng = dn.total > 0 ? (dn.day / tot) * Math.PI * 2 : Math.PI;
      if (dn.total > 0) {
        ctx.beginPath(); ctx.arc(cx, cy, ro, -Math.PI / 2, -Math.PI / 2 + dAng);
        ctx.arc(cx, cy, ri, -Math.PI / 2 + dAng, -Math.PI / 2, true); ctx.closePath();
        ctx.fillStyle = CREW_DAY; ctx.fill();
        ctx.beginPath(); ctx.arc(cx, cy, ro, -Math.PI / 2 + dAng, Math.PI * 1.5);
        ctx.arc(cx, cy, ri, Math.PI * 1.5, -Math.PI / 2 + dAng, true); ctx.closePath();
        ctx.fillStyle = CREW_NIGHT; ctx.fill();
      } else {
        ctx.beginPath(); ctx.arc(cx, cy, ro, 0, Math.PI * 2); ctx.arc(cx, cy, ri, 0, Math.PI * 2, true);
        ctx.fillStyle = C.stone; ctx.fill();
      }
      ctx.fillStyle = C.ink; ctx.font = fSans(34, true); ctx.textAlign = 'center';
      ctx.fillText(dn.total + '건', cx, cy - 12);
      ctx.fillStyle = C.muted; ctx.font = fSans(17, false);
      ctx.fillText('주 ' + dn.day + ' · 야 ' + dn.night, cx, cy + 24);
      return cv;
    }

    if (kind === 's11') {
      const { cv, ctx, w, h } = mkCanvas(1120, 460);
      const cs = M.crews;
      const L = 72, R = 48, T = 50, B = 44, pw = w - L - R, ph = h - T - B;
      const minV = -32, maxV = 120, span = maxV - minV;
      const xOf = (v) => L + ((v - minV) / span) * pw;
      const zx = xOf(0);
      /* legend — 완료율 막대는 조별 색(1조 #5E6B4A · 2조 #C8872B · 3조 #B65D37 · 4조 #B9837D), 이월률(-)은 공통 위험색 */
      const lgx = w / 2 - 168;
      cs.slice(0, 4).forEach((c, k) => { ctx.fillStyle = crewColor(c.key, k); ctx.fillRect(lgx + k * 20, 14, 14, 12); });
      ctx.fillStyle = C.ink; ctx.font = fSans(15, true); ctx.textAlign = 'left'; ctx.fillText('완료율 (+) 조별 색', lgx + 88, 20);
      ctx.fillStyle = C.terra; ctx.fillRect(w / 2 + 76, 14, 24, 12);
      ctx.fillStyle = C.ink; ctx.fillText('이월률 (-)', w / 2 + 106, 20);
      [-20, 0, 20, 40, 60, 80, 100, 120].forEach((t) => {
        const xx = xOf(t);
        ctx.strokeStyle = t === 0 ? C.ink : '#DFD9CE'; ctx.lineWidth = t === 0 ? 2 : 1;
        ctx.beginPath(); ctx.moveTo(xx, T); ctx.lineTo(xx, T + ph); ctx.stroke();
        ctx.fillStyle = C.muted; ctx.font = fSans(14, false); ctx.textAlign = 'center';
        ctx.fillText(String(t), xx, h - 18);
      });
      ctx.strokeStyle = C.rule; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(L, T + ph); ctx.lineTo(w - R, T + ph); ctx.stroke();
      const slot = ph / Math.max(1, cs.length), bh = Math.min(48, slot * 0.54);
      cs.forEach((c, i) => {
        const cy = T + slot * (i + 0.5);
        const rx = xOf(Math.min(100, c.pct));
        const lx = xOf(-Math.min(30, c.carryRate));
        const cc = crewColor(c.key, i);
        ctx.fillStyle = cc;
        ctx.fillRect(zx, cy - bh / 2, Math.max(0, rx - zx), bh);
        if (c.carryRate > 0) {
          ctx.fillStyle = C.terra;
          ctx.fillRect(lx, cy - bh / 2, Math.max(3, zx - lx), bh);
        }
        ctx.fillStyle = inkAA(cc); ctx.font = fSans(18, true); ctx.textAlign = 'right';
        ctx.fillText(c.key, L - 16, cy);
        ctx.fillStyle = inkAA(cc); ctx.font = fSans(16, true); ctx.textAlign = 'left';
        ctx.fillText('+' + fmtPct(c.pct), rx + 10, cy);
        ctx.fillStyle = c.carryRate > 0 ? C.terra : C.muted; ctx.textAlign = 'right';
        ctx.fillText((c.carryRate > 0 ? '-' : '') + fmtPct(c.carryRate), (c.carryRate > 0 ? lx : zx) - 10, cy);
      });
      return cv;
    }

    if (kind === 's12') {
      const { cv, ctx, w, h } = mkCanvas(1180, 490);
      const ls = M.lines;
      const cw = w / 4, ch = h / 2;
      ls.forEach((l, i) => {
        const col = i % 4, row = Math.floor(i / 4);
        const cx = cw * col + cw / 2, cy = ch * row + ch / 2 + 12;
        const ro = 74, ri = 56;
        const ringCol = ZC.production.c;
        ctx.fillStyle = inkAA(ZC.production.ink); ctx.font = fSans(16, true); ctx.textAlign = 'center';
        ctx.fillText(l.short, cx, cy - ro - 18);
        /* track */
        ctx.beginPath(); ctx.arc(cx, cy, ro, 0, Math.PI * 2); ctx.arc(cx, cy, ri, 0, Math.PI * 2, true);
        ctx.fillStyle = C.stone; ctx.fill();
        /* progress */
        if (l.pct > 0) {
          const ang = (Math.min(100, l.pct) / 100) * Math.PI * 2;
          ctx.beginPath(); ctx.arc(cx, cy, ro, -Math.PI / 2, -Math.PI / 2 + ang);
          ctx.arc(cx, cy, ri, -Math.PI / 2 + ang, -Math.PI / 2, true); ctx.closePath();
          ctx.fillStyle = ringCol; ctx.fill();
        }
        ctx.fillStyle = inkAA(ZC.production.ink);
        ctx.font = fSans(24, true); ctx.fillText(l.pct + '%', cx, cy - 6);
        ctx.fillStyle = C.ink; ctx.font = fSans(14, true);
        ctx.fillText(l.ton > 0 ? fmtN(l.ton) + 't' : l.done + '/' + l.n + '건', cx, cy + 20);
      });
      return cv;
    }

    if (kind === 's14') {
      const { cv, ctx, w, h } = mkCanvas(540, 440);
      const t = M.tbm;
      const cx = w / 2, cy = h / 2, ro = 166, ri = 122;
      ctx.beginPath(); ctx.arc(cx, cy, ro, 0, Math.PI * 2); ctx.arc(cx, cy, ri, 0, Math.PI * 2, true);
      ctx.fillStyle = t.total > 0 ? C.terra2 : C.stone; ctx.fill();
      if (t.pct > 0) {
        const ang = (Math.min(100, t.pct) / 100) * Math.PI * 2;
        ctx.beginPath(); ctx.arc(cx, cy, ro, -Math.PI / 2, -Math.PI / 2 + ang);
        ctx.arc(cx, cy, ri, -Math.PI / 2 + ang, -Math.PI / 2, true); ctx.closePath();
        ctx.fillStyle = C.sage; ctx.fill();
      }
      ctx.fillStyle = C.olive; ctx.font = fSans(42, true); ctx.textAlign = 'center';
      ctx.fillText(fmtPct(t.pct), cx, cy - 16);
      ctx.fillStyle = C.muted; ctx.font = fSans(18, false);
      ctx.fillText('완료 ' + t.signed + ' / ' + t.total, cx, cy + 26);
      return cv;
    }

    if (kind === 's17') {
      const { cv, ctx, w, h } = mkCanvas(1180, 490);
      const zs = M.zones.slice(0, 6);
      const gap = 22, cw = (w - gap * 2) / 3, ch = (h - gap) / 2;
      /* 구역별 2안 DOPELY 뮤트 10색(선·배경·채움) — 출고 D99B66 · 입고 78A3C4 · 포장 CBD0C9(선 9AA098) · 생산 D399A9 · 환경 7FA08A · 피치 9E785D */
      const cols = {
        outbound:    ['#D99B66', '#F6E6D9', 'rgba(217,155,102,0.20)'],
        inbound:     ['#78A3C4', '#DDE8F0', 'rgba(120,163,196,0.20)'],
        packaging:   ['#9AA098', '#EDEFEA', 'rgba(203,208,201,0.55)'],
        production:  ['#D399A9', '#F4E6EA', 'rgba(211,153,169,0.20)'],
        environment: ['#7FA08A', '#DFE7E2', 'rgba(127,160,138,0.20)'],
        pitch:       ['#9E785D', '#E7DDD6', 'rgba(158,120,93,0.20)'],
      };
      const palFallback = [C.olive, '#E4E2D8', 'rgba(74,86,53,0.18)'];
      const lblFirst = M.daily.length ? M.daily[0].label : '';
      const lblMid = M.daily.length ? M.daily[Math.floor(M.daily.length / 2)].label : '';
      const lblLast = M.daily.length ? M.daily[M.daily.length - 1].label : '';
      zs.forEach((z, i) => {
        const col = i % 3, row = Math.floor(i / 3);
        const ox = col * (cw + gap), oy = row * (ch + gap);
        const pal = cols[z.key] || palFallback;
        ctx.fillStyle = inkAA(pal[0]); ctx.font = fSans(16, true); ctx.textAlign = 'left'; /* 글자색만 AA 보정 — 스파크라인 선·점 stroke(pal[0])은 기존 색 유지 */
        const suffix = z.key === 'environment' ? '(점검)' : '(' + fmtN(z.ton) + 't)';
        ctx.fillText(z.label + '  ·  ' + fmtPct(z.pct) + '  ' + suffix, ox + 2, oy + 14);
        const bx = ox, by = oy + 30, bw = cw, bh = ch - 56;
        ctx.fillStyle = pal[1]; ctx.fillRect(bx, by, bw, bh);
        const sp = z.spark && z.spark.length ? z.spark : [0, 0];
        const mx = Math.max(1, ...sp) * 1.25;
        const xAt = (k) => bx + 14 + (sp.length === 1 ? (bw - 28) / 2 : ((bw - 28) * k) / (sp.length - 1));
        const yAt = (v) => by + bh - 10 - (v / mx) * (bh - 26);
        ctx.fillStyle = pal[2];
        ctx.beginPath(); ctx.moveTo(xAt(0), by + bh);
        sp.forEach((v, k) => ctx.lineTo(xAt(k), yAt(v)));
        ctx.lineTo(xAt(sp.length - 1), by + bh); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = pal[0]; ctx.lineWidth = 2.6;
        ctx.beginPath(); sp.forEach((v, k) => (k === 0 ? ctx.moveTo(xAt(k), yAt(v)) : ctx.lineTo(xAt(k), yAt(v)))); ctx.stroke();
        sp.forEach((v, k) => {
          ctx.fillStyle = C.bg; ctx.strokeStyle = pal[0]; ctx.lineWidth = 2.4;
          ctx.beginPath(); ctx.arc(xAt(k), yAt(v), 4.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        });
        ctx.strokeStyle = C.rule; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(bx, by + bh); ctx.lineTo(bx + bw, by + bh); ctx.stroke();
        ctx.fillStyle = C.muted; ctx.font = fSans(12, false);
        ctx.textAlign = 'left'; ctx.fillText(lblFirst, bx + 4, by + bh + 15);
        ctx.textAlign = 'center'; ctx.fillText(lblMid, bx + bw / 2, by + bh + 15);
        ctx.textAlign = 'right'; ctx.fillText(lblLast, bx + bw - 4, by + bh + 15);
      });
      return cv;
    }

    /* s19: 6-zone achievement bars */
    const { cv, ctx, w, h } = mkCanvas(1120, 165);
    const zs = M.zones.slice(0, 6);
    const base = h - 34, topY = 30, ph = base - topY;
    ctx.strokeStyle = C.rule; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(10, base); ctx.lineTo(w - 10, base); ctx.stroke();
    const slot = (w - 40) / Math.max(1, zs.length), bw = 82;
    zs.forEach((z, i) => {
      const cx = 20 + slot * (i + 0.5);
      const bh = Math.max(z.pct > 0 ? 6 : 0, (Math.min(100, z.pct) / 100) * ph);
      const zst = zoneSty(z.key, z.label);
      ctx.fillStyle = zst ? zst.c : C.olive;
      ctx.fillRect(cx - bw / 2, base - bh, bw, bh);
      if (zst && zst.edge) { ctx.strokeStyle = zst.edge; ctx.lineWidth = 1.8; ctx.strokeRect(cx - bw / 2 + 0.9, base - bh + 0.9, bw - 1.8, bh - 1.8); }
      ctx.fillStyle = C.ink; ctx.font = fSans(16, true); ctx.textAlign = 'center';
      ctx.fillText(fmtPct(z.pct), cx, base - bh - 14);
      ctx.fillStyle = zst ? inkAA(zst.ink) : C.ink; ctx.font = fSans(15, false);
      ctx.fillText(z.label.replace('(A~H)', ''), cx, h - 14);
    });
    return cv;
  }

  function chartDataUrl(kind, M) {
    try {
      return drawChartToCanvas(kind, M).toDataURL('image/png');
    } catch (_) {
      return '';
    }
  }
  function canvasToJpegU8(cv) {
    const b64 = cv.toDataURL('image/jpeg', 0.9).split(',')[1] || '';
    const bin = atob(b64), u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return u8;
  }
  function loadCoverJpegU8() {
    return new Promise((res) => {
      let done = false;
      const fin = (v) => { if (!done) { done = true; res(v); } };
      try {
        const img = new Image();
        const tm = setTimeout(() => fin(null), 4000);
        img.onload = () => {
          clearTimeout(tm);
          try {
            const cv = document.createElement('canvas');
            cv.width = Math.min(885, img.naturalWidth || 885);
            cv.height = Math.min(1200, img.naturalHeight || 1200);
            cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
            fin(canvasToJpegU8(cv));
          } catch (_) { fin(null); }
        };
        img.onerror = () => { clearTimeout(tm); fin(null); };
        img.src = COVER_SRC;
      } catch (_) { fin(null); }
    });
  }

  /* ── S16 이슈 분포 막대 조각 — 모달(HTML %)과 PPTX(EMU)가 같은 분모·같은 조각 폭·같은 색을 쓰도록 한 곳에서 계산 ──
     상태 3분류: 미확인(특이사항) / 미완료(긴급 작업) / 확인·완료 — 합계 = total(전체 건수).
     조각 폭은 정수 %(최대 나머지 배분)로 합계 100을 보장하고, PPTX 막대 폭(10752000 EMU)은 100으로 나누어떨어져
     같은 %가 그대로 EMU로 떨어진다(1% = 107520 EMU). 0건이면 pct 0·counts 0을 돌려주고 호출부에서 회색 막대를 그린다. */
  function issueBarSegs(iss) {
    const total = Math.max(0, Math.floor(Number(iss && iss.total) || 0));
    const un = Math.max(0, Math.min(total, Math.floor(Number(iss && iss.unacked) || 0)));
    const pend = Math.max(0, Math.min(total - un, Math.floor(Number(iss && iss.pending) || 0)));
    const done = Math.max(0, total - un - pend);
    const counts = [un, pend, done];
    if (total <= 0) return { total: 0, counts: [0, 0, 0], pct: [0, 0, 0] };
    const raw = counts.map((n) => (n / total) * 100);
    const pct = raw.map((v) => Math.floor(v));
    let rem = 100 - pct.reduce((a, b) => a + b, 0);
    const order = raw.map((v, i) => ({ i: i, frac: v - Math.floor(v) }))
      .filter((o) => counts[o.i] > 0)
      .sort((a, b) => (b.frac - a.frac) || (a.i - b.i));
    for (let k = 0; rem > 0 && k < order.length; k++) { pct[order[k].i] += 1; rem -= 1; }
    return { total: total, counts: counts, pct: pct };
  }

  /* ── 4. 19장 에디토리얼 모달 HTML 렌더러 ────────────────────────────────── */
  function edHead(sec, ym, kicker, title, enSub) {
    return (
      '<div class="ed-top"><span>' + esc(sec) + '</span><span>' + esc(ym) + '</span></div>' +
      '<div class="ed-head">' +
        '<div><div class="ed-kicker">' + esc(kicker) + '</div><h3 class="ed-h2">' + esc(title) + '</h3></div>' +
        '<div class="ed-ensub">' + esc(enSub) + '</div>' +
      '</div>'
    );
  }
  function edFoot(note, num) {
    return '<div class="ed-foot"><span>' + esc(note) + '</span><b>' + String(num).padStart(2, '0') + ' / 19</b></div>';
  }
  function edSheet(num, inner, extraCls) {
    return '<section class="jpr-sheet ed-sheet' + (extraCls ? ' ' + extraCls : '') + '" data-pf-n="' + num + '" id="pfSheet' + num + '">' + inner + '</section>';
  }

  function renderEditorialHtml(M) {
    const cImg = (k, alt) => '<img class="ed-chart-img" src="' + chartDataUrl(k, M) + '" alt="' + esc(alt) + '">';

    /* 01 Cover */
    const s01 = edSheet(1,
      '<div class="ed-top"><span>POSCO-M  /  JISU OPERATIONS</span><span>' + esc(M.issueTag) + '</span></div>' +
      '<div class="ed-cov-grid">' +
        '<div class="ed-cov-left">' +
          '<div class="ed-cov-brand">POSCO-M</div>' +
          '<h2 class="ed-cov-serif">' + esc(M.enTitle1) + '<br>' + esc(M.enTitle2) + '</h2>' +
          '<div class="ed-cov-cats">OUTBOUND  /  INBOUND  /  PRODUCTION  /  SAFETY</div>' +
          '<div class="ed-cov-kr">' + esc(M.krTitle) + '</div>' +
          '<p class="ed-cov-desc">데이터 기반 18시 자동 마감으로 기록한<br>한 ' + (M.mode === 'week' ? '주간' : '달간') + '의 현장 물량·출하·품질·안전 리포트.</p>' +
          '<div class="ed-cov-nav"><span>01 실적 요약</span><span>02 물량·구역</span><span>03 교대·생산</span><span>04 안전·액션</span></div>' +
        '</div>' +
        '<div class="ed-cov-art"><img src="' + COVER_SRC + '" alt="에디토리얼 표지 아트워크"></div>' +
      '</div>' +
      edFoot(M.periodCover, 1),
      'is-cover'
    );

    /* 02 Executive Snapshot */
    const s02 = edSheet(2,
      edHead('01 / EXECUTIVE SUMMARY', M.ymTag, 'WEEKLY OVERVIEW', M.mode === 'week' ? '금주 운영 요약' : '금월 운영 요약', 'Executive Snapshot') +
      '<div class="ed-sub-meta"><span>현장 운영 실적 및 고객사 출하·품질 ' + esc(M.modeKr) + ' 경영보고서</span><b>' + esc(M.periodLabel) + '  |  POSCO-M 지수 운영팀</b></div>' +
      '<div class="ed-chart-box">' + cImg('s02', '운영 요약 차트') + '</div>' +
      '<div class="ed-pill3">' +
        '<div class="ed-pill zone" style="background:' + ZC.outbound.base + ';color:' + ZC.outbound.fg + '"><span>출고</span><b>' + fmtN(M.kpi.out) + 't</b></div>' +
        '<div class="ed-pill zone" style="background:' + ZC.inbound.base + ';color:' + ZC.inbound.fg + '"><span>입고</span><b>' + fmtN(M.kpi.inT) + 't</b></div>' +
        '<div class="ed-pill zone other"><span><i class="ed-cdot" style="background:' + ZC.production.c + '"></i><i class="ed-cdot" style="background:' + ZC.packaging.c + ';box-shadow:inset 0 0 0 1px ' + ZC.packaging.edge + '"></i><i class="ed-cdot" style="background:' + ZC.pitch.c + '"></i>생산·포장·피치</span><b>' + fmtN(M.kpi.other) + 't</b></div>' +
      '</div>' +
      edFoot('달성률 ' + fmtPct(M.kpi.pct) + '  ·  이월 ' + M.kpi.carry + '건  ·  ' + M.footNote, 2)
    );

    /* 03 Performance Overview */
    const s03 = edSheet(3,
      edHead('01 / EXECUTIVE SUMMARY', M.ymTag, 'SUMMARY', '실적 하이라이트', 'Performance Overview') +
      '<div class="ed-kpi4">' +
        '<div class="ed-kcard sage"><div class="ed-klbl">평균 목표 달성률</div><div class="ed-kval">' + fmtPct(M.kpi.pct) + '</div><div class="ed-ksub">' + esc(M.kpi.pctDeltaText) + '</div></div>' +
        '<div class="ed-kcard"><div class="ed-klbl">' + esc(M.modeKr) + ' 출·입고 물량</div><div class="ed-kval">' + fmtN(M.kpi.flow) + 't</div><div class="ed-ksub">출고 ' + fmtN(M.kpi.out) + ' · 입고 ' + fmtN(M.kpi.inT) + '</div></div>' +
        '<div class="ed-kcard"><div class="ed-klbl">' + esc(M.modeKr) + ' 총 처리 물량</div><div class="ed-kval">' + fmtN(M.kpi.total) + 't</div><div class="ed-ksub">기타 공정 ' + fmtN(M.kpi.other) + 't 포함</div></div>' +
        '<div class="ed-kcard terra"><div class="ed-klbl">이월 · 인계 건수</div><div class="ed-kval">' + M.kpi.carry + '건</div><div class="ed-ksub">완료 ' + M.kpi.done + ' / 등록 ' + M.kpi.work + '</div></div>' +
      '</div>' +
      '<div class="ed-split2">' +
        '<div class="ed-panel">' +
          '<div class="ed-gauge-hd"><span>목표 달성률 게이지  ·  <b>' + esc(M.kpi.pctGrade) + '</b></span><b>' + fmtPct(M.kpi.pct) + '</b></div>' +
          '<div class="ed-bar-trk"><i style="width:' + Math.min(100, M.kpi.pct) + '%;background:' + (M.kpi.pct >= 95 ? C.olive : (M.kpi.pct >= 80 ? C.sage : C.terra2)) + '"></i></div>' +
          cImg('s03', '핵심 지표 막대') +
        '</div>' +
        '<div class="ed-panel">' +
          '<div class="ed-ptitle">핵심 포인트 (3줄 요약)</div>' +
          '<div class="ed-pt-list">' +
            M.highlights.map((h) => { const tc = tagColor(h.tag); return '<div class="ed-pt"><span class="ed-pt-n">' + esc(h.n) + '</span><span class="ed-pt-tag" style="background:' + tc.bg + ';color:' + tc.fg + '">' + esc(h.tag) + '</span><span class="ed-pt-txt">' + esc(h.text) + '</span></div>'; }).join('') +
          '</div>' +
        '</div>' +
      '</div>' +
      edFoot(M.footNote, 3)
    );

    /* 04 Daily Flow Curve */
    const peakD = M.daily.reduce((a, b) => (b.total > (a ? a.total : -1) ? b : a), null) || { label: '-', total: 0 };
    const s04 = edSheet(4,
      edHead('01 / VOLUME TREND', M.ymTag, 'VOLUME TREND', '일자별 물량 추이', 'Daily Flow Curve') +
      '<div class="ed-split-64">' +
        '<div class="ed-chart-box">' + cImg('s04', '일자별 물량 추이') + '</div>' +
        '<div class="ed-col-stack">' +
          '<table class="ed-tbl"><thead><tr><th>일자</th><th class="r">총 처리량</th></tr></thead><tbody>' +
            M.daily.slice(-5).map((p) => '<tr' + (p.total === peakD.total && peakD.total > 0 ? ' class="hi"' : '') + '><td>' + esc(p.label + (p.dow ? ' (' + p.dow + ')' : '') + (p.total === peakD.total && peakD.total > 0 ? ' 피크' : '')) + '</td><td class="r"><b>' + fmtN(p.total) + 't</b></td></tr>').join('') +
          '</tbody></table>' +
          '<div class="ed-mini2">' +
            '<div class="ed-kcard terra"><div class="ed-klbl">최고 피크</div><div class="ed-kval sm">' + fmtN(peakD.total) + 't</div><div class="ed-ksub">' + esc(peakD.label) + ' 집중</div></div>' +
            '<div class="ed-kcard sage"><div class="ed-klbl">' + (M.mode === 'week' ? '전주 대비' : '전월 대비') + '</div><div class="ed-kval sm">' + (M.kpi.totalDeltaPct != null ? signFmt(M.kpi.totalDeltaPct, '%') : '신규') + '</div><div class="ed-ksub">출고 ' + M.kpi.outShare + '%</div></div>' +
          '</div>' +
        '</div>' +
      '</div>' +
      edFoot(M.footNote, 4)
    );

    /* 05 Shipment Matrix */
    const s05 = edSheet(5,
      edHead('02 / SHIPMENT MATRIX', M.ymTag, 'CALENDAR', '출하·물량 매트릭스', '7-Day Strip & Pareto') +
      '<div class="ed-strip7">' +
        M.strip7.map((c) => '<div class="ed-daycell' + (c.hi ? ' hi' : '') + '"><span>' + esc(c.day) + '</span><b>' + esc(c.val) + '</b></div>').join('') +
      '</div>' +
      '<div class="ed-split-55">' +
        '<table class="ed-tbl"><thead><tr><th>구역 · 품목</th><th class="r">합계</th><th>상태</th><th class="r">비중</th></tr></thead><tbody>' +
          (M.pareto.length
            ? M.pareto.map((p) => { const pz = p.kind === 'in' ? ZC.inbound : ZC.outbound; const pm = /^\[(출고|입고)\]\s*(.*)$/.exec(String(p.name || '')); return '<tr' + (p.hi ? ' class="hi"' : '') + '><td>' + (pm ? '<span class="ed-itag" style="background:' + pz.base + ';color:' + pz.fg + '">' + esc(pm[1]) + '</span> ' + esc(pm[2]) : esc(p.name)) + '</td><td class="r"><b>' + fmtN(p.ton) + 't</b></td><td>' + esc(p.status) + '</td><td class="r"><b style="color:' + inkAA(pz.ink) + '">' + fmtPct(p.share) + '</b></td></tr>'; }).join('')
            : '<tr><td colspan="4" class="c">기간 내 출·입고 품목 기록이 없습니다.</td></tr>') +
        '</tbody></table>' +
        '<div class="ed-chart-box">' + cImg('s05', '상위 품목 파레토') + '</div>' +
      '</div>' +
      edFoot(M.footNote, 5)
    );

    /* 06 Zone Performance */
    const s06 = edSheet(6,
      edHead('02 / ZONE PERFORMANCE', M.ymTag, 'ZONES', '구역별 목표 달성률 및 물량 비중', 'vs 95% Target') +
      '<div class="ed-split-55">' +
        '<div class="ed-chart-box">' + cImg('s06', '목표 95% 기준 편차') + '</div>' +
        '<div class="ed-panel">' +
          '<div class="ed-ptitle">전체 처리 물량 비중 (' + fmtN(M.kpi.total) + ' TON 기준)</div>' +
          '<div class="ed-zshare-list">' +
            M.zones.map((z) => {
              const zst = zoneSty(z.key, z.label);
              const zc = zst ? zst.c : C.olive, zi = zst ? inkAA(zst.ink) : C.olive;
              const zd = zst ? '<i class="ed-zdot" style="background:' + zc + (zst.edge ? ';box-shadow:inset 0 0 0 1px ' + zst.edge : '') + '"></i>' : '';
              return '<div class="ed-zrow"><b>' + zd + esc(z.label.replace('(A~H)', '')) + '</b><span>' + (z.key === 'environment' ? '상시' : fmtN(z.ton) + 't') + '</span><em style="color:' + zi + '">' + (z.key === 'environment' ? '점검' : fmtPct(z.share)) + '</em></div>';
            }).join('') +
          '</div>' +
        '</div>' +
      '</div>' +
      edFoot(M.footNote, 6)
    );

    /* 07 Volume Stack */
    const s07 = edSheet(7,
      edHead('02 / VOLUME STACK', M.ymTag, 'VOLUME STACK', '주차별 구역별 누적 물량 추이', 'Cumulative Breakdown') +
      '<div class="ed-split-64">' +
        '<div class="ed-chart-box">' + cImg('s07', '주차별 누적 물량') + '</div>' +
        '<div class="ed-col-stack">' +
          '<table class="ed-tbl"><thead><tr><th>주차</th><th class="r">출고</th><th class="r">입고</th><th class="r">합계</th></tr></thead><tbody>' +
            M.weeks.map((w, i) => '<tr' + (i === M.weeks.length - 1 ? ' class="hi"' : '') + '><td>' + esc(w.label) + '</td><td class="r">' + fmtN(w.out) + '</td><td class="r">' + fmtN(w.inT) + '</td><td class="r"><b>' + fmtN(w.total) + '</b></td></tr>').join('') +
          '</tbody></table>' +
          '<div class="ed-kcard sage"><div class="ed-klbl">1주차 → 최근 주차 증감</div><div class="ed-kval sm">' + (M.weekDeltaPct != null ? signFmt(M.weekDeltaPct, '%') : '비교 없음') + '</div><div class="ed-ksub">' + esc(M.weekDeltaNote) + '</div></div>' +
        '</div>' +
      '</div>' +
      edFoot(M.footNote, 7)
    );

    /* 08 Outbound & Carry Slope */
    const s08 = edSheet(8,
      edHead('03 / OUTBOUND & CARRY', M.ymTag, 'COMPARISON', '출고 물량 및 이월 건수 전주 비교', 'Week-over-Week Slope') +
      '<div class="ed-chart-box">' + cImg('s08', '출고·이월 전주 비교') + '</div>' +
      '<div class="ed-notes2">' +
        '<div class="ed-note sage">' + esc(M.slope.note1) + '</div>' +
        '<div class="ed-note terra">' + esc(M.slope.note2) + '</div>' +
      '</div>' +
      edFoot(M.footNote, 8)
    );

    /* 09 Risk & Carryover */
    const s09 = edSheet(9,
      edHead('03 / RISK & CARRYOVER', M.ymTag, 'RISK TRACK', '이월·지연 리스크 및 미완료 추적', 'Bottleneck Dot Plot') +
      '<div class="ed-split-55">' +
        '<div class="ed-panel">' +
          '<div class="ed-ptitle">반복 이월 TOP 3 (2회 이상 미완료)</div>' +
          (M.repeatTop3.length
            ? M.repeatTop3.map((r) => '<div class="ed-risk-item"><span class="ed-pt-n terra">' + esc(r.no) + '</span><div class="ed-risk-mid"><b>' + esc(r.zone) + '</b><span>' + esc(r.text) + '</span></div><em>' + esc(r.meta) + '</em></div>').join('')
            : '<div class="ed-empty">기간 내 2회 이상 반복 이월된 미완료 작업이 없습니다.</div>') +
        '</div>' +
        '<div class="ed-chart-box">' + cImg('s09', '만성 병목 구역 도트 플롯') + '</div>' +
      '</div>' +
      edFoot(M.footNote, 9)
    );

    /* 10 Shift Balance */
    const dnTot = Math.max(1, M.dayNight.total);
    const s10 = edSheet(10,
      edHead('03 / SHIFT BALANCE', M.ymTag, 'SHIFT ROSTER', '4조 2교대 운영 밸런스', 'Crew & Shift Ratio') +
      '<div class="ed-split-64">' +
        '<div class="ed-crew4">' +
          M.crews.map((c, ci) => {
            const cc = crewColor(c.key, ci);
            /* 2027-01-02 수뽕 님 #77216 — 카드 왼쪽 컬러 띠 제거, 1px 전체 테두리만 유지 (점·진행률 바 색은 그대로) */
            return '<div class="ed-crew-card">' +
              '<div class="ed-crew-top"><b><i class="ed-cdot" style="background:' + cc + '"></i>' + esc(c.key) + '</b><em style="color:' + inkAA(cc) + '">' + fmtPct(c.pct) + '</em></div>' +
              '<div class="ed-crew-sub">등록 ' + c.n + ' · 완료 ' + c.done + ' · 이월 ' + c.carry + '</div>' +
              '<div class="ed-bar-trk"><i style="width:' + Math.min(100, c.pct) + '%;background:' + cc + '"></i></div>' +
            '</div>';
          }).join('') +
        '</div>' +
        '<div class="ed-panel center">' +
          '<div class="ed-ptitle">주·야간 교대 비중</div>' +
          cImg('s10', '주야간 교대 비중 도넛') +
          '<div class="ed-dn-legend"><span style="color:' + inkAA(CREW_DAY) + '"><i style="background:' + CREW_DAY + '"></i>주간 ' + r1((M.dayNight.day / dnTot) * 100) + '% (' + M.dayNight.day + '건)</span><span style="color:' + inkAA(CREW_NIGHT) + '"><i style="background:' + CREW_NIGHT + '"></i>야간 ' + r1((M.dayNight.night / dnTot) * 100) + '% (' + M.dayNight.night + '건)</span></div>' +
        '</div>' +
      '</div>' +
      edFoot(M.footNote, 10)
    );

    /* 11 Mirrored Crew Balance */
    const s11 = edSheet(11,
      edHead('04 / CREW BALANCE', M.ymTag, 'CREW BALANCE', '완료율(+) · 이월률(-) 균형', 'Mirrored Comparison') +
      '<div class="ed-chart-box">' + cImg('s11', '완료율 이월률 양방향 균형') + '</div>' +
      edFoot(M.footNote, 11)
    );

    /* 12 Production 8 Lines */
    const s12 = edSheet(12,
      edHead('04 / PRODUCTION LINES', M.ymTag, 'PRODUCTION', '생산 A~H 8개 라인 가동 현황', 'Eight Line Rings') +
      '<div class="ed-chart-box">' + cImg('s12', '생산 8개 라인 링') + '</div>' +
      edFoot(M.footNote, 12)
    );

    /* 13 Zone Summary Master Table */
    const s13 = edSheet(13,
      edHead('04 / ZONE SUMMARY', M.ymTag, 'MASTER TABLE', '6대 핵심 구역 실적 총괄표', 'Zone & Owner Log') +
      '<div class="ed-kpi3">' +
        '<div class="ed-kcard"><div class="ed-klbl">총 등록 건수</div><div class="ed-kval sm">' + M.kpi.work + '건</div><div class="ed-ksub">전 구역 집계</div></div>' +
        '<div class="ed-kcard sage"><div class="ed-klbl">총 완료 건수</div><div class="ed-kval sm">' + M.kpi.done + '건</div><div class="ed-ksub">완료율 ' + fmtPct(M.kpi.pct) + '</div></div>' +
        '<div class="ed-kcard terra"><div class="ed-klbl">미완료 이월</div><div class="ed-kval sm">' + M.kpi.carry + '건</div><div class="ed-ksub">미완료 잔여 인계</div></div>' +
      '</div>' +
      '<div class="ed-tbl-wrap" style="margin-top:12px;"><table class="ed-tbl"><thead><tr><th>구역</th><th class="r">등록</th><th class="r">완료</th><th class="r">이월</th><th class="r">물량(TON)</th><th class="r">목표 달성률</th><th>최근 작성자</th></tr></thead><tbody>' +
        M.zones.map((z) =>
          (() => { const zst = zoneSty(z.key, z.label); const zc = zst ? zst.c : C.olive; const zd = zst ? '<i class="ed-zdot" style="background:' + zc + (zst.edge ? ';box-shadow:inset 0 0 0 1px ' + zst.edge : '') + '"></i>' : ''; return '<tr><td><b>' + zd + esc(z.label) + '</b></td><td class="r">' + z.n + '</td><td class="r">' + z.done + '</td><td class="r">' + z.carry + '</td><td class="r">' + (z.key === 'environment' ? '–' : fmtN(z.ton)) + '</td><td class="r"><b>' + fmtPct(z.pct) + '</b></td><td>' + esc(z.owner) + '</td></tr>'; })()
        ).join('') +
      '</tbody></table></div>' +
      edFoot(M.footNote, 13)
    );

    /* 14 TBM Sign-off */
    const s14 = edSheet(14,
      edHead('05 / TBM SIGN-OFF', M.ymTag, 'TBM SIGN-OFF', 'TBM 전자서명 이행률', 'Compliance Ring') +
      '<div class="ed-split-46">' +
        '<div class="ed-chart-box">' + cImg('s14', 'TBM 전자서명 도넛') + '</div>' +
        '<div class="ed-panel">' +
          '<div class="ed-note terra" style="margin-bottom:14px;">' + esc(M.tbm.missingNote) + '</div>' +
          '<div class="ed-ptitle">조별 전자서명 이행률 (%)</div>' +
          '<div class="ed-tbm-list">' +
            (M.tbm.crews.length
              ? M.tbm.crews.map((c, ci) => {
                  const cc = crewColor(c.key, ci);
                  return '<div class="ed-tbm-row"><div class="ed-tbm-hd"><span style="color:' + inkAA(cc) + '">' + esc(c.key) + ' (' + c.signed + '/' + c.total + ')</span><b style="color:' + inkAA(cc) + '">' + fmtPct(c.pct) + '</b></div><div class="ed-bar-trk"><i style="width:' + Math.min(100, c.pct) + '%;background:' + cc + '"></i></div></div>';
                }).join('')
              : '<div class="ed-empty">기간 내 TBM 서명 집계 기록이 없습니다.</div>') +
          '</div>' +
        '</div>' +
      '</div>' +
      edFoot(M.footNote, 14)
    );

    /* 15 Environment Segmented Status */
    const s15 = edSheet(15,
      edHead('05 / ENVIRONMENT', M.ymTag, 'ENVIRONMENT', '환경·청소 호기별 설비 완료율', 'Segmented Status') +
      '<div class="ed-env-grid">' +
        M.envUnits.map((u) => {
          let segs = '';
          for (let i = 0; i < u.total; i++) {
            const cls = i < u.done ? 'done' : (i < u.done + u.work ? 'work' : 'rest');
            segs += '<i class="' + cls + '"></i>';
          }
          return (
            '<div class="ed-env-card">' +
              '<div class="ed-env-hd"><b>' + esc(u.label) + '</b><em>' + u.pct + '%</em></div>' +
              '<div class="ed-segs">' + segs + '</div>' +
              '<div class="ed-env-sub">완료 설비 ' + u.done + ' / ' + u.total + '</div>' +
            '</div>'
          );
        }).join('') +
      '</div>' +
      edFoot(M.footNote, 15)
    );

    /* 16 Issues & Memo — 모달·PPTX 공용 issueBarSegs()로 분모·조각 폭·색을 일치시킨다 */
    const iss16 = issueBarSegs(M.issues);
    const iss16More = Math.max(0, (M.issues.total || 0) - M.issues.rows.length);
    const iss16Cols = [ZC.memo.c, ZC.urgent.c, C.olive]; /* 미확인(특이사항) #9B8AAE · 미완료(긴급) #CC7368 · 확인·완료 */
    const iss16Names = ['미확인 (특이사항)', '미완료 (긴급 작업)', '확인·완료'];
    const iss16Keys = ['unacked', 'pending', 'done'];
    const s16 = edSheet(16,
      edHead('05 / ISSUES & MEMO', M.ymTag, 'ISSUES', '특이사항·긴급 이슈 모아보기', 'Severity Breakdown') +
      '<div class="ed-panel" style="margin-bottom:14px;">' +
        '<div class="ed-ptitle">이슈 처리 상태 분포 (총 ' + iss16.total + '건 · 미확인 ' + iss16.counts[0] + '건 · 미완료 ' + iss16.counts[1] + '건 · 확인·완료 ' + iss16.counts[2] + '건)</div>' +
        '<div class="ed-iss-bar">' +
          (iss16.total > 0
            ? iss16.pct.map((p, i) => (p > 0 ? '<i data-iss-seg="' + iss16Keys[i] + '" style="width:' + p + '%;background:' + iss16Cols[i] + '"></i>' : '')).join('')
            : '<i style="width:100%;background:' + C.stone + '"></i>') +
        '</div>' +
        '<div class="ed-iss-legend">' +
          iss16.counts.map((n, i) => '<span data-iss-lg="' + iss16Keys[i] + '"><i style="background:' + iss16Cols[i] + '"></i>' + esc(iss16Names[i]) + ' ' + n + '건</span>').join('') +
        '</div>' +
      '</div>' +
      '<div class="ed-tbl-wrap"><table class="ed-tbl"><thead><tr><th>구분</th><th>구역</th><th>이슈 내용</th><th>상태</th></tr></thead><tbody>' +
        (M.issues.rows.length
          ? M.issues.rows.map((r) => { const kk = r.kind === '긴급' ? 'urgent' : (r.kind === '환경' ? 'environment' : 'memo'); const zst = zoneSty('', r.zone); const zd = zst ? '<i class="ed-zdot" style="background:' + zst.c + (zst.edge ? ';box-shadow:inset 0 0 0 1px ' + zst.edge : '') + '"></i>' : ''; return '<tr><td><span class="ed-tag k-' + kk + '">' + esc(r.kind) + '</span></td><td><b>' + zd + esc(r.zone) + '</b></td><td>' + esc(r.text) + '</td><td>' + esc(r.state) + '</td></tr>'; }).join('')
          : '<tr><td colspan="4" class="c">기간 내 등록된 특이사항·긴급 이슈가 없습니다. (0건)</td></tr>') +
      '</tbody></table></div>' +
      (iss16More > 0 ? '<div class="ed-iss-more">표에는 최근 ' + M.issues.rows.length + '건만 표시 · 외 ' + iss16More + '건 (전체 ' + iss16.total + '건)</div>' : '') +
      edFoot(M.footNote, 16)
    );

    /* 17 Zone Trend Grid (Six Sparklines) */
    const s17 = edSheet(17,
      edHead('06 / ZONE TREND GRID', M.ymTag, 'ZONE TRENDS', '구역별 추세 스몰 멀티플즈', 'Six Sparkline Matrix') +
      '<div class="ed-chart-box">' + cImg('s17', '구역별 추세 스파크라인') + '</div>' +
      edFoot(M.isSample ? '사진 갤러리를 구역별 일자 추이 스몰 멀티플즈 차트로 대체 (샘플 데이터)' : M.footNote, 17)
    );

    /* 18 Next Schedule & Action */
    const s18 = edSheet(18,
      edHead('06 / NEXT SCHEDULE & ACTION', M.ymTag, 'NEXT ACTION', '차기 스케줄 및 중점 액션 플랜', 'Roadmap & Priorities') +
      '<div class="ed-split-46">' +
        '<div class="ed-sched-list">' +
          M.schedules.map((sc) => { const sst = zoneSty('', sc.date); return '<div class="ed-sched-card"><span style="color:' + (sst ? inkAA(sst.ink) : C.terra) + '">' + esc(sc.date) + '</span><b>' + esc(sc.text) + '</b></div>'; }).join('') +
        '</div>' +
        '<div class="ed-act-list">' +
          M.actions.map((a, i) =>
            '<div class="ed-act-card p' + (i + 1) + '">' +
              '<div class="ed-act-p">' + esc(a.p) + '</div>' +
              '<b>' + esc(a.title) + '</b>' +
              '<span>' + esc(a.sub) + '</span>' +
              '<div class="ed-act-bar"><em>목표 강도 ' + a.pct + '%</em><div class="ed-bar-trk"><i style="width:' + a.pct + '%;background:' + (i === 0 ? C.terra : (i === 1 ? C.ochre : C.olive)) + '"></i></div></div>' +
            '</div>'
          ).join('') +
        '</div>' +
      '</div>' +
      edFoot(M.footNote, 18)
    );

    /* 19 Closing + Manual Finance + 6-Zone Bars */
    const s19 = edSheet(19,
      edHead('CLOSING', M.ymTag, 'CLOSING', 'Executive Takeaway', 'POSCO-M / JISU Smart Operations') +
      '<div class="ed-kpi3">' +
        '<div class="ed-kcard sage"><div class="ed-klbl">평균 달성률</div><div class="ed-kval sm">' + fmtPct(M.kpi.pct) + '</div><div class="ed-ksub">' + esc(M.kpi.pctDeltaText) + '</div></div>' +
        '<div class="ed-kcard"><div class="ed-klbl">출·입고 물량</div><div class="ed-kval sm">' + fmtN(M.kpi.flow) + 't</div><div class="ed-ksub">출고 ' + fmtN(M.kpi.out) + ' · 입고 ' + fmtN(M.kpi.inT) + '</div></div>' +
        '<div class="ed-kcard terra"><div class="ed-klbl">미완료 이월</div><div class="ed-kval sm">' + M.kpi.carry + '건</div><div class="ed-ksub">' + esc(M.kpi.carryDeltaText) + '</div></div>' +
      '</div>' +
      '<div class="ed-fin3">' +
        M.finance.map((f) => { const finNote = String(f.value).length > 12; return '<div class="ed-fin-card"><div class="ed-fin-en">' + esc(f.title) + '</div><div class="ed-fin-val' + (finNote ? ' note' : '') + '">' + esc(f.value) + '</div><div class="ed-fin-sub">' + esc(f.sub) + '</div></div>'; }).join('') +
      '</div>' +
      '<div class="ed-chart-box">' + cImg('s19', '6대 구역 달성률 요약') + '</div>' +
      edFoot(M.closingFoot, 19)
    );

    return '<div class="jpr-deck ed-deck">' + s01 + s02 + s03 + s04 + s05 + s06 + s07 + s08 + s09 + s10 + s11 + s12 + s13 + s14 + s15 + s16 + s17 + s18 + s19 + '</div>';
  }

  /* ── 5. 19장 에디토리얼 OOXML(.pptx) 생성기 (ECMA-376 준수 · 겹침 0) ────── */
  async function downloadEditorialPptx(M, api) {
    const te = new TextEncoder();
    const crcTable = (() => {
      const t = new Uint32Array(256);
      for (let i = 0; i < 256; i++) {
        let c = i;
        for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
        t[i] = c;
      }
      return t;
    })();
    const crc32 = (u8) => {
      let c = 0xFFFFFFFF;
      for (let i = 0; i < u8.length; i++) c = crcTable[(c ^ u8[i]) & 0xFF] ^ (c >>> 8);
      return (c ^ 0xFFFFFFFF) >>> 0;
    };
    function zipStore(entries) {
      const parts = [], cds = [];
      let off = 0;
      for (const [name, txt] of entries) {
        const nb = te.encode(name), db = typeof txt === 'string' ? te.encode(txt) : txt, cr = crc32(db);
        const lh = new Uint8Array(30 + nb.length), lv = new DataView(lh.buffer);
        lv.setUint32(0, 0x04034b50, true); lv.setUint16(4, 20, true); lv.setUint16(8, 0, true);
        lv.setUint32(14, cr, true); lv.setUint32(18, db.length, true); lv.setUint32(22, db.length, true);
        lv.setUint16(26, nb.length, true); lh.set(nb, 30);
        const cd = new Uint8Array(46 + nb.length), cv = new DataView(cd.buffer);
        cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true);
        cv.setUint32(16, cr, true); cv.setUint32(20, db.length, true); cv.setUint32(24, db.length, true);
        cv.setUint16(28, nb.length, true); cv.setUint32(42, off, true); cd.set(nb, 46);
        parts.push(lh, db); cds.push(cd); off += lh.length + db.length;
      }
      const cdSize = cds.reduce((s, c) => s + c.length, 0);
      const eo = new Uint8Array(22), ev = new DataView(eo.buffer);
      ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, entries.length, true); ev.setUint16(10, entries.length, true);
      ev.setUint32(12, cdSize, true); ev.setUint32(16, off, true);
      return new Blob([...parts, ...cds, eo], { type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' });
    }

    const SW = 12192000, SH = 6858000, MG = 560000;
    let uid = 2;
    const nid = () => uid++;
    const para = (text, sz, clr, bold, al, font) => {
      const f = font || 'Noto Sans KR';
      const lines = String(text == null ? '' : text).split('\n');
      return lines.map((ln) =>
        '<a:p><a:pPr algn="' + (al || 'l') + '"/><a:r><a:rPr lang="ko-KR" sz="' + Math.round(sz * 100) + '" b="' + (bold ? 1 : 0) + '" dirty="0"><a:solidFill><a:srgbClr val="' + hx(clr) + '"/></a:solidFill><a:latin typeface="' + f + '"/><a:ea typeface="Noto Sans KR"/></a:rPr><a:t>' + xEsc(ln) + '</a:t></a:r></a:p>'
      ).join('');
    };
    const txt = (x, y, w, h, paras, anchor) =>
      '<p:sp><p:nvSpPr><p:cNvPr id="' + nid() + '" name="t' + uid + '"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>' +
      '<p:spPr><a:xfrm><a:off x="' + Math.round(x) + '" y="' + Math.round(y) + '"/><a:ext cx="' + Math.round(w) + '" cy="' + Math.round(h) + '"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>' +
      '<p:txBody><a:bodyPr wrap="square" lIns="0" rIns="0" tIns="0" bIns="0" anchor="' + (anchor || 'ctr') + '"/><a:lstStyle/>' + paras + '</p:txBody></p:sp>';
    const box = (x, y, w, h, fill, lnClr, adj, paras, anchor) =>
      '<p:sp><p:nvSpPr><p:cNvPr id="' + nid() + '" name="b' + uid + '"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>' +
      '<p:spPr><a:xfrm><a:off x="' + Math.round(x) + '" y="' + Math.round(y) + '"/><a:ext cx="' + Math.round(w) + '" cy="' + Math.round(h) + '"/></a:xfrm>' +
      '<a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val ' + (adj == null ? 6000 : adj) + '"/></a:avLst></a:prstGeom>' +
      '<a:solidFill><a:srgbClr val="' + hx(fill) + '"/></a:solidFill>' +
      (lnClr ? '<a:ln w="9525"><a:solidFill><a:srgbClr val="' + hx(lnClr) + '"/></a:solidFill></a:ln>' : '<a:ln><a:noFill/></a:ln>') +
      '</p:spPr><p:txBody><a:bodyPr wrap="square" lIns="90000" rIns="90000" tIns="45000" bIns="45000" anchor="' + (anchor || 'ctr') + '"/><a:lstStyle/>' + (paras || '<a:p/>') + '</p:txBody></p:sp>';
    const rule = (x, y, w, clr) =>
      '<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="' + nid() + '" name="l' + uid + '"/><p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr>' +
      '<p:spPr><a:xfrm><a:off x="' + Math.round(x) + '" y="' + Math.round(y) + '"/><a:ext cx="' + Math.round(w) + '" cy="0"/></a:xfrm><a:prstGeom prst="line"><a:avLst/></a:prstGeom><a:ln w="9525"><a:solidFill><a:srgbClr val="' + hx(clr || C.rule) + '"/></a:solidFill></a:ln></p:spPr></p:cxnSp>';
    const pic = (rId, x, y, w, h, lnClr) =>
      '<p:pic><p:nvPicPr><p:cNvPr id="' + nid() + '" name="pic' + uid + '"/><p:cNvPicPr><a:picLocks noChangeAspect="0"/></p:cNvPicPr><p:nvPr/></p:nvPicPr>' +
      '<p:blipFill><a:blip r:embed="' + rId + '"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>' +
      '<p:spPr><a:xfrm><a:off x="' + Math.round(x) + '" y="' + Math.round(y) + '"/><a:ext cx="' + Math.round(w) + '" cy="' + Math.round(h) + '"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>' +
      (lnClr ? '<a:ln w="9525"><a:solidFill><a:srgbClr val="' + hx(lnClr) + '"/></a:solidFill></a:ln>' : '<a:ln><a:noFill/></a:ln>') +
      '</p:spPr></p:pic>';
    const tbl = (x, y, w, h, rows, weights, aligns, fontSz) => {
      const wt = weights || rows[0].map(() => 1), sumW = wt.reduce((a, b) => a + b, 0);
      const cws = wt.map((v) => Math.floor((w * v) / sumW));
      const rh = Math.min(440000, Math.floor(h / Math.max(1, rows.length)));
      const fs = fontSz || 9.5;
      const trs = rows.map((r, ri) =>
        '<a:tr h="' + rh + '">' + r.map((cell, ci) => {
          const bg = ri === 0 ? hx(C.ink) : (ri % 2 ? 'FAF7F0' : hx(C.bg));
          /* 셀에 { t:'문구', c:'#D99B66' } 를 주면 그 칸 글자색만 바꾼다(2027-01-02 2안 구역색 비중 숫자) */
          const cellC = (cell && typeof cell === 'object') ? cell.c : null;
          const cellT = (cell && typeof cell === 'object') ? cell.t : cell;
          const fg = ri === 0 ? 'F3EEE3' : hx(cellC || C.ink);
          const al = (aligns && aligns[ci]) || 'l';
          return '<a:tc><a:txBody><a:bodyPr wrap="square" lIns="55000" rIns="55000" tIns="25000" bIns="25000" anchor="ctr"/><a:lstStyle/>' +
            para(cellT, fs, fg, ri === 0 || ci === 0, al) +
            '</a:txBody><a:tcPr anchor="ctr"><a:lnL w="6350"><a:solidFill><a:srgbClr val="' + hx(C.rule) + '"/></a:solidFill></a:lnL><a:lnR w="6350"><a:solidFill><a:srgbClr val="' + hx(C.rule) + '"/></a:solidFill></a:lnR><a:lnT w="6350"><a:solidFill><a:srgbClr val="' + hx(C.rule) + '"/></a:solidFill></a:lnT><a:lnB w="6350"><a:solidFill><a:srgbClr val="' + hx(C.rule) + '"/></a:solidFill></a:lnB><a:solidFill><a:srgbClr val="' + bg + '"/></a:solidFill></a:tcPr></a:tc>';
        }).join('') + '</a:tr>'
      ).join('');
      return '<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="' + nid() + '" name="tbl' + uid + '"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>' +
        '<p:xfrm><a:off x="' + Math.round(x) + '" y="' + Math.round(y) + '"/><a:ext cx="' + Math.round(w) + '" cy="' + Math.round(rh * rows.length) + '"/></p:xfrm>' +
        '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr firstRow="1"/><a:tblGrid>' +
        cws.map((cw) => '<a:gridCol w="' + cw + '"/>').join('') + '</a:tblGrid>' + trs + '</a:tbl></a:graphicData></a:graphic></p:graphicFrame>';
    };

    const media = [];
    const slideRels = Array.from({ length: 19 }, () => []);
    const addImg = (slideIdx, u8) => {
      if (!u8 || u8.length < 100) return null;
      const mIdx = media.length + 1;
      const name = 'ed_' + mIdx + '.jpg';
      media.push(['ppt/media/' + name, u8]);
      const rId = 'rId' + (slideRels[slideIdx].length + 2);
      slideRels[slideIdx].push('<Relationship Id="' + rId + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/' + name + '"/>');
      return rId;
    };
    const addChart = (slideIdx, kind, x, y, w, h) => {
      const cv = drawChartToCanvas(kind, M);
      const rId = addImg(slideIdx, canvasToJpegU8(cv));
      return rId ? pic(rId, x, y, w, h) : '';
    };
    const head = (sec, kicker, title, enSub) =>
      txt(MG, 240000, 5600000, 220000, para(sec, 8.5, C.muted, true, 'l', 'Arial Narrow')) +
      txt(SW - MG - 4200000, 240000, 4200000, 220000, para(M.ymTag, 8.5, C.muted, false, 'r', 'Arial Narrow')) +
      rule(MG, 500000, SW - 2 * MG, C.rule) +
      txt(MG, 560000, 3200000, 200000, para(kicker, 8.5, C.terra, true, 'l', 'Arial Narrow')) +
      txt(MG, 780000, 7200000, 420000, para(title, 20, C.ink, true, 'l')) +
      txt(SW - MG - 3600000, 820000, 3600000, 340000, para(enSub, 13, C.muted, false, 'r', 'Georgia')) +
      rule(MG, 1280000, SW - 2 * MG, C.rule);
    const foot = (note, num) =>
      rule(MG, 6360000, SW - 2 * MG, C.rule) +
      txt(MG, 6420000, 9600000, 240000, para(note, 8, C.muted, false, 'l')) +
      txt(SW - MG - 1200000, 6420000, 1200000, 240000, para(String(num).padStart(2, '0') + ' / 19', 8.5, C.ink, true, 'r', 'Arial Narrow'));

    const slides = [];

    /* 01 Cover */
    let s1 = txt(MG, 300000, 5600000, 240000, para('POSCO-M  /  JISU OPERATIONS', 9.5, C.muted, true, 'l', 'Arial Narrow')) +
      txt(SW - MG - 3600000, 300000, 3600000, 240000, para(M.issueTag, 9.5, C.muted, false, 'r', 'Arial Narrow')) +
      rule(MG, 600000, SW - 2 * MG, C.rule) +
      txt(MG, 1120000, 7000000, 340000, para('POSCO-M', 16, C.terra, true, 'l', 'Arial Narrow')) +
      txt(MG, 1520000, 7200000, 1500000, para(M.enTitle1 + '\n' + M.enTitle2, 42, C.ink, true, 'l', 'Georgia')) +
      txt(MG, 3180000, 7200000, 240000, para('OUTBOUND  /  INBOUND  /  PRODUCTION  /  SAFETY', 9.5, C.olive, true, 'l', 'Arial Narrow')) +
      txt(MG, 3580000, 7200000, 420000, para(M.krTitle, 20, C.ink, true, 'l')) +
      txt(MG, 4120000, 7000000, 620000, para('데이터 기반 18시 자동 마감으로 기록한\n한 ' + (M.mode === 'week' ? '주간' : '달간') + '의 현장 물량·출하·품질·안전 리포트.', 11.5, C.muted, false, 'l')) +
      txt(MG, 5180000, 7200000, 280000, para('01 실적 요약     02 물량·구역     03 교대·생산     04 안전·액션', 9.5, C.ink, true, 'l')) +
      foot(M.periodCover, 1);
    const covU8 = await loadCoverJpegU8();
    const covRid = addImg(0, covU8);
    if (covRid) s1 += pic(covRid, 8318296, 950976, 3343046, 4535424, C.rule);
    slides.push(s1);

    /* 02 Executive Snapshot */
    let s2 = head('01 / EXECUTIVE SUMMARY', 'WEEKLY OVERVIEW', M.mode === 'week' ? '금주 운영 요약' : '금월 운영 요약', 'Executive Snapshot') +
      txt(MG, 1400000, 6600000, 260000, para('현장 운영 실적 및 고객사 출하·품질 ' + M.modeKr + ' 경영보고서', 10.5, C.ink, true, 'l')) +
      txt(SW - MG - 4400000, 1400000, 4400000, 260000, para(M.periodLabel + '  |  POSCO-M 지수 운영팀', 9.5, C.muted, false, 'r')) +
      addChart(1, 's02', 560000, 1780000, 11072000, 3280000) +
      box(MG, 5260000, 3540000, 820000, ZC.outbound.base, null, 8000, para('출고  ' + fmtN(M.kpi.out) + 't', 14, ZC.outbound.fg, true, 'ctr')) +
      box(MG + 3766000, 5260000, 3540000, 820000, ZC.inbound.base, null, 8000, para('입고  ' + fmtN(M.kpi.inT) + 't', 14, ZC.inbound.fg, true, 'ctr')) +
      box(MG + 7532000, 5260000, 3540000, 820000, C.card, C.rule, 8000, para('생산·포장·피치  ' + fmtN(M.kpi.other) + 't', 14, C.ink, true, 'ctr')) +
      foot('달성률 ' + fmtPct(M.kpi.pct) + '  ·  이월 ' + M.kpi.carry + '건  ·  ' + M.footNote, 2);
    slides.push(s2);

    /* 03 Performance Overview */
    const kpi4 = [
      ['평균 목표 달성률', fmtPct(M.kpi.pct), M.kpi.pctDeltaText, C.cardSage, C.olive],
      [M.modeKr + ' 출·입고 물량', fmtN(M.kpi.flow) + 't', '출고 ' + fmtN(M.kpi.out) + ' · 입고 ' + fmtN(M.kpi.inT), C.card, C.ink],
      [M.modeKr + ' 총 처리 물량', fmtN(M.kpi.total) + 't', '기타 공정 ' + fmtN(M.kpi.other) + 't 포함', C.card, C.ink],
      ['이월 · 인계 건수', M.kpi.carry + '건', '완료 ' + M.kpi.done + ' / 등록 ' + M.kpi.work, C.cardSoft, C.terra],
    ];
    let s3 = head('01 / EXECUTIVE SUMMARY', 'SUMMARY', '실적 하이라이트', 'Performance Overview');
    const kw4 = 2630000, kg4 = 184000;
    kpi4.forEach((k, i) => {
      const kx = MG + i * (kw4 + kg4);
      s3 += box(kx, 1460000, kw4, 1520000, k[3], C.rule, 8000, '<a:p/>') +
        txt(kx + 120000, 1560000, kw4 - 240000, 220000, para(k[0], 9.5, C.muted, true, 'l')) +
        txt(kx + 120000, 1840000, kw4 - 240000, 560000, para(k[1], 24, k[4], true, 'l')) +
        txt(kx + 120000, 2500000, kw4 - 240000, 240000, para(k[2], 9, C.muted, false, 'l'));
    });
    s3 += box(MG, 3180000, 5400000, 2980000, C.card, C.rule, 8000, '<a:p/>') +
      txt(MG + 160000, 3300000, 3600000, 240000, para('목표 달성률 게이지  ·  ' + M.kpi.pctGrade, 10.5, C.ink, true, 'l')) +
      txt(MG + 3900000, 3300000, 1340000, 240000, para(fmtPct(M.kpi.pct), 11, C.olive, true, 'r')) +
      box(MG + 160000, 3600000, 5080000, 140000, C.stone, null, 45000, '<a:p/>') +
      (M.kpi.pct > 0 ? box(MG + 160000, 3600000, Math.max(120000, Math.round(5080000 * Math.min(100, M.kpi.pct) / 100)), 140000, M.kpi.pct >= 80 ? C.sage : C.terra2, null, 45000, '<a:p/>') : '') +
      addChart(2, 's03', MG + 160000, 3840000, 5080000, 2200000);
    s3 += box(MG + 5620000, 3180000, 5452000, 2980000, C.card, C.rule, 8000, '<a:p/>') +
      txt(MG + 5800000, 3320000, 5000000, 260000, para('핵심 포인트 (3줄 요약)', 11.5, C.ink, true, 'l'));
    M.highlights.forEach((h, i) => {
      const hy = 3740000 + i * 740000;
      const hc = tagColor(h.tag);
      s3 += box(MG + 5800000, hy, 5080000, 620000, 'FAF7F0', C.rule, 6000, '<a:p/>') +
        txt(MG + 5900000, hy + 180000, 420000, 260000, para(h.n, 10, C.olive, true, 'l')) +
        box(MG + 6300000, hy + 180000, 1080000, 260000, hc.bg, null, 20000, para(h.tag, 8.5, hc.fg, true, 'ctr')) +
        txt(MG + 7480000, hy + 80000, 3300000, 460000, para(h.text, 9.5, C.ink, false, 'l'));
    });
    slides.push(s3 + foot(M.footNote, 3));

    /* 04 Daily Flow Curve */
    const peakD = M.daily.reduce((a, b) => (b.total > (a ? a.total : -1) ? b : a), null) || { label: '-', total: 0 };
    const dRows = [['일자', '총 처리량']].concat(M.daily.slice(-5).map((p) => [p.label + (p.dow ? ' (' + p.dow + ')' : ''), fmtN(p.total) + 't']));
    let s4 = head('01 / VOLUME TREND', 'VOLUME TREND', '일자별 물량 추이', 'Daily Flow Curve') +
      addChart(3, 's04', MG, 1520000, 7100000, 4480000) +
      tbl(MG + 7320000, 1520000, 3752000, 2600000, dRows, [1.4, 1], ['l', 'r'], 9.5) +
      box(MG + 7320000, 4340000, 1800000, 1620000, C.cardSoft, C.rule, 8000, '<a:p/>') +
      txt(MG + 7420000, 4480000, 1600000, 220000, para('최고 피크', 9.5, C.muted, true, 'l')) +
      txt(MG + 7420000, 4800000, 1600000, 460000, para(fmtN(peakD.total) + 't', 20, C.terra, true, 'l')) +
      txt(MG + 7420000, 5400000, 1600000, 240000, para(peakD.label + ' 집중', 9, C.muted, false, 'l')) +
      box(MG + 9272000, 4340000, 1800000, 1620000, C.cardSage, C.rule, 8000, '<a:p/>') +
      txt(MG + 9372000, 4480000, 1600000, 220000, para(M.mode === 'week' ? '전주 대비' : '전월 대비', 9.5, C.muted, true, 'l')) +
      txt(MG + 9372000, 4800000, 1600000, 460000, para(M.kpi.totalDeltaPct != null ? signFmt(M.kpi.totalDeltaPct, '%') : '신규', 20, C.olive, true, 'l')) +
      txt(MG + 9372000, 5400000, 1600000, 240000, para('출고 ' + M.kpi.outShare + '%', 9, C.muted, false, 'l')) +
      foot(M.footNote, 4);
    slides.push(s4);

    /* 05 Shipment Matrix */
    let s5 = head('02 / SHIPMENT MATRIX', 'CALENDAR', '출하·물량 매트릭스', '7-Day Strip & Pareto');
    const scW = Math.floor((SW - 2 * MG - 6 * 120000) / Math.max(1, M.strip7.length));
    M.strip7.forEach((c, i) => {
      const cx = MG + i * (scW + 120000);
      s5 += box(cx, 1480000, scW, 920000, c.hi ? C.cardSoft : C.card, c.hi ? C.terra2 : C.rule, 6000, '<a:p/>') +
        txt(cx + 60000, 1560000, scW - 120000, 220000, para(c.day, 8.5, C.muted, true, 'ctr')) +
        txt(cx + 60000, 1860000, scW - 120000, 380000, para(c.val, 14, c.hi ? C.terra : C.ink, true, 'ctr'));
    });
    const pRows = [['구역 · 품목', '합계', '상태', '비중']].concat(
      M.pareto.length ? M.pareto.map((p) => [p.name, fmtN(p.ton) + 't', p.status, { t: fmtPct(p.share), c: inkAA((p.kind === 'in' ? ZC.inbound : ZC.outbound).ink) }]) : [['기록 없음', '0t', '—', '0%']]
    );
    s5 += tbl(MG, 2660000, 5780000, 3360000, pRows, [2.2, 0.9, 1.1, 0.8], ['l', 'r', 'ctr', 'r'], 9) +
      addChart(4, 's05', MG + 5980000, 2660000, 5092000, 3360000) +
      foot(M.footNote, 5);
    slides.push(s5);

    /* 06 Zone Performance */
    let s6 = head('02 / ZONE PERFORMANCE', 'ZONES', '구역별 목표 달성률 및 물량 비중', 'vs 95% Target') +
      addChart(5, 's06', MG, 1520000, 5860000, 4460000) +
      box(MG + 6080000, 1520000, 4992000, 4460000, C.card, C.rule, 8000, '<a:p/>') +
      txt(MG + 6280000, 1680000, 4600000, 260000, para('전체 처리 물량 비중 (' + fmtN(M.kpi.total) + ' TON 기준)', 10.5, C.ink, true, 'l'));
    M.zones.forEach((z, i) => {
      const zy = 2120000 + i * 600000;
      const zst = zoneSty(z.key, z.label);
      const zc = zst ? zst.c : C.olive, zi = zst ? inkAA(zst.ink) : C.olive;
      s6 += box(MG + 6280000, zy, 4592000, 480000, 'FAF7F0', C.rule, 6000, '<a:p/>') +
        box(MG + 6420000, zy + 180000, 140000, 120000, zc, zst && zst.edge ? zst.edge : null, 28000, '<a:p/>') +
        txt(MG + 6620000, zy + 90000, 1400000, 300000, para(z.label.replace('(A~H)', ''), 11, C.ink, true, 'l')) +
        txt(MG + 8120000, zy + 90000, 1400000, 300000, para(z.key === 'environment' ? '상시' : fmtN(z.ton) + 't', 10.5, C.muted, false, 'r')) +
        txt(MG + 9600000, zy + 90000, 1140000, 300000, para(z.key === 'environment' ? '점검' : fmtPct(z.share), 11, zi, true, 'r'));
    });
    slides.push(s6 + foot(M.footNote, 6));

    /* 07 Volume Stack */
    const wRows = [['주차', '출고', '입고', '합계']].concat(M.weeks.map((w) => [w.label, fmtN(w.out), fmtN(w.inT), fmtN(w.total)]));
    let s7 = head('02 / VOLUME STACK', 'VOLUME STACK', '주차별 구역별 누적 물량 추이', 'Cumulative Breakdown') +
      addChart(6, 's07', MG, 1520000, 6480000, 4480000) +
      tbl(MG + 6700000, 1520000, 4372000, 2400000, wRows, [1.4, 0.9, 0.9, 1], ['l', 'r', 'r', 'r'], 9.5) +
      box(MG + 6700000, 4220000, 4372000, 1780000, C.cardSage, C.rule, 8000, '<a:p/>') +
      txt(MG + 6880000, 4420000, 4000000, 240000, para('1주차 → 최근 주차 증감', 10, C.muted, true, 'l')) +
      txt(MG + 6880000, 4760000, 4000000, 520000, para(M.weekDeltaPct != null ? signFmt(M.weekDeltaPct, '%') : '비교 없음', 24, C.olive, true, 'l')) +
      txt(MG + 6880000, 5420000, 4000000, 280000, para(M.weekDeltaNote, 9.5, C.ink, false, 'l')) +
      foot(M.footNote, 7);
    slides.push(s7);

    /* 08 Slope Comparison */
    let s8 = head('03 / OUTBOUND & CARRY', 'COMPARISON', '출고 물량 및 이월 건수 전주 비교', 'Week-over-Week Slope') +
      addChart(7, 's08', MG + 200000, 1540000, 10672000, 3620000) +
      box(MG, 5360000, 5420000, 720000, C.cardSage, C.rule, 8000, para(M.slope.note1, 10, C.olive, true, 'l')) +
      box(MG + 5652000, 5360000, 5420000, 720000, C.cardSoft, C.rule, 8000, para(M.slope.note2, 10, C.terra, true, 'l')) +
      foot(M.footNote, 8);
    slides.push(s8);

    /* 09 Risk & Carryover */
    let s9 = head('03 / RISK & CARRYOVER', 'RISK TRACK', '이월·지연 리스크 및 미완료 추적', 'Bottleneck Dot Plot') +
      box(MG, 1540000, 5600000, 4460000, C.card, C.rule, 8000, '<a:p/>') +
      txt(MG + 180000, 1700000, 5200000, 280000, para('반복 이월 TOP 3 (2회 이상 미완료)', 11, C.ink, true, 'l'));
    if (M.repeatTop3.length) {
      M.repeatTop3.forEach((r, i) => {
        const ry = 2160000 + i * 1160000;
        s9 += box(MG + 180000, ry, 5240000, 980000, 'FAF7F0', C.rule, 6000, '<a:p/>') +
          txt(MG + 300000, ry + 140000, 560000, 700000, para(r.no, 16, C.terra, true, 'ctr', 'Georgia')) +
          txt(MG + 940000, ry + 140000, 3100000, 280000, para(r.zone, 11, C.ink, true, 'l')) +
          txt(MG + 940000, ry + 480000, 3100000, 340000, para(r.text, 9.5, C.muted, false, 'l')) +
          txt(MG + 4120000, ry + 260000, 1180000, 460000, para(r.meta, 9.5, C.terra, true, 'r'));
      });
    } else {
      s9 += txt(MG + 200000, 3400000, 5200000, 400000, para('기간 내 2회 이상 반복 이월된 미완료 작업이 없습니다.', 10.5, C.muted, false, 'ctr'));
    }
    s9 += addChart(8, 's09', MG + 5840000, 2000000, 5232000, 2700000) + foot(M.footNote, 9);
    slides.push(s9);

    /* 10 Shift Balance */
    const dnTot = Math.max(1, M.dayNight.total);
    let s10 = head('03 / SHIFT BALANCE', 'SHIFT ROSTER', '4조 2교대 운영 밸런스', 'Crew & Shift Ratio');
    M.crews.forEach((c, i) => {
      const col = i % 2, row = Math.floor(i / 2);
      const cx = MG + col * 3380000, cy = 1560000 + row * 2180000;
      const cc = crewColor(c.key, i);
      s10 += box(cx, cy, 3180000, 1960000, C.card, C.rule, 8000, '<a:p/>') +
        box(cx + 160000, cy + 230000, 130000, 130000, cc, null, 50000, '<a:p/>') +
        txt(cx + 330000, cy + 160000, 1040000, 320000, para(c.key, 15, inkAA(cc), true, 'l')) +
        txt(cx + 1500000, cy + 160000, 1520000, 320000, para(fmtPct(c.pct), 16, inkAA(cc), true, 'r')) +
        txt(cx + 160000, cy + 640000, 2860000, 260000, para('등록 ' + c.n + ' · 완료 ' + c.done + ' · 이월 ' + c.carry, 9.5, C.muted, false, 'l')) +
        box(cx + 160000, cy + 1140000, 2860000, 160000, C.stone, null, 45000, '<a:p/>') +
        (c.pct > 0 ? box(cx + 160000, cy + 1140000, Math.max(120000, Math.round(2860000 * Math.min(100, c.pct) / 100)), 160000, cc, null, 45000, '<a:p/>') : '') +
        txt(cx + 160000, cy + 1440000, 2860000, 240000, para('완료율 ' + fmtPct(c.pct), 9, C.muted, false, 'l'));
    });
    s10 += box(MG + 6860000, 1560000, 4212000, 4140000, C.card, C.rule, 8000, '<a:p/>') +
      txt(MG + 7060000, 1720000, 3812000, 260000, para('주·야간 교대 비중', 11, C.ink, true, 'ctr')) +
      addChart(9, 's10', MG + 7120000, 2120000, 3692000, 2550000) +
      txt(MG + 7060000, 4860000, 3812000, 240000, para('주간 ' + r1((M.dayNight.day / dnTot) * 100) + '% (' + M.dayNight.day + '건)', 10, inkAA(CREW_DAY), true, 'ctr')) +
      txt(MG + 7060000, 5180000, 3812000, 240000, para('야간 ' + r1((M.dayNight.night / dnTot) * 100) + '% (' + M.dayNight.night + '건)', 10, inkAA(CREW_NIGHT), true, 'ctr')) +
      foot(M.footNote, 10);
    slides.push(s10);

    /* 11 Mirrored Crew Balance */
    slides.push(
      head('04 / CREW BALANCE', 'CREW BALANCE', '완료율(+) · 이월률(-) 균형', 'Mirrored Comparison') +
      addChart(10, 's11', MG + 260000, 1600000, 10552000, 4340000) +
      foot(M.footNote, 11)
    );

    /* 12 Production 8 Lines */
    slides.push(
      head('04 / PRODUCTION LINES', 'PRODUCTION', '생산 A~H 8개 라인 가동 현황', 'Eight Line Rings') +
      addChart(11, 's12', MG + 120000, 1520000, 10832000, 4500000) +
      foot(M.footNote, 12)
    );

    /* 13 Zone Summary Master Table */
    const zRows = [['구역', '등록', '완료', '이월', '물량(TON)', '목표 달성률', '최근 작성자']].concat(
      M.zones.map((z) => { const zst = zoneSty(z.key, z.label); return [{ t: z.label, c: (zst ? inkAA(zst.ink) : C.ink) }, String(z.n), String(z.done), String(z.carry), z.key === 'environment' ? '–' : fmtN(z.ton), fmtPct(z.pct), z.owner]; })
    );
    let s13 = head('04 / ZONE SUMMARY', 'MASTER TABLE', '6대 핵심 구역 실적 총괄표', 'Zone & Owner Log') +
      box(MG, 1460000, 3540000, 1060000, C.card, C.rule, 8000, '<a:p/>') +
      txt(MG + 140000, 1540000, 3260000, 220000, para('총 등록 건수', 9.5, C.muted, true, 'l')) +
      txt(MG + 140000, 1820000, 3260000, 420000, para(M.kpi.work + '건', 20, C.ink, true, 'l')) +
      txt(MG + 140000, 2260000, 3260000, 200000, para('전 구역 집계', 8.5, C.muted, false, 'l')) +
      box(MG + 3766000, 1460000, 3540000, 1060000, C.cardSage, C.rule, 8000, '<a:p/>') +
      txt(MG + 3906000, 1540000, 3260000, 220000, para('총 완료 건수', 9.5, C.muted, true, 'l')) +
      txt(MG + 3906000, 1820000, 3260000, 420000, para(M.kpi.done + '건', 20, C.olive, true, 'l')) +
      txt(MG + 3906000, 2260000, 3260000, 200000, para('완료율 ' + fmtPct(M.kpi.pct), 8.5, C.muted, false, 'l')) +
      box(MG + 7532000, 1460000, 3540000, 1060000, C.cardSoft, C.rule, 8000, '<a:p/>') +
      txt(MG + 7672000, 1540000, 3260000, 220000, para('미완료 이월', 9.5, C.muted, true, 'l')) +
      txt(MG + 7672000, 1820000, 3260000, 420000, para(M.kpi.carry + '건', 20, C.terra, true, 'l')) +
      txt(MG + 7672000, 2260000, 3260000, 200000, para('미완료 잔여 인계', 8.5, C.muted, false, 'l')) +
      tbl(MG, 2740000, SW - 2 * MG, 3320000, zRows, [1.5, 0.7, 0.7, 0.7, 1.1, 1.1, 1.8], ['l', 'r', 'r', 'r', 'r', 'r', 'l'], 9.5) +
      foot(M.footNote, 13);
    slides.push(s13);

    /* 14 TBM Sign-off */
    let s14 = head('05 / TBM SIGN-OFF', 'TBM SIGN-OFF', 'TBM 전자서명 이행률', 'Compliance Ring') +
      addChart(13, 's14', MG + 160000, 1780000, 4100000, 3340000) +
      box(MG + 4620000, 1560000, 6452000, 4440000, C.card, C.rule, 8000, '<a:p/>') +
      box(MG + 4840000, 1780000, 6012000, 520000, C.cardSoft, C.rule, 6000, para(M.tbm.missingNote, 10, C.terra, true, 'l')) +
      txt(MG + 4840000, 2480000, 6012000, 260000, para('조별 전자서명 이행률 (%)', 11, C.ink, true, 'l'));
    M.tbm.crews.forEach((c, i) => {
      const ty = 2900000 + i * 720000;
      const cc = crewColor(c.key, i);
      s14 += txt(MG + 4840000, ty, 3800000, 240000, para(c.key + ' (' + c.signed + '/' + c.total + ')', 10, inkAA(cc), true, 'l')) +
        txt(MG + 9200000, ty, 1652000, 240000, para(fmtPct(c.pct), 10.5, inkAA(cc), true, 'r')) +
        box(MG + 4840000, ty + 300000, 6012000, 150000, C.stone, null, 45000, '<a:p/>') +
        (c.pct > 0 ? box(MG + 4840000, ty + 300000, Math.max(120000, Math.round(6012000 * Math.min(100, c.pct) / 100)), 150000, cc, null, 45000, '<a:p/>') : '');
    });
    slides.push(s14 + foot(M.footNote, 14));

    /* 15 Environment Segmented Status */
    let s15 = head('05 / ENVIRONMENT', 'ENVIRONMENT', '환경·청소 호기별 설비 완료율', 'Segmented Status');
    const cols15 = M.envUnits.length > 6 ? 4 : 3;
    const rows15 = Math.ceil(Math.max(1, M.envUnits.length) / cols15);
    const ew15 = Math.floor((SW - 2 * MG - (cols15 - 1) * 200000) / cols15);
    const eh15 = Math.min(2000000, Math.floor((4400000 - (rows15 - 1) * 200000) / rows15));
    M.envUnits.forEach((u, i) => {
      const col = i % cols15, row = Math.floor(i / cols15);
      const ex = MG + col * (ew15 + 200000), ey = 1600000 + row * (eh15 + 200000);
      s15 += box(ex, ey, ew15, eh15, C.card, C.rule, 8000, '<a:p/>') +
        txt(ex + 160000, ey + 180000, ew15 - 1200000, 300000, para(u.label, 12, C.ink, true, 'l')) +
        txt(ex + ew15 - 1020000, ey + 180000, 860000, 300000, para(u.pct + '%', 14, u.pct >= 100 ? inkAA(ZC.environment.c) : C.ochreDark, true, 'r'));
      const segGap = 70000, segW = Math.floor((ew15 - 320000 - (u.total - 1) * segGap) / Math.max(1, u.total));
      for (let k = 0; k < u.total; k++) {
        const sc = k < u.done ? ZC.environment.c : (k < u.done + u.work ? C.ochre : C.stone);
        s15 += box(ex + 160000 + k * (segW + segGap), ey + Math.round(eh15 * 0.48), segW, 200000, sc, null, 30000, '<a:p/>');
      }
      s15 += txt(ex + 160000, ey + eh15 - 380000, ew15 - 320000, 240000, para('완료 설비 ' + u.done + ' / ' + u.total, 9.5, C.muted, false, 'l'));
    });
    slides.push(s15 + foot(M.footNote, 15));

    /* 16 Issues & Memo — 모달과 같은 issueBarSegs(): 같은 분모·같은 조각 폭(%)·같은 색 */
    const iss16 = issueBarSegs(M.issues);
    const iss16More = Math.max(0, (M.issues.total || 0) - M.issues.rows.length);
    const iss16Cols = [ZC.memo.c, ZC.urgent.c, C.olive]; /* 미확인(특이사항) #9B8AAE · 미완료(긴급) #CC7368 · 확인·완료 */
    const iss16Names = ['미확인 (특이사항)', '미완료 (긴급 작업)', '확인·완료'];
    const iRows = [['구분', '구역', '이슈 내용', '상태']].concat(
      M.issues.rows.length ? M.issues.rows.map((r) => [r.kind, r.zone, r.text, r.state]) : [['—', '—', '기간 내 등록된 특이사항·긴급 이슈가 없습니다. (0건)', '—']]
    );
    const bar16X = MG + 160000, bar16Y = 1980000, bar16W = SW - 2 * MG - 320000;
    const seg16W = iss16.pct.map((p) => Math.round((bar16W * p) / 100)); /* bar16W 10752000 → 1% = 107520 EMU 정확 */
    let s16 = head('05 / ISSUES & MEMO', 'ISSUES', '특이사항·긴급 이슈 모아보기', 'Severity Breakdown') +
      box(MG, 1520000, SW - 2 * MG, 860000, C.card, C.rule, 8000, '<a:p/>') +
      txt(MG + 160000, 1620000, SW - 2 * MG - 320000, 240000, para('이슈 처리 상태 분포 (총 ' + iss16.total + '건 · 미확인 ' + iss16.counts[0] + '건 · 미완료 ' + iss16.counts[1] + '건 · 확인·완료 ' + iss16.counts[2] + '건)', 10, C.ink, true, 'l')) +
      (iss16.total > 0
        ? iss16.pct.map((p, i) => (p > 0 ? box(bar16X + seg16W.slice(0, i).reduce((a, b) => a + b, 0), bar16Y, seg16W[i], 180000, iss16Cols[i], null, 30000, '<a:p/>') : '')).join('')
        : box(bar16X, bar16Y, bar16W, 180000, C.stone, null, 30000, '<a:p/>')) +
      iss16.counts.map((n, i) => txt(bar16X + i * 3400000, 2168000, 3300000, 180000, para('■ ' + iss16Names[i] + ' ' + n + '건', 8.5, inkAA(iss16Cols[i]), true, 'l'))).join('') +
      tbl(MG, 2600000, SW - 2 * MG, 3440000, iRows, [0.9, 1.4, 4.2, 1.0], ['ctr', 'l', 'l', 'ctr'], 9.5) +
      (iss16More > 0 ? txt(MG, 5720000, SW - 2 * MG, 240000, para('표에는 최근 ' + M.issues.rows.length + '건만 표시 · 외 ' + iss16More + '건 (전체 ' + iss16.total + '건)', 9, C.muted, true, 'l')) : '') +
      foot(M.footNote, 16);
    slides.push(s16);

    /* 17 Zone Trend Grid */
    slides.push(
      head('06 / ZONE TREND GRID', 'ZONE TRENDS', '구역별 추세 스몰 멀티플즈', 'Six Sparkline Matrix') +
      addChart(16, 's17', MG + 120000, 1520000, 10832000, 4500000) +
      foot(M.isSample ? '사진 갤러리를 구역별 일자 추이 스몰 멀티플즈 차트로 대체 (샘플 데이터)' : M.footNote, 17)
    );

    /* 18 Next Schedule & Action */
    let s18 = head('06 / NEXT SCHEDULE & ACTION', 'NEXT ACTION', '차기 스케줄 및 중점 액션 플랜', 'Roadmap & Priorities');
    M.schedules.slice(0, 4).forEach((sc, i) => {
      const sy = 1560000 + i * 1140000;
      s18 += box(MG, sy, 4600000, 960000, C.card, C.rule, 8000, '<a:p/>') +
        txt(MG + 180000, sy + 140000, 4240000, 240000, para(sc.date, 9.5, (zoneSty('', sc.date) ? inkAA(zoneSty('', sc.date).ink) : C.terra), true, 'l')) +
        txt(MG + 180000, sy + 440000, 4240000, 360000, para(sc.text, 11.5, C.ink, true, 'l'));
    });
    M.actions.slice(0, 3).forEach((a, i) => {
      const ay = 1560000 + i * 1520000;
      const ac = i === 0 ? C.terra : (i === 1 ? C.ochre : C.olive);
      const abg = i === 0 ? C.cardSoft : (i === 1 ? C.card : C.cardSage);
      s18 += box(MG + 4860000, ay, 6212000, 1340000, abg, C.rule, 8000, '<a:p/>') +
        txt(MG + 5060000, ay + 120000, 2400000, 220000, para(a.p, 8.5, inkAA(ac), true, 'l', 'Arial Narrow')) +
        txt(MG + 8800000, ay + 120000, 2072000, 220000, para('목표 강도 ' + a.pct + '%', 9, inkAA(ac), true, 'r')) +
        txt(MG + 5060000, ay + 400000, 5812000, 300000, para(a.title, 13, C.ink, true, 'l')) +
        txt(MG + 5060000, ay + 740000, 5812000, 240000, para(a.sub, 9.5, C.muted, false, 'l')) +
        box(MG + 5060000, ay + 1060000, 5812000, 120000, C.stone, null, 45000, '<a:p/>') +
        box(MG + 5060000, ay + 1060000, Math.round(5812000 * (a.pct / 100)), 120000, ac, null, 45000, '<a:p/>');
    });
    slides.push(s18 + foot(M.footNote, 18));

    /* 19 Closing */
    let s19 = head('CLOSING', 'CLOSING', 'Executive Takeaway', 'POSCO-M / JISU Smart Operations') +
      box(MG, 1480000, 3540000, 1360000, C.cardSage, C.rule, 8000, '<a:p/>') +
      txt(MG + 140000, 1580000, 3260000, 220000, para('평균 달성률', 9.5, C.muted, true, 'l')) +
      txt(MG + 140000, 1880000, 3260000, 480000, para(fmtPct(M.kpi.pct), 24, C.olive, true, 'l')) +
      txt(MG + 140000, 2460000, 3260000, 220000, para(M.kpi.pctDeltaText, 9, C.muted, false, 'l')) +
      box(MG + 3766000, 1480000, 3540000, 1360000, C.card, C.rule, 8000, '<a:p/>') +
      txt(MG + 3906000, 1580000, 3260000, 220000, para('출·입고 물량', 9.5, C.muted, true, 'l')) +
      txt(MG + 3906000, 1880000, 3260000, 480000, para(fmtN(M.kpi.flow) + 't', 24, C.ink, true, 'l')) +
      txt(MG + 3906000, 2460000, 3260000, 220000, para('출고 ' + fmtN(M.kpi.out) + ' · 입고 ' + fmtN(M.kpi.inT), 9, C.muted, false, 'l')) +
      box(MG + 7532000, 1480000, 3540000, 1360000, C.cardSoft, C.rule, 8000, '<a:p/>') +
      txt(MG + 7672000, 1580000, 3260000, 220000, para('미완료 이월', 9.5, C.muted, true, 'l')) +
      txt(MG + 7672000, 1880000, 3260000, 480000, para(M.kpi.carry + '건', 24, C.terra, true, 'l')) +
      txt(MG + 7672000, 2460000, 3260000, 220000, para(M.kpi.carryDeltaText, 9, C.muted, false, 'l'));
    M.finance.forEach((f, i) => {
      const fx = MG + i * 3766000;
      s19 += box(fx, 3060000, 3540000, 1460000, 'FAF7F0', C.rule, 8000, '<a:p/>') +
        txt(fx + 160000, 3180000, 3220000, 220000, para(f.title, 9, C.ochreDark, true, 'l', 'Arial Narrow')) +
        txt(fx + 160000, 3520000, 3220000, 460000, para(f.value, (String(f.value).length > 12 ? 11 : 18), C.ink, String(f.value).length > 12 ? false : true, 'l')) +
        txt(fx + 160000, 4120000, 3220000, 220000, para(f.sub, 8.5, C.muted, false, 'l'));
    });
    s19 += addChart(18, 's19', MG + 600000, 4740000, 9872000, 1460000) + foot(M.closingFoot, 19);
    slides.push(s19);

    /* 사용자 화면 직접 편집(✏️ 편집) 오버라이드 반영 */
    const edMap = (api && api.edRead && api.edPeriodKey) ? (api.edRead()[api.edPeriodKey()] || {}) : {};
    const edBySlide = {};
    Object.keys(edMap).forEach((k) => {
      const m = /^s(\d+)e\d+$/.exec(k);
      const ov = edMap[k];
      if (!m || !ov || !ov.o || !ov.t || ov.o === ov.t) return;
      const sn = parseInt(m[1], 10);
      if (!edBySlide[sn]) edBySlide[sn] = [];
      edBySlide[sn].push(Object.assign({ __k: k }, ov));
    });
    let editHits = 0;
    /* 2027-01-02 P0-3 — 같은 원문이 여러 번 나오는 슬라이드(예: 19장 재무 카드 '미입력' 3개)에서
       일부만 고쳤을 때 문자열 일치만으로 모든 동일 텍스트를 덮어쓰던 버그 수정.
       · DOM 출현 순서(occ): 지금 그려진 슬라이드의 편집 가능 요소를 순서대로 읽어(자동 원문 __pfAuto 기준),
         수정 키(s{장}e{순번})의 원문이 그 슬라이드에서 몇 번째 같은 원문인지(ord)를 구한다.
       · used: 수정 항목 하나가 XML 의 <a:t> 한 곳만 바꾸도록 1회 사용 플래그를 둔다.
       · DOM 이 없거나 순번을 확인할 수 없으면 종전처럼 <a:t> 순번(e 인덱스) 기준으로 보수적으로 맞춘다. */
    const edNormPlain_ = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
    const edDomAuto_ = (() => {
      try {
        const sheets = Array.from(document.querySelectorAll('#pfSlide .ed-sheet'));
        if (!sheets.length) return {};
        const SKIP = 'svg,button,select,textarea,input,script,style,noscript,[aria-hidden="true"],.jpr-steps,.jpr-pg,.jpr-cov-bars,.jpr-zdot,.jpr-cb,.jpr-src,.jpr-srcgrp,.jpr-hdr-sum,.jpr-cbase,.jpr-evtbl';
        const out = {};
        sheets.forEach((sh, si) => {
          const arr = [];
          sh.querySelectorAll('*').forEach((el) => {
            if (!el || el.nodeType !== 1 || el.childElementCount !== 0) return;
            try { if (el.closest(SKIP)) return; } catch (_) { return; }
            /* 편집된 칸도 '원래 자동 문구'로 순번을 센다(edApply 가 심어 둔 __pfAuto) */
            const auto = (el.__pfAuto != null) ? el.__pfAuto : edNormPlain_(el.textContent);
            const t = edNormPlain_(auto);
            if (!t || /^[·•∙\-–—|/:：,.()\[\]\s]+$/.test(t)) return;
            arr.push(t);
          });
          out[si + 1] = arr;
        });
        return out;
      } catch (_) { return {}; }
    })();
    const applyEd = (xml, sn) => {
      const list = edBySlide[sn];
      if (!list || !list.length) return xml;
      const domTexts = edDomAuto_[sn] || [];
      const plan = [];
      list.forEach((ov, li) => {
        const o = edNormPlain_(ov.o);
        if (!o) return;
        const key = String(ov.__k || '');
        const km = /^s(\d+)e(\d+)$/.exec(key);
        let ord = -1, byIdx = -1;
        if (km) {
          const idx = parseInt(km[2], 10);
          byIdx = idx;
          if (domTexts.length && idx < domTexts.length && domTexts[idx] === o) {
            let c = 0;
            for (let j = 0; j < idx; j++) if (domTexts[j] === o) c++;
            ord = c;
          }
        }
        plan.push({ o: o, t: String(ov.t), ord: ord, idx: (byIdx >= 0 ? byIdx : li), used: false });
      });
      if (!plan.length) return xml;
      const occ = {};
      let tIdx = 0;
      return xml.replace(/<a:t>([^<]*)<\/a:t>/g, (full, inner) => {
        const plain = inner.replace(/&quot;/g, '"').replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
        const myIdx = tIdx++;
        const myOcc = (occ[plain] || 0);
        occ[plain] = myOcc + 1;
        let hit = null;
        /* 1순위: 원문 출현 순번(ord)이 맞는 미사용 항목 */
        for (let i = 0; i < plan.length; i++) {
          const p = plan[i];
          if (p.used || p.o !== plain || p.ord < 0) continue;
          if (p.ord === myOcc) { hit = p; break; }
        }
        /* 2순위(순번 미확인 시): <a:t> 순번(e 인덱스)이 정확히 맞는 미사용 항목 */
        if (!hit) {
          for (let i = 0; i < plan.length; i++) {
            const p = plan[i];
            if (p.used || p.o !== plain || p.ord >= 0) continue;
            if (p.idx === myIdx) { hit = p; break; }
          }
        }
        if (hit) { hit.used = true; editHits++; return '<a:t>' + xEsc(hit.t) + '</a:t>'; }
        return full;
      });
    };

    const sldWrap = (shapes) =>
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="' + hx(C.bg) + '"/></a:solidFill><a:effectLst/></p:bgPr></p:bg><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>' + shapes + '</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>';

    const entries = [
      ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpg" ContentType="image/jpeg"/><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/><Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/><Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/><Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>' + slides.map((_, i) => '<Override PartName="/ppt/slides/slide' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>').join('') + '</Types>'],
      ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/></Relationships>'],
      ['ppt/presentation.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>' + slides.map((_, i) => '<p:sldId id="' + (256 + i) + '" r:id="rId' + (i + 2) + '"/>').join('') + '</p:sldIdLst><p:sldSz cx="' + SW + '" cy="' + SH + '"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>'],
      ['ppt/_rels/presentation.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>' + slides.map((_, i) => '<Relationship Id="rId' + (i + 2) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide' + (i + 1) + '.xml"/>').join('') + '</Relationships>'],
      ['ppt/slideMasters/slideMaster1.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sldMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>'],
      ['ppt/slideMasters/_rels/slideMaster1.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/></Relationships>'],
      ['ppt/slideLayouts/slideLayout1.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" type="blank"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>'],
      ['ppt/slideLayouts/_rels/slideLayout1.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/></Relationships>'],
      ['ppt/theme/theme1.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="EditorialV3"><a:themeElements><a:clrScheme name="Editorial"><a:dk1><a:srgbClr val="2A211B"/></a:dk1><a:lt1><a:srgbClr val="F3EEE3"/></a:lt1><a:dk2><a:srgbClr val="5D5249"/></a:dk2><a:lt2><a:srgbClr val="F0E8DD"/></a:lt2><a:accent1><a:srgbClr val="4A5635"/></a:accent1><a:accent2><a:srgbClr val="8B3F2E"/></a:accent2><a:accent3><a:srgbClr val="C8872B"/></a:accent3><a:accent4><a:srgbClr val="737C5A"/></a:accent4><a:accent5><a:srgbClr val="B65D37"/></a:accent5><a:accent6><a:srgbClr val="D6B48E"/></a:accent6><a:hlink><a:srgbClr val="4A5635"/></a:hlink><a:folHlink><a:srgbClr val="5D5249"/></a:folHlink></a:clrScheme><a:fontScheme name="Editorial"><a:majorFont><a:latin typeface="Georgia"/><a:ea typeface="Noto Sans KR"/><a:cs typeface="Noto Sans KR"/></a:majorFont><a:minorFont><a:latin typeface="Noto Sans KR"/><a:ea typeface="Noto Sans KR"/><a:cs typeface="Noto Sans KR"/></a:minorFont></a:fontScheme><a:fmtScheme name="Editorial"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst><a:lnStyleLst><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="12700"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="19050"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>'],
    ];

    media.forEach((m) => entries.push(m));
    slides.forEach((sh, i) => {
      entries.push(['ppt/slides/slide' + (i + 1) + '.xml', applyEd(sldWrap(sh), i + 1)]);
      entries.push(['ppt/slides/_rels/slide' + (i + 1) + '.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>' + slideRels[i].join('') + '</Relationships>']);
    });

    const blob = zipStore(entries);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const stamp = M.cur ? (M.mode === 'week' ? M.cur.s.replace(/-/g, '') : M.cur.s.slice(0, 7).replace(/-/g, '')) : '20270101';
    a.href = url;
    a.download = 'POSCO-M_JISU_에디토리얼_' + M.modeKr + '보고서_' + stamp + '_V3.pptx';
    document.body.appendChild(a); a.click(); a.remove();
    window.__jisuPerfPpt = { slides: slides.length, media: media.length, bytes: blob.size || 0, version: 'Editorial-V3', isSample: !!M.isSample, editHits: editHits };
    window.__jisuPerfPptBlob = blob;
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    return window.__jisuPerfPpt;
  }

  /* ── 6. 에디토리얼 V3 전용 CSS 주입 ─────────────────────────────────────── */
  function injectCss() {
    if (document.getElementById('jisuEditorialPptCss')) return;
    const st = document.createElement('style');
    st.id = 'jisuEditorialPptCss';
    st.textContent = `
      .ed-mode-pill{display:inline-flex;align-items:center;gap:5px;padding:4px 10px;border-radius:999px;font-size:11.5px;font-weight:800;cursor:pointer;white-space:nowrap;border:0 !important;background:#EAE2D4;color:#5D5249;box-shadow:inset 0 0 0 1px #C9C4B8 !important;transition:background .15s,color .15s;}
      .ed-mode-pill.is-live{background:#E3E1D6;color:#4A5635;box-shadow:inset 0 0 0 1px #737C5A !important;}
      .ed-mode-pill:hover{filter:brightness(.96);}
      #perfModal .ed-deck{display:flex;flex-direction:column;gap:20px;color:#2A211B;font-family:"Noto Sans KR",-apple-system,sans-serif;}
      #perfModal .ed-sheet{background:#F3EEE3 !important;color:#2A211B !important;border-radius:14px;padding:24px 30px 20px !important;box-shadow:0 10px 28px rgba(42,33,27,.10),inset 0 0 0 1px #C9C4B8 !important;}
      .ed-top{display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:11px;font-weight:700;letter-spacing:.06em;color:#5D5249;padding-bottom:8px;box-shadow:inset 0 -1px 0 #C9C4B8;margin-bottom:12px;}
      .ed-head{display:flex;justify-content:space-between;align-items:flex-end;gap:12px;flex-wrap:wrap;padding-bottom:12px;box-shadow:inset 0 -1px 0 #C9C4B8;margin-bottom:16px;}
      .ed-kicker{font-size:10.5px;font-weight:800;letter-spacing:.1em;color:#8B3F2E;margin-bottom:2px;}
      .ed-h2{margin:0;font-size:clamp(19px,2.2vw,25px);font-weight:800;color:#2A211B;letter-spacing:-.02em;}
      .ed-ensub{font-family:Georgia,"Times New Roman",serif;font-style:italic;font-size:14.5px;color:#5D5249;}
      .ed-foot{display:flex;justify-content:space-between;align-items:center;gap:10px;margin-top:16px;padding-top:10px;box-shadow:inset 0 1px 0 #C9C4B8;font-size:11px;color:#5D5249;}
      .ed-foot b{color:#2A211B;white-space:nowrap;}
      .ed-cov-grid{display:grid;grid-template-columns:1.25fr 0.75fr;gap:26px;align-items:center;padding:8px 0 6px;}
      .ed-cov-brand{font-size:14px;font-weight:800;letter-spacing:.14em;color:#8B3F2E;margin-bottom:8px;}
      #perfModal .ed-cov-serif{margin:0 0 14px;font-family:Georgia,"Times New Roman",serif;font-size:clamp(30px,4vw,52px);line-height:1.06;color:#2A211B !important;font-weight:700;letter-spacing:-.02em;}
      .ed-cov-cats{font-size:11px;font-weight:800;letter-spacing:.1em;color:#4A5635;margin-bottom:14px;}
      .ed-cov-kr{font-size:clamp(18px,2vw,24px);font-weight:800;color:#2A211B;margin-bottom:8px;}
      .ed-cov-desc{margin:0 0 22px;font-size:13.5px;line-height:1.6;color:#5D5249;}
      .ed-cov-nav{display:flex;flex-wrap:wrap;gap:10px 18px;font-size:12px;font-weight:700;color:#2A211B;padding-top:12px;box-shadow:inset 0 1px 0 #C9C4B8;}
      .ed-cov-art{border-radius:10px;overflow:hidden;box-shadow:0 12px 28px rgba(42,33,27,.18),inset 0 0 0 1px #C9C4B8;background:#E8E0D2;max-width:320px;margin-left:auto;}
      .ed-cov-art img{display:block;width:100%;height:auto;aspect-ratio:885/1200;object-fit:cover;object-position:center top;}
      .ed-sub-meta{display:flex;justify-content:space-between;flex-wrap:wrap;gap:6px;font-size:12.5px;color:#5D5249;margin-bottom:12px;}
      .ed-sub-meta b{color:#2A211B;}
      .ed-chart-box{width:100%;background:#F3EEE3;border-radius:10px;overflow:hidden;}
      .ed-chart-img{display:block;width:100%;height:auto;}
      .ed-pill3,.ed-kpi3,.ed-fin3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin-top:12px;}
      .ed-kpi4{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin-bottom:14px;}
      .ed-pill{display:flex;justify-content:space-between;align-items:center;padding:10px 16px;border-radius:10px;background:#F0E8DD;box-shadow:inset 0 0 0 1px #C9C4B8;font-size:13px;}
      .ed-pill.sage{background:#E3E1D6;color:#4A5635;}
      .ed-pill.terra{background:#EEDFD3;color:#8B3F2E;}
      .ed-pill.zone{box-shadow:none !important;font-weight:800;}
      .ed-pill.zone.other{background:#F0E8DD !important;color:#2A211B !important;box-shadow:inset 0 0 0 1px #C9C4B8 !important;}
      .ed-pill.zone.other .ed-cdot{margin-right:3px;}
      .ed-itag{display:inline-block;padding:1px 6px;border-radius:4px;font-size:11px;font-weight:800;line-height:1.5;}
      .ed-pill b{font-size:16px;font-weight:800;}
      .ed-kcard{background:#F0E8DD;border-radius:10px;padding:13px 15px;box-shadow:inset 0 0 0 1px #C9C4B8;}
      .ed-kcard.sage{background:#E3E1D6;}
      .ed-kcard.terra{background:#EEDFD3;}
      .ed-klbl{font-size:11.5px;font-weight:700;color:#5D5249;}
      .ed-kval{font-size:clamp(22px,2.4vw,30px);font-weight:800;color:#2A211B;margin:6px 0 4px;line-height:1.1;}
      .ed-kval.sm{font-size:clamp(19px,2vw,25px);}
      .ed-kcard.sage .ed-kval{color:#4A5635;}
      .ed-kcard.terra .ed-kval{color:#8B3F2E;}
      .ed-ksub{font-size:11.5px;color:#5D5249;}
      .ed-split2{display:grid;grid-template-columns:1fr 1fr;gap:14px;}
      .ed-split-64{display:grid;grid-template-columns:1.35fr 0.85fr;gap:14px;align-items:start;}
      .ed-split-55{display:grid;grid-template-columns:1.05fr 0.95fr;gap:14px;align-items:start;}
      .ed-split-46{display:grid;grid-template-columns:0.85fr 1.15fr;gap:14px;align-items:start;}
      .ed-panel{background:#F0E8DD;border-radius:10px;padding:14px 16px;box-shadow:inset 0 0 0 1px #C9C4B8;}
      .ed-panel.center{text-align:center;}
      .ed-ptitle{font-size:13px;font-weight:800;color:#2A211B;margin-bottom:10px;}
      .ed-gauge-hd{display:flex;justify-content:space-between;font-size:12.5px;margin-bottom:6px;color:#2A211B;}
      .ed-bar-trk{width:100%;height:9px;border-radius:999px;background:#DDD6C8;overflow:hidden;margin-bottom:10px;}
      .ed-bar-trk i{display:block;height:100%;border-radius:999px;}
      .ed-pt-list{display:flex;flex-direction:column;gap:9px;}
      .ed-pt{display:grid;grid-template-columns:28px 66px 1fr;gap:8px;align-items:center;padding:10px 12px;border-radius:8px;background:#FAF7F0;box-shadow:inset 0 0 0 1px #D8D1C4;font-size:12.5px;}
      .ed-pt-n{font-family:Georgia,serif;font-weight:700;font-size:14px;color:#4A5635;}
      .ed-pt-n.terra{color:#8B3F2E;}
      .ed-pt-tag{font-size:11px;font-weight:800;color:#4A5635;background:#E5ECDC;padding:2px 6px;border-radius:4px;text-align:center;white-space:nowrap;}
      .ed-zdot{display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:7px;vertical-align:-1px;}
      .ed-cdot{display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:4px;vertical-align:0;}
      .ed-pt-txt{color:#2A211B;line-height:1.4;}
      .ed-col-stack{display:flex;flex-direction:column;gap:12px;}
      .ed-mini2{display:grid;grid-template-columns:1fr 1fr;gap:10px;}
      .ed-tbl-wrap{width:100%;max-width:100%;overflow-x:auto;-webkit-overflow-scrolling:touch;border-radius:8px;}
      .ed-tbl{width:100%;border-collapse:collapse;font-size:12px;background:#FAF7F0;border-radius:8px;overflow:hidden;box-shadow:inset 0 0 0 1px #C9C4B8;}
      .ed-tbl th{background:#2A211B;color:#F3EEE3;padding:8px 10px;text-align:left;font-weight:700;white-space:nowrap;}
      .ed-tbl td{padding:8px 10px;color:#2A211B;box-shadow:inset 0 1px 0 #DFD9CE;}
      .ed-tbl tr.hi td{background:#EEDFD3;}
      .ed-tbl th.r,.ed-tbl td.r{text-align:right;font-variant-numeric:tabular-nums;}
      .ed-tbl td.c{text-align:center;color:#5D5249;padding:16px;}
      .ed-strip7{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:8px;margin-bottom:14px;}
      .ed-daycell{background:#F0E8DD;border-radius:8px;padding:8px 6px;text-align:center;box-shadow:inset 0 0 0 1px #C9C4B8;display:flex;flex-direction:column;gap:4px;}
      .ed-daycell.hi{background:#EEDFD3;box-shadow:inset 0 0 0 1.5px #B65D37;}
      .ed-daycell span{font-size:11px;color:#5D5249;font-weight:700;}
      .ed-daycell b{font-size:14px;color:#2A211B;}
      .ed-daycell.hi b{color:#8B3F2E;}
      .ed-zshare-list{display:flex;flex-direction:column;gap:8px;}
      .ed-zrow{display:grid;grid-template-columns:1fr auto 64px;gap:8px;align-items:center;padding:8px 12px;border-radius:8px;background:#FAF7F0;box-shadow:inset 0 0 0 1px #D8D1C4;font-size:13px;}
      .ed-zrow em{font-style:normal;font-weight:800;color:#4A5635;text-align:right;}
      .ed-notes2{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:12px;}
      .ed-note{padding:11px 14px;border-radius:8px;font-size:12.5px;font-weight:700;box-shadow:inset 0 0 0 1px #C9C4B8;}
      .ed-note.sage{background:#E3E1D6;color:#4A5635;}
      .ed-note.terra{background:#EEDFD3;color:#8B3F2E;}
      .ed-risk-item{display:grid;grid-template-columns:30px 1fr auto;gap:10px;align-items:center;padding:10px 12px;border-radius:8px;background:#FAF7F0;box-shadow:inset 0 0 0 1px #D8D1C4;margin-bottom:8px;}
      .ed-risk-mid{display:flex;flex-direction:column;gap:2px;}
      .ed-risk-mid b{font-size:13px;color:#2A211B;}
      .ed-risk-mid span{font-size:12px;color:#5D5249;}
      .ed-risk-item em{font-style:normal;font-size:11.5px;font-weight:800;color:#8B3F2E;white-space:nowrap;}
      .ed-crew4{display:grid;grid-template-columns:1fr 1fr;gap:12px;}
      .ed-crew-card{background:#F0E8DD;border-radius:10px;padding:13px 14px;box-shadow:inset 0 0 0 1px #C9C4B8;}
      .ed-crew-top{display:flex;justify-content:space-between;align-items:baseline;margin-bottom:4px;}
      .ed-crew-top b{font-size:15px;color:#2A211B;}
      .ed-crew-top em{font-style:normal;font-size:16px;font-weight:800;color:#4A5635;}
      .ed-crew-sub{font-size:12px;color:#5D5249;margin-bottom:10px;}
      .ed-dn-legend{display:flex;justify-content:center;gap:14px;flex-wrap:wrap;font-size:12px;font-weight:700;color:#2A211B;margin-top:8px;}
      .ed-dn-legend i{display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:5px;}
      .ed-tbm-list{display:flex;flex-direction:column;gap:10px;}
      .ed-tbm-hd{display:flex;justify-content:space-between;font-size:12.5px;font-weight:700;margin-bottom:4px;}
      .ed-env-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;}
      .ed-env-card{background:#F0E8DD;border-radius:10px;padding:14px 16px;box-shadow:inset 0 0 0 1px #C9C4B8;}
      .ed-env-hd{display:flex;justify-content:space-between;align-items:baseline;margin-bottom:10px;}
      .ed-env-hd b{font-size:14px;color:#2A211B;}
      .ed-env-hd em{font-style:normal;font-size:15px;font-weight:800;color:#326744;}
      .ed-segs{display:flex;gap:6px;height:14px;margin-bottom:8px;}
      .ed-segs i{flex:1;border-radius:4px;background:#DDD6C8;}
      .ed-segs i.done{background:#7FA08A;}
      .ed-segs i.work{background:#C8872B;}
      .ed-env-sub{font-size:11.5px;color:#5D5249;}
      .ed-iss-bar{display:flex;height:12px;border-radius:999px;overflow:hidden;background:#DDD6C8;}
      .ed-iss-bar i{display:block;height:100%;}
      .ed-iss-legend{display:flex;flex-wrap:wrap;gap:4px 14px;margin-top:8px;font-size:11.5px;font-weight:700;color:#5D5249;}
      .ed-iss-legend span{display:inline-flex;align-items:center;gap:5px;white-space:nowrap;}
      .ed-iss-legend i{display:inline-block;width:10px;height:10px;border-radius:3px;}
      .ed-iss-more{margin-top:8px;font-size:11.5px;font-weight:700;color:#8B3F2E;}
      .ed-tag{display:inline-block;padding:2px 7px;border-radius:4px;font-size:11px;font-weight:800;}
      .ed-tag.terra{background:#EEDFD3;color:#8B3F2E;}
      .ed-tag.sage{background:#E3E1D6;color:#4A5635;}
      .ed-tag.k-urgent{background:#CC7368;color:#2A211B;}
      .ed-tag.k-memo{background:#9B8AAE;color:#2A211B;}
      .ed-tag.k-environment{background:#7FA08A;color:#2A211B;}
      .ed-sched-list,.ed-act-list{display:flex;flex-direction:column;gap:10px;}
      .ed-sched-card{background:#F0E8DD;border-radius:10px;padding:12px 14px;box-shadow:inset 0 0 0 1px #C9C4B8;display:flex;flex-direction:column;gap:4px;}
      .ed-sched-card span{font-size:11.5px;font-weight:800;color:#8B3F2E;}
      .ed-sched-card b{font-size:13.5px;color:#2A211B;}
      .ed-act-card{background:#F0E8DD;border-radius:10px;padding:12px 15px;box-shadow:inset 0 0 0 1px #C9C4B8;display:flex;flex-direction:column;gap:4px;}
      .ed-act-card.p1{background:#EEDFD3;box-shadow:inset 0 0 0 1px #C9C4B8;}
      .ed-act-card.p2{background:#F0E8DD;box-shadow:inset 0 0 0 1px #C9C4B8;}
      .ed-act-card.p3{background:#E3E1D6;box-shadow:inset 0 0 0 1px #C9C4B8;}
      .ed-act-p{font-size:10.5px;font-weight:800;letter-spacing:.08em;color:#8B3F2E;}
      .ed-act-card.p3 .ed-act-p{color:#4A5635;}
      .ed-act-card b{font-size:14px;color:#2A211B;}
      .ed-act-card span{font-size:12px;color:#5D5249;}
      .ed-act-bar{margin-top:4px;}
      .ed-act-bar em{display:block;font-style:normal;font-size:11px;font-weight:700;color:#5D5249;margin-bottom:4px;}
      .ed-fin-card{background:#FAF7F0;border-radius:10px;padding:13px 15px;box-shadow:inset 0 0 0 1px #C9C4B8;}
      .ed-fin-en{font-size:10.5px;font-weight:800;letter-spacing:.06em;color:#7D4F0C;}
      .ed-fin-val{font-size:18px;font-weight:800;color:#2A211B;margin:6px 0 4px;}
      /* 2027-01-02 #77216 — S19 재무 카드 장문 안내 문구(미입력 대체): 큰 숫자급보다 확연히 작고 차분하게 */
      .ed-fin-val.note{font-size:13.5px;font-weight:600;line-height:1.38;letter-spacing:-.005em;color:#3E362E;margin:7px 0 5px;white-space:normal;overflow-wrap:break-word;}
      .ed-fin-sub{font-size:11px;color:#5D5249;}
      .ed-empty{padding:24px 12px;text-align:center;color:#5D5249;font-size:12.5px;}
      @media (max-width:860px){
        #perfModal .ed-sheet{padding:16px 14px !important;}
        .ed-cov-grid,.ed-kpi4,.ed-kpi3,.ed-pill3,.ed-fin3,.ed-split2,.ed-split-64,.ed-split-55,.ed-split-46,.ed-notes2,.ed-crew4,.ed-env-grid{grid-template-columns:1fr;}
        .ed-strip7{grid-template-columns:repeat(4,minmax(0,1fr));}
      }
    `;
    document.head.appendChild(st);
  }

  /* ── 7. 상태 & #perfModal 연동 컨트롤러 ────────────────────────────────── */
  let dataSource = 'sample'; /* 'sample' (예시) | 'live' (실제 대시보드 데이터) */
  let lastModel = null;
  let dlInFlight = false;

  function ensureModePill() {
    const top = document.querySelector('#perfModal .perf-top');
    const pptBtn = document.getElementById('pfPptBtn');
    if (!top || !pptBtn) return null;
    let pill = document.getElementById('pfEdModePill');
    if (!pill) {
      pill = document.createElement('button');
      pill.type = 'button';
      pill.id = 'pfEdModePill';
      pill.className = 'ed-mode-pill';
      pill.title = '예시 보고서와 실제 대시보드 데이터 보고서를 전환합니다';
      top.insertBefore(pill, pptBtn);
      pill.addEventListener('click', (e) => {
        e.stopPropagation();
        const api = window.__jisuPerfCore;
        if (api && api.getState().editing) {
          api.edToast('편집을 완료한 뒤 모드를 전환해 주세요');
          return;
        }
        dataSource = dataSource === 'sample' ? 'live' : 'sample';
        drawEditorial();
        if (api && api.edToast) {
          api.edToast(dataSource === 'live' ? '실제 대시보드 데이터로 전환되었습니다' : '에디토리얼 예시 보고서(샘플)로 전환되었습니다');
        }
      });
    }
    return pill;
  }

  function syncToolbar(M) {
    const pill = ensureModePill();
    const pptBtn = document.getElementById('pfPptBtn');
    if (pill) {
      pill.classList.toggle('is-live', !M.isSample);
      pill.textContent = M.isSample ? '📋 예시 보기' : '● 실데이터';
    }
    if (pptBtn) {
      if (M.isSample) {
        pptBtn.textContent = '📊 PPT';
        pptBtn.title = '클릭하여 실제 대시보드 데이터를 이 19장 에디토리얼 PPT에 적용';
      } else {
        pptBtn.textContent = '📊 PPT 다운로드';
        pptBtn.title = '실제 대시보드 데이터가 적용된 19장 에디토리얼 .pptx 다운로드';
      }
    }
  }

  function syncToc19() {
    const tocSel = document.getElementById('pfToc');
    const tocPos = document.getElementById('pfTocPos');
    if (tocSel) {
      let h = '';
      for (let i = 0; i < SLIDE_TITLES_19.length; i++) {
        h += '<option value="' + (i + 1) + '">' + String(i + 1).padStart(2, '0') + ' · ' + esc(SLIDE_TITLES_19[i]) + '</option>';
      }
      tocSel.innerHTML = h;
      tocSel.value = '1';
    }
    if (tocPos) tocPos.textContent = '01 / 19';
  }

  function drawEditorial() {
    injectCss();
    const api = window.__jisuPerfCore;
    if (!api) return;
    const st = api.getState();
    const d = api.dataFor(st.shift);
    const prev = api.dataFor(st.shift - 1);
    api.setLast(d, prev);

    const M = dataSource === 'sample' ? buildSampleModel() : buildLiveModel(api);
    lastModel = M;

    const rangeEl = document.getElementById('pfRange');
    if (rangeEl) rangeEl.textContent = M.isSample ? '예시 · 12/26 ~ 1/1 (샘플)' : api.title(d);
    const lv = document.getElementById('pfLiveToggle');
    if (lv) {
      lv.setAttribute('aria-pressed', st.includeLive ? 'true' : 'false');
      lv.classList.toggle('on', st.includeLive);
    }
    const modal = document.getElementById('perfModal');
    if (modal) modal.querySelectorAll('[data-pf-mode]').forEach((b) => b.classList.toggle('on', b.dataset.pfMode === st.mode));

    const el = document.getElementById('pfSlide');
    if (el) {
      el.innerHTML = renderEditorialHtml(M);
      el.classList.add('in');
    }
    try {
      const stage = modal && (modal.querySelector('.perf-stage') || el);
      if (stage) stage.scrollTop = 0;
    } catch (_) {}

    syncToolbar(M);
    syncToc19();
    if (api.edAfterRender) api.edAfterRender();
  }

  async function onPptBtnClick(e) {
    if (e) e.stopPropagation();
    const api = window.__jisuPerfCore;
    if (!api) return;
    if (api.getState().editing) {
      api.edToast('편집을 완료한 뒤 PPT 버튼을 눌러 주세요');
      return;
    }
    /* 1단계: 예시 모드에서 상단 [📊 PPT] 클릭 → 즉시 실제 대시보드 데이터 적용! */
    if (dataSource === 'sample') {
      dataSource = 'live';
      drawEditorial();
      if (api.edToast) api.edToast('실제 대시보드 데이터가 19장 에디토리얼 PPT에 적용되었습니다 — 다시 누르면 .pptx 다운로드');
      return;
    }
    /* 2단계: 실데이터 적용 상태에서 [📊 PPT 다운로드] 클릭 → 19장 에디토리얼 .pptx 다운로드 */
    if (dlInFlight) return;
    dlInFlight = true;
    try {
      const M = buildLiveModel(api);
      lastModel = M;
      const stamp = M.cur ? (M.mode === 'week' ? M.cur.s.replace(/-/g, '') : M.cur.s.slice(0, 7).replace(/-/g, '')) : '20270101';
      const fname = 'POSCO-M_JISU_에디토리얼_' + M.modeKr + '보고서_' + stamp + '_V3.pptx';
      let ok = true;
      if (typeof window.jisuConfirmDownload === 'function') {
        ok = await window.jisuConfirmDownload({
          title: M.modeKr + ' 경영보고서 (에디토리얼 PPT V3 · 19장)를 다운로드할까요?',
          desc: '실제 대시보드 데이터가 적용된 최종 에디토리얼 19장(표지·운영요약·실적 하이라이트·일자별 추이·출하 매트릭스·구역 달성률·주차별 누적·전주 비교·이월 리스크·4조2교대·균형·생산 8라인·구역 총괄표·TBM·환경설비·이슈·구역 추세 스파크라인·차기 액션·클로징)을 .pptx 파일로 저장합니다.',
          filename: fname,
          meta: M.modeKr + ' 실데이터 · 에디토리얼 PPT V3 (19장)',
        });
      }
      if (!ok) return;
      await downloadEditorialPptx(M, api);
    } catch (err) {
      if (api.edToast) api.edToast('PPT 생성 중 오류가 발생했습니다 — 잠시 후 다시 시도해 주세요');
    } finally {
      dlInFlight = false;
    }
  }

  window.__jisuEditorialPpt = {
    version: 'Editorial-V3',
    slides: 19,
    getSource: () => dataSource,
    setSource: (src) => {
      dataSource = src === 'live' ? 'live' : 'sample';
      drawEditorial();
    },
    onOpen: () => {
      /* 사이드바 PPT 카드에서 열면 항상 예시(샘플) 19장으로 시작 */
      dataSource = 'sample';
    },
    onPeriodControl: () => {
      /* 주간/월간 전환·기간 이동·금일 진행분 토글 시 자동으로 실데이터 모드 전환 */
      if (dataSource === 'sample') dataSource = 'live';
    },
    draw: drawEditorial,
    onPptBtnClick: onPptBtnClick,
    downloadLive: () => {
      const api = window.__jisuPerfCore;
      if (!api) return Promise.resolve(null);
      dataSource = 'live';
      const M = buildLiveModel(api);
      lastModel = M;
      return downloadEditorialPptx(M, api);
    },
    getLastModel: () => lastModel,
  };
})();
