# -*- coding: utf-8 -*-
"""POSCO-M 전 구역(14개) 야간 다크 글로우 테마 — 격리 Chromium 자가검증 (2026-12-20)

확인 항목
  A. 주간 무변경 (html.ib-night-glow 없음)
     · 기준 커밋 7b7815b 의 JISU/index.html 과 현재 파일을 같은 데이터·같은 화면에서 비교
       — 대표 구역(INBOUND·OUTBOUND·ENVIRONMENT·PITCH·PRODUCTION A)의 주요 요소 computed style + bounding rect 완전 일치
     · 웨이브 그라디언트 stop computed stop-color 가 주간 크림(rgb(250,247,230) / rgb(249,246,231)), opacity 0.94/1/1
  B. 야간(PC 1440×900 관리자 · setInboundTheme('night')) — 14개 구역 전부
     · html.ib-night-glow ON · 헤더 다크 그라디언트(#161d2b→#101520) · 카드 OLED 딥 차콜 radial · 타이틀/아바타/✕ 다크 글래스
     · 큰 S자 물결 viewBox 0 0 480 80 · 경로 14개 유지 · stop 이 다크 차콜 rgb(12,15,21)/rgb(10,13,19)
     · 금일작업 카드 6색(pink/yellow/beige/sky/mint/purple) 라디얼 글로우 다크 배경 + 텍스트 대비
     · 작업완료/작업중/공지 배너/특이사항 입력·목록·확인 버튼/삭제 칩/수정·삭제 알약
     · INBOUND: 중량 기록 목록·표 머리글·저장 행·입력·에메랄드 저장 버튼·합계·임시저장(앰버)·입고완료(다크)
     · ENVIRONMENT: env-units·호기 카드(대기/작업중/완료)·설비·안내문
     · PITCH: pitch-log·섹션·행·입력·추가·임시저장(앰버)·작업완료(다크)
     · 모든 구역 텍스트 대비 스캔(보이는 모든 텍스트 노드 + input placeholder) — 어두운 배경에 어두운 글씨 / 밝은 배경에 밝은 글씨 0건
     · 증적: downloads/posco-m-night-glow-outbound-pc-20261220.png
  C. 야간 모바일 412×915 작업자 ?zone=inbound (풀스크린)
     · html.ib-night-glow · body.worker-zone-only · 카드 풀스크린 다크 · 헤더/웨이브/입력/버튼/특이사항 대비 스캔 0건
     · 증적: downloads/posco-m-night-glow-inbound-20261220.png
  D. 자동 전환 복귀 — setInboundTheme('auto') → pref 'auto' · KST 시각 기준 상태 일치
  E. pageerror 0 · 콘솔 error 0(차단 외부 제외) · 운영 DB 쓰기·실제 /api/push·ntfy 요청 0

  로컬 검증(기본): https://coarfamily-cyber.github.io/POSCO-M/JISU/ 요청을 로컬 저장소 파일로 응답(격리)
  라이브 검증: --live 를 붙이면 실제 GitHub Pages 라이브를 연다(외부는 그대로 차단).
    LD_LIBRARY_PATH=/workspace/tmp/libs python3 work/night_glow_all_zones_qa_20261220.py [--live]
"""
import asyncio, json, os, re, sys, datetime
from playwright.async_api import async_playwright

ROOT = '/workspace/repos/POSCO-M'
LIVE = '--live' in sys.argv
ORIGIN = 'https://coarfamily-cyber.github.io/POSCO-M/JISU/'
OUT = '/workspace/downloads'
os.makedirs(OUT, exist_ok=True)
BASELINE = '/workspace/tmp/baseline_index_7b7815b.html'
RESULT = []
PHOTO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

ZONES = ['outbound', 'inbound', 'pitch', 'packaging', 'packaging-d', 'environment',
         'production-a', 'production-b', 'production-c', 'production-d',
         'production-e', 'production-f', 'production-g', 'production-h']
MAIN_ZONES = ['inbound', 'outbound', 'environment', 'pitch', 'production-a']

USERS = {
    'u_inb1': {'name': '최입고', 'zone': 'inbound', 'photo': PHOTO, 'status': 'approved', 'at': 3000, 'approvedAt': 3000},
    'u_out1': {'name': '김출고', 'zone': 'outbound', 'photo': PHOTO, 'status': 'approved', 'at': 1000, 'approvedAt': 1000},
    'u_pit1': {'name': '이피치', 'zone': 'pitch', 'photo': '', 'status': 'approved', 'at': 2000, 'approvedAt': 2000},
}


def kst_now():
    return datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=9)))


def kst_ymd():
    return kst_now().strftime('%Y-%m-%d')


def build_seed():
    today = kst_ymd()
    cmds = []
    for z in ZONES:
        cmds += [
            {'id': 'qa-%s-1' % z, 'target': z, 'kind': 'instruction', 'text': '입고 원료 하차 작업 20 TON', 'at': '09:00', 'day': today},
            {'id': 'qa-%s-2' % z, 'target': z, 'kind': 'instruction', 'text': '이동 1동 → 2동 10 BAG', 'at': '09:20', 'day': today, 'working': True, 'done': 4},
            {'id': 'qa-%s-3' % z, 'target': z, 'kind': 'instruction', 'text': '포장 작업 완료 건 정리', 'at': '08:30', 'day': today, 'completed': True, 'completedAt': '09:10', 'done': 10},
            {'id': 'qa-%s-4' % z, 'target': z, 'kind': 'instruction', 'text': '설비 점검 후 주변 청소', 'at': '10:00', 'day': today},
            {'id': 'qa-%s-5' % z, 'target': z, 'kind': 'instruction', 'text': '원료 투입 잔량 확인 5 BAG', 'at': '10:30', 'day': today},
            {'id': 'qa-%s-6' % z, 'target': z, 'kind': 'instruction', 'text': '야간 교대 인수인계 메모', 'at': '11:00', 'day': today},
            {'id': 'qa-%s-7' % z, 'target': z, 'kind': 'instruction', 'text': '추가 작업 지시 사항 확인', 'at': '11:20', 'day': today},
            {'id': 'qa-%s-n' % z, 'target': z, 'kind': 'notice', 'text': '안전모·보호구 착용 필수', 'at': '08:00', 'day': today},
        ]
    memos = []
    for z in ZONES:
        memos.append({'id': 'qa-memo-%s' % z, 'target': z + ':09:00', 'tag': 'issue', 'text': '점검 필요 사항 테스트', 'at': '09:05', 'by': '김지수', 'day': today, 'ack': False})
    now = kst_now(); y, m, d = map(int, today.split('-'))
    if now.hour >= 18: sk = today + '-pm'
    elif now.hour >= 8: sk = today + '-am'
    else: sk = (now - datetime.timedelta(days=1)).strftime('%Y-%m-%d') + '-pm'
    inb = {today: {
        'shiftKey': sk,
        'rows': [
            {'rid': 'r1', 'lot': 'LOT-2026-01', 'bag': 10, 'kg': 500, 'loc': '12가3456', 'worker': '김지수', 'at': '09:00'},
            {'rid': 'r2', 'lot': 'LOT-2026-02', 'bag': 8, 'kg': 400, 'loc': '34나5678', 'worker': '김지수', 'at': '09:30'},
        ],
        'archivedRows': [], 'workState': 'work', 'round': 1
    }}
    env = {'u': {'1,2': {'subs': {'분체': {'s': 'work'}, '충진기': {'s': ''}, '포장기': {'s': ''}, '소성로': {'s': ''}}},
                 '3,4': {'subs': {'분체': {'s': 'done'}, '충진기': {'s': 'done'}, '포장기': {'s': 'done'}, '소성로': {'s': 'done'}}}},
           'a': {'s': '', 'subs': {}}, 'round': 1}
    return {
        'jisu-commands-v1': cmds,
        'jisu-memos-v1': memos,
        'jisu-inbound-records-v1': inb,
        'jisu-env-v1': env,
    }


SEED = build_seed()


def init_js(kind, theme_pref='day'):
    seeds = json.dumps(SEED, ensure_ascii=False)
    if kind == 'admin':
        s = "localStorage.setItem('jisu-admin-session-v1',JSON.stringify({role:'dev',id:'7777',sid:'qa-night',device:'desktop',at:1}));"
    else:
        s = "localStorage.setItem('jisu-worker-session-v1',JSON.stringify({key:'u_inb1',name:'최입고',zone:'inbound',at:3000,loggedAt:Date.now()}));"
    pref = ("localStorage.setItem('jisu-inbound-theme-pref','%s');" % theme_pref) if theme_pref else ''
    return ("try{var d=new Date(Date.now()+9*3600000);sessionStorage.setItem('jisu-auto-excel-asked',"
            "d.getUTCFullYear()+'-'+String(d.getUTCMonth()+1).padStart(2,'0')+'-'+String(d.getUTCDate()).padStart(2,'0')"
            "+(d.getUTCHours()>=18?'-pm':'-am'));"
            "localStorage.setItem('jisu-auth-users-v1',JSON.stringify(" + json.dumps(USERS, ensure_ascii=False) + "));"
            "var __SEED__=" + seeds + ";Object.keys(__SEED__).forEach(function(k){localStorage.setItem(k,JSON.stringify(__SEED__[k]));});"
            + pref + s +
            "localStorage.setItem('jisu-user','김지수');}catch(e){}")


SNAP_JS = r"""(args) => {
  const [zone, sels] = args;
  const root = document.getElementById('hotspot-' + zone);
  const PROPS = ['color','backgroundColor','backgroundImage','borderTopColor','borderTopWidth','borderLeftColor','borderBottomColor','borderRightColor',
    'boxShadow','fontSize','fontWeight','fontFamily','lineHeight','letterSpacing','opacity','display','visibility','borderTopLeftRadius',
    'paddingTop','paddingRight','paddingBottom','paddingLeft','marginTop','marginRight','marginBottom','marginLeft','textShadow','backdropFilter',
    'zIndex','position','width','height'];
  const out = {};
  if (!root) return out;
  sels.forEach(sel => {
    const el = sel === 'ROOT' ? root : root.querySelector(sel.startsWith('> ') ? ':scope ' + sel : sel);
    if (!el) { out[sel] = null; return; }
    const cs = getComputedStyle(el); const o = {};
    PROPS.forEach(p => { o[p] = cs[p]; });
    const b = el.getBoundingClientRect();
    o.rect = [Math.round(b.x * 10) / 10, Math.round(b.y * 10) / 10, Math.round(b.width * 10) / 10, Math.round(b.height * 10) / 10];
    out[sel] = o;
  });
  const stops = [...document.querySelectorAll('#inbHeroWaveGrad stop')].map(s => {
    const c = getComputedStyle(s);
    return { stopColor: c.stopColor, stopOpacity: c.stopOpacity, offset: s.getAttribute('offset') };
  });
  out.__stops = stops;
  out.__night = document.documentElement.classList.contains('ib-night-glow');
  return out;
}"""

ZONE_SELS = {
    'inbound': ['> .expand-card', '.enscape-header', '.enscape-title', '.enscape-title-group .jg-wname', '.shift-avatar-pill', '.enscape-close-x',
                '.cmd-in-card-h', '.cmd-in-card-h span', '.ob-photo-sq-btn', '.ob-stack-card.c1', '.cmd-item', '.cmd-item .cmd-text',
                '.cmd-item .work-complete', '.cmd-item .work-progress', '.cmd-notice-banner', '.memo-box .memo-row', '.memo-box .memo-input',
                '.memo-box .memo-item', '.memo-box .memo-item .memo-text', '.memo-box .memo-ack',
                '.inbound-log', '.inbound-tbl thead th', '#inboundTbody td', '.inbound-tbl tr.inb-entry-row input', '.inb-save-row-btn',
                '.inbound-tbl-summary', '#inboundSaveBtn', '#inboundCompleteBtn'],
    'environment': ['> .expand-card', '.enscape-header', '.enscape-title', '.shift-avatar-pill', '.enscape-close-x', '.cmd-item', '.memo-box .memo-row',
                    '.env-units', '.env-units .eu-h', '.env-units .env-unit', '.env-units .env-unit.work', '.env-units .env-unit.done', '.env-units .eu-tip'],
    'pitch': ['> .expand-card', '.enscape-header', '.enscape-title', '.shift-avatar-pill', '.enscape-close-x', '.cmd-item', '.memo-box .memo-row',
              '.pitch-log', '.pitch-section-title', '.pitch-row', '.pitch-input', '.pitch-add', '#pitchSaveBtn', '#pitchCompleteBtn'],
    'outbound': ['> .expand-card', '.enscape-header', '.enscape-title', '.shift-avatar-pill', '.enscape-close-x', '.cmd-item', '.cmd-item .cmd-text',
                 '.cmd-item .work-complete', '.cmd-item .work-progress', '.ob-photo-sq-btn', '.ob-stack-card.c1', '.memo-box .memo-row', '.memo-box .memo-input', '.memo-box .memo-item'],
}
DEFAULT_SELS = ['> .expand-card', '.enscape-header', '.enscape-title', '.shift-avatar-pill', '.enscape-close-x', '.cmd-item', '.cmd-item .cmd-text',
                '.cmd-item .work-complete', '.cmd-item .work-progress', '.ob-photo-sq-btn', '.ob-stack-card.c1', '.memo-box .memo-row', '.memo-box .memo-input', '.memo-box .memo-item']

NIGHT_JS = r"""(zone) => {
  const root = document.getElementById('hotspot-' + zone);
  if (!root) return { missing: true };
  const open = root.classList.contains('is-open');
  const card = root.querySelector(':scope > .expand-card');
  const head = root.querySelector('.enscape-header');
  const wave = root.querySelector('.inb-hero-wave');
  const path = wave && wave.querySelector('path');
  const title = root.querySelector('.enscape-title');
  const wname = root.querySelector('.enscape-title-group .jg-wname');
  const cs = el => el ? getComputedStyle(el) : null;
  const stops = [...document.querySelectorAll('#inbHeroWaveGrad stop')].map(s => getComputedStyle(s).stopColor);
  const parse = s => { const m = /rgba?\(([^)]+)\)/.exec(s || ''); if (!m) return null; const p = m[1].split(',').map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
  const lum = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
  const cardBg = cs(card).backgroundImage;
  const pick = sel => { const el = root.querySelector(sel); if (!el) return null; const c = cs(el); return { bg: c.backgroundColor, bgi: c.backgroundImage, color: c.color, border: c.borderTopColor, opacity: c.opacity }; };
  return {
    open, vw: innerWidth, vh: innerHeight,
    night: document.documentElement.classList.contains('ib-night-glow'),
    headerBg: cs(head).backgroundImage,
    cardBg, cardColor: cs(card).color,
    cardRect: (() => { const b = card.getBoundingClientRect(); return [Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height)]; })(),
    waveViewBox: wave && wave.getAttribute('viewBox'),
    waveD: path && path.getAttribute('d'),
    waveH: cs(wave) && cs(wave).height,
    waveLeft: cs(wave) && cs(wave).left, waveWidth: cs(wave) && cs(wave).width,
    fillFilter: (() => { const f = root.querySelector('.inb-hero-wave .inb-torn-wave-fill'); return f ? cs(f).filter : null; })(),
    rimFilter: (() => { const r = root.querySelector('.inb-hero-wave .inb-torn-wave-rim'); return r ? cs(r).filter : null; })(),
    rimStroke: (() => { const r = root.querySelector('.inb-hero-wave .inb-torn-wave-rim'); return r ? cs(r).stroke : null; })(),
    rimOpacity: (() => { const r = root.querySelector('.inb-hero-wave .inb-torn-wave-rim'); return r ? cs(r).opacity : null; })(),
    brushCount: root.querySelectorAll(':scope > .expand-card > .enscape-header > .inb-hdr-brush-wrap').length,
    brushPos: (() => { const b = root.querySelector('.inb-hero-wave') && root.querySelector('.inb-hdr-brush-wrap'); return b ? cs(b).position : null; })(),
    brushZ: (() => { const b = root.querySelector('.inb-hdr-brush-wrap'); return b ? cs(b).zIndex : null; })(),
    brushWashBg: (() => { const b = root.querySelector('.inb-hdr-brush-wash'); return b ? cs(b).backgroundImage : null; })(),
    brushBlend: (() => { const b = root.querySelector('.inb-hdr-brush-svg'); return b ? cs(b).mixBlendMode : null; })(),
    brushOpacity: (() => { const b = root.querySelector('.inb-hdr-brush-svg'); return b ? cs(b).opacity : null; })(),
    brushSvgFilter: (() => { const r = root.querySelector('.inb-hdr-brush-svg rect'); return r ? cs(r).filter : null; })(),
    brushRect: (() => { const b = root.querySelector('.inb-hdr-brush-wrap'); if (!b) return null; const r = b.getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)]; })(),
    headerRect: (() => { const h = root.querySelector('.enscape-header'); if (!h) return null; const r = h.getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)]; })(),
    brushInBody: root.querySelectorAll('.inb-hdr-brush-wrap').length - root.querySelectorAll('.enscape-header .inb-hdr-brush-wrap').length,
    stops,
    stopComputed: stops.map(s => { const c = parse(s); return c ? lum(c) : null; }),
    titleColor: cs(title).color, titleLum: lum(parse(cs(title).color)),
    wnameColor: wname ? cs(wname).color : null,
    closeX: pick('.enscape-close-x'),
    pill: pick('.shift-avatar-pill'),
    cmdHeader: pick('.cmd-in-card-h'),
    photoBtn: pick('.ob-photo-sq-btn'),
    themes: [...root.querySelectorAll('.cmd-item')].map(el => ({ theme: el.dataset.pvTheme || '', bgi: cs(el).backgroundImage.slice(0, 220), color: cs(el).color, text: (el.querySelector('.cmd-text') || {}).textContent || '' })),
    workComplete: pick('.cmd-item .work-complete:not(.is-done)'),
    workCompleteDone: pick('.cmd-item .work-complete.is-done'),
    workProgress: pick('.cmd-item .work-progress.is-working') || pick('.cmd-item .work-progress'),
    notice: pick('.cmd-notice-banner'),
    memoRow: pick('.memo-box .memo-row'),
    memoInput: pick('.memo-box .memo-input'),
    memoItem: pick('.memo-box .memo-item'),
    memoText: pick('.memo-box .memo-item .memo-text'),
    memoAck: pick('.memo-box .memo-ack'),
    inboundLog: pick('.inbound-log'),
    inbSecTitle: pick('.inbound-sec-title'),
    inbTh: pick('.inbound-tbl thead th'),
    inbTd: pick('#inboundTbody td'),
    inbInput: pick('.inbound-tbl tr.inb-entry-row input'),
    inbSave: pick('.inb-save-row-btn'),
    inbSummary: pick('.inbound-tbl-summary'),
    inbSaveBtn: pick('#inboundSaveBtn'),
    inbCompleteBtn: pick('#inboundCompleteBtn'),
    envUnits: pick('.env-units'),
    envUnit: pick('.env-units .env-unit:not(.work):not(.done)'),
    envUnitWork: pick('.env-units .env-unit.work'),
    envUnitDone: pick('.env-units .env-unit.done'),
    envTip: pick('.env-units .eu-tip'),
    envH: pick('.env-units .eu-h'),
    pitchLog: pick('.pitch-log'),
    pitchInput: pick('.pitch-input'),
    pitchRow: pick('.pitch-row'),
    pitchTitle: pick('.pitch-section-title'),
    pitchAdd: pick('.pitch-add'),
    pitchSave: pick('#pitchSaveBtn'),
    pitchComplete: pick('#pitchCompleteBtn'),
    maintBtn: pick('.maint-done-btn'),
    rowCount: root.querySelectorAll('#inboundTbody tr').length,
    memoCount: root.querySelectorAll('.memo-box .memo-item').length,
  };
}"""

CONTRAST_JS = r"""(zone) => {
  const root = document.getElementById('hotspot-' + zone);
  if (!root) return { missing: true };
  const card = root.querySelector(':scope > .expand-card');
  const parse = s => { const m = /rgba?\(([^)]+)\)/.exec(s || ''); if (!m) return null; const p = m[1].split(',').map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
  const lum = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
  const comp = (fg, bg) => ({ r: fg.r * fg.a + bg.r * (1 - fg.a), g: fg.g * fg.a + bg.g * (1 - fg.a), b: fg.b * fg.a + bg.b * (1 - fg.a), a: 1 });
  const ratio = (a, b) => { const l1 = Math.max(lum(a), lum(b)), l2 = Math.min(lum(a), lum(b)); return (l1 + 0.05) / (l2 + 0.05); };
  const DARK = { r: 12, g: 15, b: 21, a: 1 };
  function effBg(el, ownSolidOnly) {
    const layers = [];
    let node = el; let guard = 0;
    while (node && guard++ < 80) {
      const c = getComputedStyle(node);
      if (!ownSolidOnly || node !== el) {
        const bgi = c.backgroundImage || 'none';
        if (bgi !== 'none' && !bgi.startsWith('url(')) {
          const cols = [...bgi.matchAll(/rgba?\([^)]+\)/g)].map(m => parse(m[0])).filter(Boolean);
          if (cols.length) {
            const avg = cols.reduce((s, cc) => { const k = comp(cc, DARK); return { r: s.r + k.r, g: s.g + k.g, b: s.b + k.b }; }, { r: 0, g: 0, b: 0 });
            return { r: avg.r / cols.length, g: avg.g / cols.length, b: avg.b / cols.length, a: 1 };
          }
        }
      }
      const bg = parse(c.backgroundColor);
      if (bg && bg.a > 0.02) layers.push(bg);
      if (node === card) break;
      node = node.parentElement;
    }
    let base = DARK;
    for (let i = layers.length - 1; i >= 0; i--) base = comp(layers[i], base);
    if (ownSolidOnly) return base;
    return base;
  }
  const issues = []; const dim = []; let checked = 0;
  const all = card.querySelectorAll('*');
  for (const el of all) {
    const tag = el.tagName;
    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT' || tag === 'OPTION') continue;
    if (el.closest('svg')) continue;
    let direct = '';
    for (const n of el.childNodes) if (n.nodeType === 3) direct += n.textContent;
    direct = direct.replace(/\s+/g, ' ').trim();
    if (!direct) continue;
    const b = el.getBoundingClientRect();
    if (b.width < 1 || b.height < 1) continue;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') continue;
    if (parseFloat(cs.opacity) < 0.15) continue;
    const col = parse(cs.color);
    if (!col || col.a < 0.05) continue;
    const fs = parseFloat(cs.fontSize);
    if (fs < 1) continue;
    /* visible clip check */
    const head = root.querySelector('.enscape-header');
    const scroller = el.closest('.inbound-scroll-body, .pitch-scroll-body');
    const inHead = head && head.contains(el);
    if (!inHead && b.top > innerHeight + 20 && !scroller) continue;
    const bg = effBg(el, false);
    const fg = comp(col, bg);
    const cr = ratio(fg, bg);
    checked++;
    const darkOnDark = lum(fg) < 0.28 && lum(bg) < 0.30;
    const lightOnLight = lum(fg) > 0.72 && lum(bg) > 0.62;
    const item = { text: direct.slice(0, 30), cls: (el.className && el.className.baseVal !== undefined ? el.className.baseVal : el.className || '').toString().slice(0, 40), tag, color: cs.color, bg: 'rgb(' + Math.round(bg.r) + ',' + Math.round(bg.g) + ',' + Math.round(bg.b) + ')', cr: Math.round(cr * 100) / 100 };
    if (cr < 2.5 || ((darkOnDark || lightOnLight) && cr < 4.0)) issues.push(item);
    else if (cr < 3.2) dim.push(item);
  }
  /* inputs / textarea: text + placeholder contrast */
  const fields = card.querySelectorAll('input:not([type="file"]):not([type="hidden"]), textarea');
  for (const el of fields) {
    const b = el.getBoundingClientRect();
    if (b.width < 4 || b.height < 4) continue;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') continue;
    const own = parse(cs.backgroundColor);
    const bg = (own && own.a > 0.5) ? own : effBg(el.parentElement, false);
    const col = parse(cs.color);
    if (col) {
      const cr = ratio(comp(col, bg), bg); checked++;
      if (cr < 2.3) issues.push({ text: 'INPUT value', cls: el.className || el.id, color: cs.color, bg: 'rgb(' + Math.round(bg.r) + ',' + Math.round(bg.g) + ',' + Math.round(bg.b) + ')', cr: Math.round(cr * 100) / 100 });
    }
    const ph = el.getAttribute('placeholder');
    if (ph) {
      let pc = null; try { pc = parse(getComputedStyle(el, '::placeholder').color); } catch (_) {}
      if (pc && pc.a > 0.05) {
        const cr = ratio(comp(pc, bg), bg); checked++;
        if (cr < 2.0) issues.push({ text: 'PLACEHOLDER ' + ph.slice(0, 16), cls: el.className || el.id, color: getComputedStyle(el, '::placeholder').color, bg: 'rgb(' + Math.round(bg.r) + ',' + Math.round(bg.g) + ',' + Math.round(bg.b) + ')', cr: Math.round(cr * 100) / 100 });
      }
    }
  }
  return { checked, issues, dimCount: dim.length, dim: dim.slice(0, 12) };
}"""


def check(name, ok, detail=''):
    RESULT.append({'name': name, 'ok': bool(ok), 'detail': str(detail)[:600]})
    print(('OK   ' if ok else 'FAIL ') + name + ((' — ' + str(detail)[:240]) if detail else ''))


async def harvest_palette(pg):
    """스크린샷에서 영역 평균 밝기(0-255)를 구한다"""
    from PIL import Image
    import io
    buf = await pg.screenshot()
    im = Image.open(io.BytesIO(buf)).convert('RGB')
    return im


def avg_lum(im, box):
    from PIL import Image
    r = im.crop(box)
    px = list(r.getdata())
    s = sum(0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2] for p in px)
    return round(s / len(px), 1)


async def main():
    errors, blocked, attempted, firebase_posts = [], [], [], []
    baseline_html = open(BASELINE, encoding='utf-8').read() if os.path.isfile(BASELINE) else None
    if not LIVE:
        check('A-0 기준 파일(7b7815b) 준비 — 주간 computed style 비교용', baseline_html is not None, BASELINE)

    def make_route(baseline=False):
        async def route_handler(route):
            req = route.request; u = req.url
            if LIVE:
                if u.startswith(ORIGIN):
                    await route.continue_(); return
            else:
                if u.startswith(ORIGIN):
                    rel = u[len(ORIGIN):].split('?')[0].split('#')[0] or 'index.html'
                    if baseline and rel == 'index.html' and baseline_html is not None:
                        await route.fulfill(status=200, content_type='text/html; charset=utf-8', body=baseline_html.encode('utf-8')); return
                    fp = os.path.join(ROOT, 'JISU', rel)
                    if os.path.isfile(fp):
                        ct = 'text/html; charset=utf-8' if fp.endswith('.html') else ('application/javascript; charset=utf-8' if fp.endswith('.js') else ('application/json' if fp.endswith(('.json', '.webmanifest')) else 'application/octet-stream'))
                        with open(fp, 'rb') as f:
                            await route.fulfill(status=200, content_type=ct, body=f.read())
                        return
            if u.startswith(('data:', 'blob:', 'about:')):
                await route.continue_(); return
            attempted.append({'m': req.method, 'u': u[:200]})
            if req.method not in ('GET', 'HEAD', 'OPTIONS') and any(k in u for k in ('firebaseio', 'firebasedatabase', '/api/push', 'ntfy', 'fcm.googleapis')):
                firebase_posts.append({'m': req.method, 'u': u[:200]})
            await route.abort()
        return route_handler

    def wire(pg, tag):
        pg.on('pageerror', lambda e: errors.append('%s pageerror: %s' % (tag, e)))
        def on_console(m):
            if m.type == 'error':
                t = m.text[:200]
                if any(k in t for k in ('Failed to load resource', 'ERR_FAILED', 'net::ERR', 'ERR_ABORTED', 'WebSocket')):
                    blocked.append('%s: %s' % (tag, t))
                else:
                    errors.append('%s console: %s' % (tag, t))
        pg.on('console', on_console)

    async def kill_pwa(pg):
        try:
            await pg.evaluate("() => { const b=document.getElementById('jisuPwaBanner'); if(b&&b.parentNode) b.parentNode.removeChild(b); }")
        except Exception:
            pass

    async def open_zone(pg, z, wait=600):
        await pg.evaluate("z => { const b=document.querySelector('#mapStage [data-toggle-zone=\"'+z+'\"]'); if(b) b.click(); }", z)
        await pg.wait_for_timeout(wait)

    async def close_zone(pg):
        await pg.evaluate("() => { const x=document.querySelector('.hotspot-wrapper.is-open .enscape-close-x'); if(x) x.click(); }")
        await pg.wait_for_timeout(200)

    async with async_playwright() as p:
        browser = await p.chromium.launch(args=['--no-sandbox'])

        # ══ A. 주간(day) — 기준 7b7815b 과 computed style/rect 완전 일치 ═════════
        if not LIVE and baseline_html is not None:
            snaps = {}
            for tag, baseline, pref in [('base', True, None), ('cur', False, 'day')]:
                ctx = await browser.new_context(viewport={'width': 1440, 'height': 900}, device_scale_factor=1)
                pg = await ctx.new_page(); wire(pg, 'day-' + tag)
                await pg.route(re.compile(r'^https?://'), make_route(baseline))
                await pg.add_init_script(init_js('admin', pref))
                await pg.goto(ORIGIN, wait_until='load'); await pg.wait_for_timeout(3200); await kill_pwa(pg)
                if tag == 'cur':
                    await pg.evaluate("() => window.setInboundTheme('day')")
                    await pg.wait_for_timeout(350)
                    dk = await pg.evaluate("() => { const w=document.querySelector('#hotspot-inbound .inb-hero-wave'); const f=w.querySelector('.inb-torn-wave-fill'); const r=w.querySelector('.inb-torn-wave-rim'); return { left:getComputedStyle(w).left, width:getComputedStyle(w).width, ff:getComputedStyle(f).filter, rf:getComputedStyle(r).filter, rs:getComputedStyle(r).stroke, ro:getComputedStyle(r).opacity, path:w.querySelector('path').getAttribute('d') }; }")
                    check('A-0b 주간 데클 엣지 — 필터 url(#inbDeckleEdge) 적용 · 림 stroke rgba(255,255,255,0.85) · 웨이브 상자 좌우 -4px 확장 · 큰 S자 path 불변',
                          'inbDeckleEdge' in (dk['ff'] or '') and 'inbDeckleEdge' in (dk['rf'] or '') and dk['rs'] == 'rgba(255, 255, 255, 0.85)' and dk['ro'] == '0.9' and dk['left'] == '-4px'
                          and dk['path'] == 'M0,38 C55,54 110,63 175,64.5 C220,54 305,11 380,11 C415,11 455,22 480,34 L480,80 L0,80 Z', dk)
                    bd = await pg.evaluate("() => { const root=document.getElementById('hotspot-inbound'); const h=root.querySelector('.enscape-header'); const w=root.querySelector('.inb-hdr-brush-wrap'); const ws=root.querySelector('.inb-hdr-brush-wash'); const sv=root.querySelector('.inb-hdr-brush-svg'); const rc=root.querySelector('.inb-hdr-brush-svg rect'); const hr=h.getBoundingClientRect(), wr=w.getBoundingClientRect(); return { wraps: document.querySelectorAll('.inb-hdr-brush-wrap').length, inHeader: document.querySelectorAll('.enscape-header .inb-hdr-brush-wrap').length, wash: getComputedStyle(ws).backgroundImage, blend: getComputedStyle(sv).mixBlendMode, op: getComputedStyle(sv).opacity, filter: rc?getComputedStyle(rc).filter:null, z: getComputedStyle(w).zIndex, pos: getComputedStyle(w).position, sameRect: Math.abs(hr.x-wr.x)<1&&Math.abs(hr.width-wr.width)<1&&Math.abs(hr.bottom-wr.bottom)<1, bodyLeak: root.querySelectorAll('.cmd-item .inb-hdr-brush-wrap, .inbound-log .inb-hdr-brush-wrap, .pitch-log .inb-hdr-brush-wrap, .env-units .inb-hdr-brush-wrap').length }; }")
                    check('A-0c 주간 헤더 붓터치 — 14개 래퍼 · 크림/피치 wash(rgb 250,242,225 · 248,229,207) · multiply 0.52 · filter inbBrushGrain · z0 헤더 일치·본문 누수 0',
                          bd['wraps'] == 14 and bd['inHeader'] == 14 and 'rgb(250, 242, 225)' in (bd['wash'] or '') and 'rgb(248, 229, 207)' in (bd['wash'] or '')
                          and bd['blend'] == 'multiply' and bd['op'] == '0.52' and 'inbBrushGrain' in (bd['filter'] or '') and bd['z'] == '0' and bd['pos'] == 'absolute'
                          and bd['sameRect'] and bd['bodyLeak'] == 0, bd)
                snaps[tag] = {}
                for z in MAIN_ZONES:
                    await open_zone(pg, z, 650)
                    await pg.evaluate("() => { const s=document.querySelector('.hotspot-wrapper.is-open .inbound-scroll-body'); if(s) s.scrollTop=0; const p=document.querySelector('.hotspot-wrapper.is-open .pitch-scroll-body'); if(p) p.scrollTop=0; }")
                    await pg.wait_for_timeout(150)
                    snaps[tag][z] = await pg.evaluate(SNAP_JS, [z, ZONE_SELS.get(z, DEFAULT_SELS)])
                    await close_zone(pg)
                # day state
                if tag == 'cur':
                    st = await pg.evaluate("() => ({ night: document.documentElement.classList.contains('ib-night-glow'), stops: [...document.querySelectorAll('#inbHeroWaveGrad stop')].map(s=>[getComputedStyle(s).stopColor,getComputedStyle(s).stopOpacity]) })")
                    check('A-1 주간(setInboundTheme day) — html.ib-night-glow 없음 · stop 크림(rgb(250,247,230)/rgb(249,246,231)) · opacity 0.94/1/1',
                          st['night'] is False and st['stops'][0] == ['rgb(250, 247, 230)', '0.94'] and st['stops'][1] == ['rgb(250, 247, 230)', '1'] and st['stops'][2] == ['rgb(249, 246, 231)', '1'], st)
                await ctx.close()
            # compare
            diffs = []
            for z in MAIN_ZONES:
                for sel, val in snaps['base'][z].items():
                    if sel == '__night':
                        if snaps['cur'][z][sel] is not False: diffs.append([z, sel, val, snaps['cur'][z][sel]])
                        continue
                    cur = snaps['cur'][z].get(sel)
                    if val != cur:
                        if isinstance(val, dict) and isinstance(cur, dict):
                            for k in val:
                                if val.get(k) != cur.get(k): diffs.append([z, sel, k, str(val.get(k))[:80], str(cur.get(k))[:80]])
                        else:
                            diffs.append([z, sel, str(val)[:80], str(cur)[:80]])
            check('A-2 주간 무변경 — 5개 대표 구역(INBOUND·OUTBOUND·ENV·PITCH·PROD A) 주요 요소 computed style + rect + 웨이브 stop 이 기준 7b7815b 과 100% 동일',
                  len(diffs) == 0, diffs[:12])
            if diffs:
                print('DAY DIFFS:', json.dumps(diffs[:40], ensure_ascii=False)[:3000])

        # ══ B. 야간 — PC 1440×900 관리자 · 14개 구역 전부 ═════════════════════════
        ctx = await browser.new_context(viewport={'width': 1440, 'height': 900}, device_scale_factor=1)
        pg = await ctx.new_page(); wire(pg, 'pc-admin-night')
        await pg.route(re.compile(r'^https?://'), make_route(False))
        await pg.add_init_script(init_js('admin', 'day'))
        await pg.goto(ORIGIN, wait_until='load'); await pg.wait_for_timeout(3300); await kill_pwa(pg)
        # 주간(day) 데클 엣지 증적 — setInboundTheme('day') 후 INBOUND 캡처
        await pg.evaluate("() => window.setInboundTheme('day')"); await pg.wait_for_timeout(350)
        await open_zone(pg, 'inbound', 680)
        day_shot = os.path.join(OUT, 'posco-m-day-deckle-inbound-pc-20261220.png')
        await pg.screenshot(path=day_shot)
        check('B-0a 주간 PC INBOUND 데클 엣지 증적 저장', os.path.getsize(day_shot) > 20000, day_shot)
        await close_zone(pg)
        # day → night 전환
        await pg.evaluate("() => window.setInboundTheme('night')")
        await pg.wait_for_timeout(500)
        tinfo = await pg.evaluate("() => ({ night: document.documentElement.classList.contains('ib-night-glow'), pref: localStorage.getItem('jisu-inbound-theme-pref') })")
        check('B-0 setInboundTheme(night) — html.ib-night-glow ON · pref=night', tinfo['night'] is True and tinfo['pref'] == 'night', tinfo)

        night_colors = {'pink': 'rgba(244, 114, 182, 0.34)', 'yellow': 'rgba(251, 191, 36, 0.34)', 'beige': 'rgba(214, 180, 120, 0.28)',
                        'sky': 'rgba(56, 189, 248, 0.32)', 'mint': 'rgba(52, 211, 153, 0.32)', 'purple': 'rgba(167, 139, 250, 0.34)'}
        zone_summary = []
        for z in ZONES:
            await open_zone(pg, z, 680)
            m = await pg.evaluate(NIGHT_JS, z)
            pre = 'B-PC-' + z
            ok_wave = (m.get('waveViewBox') == '0 0 480 80'
                       and m.get('waveD') == 'M0,38 C55,54 110,63 175,64.5 C220,54 305,11 380,11 C415,11 455,22 480,34 L480,80 L0,80 Z'
                       and m.get('stops') == ['rgb(12, 15, 21)', 'rgb(12, 15, 21)', 'rgb(10, 13, 19)']
                       and m.get('waveH') in ('60px',)
                       and 'inbDeckleEdge' in (m.get('fillFilter') or '') and 'inbDeckleEdge' in (m.get('rimFilter') or '')
                       and m.get('rimStroke') == 'rgba(148, 163, 184, 0.28)' and m.get('rimOpacity') == '0.9'
                       and m.get('waveLeft') == '-4px')
            ok_frame = (m.get('open') and m.get('night') and 'rgb(22, 29, 43)' in (m.get('headerBg') or '') and 'rgb(16, 21, 32)' in (m.get('headerBg') or '')
                        and 'rgba(12, 15, 21, 0.98)' in (m.get('cardBg') or '') and 'rgb(7, 9, 13)' in (m.get('cardBg') or '')
                        and m.get('cardColor') == 'rgb(241, 245, 249)')
            ok_brush = (m.get('brushCount') == 1 and m.get('brushZ') == '0' and m.get('brushPos') == 'absolute'
                        and 'rgb(11, 13, 18)' in (m.get('brushWashBg') or '') and 'rgb(23, 28, 38)' in (m.get('brushWashBg') or '')
                        and m.get('brushBlend') == 'screen' and m.get('brushOpacity') == '0.32'
                        and 'inbBrushGrain' in (m.get('brushSvgFilter') or '') and m.get('brushInBody') == 0
                        and m.get('brushRect') == m.get('headerRect'))
            ok_text = (m.get('titleLum', 0) > 0.8 and m.get('titleColor') == 'rgb(248, 250, 252)')
            # theme cards present & dark radial
            themes = m.get('themes') or []
            ok_themes = len(themes) >= 6 and all(('radial-gradient' in t['bgi'] and '17, 21, 30' in t['bgi'] and t['color'] == 'rgb(248, 250, 252)') for t in themes)
            seen = sorted(set(t['theme'] for t in themes))
            ok_theme6 = set(seen) >= {'pink', 'yellow', 'beige', 'sky', 'mint', 'purple'}
            # controls
            wc = m.get('workComplete') or {}
            wcd = m.get('workCompleteDone') or {}
            wp = m.get('workProgress') or {}
            nt = m.get('notice') or {}
            ok_ctrl = ('rgba(15, 23, 42, 0.56)' in (wc.get('bg') or '') and wc.get('color') == 'rgb(241, 245, 249)'
                       and 'rgb(59, 130, 246)' in (wcd.get('bgi') or '') and wcd.get('color') == 'rgb(255, 255, 255)'
                       and ('rgb(34, 197, 94)' in (wp.get('bgi') or '') or wp.get('bg') == 'rgb(255, 255, 255)')
                       and 'rgba(245, 158, 11, 0.16)' in (nt.get('bg') or ''))
            ok_memo = ('rgba(18, 23, 34, 0.78)' in (m.get('memoRow', {}).get('bg') or '') and m.get('memoInput', {}).get('color') == 'rgb(248, 250, 252)'
                       and m.get('memoText', {}).get('color') == 'rgb(241, 245, 249)')
            ok_photo = ((m.get('photoBtn') or {}).get('color') == 'rgb(248, 250, 252)')
            # zone specific
            zspec = True; zdetail = {}
            if z == 'inbound':
                zdetail = {
                    'log': (m.get('inboundLog') or {}).get('bg'), 'th': (m.get('inbTh') or {}).get('bg'),
                    'td': (m.get('inbTd') or {}).get('bg'), 'tdColor': (m.get('inbTd') or {}).get('color'),
                    'input': (m.get('inbInput') or {}).get('bg'), 'inputColor': (m.get('inbInput') or {}).get('color'),
                    'save': (m.get('inbSave') or {}).get('bgi'), 'sum': (m.get('inbSummary') or {}).get('bg'),
                    'saveBtn': (m.get('inbSaveBtn') or {}).get('color'), 'completeBtn': (m.get('inbCompleteBtn') or {}).get('bg'),
                    'completeColor': (m.get('inbCompleteBtn') or {}).get('color'), 'rows': m.get('rowCount'),
                }
                zspec = ('rgba(18, 23, 34, 0.78)' in (zdetail['log'] or '')
                         and zdetail['th'] == 'rgba(255, 255, 255, 0.07)' and zdetail['td'] == 'rgba(255, 255, 255, 0.04)'
                         and zdetail['tdColor'] == 'rgb(241, 245, 249)'
                         and 'rgba(10, 14, 22, 0.82)' in (zdetail['input'] or '') and zdetail['inputColor'] == 'rgb(248, 250, 252)'
                         and 'rgb(16, 185, 129)' in (zdetail['save'] or '') and zdetail['saveBtn'] == 'rgb(253, 230, 138)'
                         and zdetail['completeBtn'] == 'rgba(24, 30, 44, 0.78)' and zdetail['completeColor'] == 'rgb(241, 245, 249)'
                         and zdetail['rows'] >= 2)
            elif z == 'environment':
                zdetail = {'units': (m.get('envUnits') or {}).get('bg'), 'unit': (m.get('envUnit') or {}).get('bg'), 'unitColor': (m.get('envUnit') or {}).get('color'),
                           'work': (m.get('envUnitWork') or {}).get('bgi'), 'done': (m.get('envUnitDone') or {}).get('bgi'), 'tip': (m.get('envTip') or {}).get('color'), 'h': (m.get('envH') or {}).get('color')}
                zspec = ('rgba(18, 23, 34, 0.78)' in (zdetail['units'] or '') and zdetail['unit'] == 'rgba(255, 255, 255, 0.07)' and zdetail['unitColor'] == 'rgb(241, 245, 249)'
                         and 'rgb(16, 185, 129)' in (zdetail['work'] or '') and 'rgb(37, 99, 235)' in (zdetail['done'] or '')
                         and zdetail['tip'] == 'rgb(148, 163, 184)' and zdetail['h'] == 'rgb(248, 250, 252)')
            elif z == 'pitch':
                zdetail = {'log': (m.get('pitchLog') or {}).get('bg'), 'input': (m.get('pitchInput') or {}).get('bg'), 'inputColor': (m.get('pitchInput') or {}).get('color'),
                           'row': (m.get('pitchRow') or {}).get('color'), 'title': (m.get('pitchTitle') or {}).get('color'),
                           'save': (m.get('pitchSave') or {}).get('color'), 'complete': (m.get('pitchComplete') or {}).get('bg'), 'add': (m.get('pitchAdd') or {}).get('bg')}
                zspec = ('rgba(18, 23, 34, 0.78)' in (zdetail['log'] or '') and 'rgba(10, 14, 22, 0.82)' in (zdetail['input'] or '')
                         and zdetail['inputColor'] == 'rgb(248, 250, 252)' and zdetail['title'] == 'rgb(248, 250, 252)'
                         and zdetail['save'] == 'rgb(253, 230, 138)' and zdetail['complete'] == 'rgba(24, 30, 44, 0.78)'
                         and zdetail['add'] == 'rgba(24, 30, 44, 0.78)')
            # contrast scan
            scan = await pg.evaluate(CONTRAST_JS, z)
            ok_scan = scan.get('issues') == [] and scan.get('checked', 0) >= 5
            # one combined check per zone
            ok = ok_wave and ok_frame and ok_brush and ok_text and ok_themes and ok_theme6 and ok_ctrl and ok_memo and ok_photo and zspec and ok_scan
            zone_summary.append({'zone': z, 'ok': ok, 'checked': scan.get('checked'), 'issues': scan.get('issues'), 'dim': scan.get('dimCount'),
                                 'themes': seen, 'wave': ok_wave, 'frame': ok_frame, 'brush': ok_brush, 'text': ok_text, 'themesOk': ok_themes and ok_theme6,
                                 'ctrl': ok_ctrl, 'memo': ok_memo, 'photo': ok_photo, 'zspec': zspec, 'zdetail': zdetail})
            check(pre + ' 야간 다크 글로우 — 프레임·헤더 붓터치(차콜 wash·screen 0.32)·큰 S자 웨이브(다크 차콜 stop·데클)·타이틀·6색 카드·버튼·특이사항·대비 스캔 0건',
                  ok, {'wave': ok_wave, 'frame': ok_frame, 'brush': ok_brush, 'brushWash': (m.get('brushWashBg') or '')[:180], 'brushBlend': m.get('brushBlend'), 'brushOpacity': m.get('brushOpacity'),
                       'brushRect': m.get('brushRect'), 'headerRect': m.get('headerRect'), 'text': ok_text, 'themes': ok_themes and ok_theme6, 'ctrl': ok_ctrl, 'memo': ok_memo, 'photo': ok_photo, 'zspec': zspec,
                       'issues': scan.get('issues'), 'checked': scan.get('checked'), 'dim': scan.get('dimCount'), 'zdetail': zdetail} if not ok else {'checked': scan.get('checked'), 'dim': scan.get('dimCount')})
            if z == 'outbound':
                shot = os.path.join(OUT, 'posco-m-night-glow-outbound-pc-20261220.png')
                await pg.screenshot(path=shot)
                check('B-PC-outbound 증적 스크린샷 저장', os.path.getsize(shot) > 20000, shot)
            if z in ('inbound', 'environment', 'pitch'):
                await pg.screenshot(path='/workspace/tmp/night_qa_pc_%s.png' % z)
            await close_zone(pg)
        print('ZONE_SUMMARY:', json.dumps(zone_summary, ensure_ascii=False))

        # 픽셀 확인 — PC INBOUND 카드 영역 평균 밝기 (야간 = 어두움)
        await open_zone(pg, 'inbound', 680)
        im = await harvest_palette(pg)
        m = await pg.evaluate(NIGHT_JS, 'inbound')
        r = m['cardRect']
        card_lum = avg_lum(im, (max(0, r[0] + 14), max(0, r[1] + 14), min(1440, r[0] + r[2] - 14), min(900, r[1] + r[3] - 14)))
        check('B-PC-픽셀 — INBOUND 카드 평균 밝기 < 70 (야간 다크)', card_lum < 70, {'card_avg_lum': card_lum, 'rect': r})
        await close_zone(pg)

        # D. auto 복귀
        auto = await pg.evaluate("() => ({ ret: window.setInboundTheme('auto'), pref: localStorage.getItem('jisu-inbound-theme-pref'), night: document.documentElement.classList.contains('ib-night-glow'), kst: window.jisuInboundNightGlow.isNightKst() })")
        check('D-1 setInboundTheme(auto) 복귀 — pref=auto · KST 시각 기준 상태 일치', auto['ret'] == 'auto' and auto['pref'] == 'auto' and auto['night'] == auto['kst'], auto)
        await ctx.close()

        # ══ C. 야간 모바일 412×915 작업자 ?zone=inbound ════════════════════════
        ctx = await browser.new_context(viewport={'width': 412, 'height': 915}, device_scale_factor=2, is_mobile=True, has_touch=True)
        pg = await ctx.new_page(); wire(pg, 'm412-worker-night')
        await pg.route(re.compile(r'^https?://'), make_route(False))
        await pg.add_init_script(init_js('worker_inb', 'auto'))
        await pg.goto(ORIGIN + '?zone=inbound', wait_until='load'); await pg.wait_for_timeout(3300); await kill_pwa(pg)
        pre_auto = await pg.evaluate("() => ({ night: document.documentElement.classList.contains('ib-night-glow'), kst: window.jisuInboundNightGlow.isNightKst(), pref: localStorage.getItem('jisu-inbound-theme-pref'), wzo: document.body.classList.contains('worker-zone-only') })")
        check('C-0 모바일 작업자 로드 직후 — auto 상태가 KST 시각과 일치 · body.worker-zone-only', pre_auto['night'] == pre_auto['kst'] and pre_auto['wzo'], pre_auto)
        await pg.evaluate("() => window.setInboundTheme('day')"); await pg.wait_for_timeout(400)
        day_shot_m = os.path.join(OUT, 'posco-m-day-deckle-inbound-mobile-20261220.png')
        await pg.screenshot(path=day_shot_m)
        check('C-0b 주간 모바일 INBOUND 데클 엣지 증적 저장', os.path.getsize(day_shot_m) > 20000, day_shot_m)
        await pg.evaluate("() => window.setInboundTheme('night')")
        await pg.wait_for_timeout(500)
        m = await pg.evaluate(NIGHT_JS, 'inbound')
        scan = await pg.evaluate(CONTRAST_JS, 'inbound')
        ok_m = (m.get('open') and m.get('night') and abs(m['cardRect'][2] - 412) <= 1
                and 'rgba(12, 15, 21, 0.98)' in (m.get('cardBg') or '')
                and 'rgb(22, 29, 43)' in (m.get('headerBg') or '')
                and m.get('stops') == ['rgb(12, 15, 21)', 'rgb(12, 15, 21)', 'rgb(10, 13, 19)']
                and m.get('waveH') == '52px' and m.get('waveViewBox') == '0 0 480 80'
                and 'inbDeckleEdge' in (m.get('fillFilter') or '') and m.get('rimStroke') == 'rgba(148, 163, 184, 0.28)'
                and m.get('brushCount') == 1 and m.get('brushBlend') == 'screen' and m.get('brushOpacity') == '0.32'
                and 'rgb(11, 13, 18)' in (m.get('brushWashBg') or '') and 'inbBrushGrain' in (m.get('brushSvgFilter') or '')
                and m.get('brushRect') == m.get('headerRect')
                and m.get('inbInput', {}).get('bg') == 'rgba(10, 14, 22, 0.82)' and m.get('inbInput', {}).get('color') == 'rgb(248, 250, 252)'
                and m.get('inbSaveBtn', {}).get('color') == 'rgb(253, 230, 138)'
                and m.get('inbCompleteBtn', {}).get('bg') == 'rgba(24, 30, 44, 0.78)' and m.get('inbCompleteBtn', {}).get('color') == 'rgb(241, 245, 249)'
                and m.get('memoInput', {}).get('color') == 'rgb(248, 250, 252)'
                and scan.get('issues') == [] and scan.get('checked', 0) >= 5)
        check('C-1 모바일 412 작업자 INBOUND 야간 — 풀스크린 다크 · 헤더/웨이브(52px) 다크 · 입력/버튼/특이사항 대비 스캔 0건',
              ok_m, {'checked': scan.get('checked'), 'issues': scan.get('issues'), 'dim': scan.get('dimCount'), 'waveH': m.get('waveH'), 'card': m.get('cardRect'),
                     'inbInput': m.get('inbInput'), 'saveBtn': m.get('inbSaveBtn'), 'complete': m.get('inbCompleteBtn')} if not ok_m else {'checked': scan.get('checked'), 'dim': scan.get('dimCount')})
        shot = os.path.join(OUT, 'posco-m-night-glow-inbound-20261220.png')
        await pg.screenshot(path=shot)
        check('C-2 모바일 INBOUND 증적 스크린샷 저장', os.path.getsize(shot) > 20000, shot)
        im = await harvest_palette(pg)
        lum_card = avg_lum(im, (20, int(m['cardRect'][1]) + 150, 392, 800))
        check('C-3 픽셀 — 모바일 INBOUND 카드 본문 평균 밝기 < 70', lum_card < 70, lum_card)
        auto_m = await pg.evaluate("() => ({ ret: window.setInboundTheme('auto'), pref: localStorage.getItem('jisu-inbound-theme-pref'), night: document.documentElement.classList.contains('ib-night-glow'), kst: window.jisuInboundNightGlow.isNightKst() })")
        check('C-4 테스트 종료 전 setInboundTheme(auto) 복귀 — pref=auto · 상태 일치', auto_m['ret'] == 'auto' and auto_m['pref'] == 'auto' and auto_m['night'] == auto_m['kst'], auto_m)
        await ctx.close()

        # ══ C-5. 모바일 412×915 관리자 팝업 (OUTBOUND) — 레이아웃 그리드에서도 확인 ══
        ctx = await browser.new_context(viewport={'width': 412, 'height': 915}, device_scale_factor=2, is_mobile=True, has_touch=True)
        pg = await ctx.new_page(); wire(pg, 'm412-admin-night')
        await pg.route(re.compile(r'^https?://'), make_route(False))
        await pg.add_init_script(init_js('admin', 'night'))
        await pg.goto(ORIGIN, wait_until='load'); await pg.wait_for_timeout(3300); await kill_pwa(pg)
        await open_zone(pg, 'outbound', 680)
        m = await pg.evaluate(NIGHT_JS, 'outbound')
        scan = await pg.evaluate(CONTRAST_JS, 'outbound')
        ok_ma = (m.get('night') and m.get('open') and 'rgba(12, 15, 21, 0.98)' in (m.get('cardBg') or '')
                 and 'rgb(22, 29, 43)' in (m.get('headerBg') or '')
                 and m.get('stops') == ['rgb(12, 15, 21)', 'rgb(12, 15, 21)', 'rgb(10, 13, 19)']
                 and 'inbDeckleEdge' in (m.get('fillFilter') or '') and 'inbDeckleEdge' in (m.get('rimFilter') or '')
                 and scan.get('issues') == [] and scan.get('checked', 0) >= 5)
        check('C-5 모바일 412 관리자 팝업 OUTBOUND 야간 — 다크 카드/헤더/웨이브 · 대비 스캔 0건',
              ok_ma, {'checked': scan.get('checked'), 'issues': scan.get('issues'), 'dim': scan.get('dimCount')} if not ok_ma else {'checked': scan.get('checked'), 'dim': scan.get('dimCount')})
        await pg.evaluate("() => window.setInboundTheme('auto')")
        await ctx.close()

        await browser.close()

    # ══ E. 오류·외부 차단 ═══════════════════════════════════════════════════
    check('E-1 pageerror 0', len([e for e in errors if 'pageerror' in e]) == 0, [e for e in errors if 'pageerror' in e][:4])
    check('E-2 콘솔 error 0(차단 외부 제외)', len(errors) == 0, errors[:4])
    check('E-3 운영 DB 쓰기·실제 /api/push·ntfy 요청 0', len(firebase_posts) == 0, firebase_posts[:4])
    print('ext attempted:', len(attempted), 'blocked console:', len(blocked))
    fails = [r for r in RESULT if not r['ok']]
    print('RESULT %d/%d PASS' % (len(RESULT) - len(fails), len(RESULT)))
    if fails:
        print('FAILED:', json.dumps(fails, ensure_ascii=False)[:2500])
    print(json.dumps({'live': LIVE, 'pass': len(RESULT) - len(fails), 'total': len(RESULT), 'errors': errors[:5]}, ensure_ascii=False))
    sys.exit(1 if fails else 0)


asyncio.run(main())
