// 실행: node --test tests/hs-logo-20261212.test.js
// 2026-12-12 수뽕 님 지시 — 새 HS 털실 로고 사진(2048×2048 흰 배경)을 "로고 모두 이걸로 교체해줘".
//   · 2026-12-13 수뽕 님 "흰색테두리 빼고 이걸로해" — 남색 털실 둥근 사각형 바깥의 흰 배경만 투명으로.
//     JISU/hs-logo.png · icon-192/512.png · apple-touch-icon.png = 같은 털실 HS(투명 PNG), 흰 H 는 그대로.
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

/* ── 1·2. 2026-12-13 수뽕 님 지시 — 흰색 배경/테두리 빼고 털실 아이콘으로 ──────────────
   "흰색테두리 빼고 이걸로해" · "흰색배경빼고" · "사각형도 털실이야 사각형까지 나오게"
   · hs-logo.png(상단 바) = 남색 털실 둥근 사각형 판 위 HS — 그대로
   · 2026-12-18 수뽕 님 지시 — PWA 시작 화면 오프화이트:
     icon-192/512.png = 투명 배경(RGBA) 중앙 HS(아이콘 폭의 약 60%), 네모 판 없음
     apple-touch-icon.png = iOS 규격 #f6f5f2 불투명 배경 중앙 HS(아이콘 폭의 약 62%)
     매니페스트 background_color = #f6f5f2 (15개) */
const TRANSPARENT_ICONS = [['icon-512.png', 512], ['icon-192.png', 192]];
const OFFWHITE = [246, 245, 242];   // #f6f5f2

function stats(p) {
  let transp = 0, whiteInk = 0, blue = 0, lightEdge = 0, edge = 0;
  for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
    const [r, g, b, a] = p.px(x, y);
    if (a < 8) transp++;
    if (a > 240 && r > 200 && g > 200 && b > 200) whiteInk++;
    if (a > 200 && b > 120 && b - r > 60) blue++;
    if (a > 20 && a < 200) { edge++; if ((r + g + b) / 3 > 150) lightEdge++; }
  }
  const n = p.w * p.h;
  return { transp: transp / n, whiteInk: whiteInk / n, blue: blue / n, lightShare: edge ? lightEdge / edge : 0 };
}

/* 알파가 있는(>20) 픽셀의 경계 상자 — HS 누끼(공백 텍스처 포함) */
function alphaBox(p, limit) {
  let x0 = p.w, y0 = p.h, x1 = -1, y1 = -1;
  for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
    const [r, g, b, a] = p.px(x, y);
    const ink = limit ? a > 20 && (Math.abs(r - OFFWHITE[0]) + Math.abs(g - OFFWHITE[1]) + Math.abs(b - OFFWHITE[2])) > 18 : a > 20;
    if (ink) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  return { x0, y0, x1, y1, w: x1 - x0 + 1, h: y1 - y0 + 1, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
}

test('hs-logo.png — 상단 바용 남색 털실 판 그대로(바깥 흰 배경만 투명, 흰 H·파란 S 그대로)', () => {
  const size = 384;
  const p = readPng(path.join(ROOT, 'hs-logo.png'));
  assert.equal(p.w, size, 'hs-logo.png 가로'); assert.equal(p.h, size, 'hs-logo.png 세로');
  for (const [x, y] of [[0, 0], [size - 1, 0], [0, size - 1], [size - 1, size - 1]]) {
    assert.equal(p.px(x, y)[3], 0, 'hs-logo.png 모서리가 투명하지 않다');
  }
  const st = stats(p);
  assert.ok(st.transp > 0.08 && st.transp < 0.35, 'hs-logo.png 투명 여백 비율이 이상하다: ' + st.transp.toFixed(3));
  assert.ok(st.whiteInk > 0.02, 'hs-logo.png 흰 H 가 사라졌다: ' + st.whiteInk.toFixed(3));
  assert.ok(st.blue > 0.03, 'hs-logo.png 파란 S 가 사라졌다: ' + st.blue.toFixed(3));
  assert.ok(st.lightShare < 0.25, 'hs-logo.png 가장자리에 흰 기운 픽셀이 많다: ' + st.lightShare.toFixed(3));
  assert.equal(p.px(Math.round(size * 0.5), Math.round(size * 0.82))[3], 255, 'hs-logo.png 털실 판 가운데가 비어 있다');
});

test('icon-192 / icon-512 — 투명 배경 중앙 HS 누끼(폭의 약 60%), 네모 배경·판 없음', () => {
  for (const [name, size] of TRANSPARENT_ICONS) {
    const p = readPng(path.join(ROOT, name));
    assert.equal(p.w, size, name + ' 가로'); assert.equal(p.h, size, name + ' 세로');
    for (const [x, y] of [[0, 0], [size - 1, 0], [0, size - 1], [size - 1, size - 1]]) {
      assert.equal(p.px(x, y)[3], 0, name + ' 모서리가 투명하지 않다(네모 배경이 남았다)');
    }
    const st = stats(p);
    assert.ok(st.transp > 0.55 && st.transp < 0.90, name + ' 투명 여백 비율이 이상하다: ' + st.transp.toFixed(3));
    assert.ok(st.whiteInk > 0.02, name + ' 흰 H 가 사라졌다: ' + st.whiteInk.toFixed(3));
    assert.ok(st.blue > 0.03, name + ' 파란 S 가 사라졌다: ' + st.blue.toFixed(3));
    const box = alphaBox(p, false);
    const wRatio = box.w / size;
    assert.ok(wRatio > 0.56 && wRatio < 0.64, name + ' HS 폭이 아이콘의 약 60% 가 아니다: ' + wRatio.toFixed(3));
    assert.ok(Math.abs(box.cx - (size - 1) / 2) <= 2, name + ' HS 가 가로 가운데가 아니다: ' + box.cx);
    assert.ok(Math.abs(box.cy - (size - 1) / 2) <= 2, name + ' HS 가 세로 가운데가 아니다: ' + box.cy);
  }
});

test('apple-touch-icon — iOS 규격 #f6f5f2 불투명 배경 중앙 HS 누끼(폭의 약 62%)', () => {
  const size = 180;
  const p = readPng(path.join(ROOT, 'apple-touch-icon.png'));
  assert.equal(p.w, size, 'apple-touch-icon 가로'); assert.equal(p.h, size, 'apple-touch-icon 세로');
  /* iOS 는 투명 픽셀을 검정으로 칠하므로 전체 불투명 + 모서리 #f6f5f2 */
  for (const [x, y] of [[0, 0], [size - 1, 0], [0, size - 1], [size - 1, size - 1], [size / 2, 2]]) {
    const [r, g, b, a] = p.px(x, y);
    assert.equal(a, 255, 'apple-touch-icon 에 투명 픽셀이 있다: ' + [r, g, b, a]);
    assert.deepEqual([r, g, b], OFFWHITE, 'apple-touch-icon 배경이 #f6f5f2 가 아니다: ' + [r, g, b]);
  }
  const st = stats(p);
  assert.ok(st.transp === 0, 'apple-touch-icon 에 투명 픽셀이 있다: ' + st.transp.toFixed(3));
  assert.ok(st.blue > 0.03, 'apple-touch-icon 파란 S 가 사라졌다: ' + st.blue.toFixed(3));
  const box = alphaBox(p, true);
  const wRatio = box.w / size;
  assert.ok(wRatio > 0.58 && wRatio < 0.66, 'apple-touch-icon HS 폭이 아이콘의 약 62% 가 아니다: ' + wRatio.toFixed(3));
  assert.ok(Math.abs(box.cx - (size - 1) / 2) <= 2, 'apple-touch-icon HS 가 가로 가운데가 아니다: ' + box.cx);
  assert.ok(Math.abs(box.cy - (size - 1) / 2) <= 2, 'apple-touch-icon HS 가 세로 가운데가 아니다: ' + box.cy);
});

test('매니페스트 아이콘 배경색 — 오프화이트(#f6f5f2) 15개 통일', () => {
  const files = fs.readdirSync(ROOT).filter(f => /\.webmanifest$/.test(f));
  assert.ok(files.length >= 15, '매니페스트가 15개보다 적다: ' + files.length);
  for (const f of files) {
    const t = fs.readFileSync(path.join(ROOT, f), 'utf8');
    const m = t.match(/"background_color":\s*"([^"]+)"/);
    assert.ok(m, f + ' 에 background_color 가 없다');
    assert.equal(m[1].toLowerCase(), '#f6f5f2', f + ' background_color 가 오프화이트가 아니다: ' + m[1]);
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
  assert.match(html, new RegExp('rel="apple-touch-icon" href="\\./apple-touch-icon\\.png\\?v=' + BUILD + '"'), '애플터치 아이콘 꼬리표');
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
  /* 2026-12-14 — 쓰지 않는 hs-logo-login.png(288KB) 삭제: 화면·매니페스트·sw 어디서도 참조하지 않는다 */
  for (const f of ['hs-logo.png', 'hs-logo-clear.png', 'icon-192.png', 'icon-512.png', 'badge-hs.png']) {
    const st = fs.statSync(path.join(ROOT, f));
    assert.ok(st.size > 2000, f + ' 가 너무 작다: ' + st.size);
  }
});
