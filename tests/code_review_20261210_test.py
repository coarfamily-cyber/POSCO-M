# 실행: python3 tests/code_review_20261210_test.py   (네트워크 없음)
# 2026-12-10 정적 코드 리뷰 H-6 회귀 — 수량 파싱이 실패해도 08:00 예약 반영 전체가 멈추지 않는다.
#   `_qty_num("1.234,5")` 가 ValueError 로 올라가 run() 까지 스크립트를 끝내던 문제.
import importlib.util
import os
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOTDIR = os.path.dirname(HERE)
sys.path.insert(0, HERE)

SCRIPTS = [
    os.path.join(ROOTDIR, ".github", "scripts", "jisu_apply_schedule.py"),
    os.path.join("/workspace", "scheduled-actions", "jisu-0800-schedule-apply", "jisu_apply_schedule.py"),
]


def load_module(path, name):
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


class T(unittest.TestCase):
    def setUp(self):
        os.environ.pop("FIREBASE_SERVICE_ACCOUNT_JSON", None)
        os.environ["JISU_SERVICE_ACCOUNT_NO_FILE"] = "1"
        self.mods = [(p, load_module(p, "sched_%d" % i)) for i, p in enumerate(SCRIPTS) if os.path.exists(p)]

    def test_both_copies_present_and_same(self):
        self.assertEqual(len(self.mods), 2, "저장소·예약작업 스크립트 두 곳을 모두 확인해야 한다")
        with open(self.mods[0][0], "rb") as a, open(self.mods[1][0], "rb") as b:
            self.assertEqual(a.read(), b.read(), "두 스크립트 사본이 다르다")

    def test_qty_num_normal(self):
        for _, m in self.mods:
            self.assertEqual(m._qty_num("12"), 12.0)
            self.assertEqual(m._qty_num("1,200"), 1200.0)
            self.assertEqual(m._qty_num("1.5"), 1.5)
            self.assertEqual(m._qty_num("1,5"), 1.5)
            self.assertEqual(m._qty_num("5,000.25"), 5000.25)

    def test_qty_num_never_raises(self):
        """비정상 수량도 예외 없이 0.0 을 돌려준다 (2026-12-10 H-6)."""
        bad = ["1.234,5", "1.234.5", "", "abc", "EA", "1,2,3", "-", "1.2.3,4", None]
        for _, m in self.mods:
            for s in bad:
                try:
                    v = m._qty_num(s)
                except Exception as e:          # noqa: BLE001 — 예외가 나면 회귀
                    self.fail("_qty_num(%r) 예외: %s" % (s, e))
                self.assertIsInstance(v, float)
            self.assertEqual(m._qty_num("1.234,5"), 0.0)

    def test_normalize_pallet_survives_bad_qty(self):
        """파렛트 환산 문구에 비정상 수량이 있어도 예외로 멈추지 않고 원문을 그대로 둔다."""
        for _, m in self.mods:
            for s in ["파렛트 1.234,5 EA", "파렛트 1.234.5 EA", "1.234,5 팔레트", "파렛트 EA"]:
                try:
                    out = m.normalize_pallet(s, "inbound")
                except Exception as e:          # noqa: BLE001
                    self.fail("normalize_pallet(%r) 예외: %s" % (s, e))
                self.assertEqual(out, s, "읽지 못한 수량은 원문을 바꾸지 않는다: %r → %r" % (s, out))

    def test_inline_and_dae_text(self):
        for _, m in self.mods:
            self.assertEqual(m._dae_text(0.0), "")
            self.assertEqual(m._dae_text(m._qty_num("288")), "1")
            self.assertEqual(m._dae_text(m._qty_num("432")), "1.5")


if __name__ == "__main__":
    unittest.main(verbosity=2)
