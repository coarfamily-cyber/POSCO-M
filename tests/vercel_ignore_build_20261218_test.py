# -*- coding: utf-8 -*-
"""POSCO-M 2026-12-18 — Vercel 불필요 빌드 스킵(`vercel.json` 의 `ignoreCommand`) 검사.

배경: `posco-m-jisu` Vercel 무료 팀 배포 저장공간(10GB) 75% 도달 메일.
      원인은 `JISU/` 정적 화면(현재 커밋 898건)이 바뀔 때마다 서버리스 함수용 빌드가 통째로
      새 스냅샷으로 쌓이기 때문이다. Vercel 함수에 영향을 주는 경로만 빌드한다.
      수뽕 님이 2026-12-18 `"ㅇㅇ"` 으로 적용을 승인했다.

규칙(Vercel 문서: Ignored Build Step — exit 0 = 빌드 취소, exit 1 = 빌드 진행):
  · `api/` · `lib/` · `package.json` · `package-lock.json` · `vercel.json` 이 바뀌면  → exit 1 (빌드)
  · `JISU/` · `tests/` · `work/` · `.github/` · 문서만 바뀌면                        → exit 0 (스킵)
  · 비교 기준(`VERCEL_GIT_PREVIOUS_SHA`, 없으면 `HEAD^`)을 확인할 수 없거나 diff 가 실패하면
    → 반드시 exit 1 (빌드). 실수로 빌드를 건너뛰어 API 변경이 배포되지 않는 쪽이 더 위험하다.

Vercel 은 `git clone --depth=10` 얕은 클론에서 이 명령을 프로젝트 루트에서 실행하고,
환경변수 `VERCEL_GIT_PREVIOUS_SHA`(그 브랜치의 마지막 성공 배포 SHA, 없으면 빈 값)를 준다.
그래서 임시 git 저장소와 얕은 클론을 실제로 만들어 명령을 돌려 exit code 를 확인한다.

실행: python3 -m unittest tests.vercel_ignore_build_20261218_test -v
"""
import io
import json
import os
import shutil
import subprocess
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
VERCEL_JSON = os.path.join(ROOT, 'vercel.json')

# Vercel 서버리스 함수에 영향을 주는 경로 — 이 목록이 바뀌면 빌드한다.
WATCH = ('api/', 'lib/', 'package.json', 'package-lock.json', 'vercel.json')

INIT_FILES = {
    'api/push.js': 'module.exports = (req, res) => res.end("ok");\n',
    'api/session.js': 'module.exports = (req, res) => res.end("ok");\n',
    'lib/jisu-auth.js': 'module.exports = {};\n',
    'package.json': '{\n  "name": "posco-m-jisu-push",\n  "version": "1.0.0",\n  "dependencies": { "web-push": "^3.6.7" }\n}\n',
    'JISU/index.html': '<!doctype html><html><body>JISU</body></html>\n',
    'JISU/assets/forest-bg.jpg': 'binary-ish\n',
    'tests/README.md': '# tests\n',
    'work/qa.py': '# qa\n',
    '.github/workflows/jisu-schedule.yml': 'name: x\n',
    'README.md': '# POSCO-M\n',
}


def load_ignore_command():
    with io.open(VERCEL_JSON, encoding='utf-8') as f:
        return json.load(f)


class VercelIgnoreBuildTest(unittest.TestCase):

    def setUp(self):
        self.cfg = load_ignore_command()
        self.cmd = self.cfg.get('ignoreCommand')
        self.tmp = tempfile.mkdtemp(prefix='vercel-ignore-')
        self.repo = os.path.join(self.tmp, 'repo')
        os.makedirs(self.repo)
        self.git('init', '-q', '-b', 'main')
        for rel, body in INIT_FILES.items():
            self.write(rel, body)
        self.base = self.commit('init')

    def tearDown(self):
        shutil.rmtree(self.tmp, ignore_errors=True)

    # ── 도구 ────────────────────────────────────────────────────────────────
    def git(self, *args):
        out = subprocess.run(['git'] + list(args), cwd=self.repo,
                             capture_output=True, text=True)
        self.assertEqual(0, out.returncode, 'git %s 실패: %s' % (' '.join(args), out.stderr))
        return out.stdout.strip()

    def write(self, rel, body):
        path = os.path.join(self.repo, rel)
        d = os.path.dirname(path)
        if d and not os.path.isdir(d):
            os.makedirs(d)
        with io.open(path, 'w', encoding='utf-8') as f:
            f.write(body)

    def commit(self, message, only=None):
        if only:
            self.git('add', '--', only)
        else:
            self.git('add', '-A')
        self.git('-c', 'user.name=test', '-c', 'user.email=test@example.com',
                 'commit', '-q', '--allow-empty', '-m', message)
        return self.git('rev-parse', 'HEAD')

    def revise(self, rel, body=None):
        self.write(rel, body if body is not None else INIT_FILES.get(rel, '') + '# edit\n')

    def run_cmd(self, cwd=None, previous_sha=None):
        """Vercel 처럼 `sh -c "<ignoreCommand>"` 로 실행하고 exit code 를 돌려준다."""
        env = dict(os.environ)
        env.pop('VERCEL_GIT_PREVIOUS_SHA', None)
        if previous_sha is not None:
            env['VERCEL_GIT_PREVIOUS_SHA'] = previous_sha
        out = subprocess.run(['sh', '-c', self.cmd], cwd=cwd or self.repo, env=env,
                             capture_output=True, text=True)
        self.assertIn(out.returncode, (0, 1),
                      '명령은 0(스킵) 또는 1(빌드)로 끝나야 한다 — %s / %s'
                      % (out.returncode, out.stderr.strip()))
        return out.returncode

    def scenario(self, path, previous_sha=None):
        self.revise(path)
        self.commit('touch ' + path)
        return self.run_cmd(previous_sha=previous_sha)

    # ── ① 설정 파일 자체 ─────────────────────────────────────────────────────
    def test_01_vercel_json_shape(self):
        """① `vercel.json` 이 유효한 JSON 이고 `ignoreCommand` 만 담는다(다른 동작을 바꾸지 않는다)."""
        self.assertIsInstance(self.cfg, dict)
        self.assertEqual('https://openapi.vercel.sh/vercel.json', self.cfg.get('$schema'))
        self.assertIn('ignoreCommand', self.cfg)
        self.assertIsInstance(self.cmd, str)
        self.assertTrue(self.cmd.strip())
        extra = set(self.cfg) - {'$schema', 'ignoreCommand'}
        self.assertEqual(set(), extra, '빌드·라우팅 동작을 바꾸는 다른 설정이 들어갔다: %s' % extra)

    def test_02_watch_paths_covered(self):
        """② 감시 경로 5개가 모두 명령에 들어 있고, `JISU` 는 들어 있지 않다."""
        for p in WATCH:
            self.assertIn(p, self.cmd)
        self.assertNotIn('JISU', self.cmd, 'JISU 정적 파일은 빌드 대상이 아니다')
        self.assertNotIn('tests', self.cmd)
        self.assertNotIn('.github', self.cmd)

    def test_03_exit_codes_only(self):
        """③ 실패 경로가 0 으로 새지 않는다 — diff 오류·기준 없음은 `exit 1`."""
        self.assertIn('exit 0', self.cmd)
        self.assertIn('exit 1', self.cmd)
        self.assertIn('rev-parse --verify --quiet', self.cmd, '비교 기준 확인 단계가 있어야 한다')

    # ── ② 스킵해야 하는 변경 (exit 0) ─────────────────────────────────────────
    def test_04_static_and_docs_skip(self):
        """④ `JISU/`·`tests/`·`work/`·`.github/`·문서만 바뀌면 빌드를 건너뛴다."""
        self.assertEqual(0, self.scenario('JISU/index.html'))
        self.assertEqual(0, self.scenario('JISU/assets/forest-bg.jpg'))
        self.assertEqual(0, self.scenario('tests/README.md'))
        self.assertEqual(0, self.scenario('work/qa.py'))
        self.assertEqual(0, self.scenario('.github/workflows/jisu-schedule.yml'))
        self.assertEqual(0, self.scenario('README.md'))

    def test_05_empty_commit_skip(self):
        """⑤ 바뀐 파일이 없으면 건너뛴다."""
        self.commit('empty')
        self.assertEqual(0, self.run_cmd())

    # ── ③ 빌드해야 하는 변경 (exit 1) ─────────────────────────────────────────
    def test_06_serverless_paths_build(self):
        """⑥ `api/`·`lib/`·`package.json`·`package-lock.json`·`vercel.json` 이 바뀌면 빌드한다."""
        self.assertEqual(1, self.scenario('api/push.js'))
        self.assertEqual(1, self.scenario('lib/jisu-auth.js'))
        self.assertEqual(1, self.scenario('package.json'))
        self.assertEqual(1, self.scenario('vercel.json'))
        # 새 파일(package-lock.json)도 마찬가지
        self.write('package-lock.json', '{\n  "lockfileVersion": 3\n}\n')
        self.commit('add lock')
        self.assertEqual(1, self.run_cmd())

    def test_07_mixed_commit_builds(self):
        """⑦ JISU 와 api 가 한 커밋에 섞여도 빌드한다."""
        self.revise('JISU/index.html')
        self.revise('api/session.js')
        self.commit('mixed')
        self.assertEqual(1, self.run_cmd())

    # ── ④ 안전한 실패 (exit 1) ────────────────────────────────────────────────
    def test_08_shallow_first_commit_builds(self):
        """⑧ Vercel 처럼 `--depth=1` 얕은 클론에서 `HEAD^` 가 없으면 빌드한다(스킵 금지)."""
        shallow = os.path.join(self.tmp, 'shallow1')
        subprocess.run(['git', 'clone', '-q', '--depth', '1', 'file://' + self.repo, shallow],
                       check=True, capture_output=True, text=True)
        self.assertEqual(1, self.run_cmd(cwd=shallow, previous_sha=''))

    def test_09_unknown_previous_sha_builds(self):
        """⑨ `VERCEL_GIT_PREVIOUS_SHA` 가 저장소에 없으면 빌드한다."""
        self.revise('JISU/index.html')
        self.commit('static')
        self.assertEqual(1, self.run_cmd(previous_sha='0' * 40))
        self.assertEqual(1, self.run_cmd(previous_sha='not-a-sha'))

    def test_10_shallow_static_skip(self):
        """⑩ 얕은 클론이라도 `HEAD^` 가 있으면 정적 변경은 건너뛴다."""
        self.revise('JISU/index.html')
        self.commit('static')
        shallow = os.path.join(self.tmp, 'shallow2')
        subprocess.run(['git', 'clone', '-q', '--depth', '2', 'file://' + self.repo, shallow],
                       check=True, capture_output=True, text=True)
        self.assertEqual(0, self.run_cmd(cwd=shallow, previous_sha=''))

    # ── ⑤ 마지막 배포 기준 비교 ───────────────────────────────────────────────
    def test_11_previous_sha_catches_earlier_api_change(self):
        """⑪ 여러 커밋을 한 번에 올렸을 때 — 마지막 배포 SHA 기준이라 중간 api 변경도 잡는다.

        `HEAD^` 만 보면 놓치는 경우(api → JISU → JISU)를 재현한다.
        """
        self.revise('api/push.js')
        api_commit = self.commit('api change')
        self.revise('JISU/index.html')
        self.commit('static 1')
        self.revise('JISU/index.html')
        self.commit('static 2')
        # HEAD^ 만 보는 기본 동작은 놓친다(문서화된 한계) …
        self.assertEqual(0, self.run_cmd(previous_sha=''))
        # … 마지막 배포 SHA 를 주면 빌드한다.
        self.assertEqual(1, self.run_cmd(previous_sha=self.base))
        # api 커밋 이후 배포가 이미 있었다면 그 뒤는 정적뿐이라 건너뛴다.
        self.assertEqual(0, self.run_cmd(previous_sha=api_commit))

    def test_12_previous_sha_all_static_skip(self):
        """⑫ 여러 커밋 전부 정적 변경이면 마지막 배포 SHA 기준에서도 건너뛴다."""
        self.revise('JISU/index.html')
        self.commit('static 1')
        self.revise('JISU/assets/forest-bg.jpg')
        self.commit('static 2')
        self.assertEqual(0, self.run_cmd(previous_sha=self.base))

    # ── ⑥ 저장소 현재 구조 ────────────────────────────────────────────────────
    def test_13_repo_layout(self):
        """⑬ 실제 저장소에 감시 경로가 있는 그대로다(api·lib·package.json)."""
        for rel in ('api/push.js', 'api/session.js', 'api/enroll.js', 'api/approve.js',
                    'api/mail-bridge.js', 'lib/jisu-auth.js', 'package.json'):
            self.assertTrue(os.path.isfile(os.path.join(ROOT, rel)), rel)
        self.assertFalse(os.path.exists(os.path.join(ROOT, 'package-lock.json')),
                         'lock 파일이 생기면 감시 목록에 이미 들어 있어 빌드된다')

    def test_14_documented(self):
        """⑭ 이 파일과 `tests/README.md` 에 실행 방법이 남아 있다."""
        with io.open(os.path.abspath(__file__), encoding='utf-8') as f:
            me = f.read()
        self.assertIn('ignoreCommand', me)
        with io.open(os.path.join(ROOT, 'tests', 'README.md'), encoding='utf-8') as f:
            readme = f.read()
        self.assertIn('vercel_ignore_build_20261218_test', readme)


if __name__ == '__main__':
    unittest.main()
