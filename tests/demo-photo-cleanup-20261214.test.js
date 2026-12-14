// 실행: node --test tests/demo-photo-cleanup-20261214.test.js
// 2026-12-14 사용자 지시 "출고 갤러리 예시 사진 모두 삭제" 회귀 검사.
// 예시 사진을 심는 코드는 없어야 하고, 이미 심어진 기기에서 demo1·demo2 만 지우는
// 정리 코드가 있어야 하며, 예시 이미지 파일은 저장소에 없어야 한다.
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');

const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'JISU', 'index.html'), 'utf8');

test('예시 사진을 심는 코드가 없다', () => {
  assert.ok(!html.includes('seedDemoIfNeeded'), 'seedDemoIfNeeded 가 남아 있다');
  assert.ok(!html.includes('demo-capybara.jpg'), 'demo-capybara 참조가 남아 있다');
  assert.ok(!html.includes('demo-cat.jpg'), 'demo-cat 참조가 남아 있다');
  assert.ok(!html.includes('예시_카피바라'), '예시 사진 이름이 남아 있다');
  assert.ok(!html.includes('예시_고양이'), '예시 사진 이름이 남아 있다');
});

test('이미 심어진 기기에서 demo1·demo2 만 지우는 정리 코드가 있다', () => {
  assert.ok(html.includes('removeDemoPhotos'), 'removeDemoPhotos 가 없다');
  assert.ok(html.includes("del('demo1')"), 'demo1 삭제가 없다');
  assert.ok(html.includes("del('demo2')"), 'demo2 삭제가 없다');
  assert.ok(html.includes('removeDemoPhotos().catch(()=>{}).then(render)'), '정리 후 렌더 호출이 없다');
});

test('예시 이미지 파일이 저장소에 없다', () => {
  assert.ok(!fs.existsSync(path.join(ROOT, 'JISU', 'assets', 'demo-capybara.jpg')));
  assert.ok(!fs.existsSync(path.join(ROOT, 'JISU', 'assets', 'demo-cat.jpg')));
});
