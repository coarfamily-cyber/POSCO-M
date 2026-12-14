// 실행: node --test tests/warehouse-ceiling-steel-20261214.test.js
// 2026-12-14 사용자 지시 "창고3d 천장에 철골은 다 없애줘 거슬려" 회귀 검사.
// 천장 트러스와 입구 상인방 빔은 없어야 하고, 랙·크레인·입구 기둥은 남아 있어야 한다.
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');

const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'JISU', 'warehouse-3d.html'), 'utf8');

test('천장 철골 트러스가 없다', () => {
  assert.ok(!html.includes('철골 트러스(천장)'), '천장 트러스 코드가 남아 있다');
  assert.ok(!html.includes("W.h - 0.3, tz"), '트러스 상현재가 남아 있다');
  assert.ok(!html.includes("W.h - 0.78, tz"), '트러스 하현재가 남아 있다');
});

test('입구 상인방 빔이 없다', () => {
  assert.ok(!html.includes('15.1, 0.32, 0.32'), '입구 상인방 빔이 남아 있다');
});

test('랙·크레인·입구 기둥은 그대로 있다', () => {
  assert.ok(html.includes('makeRack'), '랙 생성 코드가 없다');
  assert.ok(html.includes('주행 레일'), '크레인 레일이 없다');
  assert.ok(html.includes("boxMesh(0.34, 5.2, 0.34, '#5f656c', -7.4"), '입구 기둥이 없다');
});
