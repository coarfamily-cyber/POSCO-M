// 실행: node --test tests/zone-char-swap-20261211.test.js
// 2026-12-11 수뽕 님 지시로 입고(INBOUND)를 왕관 민트 구름 PNG(JISU/assets/inbound-character.png)로 그렸던 규칙은
// 2026-12-13 수뽕 님 지시("구역별 알림 캐릭 이걸로 교체하고 나머지 모션은 기존거 그대로 둬 캐릭만 바궈줘")로
// **7구역 전부 털 질감 WebP(assets/zone-*.webp)** 로 대체됐다. 이 파일은 그 대체가 실제로 끝났는지만 확인한다
// (그림·모션·상태 계약의 세부 검증은 tests/zone-char-images-20261213.test.js).
// jsdom 없이 소스·파일만 본다 — 운영 DB·푸시·네트워크 접촉 0.
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');

const ROOT = path.join(__dirname, '..', 'JISU');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
const BUILD = (html.match(/<meta name="jisu-build" content="(\d{12})">/) || [])[1];

test('① 입고는 이제 zone-inbound.webp — 옛 왕관 구름 PNG 참조·민트 패치·액세서리 규칙이 남아 있지 않다', () => {
  const ib = (html.match(/ZONE_CHAR\.ib=\{[^}]*\};/) || [''])[0];
  assert.ok(ib, 'ZONE_CHAR.ib 블록을 찾지 못했다');
  assert.match(ib, /img:'\.\/assets\/zone-inbound\.webp\?v=\d{12}'/, 'ZONE_CHAR.ib.img 가 zone-inbound.webp 가 아니다');
  assert.match(ib, /imgBox:\[[\d.]+,[\d.]+,[\d.]+,[\d.]+\]/, 'ZONE_CHAR.ib.imgBox 가 없다');
  assert.equal(ib.indexOf("body:'"), -1, 'ZONE_CHAR.ib 에 옛 SVG 몸통이 남아 있다');
  assert.equal(ib.indexOf('acc:'), -1, 'ZONE_CHAR.ib 에 액세서리가 남아 있다');
  assert.equal(ib.indexOf('patch:'), -1, 'ZONE_CHAR.ib 에 옛 민트 패치 규칙이 남아 있다');
  /* 옛 PNG·패치 함수는 더 이상 화면에 쓰이지 않는다(파일 자체는 지우지 않는다) */
  assert.equal(html.indexOf('inbound-character.png'), -1, 'index.html 이 아직 옛 왕관 구름 PNG 를 가리킨다');
  assert.equal(html.indexOf('zoneImgPatch('), -1, 'zoneImgPatch() 호출이 남아 있다(그림 위 눈 패치 제거)');
});

test('② 7구역 모두 그림 캐릭터 · 빌드 꼬리표 일치', () => {
  assert.ok(BUILD, 'jisu-build 를 찾지 못했다');
  const expect = { ob: 'zone-outbound', ib: 'zone-inbound', pr: 'zone-production', p2: 'zone-packaging',
    p3: 'zone-packaging-d', pt: 'zone-pitch', ev: 'zone-environment' };
  Object.entries(expect).forEach(([k, f]) => {
    const block = (html.match(new RegExp('ZONE_CHAR\\.' + k + '=\\{[\\s\\S]*?\\};')) || [''])[0];
    assert.ok(block, 'ZONE_CHAR.' + k + ' 블록이 없다');
    if (k === 'ev') {
      /* 2026-12-19 환경 캐릭터 이미지만 교체 — 이 에셋의 캐시 쿼리만 빌드 꼬리표보다 뒤로 올렸다 */
      const q = (block.match(/img:'\.\/assets\/zone-environment\.webp\?v=(\d{12})'/) || [])[1];
      assert.ok(q && Number(q) >= Number(BUILD), 'ZONE_CHAR.ev 이미지 경로/빌드 꼬리표가 다르다: ' + q);
    } else {
      assert.match(block, new RegExp("img:'\\./assets/" + f + "\\.webp\\?v=" + BUILD + "'"), 'ZONE_CHAR.' + k + ' 이미지 경로/빌드 꼬리표가 다르다');
    }
    assert.equal(block.indexOf("body:'"), -1, 'ZONE_CHAR.' + k + ' 에 옛 도형 몸통이 남아 있다');
    assert.equal(block.indexOf('acc:'), -1, 'ZONE_CHAR.' + k + ' 에 액세서리가 남아 있다');
  });
  assert.match(sw, new RegExp('jisu-sw ' + BUILD), 'sw.js 머리말이 이번 빌드가 아니다');
});
