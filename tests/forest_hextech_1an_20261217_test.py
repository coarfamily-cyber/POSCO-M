#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""지도 1안(마법공학) 전용 바깥 숲 배경 — 2026-12-17 수뽕 님 지시 검증.

지시
  · "기존 숲 배경을 지도 1안 전용으로 바꿔줘" (새 1안 전체 그림 11656-36dc897366314d0dada7df2816bdc736.jpg)
  · "기존 도로를 지도 스타일로 바꿔줘" — 새 그림 안의 앞쪽 마법공학 도로가 지도 1안 아래 가장자리에서 그대로 이어진다
  · "사이드바 위치 그대로 지도위치도 그대로 에서 이미지만 교체다 배경이랑"
    → 레이아웃(사이드바·#mapStage 좌표·모바일 배치)은 손대지 않고 **배경 이미지만** 1안에서 교체

검사
  ① 새 자산이 있고 WebP · forest-bg.jpg 와 같은 16:10 비율이다
  ② 새 CSS 블록은 1안([data-map-style="1"])에만 걸리고, 배경 그림 말고는 아무것도 바꾸지 않는다
  ③ 2안 규칙(forest-bg.jpg / -rain / -snow / 모바일 forest-side.png)은 글자 그대로 남아 있다
  ④ 레이아웃 규칙(#mapStage 좌표·사이드바)이 그대로다
  ⑤ 지도 전환 버튼이 반대쪽 배경 판을 미리 받는다
  ⑥ 빌드 꼬리표·보호 파일 무변경
"""
import os
import re
import struct
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
INDEX = os.path.join(ROOT, 'JISU', 'index.html')
ASSET = os.path.join(ROOT, 'JISU', 'assets', 'forest-bg-hextech.webp')
BUILD = '202612161040'


def read(path):
    with open(path, encoding='utf-8') as f:
        return f.read()


def webp_size(path):
    with open(path, 'rb') as f:
        data = f.read(64)
    assert data[:4] == b'RIFF' and data[8:12] == b'WEBP', 'WebP 파일이 아니다'
    # VP8X / VP8L / VP8 헤더에서 가로·세로를 읽는다
    chunk = data[12:16]
    if chunk == b'VP8X':
        w = 1 + int.from_bytes(data[24:27], 'little')
        h = 1 + int.from_bytes(data[27:30], 'little')
        return w, h
    if chunk == b'VP8 ':
        w = int.from_bytes(data[26:28], 'little') & 0x3FFF
        h = int.from_bytes(data[28:30], 'little') & 0x3FFF
        return w, h
    if chunk == b'VP8L':
        b = int.from_bytes(data[21:25], 'little')
        return (b & 0x3FFF) + 1, ((b >> 14) & 0x3FFF) + 1
    raise AssertionError('알 수 없는 WebP 청크: %r' % chunk)


class ForestHextech1An(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.html = read(INDEX)

    # ① 새 자산
    def test_01_asset_is_16x10_webp(self):
        self.assertTrue(os.path.exists(ASSET), 'JISU/assets/forest-bg-hextech.webp 가 없다')
        w, h = webp_size(ASSET)
        self.assertEqual((w, h), (1920, 1200), '배경 비율이 forest-bg.jpg(1440×900)와 같은 16:10 이 아니다')
        self.assertAlmostEqual(w / h, 1440 / 900, places=6)
        self.assertLess(os.path.getsize(ASSET), 900 * 1024, '배경 파일이 너무 크다')

    # ② 새 CSS 블록은 1안 전용 · 배경 그림만
    def test_02_block_is_1an_only_and_background_only(self):
        m = re.search(r'<style id="forest-hextech-1an-css">(.*?)</style>', self.html, re.S)
        self.assertIsNotNone(m, 'forest-hextech-1an-css 스타일 블록이 없다')
        block = m.group(1)
        # 규칙(선택자 { 선언 })을 하나씩 본다
        rules = re.findall(r'([^{}]+)\{([^{}]*)\}', block)
        self.assertGreaterEqual(len(rules), 4, '규칙이 너무 적다: %d' % len(rules))
        for sel, body in rules:
            sel = sel.strip()
            if not sel or sel.startswith('/*'):
                continue
            self.assertIn('[data-map-style="1"]', sel,
                          '1안 전용이 아닌 선택자가 있다: %s' % sel[:80])
            for decl in body.split(';'):
                decl = decl.strip()
                if not decl:
                    continue
                prop = decl.split(':', 1)[0].strip()
                self.assertIn(prop, ('background-image', 'filter'),
                              '배경 그림 말고 다른 속성을 바꾼다: %s {%s}' % (sel[:60], decl[:60]))
        # 배경은 새 자산을 가리킨다
        self.assertIn("url('./assets/forest-bg-hextech.webp?v=%s')" % BUILD, block)

    # ③ 2안 규칙 그대로
    def test_03_2an_rules_untouched(self):
        self.assertIn("background:var(--nv-forest) url('./assets/forest-bg.jpg?v=%s') "
                      "center center / cover no-repeat fixed !important;" % BUILD, self.html,
                      '2안 기본 숲 판이 바뀌었다')
        self.assertIn("background-image:url('./assets/forest-bg-rain.jpg?v=%s') !important;" % BUILD, self.html)
        self.assertIn("background-image:url('./assets/forest-bg-snow.jpg?v=%s') !important;" % BUILD, self.html)
        self.assertIn("background:var(--nv-forest) url('./assets/forest-side.png') "
                      "center top / cover no-repeat fixed !important;", self.html,
                      '폰(2안)의 세로 숲 띠가 바뀌었다')

    # ④ 레이아웃(지도 자리·사이드바) 그대로
    def test_04_layout_untouched(self):
        self.assertIn("left:calc(min(100vw * 320 / 1440, 50vw - 100vh * 400 / 900)) !important;", self.html)
        self.assertIn("top:calc(min(50vh - 100vw * 313 / 1440, 100vh * 137 / 900)) !important;", self.html)
        self.assertIn("width:calc(max(100vw * 1120 / 1440, 100vh * 1120 / 900)) !important;", self.html)
        self.assertIn("height:calc(max(100vw * 625 / 1440, 100vh * 625 / 900)) !important;", self.html)
        self.assertIn("aside#cmdSide.cmd-side{", self.html)
        # 새 블록이 좌표·크기를 만지지 않았는지(선언만 본다 — @media 조건의 min-width 는 레이아웃 속성이 아니다)
        m = re.search(r'<style id="forest-hextech-1an-css">(.*?)</style>', self.html, re.S)
        block = re.sub(r'@media[^{]*\{', '{', m.group(1))       # 미디어 조건을 벗겨낸다
        for _sel, body in re.findall(r'([^{}]+)\{([^{}]*)\}', block):
            for decl in body.split(';'):
                decl = decl.strip()
                if not decl:
                    continue
                prop = decl.split(':', 1)[0].strip()
                self.assertIn(prop, ('background-image', 'filter'),
                              '레이아웃을 바꾸는 선언이 들어갔다: %s' % decl[:60])

    # ⑤ 전환 버튼이 반대편 배경을 미리 받는다
    def test_05_preload_other_background(self):
        self.assertIn("var BG_OTHER={ '1':'./assets/forest-bg.jpg?v=%s'," % BUILD, self.html)
        self.assertIn("'2':'./assets/forest-bg-hextech.webp?v=%s' };" % BUILD, self.html)
        self.assertIn('preloadOtherBg(mode);', self.html)

    # ⑥ 빌드 꼬리표·보호 파일
    def test_06_build_tag_and_protected_files(self):
        self.assertIn('<meta name="jisu-build" content="%s">' % BUILD, self.html,
                      '빌드 꼬리표가 바뀌었다(캐시 무효화 규칙과 테스트가 함께 맞물려 있다)')
        # 보호 파일은 이 작업에서 건드리지 않는다(내용이 아니라 존재·크기만 확인)
        for rel in ('database.rules.json', 'api/push.js', 'api/session.js',
                    'JISU/auth.js', 'JISU/login-gate.js', 'JISU/warehouse-3d.html'):
            p = os.path.join(ROOT, rel)
            self.assertTrue(os.path.exists(p), '보호 파일이 사라졌다: %s' % rel)
            self.assertGreater(os.path.getsize(p), 200, '보호 파일이 비었다: %s' % rel)


if __name__ == '__main__':
    unittest.main(verbosity=2)
