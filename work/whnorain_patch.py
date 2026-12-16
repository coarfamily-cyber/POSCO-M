# -*- coding: utf-8 -*-
"""창고 실내 비·날씨 효과 제거 (2026-12-16 수뽕 님 "창고에 비는 왜오는거야 없애")

JISU/warehouse-3d.html — 비·눈 캔버스(.weather-fx)·대기 비네팅(.atmo-overlay)·번개(.lightning-flash)·
비 오는 날 조명(.rain-tint-overlay / .rain-lighting-overlay)·data-weather 필터·met.no 날씨 조회·
부모 날씨 브리지를 전부 걷어낸다. 64칸·구역·편집·저장·동기화는 그대로.
JISU/index.html — 창고 iframe 캐시 꼬리표만 올리고 날씨 전달(weatherNow·WEATHER 메시지·관찰자)을 걷어낸다.
"""
import io
import re

ROOT = '/workspace/repos/POSCO-M'
WH = ROOT + '/JISU/warehouse-3d.html'
IDX = ROOT + '/JISU/index.html'


def read(p):
    with io.open(p, encoding='utf-8') as f:
        return f.read()


def write(p, s):
    with io.open(p, 'w', encoding='utf-8', newline='') as f:
        f.write(s)


def cut(src, start, end, repl=''):
    """start 부터 end 직전까지를 repl 로 바꾼다(앵커가 정확히 1회씩 있어야 한다)."""
    assert src.count(start) == 1, 'start 앵커가 %d회: %r' % (src.count(start), start[:80])
    i = src.index(start)
    j = src.index(end, i + len(start))
    assert src.count(end) >= 1
    return src[:i] + repl + src[j:]


def sub(src, old, new):
    assert src.count(old) == 1, 'old 앵커가 %d회: %r' % (src.count(old), old[:100])
    return src.replace(old, new)


# ───────────────────────────── warehouse-3d.html ─────────────────────────────
wh = read(WH)
orig_len = len(wh)

# 1) 머리말 주석 — 실내 창고라 비·눈을 쓰지 않는다는 사실을 남긴다
wh = sub(
    wh,
    "  · 기본 적재표(SEED·SEED_REV)·migrateSeed·사진 800px JPEG 압축·키오스크(?kiosk=1) 읽기 전용·\n"
    "    칸별 편집 패널·목록·도구·JSON 내보내기/불러오기/초기화는 그대로 보존했다.\n",
    "  · 기본 적재표(SEED·SEED_REV)·migrateSeed·사진 800px JPEG 압축·키오스크(?kiosk=1) 읽기 전용·\n"
    "    칸별 편집 패널·목록·도구·JSON 내보내기/불러오기/초기화는 그대로 보존했다.\n"
    "  · 2026-12-16 저녁 사용자 지시 \"창고에 비는 왜오는거야 없애\" — 창고는 실내라서 비·눈을 뿌리지\n"
    "    않는다. 지도 위 날씨 레이어(대기 비네팅·비 오는 날 조명·빗줄기/눈 캔버스·번개)·날씨 필터·\n"
    "    met.no 실시간 날씨 조회·부모 지도 날씨 브리지(JISU_WAREHOUSE_3D_WEATHER)를 모두 걷어냈다.\n"
    "    지도는 사진 한 장 + 64칸 오버레이로만 그린다(밝은 실내 그대로).\n",
)

# 2) CSS — 날씨 레이어 블록 통째로 제거
wh = cut(
    wh,
    '  /* ── 비·눈 날씨 레이어',
    '  #mapBadges{',
    '  /* ── 실내 창고 — 지도 사진(z1) 위에 64칸·구역 오버레이(z20~)와 배지(z22)만 얹는다 ──────\n'
    '     · 창고는 실내라서 비·눈·번개·날씨 필터를 쓰지 않는다(2026-12-16 사용자 지시로 전부 제거).\n'
    '     · 오버레이는 모두 pointer-events:none — 칸 클릭을 가로막지 않는다. */\n\n',
)
# mapImg 의 날씨용 filter 전환도 없앤다
wh = sub(
    wh,
    "  #mapImg{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block;\n"
    "    user-select:none;-webkit-user-select:none;-webkit-user-drag:none;pointer-events:none;z-index:1;\n"
    "    transition:filter .6s ease;}",
    "  #mapImg{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block;\n"
    "    user-select:none;-webkit-user-select:none;-webkit-user-drag:none;pointer-events:none;z-index:1;}",
)

# 3) HTML — 지도 위 날씨 DOM(비네팅·조명·번개·캔버스) 제거
wh = cut(
    wh,
    '          <!-- 비·눈 대기 비네팅 (z2) -->',
    '          <div id="mapBadges"></div>',
    '          <!-- 실내 창고라 날씨 레이어(비·눈·번개)를 두지 않는다 — 사진 + 64칸 오버레이만 -->\n',
)
wh = sub(wh, '<section id="stage" data-view="all" data-weather="clear">',
         '<section id="stage" data-view="all">')

# 4) JS — 3.5) 날씨 엔진 블록 통째로 제거
wh = re.sub(
    r"  /\* ═+\n     3\.5\) 비·눈 날씨 효과.*?\n  function fitMap\(\) \{",
    "  function fitMap() {",
    wh,
    count=1,
    flags=re.S,
)

# 5) setView — 지도가 보일 때/숨길 때의 캔버스 처리 제거
wh = sub(
    wh,
    "    if (v === 'all') {\n      wxSize();\n      if (WEATHER !== 'clear' && !wxReduce) wxStart();\n      fitMap();",
    "    if (v === 'all') {\n      fitMap();",
)
wh = sub(
    wh,
    "    } else {\n      wxStop();                       /* 지도가 숨겨진 동안은 빗줄기 캔버스를 멈춘다(CPU 0) */\n      var zw = $('zoomWrap');",
    "    } else {\n      var zw = $('zoomWrap');",
)

# 6) 부모 브리지 — INIT 의 날씨 인자·WEATHER 메시지 제거
wh = sub(wh, "      if (d.weather) applyWeather(d.weather);\n", '')
wh = cut(
    wh,
    "    } else if (d.type === 'JISU_WAREHOUSE_3D_WEATHER') {",
    "    } else if (d.type === 'JISU_WAREHOUSE_3D_SYNC') {",
    "    } else if (d.type === 'JISU_WAREHOUSE_3D_SYNC') {",
)

# 7) 시작 — 날씨 초기화(주소 ?weather=·저장값·met.no 조회) 제거
wh = cut(
    wh,
    '  /* 날씨 — 주소 ?weather= 고정값(확인용) → 저장값 → 맑음. 부모가 있으면 INIT/WEATHER 가 덮어쓴다. */',
    '  markReadonly();\n  setSyncChip(READONLY',
    '  /* 창고는 실내 — 날씨 조회·비/눈 효과 없음(2026-12-16 제거). 지도는 항상 맑은 실내 그대로. */\n',
)

# 8) 리사이즈·ResizeObserver — 캔버스 크기 갱신 제거
wh = sub(
    wh,
    "  window.addEventListener('resize', function () { hideTip(); if (state.view === 'all') fitMap(); wxSize(); });",
    "  window.addEventListener('resize', function () { hideTip(); if (state.view === 'all') fitMap(); });",
)
wh = sub(
    wh,
    "      var ro = new ResizeObserver(function () { if (state.view === 'all') fitMap(); wxSize(); });",
    "      var ro = new ResizeObserver(function () { if (state.view === 'all') fitMap(); });",
)

# 9) 점검용 핸들 — weather() 제거
wh = sub(wh, "    mapGeo: function () { return MAP_GEO; },\n    weather: weatherNow,\n",
         "    mapGeo: function () { return MAP_GEO; },\n")

assert 'wxDrawRain' not in wh and 'applyWeather' not in wh
for bad in ('weather-fx', 'atmo-overlay', 'lightning-flash', 'rain-tint-overlay',
            'rain-lighting-overlay', 'whWx', 'whFlash', 'whAtmo', 'whRainTint',
            'whRainLight', 'data-weather', 'api.met.no', 'WXP', 'wxSize', 'rl-lamp'):
    assert bad not in wh, '남은 잔재: ' + bad
write(WH, wh)

# ───────────────────────────── JISU/index.html ─────────────────────────────
idx = read(IDX)
idx = sub(idx, "return './warehouse-3d.html?v=202612161845'", "return './warehouse-3d.html?v=202612161930'")
idx = cut(
    idx,
    "  /* 지도(#mapStage)의 지금 날씨(clear|rain|snow) — 창고 지도도 메인 지도와 같은 비·눈 연출을 쓴다 */",
    '  function isOpen() { return !modal.hasAttribute(\'hidden\'); }',
    '',
)
idx = sub(idx, "readonly: kiosk(), weather: weatherNow() });", "readonly: kiosk() });")
idx = cut(
    idx,
    '  /* 메인 지도의 날씨가 바뀌면(비↔맑음·눈) 창고 지도에도 바로 알린다 — 열려 있을 때만 */',
    "  window.addEventListener('keydown', function (e) {\n    if (e.key === 'Escape' && isOpen()) close();\n  }, true);",
    '',
)
assert 'weatherNow' not in idx and 'JISU_WAREHOUSE_3D_WEATHER' not in idx
write(IDX, idx)

print('warehouse-3d.html: %d → %d bytes' % (orig_len, len(wh)))
print('index.html: %d bytes' % len(idx))
