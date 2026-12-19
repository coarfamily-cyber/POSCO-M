# 실행: python3 tests/schedule_mirror_test.py   (네트워크 없음: _request 를 가짜 DB로 바꿔 실제 run() 흐름 확인)
import hashlib
import importlib.util
import io
import json
import urllib.error
import os
import subprocess
import sys
import unittest
from datetime import timedelta

HERE = os.path.dirname(os.path.abspath(__file__))
ROOTDIR = os.path.dirname(HERE)
SPEC = importlib.util.spec_from_file_location("sched", os.path.join(ROOTDIR, ".github", "scripts", "jisu_apply_schedule.py"))
sched = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(sched)


class FakeDB:
    def __init__(self, tree, interfere=None):
        self.tree = tree
        self.calls = []
        self.posts = []              # 알림 요청(ntfy·Web Push)의 URL·본문
        self.etag = 1
        self.interfere = interfere   # (경로, 함수): 그 경로에 처음 PUT 할 때 다른 기기가 먼저 저장한 것처럼 바꿈

    def tag(self, path):
        return hashlib.sha1(json.dumps(self.get(path), sort_keys=True, ensure_ascii=False).encode()).hexdigest()

    def _path(self, url):
        p = url.split(".firebasedatabase.app/", 1)[1].split("?", 1)[0]
        return p[:-5] if p.endswith(".json") else p

    def get(self, path):
        cur = self.tree
        for k in [x for x in path.split("/") if x]:
            if not isinstance(cur, dict) or k not in cur:
                return None
            cur = cur[k]
        return cur

    def set(self, path, value):
        ks = [x for x in path.split("/") if x]
        if value is None:   # 실제 RTDB처럼: 삭제할 때 빈 상위 칸을 만들지 않음
            cur = self.tree
            for k in ks[:-1]:
                if not isinstance(cur, dict) or k not in cur:
                    return
                cur = cur[k]
            cur.pop(ks[-1], None)
            return
        cur = self.tree
        for k in ks[:-1]:
            cur = cur.setdefault(k, {})
        cur[ks[-1]] = value

    def request(self, url, method="GET", body=None, headers=None):
        self.calls.append((method, url))
        if "ntfy.sh" in url or "/api/push" in url:   # 알림(ntfy·Web Push)은 DB가 아니다
            try:
                self.posts.append((url, json.loads(body.decode("utf-8"))))
            except Exception:
                self.posts.append((url, None))
            return 200, {}, "{}"
        path = self._path(url)
        if method == "GET":
            return 200, {"ETag": self.tag(path)}, json.dumps(self.get(path))
        if method == "PUT":
            if self.interfere and self.interfere[0] == path:
                fn = self.interfere[1]
                self.interfere = None
                fn(self)
            im = (headers or {}).get("if-match")
            if im and im != self.tag(path):
                raise urllib.error.HTTPError(url, 412, "Precondition Failed", {}, io.BytesIO(b'{"error":"etag"}'))
            self.set(path, json.loads(body.decode("utf-8")))
            self.etag += 1
            return 200, {}, "{}"
        if method == "PATCH":
            for k, v in json.loads(body.decode("utf-8")).items():
                self.set((path + "/" + k) if path else k, v)
            return 200, {}, "{}"
        raise AssertionError("unexpected " + method)


def make_db(zones_rev=None, interfere=None):
    today = sched.kst_today()
    sch = [{"id": "100", "date": today, "target": "pitch", "kind": "instruction", "text": "피치 예약 작업"},
           {"id": "101", "date": today, "target": "2", "kind": "instruction", "text": "2동 예약 작업"},
           {"id": "102", "date": today, "target": "*", "kind": "notice", "text": "예약 공지"}]
    cmds = [{"id": "a1", "target": "outbound", "kind": "instruction", "text": "기존", "day": today}]
    tree = {"jisu": {"state": {
        "jisu-schedule-v1": {"v": json.dumps(sch, ensure_ascii=False), "t": 1, "by": "x"},
        "jisu-commands-v1": {"v": json.dumps(cmds, ensure_ascii=False), "t": 1, "by": "x"}}}}
    if zones_rev is not None:
        tree["jisu"]["zonesRev"] = zones_rev
    return FakeDB(tree, interfere)


def day_str(offset_days=0, hm="00:10"):
    """(YYYY-MM-DD, 'MM. DD. HH:MM') — 대시보드 표기 completedAt 만들 때 쓴다."""
    d = sched.kst_now() + timedelta(days=offset_days)
    return sched.kst_today(d), f"{d.month:02d}. {d.day:02d}. {hm}"


def make_full_db(sch=None, cmds=None, inbound=None, interfere=None):
    """08시 마감·입고 초기화·Web Push 까지 한 번에 도는 DB."""
    today = sched.kst_today()
    yesterday, y_at = day_str(-1)
    _t, t_at = day_str(0, "23:59")
    if sch is None:
        sch = [{"id": "200", "date": today, "target": "pitch", "kind": "instruction", "text": "오전 피치 100 TON, 오후 출고 2대"}]
    if cmds is None:
        cmds = [
            {"id": "a1", "target": "outbound", "kind": "instruction", "text": "기존", "day": today},
            # 어제 00:10 완료 → 08시 마감 대상
            {"id": "c_old", "target": "pitch", "kind": "instruction", "text": "어제 완료", "day": yesterday,
             "completed": True, "completedAt": y_at},
            # 오늘 23:59 완료 → 마감 대상 아님
            {"id": "c_now", "target": "outbound", "kind": "instruction", "text": "오늘 늦게 완료", "day": today,
             "completed": True, "completedAt": t_at},
            # 데모 카드는 건드리지 않는다
            {"id": "demo_dispatch_1", "target": "*", "kind": "instruction", "text": "데모", "completed": True},
        ]
    if inbound is None:
        inbound = {
            today: {"day": today, "rows": [{"rid": "r1", "item": "SH", "qty": 3}],
                    "archivedRows": [{"rid": "r0", "item": "HH", "qty": 1}], "workState": "work", "shiftKey": "D"},
            yesterday: {"day": yesterday, "rows": [{"rid": "r9", "item": "SH", "qty": 7}],
                        "archivedRows": [], "workState": "idle", "shiftKey": "D"},
        }
    tree = {"jisu": {"state": {
        "jisu-schedule-v1": {"v": json.dumps(sch, ensure_ascii=False), "t": 1, "by": "x"},
        "jisu-commands-v1": {"v": json.dumps(cmds, ensure_ascii=False), "t": 1, "by": "x"},
        "jisu-inbound-records-v1": {"v": json.dumps(inbound, ensure_ascii=False), "t": 1, "by": "x"}}}}
    return FakeDB(tree, interfere)


def state_cmds(db):
    return json.loads(db.tree["jisu"]["state"]["jisu-commands-v1"]["v"])


def state_inbound(db):
    return json.loads(db.tree["jisu"]["state"]["jisu-inbound-records-v1"]["v"])


def _no_network(*a, **k):
    raise AssertionError("테스트에서 실제 네트워크 요청이 나갔습니다 — _request 를 가짜로 바꿔야 합니다")


class T(unittest.TestCase):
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
        # 실행 시각과 무관하게 08시 마감·초기화·알림을 검사한다 (시간대 동작은 따로 테스트)
        self._orig_window = sched.in_0800_window
        sched.in_0800_window = lambda now: True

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
        sched.urllib.request.urlopen = _no_network   # 실수로라도 실제 인터넷(운영 DB·푸시)으로 나가지 않게
        try:
            self.assertEqual(sched.run(dry=dry), 0)
        finally:
            sched._request, sched.urllib.request.urlopen = orig, orig_open

    def test_flow_and_mirror(self):
        db = make_db()
        self.run_with(db)
        methods = [m for m, u in db.calls if "ntfy" not in u and "/api/push" not in u]
        self.assertEqual(methods[:2], ["GET", "GET"])
        self.assertIn("PUT", methods)
        puts = [i for i, m in enumerate(methods) if m == "PUT"]
        self.assertIn("PATCH", methods, "구역 복사")
        self.assertGreater(methods.index("PATCH"), puts[-1], "구역 복사는 카드·예약 저장 성공 뒤")
        j = db.tree["jisu"]
        cmd_t = j["state"]["jisu-commands-v1"]["t"]
        self.assertEqual(j["zonesRev"], cmd_t)
        self.assertIn("s100", j["zones"]["pitch"]["commands"])
        self.assertIn("a1", j["zones"]["outbound"]["commands"])
        self.assertIn("s101", j["zones"]["_admin"]["commands"], "2동 예약은 _admin 칸")
        self.assertIn("s102", j["notices"])
        self.assertNotIn("production-a", j.get("zones", {}))

    def test_no_auth_urls_unchanged(self):
        db = make_db()
        self.run_with(db)
        self.assertFalse(any("access_token" in u for _, u in db.calls))

    def test_bad_secret_falls_back_without_crash(self):
        os.environ["FIREBASE_SERVICE_ACCOUNT_JSON"] = "{not json"
        db = make_db()
        self.run_with(db)
        self.assertFalse(any("access_token" in u for _, u in db.calls))
        ids = [x["id"] for x in json.loads(db.tree["jisu"]["state"]["jisu-commands-v1"]["v"])]
        self.assertIn("s100", ids, "비밀값이 잘못돼도 예약 반영은 정상 진행")

    def test_newer_copy_not_overwritten(self):
        db = make_db(zones_rev=9_000_000_000_000_000)
        self.run_with(db)
        self.assertNotIn("zones", db.tree["jisu"])
        self.assertNotIn("PATCH", [m for m, _ in db.calls])

    def test_mirror_off_by_env(self):
        os.environ["JISU_ZONE_MIRROR"] = "0"
        db = make_db()
        self.run_with(db)
        self.assertNotIn("PATCH", [m for m, _ in db.calls])

    # ---------------- 통합본 추가 기능: 08시 마감 · 입고 초기화 · Web Push ----------------
    def test_0800_close_cleanup_and_push(self):
        db = make_full_db()
        self.run_with(db)
        cmds = {x["id"]: x for x in state_cmds(db)}
        self.assertTrue(cmds["c_old"].get("closed"), "08:00 이전 완료 → closed")
        self.assertNotIn("closed", cmds["c_now"], "08:00 이후 완료는 그대로")
        self.assertNotIn("closed", cmds["demo_dispatch_1"], "데모 카드는 건드리지 않음")

        today, yesterday = sched.kst_today(), day_str(-1)[0]
        inb = state_inbound(db)
        self.assertEqual(inb[today]["rows"], [], "입고 입력칸 비움")
        self.assertEqual([r["rid"] for r in inb[today]["archivedRows"]], ["r0", "r1"], "기존 보관분 뒤로 이어 붙임")
        self.assertEqual(inb[today]["workState"], "idle")
        self.assertEqual(inb[today]["shiftKey"], today + "-am")
        self.assertEqual(inb[yesterday]["rows"], [], "다른 날짜 입력칸도 비움")
        self.assertEqual([r["rid"] for r in inb[yesterday]["archivedRows"]], ["r9"], "비운 값은 보관")

        push = [p for u, p in db.posts if "/api/push" in u and isinstance(p, dict) and "zone" in p]
        self.assertTrue(push, "Web Push 발송")
        self.assertIn("08시 새 작업지시", push[0]["title"])
        zones = {p["zone"] for p in push}
        self.assertTrue({"master", "pitch"} <= zones, zones)
        self.assertTrue(any("ntfy.sh" in u for u, _ in db.posts), "새 카드 ntfy 알림")

    def test_am_pm_split_makes_two_cards(self):
        db = make_full_db(inbound={})
        self.run_with(db)
        cards = [x for x in state_cmds(db) if x["id"].startswith("s200")]
        self.assertEqual([c["id"] for c in cards], ["s200", "s200-1"])
        self.assertEqual(cards[0]["text"], "오전 피치 100 TON")
        self.assertEqual(cards[1]["text"], "오후 출고 2대")
        self.assertEqual(cards[0]["at"], cards[1]["at"], "같은 시각으로 등록")

    def test_am_pm_split_not_for_notice_and_time_only(self):
        self.assertEqual(sched.split_am_pm("오전 10시~ 오후 2시~"), ["오전 10시~ 오후 2시~"])
        self.assertEqual(sched.split_am_pm("오전 공지 오후 공지", "notice"), ["오전 공지 오후 공지"])
        self.assertEqual(sched.split_am_pm("출고 오전에 하지마"), ["출고 오전에 하지마"])
        # 2026-11-27: 한글 조사·어미가 바로 붙으면 라벨이 아니다
        for t in ("오전에 피치 오후에 출고", "오전까지 대기, 오후부터 작업", "오전중 점검, 오후반 근무",
                  "오전10시~ 오후2시~", "출고 20 TON 오전, 30 TON 오후"):
            self.assertEqual(sched.split_am_pm(t), [t], t)

    def test_am_pm_split_no_space_label(self):
        """2026-11-27 수뽕 님: '오후HH 36 TON' 처럼 라벨 뒤 공백 없이 영문·숫자가 붙어도 두 작업으로 나눈다."""
        self.assertEqual(sched.split_am_pm("오전 HH 54 TON, 오후HH 36 TON"), ["오전 HH 54 TON", "오후 HH 36 TON"])
        self.assertEqual(sched.split_am_pm("오전HH 54 TON, 오후HH 36 TON"), ["오전 HH 54 TON", "오후 HH 36 TON"])
        self.assertEqual(sched.split_am_pm("오전 JH 18 TON, 오후JH 18 TON"), ["오전 JH 18 TON", "오후 JH 18 TON"])
        self.assertEqual(sched.split_am_pm("오전L1 4 TON, 오후L1 2 TON"), ["오전 L1 4 TON", "오후 L1 2 TON"])
        self.assertEqual(sched.split_am_pm("오전 RAS-2 8 TON, 오후RAS-2 6 TON"),
                         ["오전 RAS-2 8 TON", "오후 RAS-2 6 TON"])
        self.assertEqual(sched.split_am_pm("오전 4PLT, 오후2PLT"), ["오전 4PLT", "오후 2PLT"])

    # ---------------- A-3: 특이사항(memo) 예약은 작업 카드가 아니라 jisu-memos-v1 로 ----------------
    def test_memo_schedule_goes_to_memos_not_cmds(self):
        today = sched.kst_today()
        past = day_str(-2)[0]
        sch = [
            {"id": "500", "date": today, "target": "*", "kind": "memo", "text": "도색 냄새 심함", "by": "김"},
            {"id": "501", "date": past, "target": "outbound", "kind": "memo", "text": "지난 특이사항"},
            {"id": "502", "date": today, "target": "pitch", "kind": "instruction", "text": "피치 10 TON"},
        ]
        db = make_full_db(sch=sch, inbound={})
        self.run_with(db)
        cmds = state_cmds(db)
        self.assertFalse([c for c in cmds if c["id"] in ("s500", "s501")], "특이사항은 금일작업에 안 들어간다")
        self.assertTrue(any(c["id"] == "s502" for c in cmds), "일반 예약은 그대로 카드")
        memos = json.loads(db.tree["jisu"]["state"]["jisu-memos-v1"]["v"])
        byid = {m["id"]: m for m in memos}
        self.assertIn("m500", byid)
        self.assertIn("m501", byid)
        self.assertEqual(byid["m500"]["target"], "*")
        self.assertEqual(byid["m500"]["tag"], "issue", "대시보드 schToMemo 와 같은 tag")
        self.assertEqual(byid["m500"]["text"], "도색 냄새 심함")
        self.assertEqual(byid["m500"]["day"], today)
        self.assertNotIn("closed", byid["m500"])
        self.assertTrue(byid["m501"].get("closed"), "지난 날 특이사항은 마감 기록")
        self.assertEqual(byid["m501"]["at"], sched.at_of_midnight(past))
        sch_after = json.loads(db.tree["jisu"]["state"]["jisu-schedule-v1"]["v"])
        self.assertTrue(all(s.get("applied") for s in sch_after), "세 건 모두 applied 마킹")

    def test_memo_schedule_is_idempotent(self):
        today = sched.kst_today()
        sch2 = [{"id": "600", "date": today, "target": "*", "kind": "memo", "text": "한 번만"}]
        memos = []
        added, marked, new = sched.apply_schedules(sch2, [], today, "11. 23. 08:00", memos)
        self.assertEqual((added, len(new), marked), (0, 1, 1))
        again = [{"id": "600", "date": today, "target": "*", "kind": "memo", "text": "한 번만"}]
        added2, marked2, new2 = sched.apply_schedules(again, [], today, "11. 23. 08:00", memos)
        self.assertEqual((added2, len(new2)), (0, 0))
        self.assertEqual(len([m for m in memos if m["id"] == "m600"]), 1)

    # ---------------- A-8: 08시 푸시에서 관리자(master) 중복 울림 금지 ----------------
    def test_push_master_notified_once_for_many_zones(self):
        today = sched.kst_today()
        sch = [
            {"id": "700", "date": today, "target": "pitch", "kind": "instruction", "text": "피치 10 TON"},
            {"id": "701", "date": today, "target": "outbound", "kind": "instruction", "text": "출고 2대"},
            {"id": "702", "date": today, "target": "inbound", "kind": "instruction", "text": "입고 3대"},
        ]
        db = make_full_db(sch=sch, inbound={})
        self.run_with(db)
        push = [p for u, p in db.posts if "/api/push" in u and isinstance(p, dict) and "zone" in p]
        zones = [p["zone"] for p in push]
        self.assertEqual(zones.count("master"), 1, f"관리자 기기는 1번만: {zones}")
        self.assertEqual(sorted(z for z in zones if z != "master"), ["inbound", "outbound", "pitch"])
        for p in push:
            if p["zone"] in ("pitch", "outbound", "inbound"):
                self.assertTrue(p.get("skipMaster"), f"구역 발송은 관리자 기기 제외: {p}")

    def test_push_all_broadcast_is_single_request(self):
        today = sched.kst_today()
        sch = [{"id": "710", "date": today, "target": "*", "kind": "instruction", "text": "전체 10 TON"},
               {"id": "711", "date": today, "target": "pitch", "kind": "instruction", "text": "피치 1 TON"}]
        db = make_full_db(sch=sch, inbound={})
        self.run_with(db)
        push = [p for u, p in db.posts if "/api/push" in u and isinstance(p, dict) and "zone" in p]
        self.assertEqual([p["zone"] for p in push], ["all"], "전체 발송 한 번이면 관리자·모든 구역을 덮는다")

    def test_pallet_normalized_on_apply(self):
        today = sched.kst_today()
        sch = [{"id": "300", "date": today, "target": "inbound", "kind": "instruction",
                "text": "16 KG 파렛트 576 EA"},
               {"id": "301", "date": today, "target": "inbound:16kg 파렛트", "kind": "instruction",
                "text": "432 EA"},
               {"id": "302", "date": today, "target": "inbound", "kind": "instruction",
                "text": "알루미늄 파우치백 600 EA"}]
        db = make_full_db(sch=sch, inbound={})
        self.run_with(db)
        text = {x["id"]: x["text"] for x in state_cmds(db)}
        self.assertEqual(text["s300"], "16 KG 파렛트 2대")
        self.assertEqual(text["s301"], "1.5대")
        self.assertEqual(text["s302"], "알루미늄 파우치백 600 EA", "파렛트 품목이 아니면 그대로")

    def test_split_matches_index_html(self):
        samples = [["오전 피치 100 TON, 오후 출고 2대", None],
                   ["오전 10시~ 피치, 오후 2시~ 출고", None],
                   ["[피치] 오전 4PLT · 오후 2PLT", None],
                   ["오전 공지 오후 공지", "notice"],
                   ["출고 오전에 하지마", None],
                   ["오전 10시~ 오후 2시~", None],
                   ["오전에 피치 오후에 출고", None],
                   ["오전 HH 54 TON, 오후HH 36 TON", None],
                   ["오전HH 54 TON, 오후HH 36 TON", None],
                   ["오전 JH 18 TON, 오후JH 18 TON", None],
                   ["오전L1 4 TON, 오후L1 2 TON", None],
                   ["오전 RAS-2 8 TON, 오후RAS-2 6 TON", None],
                   ["오전 4PLT, 오후2PLT", None],
                   ["오전중 점검, 오후반 근무", None],
                   ["오전까지 대기, 오후부터 작업", None],
                   ["출고 20 TON 오전, 30 TON 오후", None]]
        js_code = r"""
const fs=require('fs'); const html=fs.readFileSync(process.argv[1],'utf8');
const b=html.indexOf('window.jisuAmPmSplitText');
const e=html.indexOf('window.jisuExpandAmPmItems');
if(b<0||e<0) throw new Error('am/pm block not found');
const fn=new Function('window', html.slice(b,e)+'\nreturn window.jisuAmPmSplitText;');
const f=fn({});
process.stdout.write(JSON.stringify(JSON.parse(process.argv[2]).map(s=>f(s[0], s[1]||null))));
"""
        out = subprocess.run(["node", "-e", js_code, os.path.join(ROOTDIR, "JISU", "index.html"),
                              json.dumps(samples, ensure_ascii=False)],
                             capture_output=True, text=True, check=True).stdout
        py = [sched.split_am_pm(t, k) for t, k in samples]
        self.assertEqual(py, json.loads(out))

    def test_idle_run_writes_nothing(self):
        today = sched.kst_today()
        sch = [{"id": "400", "date": today, "target": "pitch", "kind": "instruction",
                "text": "이미 반영", "applied": True, "appliedAt": "11. 22. 08:00"}]
        cmds = [{"id": "a1", "target": "outbound", "kind": "instruction", "text": "기존", "day": today}]
        db = make_full_db(sch=sch, cmds=cmds, inbound={})
        self.run_with(db)
        self.assertNotIn("PUT", [m for m, _ in db.calls], "바뀐 것이 없으면 쓰지 않음")
        self.assertNotIn("PATCH", [m for m, _ in db.calls])
        push = [p for u, p in db.posts if "/api/push" in u and isinstance(p, dict) and "zone" in p]
        self.assertTrue(push, "대기 안내는 보냄")
        self.assertEqual(push[0]["title"], "⏰ 08시 작업지시 1건 대기", "새 카드가 없으면 대기 안내")

    def test_0800_window_hours(self):
        mk = lambda h: sched.kst_now().replace(hour=h, minute=0)
        win = self._orig_window       # setUp 의 고정(항상 true) 대신 실제 시간대 판단
        for h in (6, 8, 9):
            self.assertTrue(win(mk(h)), h)
        for h in (0, 5, 10, 12, 23):
            self.assertFalse(win(mk(h)), h)

    def test_outside_window_applies_but_keeps_inputs(self):
        sched.in_0800_window = lambda now: False    # GitHub cron 이 몇 시간 늦게 도는 경우
        db = make_full_db()
        self.run_with(db)
        self.assertIn("s200", [x["id"] for x in state_cmds(db)], "예약 반영은 그대로")
        inb = state_inbound(db)
        today = sched.kst_today()
        self.assertTrue(inb[today]["rows"], "낮에 도는 백업 실행은 입고 입력칸을 비우지 않음")
        self.assertNotEqual(inb[today]["shiftKey"], today + "-am")
        summary = [p for u, p in db.posts if "/api/push" in u and isinstance(p, dict) and "zone" in p]
        self.assertEqual(summary, [], "늦은 요약 알림은 보내지 않음")
        self.assertTrue(any("ntfy.sh" in u for u, _ in db.posts), "새 카드 알림은 그대로")

    def test_ntfy_skipped_when_prefix_unset(self):
        """2026-12-19 P0-2: JISU_NTFY_PREFIX 가 비면 ntfy 만 건너뛰고 Web Push 는 그대로 보낸다."""
        os.environ.pop("JISU_NTFY_PREFIX", None)
        db = make_full_db()
        self.run_with(db)
        self.assertFalse(any("ntfy.sh" in u for u, _ in db.posts), "접두사 미설정이면 ntfy 를 보내지 않는다")
        push = [p for u, p in db.posts if "/api/push" in u and isinstance(p, dict) and "zone" in p]
        self.assertTrue(push, "ntfy 를 건너뛰어도 Web Push 요약은 보낸다")

    def test_dry_run_reads_only(self):
        db = make_full_db()
        before = json.dumps(db.tree, sort_keys=True, ensure_ascii=False)
        self.run_with(db, dry=True)
        self.assertNotIn("PUT", [m for m, _ in db.calls])
        self.assertNotIn("PATCH", [m for m, _ in db.calls])
        self.assertEqual(db.posts, [], "dry-run 은 알림도 보내지 않음")
        self.assertEqual(json.dumps(db.tree, sort_keys=True, ensure_ascii=False), before)

    def test_conflict_412_retries_and_keeps_other_device_change(self):
        def other_device(fdb):
            cur = json.loads(fdb.tree["jisu"]["state"]["jisu-commands-v1"]["v"])
            cur.append({"id": "dev1", "target": "pitch", "kind": "instruction", "text": "다른 기기"})
            fdb.tree["jisu"]["state"]["jisu-commands-v1"] = {
                "v": json.dumps(cur, ensure_ascii=False), "t": 2, "by": "dev"}
        db = make_db(interfere=("jisu/state/jisu-commands-v1", other_device))
        self.run_with(db)
        ids = [x["id"] for x in state_cmds(db)]
        self.assertIn("dev1", ids, "다른 기기 저장 보존")
        self.assertIn("s100", ids)
        self.assertEqual(len(ids), len(set(ids)), "중복 없음")
        self.assertEqual(ids.count("s100"), 1)

    def test_same_result_as_index_html(self):
        sample = [
            {"id": "a1", "target": "outbound", "kind": "instruction", "text": "A"},
            {"id": "a2", "target": "outbound:2", "kind": "instruction", "text": "B"},
            {"id": "d1", "target": "1", "kind": "instruction", "text": "1동"},
            {"id": "h1", "target": "", "kind": "instruction", "text": "대상 없음"},
            {"id": "n1", "target": "*", "kind": "notice", "text": "공지"},
            {"id": "n2", "target": "pitch", "kind": "notice", "text": "구역 공지"},
            {"id": "bad.id", "target": "pitch", "text": "X"},
            {"id": 5, "target": "pitch", "text": "숫자 id"},
        ]
        py = sched.mirror_updates(sample, 7)
        js_code = r"""
const fs=require('fs'); const html=fs.readFileSync(process.argv[1],'utf8');
const b=html.indexOf('/* ZONE-MIRROR-BEGIN'), e=html.indexOf('/* ZONE-MIRROR-END */');
const block=html.slice(b, e+'/* ZONE-MIRROR-END */'.length);
let captured=null;
const db={ref(p){return {once(){return Promise.resolve({val:()=>null});}, update(o){captured=o;return Promise.resolve();}};}};
const fn=new Function('db','window','ROOT','lastRemote','baseRev','console',block+'\nreturn mirrorZones;');
const mz=fn(db,{JISU_ZONE_MIRROR:true},'jisu',{},{},{warn(){}});
mz('jisu-commands-v1', process.argv[2], 7);
setTimeout(()=>process.stdout.write(JSON.stringify(captured)),20);
"""
        out = subprocess.run(["node", "-e", js_code, os.path.join(ROOTDIR, "JISU", "index.html"), json.dumps(sample, ensure_ascii=False)],
                             capture_output=True, text=True, check=True).stdout
        js = json.loads(out)
        self.assertEqual(json.dumps(py, sort_keys=True, ensure_ascii=False), json.dumps(js, sort_keys=True, ensure_ascii=False))


def make_v2_db(interfere=None, pitch_extra=None, inbound=None):
    today = sched.kst_today()
    sch = [{"id": "100", "date": today, "target": "pitch", "kind": "instruction", "text": "피치 예약 작업"},
           {"id": "101", "date": today, "target": "2", "kind": "instruction", "text": "2동 예약 작업"},
           {"id": "102", "date": today, "target": "*", "kind": "notice", "text": "예약 공지"},
           {"id": "103", "date": "2999-01-01", "target": "pitch", "kind": "instruction", "text": "먼 미래 예약"}]
    v2 = {pt: {"jisu-commands-v1": {"v": "[]", "t": 1, "by": "m"}} for pt in sched.V2_PARTS}
    v2["outbound"]["jisu-commands-v1"]["v"] = json.dumps([{"id": "a1", "target": "outbound", "kind": "instruction", "text": "기존", "day": today}], ensure_ascii=False)
    if pitch_extra:
        v2["pitch"]["jisu-commands-v1"]["v"] = json.dumps(pitch_extra, ensure_ascii=False)
    v2["_admin"]["jisu-schedule-v1"] = {"v": json.dumps(sch, ensure_ascii=False), "t": 1, "by": "m"}
    state_cmds = {"v": "[]", "t": 1, "by": "frozen", "mode": "v2"}
    tree = {"jisu": {"config": {"syncMode": "v2"}, "v2": v2, "state": {"jisu-commands-v1": state_cmds}}}
    if inbound is not None:
        v2["inbound"]["jisu-inbound-records-v1"] = {"v": json.dumps(inbound, ensure_ascii=False), "t": 1, "by": "m"}
    return FakeDB(tree, interfere)


class V2(unittest.TestCase):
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
        sched.in_0800_window = lambda now: True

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
        sched.urllib.request.urlopen = _no_network   # 실수로라도 실제 인터넷(운영 DB·푸시)으로 나가지 않게
        try:
            self.assertEqual(sched.run(dry=dry), 0)
        finally:
            sched._request, sched.urllib.request.urlopen = orig, orig_open

    def part(self, db, pt, key="jisu-commands-v1"):
        return json.loads(db.tree["jisu"]["v2"][pt][key]["v"])

    def test_v2_cards_go_to_their_parts(self):
        db = make_v2_db()
        self.run_with(db)
        self.assertEqual([x["id"] for x in self.part(db, "pitch")], ["s100"])
        self.assertEqual([x["id"] for x in self.part(db, "_admin")], ["s101"])
        self.assertEqual([x["id"] for x in self.part(db, "_notice")], ["s102"])
        self.assertEqual([x["id"] for x in self.part(db, "outbound")], ["a1"], "다른 묶음은 그대로")
        sch = self.part(db, "_admin", "jisu-schedule-v1")
        self.assertEqual([s.get("applied", False) for s in sch], [True, True, True, False])

    def test_v2_does_not_touch_state_or_mirror(self):
        db = make_v2_db()
        self.run_with(db)
        self.assertEqual(db.tree["jisu"]["state"]["jisu-commands-v1"]["v"], "[]")
        self.assertNotIn("PATCH", [m for m, _ in db.calls])
        self.assertNotIn("zones", db.tree["jisu"])

    def test_v2_writes_only_changed_parts(self):
        db = make_v2_db()
        self.run_with(db)
        puts = sorted(u.split(".firebasedatabase.app/")[1].split(".json")[0] for m, u in db.calls if m == "PUT")
        self.assertEqual(puts, ["jisu/v2/_admin/jisu-commands-v1", "jisu/v2/_admin/jisu-schedule-v1",
                                "jisu/v2/_notice/jisu-commands-v1", "jisu/v2/pitch/jisu-commands-v1"])

    def test_v2_conflict_retries_and_keeps_other_device_change(self):
        def other_device(fdb):
            cur = json.loads(fdb.tree["jisu"]["v2"]["pitch"]["jisu-commands-v1"]["v"])
            cur.append({"id": "dev1", "target": "pitch", "kind": "instruction", "text": "다른 기기"})
            fdb.tree["jisu"]["v2"]["pitch"]["jisu-commands-v1"] = {"v": json.dumps(cur, ensure_ascii=False), "t": 2, "by": "dev"}
        db = make_v2_db(interfere=("jisu/v2/pitch/jisu-commands-v1", other_device))
        self.run_with(db)
        ids = [x["id"] for x in self.part(db, "pitch")]
        self.assertIn("dev1", ids)
        self.assertIn("s100", ids)
        self.assertEqual(len(ids), len(set(ids)), "중복 없음")
        self.assertEqual(len([i for x in sched.V2_PARTS for i in [y["id"] for y in self.part(db, x)] if i == "s101"]), 1)

    def test_v2_second_run_is_noop(self):
        db = make_v2_db()
        self.run_with(db)
        n = len(db.calls)
        self.run_with(db)
        self.assertNotIn("PUT", [m for m, _ in db.calls[n:]])

    def test_v2_closes_completed_in_its_part(self):
        yesterday, y_at = day_str(-1)
        _, t_at = day_str(0, "23:59")
        pitch_extra = [
            {"id": "c_old", "target": "pitch", "kind": "instruction", "text": "어제 완료",
             "day": yesterday, "completed": True, "completedAt": y_at},
            {"id": "c_now", "target": "pitch", "kind": "instruction", "text": "오늘 늦게 완료",
             "day": sched.kst_today(), "completed": True, "completedAt": t_at},
        ]
        db = make_v2_db(pitch_extra=pitch_extra)
        self.run_with(db)
        cards = {x["id"]: x for x in self.part(db, "pitch")}
        self.assertTrue(cards["c_old"].get("closed"), "08:00 이전 완료 → closed")
        self.assertNotIn("closed", cards["c_now"])
        self.assertIn("s100", cards, "예약 카드도 같은 묶음에")

    def test_v2_cleanup_uses_inbound_bucket(self):
        today = sched.kst_today()
        inb = {today: {"day": today, "rows": [{"rid": "r1", "item": "SH", "qty": 2}],
                       "archivedRows": [], "workState": "work", "shiftKey": "D"}}
        db = make_v2_db(inbound=inb)
        self.run_with(db)
        after = json.loads(db.tree["jisu"]["v2"]["inbound"]["jisu-inbound-records-v1"]["v"])
        self.assertEqual(after[today]["rows"], [])
        self.assertEqual([r["rid"] for r in after[today]["archivedRows"]], ["r1"])
        self.assertEqual(after[today]["shiftKey"], today + "-am")

    def test_bucket_same_as_index_html(self):
        sample = [{"target": "outbound"}, {"target": "outbound:2"}, {"target": "1"}, {"target": ""}, {},
                  {"target": "*"}, {"target": "pitch", "kind": "notice"}, {"target": "warehouse"}, {"target": "production-h"}]
        py = [sched.v2_bucket_of(x) for x in sample]
        js_code = r"""
const fs=require('fs'); const html=fs.readFileSync(process.argv[1],'utf8');
const b=html.indexOf('/* SYNC-V2-BEGIN'), e=html.indexOf('/* SYNC-V2-END */');
const block=html.slice(b, e);
const fn=new Function('lsGet','lsSet','STATE_KEYS','ROOT','db','paint', block+';return v2BucketOf;');
const f=fn(()=>null,()=>{},[],'jisu',null,()=>{});
process.stdout.write(JSON.stringify(JSON.parse(process.argv[2]).map(f)));
"""
        out = subprocess.run(["node", "-e", js_code, os.path.join(ROOTDIR, "JISU", "index.html"), json.dumps(sample)],
                             capture_output=True, text=True, check=True).stdout
        self.assertEqual(py, json.loads(out))
        self.assertEqual(sched.V2_PARTS, json.loads(subprocess.run(["node", "-e", r"""
const fs=require('fs'); const html=fs.readFileSync(process.argv[1],'utf8');
const b=html.indexOf('/* SYNC-V2-BEGIN'), e=html.indexOf('/* SYNC-V2-END */');
const fn=new Function('lsGet','lsSet','STATE_KEYS','ROOT','db','paint', html.slice(b,e)+';return V2_PARTS;');
process.stdout.write(JSON.stringify(fn(()=>null,()=>{},[],'jisu',null,()=>{})));
""", os.path.join(ROOTDIR, "JISU", "index.html")], capture_output=True, text=True, check=True).stdout))


class Regressions20261201(unittest.TestCase):
    """2026-12-01 버그리포트 2-6(예약·08시 초기화 스크립트) 수정 회귀."""

    def setUp(self):
        os.environ.pop("FIREBASE_SERVICE_ACCOUNT_JSON", None)
        os.environ["JISU_SERVICE_ACCOUNT_NO_FILE"] = "1"
        sched._AUTH_CACHE.clear()

    def tearDown(self):
        os.environ.pop("FIREBASE_SERVICE_ACCOUNT_JSON", None)
        os.environ["JISU_SERVICE_ACCOUNT_NO_FILE"] = "1"
        sched._AUTH_CACHE.clear()

    def test_at_of_midnight_guards_bad_date(self):
        self.assertEqual(sched.at_of_midnight("2026-12-01"), "12. 01. 00:00")
        for bad in ["", "2026", "2026-xx-01", "abc-def-ghi", None]:
            self.assertEqual(sched.at_of_midnight(bad), "")

    def test_split_once_ignores_non_label_am(self):
        # 앞쪽 '오전에'는 라벨이 아니다 — 두 번째 '오전' 을 기준으로 나눠야 한다
        out = sched._split_once("오전에 확인 오전 10 TON, 오후 20 TON")
        self.assertIsNotNone(out)
        self.assertEqual(len(out), 2, "라벨이 아닌 '오전에'를 기준으로 잘랐다: " + str(out))
        self.assertTrue(out[0].endswith("10 TON"), out)
        self.assertIn("20 TON", out[1])

    def test_done_exactly_at_cutoff_is_not_closed(self):
        from datetime import datetime
        now = datetime(2026, 12, 1, 8, 30, tzinfo=sched.KST)
        today = "2026-12-01"
        cmds = [
            {"id": "a_at", "completed": True, "day": today, "completedAt": "12. 01. 08:00"},
            {"id": "b_before", "completed": True, "day": today, "completedAt": "12. 01. 07:59"},
        ]
        sched.close_completed_before_0800(cmds, today, now)
        self.assertFalse(cmds[0].get("closed"), "정각 완료는 아직 숨기지 않는다")
        self.assertTrue(cmds[1].get("closed"), "기준 이전 완료는 마감한다")

    def test_cleanup_0800_dedupes_rid_and_keeps_day_shift(self):
        today = sched.kst_today()
        other = "2026-11-30"
        inb = {
            today: {"day": today, "rows": [{"rid": "r1", "qty": 1}, {"rid": "r0", "qty": 9}],
                    "archivedRows": [{"rid": "r0", "qty": 1}], "workState": "work", "shiftKey": "D"},
            other: {"day": other, "rows": [{"rid": "r5", "qty": 5}], "archivedRows": [], "workState": "work"},
        }
        db = make_full_db(inbound=inb)
        orig, orig_open = sched._request, sched.urllib.request.urlopen
        sched._request = db.request
        sched.urllib.request.urlopen = _no_network
        try:
            sched.cleanup_completed_inputs_0800(dry=False)
        finally:
            sched._request, sched.urllib.request.urlopen = orig, orig_open
        after = state_inbound(db)
        rids = [r["rid"] for r in after[today]["archivedRows"]]
        self.assertEqual(rids.count("r0"), 1, "이미 보관된 rid 를 또 넣었다: " + str(rids))
        self.assertIn("r1", rids)
        self.assertEqual(after[today]["rows"], [])
        self.assertEqual(after[today]["shiftKey"], today + "-am")
        self.assertEqual(after[other]["shiftKey"], other + "-am", "기록마다 자기 날짜의 교대로 표시해야 한다")
        self.assertIn("r5", [r["rid"] for r in after[other]["archivedRows"]])

    def test_cleanup_0800_retries_on_412(self):
        today = sched.kst_today()
        inb = {today: {"day": today, "rows": [{"rid": "r1", "qty": 1}], "archivedRows": [], "workState": "work"}}
        def interfere(db):
            # 다른 기기가 먼저 다른 칸을 바꾼 상황
            db.set("jisu/state/other", {"v": "1"})
        db = make_full_db(inbound=inb, interfere=("jisu/state/jisu-inbound-records-v1", interfere))
        orig, orig_open = sched._request, sched.urllib.request.urlopen
        sched._request = db.request
        sched.urllib.request.urlopen = _no_network
        try:
            sched.cleanup_completed_inputs_0800(dry=False)
        finally:
            sched._request, sched.urllib.request.urlopen = orig, orig_open
        after = state_inbound(db)
        self.assertEqual(after[today]["rows"], [], "412 뒤 다시 읽어 초기화하지 않았다")
        self.assertIn("r1", [r["rid"] for r in after[today]["archivedRows"]])

    def test_auth_suffix_failure_is_cached(self):
        os.environ["FIREBASE_SERVICE_ACCOUNT_JSON"] = "not-a-json"
        self.assertEqual(sched._auth_suffix(), "")
        self.assertTrue(sched._AUTH_CACHE.get("failed"), "실패를 기억하지 않는다(요청마다 같은 예외 반복)")
        # 두 번째 호출은 실패 기록을 보고 곧바로 빈 문자열(재시도 없음)
        self.assertEqual(sched._auth_suffix(), "")

    def test_urgent_schedule_memo_keeps_urgent(self):
        today = sched.kst_today()
        sch = [{"id": "300", "date": today, "target": "pitch", "kind": "memo", "text": "분진 심함", "urgent": True}]
        db = make_full_db(sch=sch, inbound={})
        orig, orig_open = sched._request, sched.urllib.request.urlopen
        sched._request = db.request
        sched.urllib.request.urlopen = _no_network
        orig_win = sched.in_0800_window
        sched.in_0800_window = lambda now: True
        try:
            self.assertEqual(sched.run(dry=False), 0)
        finally:
            sched._request, sched.urllib.request.urlopen = orig, orig_open
            sched.in_0800_window = orig_win
        memos = json.loads(db.tree["jisu"]["state"]["jisu-memos-v1"]["v"])
        rec = [m for m in memos if m.get("id") in ("m300", "s300")]
        self.assertEqual(len(rec), 1, "예약 메모가 추가되지 않았다: " + json.dumps(memos, ensure_ascii=False))
        self.assertTrue(rec[0].get("urgent"), "긴급 표시가 사라졌다")

    def test_script_copies_are_identical(self):
        a = os.path.join(ROOTDIR, ".github", "scripts", "jisu_apply_schedule.py")
        b = os.path.join(os.path.dirname(os.path.dirname(ROOTDIR)), "scheduled-actions", "jisu-0800-schedule-apply", "jisu_apply_schedule.py")
        if not os.path.exists(b):
            self.skipTest("예약 실행본이 이 작업공간에 없다")
        with open(a, "rb") as f1, open(b, "rb") as f2:
            self.assertEqual(hashlib.sha256(f1.read()).hexdigest(), hashlib.sha256(f2.read()).hexdigest(),
                             "예약 실행본(.github/scripts ↔ scheduled-actions)이 다르다")


if __name__ == "__main__":
    unittest.main(verbosity=1)
