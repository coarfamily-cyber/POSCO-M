# -*- coding: utf-8 -*-
"""POSCO-M 08시 예약 반영 스크립트 — 안전한 보완 2건 정적·동작 검사 (2026-12-17).

① db_put — ETag 를 받지 못했을 때(etag None) '무조건 덮어쓰기'가 아니라
   `if-match: null_etag` 조건부 쓰기로 다른 기기 저장을 지키는지
② run_v2 — notify_new 가 `cmds[-added:]` 위치 자름이 아니라 `ever_added_ids` 기준으로
   신규 카드를 집계하는지(묶음별 목록을 이어 붙인 cmds 에서 새 카드가 끝에 있지 않아도)

운영 DB·ntfy·Web Push 로 나가지 않는다: 이 테스트는 `_request`·`db_get`·`db_put`·
`notify_new`·`morning_tail` 을 모두 가짜로 바꿔 모듈 안에서만 돌린다.
실행: python3 -m unittest tests.safety_sched_20261217_test -v
"""
import datetime
import importlib.util
import io
import json
import os
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SCRIPT = os.path.join(ROOT, '.github', 'scripts', 'jisu_apply_schedule.py')
KST = datetime.timezone(datetime.timedelta(hours=9))


def load_script():
    spec = importlib.util.spec_from_file_location('jisu_apply_schedule_20261217', SCRIPT)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def src():
    with io.open(SCRIPT, encoding='utf-8') as f:
        return f.read()


class SafetySched(unittest.TestCase):
    maxDiff = None

    # ───────────────────────── ① db_put null_etag ─────────────────────────
    def test_01_db_put_null_etag_when_etag_missing(self):
        body = src()
        self.assertIn('elif etag is None:', body, 'etag None 분기가 없다')
        self.assertIn('headers["if-match"] = "null_etag"', body, 'null_etag 조건부 쓰기가 없다')
        # 옛 동작(무조건 쓰기)이 남아 있지 않다 — if etag: / elif etag is None: 두 갈래여야 한다
        i = body.index('def db_put(')
        fn = body[i:body.index('def parse_v(', i)]
        self.assertNotIn('if etag is None:\n        pass', fn)

        sched = load_script()
        seen = []

        def fake_request(url, method='GET', req_body=None, headers=None):
            seen.append({'url': url, 'method': method, 'headers': dict(headers or {})})
            return 200, {}, '{}'

        sched._request = fake_request
        sched._auth_suffix = lambda: ''

        # ETag 를 못 받은 경우 → null_etag 로 조건부 쓰기
        self.assertTrue(sched.db_put('jisu/state/jisu-commands-v1', {'v': '[]'}, None, False))
        self.assertEqual(seen[-1]['headers'].get('if-match'), 'null_etag',
                         'etag None 인데 조건부 쓰기가 걸리지 않았다(무조건 덮어쓰기)')

        # ETag 를 받은 경우 → 그 값 그대로
        self.assertTrue(sched.db_put('jisu/state/jisu-commands-v1', {'v': '[]'}, 'abc123', False))
        self.assertEqual(seen[-1]['headers'].get('if-match'), 'abc123')

        # dry-run 은 나가지 않는다
        n = len(seen)
        self.assertTrue(sched.db_put('jisu/state/jisu-commands-v1', {'v': '[]'}, None, True))
        self.assertEqual(len(seen), n, 'dry-run 인데 요청을 보냈다')

    # ───────────────────────── ② run_v2 notify 집계 ─────────────────────────
    def test_02_run_v2_notify_uses_ever_added_ids(self):
        body = src()
        i = body.index('def run_v2(')
        fn = body[i:body.index('# ---------------------------------------------------------------- main')]
        self.assertNotIn('notify_new([r for r in cmds[-added:]',
                         '옛 위치 자름(cmds[-added:]) 이 남아 있다')
        self.assertIn('str(r.get("id")) in ever_added_ids and not r.get("closed")', fn,
                      'ever_added_ids 기준 집계가 없다')

        sched = load_script()
        today = '2026-12-17'
        now = datetime.datetime(2026, 12, 17, 8, 0, 0, tzinfo=KST)

        parts_cmds = {pt: [] for pt in sched.V2_PARTS}
        # 마지막 묶음(_notice)에 옛 카드가 있다 → cmds 를 이어 붙이면 '끝'은 옛 카드다
        parts_cmds['_notice'].append({'id': 'old1', 'target': '*', 'kind': 'notice',
                                      'text': '기존 공지', 'day': today})
        sch = [{'id': 's1', 'date': today, 'target': 'outbound',
                'kind': 'instruction', 'text': '출고 12 TON'}]

        def node(v):
            return {'v': json.dumps(v, ensure_ascii=False)}

        def fake_db_get(path):
            if path.endswith('_admin/' + sched.SKEY):
                return node(sch), 'etag-sch'
            for pt in sched.V2_PARTS:
                if path == f"{sched.ROOT}/v2/{pt}/{sched.CKEY}":
                    return node(parts_cmds[pt]), 'etag-' + pt
                if path == f"{sched.ROOT}/v2/{pt}/{sched.MKEY}":
                    return node([]), 'etag-m-' + pt
            raise AssertionError('예상 밖 경로: ' + path)

        puts, notified, tails = [], [], []
        sched.kst_now = lambda: now
        sched.db_get = fake_db_get
        sched.db_put = lambda path, value, etag, dry=False: puts.append((path, etag, value.get('v', ''))) or True
        sched.notify_new = lambda recs, web_push=True: notified.append({'ids': [r.get('id') for r in recs], 'web_push': web_push})
        sched.morning_tail = lambda recs, cmds, dry, morning, v2=False: tails.append([r.get('id') for r in recs])

        self.assertEqual(sched.run_v2(False), 0)
        self.assertEqual(len(notified), 1, 'notify_new 호출 횟수가 1이 아니다: ' + repr(notified))
        self.assertEqual(notified[0]['ids'], ['ss1'],
                         '신규 카드(ss1)가 아니라 다른 카드로 알림을 보냈다: ' + repr(notified))
        self.assertFalse(notified[0]['web_push'], '08시 창(morning)인데 개별 Web Push 를 켰다')
        self.assertEqual(tails[-1], ['ss1'], 'morning_tail 이 신규 카드를 받지 않았다')
        # 옛 코드(cmds[-added:]) 였다면 마지막 묶음(_notice)의 옛 카드(old1)를 알렸을 것이다
        self.assertEqual(sched.V2_PARTS[-1], '_notice')
        out_puts = [v for (p, _e, v) in puts if p == f"{sched.ROOT}/v2/outbound/{sched.CKEY}"]
        self.assertTrue(out_puts and 'ss1' in out_puts[-1], '새 카드가 outbound 묶음에 쓰이지 않았다: ' + repr(puts))
        # 새 카드는 제 묶음(outbound)에만 조건부로 쓰였다
        self.assertTrue(any(p == f"{sched.ROOT}/v2/outbound/{sched.CKEY}" for p, _e, _v in puts),
                        'outbound 묶음에 쓰지 않았다: ' + repr(puts))

    def test_03_run_v2_no_positional_notify_left(self):
        """알림 집계가 위치(cmds[-added:])에 기대지 않는다 — 소스 재확인."""
        sched = load_script()
        self.assertIsNotNone(sched.v2_bucket_of({'target': 'outbound'}))
        body = src()
        v2 = body[body.index('def run_v2('):body.index('# ---------------------------------------------------------------- main')]
        notify_line = [ln for ln in v2.splitlines() if 'notify_new(' in ln]
        self.assertEqual(len(notify_line), 1, 'run_v2 의 notify_new 호출이 1곳이 아니다')
        joined = ' '.join(v2.splitlines())
        k = joined.index('notify_new(')
        call = joined[k:k + 400]
        self.assertIn('ever_added_ids', call, '알림 집계가 ever_added_ids 를 쓰지 않는다')
        self.assertNotIn('cmds[-added:]', call, '알림 집계가 위치 자름(cmds[-added:])을 쓴다')


if __name__ == '__main__':
    unittest.main()
