# -*- coding: utf-8 -*-
"""POSCO-M 12-21 일괄등록 파서·공지 패치 — 격리 Chromium QA (2026-12-21)

패치 zip: POSCO-M_JISU_패치_20261221-b4e8de6f... (JISU/index.html, 25d69a5 기반)
확인 항목 (PC 1440×900 · 모바일 412×915)
  PC 소스 마커 — 금주/차주/다다음주 요일·요일 범위 · 단위 앞 분수 수량(qtyFrac) · 카톡 시스템 문구 ·
                 [공지]/[특이사항] 접두사 · 요일 접두사 정리 · 톤 정규화 복원(HEAD 동일)
  PC 런타임 — ① 요일(금주/차주/다다음주 단일: 폴백+메인 · 요일 범위: 메인 parseBatch)
              ② 분수 수량(1/2 톤·3/4 파렛트·1/2 t·1/2 kg) 날짜 오인 방지 + 진짜 1/2 날짜 유지
              ③ 카톡 시스템 문구 무시(섹션 문맥 포함 · 폴백+메인)
              ④ [공지]·【공지】·(공지)·[공지사항]·[전체공지]·공지 공백 → 전체 공지(*) notice,
                 [특이사항]·【특이사항】·특이사항 공백 → memo
  PC UI — 달력 → 일괄등록 미리보기 모달에 요일·분수·공지·특이사항 6건 표시(공지/메모 태그)
  PC 비서실장 — 로컬 파싱 카드(키 없이) : 여러 날짜+요일 텍스트 → batch_schedule [적용 확인] 대기(클릭 안 함)
  모바일 412 — 관리자 화면 로드·가로 넘침 0 · 일괄등록 미리보기 · 비서실장 로컬 파싱 카드
  E  pageerror 0 · 콘솔 error 0(차단 외부 제외) · 운영 DB 쓰기·실제 /api/push·ntfy 요청 0 (모든 외부 route.abort)
  S  스크린샷 2장 — PC(일괄등록 미리보기) · 모바일 412(비서실장 파싱 카드)
  L  --live : 라이브 SHA256 일치 + 라이브 DOM 소스 마커

  로컬(기본): ORIGIN 요청을 로컬 저장소 파일로 응답(격리).
    LD_LIBRARY_PATH=/workspace/tmp/libs python3 work/batch_parser_notice_qa_20261221.py
  라이브: --live
    LD_LIBRARY_PATH=/workspace/tmp/libs python3 work/batch_parser_notice_qa_20261221.py --live
"""
import asyncio, hashlib, json, os, re, sys, time, urllib.request
from datetime import datetime, timezone, timedelta
from playwright.async_api import async_playwright

ROOT = '/workspace/repos/POSCO-M'
LIVE = '--live' in sys.argv
ORIGIN = 'https://coarfamily-cyber.github.io/POSCO-M/JISU/'
OUT = '/workspace/downloads'
os.makedirs(OUT, exist_ok=True)
RESULT = []

NOW = datetime.now(timezone.utc) + timedelta(hours=9)
KST = NOW.strftime('%Y-%m-%d')
YR = NOW.year
MM = NOW.month
DD = NOW.day
HDR = '%d/%d' % (MM, DD)
TMR = (NOW + timedelta(days=1)).strftime('%Y-%m-%d')
DOW = {'일': 0, '월': 1, '화': 2, '수': 3, '목': 4, '금': 5, '토': 6}
CUR_DOW = NOW.isoweekday() % 7          # 월=1 … 토=6, 일=0
DAYS_TO_NEXT_MON = ((1 - CUR_DOW + 7) % 7) or 7
TODAY_OFF = 6 if CUR_DOW == 0 else CUR_DOW - 1


def shift(n):
    return (NOW + timedelta(days=n)).strftime('%Y-%m-%d')


def off(d):
    return 6 if d == 0 else d - 1


def this_week(c):
    return shift(off(DOW[c]) - TODAY_OFF)


def next_week(c, extra=0):
    return shift(DAYS_TO_NEXT_MON + off(DOW[c]) + 7 * extra)


def range_ymd(a, b):
    out = []
    t = datetime.strptime(a, '%Y-%m-%d')
    e = datetime.strptime(b, '%Y-%m-%d')
    while t <= e:
        out.append(t.strftime('%Y-%m-%d'))
        t += timedelta(days=1)
    return out


Y2 = YR + 1 if MM >= 11 else YR
EXP = {
    'today': KST, 'tmr': TMR, 'hdr': HDR, 'y2': Y2, 'yr': YR,
    '금주수': this_week('수'), '차주월': next_week('월'), '차주화': next_week('화'), '차주목': next_week('목'),
    '다다음월': next_week('월', 1), '다다음수': next_week('수', 1), '다다음목': next_week('목', 1),
    '금주월': this_week('월'), '금주수r': this_week('수'), '모레': shift(2), '124': '%d-12-24' % YR,
}

SYS_LINES = ['사진', '이모티콘', '삭제된 메시지입니다', '삭제된 메시지', '음성메시지', '동영상', '보이스톡', '페이스톡', '라이브톡', '파일', '지도', '연락처', '샵검색', '카카오톡 프로필', '메시지가 삭제되었습니다']
KAKAO_SRC = '[출고]\nL1 18 TON\n' + '\n'.join(SYS_LINES)

PREVIEW_TEXT = '\n'.join([
    '금주 수요일 입고 PP 10톤',
    '차주 월요일 출고 L1 18 TON',
    '다다음주 월요일 포장 3동 5LOT',
    '12/21',
    '포장 1/2 톤',
    '[공지] 내일 14시 안전교육',
    '[특이사항] 설비 점검',
])
CHIEF_TEXT = '\n'.join([
    '12/21',
    '금주 수요일 입고 PP 10톤',
    '차주 월요일 출고 L1 18 TON',
    '12/22',
    '[공지] 연말 안전교육',
])
MOBILE_PREVIEW_TEXT = '\n'.join([
    '금주 수요일 입고 PP 10톤',
    '차주 월요일 출고 L1 18 TON',
    '포장 1/2 톤',
    '[공지] 내일 14시 안전교육',
])

MARKERS = {
    'wdRange': r'const wdRange=line.match(/^(다다음\s*주\s*|이번\s*주\s*|금\s*주\s*|다음\s*주\s*|차\s*주\s*)?',
    'wkR': r"if(wkR==='다다음주' || wkR==='다음주' || wkR==='차주'){",
    'wdDay': r'const wdDay=line.match(/^(다다음\s*주\s*|이번\s*주\s*|금\s*주\s*|다음\s*주\s*|차\s*주\s*)?',
    'wkW': r"if(wkW==='다다음주' || wkW==='다음주' || wkW==='차주'){",
    'md': r'var md = s.match(/(다다음\s*주|다음\s*주|차\s*주|이번\s*주|금\s*주)?\s*([일월화수목금토])요일/);',
    'qtyFrac': r'var qtyFrac = /\//.test(m2raw) && !/월|일/.test(m2raw) && mo < dy && mo <= 4 && dy <= 8',
    'qtyUnits': r'&& /^\s*(?:톤|ton|t(?![A-Za-z가-힣])|파렛트|파레트|팔레트|plt|lot|롯트|로트|박스|box|백|bag|개|ea|포대?|대|차|kg|키로)/i.test(afterM2);',
    'parenQty': r'if(!parenFrac && !qtyFrac){',
    'kakaoComment': '2026-12-21 — 카카오톡 시스템 문구(사진·이모티콘·삭제된 메시지 등)',
    'kakaoRe': r'삭제된\s*메시지(?:입니다)?|메시지가\s*삭제되었습니다)[.!~]*$',
    'noticeRe': r'[\[(【]\s*(?:전체\s*)?공지(?:사항)?\s*[\])】]|(?:전체\s*)?공지(?:사항)?(?=[\s:：\/\-])|[※★]\s*공지)',
    'memoRe': r'특이\s*사항\s*[\])】]|특이\s*사항(?=[\s:：\/\-])|메모\s*[:：])|인수인계|특이사항',
    'stripWeekday': r'(?:다다음\s*주|다음\s*주|차\s*주|이번\s*주|금\s*주)?\s*[일월화수목금토]요일|\d{1,2}\s*[./월]\s*\d{1,2}일?)\s+',
    'wdDayReset': 'curSectionTarget=null; curDates=null;\n            curDate=shiftYmd(dKstW,deltaW);',
    'tonRestored': r"(?:톤|ton)/gi, '$1 TON'",
    'fracComment': '2026-12-18/21 자가검증 보완',
}


def init_admin():
    return ("try{"
            "var d=new Date(Date.now()+9*3600000);"
            "sessionStorage.setItem('jisu-auto-excel-asked',d.getUTCFullYear()+'-'+String(d.getUTCMonth()+1).padStart(2,'0')+'-'+String(d.getUTCDate()).padStart(2,'0')+(d.getUTCHours()>=18?'-pm':'-am'));"
            "localStorage.setItem('jisu-admin-session-v1',JSON.stringify({role:'dev',id:'7777',sid:'qa-batch-parser-notice-20261221',device:'desktop',at:1}));"
            "localStorage.setItem('jisu-user','김지수');"
            "localStorage.removeItem('jisu-chief-key');"
            "}catch(e){}")


def check(name, ok, detail=''):
    RESULT.append({'name': name, 'ok': bool(ok), 'detail': str(detail)[:1200]})
    print(('OK   ' if ok else 'FAIL ') + name + ((' — ' + str(detail)[:240]) if detail else ''))


PREVIEW_JS = r"""() => {
  const data = (typeof window.jisuBatchPreviewData === 'function') ? window.jisuBatchPreviewData() : [];
  const groups = Array.from(document.querySelectorAll('#czBatchPreview .cz-batch-group')).map(g => ({
    title: ((g.querySelector('.cz-batch-group-title b') || {}).textContent || '').trim(),
    items: Array.from(g.querySelectorAll('.cz-batch-item')).map(it => ({
      zone: (it.querySelector('.cz-batch-zone') || {}).value || '',
      targetTag: ((it.querySelector('.cz-batch-target-tag') || {}).textContent || '').trim(),
      text: ((it.querySelector('.cz-batch-txt') || {}).textContent || '').trim(),
      notice: !!it.querySelector('.cal-tag.n'),
      memo: !!it.querySelector('.cal-tag.m'),
      off: it.classList.contains('is-off')
    }))
  }));
  const modal = document.getElementById('calModal');
  const bv = document.getElementById('czBatchView');
  return {
    data: JSON.parse(JSON.stringify(data)), groups,
    count: document.querySelectorAll('#czBatchPreview .cz-batch-item').length,
    modalOpen: !!(modal && !modal.hidden),
    batchDisplay: bv ? getComputedStyle(bv).display : null,
    overflow: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth))
  };
}"""

PROBE_JS = r"""(exp) => {
  const sh = window.jisuQuotaShield, api = window.jisuBatchApi;
  const parse = t => JSON.parse(JSON.stringify(api.parse(t, 'inbound') || [])).map(g => ({
    date: g.date,
    items: (g.items || []).map(i => ({target: i.target, kind: i.kind, text: i.text, urgent: !!i.urgent}))
  }));
  const local = t => JSON.parse(JSON.stringify(sh.localBatchItems(t, 'inbound') || []));
  const flat = gs => gs.flatMap(g => g.items.map(i => Object.assign({date: g.date}, i)));
  const out = {};
  const add = (k, ok, detail) => { out[k] = {ok: !!ok, detail: detail}; };

  /* ① 요일 단일 — 메인 */
  const w1 = flat(parse('금주 수요일 입고 PP 10톤'));
  add('mW1', w1.length === 1 && w1[0].date === exp['금주수'] && w1[0].target === 'inbound' && /PP 10 TON/.test(w1[0].text), w1);
  const w2 = flat(parse('차주 월요일 출고 L1 18 TON'));
  add('mW2', w2.length === 1 && w2[0].date === exp['차주월'] && w2[0].target === 'outbound:L1', w2);
  const w3 = flat(parse('다다음주 월요일 출고 L1 18 TON'));
  add('mW3', w3.length === 1 && w3[0].date === exp['다다음월'], w3);

  /* ① 요일 범위 — 메인 parseBatch */
  const r1 = parse('차주 화~목 포장 2동 10 LOT');
  const r1dates = r1.map(g => g.date);
  out.mR1 = {ok: r1dates.length === 3 && r1dates[0] === exp['차주화'] && r1dates[2] === exp['차주목'] && r1.every(g => g.items.some(i => i.target === 'packaging' && /10 LOT/.test(i.text))), detail: r1dates};
  const r2 = parse('다다음주 월~수 입고 PP 10톤');
  const r2d = r2.map(g => g.date);
  out.mR2 = {ok: r2d.length === 3 && r2d[0] === exp['다다음월'] && r2d[2] === exp['다다음수'], detail: r2d};
  const r3 = parse('금주 월~수 출고 L1 18 TON');
  const r3d = r3.map(g => g.date);
  out.mR3 = {ok: r3d.length === 3 && r3d[0] === exp['금주월'] && r3d[2] === exp['금주수r'], detail: r3d};

  /* 기간 범위 헤더 → 요일 헤더 → 날짜 없는 항목 : 이전 기간 범위(curDates)가 남지 않고 요일 날짜에 붙는다 */
  const rgSeq = parse('12/21~12/23\n입고 PP 10톤\n다음주 월요일 출고 L1 18 TON\n포장 2 LOT');
  const seqDates = [exp.yr + '-12-21', exp.yr + '-12-22', exp.yr + '-12-23'];
  const seqOk = seqDates.every(d => {
    const g = rgSeq.find(x => x.date === d);
    return g && g.items.some(i => /PP 10 TON/.test(i.text)) && !g.items.some(i => /2 LOT/.test(i.text));
  });
  const seqMon = rgSeq.find(x => x.date === exp['차주월']);
  const seqOk2 = !!seqMon && seqMon.items.some(i => i.target === 'outbound:L1' && /L1 18 TON/.test(i.text)) && seqMon.items.some(i => i.target === 'packaging' && /2 LOT/.test(i.text));
  out.seq = {ok: seqOk && seqOk2, detail: rgSeq.map(g => [g.date, g.items.map(i => i.text)])};

  /* ① 요일 단일 — 폴백(parseKoreanDate) + 요일 접두사 정리 */
  const lw1 = local('금주 수요일 입고 PP 10톤');
  add('lW1', lw1.length === 1 && lw1[0].date === exp['금주수'] && /입고 PP 10 TON/.test(lw1[0].text) && !/요일/.test(lw1[0].text), lw1);
  const lw2 = local('차주 월요일 출고 L1 18 TON');
  add('lW2', lw2.length === 1 && lw2[0].date === exp['차주월'] && lw2[0].target === 'outbound:L1' && !/요일/.test(lw2[0].text), lw2);
  const lw3 = local('다다음주 목요일 포장 3동 5LOT');
  add('lW3', lw3.length === 1 && lw3[0].date === exp['다다음목'] && lw3[0].target === 'packaging-d' && /5 LOT/.test(lw3[0].text) && !/요일/.test(lw3[0].text), lw3);

  /* ② 단위 앞 분수 수량 — 날짜가 아니다 */
  const f1 = local(exp['hdr'] + '\n포장 1/2 톤');
  add('lF1', f1.length === 1 && f1[0].date === exp['today'] && /1\/2 TON/.test(f1[0].text), f1);
  const f2 = local(exp['hdr'] + '\n출고 3/4 파렛트');
  add('lF2', f2.length === 1 && f2[0].date === exp['today'] && /3\/4 PLT/.test(f2[0].text), f2);
  const f3 = local(exp['hdr'] + '\n출고 1/2 t');
  add('lF3', f3.length === 1 && f3[0].date === exp['today'] && /1\/2 TON/.test(f3[0].text), f3);
  const f4 = local(exp['hdr'] + '\n입고 1/2 kg');
  add('lF4', f4.length === 1 && f4[0].date === exp['today'], f4);
  const fr1 = local(exp['hdr'] + '\n1/2 출고 L1 18 TON');
  add('lFR', fr1.length === 1 && fr1[0].date === (exp['y2'] + '-01-02'), fr1);
  const mf1 = flat(parse(exp['hdr'] + '\n포장 1/2 톤'));
  add('mF1', mf1.length === 1 && mf1[0].date === exp['today'] && /1\/2 TON/.test(mf1[0].text), mf1);
  const mf2 = flat(parse(exp['hdr'] + '\n출고 3/4 파렛트'));
  add('mF2', mf2.length === 1 && mf2[0].date === exp['today'], mf2);
  const mfr = flat(parse(exp['hdr'] + '\n1/2 출고 L1 18 TON'));
  add('mFR', mfr.length === 1 && mfr[0].date === (exp['y2'] + '-01-02'), mfr);

  /* ③ 카톡 시스템 문구 무시 */
  const lk = local(exp.kakao);
  add('lK', lk.length === 1 && lk[0].target === 'outbound:L1' && /L1 18 TON/.test(lk[0].text), lk);
  const mk = flat(parse(exp.kakao));
  add('mK', mk.length === 1 && /L1 18 TON/.test(mk[0].text), mk);
  const lk2 = local('[포장]\n사진\n포장 2동 10 LOT');
  add('lK2', lk2.length === 1 && /10 LOT/.test(lk2[0].text), lk2);
  const lk3 = local('입고 사진 PP 10톤');
  add('lK3', lk3.length === 1 && lk3[0].target === 'inbound', lk3);

  /* ④ 공지 / 특이사항 접두사 */
  const notices = [
    ['[공지] 내일 14시 안전교육', exp['tmr']],
    ['【공지】 오늘 안전교육', exp['today']],
    ['(공지) 내일 점검', exp['tmr']],
    ['[공지사항] 모레 교육', exp['모레']],
    ['[전체공지] 오늘 전체 교육', exp['today']],
    ['공지 안전교육', exp['today']],
    ['공지사항 모레 점검', exp['모레']],
    ['※ 공지 12/24 긴급 점검', exp['124']]
  ];
  const nBad = [];
  notices.forEach(([t, d]) => {
    const r = local(t);
    const ok = r.length === 1 && r[0].target === '*' && r[0].kind === 'notice' && r[0].date === d;
    if (!ok) nBad.push([t, r]);
  });
  out.lN = {ok: nBad.length === 0, detail: nBad.length ? nBad : '8/8'};
  const mBad = [];
  ['[공지] 내일 14시 안전교육', '【공지】 오늘 안전교육', '(공지) 내일 점검', '[공지사항] 모레 교육', '공지 안전교육'].forEach(t => {
    const r = flat(parse(t));
    if (!(r.length === 1 && r[0].target === '*' && r[0].kind === 'notice')) mBad.push([t, r]);
  });
  out.mN = {ok: mBad.length === 0, detail: mBad.length ? mBad : '5/5'};
  const memos = ['[특이사항] 오늘 설비 점검', '【특이사항】 위험 구역 접근 금지', '특이사항 점검 필요', '특이사항: 점검 필요'];
  const meBad = [];
  memos.forEach(t => {
    const r = local(t);
    if (!(r.length === 1 && r[0].target === 'memo' && r[0].kind === 'memo')) meBad.push([t, r]);
  });
  out.lM = {ok: meBad.length === 0, detail: meBad.length ? meBad : '4/4'};
  const mmBad = [];
  memos.forEach(t => {
    const r = flat(parse(t));
    if (!(r.length === 1 && r[0].kind === 'memo')) mmBad.push([t, r]);
  });
  out.mM = {ok: mmBad.length === 0, detail: mmBad.length ? mmBad : '4/4'};

  return out;
}"""


async def main():
    errors, blocked, attempted = [], [], []

    async def route_handler(route):
        req = route.request
        u = req.url
        if LIVE:
            if u.startswith(ORIGIN):
                await route.continue_()
                return
        else:
            if u.startswith(ORIGIN):
                rel = u[len(ORIGIN):].split('?')[0].split('#')[0] or 'index.html'
                fp = os.path.join(ROOT, 'JISU', rel)
                if os.path.isfile(fp):
                    ct = 'text/html; charset=utf-8' if fp.endswith('.html') else ('application/javascript; charset=utf-8' if fp.endswith('.js') else ('application/json' if fp.endswith('.json') or fp.endswith('.webmanifest') else 'application/octet-stream'))
                    with open(fp, 'rb') as f:
                        await route.fulfill(status=200, content_type=ct, body=f.read())
                    return
        if u.startswith(('data:', 'blob:', 'about:')):
            await route.continue_()
            return
        attempted.append({'m': req.method, 'u': u[:200]})
        await route.abort()

    def wire(pg, tag):
        pg.on('pageerror', lambda e, t=tag: errors.append('%s-pageerror: %s' % (t, e)))

        def on_console(m, t=tag):
            if m.type == 'error':
                txt = m.text[:200]
                if 'Failed to load resource' in txt or 'ERR_FAILED' in txt or 'net::ERR' in txt or 'ERR_ABORTED' in txt:
                    blocked.append('%s: %s' % (t, txt))
                else:
                    errors.append('%s-console: %s' % (t, txt))
        pg.on('console', on_console)

    async def kill_pwa(pg):
        try:
            await pg.evaluate("() => { const b = document.getElementById('jisuPwaBanner'); if (b && b.parentNode) b.parentNode.removeChild(b); }")
        except Exception:
            pass

    async def new_page(browser, tag, vp, mobile):
        ctx = await browser.new_context(viewport=vp, device_scale_factor=2 if mobile else 1, is_mobile=mobile, has_touch=mobile)
        pg = await ctx.new_page()
        wire(pg, tag)
        await pg.route(re.compile(r'^https?://'), route_handler)
        await pg.add_init_script(init_admin())
        await pg.goto(ORIGIN, wait_until='load')
        await pg.wait_for_timeout(4200)
        await kill_pwa(pg)
        await pg.wait_for_timeout(350)
        return ctx, pg

    async def open_batch(pg):
        await pg.evaluate("() => { const c = document.getElementById('liveClock'); if (c) c.click(); }")
        await pg.wait_for_timeout(500)
        await pg.evaluate("() => { if (window.jisuSetBatchView) window.jisuSetBatchView(true); }")
        await pg.wait_for_timeout(500)

    async def set_text(pg, txt, wait=700):
        await pg.evaluate("""(t) => {
          const ta = document.getElementById('czBatchText');
          ta.value = t;
          ta.dispatchEvent(new Event('input', { bubbles: true }));
        }""", txt)
        await pg.wait_for_timeout(wait)
        return await pg.evaluate(PREVIEW_JS)

    async def chief_ask(pg, txt):
        return await pg.evaluate(r"""async (t) => {
          if (window.jisuChief && window.jisuChief.open) window.jisuChief.open();
          const ok = await window.jisuChief.ask(t);
          await new Promise(r => setTimeout(r, 400));
          const pend = JSON.parse(JSON.stringify(window.jisuChief.getPending() || []));
          const last = Array.from(document.querySelectorAll('#cbMsgs > *')).slice(-3).map(x => ({
            cls: x.className || '', text: (x.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 400)
          }));
          return {
            ok, pend, last,
            open: (document.getElementById('chiefBubble') || {}).getAttribute ? document.getElementById('chiefBubble').getAttribute('aria-hidden') : null,
            overflow: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth))
          };
        }""", txt)

    async with async_playwright() as p:
        browser = await p.chromium.launch(args=['--no-sandbox'])
        exp = dict(EXP)
        exp['kakao'] = KAKAO_SRC

        # ══ A. PC 1440×900 관리자 ═════════════════════════════════════════════
        ctx, pg = await new_page(browser, 'pc', {'width': 1440, 'height': 900}, False)
        title = await pg.title()
        check('PC-1 페이지 로드 — 제목 "지수 통합 관제 상황실"', '지수 통합 관제 상황실' in title, title)

        mk = await pg.evaluate("""(ms) => {
          const s = Array.from(document.scripts).map(x => x.textContent || '').join('\\n');
          const meta = document.querySelector('meta[name="jisu-build"]');
          const out = {};
          for (const k in ms) out[k] = s.indexOf(ms[k]) >= 0;
          out._build = meta ? meta.content : null;
          out._hasApi = !!(window.jisuBatchApi && typeof window.jisuBatchApi.parse === 'function');
          out._hasLocal = !!(window.jisuQuotaShield && typeof window.jisuQuotaShield.localBatchItems === 'function');
          out._chiefBridge = !!(window.jisuChiefBridge && typeof window.jisuChiefBridge.parseBatch === 'function');
          out._chiefBridgeSame = !!(window.jisuChiefBridge && window.jisuBatchApi && window.jisuChiefBridge.parseBatch === window.jisuBatchApi.parse);
          return out;
        }""", MARKERS)
        mk_items = {k: v for k, v in mk.items() if not k.startswith('_')}
        check('PC-2 소스 마커 15종 — 요일 확장·qtyFrac·카톡 시스템 문구·공지/특이사항 접두사·요일 접두사 정리·요일 헤더 범위 초기화·톤 복원',
              all(mk_items.values()), mk_items)
        check('PC-3 API 노출 — jisuBatchApi.parse · localBatchItems · jisuChiefBridge.parseBatch 동일 · jisu-build 유지',
              mk['_hasApi'] and mk['_hasLocal'] and mk['_chiefBridge'] and mk['_chiefBridgeSame'] and mk['_build'] == '202612161040',
              {k: mk[k] for k in ('_hasApi', '_hasLocal', '_chiefBridge', '_chiefBridgeSame', '_build')})

        pr = await pg.evaluate(PROBE_JS, exp)
        labels = {
            'mW1': '메인 금주 수요일 → 이번 주 수요일', 'mW2': '메인 차주 월요일 → 다음 주 월요일', 'mW3': '메인 다다음주 월요일 → +7일',
            'mR1': '메인 차주 화~목 범위 3일', 'mR2': '메인 다다음주 월~수 범위 3일', 'mR3': '메인 금주 월~수 범위 3일',
            'lW1': '폴백 금주 수요일 + 요일 접두사 정리', 'lW2': '폴백 차주 월요일 + 요일 접두사 정리', 'lW3': '폴백 다다음주 목요일',
            'seq': '기간 범위 → 요일 헤더 → 후속 항목 요일 날짜에 붙음(이전 범위 누수 0)',
            'lF1': '폴백 1/2 톤 → 날짜 아님', 'lF2': '폴백 3/4 파렛트 → 날짜 아님', 'lF3': '폴백 1/2 t → 날짜 아님', 'lF4': '폴백 1/2 kg → 날짜 아님',
            'lFR': '폴백 진짜 날짜 1/2 → 내년 1/2 유지', 'mF1': '메인 1/2 톤 → 날짜 아님', 'mF2': '메인 3/4 파렛트 → 날짜 아님',
            'mFR': '메인 진짜 날짜 1/2 → 유지',
            'lK': '폴백 카톡 시스템 문구 무시(섹션 문맥)', 'mK': '메인 카톡 시스템 문구 무시', 'lK2': '섹션 포장 아래 사진 줄 무시', 'lK3': '단어 일부 겹치는 작업 줄 유지',
            'lN': '폴백 공지 접두사 8종 → * notice', 'mN': '메인 공지 접두사 5종 → * notice',
            'lM': '폴백 특이사항 접두사 4종 → memo', 'mM': '메인 특이사항 접두사 4종 → memo',
        }
        for k, lab in labels.items():
            r = pr.get(k) or {}
            check('PC-RT ' + lab, bool(r.get('ok')), r.get('detail'))

        await open_batch(pg)
        p0 = await pg.evaluate(PREVIEW_JS)
        check('PC-UI1 달력·일괄등록 미리보기 모달 열림', p0['modalOpen'] and p0['batchDisplay'] != 'none', {'modal': p0['modalOpen'], 'disp': p0['batchDisplay']})

        pv = await set_text(pg, PREVIEW_TEXT)
        prows = [(g['date'], i) for g in pv['data'] for i in g['items']]
        def has_item(date, target, text_sub, kind=None):
            for d, i in prows:
                if d == date and i['target'] == target and text_sub in i['text'] and (kind is None or i.get('kind') == kind):
                    return True
            return False
        ok_pv = (pv['count'] == 6 and len(prows) == 6
                 and has_item(EXP['금주수'], 'inbound', 'PP 10 TON')
                 and has_item(EXP['차주월'], 'outbound:L1', 'L1 18 TON')
                 and has_item(EXP['다다음월'], 'packaging-d', '5 LOT')
                 and has_item(EXP['today'], 'packaging', '1/2 TON')
                 and has_item(EXP['tmr'], '*', '14시 안전교육', 'notice')
                 and any(i.get('kind') == 'memo' and '설비 점검' in i['text'] for d, i in prows)
                 and not any(d.endswith('-01-02') or d.endswith('-03-04') for d, i in prows))
        check('PC-UI2 미리보기 6건 — 요일 날짜(금주 수·차주 월·다다음주 월) · 1/2 톤 오늘 · [공지] 내일 전체공지 · [특이사항] 메모',
              ok_pv, {'dates': [g['date'] for g in pv['data']], 'items': [(d, i['target'], i.get('kind'), i['text']) for d, i in prows]})
        dom_items = [i for g in pv['groups'] for i in g['items']]
        check('PC-UI3 미리보기 DOM — 공지 태그·메모 태그 표시 · 가로 넘침 0',
              any(i['notice'] for i in dom_items) and any(i['memo'] for i in dom_items) and pv['overflow'] == 0,
              {'count': pv['count'], 'notice': any(i['notice'] for i in dom_items), 'memo': any(i['memo'] for i in dom_items), 'over': pv['overflow']})

        await pg.evaluate("() => { const v = document.getElementById('czBatchView'); if (v && v.scrollIntoView) v.scrollIntoView({ block: 'start' }); const pv = document.getElementById('czBatchPreview'); if (pv) pv.scrollTop = 0; }")
        await pg.wait_for_timeout(350)
        shot_pc = os.path.join(OUT, 'posco-m-batch-parser-notice-pc-20261221.png')
        await pg.screenshot(path=shot_pc)
        check('S-1 PC 1440×900 일괄등록 미리보기 스크린샷 저장', os.path.getsize(shot_pc) > 10000, shot_pc)

        ch = await chief_ask(pg, CHIEF_TEXT)
        pend = ch.get('pend') or []
        act = pend[0] if pend else {}
        parsed = act.get('parsed') or []
        citems = [(g['date'], i['target'], i.get('kind'), i['text']) for g in parsed for i in g['items']]
        ok_ch = (ch.get('ok') is True and len(pend) == 1 and act.get('type') == 'batch_schedule' and act.get('count') == 3
                 and any(d == EXP['tmr'] and t == '*' and k == 'notice' and '연말 안전교육' in x for d, t, k, x in citems)
                 and any(d == EXP['금주수'] and t == 'inbound' and 'PP 10 TON' in x for d, t, k, x in citems)
                 and any(d == EXP['차주월'] and t == 'outbound:L1' and 'L1 18 TON' in x for d, t, k, x in citems)
                 and any('총 3건' in m['text'] and '일괄등록' in m['text'] for m in ch.get('last', []))
                 and any('[적용 확인]' in m['text'] or '적용 확인' in m['text'] for m in ch.get('last', [])))
        check('PC-CHIEF 비서실장 로컬 파싱 카드 — 여러 날짜+요일 → batch_schedule 3건 대기(공지·금주 수·차주 월) · [적용 확인] 표시(클릭 안 함)',
              ok_ch, {'pend': [(act.get('type'), act.get('count'), citems)], 'last': [m['text'][:140] for m in ch.get('last', [])]})
        check('PC-OVF PC 가로 넘침 0', pv['overflow'] == 0 and ch.get('overflow') == 0, {'preview': pv['overflow'], 'chief': ch.get('overflow')})
        await ctx.close()

        # ══ B. 모바일 412×915 관리자 ══════════════════════════════════════════════
        ctx, pg = await new_page(browser, 'm412', {'width': 412, 'height': 915}, True)
        mid = await pg.evaluate("""() => ({
          workerOnly: document.documentElement.classList.contains('worker-zone-only') || document.body.classList.contains('worker-zone-only'),
          over: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth)),
          hasApi: !!(window.jisuBatchApi && window.jisuBatchApi.parse && window.jisuQuotaShield && window.jisuQuotaShield.localBatchItems)
        })""")
        check('M-1 412×915 관리자 화면 로드(worker-zone-only 아님) · API 노출 · 가로 넘침 0',
              mid['workerOnly'] is False and mid['hasApi'] and mid['over'] == 0, mid)

        await open_batch(pg)
        pm = await set_text(pg, MOBILE_PREVIEW_TEXT, wait=800)
        mrows = [(g['date'], i) for g in pm['data'] for i in g['items']]
        ok_m = (pm['modalOpen'] and pm['overflow'] == 0 and pm['count'] == 4
                and any(d == EXP['금주수'] and i['target'] == 'inbound' and 'PP 10 TON' in i['text'] for d, i in mrows)
                and any(d == EXP['차주월'] and i['target'] == 'outbound:L1' and 'L1 18 TON' in i['text'] for d, i in mrows)
                and any(i['target'] == 'packaging' and '1/2 TON' in i['text'] for d, i in mrows)
                and any(d == EXP['tmr'] and i['target'] == '*' and i.get('kind') == 'notice' for d, i in mrows)
                and not any(d.endswith('-01-02') for d, i in mrows))
        check('M-2 412 일괄등록 미리보기 — 4건(금주 수·차주 월·1/2 톤·[공지] 내일) · 가로 넘침 0',
              ok_m, {'count': pm['count'], 'over': pm['overflow'], 'items': [(d, i['target'], i.get('kind'), i['text']) for d, i in mrows]})

        # 미리보기 닫고 비서실장 파싱 카드(스크린샷용)
        await pg.evaluate("() => { const c = document.getElementById('calClose'); if (c) c.click(); }")
        await pg.wait_for_timeout(450)
        mc = await chief_ask(pg, CHIEF_TEXT)
        mpend = mc.get('pend') or []
        mact = mpend[0] if mpend else {}
        mparsed = mact.get('parsed') or []
        mcitems = [(g['date'], i['target'], i.get('kind'), i['text']) for g in mparsed for i in g['items']]
        ok_mc = (mc.get('ok') is True and len(mpend) == 1 and mact.get('type') == 'batch_schedule' and mact.get('count') == 3
                 and any(d == EXP['금주수'] and t == 'inbound' for d, t, k, x in mcitems)
                 and any(d == EXP['차주월'] and t == 'outbound:L1' for d, t, k, x in mcitems)
                 and any(d == EXP['tmr'] and t == '*' and k == 'notice' for d, t, k, x in mcitems)
                 and any('총 3건' in m['text'] for m in mc.get('last', []))
                 and mc.get('overflow') == 0)
        check('M-3 412 비서실장 로컬 파싱 카드 — 3건(공지 12/22·금주 수 입고·차주 월 출고 L1) · 가로 넘침 0',
              ok_mc, {'pend': [(mact.get('type'), mact.get('count'), mcitems)], 'last': [m['text'][:140] for m in mc.get('last', [])], 'over': mc.get('overflow')})
        await pg.wait_for_timeout(500)
        shot_m = os.path.join(OUT, 'posco-m-batch-parser-notice-mobile-412-20261221.png')
        await pg.screenshot(path=shot_m)
        check('S-2 모바일 412×915 비서실장 파싱 카드 스크린샷 저장', os.path.getsize(shot_m) > 10000, shot_m)
        await ctx.close()
        await browser.close()

    # ══ 라이브 검증 ══════════════════════════════════════════════════════════
    if LIVE:
        req = urllib.request.Request(ORIGIN + 'index.html?qa=' + str(int(time.time())), headers={'User-Agent': 'Mozilla/5.0', 'Cache-Control': 'no-cache'})
        live_html = urllib.request.urlopen(req, timeout=40).read()
        local_html = open(os.path.join(ROOT, 'JISU/index.html'), 'rb').read()
        check('L-1 라이브 SHA256 == 로컬 JISU/index.html', hashlib.sha256(live_html).hexdigest() == hashlib.sha256(local_html).hexdigest(),
              {'live': hashlib.sha256(live_html).hexdigest()[:20], 'local': hashlib.sha256(local_html).hexdigest()[:20], 'bytes': len(live_html)})
        txt = live_html.decode('utf-8', 'replace')
        live_mk = {k: (v in txt) for k, v in MARKERS.items()}
        check('L-2 라이브 소스 마커 15종', all(live_mk.values()), live_mk)

    # ══ 환경 검증 ═══════════════════════════════════════════════════════════
    skip_hosts = ('fonts.googleapis.com', 'fonts.gstatic.com', 'wttr.in', 'api.met.no', 'generativelanguage.googleapis.com')
    push_attempts = [a for a in attempted if any(k in a['u'] for k in ('/api/push', 'ntfy.sh'))]
    db_write_attempts = [a for a in attempted if a['m'] in ('PUT', 'POST', 'PATCH', 'DELETE') and ('firebase' in a['u'] or 'firebasedatabase' in a['u'])]
    check('E-1 pageerror 0 · 콘솔 error 0(차단 외부 제외)', len(errors) == 0, errors[:5])
    check('E-2 운영 DB 쓰기·실제 /api/push·ntfy 요청 0 (모든 외부 route.abort — 서버 도달 없음)',
          len(push_attempts) == 0 and len(db_write_attempts) == 0,
          {'blocked_total': len(attempted), 'push': push_attempts[:3], 'db_write': db_write_attempts[:3]})

    outj = os.path.join(OUT, 'posco-m-batch-parser-notice-qa-%s-20261221.json' % ('live' if LIVE else 'local'))
    with open(outj, 'w', encoding='utf-8') as f:
        json.dump({'live': LIVE, 'url': ORIGIN, 'kst': KST, 'expect': EXP, 'result': RESULT, 'errors': errors, 'blocked': blocked[:20], 'attempted': attempted[:60]}, f, ensure_ascii=False, indent=1)
    fails = [r for r in RESULT if not r['ok']]
    print('\n== %s %d checks · %d PASS · %d FAIL ==' % ('LIVE' if LIVE else 'LOCAL', len(RESULT), len(RESULT) - len(fails), len(fails)))
    for r in fails[:25]:
        print('FAILED:', r['name'], r['detail'][:300])
    print('result json:', outj)
    sys.exit(0 if not fails else 1)


if __name__ == '__main__':
    asyncio.run(main())
