# 실행: python3 tests/carry_img_apply_test.py   (네트워크 없음 — apply_schedules 함수만 직접 확인)
# 2026-11-30 수뽕 님 지시 회귀: 08시 예약 반영 스크립트가 예약의 사진(img)·톤수(tonText)를 카드로 그대로 옮기는지.
#   · 이월(carry-over)은 대시보드(index.html rollover)가 하고, 이 스크립트에는 이월이 없다 —
#     여기서는 '예약 → 금일작업/특이사항' 반영에서 사진이 빠지지 않는 것만 확인한다.
import importlib.util
import os
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOTDIR = os.path.dirname(HERE)

SPEC = importlib.util.spec_from_file_location("sched_carry_img", os.path.join(ROOTDIR, ".github", "scripts", "jisu_apply_schedule.py"))
sched = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(sched)

IMG = "data:image/jpeg;base64,carry-img-apply-fixture"
IMG2 = "data:image/jpeg;base64,carry-img-apply-fixture-2"


class T(unittest.TestCase):
    def setUp(self):
        self.today = sched.kst_today()

    def test_instruction_card_keeps_img_and_ton(self):
        sch = [{"id": "c1", "date": self.today, "target": "outbound", "kind": "instruction",
                "text": "배차 지시서", "img": IMG, "tonText": "7대 · 73.92 TON"}]
        cmds = []
        added, marked, memos = sched.apply_schedules(sch, cmds, self.today, "11. 30. 08:00")
        self.assertEqual((added, marked), (1, 1))
        card = cmds[0]
        self.assertEqual(card["id"], "sc1")
        self.assertEqual(card.get("img"), IMG, "예약 사진이 카드로 오지 않았다")
        self.assertEqual(card.get("tonText"), "7대 · 73.92 TON")
        self.assertTrue(sch[0].get("applied"))
        self.assertEqual(memos, [])

    def test_past_schedule_closed_card_keeps_img(self):
        sch = [{"id": "c2", "date": "2026-11-25", "target": "outbound", "kind": "instruction",
                "text": "배차 지시서", "img": IMG2}]
        cmds = []
        sched.apply_schedules(sch, cmds, self.today, "11. 30. 08:00")
        card = cmds[0]
        self.assertTrue(card.get("closed"), "지난 날짜 카드는 닫힌 기록으로 들어간다")
        self.assertEqual(card.get("img"), IMG2, "지난 날짜 카드에서 사진이 빠졌다")

    def test_am_pm_split_only_first_has_img(self):
        sch = [{"id": "c3", "date": self.today, "target": "inbound", "kind": "instruction",
                "text": "오전 HH 54 TON, 오후HH 36 TON", "img": IMG, "tonText": "90 TON"}]
        cmds = []
        sched.apply_schedules(sch, cmds, self.today, "11. 30. 08:00")
        self.assertEqual([c["id"] for c in cmds], ["sc3", "sc3-1"])
        self.assertEqual(cmds[0].get("img"), IMG, "첫 카드에 사진이 없다")
        self.assertNotIn("img", cmds[1], "둘째 카드에는 사진을 붙이지 않는다(중복 저장 방지)")
        self.assertNotIn("tonText", cmds[1])

    def test_memo_keeps_img(self):
        sch = [{"id": "c4", "date": self.today, "target": "environment", "kind": "memo",
                "text": "분진 심함", "img": IMG}]
        cmds, memos = [], []
        sched.apply_schedules(sch, cmds, self.today, "11. 30. 08:00", memos)
        self.assertEqual(cmds, [])
        self.assertEqual(len(memos), 1)
        self.assertEqual(memos[0].get("img"), IMG, "특이사항 사진이 빠졌다")

    def test_no_img_no_field(self):
        sch = [{"id": "c5", "date": self.today, "target": "inbound", "kind": "instruction", "text": "입고 640 EA"}]
        cmds = []
        sched.apply_schedules(sch, cmds, self.today, "11. 30. 08:00")
        self.assertNotIn("img", cmds[0])
        self.assertNotIn("tonText", cmds[0])


if __name__ == "__main__":
    unittest.main(verbosity=2)
