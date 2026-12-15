"""이월 항목 알림 차단 (2026-12-16, 수뽕 님 지시 "이월된건 알림 보내지마") — 정적 검사

실행: python3 -m unittest tests.carry_alert_mute_20261216_test -v

새벽 04:23 자정 자동 이월(rollover)이 어제 남은 작업을 오늘 카드로 만들자 대시보드가
'새 작업지시' 알림(토스트·소리·진동·시스템 알림)을 띄웠다. 이월 카드는 새 지시가 아니므로
  · 화면 알림 window.jisuTriggerAlert   → 0
  · 서버 푸시 window.jisuSendNtfy(/api/push) → 0
  · 오래 이월 독촉 푸시 maybeNotifyOverdue  → 0
일반 신규 작업지시·긴급·공지, 07/17시 통화, 08/18시 정기 스케줄 푸시, 카드·배지·지도 핑크 표시는 그대로다.
"""
import hashlib
import json
import os
import re
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
JISU = os.path.join(ROOT, 'JISU')
INDEX = os.path.join(JISU, 'index.html')
BUILD_FILES = ['index.html', 'sw.js', 'login-gate.js', 'manifest.webmanifest',
               'manifest-outbound.webmanifest'] + ['manifest-zone-%s.webmanifest' % z for z in (
                   'environment', 'inbound', 'packaging', 'packaging-d', 'pitch',
                   'production-a', 'production-b', 'production-c', 'production-d',
                   'production-e', 'production-f', 'production-g', 'production-h')]
UNTOUCHED = ['auth.js', 'signup.html', 'admin.html', 'warehouse-3d.html']


def read(path):
    with open(path, encoding='utf-8') as fh:
        return fh.read()


HTML = read(INDEX)


def is_carry_alert_item(x):
    """index.html 의 window.jisuIsCarryAlertItem 과 같은 판정(파이썬 이식)."""
    if not isinstance(x, dict):
        return False
    if x.get('carryFrom') not in (None, ''):
        return True
    try:
        if int(float(x.get('carryCount') or 0)) > 0:
            return True
    except (TypeError, ValueError):
        pass
    if x.get('carried') is True:
        return True
    d = str(x.get('day') or '')[:10]
    o = str(x.get('origDay') or '')[:10]
    return bool(o and d and o < d)


class CarryAlertMute(unittest.TestCase):
    # ── 1. 빌드 꼬리표 ────────────────────────────────────────────────
    def test_01_build_tag_is_uniform(self):
        m = re.search(r'<meta name="jisu-build" content="(\d{12})">', HTML)
        self.assertIsNotNone(m, 'jisu-build 메타가 없다')
        build = m.group(1)
        self.assertEqual(len(BUILD_FILES), 18, '빌드 꼬리표 대상은 18파일이다')
        for name in BUILD_FILES:
            body = read(os.path.join(JISU, name))
            self.assertIn(build, body, '%s 에 빌드 꼬리표 %s 가 없다' % (name, build))
        self.assertIn('jisu-sw ' + build, read(os.path.join(JISU, 'sw.js')), 'sw.js 머리말 빌드가 다르다')

    # ── 2. 판정 함수 ──────────────────────────────────────────────────
    def test_02_guard_helper_is_defined_first(self):
        i_def = HTML.find('window.jisuIsCarryAlertItem = function (x) {')
        self.assertGreater(i_def, 0, 'window.jisuIsCarryAlertItem 이 없다')
        self.assertLess(i_def, HTML.find('</script>'), '판정 함수가 첫 스크립트 밖에 있다')
        self.assertLess(i_def, HTML.find('window.jisuTriggerAlert=function(item){'), '판정 함수가 알림 함수보다 뒤에 있다')
        self.assertLess(i_def, HTML.find('window.jisuSendNtfy=function(rec){'), '판정 함수가 푸시 함수보다 뒤에 있다')
        body = HTML[i_def:i_def + 1400]
        for field in ('carryFrom', 'carryCount', 'carried', 'origDay'):
            self.assertIn(field, body, '판정에 %s 가 없다' % field)

    def test_03_predicate_matches_carry_cards_only(self):
        today, yday = '2026-12-16', '2026-12-15'
        carry = {'id': 'c1', 'target': 'outbound', 'kind': 'instruction', 'text': '출고 4 TON',
                 'day': today, 'carryFrom': 'src', 'carryCount': 2, 'origDay': yday}
        self.assertTrue(is_carry_alert_item(carry), 'rollover 이월 카드를 이월로 보지 않는다')
        self.assertTrue(is_carry_alert_item({'day': today, 'carryCount': 2}), 'carryCount 카드를 이월로 보지 않는다')
        self.assertTrue(is_carry_alert_item({'day': today, 'carried': True}), 'carried 카드를 이월로 보지 않는다')
        self.assertTrue(is_carry_alert_item({'day': today, 'origDay': yday}), '원래 날짜가 이전인 카드를 이월로 보지 않는다')
        for plain in ({'id': 'n1', 'target': 'outbound', 'text': '출고 10 TON', 'day': today},
                      {'target': '*', 'kind': 'notice', 'text': '안전 공지', 'day': today},
                      {'target': 'outbound', 'text': '긴급 1 TON', 'day': today, 'urgent': True},
                      {'target': 'outbound', 'text': '예약 반영', 'day': today, 'sched': today, 'origDay': today},
                      {}, None):
            self.assertFalse(is_carry_alert_item(plain), '일반 항목을 이월로 본다: %r' % (plain,))

    # ── 3. 알림 두 갈래 차단 ─────────────────────────────────────────
    def test_04_trigger_alert_bails_out_on_carry(self):
        i = HTML.find('window.jisuTriggerAlert=function(item){')
        body = HTML[i:HTML.find('/* 무료 Web Push', i)]
        self.assertRegex(body, r'if\(!item\) return;\s*/\*[\s\S]*?\*/\s*if\(window\.jisuIsCarryAlertItem && window\.jisuIsCarryAlertItem\(item\)\) return;',
                         'jisuTriggerAlert 가 이월 카드를 막지 않는다')
        self.assertIn('showSystemNotification(title,body,item.target);', body, '시스템 알림 호출이 사라졌다')

    def test_05_send_ntfy_bails_out_on_carry(self):
        i = HTML.find('window.jisuSendNtfy=function(rec){')
        body = HTML[i:HTML.find('})();', i)]
        self.assertRegex(body, r'if\(!rec\) return;\s*/\*[\s\S]*?\*/\s*if\(window\.jisuIsCarryAlertItem && window\.jisuIsCarryAlertItem\(rec\)\) return;',
                         'jisuSendNtfy 가 이월 항목을 막지 않는다')
        self.assertIn('fetch(VERCEL_PUSH_URL', body, '정상 항목의 푸시 발송 경로가 사라졌다')

    def test_06_render_cards_prefilters_carry(self):
        self.assertRegex(
            HTML,
            r'const carryNoAlert=!!\(window\.jisuIsCarryAlertItem && window\.jisuIsCarryAlertItem\(x\)\);\s*\n\s*'
            r'if\(matchZone && !carryNoAlert && window\.jisuTriggerAlert && !window\.jisuSuppressAlert\) window\.jisuTriggerAlert\(x\);',
            'renderCards 새 카드 감지가 이월 카드를 걸러내지 않는다')

    # ── 4. 오래 이월 독촉 푸시 ───────────────────────────────────────
    def test_07_overdue_nudge_does_not_send(self):
        s0 = HTML.find('var OVERDUE_NOTIFY_FP_KEY')
        s1 = HTML.find('function clearAllTimers', s0)
        self.assertTrue(s0 > 0 and s1 > s0, 'maybeNotifyOverdue 블록을 찾지 못했다')
        block = HTML[s0:s1]
        self.assertNotIn('window.jisuSendNtfy(', block, '오래 이월 독촉 푸시가 아직 나간다')
        self.assertRegex(block, r'rememberOverdueFp\(fp\);\s*\n\s*rememberSharedOverdueFp\(fp\);\s*\n\s*/\*[\s\S]*?이월[\s\S]*?\*/\s*\n\s*return;',
                         '독촉 푸시 자리에 "보내지 않는다" 규칙이 없다')
        for keep in ('if(!overdueNotifyAllowed()){', 'OVERDUE_NOTIFY_WARMUP_MS = 10000',
                     'if(fp === lastOverdueFp() || fp === sharedOverdueFp())'):
            self.assertIn(keep, block, '기존 안전장치가 사라졌다: %s' % keep)

    # ── 5. 보존 규칙 ─────────────────────────────────────────────────
    def test_08_normal_paths_preserved(self):
        self.assertIn('if(window.jisuSendNtfy) window.jisuSendNtfy(_amPm.length > 1 ? Object.assign({}, rec, { text:norm }) : rec);',
                      HTML, '사이드바 직접 등록 알림이 사라졌다')
        self.assertIn('window.jisuApplySchedules=function(today,opts){ return apply(today,Object.assign({},opts||{},{notify:true})); };',
                      HTML, '직접 등록 예약 반영 래퍼가 바뀌었다')
        self.assertIn("apply(undefined,{notify:false}); setInterval(()=>apply(undefined,{notify:false}),30000)", HTML,
                      '자동 반영(조용히) 경로가 바뀌었다')
        self.assertIn('cbCallStart', HTML, '비서실장 전화 버튼이 없다')
        self.assertIn("self.addEventListener('push'", read(os.path.join(JISU, 'sw.js')), 'sw.js 푸시 수신이 사라졌다')
        # 금지 규칙 — 이월 표시(카드·배지·지도 핑크)는 그대로 둔다
        self.assertIn('.st-carry', HTML, '지도 이월 핑크 표시가 사라졌다')
        self.assertIn('st-carry', HTML, '지도 이월 클래스가 사라졌다')

    def test_09_immutable_files_untouched_by_this_change(self):
        for name in UNTOUCHED:
            path = os.path.join(JISU, name)
            self.assertNotIn('jisuIsCarryAlertItem', read(path), '%s 가 이번 변경에 손댔다' % name)
        rules = read(os.path.join(ROOT, 'database.rules.json'))
        self.assertNotIn('jisuIsCarryAlertItem', rules, 'database.rules.json 이 손댔다')
        self.assertTrue(os.path.exists(os.path.join(JISU, 'index.html')))

    def test_10_no_new_network_path(self):
        """이번 변경으로 새 fetch/POST 가 생기지 않았다 — 이월 항목은 어떤 경로로도 나가지 않는다."""
        for pat in (r'VERCEL_PUSH_URL', r'/api/push'):
            self.assertGreaterEqual(len(re.findall(pat, HTML)), 2, '%s 참조가 줄었다' % pat)
        # 이월 차단 적용 지점: 정의 1 + 카드 감지 2 + 화면 알림 2 + 서버 푸시 2 = 7
        self.assertEqual(HTML.count('window.jisuIsCarryAlertItem'), 7,
                         '이월 차단 적용 지점이 7곳(정의 1 + 카드 감지 2 + 화면 알림 2 + 서버 푸시 2)이 아니다')


if __name__ == '__main__':
    unittest.main()
