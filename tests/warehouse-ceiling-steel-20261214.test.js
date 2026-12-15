// 실행: node --test tests/warehouse-ceiling-steel-20261214.test.js
// 2026-12-14 사용자 지시 "창고3d 천장에 철골은 다 없애줘 거슬려" 회귀 검사.
// 천장 트러스·입구 상인방 빔·노란 천장 크레인은 없어야 하고, 랙·입구 기둥은 남아 있어야 한다.
// 2026-12-14 추가 지시 "노란색도 없애 천장에있잖아" + iframe 캐시 방지 ?v= 태그 확인.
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

test('노란 천장 크레인이 없다', () => {
  assert.ok(!html.includes('주행 레일'), '크레인 레일이 남아 있다');
  assert.ok(!html.includes('function hoist'), '호이스트 크레인 코드가 남아 있다');
  assert.ok(!html.includes('0xe8b90a'), '노란 크레인 색이 남아 있다');
});

test('iframe 주소에 빌드 태그가 붙어 캐시된 옛 파일을 안 연다', () => {
  const idx = fs.readFileSync(path.join(ROOT, 'JISU', 'index.html'), 'utf8');
  assert.ok(/warehouse-3d\.html\?v=\d{12}/.test(idx), 'warehouse-3d.html?v= 빌드 태그가 없다');
});

test('랙·입구 기둥은 그대로 있다', () => {
  assert.ok(html.includes('makeRack'), '랙 생성 코드가 없다');
  // 2026-12-15 화이트 컷어웨이 개편에서 입구 기둥은 회색 각재(boxMesh #5f656c)에서
  // 사진과 같은 파란 H빔(hColumn #1d4ed8)으로 바뀌었다 — 개구부 양 모서리에 그대로 서 있다.
  assert.ok(html.includes('hColumn(W.x0 + 0.3, W.z1 - 0.34'), '입구 왼쪽 모서리 기둥이 없다');
  assert.ok(html.includes('hColumn(W.x1 - 0.3, W.z1 - 0.34'), '입구 오른쪽 모서리 기둥이 없다');
});
