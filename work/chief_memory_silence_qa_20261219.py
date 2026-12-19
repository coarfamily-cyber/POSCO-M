# -*- coding: utf-8 -*-
"""POSCO-M 비서실장 기억·침묵 고도화 — 격리 Chromium 라이브/로컬 자가검증 (2026-12-19)

확인 항목 (PC 1440×900 · 모바일 412×915)
  A. 기억 — 하위 호환(untagged 자동 분류)·3종 분류·프롬프트 예산(고정/절차/고신뢰 우선)
  B. 오염 방지 — 단발성 극단 피드백 격리·반복/명시 확인 승격·롤백
  C. 압축(Dreaming) — 중복 병합·14일 초과 비고정 이력 정리·상충 지시 superseded·고정 보호
  D. 낄끼빠빠 침묵 — 해결 건 침묵·조용한 시간·critical 통과·쿨다운·시간당/일일 빈도 제한·applySilence 필터
  E. d992964 구역 사진 안내 보존 — jisuPhotoMeta.summary · snapshot.photos · snapshotBrief · localAnswer · greeting 📷
  F. selfAudit 15/15 PASS · engineVersion v6 · pageerror 0 · 콘솔 error 0
  G. 운영 DB 쓰기·푸시·ntfy 발신 0 (github.io 밖 http(s) 전부 차단, 차단 전 시도 기준)
  H. 스크린샷 증적

  LD_LIBRARY_PATH=/workspace/tmp/libs python3 work/chief_memory_silence_qa_20261219.py [--live]
"""
import asyncio, json, os, re, sys
from playwright.async_api import async_playwright

ROOT = '/workspace/repos/POSCO-M'
IDX_LOCAL = 'file://' + ROOT + '/JISU/index.html'
IDX_LIVE = 'https://coarfamily-cyber.github.io/POSCO-M/JISU/'
LIVE_MODE = '--live' in sys.argv
IDX = IDX_LIVE if LIVE_MODE else IDX_LOCAL
OUT = '/workspace/downloads'
os.makedirs(OUT, exist_ok=True)
RESULT = []


def check(name, ok, detail=''):
    RESULT.append({'name': name, 'ok': bool(ok), 'detail': str(detail)[:600]})
    print(('OK   ' if ok else 'FAIL ') + name + ((' — ' + str(detail)[:260]) if detail else ''))


INIT_JS = r"""
try {
  localStorage.setItem('jisu-admin-session-v1', JSON.stringify({role:'dev', id:'7777', sid:'qa-memory-silence-20261219', device:'desktop', at:Date.now()}));
  localStorage.setItem('jisu-user', '김지수');
  var d = new Date(Date.now() + 9*3600000);
  var y = d.getUTCFullYear(), m = String(d.getUTCMonth()+1).padStart(2,'0'), da = String(d.getUTCDate()).padStart(2,'0'), hh = d.getUTCHours();
  if (hh >= 8) sessionStorage.setItem('jisu-auto-excel-asked', y+'-'+m+'-'+da+(hh>=18?'-pm':'-am'));
  var day = y + '-' + m + '-' + da;
  var md = m + '. ' + da + '. ';
  /* 기존 untagged 영구 기억(하위 호환 검증용) */
  localStorage.setItem('jisu-chief-memory-v1', JSON.stringify([
    {id:'mem_1', text:'똥백은 포장으로 기억해', at:'2026-12-07'},
    {id:'mem_2', text:'12/15 3동 집진기 센서 지연됨', at:'2026-12-15'},
    {id:'mem_3', text:'출고 상차 전 반드시 계근 확인해', at:'2026-12-16'}
  ]));
  localStorage.setItem('jisu-playbook-v1', JSON.stringify([]));
  /* d992964 구역 사진 안내 보존 검증용 사진 메타 */
  var now = Date.now();
  localStorage.setItem('jisu-photo-meta-v1', JSON.stringify({ v:1, day:day, photos:[
    {id:'zn-a', zone:'inbound', day:day, at:md+'12:34', ts:now-600000},
    {id:'zn-b', zone:'inbound', day:day, at:md+'12:40', ts:now-300000},
    {id:'zn-c', zone:'packaging-d', day:day, at:md+'12:50', ts:now-60000}
  ]}));
  localStorage.setItem('jisu-photo-seen-v1', JSON.stringify({ v:1, seen:{ ['inbound:zn-a']: now } }));
  /* 작업 목록 — 침묵 가드 해결 건/미해결 건 */
  localStorage.setItem('jisu-commands-v1', JSON.stringify([
    {id:'cmd_done', target:'outbound', kind:'instruction', text:'완료 작업', at:md+'08:00', day:day, completed:true},
    {id:'cmd_open', target:'outbound', kind:'instruction', text:'미해결 작업', at:md+'08:10', day:day, completed:false, closed:false}
  ]));
  localStorage.setItem('jisu-memos-v1', JSON.stringify([]));
} catch(e) {}
"""


async def main():
    errors, blocked, attempted = [], [], []

    async def route_handler(route):
        u = route.request.url
        if u.startswith(('file://', 'data:', 'blob:')) or (LIVE_MODE and u.startswith('https://coarfamily-cyber.github.io/')):
            await route.continue_()
        else:
            attempted.append({'m': route.request.method, 'u': u[:220]})
            await route.abort()

    async with async_playwright() as p:
        browser = await p.chromium.launch(args=['--no-sandbox'])
        for vw, vh, tag in [(1440, 900, 'pc'), (412, 915, '412')]:
            ctx = await browser.new_context(viewport={'width': vw, 'height': vh}, device_scale_factor=1,
                                            is_mobile=(tag == '412'), has_touch=(tag == '412'))
            pg = await ctx.new_page()
            pg.on('pageerror', lambda e, t=tag: errors.append('%s-pageerror: %s' % (t, e)))

            def on_console(m, t=tag):
                if m.type == 'error':
                    txt = m.text[:200]
                    if 'Failed to load resource' in txt or 'ERR_FAILED' in txt or 'net::ERR' in txt:
                        blocked.append('%s: %s' % (t, txt))
                    elif (not LIVE_MODE) and ('CORS policy' in txt or 'Fetch API cannot load' in txt or 'Cross origin requests are only supported' in txt):
                        blocked.append('%s(file:// CORS): %s' % (t, txt[:120]))
                    else:
                        errors.append('%s-console: %s' % (t, txt))
            pg.on('console', on_console)
            await pg.route(re.compile(r'^https?://'), route_handler)
            await pg.add_init_script(INIT_JS)
            await pg.goto(IDX + ('?qa=1' if LIVE_MODE else ''), wait_until='load')
            await pg.wait_for_timeout(3200)

            # A. 기억 — 하위 호환 + 3종 분류 + 프롬프트 예산
            a = await pg.evaluate("""() => {
              var t = window.jisuChiefTest;
              if (!t) return { missing: true };
              var legacy = t.loadChiefMemory();
              var prompt0 = t.buildChiefMemoryPrompt();
              var types = [
                t.classifyChiefMemoryType('어제 야간 교대 때 2호기 고장 발생'),
                t.classifyChiefMemoryType('B동 피치 저장탱크 용량은 50톤'),
                t.classifyChiefMemoryType('톤백 입고 검수 후 먼저 출고 우선 배정해')
              ];
              t.addChiefMemory('핵심 출고 기준: 삼성 물량 항상 최우선', { pinned: true, confirmed: true, source: 'admin', evidence: '12/18 주간회의 확정' });
              for (var i = 1; i <= 15; i++) {
                t.addChiefMemory('참고 사실 항목 번호 ' + i + ' 테스트용 문장 길이를 조금 길게 채워 넣는다', { type: 'semantic', source: 'field-note' });
              }
              var budgeted = t.buildChiefMemoryPrompt({ maxLines: 10, maxChars: 420 });
              return {
                legacyLen: legacy.length,
                legacyTypes: legacy.map(function(m){ return m.type; }),
                legacySrc: legacy[0] && legacy[0].source,
                prompt0Head: prompt0.slice(0, 260),
                types: types,
                budgetLines: budgeted.split('\\n').length,
                budgetLen: budgeted.length,
                budgeted: budgeted
              };
            }""")
            check('%s-A1 하위 호환 — untagged 기억 3건 자동 분류(절차/이력/절차)·source=legacy' % tag,
                  not a.get('missing') and a.get('legacyLen') == 3 and a.get('legacyTypes') == ['procedural', 'episodic', 'procedural']
                  and a.get('legacySrc') == 'legacy', a.get('legacyTypes') or a)
            check('%s-A2 프롬프트에 [절차]·[이력] 태그와 기존 문구 유지' % tag,
                  '[절차]' in (a.get('prompt0Head') or '') or '[이력]' in (a.get('prompt0Head') or ''), a.get('prompt0Head'))
            check('%s-A3 3종 분류 — 이력/사실/절차' % tag, a.get('types') == ['episodic', 'semantic', 'procedural'], a.get('types'))
            check('%s-A4 예산 절단 — 줄<=10·문자<=420, 고정 항목·[절차·고정]·근거 보존' % tag,
                  a.get('budgetLines', 99) <= 10 and a.get('budgetLen', 9999) <= 420
                  and '핵심 출고 기준: 삼성 물량 항상 최우선' in (a.get('budgeted') or '')
                  and '[절차·고정]' in (a.get('budgeted') or '')
                  and '근거: 12/18 주간회의 확정' in (a.get('budgeted') or ''),
                  {'lines': a.get('budgetLines'), 'len': a.get('budgetLen')})

            # B. 오염 방지 가드레일 · 롤백
            b = await pg.evaluate("""() => {
              var t = window.jisuChiefTest;
              t.addChiefMemory('접속사 다 빼고 절대 쓰지 마', { source: 'feedback' });
              var mems = t.loadChiefMemory();
              var bad = mems.find(function(m){ return m.text.indexOf('접속사 다 빼') >= 0; }) || {};
              var pb1 = window.jisuPlaybook.list().some(function(p){ return String(p.rule).indexOf('접속사 다 빼') >= 0; });
              t.addChiefMemory('앞으로 피치 검수는 오후에 먼저 진행해', { source: 'user-chat' });
              var pb2 = window.jisuPlaybook.list().some(function(p){ return String(p.rule).indexOf('피치 검수') >= 0; });
              t.addChiefMemory('앞으로 피치 검수는 오후에 먼저 진행해', { source: 'user-chat' });
              var promoted = window.jisuPlaybook.list().find(function(p){ return String(p.rule).indexOf('피치 검수') >= 0; }) || null;
              var rb = promoted ? t.rollbackChiefMemory(promoted.id) : { ok: false };
              var afterRb = promoted ? t.loadChiefMemory().find(function(m){ return m.id === promoted.sourceMemId; }) : null;
              var stillPb = promoted ? window.jisuPlaybook.list().some(function(p){ return p.id === promoted.id; }) : null;
              return {
                badStatus: bad.status, badReason: bad.quarantineReason, pbAfterExtreme: pb1,
                promotedAfterOnce: pb2,
                promoted: promoted ? { id: promoted.id, sourceMemId: promoted.sourceMemId, hits: promoted.hits } : null,
                rb: rb, afterRbStatus: afterRb && afterRb.status, stillPb: stillPb
              };
            }""")
            check('%s-B1 단발성 극단 피드백 격리(candidate/extreme-single-feedback) · 플레이북 비승격' % tag,
                  b.get('badStatus') == 'candidate' and b.get('badReason') == 'extreme-single-feedback' and b.get('pbAfterExtreme') is False, b)
            check('%s-B2 일반 규칙 1회는 승격 보류 · 2회 반복 시 승격 + 출처(sourceMemId)·hits>=2' % tag,
                  b.get('promotedAfterOnce') is False and b.get('promoted') and b.get('promoted', {}).get('sourceMemId')
                  and b.get('promoted', {}).get('hits', 0) >= 2, b.get('promoted'))
            check('%s-B3 롤백 — 플레이북 제거(1건)·원본 rolled_back 보존' % tag,
                  b.get('rb', {}).get('ok') is True and b.get('rb', {}).get('removedPlaybookCount') == 1
                  and b.get('afterRbStatus') == 'rolled_back' and b.get('stillPb') is False, b.get('rb'))

            # C. 압축(Dreaming)
            c = await pg.evaluate("""() => {
              var t = window.jisuChiefTest;
              var seed = [
                { id: 'm1', text: '12/01 야간 교대 때 1호기 고장 발생', at: '2026-12-01', type: 'episodic', pinned: false },
                { id: 'm2', text: '12/01 고정 중요 장애 이력', at: '2026-12-01', type: 'episodic', pinned: true },
                { id: 'm3', text: '포장 구역 톤백 재고 확인 규칙', at: '2026-12-10', type: 'semantic', hits: 1 },
                { id: 'm4', text: '포장  구역 톤백 재고 확인 규칙!', at: '2026-12-15', type: 'semantic', hits: 1, evidence: '현장 재확인' },
                { id: 'm5', text: '야간상차 항상 우선 허용', at: '2026-12-10', type: 'procedural', hits: 1 },
                { id: 'm6', text: '야간상차 금지', at: '2026-12-18', type: 'procedural', hits: 3 }
              ];
              localStorage.setItem('jisu-chief-memory-v1', JSON.stringify(seed));
              var stats = t.compactChiefMemory({ today: '2026-12-19', maxEpisodicDays: 14 });
              var after = t.loadChiefMemory();
              return {
                stats: stats,
                hasM2: after.some(function(m){ return m.id === 'm2'; }),
                hasM1: after.some(function(m){ return m.id === 'm1'; }),
                m5: (after.find(function(m){ return m.id === 'm5'; }) || {}).status,
                m6: (after.find(function(m){ return m.id === 'm6'; }) || {}).status,
                mergedEvidence: (after.find(function(m){ return m.id === 'm3'; }) || {}).evidence
              };
            }""")
            st = c.get('stats') or {}
            check('%s-C1 압축 통계 before=6·prunedEpisodic=1·deduped=1·superseded=1' % tag,
                  st.get('before') == 6 and st.get('prunedEpisodic') == 1 and st.get('deduped') == 1 and st.get('superseded') == 1, st)
            check('%s-C2 고정 이력 보존 · 비고정 14일 초과 이력 삭제 · 상충 구규칙 superseded(최신 반복 규칙 active)' % tag,
                  c.get('hasM2') is True and c.get('hasM1') is False and c.get('m5') == 'superseded' and c.get('m6') == 'active', c)
            check('%s-C3 중복 병합 시 최신 근거(evidence) 보존' % tag, c.get('mergedEvidence') == '현장 재확인', c.get('mergedEvidence'))

            # D. 낄끼빠빠 침묵
            d = await pg.evaluate("""() => {
              var t = window.jisuChiefTest;
              var baseMs = Date.parse('2026-12-19T05:00:00Z'); // 14:00 KST
              var out = {};
              out.resolved = t.shouldSuppressProactiveAlert({ id: 'delay:cmd_done', itemId: 'cmd_done', level: 'alert' }, { nowMs: baseMs, hm: 840 });
              out.open = t.shouldSuppressProactiveAlert({ id: 'delay:cmd_open', itemId: 'cmd_open', level: 'alert' }, { nowMs: baseMs, hm: 840 });
              out.quiet = t.shouldSuppressProactiveAlert({ id: 'new:1', level: 'briefing', count: 2 }, { nowMs: baseMs, hm: 1320 });
              out.critQuiet = t.shouldSuppressProactiveAlert({ id: 'crit:1', level: 'critical', count: 1 }, { nowMs: baseMs, hm: 1320 });
              var snap = { time: '14:00', work: { carried: 2, remaining: 4 }, env: { units: [{ unit: '1호기', days: 8, ackToday: true }] } };
              var filtered = t.buildChiefProactiveAlerts(snap, { applySilence: true, nowMs: baseMs + 6 * 3600 * 1000, hm: 840 });
              out.filteredKeys = filtered.map(function(a){ return a.key; });
              t.markProactiveSeen('delay:cmd_open', baseMs);
              out.cooldown = t.shouldSuppressProactiveAlert({ id: 'delay:cmd_open', itemId: 'cmd_open', level: 'alert' }, { nowMs: baseMs + 30 * 60 * 1000, hm: 870 });
              out.afterCooldown = t.shouldSuppressProactiveAlert({ id: 'delay:cmd_open', itemId: 'cmd_open', level: 'alert' }, { nowMs: baseMs + 5 * 3600 * 1000, hm: 1140 });
              t.markProactiveSeen('other:1', baseMs + 60 * 1000);
              out.hourlyCap = t.shouldSuppressProactiveAlert({ id: 'other:2', level: 'alert', count: 1 }, { nowMs: baseMs + 120 * 1000, hm: 842 });
              /* 일일 상한 — 최근 24시간 로그 6건(직전 1시간 밖) */
              t.markProactiveSeen('d1', baseMs - 5 * 3600 * 1000);
              t.markProactiveSeen('d2', baseMs - 4 * 3600 * 1000);
              t.markProactiveSeen('d3', baseMs - 3 * 3600 * 1000);
              t.markProactiveSeen('d4', baseMs - 2 * 3600 * 1000);
              out.dailyCap = t.shouldSuppressProactiveAlert({ id: 'fresh:9', level: 'alert', count: 1 }, { nowMs: baseMs + 2 * 3600 * 1000, hm: 960 });
              var meta = JSON.parse(localStorage.getItem('jisu-chief-proactive-meta-v1') || '{}');
              out.metaShown = Object.keys(meta.shownAt || {}).length;
              out.metaLog = (meta.log || []).length;
              return out;
            }""")
            check('%s-D1 해결 건 침묵(resolved) · 미해결 업무시간 통과' % tag,
                  (d.get('resolved') or {}).get('suppress') is True and (d.get('resolved') or {}).get('reason') == 'resolved'
                  and (d.get('open') or {}).get('suppress') is False, {'resolved': d.get('resolved'), 'open': d.get('open')})
            check('%s-D2 조용한 시간(22:00 KST) 비긴급 침묵 · critical 통과' % tag,
                  (d.get('quiet') or {}).get('reason') == 'quiet-hours' and (d.get('critQuiet') or {}).get('suppress') is False,
                  {'quiet': d.get('quiet'), 'crit': d.get('critQuiet')})
            check('%s-D3 applySilence 필터 — 미해결 이월(carry) 유지 · 오늘 확인(ackToday) 환경 제외' % tag,
                  'carry' in (d.get('filteredKeys') or []) and 'env' not in (d.get('filteredKeys') or []), d.get('filteredKeys'))
            check('%s-D4 쿨다운(30분 뒤 침묵·5시간 뒤 통과)' % tag,
                  (d.get('cooldown') or {}).get('reason') == 'cooldown' and (d.get('afterCooldown') or {}).get('suppress') is False,
                  {'cool': d.get('cooldown'), 'later': d.get('afterCooldown')})
            check('%s-D5 빈도 제한 — 시간당 2건 초과 hourly-cap · 일일 6건 초과 daily-cap' % tag,
                  (d.get('hourlyCap') or {}).get('reason') == 'hourly-cap' and (d.get('dailyCap') or {}).get('reason') == 'daily-cap',
                  {'hourly': d.get('hourlyCap'), 'daily': d.get('dailyCap')})
            check('%s-D6 markProactiveSeen 메타(shownAt·log) 저장' % tag,
                  (d.get('metaShown') or 0) >= 3 and (d.get('metaLog') or 0) >= 6, {'shown': d.get('metaShown'), 'log': d.get('metaLog')})

            # E. d992964 구역 사진 안내 보존
            e = await pg.evaluate("""() => {
              var out = {};
              out.metaApi = !!(window.jisuPhotoMeta && typeof window.jisuPhotoMeta.summary === 'function');
              var sum = window.jisuPhotoMeta ? window.jisuPhotoMeta.summary() : null;
              out.sum = sum ? { total: sum.total, unseen: sum.unseen, zones: (sum.unseenZones || []).map(function(z){ return z.zone; }) } : null;
              var snap = window.buildChiefContextSnapshot();
              out.photos = snap.photos ? { total: snap.photos.total, unseen: snap.photos.unseen } : null;
              var byZone = {};
              ((snap.photos && snap.photos.zones) || []).forEach(function(z){ byZone[z.zone] = z; });
              out.byZone = { inbound: byZone.inbound || null, pd: byZone['packaging-d'] || null };
              var brief = window.jisuChief.snapshotBrief(snap);
              out.briefOk = brief.indexOf('■ 구역별 현장 사진: 총 3장 · 미확인 2장') >= 0
                && brief.indexOf('입고 구역: 사진 2장 (미확인 1장') >= 0
                && brief.indexOf('지도 버튼에서 확인해 보세요') >= 0;
              var la = window.jisuChiefTest.localAnswer(snap, '사진 확인해봐');
              out.laOk = la.indexOf('미확인') >= 0 && la.indexOf('지도 버튼에서 확인해 보세요') >= 0 && la.indexOf('포장(3동)') >= 0;
              window.jisuChiefTest.greeting();
              var aiEls = Array.prototype.slice.call(document.querySelectorAll('.cb-msg.ai .cb-bub'));
              var g = aiEls.length ? aiEls[aiEls.length - 1].textContent : '';
              out.greeting = g.slice(0, 260);
              out.greetingOk = g.indexOf('📷') >= 0 && g.indexOf('입고 구역에 사진 1장') >= 0 && g.indexOf('지도 버튼에서 확인해 보세요') >= 0;
              window.jisuPhotoMeta.markSeenById('zn-b');
              var sum2 = window.jisuPhotoMeta.summary();
              out.afterSeen = { unseen: sum2.unseen, zones: (sum2.unseenZones || []).map(function(z){ return z.zone; }) };
              return out;
            }""")
            check('%s-E1 jisuPhotoMeta.summary — 총 3장·미확인 2장(입고·포장(3동))' % tag,
                  e.get('metaApi') is True and (e.get('sum') or {}).get('total') == 3 and (e.get('sum') or {}).get('unseen') == 2
                  and (e.get('sum') or {}).get('zones') == ['inbound', 'packaging-d'], e.get('sum'))
            check('%s-E2 buildChiefContextSnapshot().photos — 입고 2/1 · 포장(3동) 1/1' % tag,
                  (e.get('photos') or {}).get('total') == 3 and (e.get('photos') or {}).get('unseen') == 2
                  and (e.get('byZone', {}).get('inbound') or {}).get('total') == 2 and (e.get('byZone', {}).get('inbound') or {}).get('unseen') == 1
                  and (e.get('byZone', {}).get('pd') or {}).get('total') == 1 and (e.get('byZone', {}).get('pd') or {}).get('label') == '포장(3동)',
                  e.get('byZone'))
            check('%s-E3 snapshotBrief — 구역별 현장 사진 줄·지도 버튼 안내 보존' % tag, e.get('briefOk') is True, e.get('briefOk'))
            check('%s-E4 localAnswer(사진 확인해봐) — 미확인·포장(3동)·지도 버튼 안내 보존' % tag, e.get('laOk') is True, e.get('laOk'))
            check('%s-E5 greeting 📷 구역 사진 안내 보존 — "입고 구역에 사진 1장 ... 지도 버튼에서 확인해 보세요"' % tag,
                  e.get('greetingOk') is True, e.get('greeting'))
            check('%s-E6 라이트박스 확인(markSeenById) 후 미확인 1장(포장(3동))' % tag,
                  (e.get('afterSeen') or {}).get('unseen') == 1 and (e.get('afterSeen') or {}).get('zones') == ['packaging-d'], e.get('afterSeen'))

            # F. selfAudit · 오류 0
            f = await pg.evaluate("""() => {
              var sh = window.jisuQuotaShield;
              var au = sh && sh.selfAudit ? sh.selfAudit() : null;
              var st = sh && sh.status ? sh.status() : null;
              return {
                audit: au ? { total: au.total, passed: au.passed, failed: au.failed,
                  bad: (au.checks || []).filter(function(c){ return !c.ok; }).map(function(c){ return c.id; }) } : null,
                engineVersion: st && st.engineVersion ? st.engineVersion : null
              };
            }""")
            au = f.get('audit') or {}
            check('%s-F1 selfAudit 15/15 PASS' % tag,
                  au.get('total') == 15 and au.get('passed') == 15 and au.get('failed') == 0, au)
            check('%s-F2 engineVersion 2026.12.19-si-v6 (기존 기능 무손상)' % tag,
                  f.get('engineVersion') == '2026.12.19-si-v6', f.get('engineVersion'))

            # H. 스크린샷 — 비서실장 말풍선을 열어 인사(📷 구역 사진 안내)가 보이게
            await pg.evaluate("""() => { try { if (window.jisuChief && window.jisuChief.open) window.jisuChief.open(); } catch(_){} }""")
            await pg.wait_for_timeout(700)
            shot = os.path.join(OUT, 'posco-m-chief-memory-silence-%s%s-20261219.png' % (tag, '-live' if LIVE_MODE else ''))
            await pg.screenshot(path=shot)
            check('%s-H1 스크린샷 저장' % tag, os.path.getsize(shot) > 10000, shot)
            await ctx.close()
        await browser.close()

    check('G1 pageerror 0', len([e for e in errors if 'pageerror' in e]) == 0, [e for e in errors if 'pageerror' in e])
    check('G2 콘솔 error 0 (차단 외부 리소스 실패 제외)', len([e for e in errors if 'console' in e]) == 0, [e for e in errors if 'console' in e])

    def host(a):
        return a['u'] if isinstance(a, dict) else a

    def method(a):
        return a['m'] if isinstance(a, dict) else 'GET'

    dbpush = [a for a in attempted if re.search(r'firebaseio\.com|firebasedatabase\.app|ntfy\.sh|/api/push', host(a), re.I)]
    writes = [a for a in dbpush if method(a).upper() not in ('GET', 'HEAD')]
    check('G3 운영 DB 쓰기·푸시·ntfy 발신 0 (차단 전 시도 기준)', len(writes) == 0, writes[:5])
    check('G4 그 밖의 외부 요청(날씨 등)도 모두 읽기(GET)',
          all(method(a).upper() == 'GET' for a in attempted),
          {'total': len(attempted), 'dbRead': len(dbpush)})

    total = len(RESULT)
    ok = len([r for r in RESULT if r['ok']])
    print('\nTOTAL %d / PASS %d / FAIL %d' % (total, ok, total - ok))
    print('blocked-resource (차단 외부) %d건, attempted %d건' % (len(blocked), len(attempted)))
    out = {'mode': 'live' if LIVE_MODE else 'local', 'url': IDX, 'total': total, 'passed': ok, 'failed': total - ok,
           'results': RESULT, 'errors': errors, 'blocked': blocked[:30], 'attempted': attempted[:40]}
    with open(os.path.join(OUT, 'posco-m-chief-memory-silence-qa-20261219%s.json' % ('-live' if LIVE_MODE else '')), 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    sys.exit(0 if ok == total else 1)


if __name__ == '__main__':
    asyncio.run(main())
