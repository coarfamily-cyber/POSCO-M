// 실행: node --test tests/cat-sleepy-blink-20261214.test.js
// 2026-12-14 가이드 적용 — 스케줄 고양이 나른한 졸린 눈 깜빡임.
//   3프레임(open/half/closed) 스왑, half 260 → closed 520 → half 240 → open 2.2~4.2초,
//   20% 두 번 깜빡임, 꾸벅(is-dozing), 백그라운드 정지, 동작 줄이기 존중, 중복 초기화 방지.
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');

const html = fs.readFileSync(path.join(__dirname, '..', 'JISU', 'index.html'), 'utf8');

test('3프레임 자산이 존재한다', () => {
  for (const f of ['peeking-cat.webp', 'peeking-cat-half.webp', 'peeking-cat-closed.webp']) {
    assert.ok(fs.existsSync(path.join(__dirname, '..', 'JISU', 'assets', f)), f);
  }
});
test('프레임 경로와 타이밍이 가이드대로다', () => {
  assert.match(html, /peeking-cat-half\.webp\?v=\d{12}/);
  assert.match(html, /peeking-cat-closed\.webp\?v=\d{12}/);
  assert.match(html, /t\+=260/);
  assert.match(html, /t\+=520/);
  assert.match(html, /t\+=240/);
  assert.match(html, /2200\+Math\.random\(\)\*2000/);
  assert.match(html, /Math\.random\(\)<0\.2/);
});
test('꾸벅 효과와 동작 줄이기 존중', () => {
  assert.match(html, /\.peeking-cat\.is-dozing\{transform:translateY\(2px\) scale\(\.992\);}/);
  assert.match(html, /prefers-reduced-motion: reduce/);
});
test('백그라운드 정지와 중복 초기화 방지', () => {
  assert.match(html, /visibilitychange/);
  assert.match(html, /cat\.dataset\.sleepyBlink/);
});
