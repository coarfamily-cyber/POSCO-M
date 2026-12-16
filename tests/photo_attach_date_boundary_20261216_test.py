# -*- coding: utf-8 -*-
"""POSCO-M 지수 대시보드 — 코드검토 PDF 경미한 2건(4번 사진 첨부 실패 안내 · 5번 정비완료 보존 경계) 검사.

수뽕 님이 창고 2D 배포 뒤 "4번 사진 첨부 실패 안내와 5번 날짜 경계만 안전하게 보완해 주세요" 로
승인한 2건만 반영됐는지, 손대면 안 되는 파일·기능이 그대로인지를 본다.
- 4번: attachCmdFile 의 빈 catch(_){} → console.error + 사용자 안내(notify), 실패한 파일은 새 첨부로 반영하지 않음
- 5번: 정비완료 보존 경계 keep 계산이 기기 시간대와 무관하게 KST 날짜 td 에서 정확히 30일 전(예전엔 31일)

실행: python3 -m unittest tests.photo_attach_date_boundary_20261216_test -v
"""
import hashlib
import io
import os
import re
import subprocess
import sys
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
JISU = os.path.join(ROOT, 'JISU')

# 이번 보완은 빌드 꼬리표를 올리지 않는다 — 꼬리표를 올리려면 login-gate.js·sw.js·manifest 15개를
# 함께 고쳐야 하는데, 그 파일들은 이번 지시에서 '절대 건드리지 않는다' 에 들어 있다.
BUILD = '202612161040'

# 기준 커밋 8285186 그대로여야 하는 파일 (이번 커밋은 JISU/index.html 만 바꾼다)
PROTECTED_SHA256 = {
    'JISU/auth.js': 'c735fd57fed6bec91e5f928d51d34f0c4827fd1eb9024026385afa9eeb337480',
    'JISU/login-gate.js': 'a96001b33a0b99871ab348efd40ce69b2c5e6a667747b55a59a92198044c613a',
    'JISU/signup.html': '554e24e4e9459e8fed74f2ed15de8a4a273fdb4124eb9f55c046aac485123237',
    'JISU/admin.html': '4988d996ff94388828ad2935ab273208d3b400498984eb3ea6c4451604ed480f',
    'database.rules.json': 'fde9bd3b4ed41001ba0aeefc62f893484fb9e9eaf90484da952cf40186f7a51d',
    # JISU/warehouse-3d.html 은 2026-12-16 밤 '구역 정면 입면도' 개편으로 바뀐다(창고 전용 테스트가 지킨다)
    'api/approve.js': '6472d7de7829d2146bab59ca1c8163a27ba5f7ca1ca1da9ece12b18d5b6ec33b',
    'api/enroll.js': 'd756462e71eb44d6ae2b847723059162d8906ddae09e18fceded183f80621cdc',
    'api/mail-bridge.js': '755f0f6147088f38f97517f9b0d6e0d1db09e02cb4f701d525509a17b2f184f4',
    'api/push.js': '093748f81acf5cf2d0e470018095a46848c9c4e29e7c64e8f26ebea7267acb8f',
    'api/session.js': 'e5e657fd6a680cfb7d2bf2628cb00a4d63771e89369df4dfefe85f0ef87ac709',
}


def read(rel):
    with io.open(os.path.join(ROOT, rel), encoding='utf-8') as f:
        return f.read()


INDEX = read('JISU/index.html')


def block(src, start_marker, stop_marker):
    """src 에서 start_marker 부터 stop_marker 직전까지."""
    i = src.index(start_marker)
    j = src.index(stop_marker, i)
    return src[i:j]


ATTACH = block(INDEX, 'async function attachCmdFile(f){', 'if(btn&&inp){')
KEEP_LINE = [ln for ln in INDEX.splitlines() if 'const keep=(function(){' in ln]
KEEP_EXPR = None
if KEEP_LINE:
    m = re.search(r'const keep=\(function\(\)\{.*?\}\)\(\);', KEEP_LINE[0])
    KEEP_EXPR = m.group(0) if m else None


def quickjs_eval(expr, tz):
    """quickjs 로 식을 실제로 평가한다. TZ 를 바꿔 기기 시간대를 흉내 낸다."""
    import quickjs
    env = dict(os.environ, TZ=tz)
    # TZ 는 프로세스 시작 시 정해지므로 subprocess 로 따로 평가한다
    py = ("import quickjs,sys;c=quickjs.Context();print(c.eval(%r))" % expr)
    out = subprocess.run([sys.executable, '-c', py], env=env,
                         capture_output=True, text=True, timeout=60)
    if out.returncode != 0:
        raise AssertionError('quickjs 평가 실패: ' + out.stderr[-500:])
    return out.stdout.strip()


class PhotoAttachAndDateBoundary(unittest.TestCase):
    maxDiff = None

    # ── 건 1: 작업지시 사진 첨부 실패 안내 ──────────────────────────────────────
    def test_01_empty_catch_removed(self):
        """① 리사이즈 try 의 빈 catch(_){} 가 사라지고 실패를 기록·안내한다."""
        self.assertTrue(ATTACH, 'attachCmdFile 을 찾지 못했다')
        self.assertIn('}catch(err){', ATTACH, 'catch 가 err 를 받지 않는다')
        self.assertIn("console.error('작업지시 사진 첨부 실패', err)", ATTACH,
                      '실패가 콘솔에 남지 않는다')
        # 남아 있는 빈 catch 는 모두 '안내를 띄우는 알림 자체'를 감싸는 곳이다 —
        # 리사이즈 실패는 더 이상 빈 catch 로 빠지지 않는다.
        idx_err = ATTACH.index("console.error('작업지시 사진 첨부 실패'")
        for m in re.finditer(r'catch\(_\)\{\}', ATTACH):
            self.assertGreater(m.start(), idx_err, '빈 catch 가 리사이즈 실패 경로에 남아 있다')
        self.assertIn('}catch(err){', ATTACH, '리사이즈 try 의 catch 가 err 를 받지 않는다')

    def test_02_user_notice_via_dashboard_notify(self):
        """② 대시보드 공통 알림(jisuDailyReport.notify)으로 실패를 알린다 — 주변 코드와 같은 방식."""
        self.assertIn('사진을 불러오지 못했습니다. 다른 사진으로 다시 시도해 주세요.', ATTACH,
                      '실패 안내 문구가 없다')
        self.assertRegex(ATTACH, r'if\(dr&&typeof dr\.notify===\'function\'\)\s*dr\.notify\(msg\);',
                         'jisuDailyReport.notify 로 안내하지 않는다')
        self.assertRegex(ATTACH, r'const dr=window\.jisuDailyReport;',
                         'jisuDailyReport 를 지역 변수로 잡지 않는다')
        # 알림이 없을 때만 alert 로 떨어진다(무음 실패 방지)
        self.assertIn("else if(typeof window.alert==='function') window.alert(msg);", ATTACH)
        # 알림 토스트 규칙이 아직 없으면(보고서 확인창 전) 같은 규칙을 넣어 실제로 보이게 한다
        self.assertIn("if(!hasToastRule&&!document.getElementById('jisuDlToastStyle')){", ATTACH)
        self.assertIn("st.id='jisuDlToastStyle';", ATTACH)
        self.assertIn('.jisu-dl-toast{position:fixed;left:50%;bottom:26px;', ATTACH)

    def test_03_failed_file_not_applied(self):
        """③ 실패한 파일은 새 첨부로 반영하지 않고, 앞서 붙인 사진은 유지한다."""
        self.assertIn('const had=pendingCmdImg;', ATTACH, '실패 전 상태를 기억하지 않는다')
        self.assertIn('const next=await window.jisuResizeImageFile(f,1400,0.84);', ATTACH,
                      '리사이즈 결과를 지역 변수로 받지 않는다(실패 시 대기 사진이 오염될 수 있다)')
        self.assertIn('pendingCmdImg=next;', ATTACH, '성공했을 때만 대기 사진으로 반영해야 한다')
        self.assertIn('pendingCmdImg=had||null;', ATTACH, '실패 시 이전 상태로 되돌리지 않는다')
        # 앞 사진이 있으면 보이고, 없으면 숨김 유지
        self.assertIn("if(pendingCmdImg){ if(thumb) thumb.src=pendingCmdImg; if(wrap) wrap.style.display='block'; }", ATTACH)
        self.assertIn("else { if(thumb) thumb.src=''; if(wrap) wrap.style.display='none'; }", ATTACH)
        self.assertIn("(pendingCmdImg?' (앞서 붙인 사진은 그대로 남아 있습니다)':'')", ATTACH,
                      '앞 사진이 남아 있다는 사실을 안내에 넣지 않는다')

    def test_04_success_path_and_rest_untouched(self):
        """④ 성공 경로·첨부 버튼·붙여넣기·지우기는 그대로다."""
        self.assertIn("if(thumb) thumb.src=pendingCmdImg;\n          if(wrap) wrap.style.display='block';", ATTACH)
        self.assertIn("if(btn&&inp){ btn.addEventListener('click',()=>inp.click()); inp.addEventListener('change',()=>{ if(inp.files&&inp.files[0]) attachCmdFile(inp.files[0]); inp.value=''; }); }", INDEX)
        self.assertIn("if(clr){ clr.addEventListener('click',()=>{ pendingCmdImg=null; if(wrap) wrap.style.display='none'; if(thumb) thumb.src=''; }); }", INDEX)
        self.assertIn("text.addEventListener('paste',e=>{", INDEX)
        # 첨부 실패 처리에는 네트워크·푸시 호출이 없다
        for bad in ('fetch(', '/api/push', 'ntfy', 'jisuSendNtfy', 'firebase'):
            self.assertNotIn(bad, ATTACH, '실패 처리에 네트워크 호출이 들어갔다: ' + bad)

    # ── 건 2: 정비완료 보존 경계 ────────────────────────────────────────────────
    def test_05_keep_formula_replaced(self):
        """⑤ 보존 경계가 기기 시간대에 흔들리던 옛 식(+09:00 · setDate · toISOString)이 아니다."""
        self.assertTrue(KEEP_EXPR, 'const keep 계산을 찾지 못했다')
        self.assertNotIn("T00:00:00+09:00", KEEP_EXPR, '아직 KST 자정 Date 를 만든다')
        self.assertNotIn('setDate(', KEEP_EXPR, '아직 로컬 setDate 로 빼고 있다')
        self.assertIn("Date.parse(String(td)+'T00:00:00Z')", KEEP_EXPR, 'td 를 UTC 자정으로 읽지 않는다')
        self.assertIn('-30*86400000', KEEP_EXPR, '정확히 30일을 빼지 않는다')
        self.assertIn('isFinite(t)', KEEP_EXPR, '잘못된 날짜 방어가 없다')
        self.assertIn('log=arr(\'jisu-maint-log-v1\').filter(r=>r&&r.day&&r.day>=keep);', INDEX,
                      '정리 필터(>= keep)가 그대로가 아니다')

    def test_06_keep_is_exactly_30_days_any_timezone(self):
        """⑥ 실제 식을 quickjs 로 평가 — 기기 시간대 4종에서 모두 정확히 30일 전."""
        self.assertTrue(KEEP_EXPR)
        cases = {
            '2026-12-16': '2026-11-16',
            '2026-12-01': '2026-11-01',
            '2026-03-05': '2026-02-03',   # 2월(28일) 통과
            '2026-01-10': '2025-12-11',   # 연 경계
            '2028-03-01': '2028-01-31',   # 윤년 2월 29일 통과
            '2026-11-30': '2026-10-31',   # 31일 달 경계
        }
        for tz in ('Asia/Seoul', 'UTC', 'America/New_York', 'Pacific/Kiritimati'):
            for td, want in cases.items():
                expr = '(function(){ var td=%r; %s return keep; })()' % (td, KEEP_EXPR)
                got = quickjs_eval(expr, tz)
                self.assertEqual(want, got, 'TZ=%s td=%s → %s (기대 %s)' % (tz, td, got, want))

    def test_07_old_formula_would_have_drifted(self):
        """⑦ 회귀 방지 — 옛 식은 실제로 하루 밀렸다(31일 보존). 새 식만 30일이다."""
        old = ("(function(){ var td='2026-12-16'; const d=new Date(td+'T00:00:00+09:00');"
               " d.setDate(d.getDate()-30); return d.toISOString().slice(0,10); })()")
        self.assertEqual('2026-11-15', quickjs_eval(old, 'Asia/Seoul'),
                         '옛 식이 31일 전을 냈던 것이 재현되지 않는다 — 검사 전제 확인용')
        expr = "(function(){ var td='2026-12-16'; %s return keep; })()" % KEEP_EXPR
        self.assertEqual('2026-11-16', quickjs_eval(expr, 'Asia/Seoul'))

    def test_08_keep_guards_bad_td(self):
        """⑧ td 가 비었거나 이상하면 필터를 망가뜨리지 않고 td 그대로(문자) 돌려준다."""
        self.assertTrue(KEEP_EXPR)
        for bad in ('', 'x'):
            expr = '(function(){ var td=%r; %s return keep; })()' % (bad, KEEP_EXPR)
            self.assertEqual(bad, quickjs_eval(expr, 'Asia/Seoul'))

    # ── 불변 · 무접촉 ──────────────────────────────────────────────────────────
    def test_09_only_index_html_changed(self):
        """⑨ 앱 코드 변경은 JISU/index.html — 2026-12-16 롤 2D 창고 지도·실내 비 제거 작업에서는 JISU/warehouse-3d.html 도 함께 바뀐다.

        (창고 지도 개편·실내 비 제거 handoff 가 창고 뷰어와 그 캐시 꼬리표를 함께 고친다.
         인증·규칙·api 등 나머지 보호 파일은 test_10 이 그대로 잠근다.)
        """
        out = subprocess.run(['git', 'diff', '--name-only', 'HEAD'], cwd=ROOT,
                             capture_output=True, text=True)
        changed = [x for x in out.stdout.split('\n') if x.strip()]
        app = [p for p in changed if not (p.startswith('tests/') or p.startswith('work/'))]
        # 2026-12-17 창고 '품목별 이미지 기억·표시' 지시(#50695)로 기본 품목 이미지(wh-item-*)가 추가된다.
        app = [p for p in app if not p.startswith('JISU/assets/wh-item-')]
        self.assertTrue(all(p in ('JISU/index.html', 'JISU/warehouse-3d.html', 'JISU/assets/warehouse-hextech-map.webp') for p in app), app)

    def test_10_protected_files_untouched(self):
        """⑩ auth.js·login-gate.js·signup.html·admin.html·database.rules.json·api/ 무수정(창고 뷰어는 자체 테스트)."""
        for rel, want in PROTECTED_SHA256.items():
            with io.open(os.path.join(ROOT, rel), 'rb') as f:
                body = f.read()
            self.assertEqual(want, hashlib.sha256(body).hexdigest(), rel + ' 가 바뀌었다')

    def test_11_build_tag_consistent(self):
        """⑪ 빌드 꼬리표는 그대로(202612161040)이고 index·sw·login-gate 가 서로 맞는다."""
        self.assertIn('<meta name="jisu-build" content="%s">' % BUILD, INDEX)
        self.assertGreaterEqual(INDEX.count(BUILD), 15)
        self.assertIn('jisu-sw ' + BUILD, read('JISU/sw.js'))
        self.assertIn(BUILD, read('JISU/login-gate.js'))

    def test_12_no_network_side_effects(self):
        """⑫ 운영 DB 쓰기·실제 푸시/ntfy 호출 수가 기준 커밋과 같다(추가 0)."""
        out = subprocess.run(['git', 'show', 'HEAD:JISU/index.html'], cwd=ROOT,
                             capture_output=True, text=True)
        base = out.stdout
        for pat in ('/api/push', 'ntfy.sh', 'firebaseio.com', 'fetch('):
            self.assertEqual(base.count(pat), INDEX.count(pat),
                             pat + ' 호출 수가 달라졌다')

    def test_13_inline_scripts_parse(self):
        """⑬ 인라인 <script> 문법 — quickjs 로 전 블록 parse, 기준 커밋(HEAD)보다 나빠진 블록 0."""
        import json
        import quickjs

        def bad_blocks(src):
            blocks = re.findall(r'<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)</script>', src)
            ctx = quickjs.Context()
            bad = []
            for i, b in enumerate(blocks):
                if not b.strip():
                    continue
                try:
                    ctx.eval('new Function(' + json.dumps(b) + ')')
                except Exception as e:   # noqa: BLE001
                    bad.append((i, str(e).split('\n')[0]))
            return len(blocks), bad

        base = subprocess.run(['git', 'show', 'HEAD:JISU/index.html'], cwd=ROOT,
                              capture_output=True, text=True).stdout
        nbase, base_bad = bad_blocks(base)
        ncur, cur_bad = bad_blocks(INDEX)
        self.assertEqual(nbase, ncur, '<script> 블록 수가 달라졌다')
        self.assertGreaterEqual(ncur, 77, '인라인 스크립트 블록이 줄었다')
        # 기준 커밋에서도 실패하던 블록(정규식 escape)은 그대로 — 새로 깨진 블록만 잡는다
        self.assertEqual(base_bad, cur_bad, '인라인 스크립트 문법이 새로 깨졌다: %s' % cur_bad)


if __name__ == '__main__':
    unittest.main(verbosity=2)
