// 실행: node --test tests/chief-no-aerial-20261205.test.js
// 2026-12-05 수뽕 님 지시 — "고소작업 이단어 넣지마 그언거 안해"
//   · 지수 비서실장 프롬프트 두 곳(문자 대화 · Gemini 4 Live 실시간 통화)에서
//     강풍·작업을 말할 때 고소작업(사다리·고소차 등) 안내를 하지 않도록 못박는다.
//   · 프롬프트·브리핑 어디에도 고소작업을 권하는 문구가 남아 있지 않다.
// 읽기 전용(파일만 읽는다). 운영 Firebase·푸시로 나가지 않는다.
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');

const ROOT = path.join(__dirname, '..');
const FILE = process.argv[2] && !process.argv[2].endsWith('.test.js') ? process.argv[2] : path.join(ROOT, 'JISU', 'index.html');
const html = fs.readFileSync(FILE, 'utf8');

function section(startMarker, endMarker) {
  const a = html.indexOf(startMarker);
  const b = html.indexOf(endMarker, a + startMarker.length);
  assert.ok(a !== -1 && b !== -1, '구간을 찾지 못했습니다: ' + startMarker);
  return html.slice(a, b);
}

test('문자 대화 프롬프트 — 강풍·작업에 고소작업 안내 금지', () => {
  const chat = section('function systemPrompt(snap, query, hist){', 'function parseJson(raw){');
  assert.ok(chat.includes("'- 강풍이나 작업을 말할 때 고소작업(사다리·고소차 등) 안내는 하지 말 것.',"),
    '문자 대화 프롬프트에 고소작업 금지 문구가 없다');
  /* 동파·배관 금지 문구 바로 다음 줄이어야 한다 */
  assert.match(chat, /동결 관련 안내는 하지 말 것\.',\n\s+'- 강풍이나 작업을 말할 때 고소작업/, '동파·배관 금지 문구 바로 아래가 아니다');
});

test('실시간 통화 프롬프트 — 강풍·작업에 고소작업 안내 금지', () => {
  const call = section('function systemPrompt() {', 'function setupPayload(');
  assert.ok(call.includes("'강풍이나 작업을 말할 때 고소작업 안내는 하지 않습니다.',"),
    '실시간 통화 프롬프트에 고소작업 금지 문구가 없다');
  assert.match(call, /동파·배관 동결 안내는 하지 않습니다\.',\n\s+'강풍이나 작업을 말할 때 고소작업/, '동파·배관 금지 문구 바로 아래가 아니다');
});

test('화면·코드 어디에도 고소작업을 권하는 문구가 없다 — 금지 두 줄뿐', () => {
  const hits = html.split('\n').filter(l => l.includes('고소'));
  assert.equal(hits.length, 2, '고소 언급이 금지 두 줄 외에 더 있다: ' + hits.join(' | '));
  hits.forEach(l => assert.match(l, /안내는 하지 (말 것|않습니다)/, '금지 문구가 아닌 고소 언급: ' + l));
});

test('아침 브리핑 스크립트에도 고소작업 문구가 없다', () => {
  const script = path.join(ROOT, '..', 'scheduled-actions', 'jisu-chief-briefing', 'jisu_chief_briefing.py');
  if (!fs.existsSync(script)) return; // 워크스페이스 밖에서 돌릴 때는 건너뛴다
  assert.equal(fs.readFileSync(script, 'utf8').includes('고소'), false, '브리핑 스크립트에 고소 문구가 남아 있다');
});
