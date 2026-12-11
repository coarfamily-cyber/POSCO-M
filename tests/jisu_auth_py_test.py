# 실행: python3 tests/jisu_auth_py_test.py
# 2026-12-11 뒷단 자동 토큰 연결 — 예약 스크립트 2종의 서비스 계정 인증(선택) 회귀 테스트.
#   · FIREBASE_SERVICE_ACCOUNT_JSON 이 없으면 예전처럼 인증 없이 동작한다(요청에 Authorization 없음).
#   · 있으면 Google OAuth2 Bearer 토큰을 붙인다 — google-auth 가 없는 환경에서도 RS256 JWT 를 직접 서명해 교환한다.
#   · 실제 Firebase·Google 로 나가지 않는다(urllib.request.urlopen 을 가짜로 바꿔 끼운다). DB 쓰기·푸시 0.
import base64
import importlib.util
import json
import os
import sys
import time
import unittest
import urllib.parse
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ROOTDIR = os.path.dirname(HERE)
WS = os.path.dirname(os.path.dirname(ROOTDIR))
CLOSE_PY = os.path.join(WS, "scheduled-actions", "jisu-1800-daily-close", "jisu_1800_close.py")
CALL_PY = os.path.join(WS, "scheduled-actions", "jisu-chief-call", "jisu_chief_call.py")


def load(path, name):
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(mod)
    return mod


def make_key():
    """테스트용 RSA 키(저장소에 없다). cryptography 가 없으면 건너뛴다."""
    try:
        from cryptography.hazmat.primitives import serialization
        from cryptography.hazmat.primitives.asymmetric import rsa
    except Exception:  # pragma: no cover
        raise unittest.SkipTest("cryptography 없음")
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    pem = key.private_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PrivateFormat.PKCS8,
        encryption_algorithm=serialization.NoEncryption(),
    ).decode()
    return key.public_key(), pem


class FakeUrl:
    """urlopen 대체 — 요청을 기록하고 미리 정한 응답을 돌려준다."""

    def __init__(self, token="tok-abc", fail=False):
        self.calls = []
        self.token = token
        self.fail = fail

    def __call__(self, req, timeout=None):
        self.calls.append(req)
        if self.fail:
            raise OSError("network down")
        body = json.dumps({"access_token": self.token, "expires_in": 3600}).encode()

        class R:
            status = 200
            headers = {}

            def read(self):
                return body

            def __enter__(self):
                return self

            def __exit__(self, *a):
                return False

        return R()


class AuthBase(unittest.TestCase):
    mod = None

    def setUp(self):
        self.keep = os.environ.pop("FIREBASE_SERVICE_ACCOUNT_JSON", None)
        os.environ["JISU_SERVICE_ACCOUNT_NO_FILE"] = "1"   # 2026-12-11: 키 파일 자동 탐색 끄기(워크스페이스 .secrets)
        self.orig = urllib.request.urlopen
        self.mod._AUTH.clear()

    def tearDown(self):
        urllib.request.urlopen = self.orig
        if self.keep is not None:
            os.environ["FIREBASE_SERVICE_ACCOUNT_JSON"] = self.keep
        else:
            os.environ.pop("FIREBASE_SERVICE_ACCOUNT_JSON", None)
        self.mod._AUTH.clear()
        os.environ.pop("JISU_SERVICE_ACCOUNT_NO_FILE", None)


class CloseAuth(AuthBase):
    mod = load(CLOSE_PY, "jisu_1800_close_authtest")

    def test_no_env_means_no_auth_header(self):
        fake = FakeUrl()
        urllib.request.urlopen = fake
        self.assertEqual(self.mod._auth_token(), "")
        self.mod._request("https://db.test/jisu/state.json")
        self.assertEqual(len(fake.calls), 1)
        self.assertNotIn("Authorization", fake.calls[0].headers)

    def test_service_account_adds_bearer_header(self):
        pub, pem = make_key()
        os.environ["FIREBASE_SERVICE_ACCOUNT_JSON"] = json.dumps(
            {"client_email": "svc@test.iam.gserviceaccount.com", "private_key": pem})
        fake = FakeUrl(token="tok-xyz")
        urllib.request.urlopen = fake
        self.assertEqual(self.mod._auth_token(), "tok-xyz")
        self.mod._request("https://db.test/jisu/state.json")
        self.assertEqual(len(fake.calls), 2)      # 1) 토큰 교환 2) DB GET
        exchange = fake.calls[0]
        self.assertIn("application/x-www-form-urlencoded", exchange.get_header("Content-type") or "")
        assertion = urllib.parse.parse_qs(exchange.data.decode())["assertion"][0]
        header_b64, claim_b64, sig_b64 = assertion.split(".")
        pad = lambda s: s + "=" * (-len(s) % 4)
        header = json.loads(base64.urlsafe_b64decode(pad(header_b64)))
        claim = json.loads(base64.urlsafe_b64decode(pad(claim_b64)))
        self.assertEqual(header["alg"], "RS256")
        self.assertEqual(claim["iss"], "svc@test.iam.gserviceaccount.com")
        self.assertIn("firebase.database", claim["scope"])
        self.assertEqual(claim["aud"], "https://oauth2.googleapis.com/token")
        self.assertEqual(claim["exp"] - claim["iat"], 3600)
        self.assertLessEqual(abs(claim["iat"] - int(time.time())), 5)
        from cryptography.hazmat.primitives import hashes
        from cryptography.hazmat.primitives.asymmetric import padding
        pub.verify(base64.urlsafe_b64decode(pad(sig_b64)),
                   (header_b64 + "." + claim_b64).encode(), padding.PKCS1v15(), hashes.SHA256())
        self.assertEqual(fake.calls[1].get_header("Authorization"), "Bearer tok-xyz")
        # 같은 실행에서는 토큰을 재사용한다(교환 1회)
        self.mod._request("https://db.test/jisu/state.json")
        self.assertEqual(len(fake.calls), 3)
        self.assertEqual(sum(1 for c in fake.calls if c.get_header("Authorization")), 2)

    def test_auth_failure_falls_back_without_crash(self):
        pub, pem = make_key()
        os.environ["FIREBASE_SERVICE_ACCOUNT_JSON"] = json.dumps(
            {"client_email": "svc@test.iam.gserviceaccount.com", "private_key": pem})
        fake = FakeUrl(fail=True)
        urllib.request.urlopen = fake
        self.assertEqual(self.mod._auth_token(), "")
        self.assertTrue(self.mod._AUTH.get("failed"))
        self.assertEqual(self.mod._auth_token(), "")   # 다시 시도하지 않는다
        self.assertEqual(len(fake.calls), 1)


class CallAuth(AuthBase):
    mod = load(CALL_PY, "jisu_chief_call_authtest")

    def test_engine_request_gets_bearer(self):
        """브리핑 엔진(b)이 DB 를 읽는 입구에도 같은 토큰이 붙는다."""
        pub, pem = make_key()
        os.environ["FIREBASE_SERVICE_ACCOUNT_JSON"] = json.dumps(
            {"client_email": "svc@test.iam.gserviceaccount.com", "private_key": pem})
        fake = FakeUrl(token="tok-engine")
        urllib.request.urlopen = fake
        self.mod.b._request("https://db.test/jisu/state.json")
        self.assertEqual(fake.calls[-1].get_header("Authorization"), "Bearer tok-engine")

    def test_engine_without_env_stays_plain(self):
        fake = FakeUrl()
        urllib.request.urlopen = fake
        self.mod.b._request("https://db.test/jisu/state.json")
        self.assertNotIn("Authorization", fake.calls[-1].headers)

    def test_wrap_is_idempotent(self):
        self.mod._wrap_engine_auth(self.mod.b)
        self.mod._wrap_engine_auth(self.mod.b)
        self.assertTrue(getattr(self.mod.b._request, "_jisu_auth", False))


if __name__ == "__main__":
    unittest.main(verbosity=2)
