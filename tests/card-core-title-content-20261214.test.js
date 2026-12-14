// 실행: node --test tests/card-core-title-content-20261214.test.js
// 2026-12-14 수뽕 님 지시 — 모든 버튼 카드에 제목/내용 딱 구분.
//   제목(배지)은 구역 이름만(출고), 내용은 품목·톤수 핵심만(C3B 1.2 TON).
//   거래처·KG 환산·LOT 번호·(변경)은 표시에서만 빼고, 공지·특이사항·수량 없는 카드는 기존 표시 유지(null).
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');

const html = fs.readFileSync(path.join(__dirname, '..', 'JISU', 'index.html'), 'utf8');
global.window = global;
for (const m of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) {
  const s = m[1];
  if (s.includes('window.jisuGoalQty =') || s.includes('window.jisuCardCore')) {
    try { eval(s); } catch (_) { /* document 참조 스크립트는 건너뜀 */ }
  }
}
const core = global.jisuCardCore;

test('출고 C3B: 배지 출고, 내용 C3B 1.2 TON', () => {
  assert.deepEqual(
    core('outbound:C3B', '출고 · C3B 오창 1.2 TON (600 KG · LOT 0012605240045B02D-08~09) (변경)', 'work'),
    { badge: '출고', content: 'C3B 1.2 TON' });
});
test('출고 L1: 품목 코드 PAS-L1 우선', () => {
  assert.deepEqual(
    core('outbound:L1', '출고 · L1 PAS-L1 18 TON (450 KG · LOT 01526100059-12)', 'work'),
    { badge: '출고', content: 'PAS-L1 18 TON' });
});
test('포장 LOT 핵심만', () => {
  assert.deepEqual(core('packaging', '3 LOT', 'work'), { badge: '포장', content: '3 LOT' });
});
test('복수 톤수는 전부 남긴다', () => {
  assert.deepEqual(core('inbound', '52.5 TON / L1 18 TON', 'work'),
    { badge: '입고', content: '52.5 TON / L1 18 TON' });
});
test('공장간 이송 구간 유지', () => {
  assert.deepEqual(core('outbound:2공장→1공장', '공장간이송 30 TON', 'work'),
    { badge: '출고', content: '2공장→1공장 30 TON' });
});
test('공지·특이사항·수량 없는 카드는 기존 표시 유지(null)', () => {
  assert.equal(core('packaging', '바닥 공사', 'notice'), null);
  assert.equal(core('environment', '청소 구역 확인', 'work'), null);
  assert.equal(core('outbound:C3B', 'C3B 확인 부탁', 'memo'), null);
});
test('모든 카드 지점에 적용됨', () => {
  assert.ok((html.match(/jisuCardCore\(/g) || []).length >= 6, 'cz/ch/chip/itemHtml/특이사항 적용');
});
