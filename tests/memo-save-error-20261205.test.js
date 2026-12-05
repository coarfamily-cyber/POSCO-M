// 특이사항 전송·확인 저장 실패 시 입력/기록을 보존하는 회귀 테스트
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole } = require('jsdom');
require('./integration/late-noise');
const quietWindow = require('./integration/quiet-window');
const { makeFakeFirebase } = require('./integration/fakefb');
const fidb = require('fake-indexeddb');

const FILE = process.argv[2] && !process.argv[2].endsWith('.test.js') ? process.argv[2] : path.join(__dirname, '..', 'JISU', 'index.html');
const html = fs.readFileSync(FILE, 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function load() {
  const errors = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!/Not implemented: (HTMLCanvasElement\.prototype\.getContext|window\.scrollTo)/.test(m)) errors.push(m.slice(0, 200)); });
  const fake = makeFakeFirebase();
  const dom = new JSDOM(html, {
    url: 'https://jisu.test/POSCO-M/JISU/index.html',
    runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      quietWindow.install(w);
      w.firebase = fake.firebase;
      w.indexedDB = fidb.indexedDB;
      ['IDBKeyRange','IDBObjectStore','IDBIndex','IDBCursor','IDBCursorWithValue','IDBDatabase','IDBTransaction','IDBRequest','IDBOpenDBRequest','IDBFactory','IDBVersionChangeEvent'].forEach(n => { if (fidb[n]) w[n] = fidb[n]; });
      w.alert = () => {};
      w.confirm = () => true;
      w.matchMedia = () => ({ matches:false, addListener(){}, removeListener(){}, addEventListener(){}, removeEventListener(){} });
      w.ResizeObserver = class { observe(){} unobserve(){} disconnect(){} };
      w.IntersectionObserver = class { observe(){} unobserve(){} disconnect(){} };
      w.scrollTo = () => {};
      w.URL.createObjectURL = () => 'blob:fake-url';
      w.URL.revokeObjectURL = () => {};
      w.Tesseract = { recognize: () => Promise.resolve({ data:{ text:'' } }) };
      w.fetch = () => Promise.resolve({ ok:true, status:200, json:()=>Promise.resolve({}), text:()=>Promise.resolve('') });
      w.XMLHttpRequest = class { open(){} send(){} setRequestHeader(){} addEventListener(){} };
    }
  });
  await sleep(1400);
  return { w:dom.window, dom, errors };
}

function read(w) {
  try { return JSON.parse(w.localStorage.getItem('jisu-memos-v1') || '[]'); } catch (_) { return []; }
}

test('특이사항 저장 실패는 입력과 기록을 보존하고, 확인도 실패하면 ack를 유지한다', async () => {
  const p = await load();
  const w = p.w;
  try {
    const box = w.document.querySelector('#hotspot-inbound .memo-box');
    assert.ok(box, '입고 카드 특이사항 입력란이 없다');
    const input = box.querySelector('.memo-input');
    const send = box.querySelector('.memo-send');

    input.value = '배차 지연 확인 필요';
    const proto = Object.getPrototypeOf(w.localStorage);
    const orig = proto.setItem;
    proto.setItem = function(k, v) {
      if (k === 'jisu-memos-v1') throw new Error('QuotaExceededError');
      return orig.call(this, k, v);
    };
    send.click();

    assert.equal(input.value, '배차 지연 확인 필요', '저장 실패인데 입력이 지워졌다');
    assert.match(input.placeholder, /저장 실패/, '저장 실패 안내가 보이지 않는다');
    assert.equal(input.getAttribute('aria-invalid'), 'true');
    assert.equal(read(w).length, 0, '실패한 특이사항이 저장되었다');

    proto.setItem = orig;
    send.click();
    const saved = read(w);
    assert.equal(saved.length, 1, '재시도 후 특이사항이 저장되지 않았다');
    assert.equal(saved[0].text, '배차 지연 확인 필요');
    assert.ok(saved[0].day, '특이사항에 오늘 날짜가 없다');
    assert.equal(input.value, '', '저장 성공 후 입력이 지워지지 않았다');

    const ack = box.querySelector('[data-memo-ack]') || w.document.querySelector('#hotspot-inbound [data-memo-ack]');
    assert.ok(ack, '확인 버튼을 찾지 못했다');
    proto.setItem = function(k, v) {
      if (k === 'jisu-memos-v1') throw new Error('QuotaExceededError');
      return orig.call(this, k, v);
    };
    ack.click();
    const afterFailAck = read(w);
    assert.equal(afterFailAck[0].ack, undefined, '확인 저장 실패인데 ack가 바뀌었다');

    assert.deepEqual(p.errors, []);
  } finally {
    quietWindow.stop(w);
  }
});

test.after(async () => { await sleep(300); quietWindow.closeAll(); });
