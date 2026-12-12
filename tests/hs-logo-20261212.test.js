// 실행: node --test tests/hs-logo-20261212.test.js
// 2026-12-12 수뽕 님 지시 — 새 HS 털실 로고 사진(2048×2048 흰 배경)을 "로고 모두 이걸로 교체해줘".
//   · JISU/hs-logo.png      = 딥 네이비 그라데이션(#0f172a~#0b1120) 판 위에 HS (2026-12-12 수뽕 님 지시: 투명은 이상하게 보일 때가 많아 배경색을 넣음)
//   · JISU/icon-192/512.png = 딥 네이비 그라데이션(#0f172a~#0b1120) 판 위에 HS (모서리가 판 색으로 꽉 참 — 홈 화면 아이콘)
//   · JISU/badge-hs.png     = 상태줄용 흰색 실루엣(네이비 판을 그대로 쓰면 상태줄에 사각형이 찍힌다)
//   · 모든 로고 참조가 같은 빌드 꼬리표(?v=BUILD)를 쓰고 옛 꼬리표(202612120055)가 남지 않는다.
// 이 테스트는 파일과 HTML만 읽는다 — 네트워크·운영 DB·푸시에 아무것도 쓰지 않는다.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const assert = require('assert/strict');
const { test } = require('node:test');

const ROOT = path.join(__dirname, '..', 'JISU');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const BUILD = (html.match(/<meta name="jisu-build" content="(\d{12})">/) || [])[1];

/* ── 최소 PNG 리더: IHDR + IDAT 언필터 (RGBA8 만) ───────────────────────── */
function readPng(file) {
  const buf = fs.readFileSync(file);
  assert.deepEqual([...buf.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], file + ' 이 PNG 가 아니다');
  let off = 8, ihdr = null, idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('ascii', off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') {
      ihdr = {
        width: data.readUInt32BE(0), height: data.readUInt32BE(4),
        depth: data[8], colorType: data[9], interlace: data[12]
      };
    } else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    off += 12 + len;
  }
  assert.ok(ihdr, file + ' 에 IHDR 이 없다');
  assert.equal(ihdr.depth, 8, file + ' 은 8bit 가 아니다');
  assert.equal(ihdr.colorType, 6, file + ' 은 RGBA 가 아니다');
  assert.equal(ihdr.interlace, 0, file + ' 은 인터레이스 PNG 다');
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const bpp = 4, stride = ihdr.width * bpp;
  const out = Buffer.alloc(ihdr.height * stride);
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < ihdr.height; y++) {
    const f = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const cur = Buffer.alloc(stride);
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? cur[x - bpp] : 0, b = prev[x], c = x >= bpp ? prev[x - bpp] : 0;
      let v = line[x];
      if (f === 1) v += a;
      else if (f === 2) v += b;
      else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) {
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        v += (pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c);
      } else assert.equal(f, 0, '알 수 없는 PNG 필터 ' + f);
      cur[x] = v & 0xff;
    }
    cur.copy(out, y * stride);
    prev = cur;
  }
  const px = (x, y) => [...out.subarray(y * stride + x * bpp, y * stride + x * bpp + 4)];
  return { w: ihdr.width, h: ihdr.height, px, buf };
}

/* ── 1. 투명 로고 ───────────────────────────────────────────────────────── */
test('hs-logo.png — 딥 네이비 그라데이션(#0f172a~#0b1120) 반투명(50%) 판이고 가운데에 HS 가 있다', () => {
  const f = path.join(ROOT, 'hs-logo.png');
  const p = readPng(f);
  assert.ok(p.w >= 256 && p.w === p.h, 'hs-logo.png 는 256 이상 정사각이어야 한다: ' + p.w + 'x' + p.h);
  for (const [x, y] of [[0, 0], [p.w - 1, 0], [0, p.h - 1], [p.w - 1, p.h - 1]]) {
    const c = p.px(x, y);
    assert.ok(Math.abs(c[3]-128)<=6, 'hs-logo 모서리 알파가 반투명 50%(약 128)가 아니다: ' + c[3]);
    assert.ok(Math.abs(c[0]-13)<=12 && Math.abs(c[1]-20)<=12 && Math.abs(c[2]-37)<=14, '모서리가 딥 네이비 그라데이션 #0f172a~#0b1120 계열이 아니다: ' + c.join(','));
  }
  // 가운데 가로줄에 불투명 픽셀(HS 본체)이 있어야 한다
  let solid = 0, blue = 0;
  const y = Math.floor(p.h / 2);
  for (let x = 0; x < p.w; x++) {
    const [r, g, b, a] = p.px(x, y);
    if (a > 240) solid++;
    if (a > 200 && b > 120 && b - r > 60) blue++;
  }
  assert.ok(solid > p.w * 0.2, '가운데 줄에 HS 본체가 거의 없다(누끼가 날아갔다): ' + solid);
  assert.ok(blue > p.w * 0.05, '파란 S 가 보이지 않는다: ' + blue);
  // 테두리 1px 띠는 전부 딥 네이비 그라데이션 판이어야 한다(흰 배경 조각 잔여 없음)
  let edgeBad = 0;
  const isNavy = c => Math.abs(c[3]-128)<=6 && Math.abs(c[0]-13)<=12 && Math.abs(c[1]-20)<=12 && Math.abs(c[2]-37)<=14;
  for (let x = 0; x < p.w; x++) for (const yy of [0, p.h - 1]) if (!isNavy(p.px(x, yy))) edgeBad++;
  for (let y2 = 0; y2 < p.h; y2++) for (const xx of [0, p.w - 1]) if (!isNavy(p.px(xx, y2))) edgeBad++;
  assert.equal(edgeBad, 0, '테두리에 딥 네이비 그라데이션이 아닌 픽셀이 있다: ' + edgeBad + 'px');
});

/* ── 2. 앱 아이콘 ───────────────────────────────────────────────────────── */
test('icon-192 / icon-512 — 딥 네이비 글래스 그라데이션(#1E293B→#0B1120) + 유리 광택 림 위에 가운데 HS', () => {
  for (const [name, size] of [['icon-192.png', 192], ['icon-512.png', 512]]) {
    const p = readPng(path.join(ROOT, name));
    assert.equal(p.w, size, name + ' 가로'); assert.equal(p.h, size, name + ' 세로');
    /* 2026-12-12 파트 A: 가이드 §3④ — 배경은 라디얼 그라데이션(중앙 #1E293B → 외곽 #0B1120), 모서리는 불투명 */
    for (const [x, y] of [[0, 0], [size - 1, 0], [0, size - 1], [size - 1, size - 1]]) {
      const c = p.px(x, y);
      assert.equal(c[3], 255, name + ' 모서리가 투명하다(홈 화면에서 검게 보인다)');
      assert.ok(Math.abs(c[0] - 11) <= 12 && Math.abs(c[1] - 17) <= 12 && Math.abs(c[2] - 32) <= 14,
        name + ' 모서리가 외곽 #0B1120 계열이 아니다: ' + c.join(','));
    }
    /* 안쪽(중앙에서 30% 떨어진 곳)은 외곽보다 밝다 — 그라데이션이 실제로 걸려 있다 */
    const inner = p.px(Math.round(size * 0.30), Math.round(size * 0.30));
    const corner = p.px(1, 1);
    assert.ok((inner[0] + inner[1] + inner[2]) > (corner[0] + corner[1] + corner[2]) + 6,
      name + ' 안쪽이 외곽보다 밝지 않다(그라데이션 없음): ' + inner.join(',') + ' vs ' + corner.join(','));
    /* 유리 광택 림: 위쪽 테두리 안쪽 띠(3~9%)에서 가장 밝은 픽셀이 외곽 모서리보다 확실히 밝다 */
    let rimMax = 0, rimAt = -1;
    for (let y2 = Math.round(size * 0.03); y2 <= Math.round(size * 0.09); y2++) {
      const c = p.px(Math.round(size * 0.5), y2);
      const l = c[0] + c[1] + c[2];
      if (l > rimMax) { rimMax = l; rimAt = y2; }
    }
    assert.ok(rimMax > (corner[0] + corner[1] + corner[2]) + 60,
      name + ' 위쪽 유리 광택 림이 없다(y=' + rimAt + ', 합=' + rimMax + ')');
    let bright = 0;
    for (let y = 0; y < size; y += 2) for (let x = 0; x < size; x += 2) {
      const [r, g, b] = p.px(x, y);
      if (r > 200 && g > 200 && b > 200) bright++;            // 흰 H
      if (b > 120 && b - r > 60) bright++;                    // 파란 S
    }
    assert.ok(bright > size * size * 0.05, name + ' 가운데 HS 가 너무 작거나 없다: ' + bright);
  }
});

/* ── 3. 상태줄 배지 ─────────────────────────────────────────────────────── */
test('badge-hs.png — 흰색 실루엣만(상태줄에 네이비 사각형이 찍히지 않게)', () => {
  const p = readPng(path.join(ROOT, 'badge-hs.png'));
  assert.ok(p.w >= 96 && p.w === p.h, 'badge-hs.png 는 96 이상 정사각이어야 한다');
  assert.equal(p.px(0, 0)[3], 0, 'badge 모서리가 투명하지 않다');
  let ink = 0;
  for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
    const [r, g, b, a] = p.px(x, y);
    if (a > 32) { ink++; assert.ok(r === 255 && g === 255 && b === 255, 'badge 에 흰색 아닌 픽셀이 있다: ' + [r, g, b, a]); }
  }
  assert.ok(ink > p.w * p.h * 0.1, 'badge 실루엣이 비었다');
});

/* ── 4. 참조·캐시 꼬리표 ────────────────────────────────────────────────── */
test('빌드 태그가 있고, 헤더·파비콘·애플터치 아이콘이 그 태그를 쓴다', () => {
  assert.ok(BUILD, 'index.html 에 jisu-build meta 가 없다');
  assert.match(html, new RegExp('src="\\./hs-logo\\.png\\?v=' + BUILD + '"'), '상단 바 로고가 새 빌드 꼬리표를 쓰지 않는다');
  assert.match(html, new RegExp('rel="icon"[^>]*href="\\./icon-192\\.png\\?v=' + BUILD + '"'), '파비콘 꼬리표');
  assert.match(html, new RegExp('rel="apple-touch-icon" href="\\./icon-192\\.png\\?v=' + BUILD + '"'), '애플터치 아이콘 꼬리표');
  const gate = fs.readFileSync(path.join(ROOT, 'login-gate.js'), 'utf8');
  const brand = gate.match(/src="\.\/hs-logo-clear\.png\?v=(\d+)"/g) || [];
  assert.equal(brand.length, 2, '로그인 게이트의 로고가 2곳(게이트·상단)이 아니다: ' + brand.length);
  brand.forEach(s => assert.ok(s.includes('v=' + BUILD), '로그인 게이트 로고 꼬리표가 옛 값이다: ' + s));
  assert.equal((gate + html).includes('202612120055'), false, '옛 로고 꼬리표(202612120055)가 남아 있다');
});

test('매니페스트 15종의 아이콘이 모두 새 꼬리표를 쓴다', () => {
  const files = fs.readdirSync(ROOT).filter(f => /\.webmanifest$/.test(f));
  assert.ok(files.length >= 15, '매니페스트가 15개보다 적다: ' + files.length);
  for (const f of files) {
    const t = fs.readFileSync(path.join(ROOT, f), 'utf8');
    assert.match(t, new RegExp('icon-192\\.png\\?v=' + BUILD), f + ' 192 아이콘 꼬리표');
    assert.match(t, new RegExp('icon-512\\.png\\?v=' + BUILD), f + ' 512 아이콘 꼬리표');
  }
});

test('알림은 상태줄 배지만 badge-hs.png 로 — 네이비 아이콘을 상태줄에 쓰지 않는다', () => {
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  assert.match(sw, new RegExp('badge: \'\\./badge-hs\\.png\\?v=' + BUILD + '\''), 'sw.js badge 가 badge-hs.png 가 아니다');
  assert.equal((sw.match(/icon-192\.png/g) || []).length, 0, 'sw.js 가 상태줄에 네이비 아이콘을 쓴다');
  assert.match(html, new RegExp("badge:'\\./badge-hs\\.png\\?v=" + BUILD + "'"), '페이지 알림 badge 꼬리표');
  assert.equal((html.match(/showNotification|new Notification/g) || []).length > 0, true);
  assert.ok(!/showNotification\(title,\{body,icon:/.test(html), '페이지 알림에 icon 이 남아 있다');
});

test('로고 파일이 배포 대상(JISU/)에 있고 4개 모두 읽힌다', () => {
  for (const f of ['hs-logo.png', 'hs-logo-clear.png', 'hs-logo-login.png', 'icon-192.png', 'icon-512.png', 'badge-hs.png']) {
    const st = fs.statSync(path.join(ROOT, f));
    assert.ok(st.size > 2000, f + ' 가 너무 작다: ' + st.size);
  }
});
