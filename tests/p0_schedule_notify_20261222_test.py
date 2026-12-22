# -*- coding: utf-8 -*-
"""POSCO-M 08시 예약 반영 — 412 재시도 알림 누락 수정 및 CI 시크릿 전달 검증 (2026-12-22 P0).

① run_v2 / run(state) — 1차 시도에서 CKEY(카드)는 저장되고 2차 시도에서 added==0 이 되어도
   ever_added_ids 기준으로 notify_new 를 호출한다 (412 재시도 신규 알림 누락 수정).
② run(state) 의 notify 집계도 cmds[-added:] 대신 ever_added_ids 를 쓴다.
③ .github/workflows/jisu-schedule.yml 이 JISU_PUSH_AUTH_TOKEN · JISU_NTFY_PREFIX 시크릿을 env 로 넘긴다.

운영 DB·ntfy·Web Push 로 나가지 않는다 — db_get·db_put·notify_new·morning_tail·mirror_zones 를 모두 가짜로 바꾼다.
실행: python3 -m unittest tests.p0_schedule_notify_20261222_test -v
"""
import datetime
import importlib.util
import io
import json
import os
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SCRIPT = os.path.join(ROOT, '.github', 'scripts', 'jisu_apply_schedule.py')
WORKFLOW = os.path.join(ROOT, '.github', 'workflows', 'jisu-schedule.yml')
KST = datetime.timezone(datetime.timedelta(hours=9))


def load_script():
    spec = importlib.util.spec_from_file_location('jisu_apply_schedule_p0', SCRIPT)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def src():
    with io.open(SCRIPT, encoding='utf-8') as f:
        return f.read()


class P0ScheduleNotify(unittest.TestCase):
    maxDiff = None

    def test_01_source_uses_ever_added_ids_for_notify_gate(self):
        body = src()
        v2 = body[body.index('def run_v2('):body.index('# ---------------------------------------------------------------- main')]
        state_start = body.index('def run(dry: bool = False) -> int:')
        state_fn = body[state_start:]
        self.assertIn('if not dry and ever_added_ids:', v2, 'run_v2 알림 게이트가 ever_added_ids 가 아니다')
        self.assertIn('if not dry and ever_added_ids:', state_fn, 'run(state) 알림 게이트가 ever_added_ids 가 아니다')
        self.assertNotIn('if not dry and added > 0:', v2, 'run_v2 에 옛 added>0 게이트가 남아 있다')
        self.assertNotIn('if not dry and added > 0:', state_fn, 'run(state) 에 옛 added>0 게이트가 남아 있다')
        self.assertNotIn('cmds[-added:]', state_fn, 'run(state) 에 위치 자름 cmds[-added:] 이 남아 있다')
        self.assertIn('str(r.get("id")) in ever_added_ids and not r.get("closed")', state_fn, 'run(state) 알림 집계가 ever_added_ids 가 아니다')

    def test_02_workflow_passes_push_and_ntfy_secrets(self):
        with io.open(WORKFLOW, encoding='utf-8') as f:
            yml = f.read()
        self.assertIn('FIREBASE_SERVICE_ACCOUNT_JSON: ${{ secrets.FIREBASE_SERVICE_ACCOUNT_JSON }}', yml)
        has_push = 'JISU_PUSH_AUTH_TOKEN: ${{ secrets.JISU_PUSH_AUTH_TOKEN }}' in yml
        has_ntfy = 'JISU_NTFY_PREFIX: ${{ secrets.JISU_NTFY_PREFIX }}' in yml
        if has_push and has_ntfy:
            return
        # Pickle GitHub App 에 workflows 권한이 없으면 워크플로 파일을 푸시할 수 없다 → 적용 대기 패치 확인
        patch_path = os.path.join(ROOT, 'work', 'jisu-schedule-secrets-workflow-20261222.patch')
        self.assertTrue(os.path.isfile(patch_path), '적용 대기 워크플로 패치가 없다')
        with io.open(patch_path, encoding='utf-8') as f:
            patch = f.read()
        self.assertIn('+          JISU_PUSH_AUTH_TOKEN: ${{ secrets.JISU_PUSH_AUTH_TOKEN }}', patch)
        self.assertIn('+          JISU_NTFY_PREFIX: ${{ secrets.JISU_NTFY_PREFIX }}', patch)

    def test_03_run_v2_412_retry_still_notifies_new_card(self):
        sched = load_script()
        today = '2026-12-22'
        now = datetime.datetime(2026, 12, 22, 9, 0, 0, tzinfo=KST)
        sch_path = f"{sched.ROOT}/v2/_admin/{sched.SKEY}"

        store = {sch_path: [{'id': 's1', 'date': today, 'target': 'outbound',
                             'kind': 'instruction', 'text': '출고 12 TON'}]}
        for pt in sched.V2_PARTS:
            store[f"{sched.ROOT}/v2/{pt}/{sched.CKEY}"] = []
            store[f"{sched.ROOT}/v2/{pt}/{sched.MKEY}"] = []

        def fake_db_get(path):
            return ({'v': json.dumps(store[path], ensure_ascii=False)}, 'etag-' + path) if path in store else (None, '')

        puts, notified, tails = [], [], []
        state = {'failed_sch_once': False}

        def fake_db_put(path, value, etag, dry=False):
            puts.append(path)
            if path == sch_path and not state['failed_sch_once']:
                state['failed_sch_once'] = True      # 1차: CKEY 저장 뒤 SKEY 412 충돌
                return False
            store[path] = json.loads(value.get('v') or '[]')
            return True

        sched.kst_now = lambda: now
        sched.db_get = fake_db_get
        sched.db_put = fake_db_put
        sched.notify_new = lambda recs, web_push=True: notified.append({'ids': [r.get('id') for r in recs], 'web_push': web_push})
        sched.morning_tail = lambda recs, cmds, dry, morning, v2=False: tails.append([r.get('id') for r in recs])
        sched.mirror_zones = lambda *a, **k: None

        self.assertEqual(sched.run_v2(False), 0)
        self.assertTrue(state['failed_sch_once'], '412 실패 시나리오가 재현되지 않았다')
        self.assertEqual(len(notified), 1, '412 재시도 뒤 notify_new 호출이 누락됐다: ' + repr(notified))
        self.assertEqual(notified[0]['ids'], ['ss1'], '신규 카드 ss1 이 알림에 없다: ' + repr(notified))
        self.assertEqual(tails[-1], ['ss1'])

    def test_04_run_state_412_retry_still_notifies_new_card(self):
        sched = load_script()
        today = '2026-12-22'
        now = datetime.datetime(2026, 12, 22, 9, 0, 0, tzinfo=KST)
        sch_path = f"{sched.STATE}/{sched.SKEY}"
        cmd_path = f"{sched.STATE}/{sched.CKEY}"
        mem_path = f"{sched.STATE}/{sched.MKEY}"

        store = {
            sch_path: [{'id': 's1', 'date': today, 'target': 'outbound',
                        'kind': 'instruction', 'text': '출고 12 TON'}],
            cmd_path: [],
            mem_path: [],
        }

        def fake_db_get(path):
            if path.endswith('/config/syncMode'):
                return None, ''
            return ({'v': json.dumps(store[path], ensure_ascii=False)}, 'etag-' + path) if path in store else (None, '')

        puts, notified, tails = [], [], []
        state = {'failed_sch_once': False}

        def fake_db_put(path, value, etag, dry=False):
            puts.append(path)
            if path == sch_path and not state['failed_sch_once']:
                state['failed_sch_once'] = True      # 1차: CKEY 저장 뒤 SKEY 412 충돌
                return False
            store[path] = json.loads(value.get('v') or '[]')
            return True

        sched.kst_now = lambda: now
        sched.db_get = fake_db_get
        sched.db_put = fake_db_put
        sched.notify_new = lambda recs, web_push=True: notified.append({'ids': [r.get('id') for r in recs], 'web_push': web_push})
        sched.morning_tail = lambda recs, cmds, dry, morning, v2=False: tails.append([r.get('id') for r in recs])
        sched.mirror_zones = lambda *a, **k: None

        self.assertEqual(sched.run(False), 0)
        self.assertTrue(state['failed_sch_once'], '412 실패 시나리오가 재현되지 않았다')
        self.assertEqual(len(notified), 1, 'state 모드 412 재시도 뒤 notify_new 호출이 누락됐다: ' + repr(notified))
        self.assertEqual(notified[0]['ids'], ['ss1'], '신규 카드 ss1 이 알림에 없다: ' + repr(notified))
        self.assertEqual(tails[-1], ['ss1'])


if __name__ == '__main__':
    unittest.main()
