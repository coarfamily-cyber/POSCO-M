// 실행: node --test tests/push-icon-20261205.test.js
// 2026-12-05 수뽕 님 지시 — "푸시 알림 회사 마크(HS) 1개만 보이게"
//   · 안드로이드 웹 푸시는 showNotification 의 icon(왼쪽 앱 마크)과 badge(상태줄)를 따로 그린다.
//     icon·badge 에 같은 ./icon-192.png 를 넣어 HS 마크가 두 번 보이던 것을 badge 만 남긴다.
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');

const ROOT = path.join(__dirname, '..', 'JISU');
const swjs = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');

function runPush(payload) {
  const vm = require('vm');
  const handlers = {};
  let shown = null;
  const self = {
    location: { origin: 'https://x.test' },
    addEventListener: (t, fn) => { handlers[t] = fn; },
    registration: { showNotification: (t, o) => { shown = { t, o }; return Promise.resolve(); } },
    clients: { matchAll: () => Promise.resolve([]), openWindow: () => Promise.resolve() },
    skipWaiting() {}
  };
  vm.runInContext(swjs, vm.createContext({ self, URL, Promise, console, navigator: {}, MessageChannel: class { constructor() { this.port1 = {}; this.port2 = {}; } } }));
  let waited = null;
  handlers.push({
    data: { json: () => payload },
    waitUntil: p => { waited = p; }
  });
  return waited.then(() => shown);
}

test('showNotification 에 icon 을 넣지 않는다 — 왼쪽 중복 HS 마크 제거', async () => {
  const shown = await runPush({ title: '지수 통합 관제 알림', body: '새 작업지시', url: '/POSCO-M/JISU/' });
  assert.equal(shown.o.icon, undefined, 'icon 이 남아 알림에 회사 마크가 두 번 그려진다');
  assert.ok(shown.o.badge, 'badge(상태줄 마크)까지 사라졌다');
  assert.match(String(shown.o.badge), /badge-hs\.png/, 'badge 가 회사 마크(HS 실루엣)가 아니다');
});

test('통화·사진 알림도 같다 — 종류와 상관없이 icon 없이 badge 만', async () => {
  const shown = await runPush({ title: '📞 지수 비서실장', body: '보고 2건', url: '/POSCO-M/JISU/?chiefCall=1', tag: 'jisu-chief-call', badge: 2 });
  assert.equal(shown.o.icon, undefined, '통화 알림에 icon 이 남아 있다');
  assert.ok(shown.o.badge, '통화 알림 badge 가 없다');
  assert.equal((swjs.match(/badge-hs\.png\?v=/g) || []).length, 1, 'sw.js 의 상태줄 badge 참조가 1곳이 아니다');
  assert.equal((swjs.match(/icon-192\.png/g) || []).length, 0, '상태줄 badge 에 네이비 판 아이콘(icon-192)이 남아 있다');
});

test('서비스워커 버전 주석을 최신 시각으로 올렸다', () => {
  assert.match(swjs, /^\/\* jisu-sw 2026\d{8} /, 'sw.js 상단 버전 주석이 갱신되지 않았다');   /* 배포마다 새 빌드 시각 (2026-12-07) */
});
