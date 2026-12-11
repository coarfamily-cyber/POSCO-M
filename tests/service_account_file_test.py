#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""2026-12-11 DB 보안 규칙 잠금 — 예약 스크립트의 서비스 계정 인증 회귀.

확인하는 것
  · 환경변수 FIREBASE_SERVICE_ACCOUNT_JSON 이 없어도 워크스페이스 키 파일(.secrets → attachments/*)을 찾아 쓴다
  · JISU_SERVICE_ACCOUNT_FILE 로 경로를 직접 줄 수 있고, JISU_SERVICE_ACCOUNT_NO_FILE=1 이면 자동 탐색을 끈다
  · 키가 없으면 예전처럼 인증 없이 동작한다(예외로 멈추지 않는다)
  · 저장소 안에는 키 파일이 없다(.json 키가 커밋되지 않았다)

실행: python3 tests/service_account_file_test.py   (네트워크·실제 DB 접속 없음)
"""
import importlib.util
import json
import os
import shutil
import sys
import tempfile
import unittest

ROOT = os.path.dirname(os.path.abspath(__file__)).rsplit(os.sep + "tests", 1)[0]
WORKSPACE = os.path.dirname(ROOT)                      # repos/POSCO-M → 워크스페이스(저장소 밖)

REPO_SCRIPT = os.path.join(ROOT, ".github", "scripts", "jisu_apply_schedule.py")
ACTION_SCRIPTS = [
    os.path.join(WORKSPACE, "scheduled-actions", "jisu-0800-schedule-apply", "jisu_apply_schedule.py"),
    os.path.join(WORKSPACE, "scheduled-actions", "jisu-1800-daily-close", "jisu_1800_close.py"),
    os.path.join(WORKSPACE, "scheduled-actions", "jisu-chief-call", "jisu_chief_call.py"),
    os.path.join(WORKSPACE, "scheduled-actions", "jisu-chief-briefing", "jisu_chief_briefing.py"),
]
SCRIPTS = [REPO_SCRIPT] + ACTION_SCRIPTS
FAKE_KEY = {"type": "service_account", "client_email": "svc@test.iam.gserviceaccount.com",
            "private_key": "-----BEGIN PRIVATE KEY-----\nMIIB\n-----END PRIVATE KEY-----\n",
            "project_id": "posco-m-jisu"}


def load(path, name):
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


class ServiceAccountFile(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp(prefix="sa-test-")
        self.keep = {k: os.environ.get(k) for k in
                     ("FIREBASE_SERVICE_ACCOUNT_JSON", "JISU_SERVICE_ACCOUNT_FILE", "JISU_SERVICE_ACCOUNT_NO_FILE")}
        for k in self.keep:
            os.environ.pop(k, None)
        self.mods = []
        for i, p in enumerate(SCRIPTS):
            if os.path.isfile(p):
                self.mods.append((p, load(p, "sa_mod_%d" % i)))

    def tearDown(self):
        shutil.rmtree(self.tmp, ignore_errors=True)
        for k, v in self.keep.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v

    def _reset(self, mod):
        for name in ("_AUTH", "_AUTH_CACHE"):
            cache = getattr(mod, name, None)
            if isinstance(cache, dict):
                cache.clear()

    def test_all_scripts_present(self):
        self.assertTrue(os.path.isfile(REPO_SCRIPT), "저장소 사본이 없다")
        have_actions = os.path.isdir(os.path.join(WORKSPACE, "scheduled-actions"))
        if have_actions:
            self.assertEqual(len(self.mods), 5, "워크스페이스에 예약작업 스크립트 4개가 있으면 모두 확인해야 한다")
        else:
            self.assertGreaterEqual(len(self.mods), 1)   # 저장소만 체크아웃한 환경(GitHub Actions)

    def test_env_has_priority(self):
        os.environ["FIREBASE_SERVICE_ACCOUNT_JSON"] = json.dumps(FAKE_KEY)
        for path, mod in self.mods:
            self._reset(mod)
            info = mod._service_account_info()
            self.assertIsInstance(info, dict, path)
            self.assertEqual(info["client_email"], FAKE_KEY["client_email"], path)
            # 환경변수가 깨졌으면 파일로 넘어가지 않고 인증 없음(예전 동작)
            os.environ["FIREBASE_SERVICE_ACCOUNT_JSON"] = "{not json"
            self._reset(mod)
            self.assertIsNone(mod._service_account_info(), path)
            os.environ["FIREBASE_SERVICE_ACCOUNT_JSON"] = json.dumps(FAKE_KEY)

    def test_key_file_found_by_env_path(self):
        p = os.path.join(self.tmp, "svc.json")
        with open(p, "w", encoding="utf-8") as f:
            json.dump(FAKE_KEY, f)
        os.environ["JISU_SERVICE_ACCOUNT_FILE"] = p
        for path, mod in self.mods:
            self._reset(mod)
            info = mod._service_account_info()
            self.assertIsInstance(info, dict, path + " — JISU_SERVICE_ACCOUNT_FILE 로 키를 찾지 못했다")
            self.assertEqual(info["client_email"], FAKE_KEY["client_email"], path)

    def test_key_file_found_by_secrets_folder(self):
        """워크스페이스 .secrets/posco-m-service-account.json 을 자동으로 찾는다."""
        sys.path.insert(0, os.path.join(ROOT, "tests"))
        secrets = os.path.join(os.path.dirname(ROOT), ".secrets")
        seeded = False
        created = False
        try:
            if not os.path.isdir(secrets):
                os.makedirs(secrets, mode=0o700)
                created = True
            target = os.path.join(secrets, "posco-m-service-account.json")
            if not os.path.isfile(target):
                with open(target, "w", encoding="utf-8") as f:
                    json.dump(FAKE_KEY, f)
                seeded = True
            for path, mod in self.mods:
                self._reset(mod)
                info = mod._service_account_info()
                self.assertIsInstance(info, dict, path + " — .secrets 키 파일을 찾지 못했다")
                self.assertEqual(info["client_email"], FAKE_KEY["client_email"], path)
        finally:
            if seeded:
                os.remove(os.path.join(secrets, "posco-m-service-account.json"))
            if created:
                shutil.rmtree(secrets, ignore_errors=True)

    def test_no_file_switch(self):
        os.environ["JISU_SERVICE_ACCOUNT_NO_FILE"] = "1"
        # 워크스페이스에 .secrets 가 있어도 자동 탐색을 끄면 찾지 않는다(테스트가 실제 키를 쓰지 않게)
        for path, mod in self.mods:
            self._reset(mod)
            self.assertIsNone(mod._service_account_info(), path)

    def test_no_key_means_no_auth_and_no_crash(self):
        os.environ["JISU_SERVICE_ACCOUNT_NO_FILE"] = "1"
        for path, mod in self.mods:
            self._reset(mod)
            tok = mod._auth_token()
            self.assertEqual(tok, "", path + " — 키가 없으면 인증 없이 진행해야 한다")

    def test_repository_has_no_service_account_key(self):
        """저장소 안에 서비스 계정 키 JSON 이 커밋되어 있으면 안 된다."""
        bad = []
        for dirpath, dirnames, filenames in os.walk(ROOT):
            dirnames[:] = [d for d in dirnames if d not in (".git", "node_modules", "__pycache__")]
            for name in filenames:
                if name.startswith("posco-m-jisu-firebase-adminsdk-") or name.endswith("service-account.json"):
                    bad.append(os.path.join(dirpath, name))
                elif name.endswith(".json") and not name.startswith(".") and "package" not in name:
                    try:
                        with open(os.path.join(dirpath, name), encoding="utf-8") as f:
                            txt = f.read(4000)
                        if '"private_key"' in txt and 'client_email' in txt:
                            bad.append(os.path.join(dirpath, name))
                    except Exception:
                        pass
        self.assertEqual(bad, [], "저장소에 서비스 계정 키가 들어 있다: %s" % bad)


if __name__ == "__main__":
    unittest.main(verbosity=2)
