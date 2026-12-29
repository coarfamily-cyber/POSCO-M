#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
JISU(지수 통합 관제 상황실) 달력 예약 스케줄 자동 반영 — 매일 08:00 KST

이 파일 한 벌이 두 곳에서 같은 일을 한다(두 경로의 내용은 항상 같게 유지한다).
  · GitHub Actions : .github/workflows/jisu-schedule.yml  (cron 0 23 * * *, JISU_APPLY_BY=gh-actions-0800)
  · 피클 예약 작업 : scheduled-actions/jisu-0800-schedule-apply/  (JISU_APPLY_BY=pickle-0800)

JISU/index.html 안의 달력 자동 적용 로직(apply(), window.JISU_SCHEDULE_APPLY_TIME=08:00)과
완전히 같은 규칙으로, Firebase Realtime DB 의 jisu-schedule-v1(jisu/state/jisu-schedule-v1)을
읽어 아직 적용되지 않은 예약을 jisu-commands-v1(금일작업·공지)에 등록하고 applied 로 마킹한다.
kind == 'memo'(특이사항) 예약은 금일작업이 아니라 jisu-memos-v1 로 보낸다(대시보드 schToMemo 와 같음).

- s.date <  today : 지난 예약 → at "MM. DD. 00:00", closed=true (이월/과거 기록)
- s.date == today : 오늘 예약 → at "MM. DD. HH:MM"(현재 KST), closed 없음
- 이미 같은 id('s'+s.id)의 작업이 있으면 카드는 추가하지 않고 applied 마킹만 한다.
- 내용 기반 중복 가드(2026-12-29): 같은 날 같은 구역의 미마감 카드와 핵심 문구가 같거나, 같은 톤수에
  한쪽은 기본 대상(outbound)·다른 쪽은 세부 대상(outbound:RAS-2)이거나 문구가 톤수만('52.5 TON')이면
  두 번째 카드를 만들지 않고 applied·dupOf(existing card id)만 마킹한다.
- 본문에 "오전 … 오후 …" 가 함께 있으면 index.html 과 같은 규칙으로 두 작업으로 나눈다
  (두 번째부터 id 뒤에 -1, -2 … / 사진·톤수는 첫 작업에만).
- 파렛트·팔레트 품목의 EA/개 수량은 288 EA = 1대로 환산한다(index.html 과 같은 규칙).
- 08:00 마감: 08:00 이전에 완료된 작업은 closed=true 로 화면에서 내린다.
- 08:00 초기화: 입고 입력칸(jisu-inbound-records-v1)의 rows 를 모두 archivedRows 로 옮기고 비운다
  (실적·엑셀 자료는 archivedRows·workState 등에 그대로 보존).
  단 초기화와 요약 알림은 08시 일에만 의미가 있으므로 06:00~09:59 KST 실행에서만 한다
  — 깃허브 예약(cron)이 몇 시간 늦게 돌아도 낮에 입력칸을 비우지 않는다(예약 반영은 그대로).
- 반영·마감 뒤 Web Push(요약)와 ntfy(새 카드) 알림을 보낸다. 알림 실패는 반영 결과에 영향 없음.
- 바뀐 것이 없으면 DB에 아무것도 쓰지 않고 정상 종료한다.

Firebase REST 쓰기는 X-Firebase-ETag / if-match 조건부 요청으로 보호한다.
(그 사이 대시보드에서 저장이 일어났다면 412로 되돌아오고, 다시 읽어 재계산한다.)

DB 구조가 v2(구역 묶음, jisu/config/syncMode = "v2")면 자동으로 v2 규칙으로 동작한다.

사용:
    python3 jisu_apply_schedule.py            # 실제 반영
    python3 jisu_apply_schedule.py --dry-run  # 읽기만 하고 무엇을 할지 출력
    python3 jisu_apply_schedule.py --now 2026-12-30T08:00 --dry-run   # 시각 고정 점검(쓰기 없음)
환경:
    JISU_APPLY_BY             기록용 실행 주체 표기
    JISU_ZONE_MIRROR=0        구역 복사본 갱신 끄기
    JISU_PUSH_API_URL         Web Push 주소(기본 https://posco-m.vercel.app/api/push)
    JISU_PUSH_AUTH_TOKEN      Web Push 인증 토큰(선택)
    FIREBASE_SERVICE_ACCOUNT_JSON  서비스 계정 인증(선택)
"""
from __future__ import annotations

import base64
import glob
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone

DB_URL = "https://posco-m-jisu-default-rtdb.asia-southeast1.firebasedatabase.app"
PUSH_API_URL = os.environ.get("JISU_PUSH_API_URL", "https://posco-m.vercel.app/api/push").strip()
ROOT = "jisu"
STATE = f"{ROOT}/state"
SKEY = "jisu-schedule-v1"
CKEY = "jisu-commands-v1"
MKEY = "jisu-memos-v1"          # 특이사항 (대시보드 schToMemo 와 같은 곳)
INB = "jisu-inbound-records-v1"
BY = os.environ.get("JISU_APPLY_BY", "gh-actions-0800")   # 실행 주체 표기(기록용)

KST = timezone(timedelta(hours=9))  # 한국 표준시는 DST 없음 (tzdata 불필요)
TIMEOUT = 30
MAX_TRIES = 5


# ---------------------------------------------------------------- 시간 표기
_NOW_ARG: datetime | None = None      # 테스트·점검용 --now 고정 시각 (KST)


def kst_now() -> datetime:
    if _NOW_ARG is not None:
        return _NOW_ARG
    return datetime.now(KST)


def kst_today(now: datetime | None = None) -> str:
    n = now or kst_now()
    return f"{n.year:04d}-{n.month:02d}-{n.day:02d}"


def now_str(now: datetime | None = None) -> str:
    """대시보드와 같은 표기: '11. 17. 08:00'"""
    n = now or kst_now()
    return f"{n.month:02d}. {n.day:02d}. {n.hour:02d}:{n.minute:02d}"


def at_of_midnight(day: str) -> str:
    """'2026-11-16' -> '11. 16. 00:00' (망가진 날짜는 빈 문자열 — 예외로 08시 작업 전체를 멈추지 않는다)"""
    p = str(day).split("-")
    if len(p) >= 3:
        try:
            return f"{int(p[1]):02d}. {int(p[2]):02d}. 00:00"
        except (TypeError, ValueError):
            return ""
    return ""


# ---------------------------------------------------------------- 서비스 계정 인증
# DB 보안 규칙을 잠근 뒤에는 인증 없는 요청이 401 로 막히므로, 이 스크립트는 서비스 계정으로 인증한다.
#   1순위  환경변수 FIREBASE_SERVICE_ACCOUNT_JSON (GitHub Secret · 예약작업 환경변수)
#   2순위  워크스페이스의 키 파일  .secrets/posco-m-service-account.json
#          → attachments/*/posco-m-jisu-firebase-adminsdk-*.json (최신 것)
#   ※ 키 JSON 은 저장소(repos/POSCO-M) 안에 절대 두지 않는다. 저장소 밖 워크스페이스에만 둔다.
#   google-auth 가 있으면 그것으로, 없으면 cryptography 로 RS256 JWT 를 직접 서명해 토큰을 받는다.
#   키가 없거나 인증에 실패하면 예전처럼 인증 없이 진행한다(그 경우 잠긴 규칙에서는 401 로 막힌다).
_AUTH_CACHE: dict = {}
RTDB_SCOPE = ("https://www.googleapis.com/auth/firebase.database "
              "https://www.googleapis.com/auth/userinfo.email")
KEY_GLOB = "posco-m-jisu-firebase-adminsdk-*.json"


def _service_account_info():
    """서비스 계정 키(딕셔너리) 또는 None. 환경변수 → 워크스페이스 키 파일 순서."""
    raw = os.environ.get("FIREBASE_SERVICE_ACCOUNT_JSON", "").strip()
    if raw:
        try:
            info = json.loads(raw)
            if isinstance(info, dict) and info.get("client_email") and info.get("private_key"):
                return info
        except Exception:
            pass
        return None
    if os.environ.get("JISU_SERVICE_ACCOUNT_NO_FILE", "").strip() == "1":
        return None                      # 테스트·점검용 킬 스위치(키 파일 자동 탐색 끄기)
    try:
        here = os.path.dirname(os.path.abspath(__file__))
        roots = []
        p = here
        for _ in range(4):                      # 스크립트 위치 기준 위쪽 폴더들(예약작업·저장소 사본 모두)
            p = os.path.dirname(p)
            if p and p not in roots:
                roots.append(p)
        if os.getcwd() not in roots:
            roots.append(os.getcwd())
        cands = []
        env_file = os.environ.get("JISU_SERVICE_ACCOUNT_FILE", "").strip()
        for base in roots:
            if env_file:
                cands.append(env_file if os.path.isabs(env_file) else os.path.join(base, env_file))
            cands.append(os.path.join(base, ".secrets", "posco-m-service-account.json"))
            cands.extend(sorted(glob.glob(os.path.join(base, "attachments", "*", KEY_GLOB)), reverse=True))
        for path in cands:
            try:
                if not path or not os.path.isfile(path):
                    continue
                with open(path, "r", encoding="utf-8") as f:
                    info = json.load(f)
                if isinstance(info, dict) and info.get("client_email") and info.get("private_key"):
                    return info
            except Exception:
                continue
    except Exception:
        return None
    return None


def _fetch_access_token(info: dict):
    """(access_token, 만료 epoch). google-auth 가 있으면 쓰고, 없으면 RS256 JWT 를 직접 서명한다."""
    try:
        from google.oauth2 import service_account  # type: ignore
        import google.auth.transport.requests  # type: ignore
        creds = service_account.Credentials.from_service_account_info(info, scopes=RTDB_SCOPE.split())
        creds.refresh(google.auth.transport.requests.Request())
        return creds.token, time.time() + 3000
    except ImportError:
        pass
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import padding

    def b64(raw: bytes) -> str:
        return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")

    now = int(time.time())
    header = b64(json.dumps({"alg": "RS256", "typ": "JWT"}, separators=(",", ":")).encode())
    claim = b64(json.dumps({
        "iss": info["client_email"], "scope": RTDB_SCOPE,
        "aud": "https://oauth2.googleapis.com/token",
        "iat": now, "exp": now + 3600,
    }, separators=(",", ":")).encode())
    key = serialization.load_pem_private_key(info["private_key"].encode(), password=None)
    sig = key.sign((header + "." + claim).encode(), padding.PKCS1v15(), hashes.SHA256())
    body = urllib.parse.urlencode({
        "grant_type": "urn:ietf:params:oauth:grant-type:jwt-bearer",
        "assertion": header + "." + claim + "." + b64(sig),
    }).encode()
    req = urllib.request.Request("https://oauth2.googleapis.com/token", data=body, method="POST",
                                 headers={"Content-Type": "application/x-www-form-urlencoded"})
    with urllib.request.urlopen(req, timeout=TIMEOUT) as r:
        j = json.loads(r.read().decode("utf-8"))
    return j["access_token"], time.time() + int(j.get("expires_in") or 3600)


def _auth_token() -> str:
    """서비스 계정 Bearer 토큰(없으면 ""). 한 번 실패하면 이 실행에서는 다시 시도하지 않는다."""
    if _AUTH_CACHE.get("failed"):
        return ""
    if _AUTH_CACHE.get("token") and _AUTH_CACHE.get("exp", 0) > time.time() + 60:
        return _AUTH_CACHE["token"]
    info = _AUTH_CACHE.get("info")
    if info is None:
        info = _service_account_info()
        if not info:
            _AUTH_CACHE["failed"] = True
            print("[warn] 서비스 계정 키가 없어 인증 없이 진행합니다(잠긴 규칙에서는 401 로 막힙니다).")
            return ""
        _AUTH_CACHE["info"] = info
    try:
        token, exp = _fetch_access_token(info)
        if not token:
            raise ValueError("empty token")
    except Exception as e:  # 라이브러리 없음·키 오류·네트워크 → 인증 없이 진행
        _AUTH_CACHE["failed"] = True
        print(f"[warn] 서비스 계정 인증 실패, 인증 없이 진행: {type(e).__name__}")
        return ""
    _AUTH_CACHE["token"] = token
    _AUTH_CACHE["exp"] = exp
    print("[jisu] 서비스 계정 인증 사용")
    return token


def _auth_suffix() -> str:
    tok = _auth_token()
    return "?access_token=" + tok if tok else ""


# ---------------------------------------------------------------- DB I/O
def _request(url: str, method: str = "GET", body: bytes | None = None, headers: dict | None = None):
    req = urllib.request.Request(url, data=body, method=method, headers=headers or {})
    with urllib.request.urlopen(req, timeout=TIMEOUT) as r:
        return r.status, dict(r.headers), r.read().decode("utf-8")


def db_get(path: str):
    """(parsed_json_or_None, etag_or_None) 를 돌려준다."""
    url = f"{DB_URL}/{path}.json" + _auth_suffix()
    last = None
    for attempt in range(1, MAX_TRIES + 1):
        try:
            status, headers, text = _request(url, "GET", headers={"X-Firebase-ETag": "true"})
            etag = headers.get("ETag") or headers.get("etag")
            return (json.loads(text) if text and text.strip() else None), etag
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as e:
            last = e
            print(f"[warn] GET {path} 실패({attempt}/{MAX_TRIES}): {e}")
            time.sleep(2 * attempt)
    raise SystemExit(f"[error] DB 읽기 실패: {path} ({last})")


def db_put(path: str, value: dict, etag: str | None, dry: bool = False):
    """조건부 PUT. 412(ETag 불일치)면 False 를 돌려준다."""
    if dry:
        print(f"[dry-run] PUT {path} (etag={etag})")
        return True
    body = json.dumps(value, ensure_ascii=False).encode("utf-8")
    headers = {"Content-Type": "application/json; charset=utf-8"}
    if etag:
        headers["if-match"] = etag
    elif etag is None:
        # 2026-12-17 보완 — ETag 헤더를 받지 못했을 때 그냥 쓰면 '무조건 덮어쓰기'가 되어
        # 그사이 다른 기기·대시보드가 저장한 내용을 지운다. '노드 없음'을 뜻하는 null_etag 로
        # 조건부 쓰기를 걸어, 그사이 생겼으면 412 → 다시 읽어 재계산하게 한다.
        headers["if-match"] = "null_etag"
    url = f"{DB_URL}/{path}.json" + _auth_suffix()
    last = None
    for attempt in range(1, MAX_TRIES + 1):
        try:
            status, _, text = _request(url, "PUT", body, headers)
            print(f"[ok] PUT {path} -> HTTP {status} {text[:120]}")
            return True
        except urllib.error.HTTPError as e:
            payload = ""
            try:
                payload = e.read().decode("utf-8")
            except Exception:
                pass
            if e.code == 412:
                print(f"[retry] {path}: ETag 불일치(412) — 다시 읽어 재계산합니다. {payload[:160]}")
                return False
            last = f"HTTP {e.code} {payload[:200]}"
            print(f"[warn] PUT {path} 실패({attempt}/{MAX_TRIES}): {last}")
            time.sleep(2 * attempt)
        except (urllib.error.URLError, TimeoutError) as e:
            last = e
            print(f"[warn] PUT {path} 실패({attempt}/{MAX_TRIES}): {e}")
            time.sleep(2 * attempt)
    raise SystemExit(f"[error] DB 쓰기 실패: {path} ({last})")


def parse_v(node):
    """{"v": "<json string>"} -> python object"""
    if not isinstance(node, dict):
        return []
    raw = node.get("v")
    if not isinstance(raw, str):
        return []
    try:
        val = json.loads(raw)
    except json.JSONDecodeError:
        print("[warn] v 파싱 실패 — 빈 목록으로 처리")
        return []
    return val if isinstance(val, list) else []


def dump_v(value) -> str:
    """대시보드(JSON.stringify)와 같은 표기: 공백 없음, 한글 그대로."""
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


# ------------------------------------------------- 오전/오후 분리 (index.html 과 같은 규칙)
AMPM_RE = re.compile(r"(오전|오후)")
_BOUNDARY_RE = re.compile(r"[\s,·;:/|、()\[\]{}<>~\-]")
_TIME_ONLY_RE = re.compile(r"\d{0,2}(?:시|:\d{1,2})(?:[~\-–]\d{0,2}(?:시|:\d{1,2})?)?(?:부터|까지|이후|이전|경|분)?")


def _time_only(body: str) -> bool:
    t = re.sub(r"\s+", "", body or "")
    if not t:
        return True
    return bool(_TIME_ONLY_RE.fullmatch(t))


def _split_once(s: str):
    """한 항목 안에 오전 … 과 오후 … 가 함께 있으면 두 토막으로 나눈다."""
    marks = []
    for m in AMPM_RE.finditer(s):
        i = m.start()
        before = s[i - 1] if i > 0 else ""
        after = s[i + 2:]
        if before and not _BOUNDARY_RE.match(before):
            continue
        if not re.match(r"[\s,·;:/|、()~\-A-Za-z0-9]", after):   # '오전에' 처럼 한글이 붙은 말은 라벨이 아니다. 공백·구두점·영문·숫자는 허용("오후HH 36 TON" — index.html 과 같은 규칙)
            continue
        marks.append((i, m.group(1)))
    if not marks:
        return None
    am_pos = [i for i, l in marks if l == "오전"]
    pm_pos = [i for i, l in marks if l == "오후"]
    if not am_pos or not pm_pos:
        return None
    cut = next((i for i in pm_pos if i > am_pos[0]), None)
    if cut is None:
        return None
    head = re.sub(r"[\s,·;:/|、\-]+$", "", s[:cut]).strip()
    tail = re.sub(r"^[\s,·;:/|、\-]+", "", s[cut:]).strip()
    if not head or not tail:
        return None
    # 앞쪽 비라벨 '오전에' 같은 말에 속지 않게, 라벨 위치(am_pos[0])에서 앞 공백 제거분을 뺀다 (index.html 과 같은 규칙)
    raw_head = s[:cut]
    lead_trim = len(raw_head) - len(raw_head.lstrip())
    am_i = am_pos[0] - lead_trim
    if am_i < 0 or head[am_i:am_i + 2] != "오전":
        return None
    prefix = re.sub(r"[\s,·;:/|、\-]+$", "", head[:am_i]).strip()
    if prefix and (len(prefix) > 14 or re.search(r"\d", prefix)):
        return None
    head_body, tail_body = head[am_i + 2:].strip(), tail[2:].strip()
    if len(head_body) < 2 or len(tail_body) < 2:
        return None
    if _time_only(head_body) or _time_only(tail_body):
        return None
    tidy = lambda t: re.sub(r"(오전|오후)(?=[A-Za-z0-9])", r"\1 ", t)   # "오후HH" → "오후 HH"
    return [tidy(head), tidy(tail)]


def split_am_pm(text, kind=None):
    raw = "" if text is None else str(text)
    if kind == "notice" or not raw:
        return [raw]
    parts = [raw]
    for _ in range(4):
        nxt, changed = [], False
        for p in parts:
            r = _split_once(p)
            if r:
                nxt.extend(r)
                changed = True
            else:
                nxt.append(p)
        parts = nxt
        if not changed:
            break
    return parts


# ---------------------------------------------------------------- 표기 규칙
PALLET_PER = 288          # 파렛트 1대 = 288 EA
_PALLET_WORD = re.compile(r"(?:파렛트|파레트|팔레트)")
_PALLET_INLINE = re.compile(
    r"(파렛트|파레트|팔레트)([\s\]\)】:：]{0,4})(\d+(?:[.,]\d+)?)\s*(?:ea|pcs|개)(?![A-Za-z0-9가-힣])",
    re.IGNORECASE)
# 앞에 숫자·쉼표·마침표가 붙은 값의 꼬리(예: "1,250 EA" 의 "250")를 잘라 읽지 않는다 (2026-12-11)
_PALLET_HEAD = re.compile(r"(?<![0-9.,])(\d+(?:[.,]\d+)?)\s*(?:ea|pcs|개)(?![A-Za-z0-9가-힣])", re.IGNORECASE)


def _qty_num(s: str) -> float:
    """수량 문자열 → 숫자. 읽을 수 없으면 0 을 돌려주고 예외로 멈추지 않는다 (2026-12-10 H-6).

    예: "1.234,5 EA" 처럼 쉼표·마침표가 섞인 값은 float() 가 ValueError 를 내는데,
    이 예외가 run() 까지 올라가 08:00 예약 반영 전체가 멈추던 것을 막는다.
    """
    s = str(s)
    try:
        if re.fullmatch(r"\d{1,3}(?:,\d{3})+(?:\.\d+)?", s):
            return float(s.replace(",", ""))
        return float(s.replace(",", "."))
    except (ValueError, TypeError):
        return 0.0


def _dae_text(n: float) -> str:
    """EA → 파렛트(대). 반 대(0.5대 = 144 EA) 미만은 환산하지 않는다.

    100 EA 처럼 반 대가 안 되는 수량을 0.35대로 적으면 현장에서 1대 미만을 셀 수 없어
    잘못 읽힌다 — 이때는 빈 문자열을 돌려 원문(100 EA)을 그대로 둔다.
    """
    if n < PALLET_PER / 2:
        return ""
    v = round(n / PALLET_PER, 2)      # 2 · 1.5 · 1.33 (끝 0 없이)
    return "" if v <= 0 else ("%g" % v)


def normalize_pallet(text, target=None) -> str:
    """파렛트·팔레트 품목의 EA/개 수량을 288 EA = 1대로 환산한다.

    - 문구 안에 파렛트/팔레트가 있으면 그 바로 뒤 수량을 환산한다. (16 KG 파렛트 576 EA → 16 KG 파렛트 2대)
    - 대상(target)이 파렛트 품목이라 수량만 적힌 경우에는 첫 수량 하나만 환산한다. (576 EA → 2대)
    - 파렛트가 아닌 품목(알루미늄 파우치백 600 EA, 사각박스 640 SET, 공장간이송 30 EA)은 그대로 둔다.
    """
    raw = "" if text is None else str(text)
    if not raw:
        return raw

    def _inline(m):
        d = _dae_text(_qty_num(m.group(3)))
        return m.group(0) if not d else f"{m.group(1)}{m.group(2)}{d}대"

    if _PALLET_WORD.search(raw):
        return _PALLET_INLINE.sub(_inline, raw)
    if target and _PALLET_WORD.search(str(target)):
        return _PALLET_HEAD.sub(_inline_head, raw, count=1)
    return raw


def _inline_head(m):
    d = _dae_text(_qty_num(m.group(1)))
    return m.group(0) if not d else f"{d}대"


# ---------------------------------------------------------------- 내용 기반 중복 가드 (2026-12-29)
# 메일 자동등록(지수-메일자동등록)과 캘린더 예약이 같은 출고 지시를 각각 예약으로 넣어
# 08시 반영 때 같은 작업 카드가 두 장 생기던 문제(12-29 C3B 12.6 TON · 12-30 52.5 TON)를 막는다.
_TON_RE = re.compile(r"(\d+(?:[.,]\d+)?)\s*(?:TON|톤)", re.IGNORECASE)
_PAREN_RE = re.compile(r"\([^()]*\)|（[^（）]*）")
_PURE_TON_RE = re.compile(r"\d+(?:[.,]\d+)?TON")
_NORM_KEEP_RE = re.compile(r"[^0-9A-Z가-힣]")


def _norm_core(text) -> str:
    """중복 비교용 핵심 문구: 괄호 태그((변경)·(LOT …))를 걷어내고 공백·구두점을 지운다."""
    t = str(text or "")
    for _ in range(5):                 # 안쪽 괄호부터 차례로
        nxt = _PAREN_RE.sub(" ", t)
        if nxt == t:
            break
        t = nxt
    return _NORM_KEEP_RE.sub("", t.upper())


def _ton_set(*texts) -> set:
    """문구·tonText 에서 0 보다 큰 TON 숫자를 모은다. (예: '52.5 TON' → {52.5})"""
    vals = set()
    for t in texts:
        for m in _TON_RE.finditer(str(t or "")):
            try:
                v = round(float(m.group(1).replace(",", ".")), 3)
            except (TypeError, ValueError):
                continue
            if v > 0:
                vals.add(v)
    return vals


def _base_zone(target) -> str:
    return str(target or "").split(":")[0].strip().lower()


def _target_generic(target) -> bool:
    """세부 대상이 없는 기본 대상인지 (outbound → True, outbound:RAS-2 → False)"""
    parts = str(target or "").split(":")
    return len(parts) < 2 or not parts[1].strip()


def _same_sched_day(card: dict, date: str) -> bool:
    return str(card.get("day") or "") == date or str(card.get("sched") or "") == date


def find_duplicate_card(s: dict, txt: str, idx: int, date: str, cmds: list):
    """이 예약 txt 와 내용이 겹치는 '같은 날 · 같은 기본 구역' 미마감 카드의 id 를 돌려준다.

    1) 괄호 태그·공백·구두점을 걷어낸 핵심 문구가 정확히 같으면 중복
       ('출고 · C3B 오창 12.6 TON (변경)' == '출고 · C3B 오창 12.6 TON (600 KG · LOT …)')
    2) 같은 양수 톤수를 갖고 (한쪽은 기본 대상 outbound, 다른 쪽은 세부 대상 outbound:RAS-2)
       이거나 한쪽 문구가 톤수만('52.5 TON')이면 중복
    3) 톤수가 다르거나(52.5 TON vs 12.6 TON) 세부 대상이 서로 다르거나(C3B vs RAS-2)
       구역이 다르면(outbound vs packaging) 중복이 아니다.
    """
    zone = _base_zone(s.get("target"))
    core = _norm_core(txt)
    if not core:
        return None
    c_tons = _ton_set(txt, s.get("tonText") if idx == 0 else None)
    c_pure = bool(_PURE_TON_RE.fullmatch(core))
    c_generic = _target_generic(s.get("target"))

    exact_id = None
    ton_id = None
    for c in cmds:
        if not isinstance(c, dict):
            continue
        if c.get("closed") or c.get("completed") is True:
            continue                     # 이미 마감된 카드는 비교 대상에서 뺀다
        if _base_zone(c.get("target")) != zone:
            continue
        if not _same_sched_day(c, date):
            continue
        cid = c.get("id")
        if not cid:
            continue
        if exact_id is None and _norm_core(c.get("text")) == core:
            exact_id = cid
            break                        # 핵심 문구가 같은 카드가 가장 확실한 중복
        if ton_id is None and (c_tons & _ton_set(c.get("text"), c.get("tonText"))):
            b_pure = bool(_PURE_TON_RE.fullmatch(_norm_core(c.get("text"))))
            if (c_generic != _target_generic(c.get("target"))) or c_pure or b_pure:
                ton_id = cid
    return exact_id or ton_id


# ---------------------------------------------------------------- 반영 규칙
def apply_schedules(sch: list, cmds: list, today: str, now_s: str, memos: list | None = None):
    """달력 예약을 금일작업으로 옮긴다. (추가된 카드 수, 마킹 수, 새로 넣은 특이사항 목록)

    kind == 'memo'(특이사항) 예약은 작업지시(cmds)가 아니라 특이사항 목록(jisu-memos-v1)으로 보낸다
    — 대시보드 index.html 의 schToMemo 와 똑같은 규칙(id 'm'+id, tag 'issue').
    (예전에는 kind 를 그대로 살려 's'+id 작업 카드로 넣어서, 미래 특이사항이 08시에 유령 작업이 됐다.)
    """
    if memos is None:
        memos = []
    added, marked, new_memos = 0, 0, []
    have = {c.get("id") for c in cmds if isinstance(c, dict)}
    have_m = {m.get("id") for m in memos if isinstance(m, dict)}
    for s in sch:
        if not isinstance(s, dict):
            continue
        if s.get("applied"):
            continue
        date = str(s.get("date") or "")
        if not date or date > today:      # 미래 예약은 그대로 둔다
            continue

        if date < today:
            at, closed = at_of_midnight(date), True
        else:
            at, closed = now_s, False

        if s.get("kind") == "memo":       # 특이사항은 카드가 아니라 jisu-memos-v1 로
            rid = "m" + str(s.get("id"))
            if rid in have_m:
                print(f"  = 이미 등록된 특이사항 {rid} (마킹만)")
            else:
                mem = {
                    "id": rid,
                    "target": s.get("target") or "*",
                    "tag": "issue",
                    "text": str(s.get("text") or ""),
                    "at": at,
                    "day": date,
                }
                if closed:
                    mem["closed"] = True
                if s.get("urgent"):
                    mem["urgent"] = True   # 예약 메모의 긴급 표시를 잃지 않는다 (2026-12-01)
                if s.get("by"):
                    mem["by"] = s["by"]
                if s.get("img"):
                    mem["img"] = s["img"]
                memos.append(mem)
                have_m.add(rid)
                new_memos.append(mem)
                print(f"  + 특이사항 추가 {rid} [{date}] {mem.get('target')} — {mem.get('text')}")
            s["applied"] = True
            s["appliedAt"] = now_s
            marked += 1
            continue

        texts = split_am_pm(s.get("text"), s.get("kind"))
        added_for_s, dup_of_s = 0, None
        for idx, txt in enumerate(texts):
            txt = normalize_pallet(txt, s.get("target"))
            rid = "s" + str(s.get("id")) + (("-" + str(idx)) if idx else "")
            if rid in have:
                print(f"  = 이미 등록됨 {rid} (마킹만)")
                continue
            # 2026-12-29 내용 기반 중복 가드 — 같은 날 같은 구역의 미마감 카드와 겹치면 두 번째 카드를 만들지 않는다
            dup_id = find_duplicate_card(s, txt, idx, date, cmds)
            if dup_id:
                dup_of_s = dup_of_s or dup_id
                print(f"  = 중복 일정 건너뜀 {s.get('id')} -> {dup_id} [{date}] {s.get('target')} — {txt}")
                continue
            rec = {
                "id": rid,
                "target": s.get("target"),
                "kind": s.get("kind") or "instruction",
                "text": txt,
                "at": at,
                "day": date,
                "sched": date,
                "origDay": date,
            }
            if closed:
                rec["closed"] = True
            if idx == 0:
                if s.get("img"):
                    rec["img"] = s["img"]
                if s.get("tonText"):
                    rec["tonText"] = s["tonText"]
            if s.get("urgent"):
                rec["urgent"] = True
            if s.get("by"):
                rec["by"] = s["by"]
            # 이월 이력·목표·이동 경로를 잃지 않게 그대로 승계한다 (index.html schToCmds 와 같은 규칙 · 2026-12-11)
            for extra in ("carryFrom", "carryCount", "origGoal", "from", "to"):
                if s.get(extra) is not None:
                    rec[extra] = s[extra]

            cmds.append(rec)
            have.add(rid)
            added += 1
            added_for_s += 1
            print(f"  + 카드 추가 {rid} [{date}] {rec.get('target')} "
                  f"{'공지' if rec['kind'] == 'notice' else '지시'} — {rec.get('text')}")

        s["applied"] = True
        s["appliedAt"] = now_s
        if dup_of_s and not added_for_s:
            s["dupOf"] = dup_of_s          # 중복이라 카드를 만들지 않은 예약 — 어느 카드의 중복인지 남긴다
        marked += 1
    return added, marked, new_memos


# ---------------------------------------------------------------- 08:00 마감·입고 초기화·Web Push
# 입고 초기화·요약 알림은 '08시' 일에만 의미가 있다. 같은 스크립트가 깃허브 예약(cron)으로
# 몇 시간 늦게 돌 수 있어서, 이 시간대(KST) 밖이면 입력칸을 비우지 않고 예약 반영만 한다.
CLOSE_WINDOW_HOURS = (6, 10)      # 06:00 ~ 09:59


def in_0800_window(now: datetime) -> bool:
    a, b = CLOSE_WINDOW_HOURS
    return a <= now.hour < b


def close_completed_before_0800(cmds: list, today: str, now: datetime) -> int:
    """08:00 기준 이전 완료 작업을 화면에서 숨김(closed=True) 초기화한다."""
    cutoff = now.replace(hour=8, minute=0, second=0, microsecond=0)
    if now.hour < 8:
        cutoff = cutoff - timedelta(days=1)
    closed_cnt = 0
    ty = int(today[:4])
    for x in cmds:
        if not isinstance(x, dict):
            continue
        if x.get("id") == "demo_dispatch_1" or x.get("closed"):
            continue
        if x.get("completed") is not True:
            continue
        # 부족 완료 + 판단 대기(short·review='pending')는 08시에도 숨기지 않는다 —
        # 이월 창에서 관리자가 [잔량 이월]·[이대로 종료]로 판단할 때까지 남긴다 (#28279)
        if x.get("short") is True and str(x.get("review") or "") == "pending":
            continue
        s = str(x.get("completedAt") or "")
        m = re.search(r"(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{1,2}):(\d{2})", s)
        done_dt = None
        if m:
            try:
                done_dt = datetime(ty, int(m.group(1)), int(m.group(2)), int(m.group(3)), int(m.group(4)), tzinfo=KST)
                if done_dt.timestamp() > now.timestamp() + 86400:
                    done_dt = done_dt.replace(year=ty - 1)
            except ValueError:
                done_dt = None
        else:
            d = str(x.get("day") or "")
            if d:
                try:
                    done_dt = datetime(int(d[:4]), int(d[5:7]), int(d[8:10]), tzinfo=KST)
                except (ValueError, IndexError):
                    done_dt = None
        if done_dt is not None and done_dt < cutoff:   # 기준 시각 정각 완료 건은 아직 숨기지 않는다
            x["closed"] = True
            closed_cnt += 1
            print(f"  - 완료 초기화 {x.get('id')} [{x.get('target')}] {x.get('text')}")
    return closed_cnt


def inbound_records_path(v2: bool = False) -> str:
    """입고 기록 위치: v2(구역 묶음)면 inbound 묶음, 지금 방식이면 state."""
    return f"{ROOT}/v2/inbound/{INB}" if v2 else f"{STATE}/{INB}"


def cleanup_completed_inputs_0800(dry: bool = False, v2: bool = False) -> None:
    """08:00 초기화: 입고 입력칸의 rows(모든 날짜)를 archivedRows 로 옮기고 비운다.

    · 비우는 것은 화면 입력칸(rows)뿐이고, 옮긴 값은 archivedRows 에 그대로 남는다(실적·엑셀 자료 보존).
    · 작업 상태는 idle, 근무 표시는 '오늘-am' 으로 되돌린다. (환경 호기 칸은 이 초기화 대상이 아니다)
    """
    try:
        path = inbound_records_path(v2)
        # 412(ETag 불일치)면 다시 읽어 재계산한다 — 다른 기기·워크플로가 그 사이에 쓴 내용을 덮지 않는다
        for attempt in range(1, MAX_TRIES + 1):
            inb_node, inb_etag = db_get(path)
            if not (isinstance(inb_node, dict) and isinstance(inb_node.get("v"), str)):
                return
            try:
                ir = json.loads(inb_node["v"])
            except json.JSONDecodeError:
                return
            if not isinstance(ir, dict):
                return
            changed = False
            now_ms = int(time.time() * 1000)
            for d, rec in ir.items():
                if isinstance(rec, dict) and rec.get("rows"):
                    old = rec.get("archivedRows") if isinstance(rec.get("archivedRows"), list) else []
                    seen = {r.get("rid") for r in old if isinstance(r, dict) and r.get("rid")}
                    # 같은 rid 가 이미 archivedRows 에 있으면 두 번 넣지 않는다(중복 방지)
                    add = [r for r in rec["rows"]
                           if not (isinstance(r, dict) and isinstance(r.get("rid"), str) and r["rid"] in seen)]
                    rec["archivedRows"] = old + add
                    # 지운/옮긴 행은 gone[rid] 로 표시한다 — 대시보드가 3-way 병합 때
                    # 서버에서 사라진 행을 다시 살리지 않도록(입고 행 부활 방지).
                    gone = rec.get("gone") if isinstance(rec.get("gone"), dict) else {}
                    for r in rec["rows"]:
                        if isinstance(r, dict) and isinstance(r.get("rid"), str) and r["rid"]:
                            gone[r["rid"]] = now_ms
                    if gone:
                        rec["gone"] = gone
                    rec["rows"] = []
                    rec["workState"] = "idle"
                    # 그 기록의 날짜가 있으면 그 날짜 교대(오전)로, 없으면 오늘로 표시한다
                    day_key = str(d or "")
                    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", day_key):
                        day_key = kst_today()
                    rec["shiftKey"] = f"{day_key}-am"
                    changed = True
            if not changed:
                return
            if db_put(path, {"by": BY, "t": int(time.time() * 1000), "v": dump_v(ir)}, inb_etag, dry):
                return
            print(f"[retry] 입고 입력칸 초기화 다시 계산 ({attempt}/{MAX_TRIES})")
    except Exception as e:
        print(f"[warn] 입고 입력칸 초기화 실패(무시): {e}")


def send_push_notifications(added_items: list, cmds: list, dry: bool = False) -> None:
    """08시에 새로 추가된 작업지시 또는 미완료 작업이 있으면 Web Push 서버로 알린다.

    A-8: 구역이 여러 개면 예전에는 구역마다 따로 보내면서 api/push.js 가 매번 관리자(master) 기기까지
    포함해, 관리자 폰이 구역 수만큼 계속 울렸다. 이제
      · 구역별 발송에는 skipMaster=true 를 붙여 그 구역 기기에만 보내고
      · 관리자 기기에는 요약 1건만 따로 보낸다 (전체 공지 '*' 대상이면 그 발송이 모두에게 가므로 따로 안 보냄).
    """
    active_cmds = [
        c for c in cmds
        if isinstance(c, dict) and not c.get("closed") and not c.get("completed")
        and c.get("kind") != "notice" and c.get("id") != "demo_dispatch_1"
    ]
    if not added_items and not active_cmds:
        return

    if added_items:
        title = f"⏰ 08시 새 작업지시 {len(added_items)}건"
        body = " / ".join(f"{it.get('target')} {it.get('text')}" for it in added_items[:3])
        if len(added_items) > 3:
            body += f" 외 {len(added_items) - 3}건"
    else:
        title = f"⏰ 08시 작업지시 {len(active_cmds)}건 대기"
        body = f"미완료 작업지시 {len(active_cmds)}건이 대시보드에 대기 중입니다."

    targets = set()
    for it in (added_items or active_cmds):
        z = it.get("target")
        if z == "*":
            targets.add("all")
        elif z:
            targets.add(str(z).split(":")[0])
    targets.discard("")
    all_broadcast = "all" in targets
    zone_list = sorted(targets - {"all", "master"})

    plan = []            # (발송 대상, 관리자 기기 제외 여부)
    if all_broadcast:
        plan.append(("all", True))       # 전체 발송은 모든 기기(관리자 포함)에 한 번만 — 구역별·master 추가 발송 없음
    else:
        for z in zone_list:
            plan.append((z, True))
        plan.append(("master", True))    # 관리자 기기에는 요약 1건

    for zone, skip_master in plan:
        url = (
            "https://coarfamily-cyber.github.io/POSCO-M/JISU/"
            if zone in ("master", "all")
            else f"https://coarfamily-cyber.github.io/POSCO-M/JISU/?zone={zone}"
        )
        if dry or not PUSH_API_URL:
            print(f"[dry-run] POST {PUSH_API_URL} ({zone}{', skipMaster' if skip_master else ''}) — {title}: {body}")
            continue
        payload_obj = {"zone": zone, "title": title, "body": body, "url": url}
        if skip_master:
            payload_obj["skipMaster"] = True
        payload = json.dumps(payload_obj, ensure_ascii=False).encode("utf-8")
        headers = {"Content-Type": "application/json; charset=utf-8"}
        tok = os.environ.get("JISU_PUSH_AUTH_TOKEN", "").strip()
        if tok:
            headers["Authorization"] = f"Bearer {tok}"
        try:
            # 다른 요청과 같이 _request 를 쓴다 (테스트에서 가짜 DB·가짜 알림으로 바꿔 끼울 수 있게)
            status, _, text = _request(PUSH_API_URL, "POST", payload, headers)
            print(f"[ok] Web Push({zone}) -> HTTP {status} {text[:100]}")
        except Exception as e:
            print(f"[warn] Web Push({zone}) 발송 실패(무시): {e}")


def morning_tail(added_items: list, cmds: list, dry: bool = False, morning: bool = True, v2: bool = False) -> None:
    """08시 시간대 실행에서만 입고 초기화와 요약 알림을 한다(늦게 도는 백업 실행 보호)."""
    if not morning:
        print("[jisu] 08시 시간대 밖 실행 — 입고 초기화·요약 알림은 건너뜀")
        return
    cleanup_completed_inputs_0800(dry, v2=v2)
    send_push_notifications(added_items, cmds, dry)


# ---------------------------------------------------------------- 구역 복사본 (index.html ZONE-MIRROR 와 같은 규칙)
ZONE_MIRROR_KEYS = ["outbound", "inbound", "pitch", "packaging", "packaging-d", "environment",
                    "production-a", "production-b", "production-c", "production-d",
                    "production-e", "production-f", "production-g", "production-h"]
ZONE_ADMIN_BUCKET = "_admin"
BAD_FB_KEY = re.compile(r"[.#$\[\]/]")


def build_zone_mirror(cmds: list) -> dict:
    zones: dict = {}
    notices: dict = {}
    for x in cmds:
        if not isinstance(x, dict):
            continue
        xid = x.get("id")
        if not isinstance(xid, str) or not xid or BAD_FB_KEY.search(xid):
            continue
        if x.get("target") == "*" or x.get("kind") == "notice":
            notices[xid] = x
            continue
        z = str(x.get("target") or "").split(":")[0]
        if z not in ZONE_MIRROR_KEYS:
            z = ZONE_ADMIN_BUCKET
        zones.setdefault(z, {})[xid] = x
    return {"zones": zones, "notices": notices}


def mirror_updates(cmds: list, rev: int) -> dict:
    m = build_zone_mirror(cmds)
    upd: dict = {}
    for z in ZONE_MIRROR_KEYS + [ZONE_ADMIN_BUCKET]:
        o = m["zones"].get(z)
        upd[f"zones/{z}/commands"] = o if o else None
    upd["notices"] = m["notices"] if m["notices"] else None
    upd["zonesRev"] = rev
    return upd


def mirror_zones(cmds: list, rev: int) -> None:
    """작업 목록 저장 성공 후 구역 복사본 갱신. 실패해도 예약 반영 결과에는 영향 없음."""
    if os.environ.get("JISU_ZONE_MIRROR", "1") != "1":
        return
    try:
        _, _, text = _request(f"{DB_URL}/{ROOT}/zonesRev.json" + _auth_suffix(), "GET")
        cur = json.loads(text) if text and text.strip() else None
        if isinstance(cur, (int, float)) and cur > rev:
            print("[jisu] 구역 복사: 더 새 버전이 이미 있어 건너뜀")
            return
        body = json.dumps(mirror_updates(cmds, rev), ensure_ascii=False).encode("utf-8")
        status, _, _ = _request(f"{DB_URL}/{ROOT}.json" + _auth_suffix(), "PATCH", body,
                                {"Content-Type": "application/json; charset=utf-8"})
        print(f"[ok] 구역 복사 갱신 -> HTTP {status}")
    except Exception as e:
        print(f"[warn] 구역 복사 실패(예약 반영은 완료됨): {type(e).__name__}")


# ---------------------------------------------------------------- 알림
def notify_new(recs: list, web_push: bool = True) -> None:
    """새 카드 ntfy 알림 (기존 동작 그대로)

    H-2: 08시 정기 실행(morning=True)에서는 Web Push 를 보내지 않는다(web_push=False).
    바로 뒤 morning_tail() → send_push_notifications() 가 구역별 + 관리자 요약 1건을 한 번에 보내므로,
    여기서 개별 발송까지 하면 같은 작업지시에 대해 작업자는 2회, 관리자는 N+1회 중복 알림을 받는다.
    ntfy.sh 알림은 그대로 보낸다.

    P0-2(2026-12-19): ntfy 토픽 접두사는 api/push.js 와 같이 환경변수 JISU_NTFY_PREFIX 로만 받는다.
    비어 있으면 ntfy 발송만 건너뛰고 Web Push 는 그대로 보낸다.
    """
    ntfy_prefix = os.environ.get("JISU_NTFY_PREFIX", "").strip()
    for rec in recs:
        try:
            base = str(rec.get("target") or "*").split(":")[0] or "*"
            kind = "공지사항" if rec.get("kind") == "notice" else ("긴급 작업" if rec.get("urgent") else "새 작업지시")
            title = f"{'전체' if base == '*' else base} · {kind}"
            msg = str(rec.get("text") or "새 지시가 등록되었습니다.")
            prio = 5 if rec.get("urgent") else (4 if rec.get("kind") == "notice" else 3)
            if ntfy_prefix:
                topics = [f"{ntfy_prefix}-all", f"{ntfy_prefix}-master"] if base == "*" else [f"{ntfy_prefix}-{base}", f"{ntfy_prefix}-master"]
                for tp in topics:
                    payload = json.dumps({
                        "topic": tp,
                        "title": title,
                        "message": msg,
                        "priority": prio,
                        "tags": ["rotating_light"] if rec.get("urgent") else ["bell"],
                        "click": "https://coarfamily-cyber.github.io/POSCO-M/JISU/" + (f"?zone={base}" if base != "*" else "")
                    }, ensure_ascii=False).encode("utf-8")
                    _request("https://ntfy.sh/", "POST", payload, {"Content-Type": "application/json"})
            else:
                print(f"[jisu] JISU_NTFY_PREFIX 미설정 — ntfy 발송 생략: {base}")
            # PWA Web Push 연동 (선택적 인증 토큰 지원)
            if not web_push:
                print(f"[jisu] 08시 정기 실행 — 개별 Web Push 는 생략(요약 발송이 대신함): {base}")
                continue
            try:
                push_url = os.environ.get("JISU_PUSH_API_URL", "https://posco-m.vercel.app/api/push").strip()
                if push_url:
                    push_headers = {"Content-Type": "application/json"}
                    push_tok = os.environ.get("JISU_PUSH_AUTH_TOKEN", "").strip()
                    if push_tok:
                        push_headers["Authorization"] = f"Bearer {push_tok}"
                    push_body = json.dumps({
                        "target": base,
                        "payload": {
                            "title": title,
                            "body": msg,
                            "url": "https://coarfamily-cyber.github.io/POSCO-M/JISU/" + (f"?zone={base}" if base != "*" else ""),
                            "tag": f"jisu-sched-{rec.get('id', base)}",
                            "badge": 1,
                        },
                    }, ensure_ascii=False).encode("utf-8")
                    _request(push_url, "POST", push_body, push_headers)
            except Exception as pe:
                print(f"[warn] Web Push 발송 실패: {pe}")
        except Exception as e:
            print(f"[warn] ntfy 발송 실패: {e}")


# ---------------------------------------------------------------- v2(구역 묶음) — index.html SYNC-V2 와 같은 규칙
V2_ZONES = ZONE_MIRROR_KEYS
V2_PARTS = V2_ZONES + ["_admin", "_notice"]


def v2_bucket_of(x) -> str:
    if isinstance(x, dict) and (x.get("target") == "*" or x.get("kind") == "notice"):
        return "_notice"
    z = str((x.get("target") if isinstance(x, dict) else "") or "").split(":")[0]
    return z if z in V2_ZONES else "_admin"


def read_sync_mode() -> str:
    """DB config/syncMode 가 'v2' 이면 v2, 없거나 다른 값이면 기존 방식(state). 읽기 실패는 db_get 처럼 재시도 후 중단"""
    val, _ = db_get(f"{ROOT}/config/syncMode")
    return "v2" if val == "v2" else "state"


def run_v2(dry: bool = False) -> int:
    """v2: 예약은 v2/_admin, 작업지시는 v2/{묶음}. 새 카드는 해당 묶음에만 조건부로 쓴다."""
    now = kst_now()
    today, now_s = kst_today(now), now_str(now)
    morning = in_0800_window(now)
    print(f"[jisu] (v2) KST now = {now.isoformat(timespec='seconds')}  today={today}")
    ever_added_ids: set = set()   # 412 재시도에서 이미 추가된 카드의 알림이 사라지지 않게 누적한다
    for attempt in range(1, 4):
        sch_path = f"{ROOT}/v2/_admin/{SKEY}"
        sch_node, sch_etag = db_get(sch_path)
        sch = parse_v(sch_node)
        parts = {}
        for pt in V2_PARTS:
            node, etag = db_get(f"{ROOT}/v2/{pt}/{CKEY}")
            parts[pt] = (parse_v(node), etag, node is not None)
        mem_parts = {}
        for pt in V2_PARTS:          # 특이사항도 묶음별로 읽는다 (A-3)
            node, etag = db_get(f"{ROOT}/v2/{pt}/{MKEY}")
            mem_parts[pt] = (parse_v(node), etag)
        memos = [x for pt in V2_PARTS for x in mem_parts[pt][0]]
        cmds = [x for pt in V2_PARTS for x in parts[pt][0]]
        before_len = len(cmds)
        before_ids = {c.get("id") for c in cmds if isinstance(c, dict)}
        parts_before = {pt: dump_v(parts[pt][0]) for pt in V2_PARTS}
        mem_before = {pt: dump_v(mem_parts[pt][0]) for pt in V2_PARTS}
        sch_before = json.dumps(sch, ensure_ascii=False, sort_keys=True)
        print(f"[jisu] (v2) 시도 {attempt}: 예약 {len(sch)}건 · 금일작업 {before_len}건 · 특이사항 {len(memos)}건")

        closed_cnt = 0
        for pt in V2_PARTS:      # 08:00 이전 완료 작업은 각 묶음에서 마감
            closed_cnt += close_completed_before_0800(parts[pt][0], today, now)

        added, marked, new_memos = apply_schedules(sch, cmds, today, now_s, memos)
        new_recs = cmds[before_len:]
        added_items = [c for c in cmds if isinstance(c, dict) and c.get("id") not in before_ids and not c.get("closed")]
        ever_added_ids.update(str(c.get("id")) for c in added_items)
        sch_changed = json.dumps(sch, ensure_ascii=False, sort_keys=True) != sch_before
        changed_parts = [pt for pt in V2_PARTS if dump_v(parts[pt][0]) != parts_before[pt]]
        changed_mem_parts = [pt for pt in V2_PARTS if dump_v(mem_parts[pt][0]) != mem_before[pt]]
        if not new_recs and not new_memos and not sch_changed and not changed_parts and not changed_mem_parts:
            print("[jisu] (v2) 반영·초기화할 항목이 없습니다 — DB에 쓰지 않음")
            morning_tail([c for c in cmds if isinstance(c, dict) and str(c.get("id")) in ever_added_ids and not c.get("closed")], cmds, dry, morning, v2=True)
            return 0

        t = int(time.time() * 1000)
        by_part: dict = {}
        for rec in new_recs:
            by_part.setdefault(v2_bucket_of(rec), []).append(rec)
        mem_by_part: dict = {}
        for rec in new_memos:
            mem_by_part.setdefault(v2_bucket_of(rec), []).append(rec)
        ok = True
        for pt in V2_PARTS:      # 카드 → 먼저(묶음별 조건부), 특이사항 → 그다음, 예약 마킹 → 나중
            recs = by_part.get(pt) or []
            if not recs and pt not in changed_parts:
                continue
            cur, etag, _exists = parts[pt]
            ok = db_put(f"{ROOT}/v2/{pt}/{CKEY}", {"by": BY, "t": t, "v": dump_v(cur + recs)}, etag, dry)
            if not ok:
                break
        if ok:
            for pt in V2_PARTS:
                recs = mem_by_part.get(pt) or []
                if not recs and pt not in changed_mem_parts:
                    continue
                cur_m, etag_m = mem_parts[pt]
                ok = db_put(f"{ROOT}/v2/{pt}/{MKEY}", {"by": BY, "t": t, "v": dump_v(cur_m + recs)}, etag_m, dry)
                if not ok:
                    break
        if ok and sch_changed:
            ok = db_put(sch_path, {"by": BY, "t": t, "v": dump_v(sch)}, sch_etag, dry)
        if ok:
            print(f"[jisu] (v2) 완료 — 완료 초기화 {closed_cnt}건 · 카드 {added}건 추가 · 특이사항 {len(new_memos)}건 추가 · 예약 {marked}건 applied 마킹")
            # 2026-12-22: 1차 시도에서 CKEY 가 저장되고 2차 시도에서 added==0 이 되어도
            # ever_added_ids(재시도 누적) 기준으로 알림을 보낸다 — 412 재시도 때 신규 알림이 누락되지 않게.
            if not dry and ever_added_ids:
                # 지난 날짜 예약을 소급 마킹한 closed 카드는 알리지 않는다 (오늘 실제로 열린 작업만)
                # 2026-12-17 보완 — cmds[-added:] 위치 자름 대신 ever_added_ids(묶음별로 더해진 신규 id 누적)로
                # 집계한다. 묶음별 목록을 이어 붙인 cmds 에서는 새 카드가 끝에 있지 않을 수 있다.
                notify_new([r for r in cmds
                            if isinstance(r, dict) and str(r.get("id")) in ever_added_ids and not r.get("closed")],
                           web_push=not morning)
            morning_tail([c for c in cmds if isinstance(c, dict) and str(c.get("id")) in ever_added_ids and not c.get("closed")], cmds, dry, morning, v2=True)
            return 0
        time.sleep(1)
    raise SystemExit("[error] 3회 재시도에도 다른 기기 저장과 겹쳐 반영하지 못했습니다.")


# ---------------------------------------------------------------- main
def run(dry: bool = False) -> int:
    if read_sync_mode() == "v2":
        return run_v2(dry)
    now = kst_now()
    today, now_s = kst_today(now), now_str(now)
    morning = in_0800_window(now)
    print(f"[jisu] KST now = {now.isoformat(timespec='seconds')}  today={today}  nowStr='{now_s}'"
          f"  08시 초기화={'함' if morning else '건너뜀(시간대 밖)'}")

    ever_added_ids: set = set()   # 412 재시도에서 이미 추가된 카드의 알림이 사라지지 않게 누적한다
    for attempt in range(1, 4):
        sch_node, sch_etag = db_get(f"{STATE}/{SKEY}")
        cmd_node, cmd_etag = db_get(f"{STATE}/{CKEY}")
        mem_node, mem_etag = db_get(f"{STATE}/{MKEY}")
        sch, cmds, memos = parse_v(sch_node), parse_v(cmd_node), parse_v(mem_node)
        print(f"[jisu] 시도 {attempt}: 예약 {len(sch)}건 · 금일작업 {len(cmds)}건 · 특이사항 {len(memos)}건"
              f" (etag sch={sch_etag} cmd={cmd_etag})")

        sch_before = json.dumps(sch, ensure_ascii=False, sort_keys=True)
        cmds_before = json.dumps(cmds, ensure_ascii=False, sort_keys=True)
        memos_before = json.dumps(memos, ensure_ascii=False, sort_keys=True)

        before_ids = {c.get("id") for c in cmds if isinstance(c, dict)}
        closed_cnt = close_completed_before_0800(cmds, today, now)   # 08:00 마감 → 예약 반영
        added, marked, new_memos = apply_schedules(sch, cmds, today, now_s, memos)
        added_items = [c for c in cmds if isinstance(c, dict) and c.get("id") not in before_ids and not c.get("closed")]
        ever_added_ids.update(str(c.get("id")) for c in added_items)

        sch_changed = json.dumps(sch, ensure_ascii=False, sort_keys=True) != sch_before
        cmds_changed = json.dumps(cmds, ensure_ascii=False, sort_keys=True) != cmds_before
        memos_changed = json.dumps(memos, ensure_ascii=False, sort_keys=True) != memos_before

        if not sch_changed and not cmds_changed and not memos_changed:
            print("[jisu] 반영·초기화할 항목이 없습니다 — DB에 쓰지 않음")
            morning_tail([c for c in cmds if isinstance(c, dict) and str(c.get("id")) in ever_added_ids and not c.get("closed")], cmds, dry, morning)
            return 0

        t = int(time.time() * 1000)
        ok = True
        if cmds_changed:   # 카드 → 먼저, 특이사항 → 그다음, 스케줄 마킹 → 나중 (중간 실패해도 다음 실행이 복구)
            ok = db_put(f"{STATE}/{CKEY}",
                        {"by": BY, "t": t, "v": dump_v(cmds)}, cmd_etag, dry)
        if ok and memos_changed:
            ok = db_put(f"{STATE}/{MKEY}",
                        {"by": BY, "t": t, "v": dump_v(memos)}, mem_etag, dry)
        if ok and sch_changed:
            ok = db_put(f"{STATE}/{SKEY}",
                        {"by": BY, "t": t, "v": dump_v(sch)}, sch_etag, dry)
        if ok:
            print(f"[jisu] 완료 — 완료 초기화 {closed_cnt}건 · 카드 {added}건 추가 · 특이사항 {len(new_memos)}건 추가 · 예약 {marked}건 applied 마킹")
            if cmds_changed and not dry:
                mirror_zones(cmds, t)
            # 2026-12-22: 412 재시도로 added==0 이 되어도 ever_added_ids 기준으로 알림을 보낸다.
            if not dry and ever_added_ids:
                # 지난 날짜 예약을 소급 마킹한 closed 카드는 알리지 않는다 (오늘 실제로 열린 작업만)
                notify_new([r for r in cmds
                            if isinstance(r, dict) and str(r.get("id")) in ever_added_ids and not r.get("closed")],
                           web_push=not morning)
            morning_tail([c for c in cmds if isinstance(c, dict) and str(c.get("id")) in ever_added_ids and not c.get("closed")], cmds, dry, morning)
            return 0
        time.sleep(1)   # 다른 기기 저장과 겹침 → 다시 읽고 재계산

    raise SystemExit("[error] 3회 재시도에도 다른 기기 저장과 겹쳐 반영하지 못했습니다.")


if __name__ == "__main__":
    _args = sys.argv[1:]
    if "--now" in _args:
        try:
            _raw = _args[_args.index("--now") + 1]
            _n = datetime.fromisoformat(_raw)
            if _n.tzinfo is None:
                _n = _n.replace(tzinfo=KST)
            _NOW_ARG = _n.astimezone(KST)
        except Exception as _e:
            raise SystemExit(f"[error] --now 값 해석 실패: {_e}")
    sys.exit(run(dry="--dry-run" in _args))
