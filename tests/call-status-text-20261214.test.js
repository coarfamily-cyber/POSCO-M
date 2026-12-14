// 실행: node --test tests/call-status-text-20261214.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const html = fs.readFileSync(path.join(__dirname, '..', 'JISU', 'index.html'), 'utf8');

test('상태 안내 말풍선은 표시하지 않는다', () => {
  assert.ok(html.includes("if (role === 'sys' && cls !== 'err') return null;"));
});

test('오류 안내는 err로 표시된다', () => {
  assert.ok(html.includes("addLine('sys', msg, 'err');"));
  assert.ok(html.includes("addLine('sys', S.lastError, 'err');"));
});

test('실제 대화 말풍선은 그대로다', () => {
  assert.ok(html.includes("S.curAi = addLine('ai', '');"));
  assert.ok(html.includes("S.curMe = addLine('me', '');"));
});

test('통화 누르면 인사 없이 바로 듣고 마이크를 동시에 켠다', () => {
  assert.ok(!html.includes('짧게 인사하고'));
  assert.ok(html.includes('if (!S.resuming && CALL_BRIEF)'));
  assert.ok(html.includes('connect();\n    startMic();'));
  assert.ok(html.includes('!S.micOn || !S.ready'));
});
