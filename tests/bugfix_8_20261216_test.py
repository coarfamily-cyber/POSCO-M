# -*- coding: utf-8 -*-
"""POSCO-M 지수 대시보드 — 안전한 버그 8건(1·4·5·6·7·8·9·10) 정적 검사 (빌드 202612161040).

수뽕 님이 첫 번째 버그 리포트 중 auth.js(2·3번)를 뺀 8건만 고르셨으므로,
이 검사는 ① 8건이 실제로 반영됐는지 ② 손대면 안 되는 파일·기능이 그대로인지 를 본다.
실행: python3 -m unittest tests.bugfix_8_20261216_test -v
"""
import io
import os
import re
import subprocess
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
JISU = os.path.join(ROOT, 'JISU')
BUILD = '202612161040'
OLD = '202612160835'


def read(rel):
    return io.open(os.path.join(ROOT, rel), encoding='utf-8').read()


INDEX = read('JISU/index.html')
SW = read('JISU/sw.js')
GATE = read('JISU/login-gate.js')


class Bugfix8(unittest.TestCase):
    maxDiff = None

    def test_01_build_tag_18_files(self):
        """① 빌드 꼬리표 18파일(index.html·sw.js·login-gate.js·manifest 15)이 이번 빌드로 통일."""
        self.assertIn('<meta name="jisu-build" content="%s">' % BUILD, INDEX)
        files = ['index.html', 'sw.js', 'login-gate.js'] + sorted(
            f for f in os.listdir(JISU) if f.endswith('.webmanifest'))
        self.assertEqual(len(files), 18, files)
        for f in files:
            body = io.open(os.path.join(JISU, f), encoding='utf-8').read()
            self.assertIn(BUILD, body, f + ' 에 이번 빌드 꼬리표가 없다')
            self.assertNotIn(OLD, body, f + ' 에 옛 빌드 꼬리표가 남았다')

    def test_02_css_media_hover_closed(self):
        """② 1번 — @media (hover: hover) 가 :hover 만 감싸고, :active·:focus-visible·자세히보기 규칙은 최상위."""
        css = re.search(r'<style id="cmd-work-pill-css">([\s\S]*?)</style>', INDEX).group(1)
        self.assertEqual(css.count('{'), css.count('}'), 'cmd-work-pill-css 중괄호가 맞지 않는다')
        i = css.index('@media (hover: hover) {')
        depth = 0
        for j in range(i, len(css)):
            if css[j] == '{':
                depth += 1
            elif css[j] == '}':
                depth -= 1
                if depth == 0:
                    break
        media, rest = css[i:j + 1], css[j + 1:]
        self.assertIn('.cmd-work-pill:hover', media, '미디어 블록 안에 :hover 규칙이 없다')
        self.assertNotIn(':active', media, ':active 규칙이 아직 @media(hover) 안에 있다')
        self.assertNotIn(':focus-visible', media, ':focus-visible 규칙이 아직 @media(hover) 안에 있다')
        self.assertNotIn('border-radius: 999px', media, '알약 본체 규칙이 @media(hover) 안에 있다')
        self.assertIn(':active', rest, '알약 :active 규칙이 최상위에 없다')
        self.assertIn('#detailModal #modalCmds', rest, '자세히보기 창 규칙이 최상위에 없다')
        # 모든 style 블록의 중괄호 균형(이번에 하나가 모자랐다)
        for k, block in enumerate(re.findall(r'<style[^>]*>[\s\S]*?</style>', INDEX)):
            body = re.sub(r'^<style[^>]*>|</style>$', '', block)
            self.assertEqual(body.count('{'), body.count('}'), '%d번째 style 블록 중괄호 불균형' % (k + 1))

    def test_03_gemini_two_call_sites(self):
        """③ 4번 — thought 파트 제외·코드펜스 통일·finally 타이머·404/성공 학습이 두 호출부에 있다."""
        self.assertEqual(INDEX.count("var raw = rawParts.filter(function(p){ return p && !p.thought; })"
                                    ".map(function(p){ return p.text || ''; }).join('').trim();"), 2)
        self.assertEqual(INDEX.count('(?:json)?\\s*|\\s*```$/gi'), 3, '코드펜스 정규식 통일이 3곳이 아니다')
        self.assertEqual(INDEX.count('/^```json\\s*|\\s*```$/g'), 0, '옛 코드펜스 정규식이 남았다')
        self.assertEqual(INDEX.count('var tid = ctrl ? setTimeout('), 0, 'try 안 선언 타이머가 남았다')
        self.assertEqual(INDEX.count('tid = ctrl ? setTimeout('), 2)
        self.assertEqual(INDEX.count('}catch(_){\n      }finally{\n        if(tid) clearTimeout(tid);'), 2)
        react = INDEX[INDEX.index('async function requestChiefReactions(state, question, chiefReply){'):INDEX.index('function startChiefReactions(question, reply){')]
        self.assertNotIn('parts[0].text', react, '구역 반응에 parts[0].text 만 읽는 옛 파싱이 남았다')
        self.assertNotIn('content.parts[0]', react, '구역 반응에 parts[0] 직행 파싱이 남았다')
        self.assertIn("if(resp.status === 404){ if(shield && typeof shield.mark404 === 'function') shield.mark404(models[i]); continue; }", INDEX)
        self.assertIn("if(shield && typeof shield.markSuccess === 'function') shield.markSuccess(models[i]);", INDEX)
        self.assertIn("shield.verifyAndRepairReaction(parsed.turns, 'gemini')", INDEX)

    def test_04_env_tap_safe_storage(self):
        """④ 5번 — tapEq/tapAisleSub 가 saveLogSafe·currentUserSafe 를 쓰고 원시 setItem/getItem 을 쓰지 않는다."""
        self.assertIn("function saveLogSafe(lg){ try{ localStorage.setItem(LOG,JSON.stringify(lg.slice(-5000))); }catch(_){} }", INDEX)
        self.assertIn("function currentUserSafe(){ try{ return localStorage.getItem('jisu-user')||''; }catch(_){ return ''; } }", INDEX)
        start = INDEX.index('function tapEq(k,e){')
        end = INDEX.index('/* [11-23] 사이드바 HOME')
        block = INDEX[start:end]
        self.assertNotIn('localStorage.setItem(LOG', block, 'tapEq/tapAisleSub 에 원시 setItem 이 남았다')
        self.assertNotIn("localStorage.getItem('jisu-user')", block, 'tapEq/tapAisleSub 에 원시 getItem 이 남았다')
        self.assertEqual(block.count('saveLogSafe(lg);'), 4, 'saveLogSafe 호출이 4회(설비 2 + 통로 2)가 아니다')
        self.assertEqual(block.count('by:currentUserSafe()'), 2)
        for fn in ('tapEq', 'tapAisleSub'):
            body = block[block.index('function %s(' % fn):]
            body = body[:body.index('if(window.jisuCmdRender) window.jisuCmdRender(); }')]
            self.assertIn('save(d); draw();', body, fn + ' 가 저장·렌더를 계속 부르지 않는다')

    def test_05_jisuchief_duplicate_keys(self):
        """⑤ 6번 — window.jisuChief 의 close/open 중복 선언 제거(다른 키는 그대로)."""
        self.assertNotIn('deferredBriefing:function(){ return briefDeferred; }, close:close, open:open,', INDEX)
        self.assertIn('deferredBriefing:function(){ return briefDeferred; },', INDEX)
        obj = INDEX[INDEX.index('window.jisuChief = {'):INDEX.index('window.jisuChief = {') + 3000]
        self.assertEqual(obj.count('open:open'), 1)
        self.assertEqual(obj.count('close:close'), 1)
        for key in ('toggle:toggle', 'ask:ask', 'applyPlan:applyPlan'):
            self.assertIn(key, obj)

    def test_06_auth_js_cache_busting(self):
        """⑥ 7번 — auth.js 스크립트 태그에 ?v=빌드."""
        self.assertIn('<script src="./auth.js?v=%s"></script>' % BUILD, INDEX)
        self.assertIn('<script src="./qr-gen.js?v=%s"></script>' % BUILD, INDEX)
        # 2026-12-18: login-gate.js 만 별도 꼬리표(?v=202612181220)로 올렸다 — 페이지 빌드 꼬리표는 그대로
        _lgv = re.findall(r'login-gate\.js\?v=(\d{12})', INDEX)
        self.assertEqual(len(_lgv), 1, _lgv)
        self.assertGreaterEqual(_lgv[0], BUILD)
        self.assertNotIn('<script src="./auth.js"></script>', INDEX)

    def test_07_login_gate_badge(self):
        """⑦ 8-1 — paintBadge 의 adminSession() 중복 선언 제거, 배지 계산·이름표는 그대로."""
        i = GATE.index('function paintBadge() {')
        body = GATE[i:GATE.index('\n  }', i)]
        self.assertEqual(body.count('var s = adminSession();'), 1)
        self.assertEqual(body.count('adminSession('), 1)
        self.assertIn("if (S.desk && S.desk.req && S.desk.req.status === 'pending' && s && (s.role === 'dev' || (s.role === 'admin' && s.device === 'mobile'))) n += 1;", body)
        self.assertIn("lbl.textContent = s ? '관리자' : '로그인';", body)
        self.assertIn("b.textContent = n > 99 ? '99+' : String(n);", body)
        self.assertIn("b.classList.toggle('on', n > 0);", body)

    def test_08_sw_single_waituntil(self):
        """⑧ 8-2 — notificationclick 의 waitUntil 단일화(Promise.all) + URL 가드·탭 포커스 규칙 유지."""
        click = SW[SW.index("self.addEventListener('notificationclick'"):]
        self.assertEqual(click.count('event.waitUntil('), 1, 'notificationclick 안의 waitUntil 이 1회가 아니다')
        self.assertIn('Promise.all([\n        clearAppBadgeSafe(),', click)
        self.assertIn("if (!client.url.includes('/POSCO-M/JISU/') || !('focus' in client)) continue;", click)
        self.assertIn("if (/\\/(admin|signup)\\.html$/.test(cu.pathname)) continue;", click)
        self.assertIn('if (chiefCall && !cz) return chiefCallInClient(client, targetUrl);', click)
        self.assertIn('if (openPhoto ? !cz : (targetZone ? cz === targetZone : !cz)) {', click)
        self.assertIn('if (self.clients.openWindow) return self.clients.openWindow(targetUrl);', click)
        # 바깥 waitUntil(설치·활성·푸시)은 그대로
        self.assertIn('event.waitUntil(self.clients.claim());', SW)

    def test_09_window_open_security(self):
        """⑨ 10번 — window.open('_blank','noopener,noreferrer')."""
        self.assertIn("try{ win=window.open(bridgeUrl(),'_blank','noopener,noreferrer'); }catch(_){ win=null; }", INDEX)
        self.assertNotIn("window.open(bridgeUrl(),'_blank');", INDEX)

    def test_10_untouched(self):
        """⑩ 불변 — auth.js(2·3번)·가입·관리자·창고 3D·규칙 무수정 + 2버튼·라임 구름·이월 핑크·라이브 주소."""
        markers = ['saveLogSafe', 'currentUserSafe', 'noopener,noreferrer']
        for f in ('JISU/auth.js', 'JISU/signup.html', 'JISU/admin.html', 'JISU/warehouse-3d.html',
                  'database.rules.json'):
            body = read(f)
            for m in markers:
                self.assertNotIn(m, body, f + ' 가 이번 수정으로 바뀌었다(' + m + ')')
            self.assertNotIn(BUILD, body, f + ' 에 이번 빌드 꼬리표가 붙었다(무수정 위반)')
        self.assertIn('id="cbCallRow"', INDEX)
        self.assertEqual(INDEX.count('id="cbCallSpk"'), 1)
        self.assertEqual(INDEX.count('id="cbCallStart"'), 1)
        self.assertIn('chief-send-lime.webp', INDEX)
        self.assertIn('st-carry', INDEX)
        self.assertIn('/POSCO-M/JISU/', INDEX)
        self.assertIn('warehouse-3d.html', INDEX)

    def test_11_no_new_network_side_effects(self):
        """⑪ 운영 부작용 0 — 이번 수정이 새 fetch/푸시 경로를 만들지 않았다(기준 커밋 22e66d3 과 비교)."""
        try:
            old = subprocess.run(['git', 'show', '22e66d3:JISU/index.html'], cwd=ROOT,
                                 capture_output=True, text=True, timeout=60)
            old_sw = subprocess.run(['git', 'show', '22e66d3:JISU/sw.js'], cwd=ROOT,
                                    capture_output=True, text=True, timeout=60)
        except Exception as e:  # git 이 없으면 이 검사만 건너뛴다
            self.skipTest('git 없음: %s' % e)
        if old.returncode != 0:
            self.skipTest('기준 커밋을 읽지 못했다')
        for pat in ('/api/push', 'ntfy.sh', 'firebaseio.com'):
            self.assertEqual(INDEX.count(pat), old.stdout.count(pat), pat + ' 호출 수가 달라졌다')
            self.assertEqual(SW.count(pat), old_sw.stdout.count(pat), 'sw.js 의 ' + pat + ' 호출 수가 달라졌다')
        # 5번 수정은 localStorage 만 다룬다(네트워크 코드 없음)
        block = INDEX[INDEX.index('function saveLogSafe(lg){'):INDEX.index('/* [11-23] 사이드바 HOME')]
        for bad in ('fetch(', 'XMLHttpRequest', 'firebase'):
            self.assertNotIn(bad, block, 'tapEq 주변에 네트워크 호출이 생겼다')


if __name__ == '__main__':
    unittest.main()
