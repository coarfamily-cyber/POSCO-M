# 실행: python3 tests/h2_push_dedup_test.py
# 2026-12-01 H-2 회귀: 08시 정기 실행에서 같은 새 작업지시가 Web Push 로 두 번 울리지 않는다.
#   · 예약이 반영되면 notify_new() 가 카드마다 개별 Web Push(target) 를 쐈고,
#     바로 다음 줄 morning_tail() → send_push_notifications() 가 구역별 + 관리자 요약(zone) 을 또 쐈다.
#   · 수정 후: morning=True(08시 시간대)면 notify_new() 는 ntfy.sh 만 보내고 Web Push 는 요약 발송 한 곳에서만 나간다.
#   · 네트워크 없음: _request 를 schedule_mirror_test.FakeDB 로 바꿔 끼운다(실제 DB·푸시 발송 금지).
import os
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import schedule_mirror_test as base  # noqa: E402  (FakeDB·make_full_db·make_v2_db 재사용)

sched = base.sched


def pushes(db):
    """(zone 발송, target 발송) — send_push_notifications 는 zone, notify_new 은 target 본문을 쓴다."""
    zone, target = [], []
    for url, body in db.posts:
        if "/api/push" not in url or not isinstance(body, dict):
            continue
        (zone if "zone" in body else target).append(body)
    return zone, target


class H2(unittest.TestCase):
    def setUp(self):
        os.environ.pop("FIREBASE_SERVICE_ACCOUNT_JSON", None)
        os.environ["JISU_SERVICE_ACCOUNT_NO_FILE"] = "1"
        os.environ.pop("JISU_ZONE_MIRROR", None)
        os.environ.pop("JISU_PUSH_API_URL", None)
        os.environ.pop("JISU_PUSH_AUTH_TOKEN", None)
        # 2026-12-19 P0-2: ntfy 접두사는 JISU_NTFY_PREFIX 환경변수로만 받는다 — 기존 동작 검사용 값
        self._orig_ntfy = os.environ.get("JISU_NTFY_PREFIX")
        os.environ["JISU_NTFY_PREFIX"] = "posco-jisu-test"
        sched._AUTH_CACHE.clear()
        self._orig_push_url = sched.PUSH_API_URL
        sched.PUSH_API_URL = "https://posco-m.vercel.app/api/push"
        self._orig_window = sched.in_0800_window
        sched.in_0800_window = lambda now: True       # 08시 시간대 고정

    def tearDown(self):
        sched.PUSH_API_URL = self._orig_push_url
        sched.in_0800_window = self._orig_window
        if self._orig_ntfy is None:
            os.environ.pop("JISU_NTFY_PREFIX", None)
        else:
            os.environ["JISU_NTFY_PREFIX"] = self._orig_ntfy

    def run_with(self, db, dry=False):
        orig, orig_open = sched._request, sched.urllib.request.urlopen
        sched._request = db.request
        sched.urllib.request.urlopen = base._no_network
        try:
            self.assertEqual(sched.run(dry=dry), 0)
        finally:
            sched._request, sched.urllib.request.urlopen = orig, orig_open

    # ---------------- 08시 정기 실행: 개별 발송 없음, 요약만 ----------------
    def test_0800_no_individual_web_push(self):
        db = base.make_full_db()
        self.run_with(db)
        zone, target = pushes(db)
        self.assertEqual(target, [], "08시 정기 실행에서 개별(target) Web Push 는 보내지 않는다")
        self.assertTrue(zone, "요약 Web Push 는 그대로 나간다")
        self.assertTrue(any("ntfy.sh" in u for u, _ in db.posts), "ntfy.sh 알림은 그대로 나간다")

    def test_0800_each_device_once(self):
        """구역 3곳 + 관리자 1대 → 4건. 같은 새 작업지시로 두 번 울리지 않는다."""
        today = sched.kst_today()
        sch = [
            {"id": "700", "date": today, "target": "pitch", "kind": "instruction", "text": "피치 10 TON"},
            {"id": "701", "date": today, "target": "outbound", "kind": "instruction", "text": "출고 2대"},
            {"id": "702", "date": today, "target": "inbound", "kind": "instruction", "text": "입고 3대"},
        ]
        db = base.make_full_db(sch=sch, inbound={})
        self.run_with(db)
        zone, target = pushes(db)
        self.assertEqual(target, [])
        zones = [p["zone"] for p in zone]
        self.assertEqual(sorted(zones), ["inbound", "master", "outbound", "pitch"], f"기기마다 1건: {zones}")

    def test_0800_single_notice_is_not_doubled(self):
        today = sched.kst_today()
        sch = [{"id": "710", "date": today, "target": "*", "kind": "notice", "text": "전체 공지"}]
        db = base.make_full_db(sch=sch, inbound={})
        self.run_with(db)
        zone, target = pushes(db)
        self.assertEqual(target, [])
        self.assertEqual([p["zone"] for p in zone], ["all"], "전체 발송 1건")

    def test_0800_v2_mode_no_individual_web_push(self):
        db = base.make_v2_db()
        self.run_with(db)
        zone, target = pushes(db)
        self.assertEqual(target, [])
        self.assertTrue(zone)

    def test_0800_dry_run_sends_nothing(self):
        db = base.make_full_db()
        self.run_with(db, dry=True)
        self.assertEqual(db.posts, [])

    # ---------------- 08시 밖(백업 실행): 예전처럼 개별 Web Push 유지 ----------------
    def test_outside_window_keeps_individual_web_push(self):
        sched.in_0800_window = lambda now: False
        db = base.make_full_db()
        self.run_with(db)
        zone, target = pushes(db)
        self.assertTrue(target, "08시 밖에서는 요약이 없으므로 개별 Web Push 가 필요하다")
        self.assertEqual(zone, [], "요약은 보내지 않는다(기존 동작)")
        self.assertTrue(any("ntfy.sh" in u for u, _ in db.posts))

    # ---------------- notify_new 단독: 인자 기본값은 예전과 같다 ----------------
    def test_notify_new_default_keeps_web_push(self):
        db = base.FakeDB({})
        orig = sched._request
        sched._request = db.request
        try:
            sched.notify_new([{"id": "x1", "target": "pitch", "text": "새 지시"}])
        finally:
            sched._request = orig
        zone, target = pushes(db)
        self.assertEqual(len(target), 1)
        self.assertEqual(target[0]["target"], "pitch")

    def test_notify_new_web_push_off_keeps_ntfy(self):
        db = base.FakeDB({})
        orig = sched._request
        sched._request = db.request
        try:
            sched.notify_new([{"id": "x2", "target": "pitch", "text": "새 지시"}], web_push=False)
        finally:
            sched._request = orig
        zone, target = pushes(db)
        self.assertEqual(target, [])
        self.assertTrue(any("ntfy.sh" in u for u, _ in db.posts), "ntfy 는 그대로")

    # ---------------- 2026-12-19 P0-2: 토픽 접두사는 환경변수로만 ----------------
    def test_ntfy_topic_uses_env_prefix(self):
        db = base.FakeDB({})
        orig = sched._request
        sched._request = db.request
        try:
            sched.notify_new([{"id": "x3", "target": "pitch", "text": "새 지시"}], web_push=False)
        finally:
            sched._request = orig
        topics = [b.get("topic") for u, b in db.posts if "ntfy.sh" in u and isinstance(b, dict)]
        self.assertEqual(sorted(topics), ["posco-jisu-test-master", "posco-jisu-test-pitch"],
                         "ntfy 토픽이 JISU_NTFY_PREFIX 로 만들어지지 않았다: %r" % (topics,))
        self.assertNotIn("posco-jisu-9m4k2p", str(topics), "하드코딩된 옛 접두사가 남았다")

    def test_ntfy_skipped_without_prefix_but_web_push_kept(self):
        """JISU_NTFY_PREFIX 가 비면 ntfy 만 건너뛰고 Web Push 는 그대로 보낸다."""
        os.environ.pop("JISU_NTFY_PREFIX", None)
        db = base.FakeDB({})
        orig = sched._request
        sched._request = db.request
        try:
            sched.notify_new([{"id": "x4", "target": "pitch", "text": "새 지시"}])
        finally:
            sched._request = orig
        self.assertFalse(any("ntfy.sh" in u for u, _ in db.posts), "접두사 미설정이면 ntfy 를 보내면 안 된다")
        zone, target = pushes(db)
        self.assertEqual(len(target), 1, "ntfy 를 건너뛰어도 Web Push 는 보낸다")
        self.assertEqual(target[0]["target"], "pitch")


class Mirror(unittest.TestCase):
    """저장소 스크립트와 예약 실행본은 같은 파일이어야 한다(SHA256 동일)."""

    def test_two_copies_identical(self):
        import hashlib
        repo_root = os.path.dirname(HERE)
        a = os.path.join(repo_root, ".github", "scripts", "jisu_apply_schedule.py")
        # 예약 실행본은 저장소 형제 폴더일 수도, 상위 폴더일 수도 있다 — 있는 쪽을 쓴다
        cand = [os.path.join(os.path.dirname(repo_root), "scheduled-actions"),
                os.path.join(os.path.dirname(os.path.dirname(repo_root)), "scheduled-actions")]
        b = None
        for c in cand:
            p = os.path.join(c, "jisu-0800-schedule-apply", "jisu_apply_schedule.py")
            if os.path.exists(p):
                b = p
                break
        if not b:
            self.skipTest("예약 실행본이 이 환경에 없다")
        ha = hashlib.sha256(open(a, "rb").read()).hexdigest()
        hb = hashlib.sha256(open(b, "rb").read()).hexdigest()
        self.assertEqual(ha, hb, "두 사본의 SHA256 이 달라졌다")


if __name__ == "__main__":
    unittest.main(verbosity=1)
