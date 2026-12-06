# 실행: python3 tests/mascot_angry_steam_test.py
# 2026-12-06 회귀: 화난 지수 캐릭터의 김 구름이 '캐릭터에서 바깥으로'만 뻗는다.
#   · 직전 수정(b78e5c2)은 좌우 34px 을 거울 확장(mirror pad)으로 채워, 캔버스 경계에 비친
#     김 구름이 캐릭터 쪽으로 마주 들어오는 것처럼 보였다(수뽕 님 #39837
#     "테두리 끝에서 케릭터쪽으로 김이 나오는거 같은데 케릭터에서 나오는것만").
#   · 수정 후: 경계 열의 세로 알파 분포만 이어받아 바깥으로 좁아지는 둥근 캡(K=16px)으로 마무리.
#     캔버스 가장자리 16px 는 완전 투명 → 스프라이트 테두리에서 김이 시작될 수 없다.
#   · 아래 세 가지를 60프레임 전부에서 확인한다.
#       ① 프레임 수·크기(60, 373×220) 유지
#       ② 바깥 16px 알파 ≈ 0 (테두리에 김이 닿지 않음)
#       ③ 패딩의 알파가 바깥으로 갈수록 줄기만 한다(안쪽으로 되돌아오는 구름 0)
import os
import unittest

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ASSET = os.path.join(HERE, '..', 'JISU', 'assets', 'mascot-angry.webp')
PT = 5           # 상단 투명 패딩
PL = 34          # 좌우 투명 패딩
OUTER = 16       # 좌우 바깥에서 완전히 비어 있어야 하는 폭
EDGE_MAX = 8     # 바깥 16px 알파 허용치(WebP 손실 압축 잔여)
STEP_MAX = 12    # 바깥쪽으로 한 픽셀당 알파가 '늘어나는' 허용치(반사 구름이면 90+)


class AngrySteam(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.im = Image.open(ASSET)
        cls.frames = []
        for i in range(cls.im.n_frames):
            cls.im.seek(i)
            cls.frames.append(np.array(cls.im.convert('RGBA'))[..., 3].astype(np.int32))
        cls.alpha_max = max(int(a.max()) for a in cls.frames)

    def test_frames_and_size(self):
        self.assertEqual(self.im.n_frames, 60, '애니메이션 프레임 수가 달라졌다')
        self.assertEqual(self.im.size, (373, 220), '캔버스 크기(373×220)가 달라졌다')
        self.assertGreater(self.alpha_max, 200, '캐릭터가 사라졌다')

    def test_sprite_border_is_empty(self):
        for i, a in enumerate(self.frames):
            worst = max(int(a[:, :OUTER].max()), int(a[:, -OUTER:].max()),
                        int(a[:PT].max()))
            self.assertLessEqual(worst, EDGE_MAX,
                                 '프레임 %d: 캔버스 테두리에 김(알파)이 남아 있다 — 최대 %d' % (i, worst))

    def test_steam_only_flows_outward(self):
        peak = 0
        for i, a in enumerate(self.frames):
            body = a[PT:PT + 215]
            for side in ('L', 'R'):
                if side == 'L':
                    band = body[:, PL - OUTER:PL]
                else:
                    band = body[:, PL + 305:PL + 305 + OUTER]
                if side == 'R':
                    band = band[:, ::-1]
                peak = max(peak, int(band.max()))
                # 바깥 방향 = 열 인덱스가 왼쪽으로 갈수록 커짐
                outward = np.diff(band[:, ::-1], axis=1)
                worst = int(outward.max())
                self.assertLessEqual(worst, STEP_MAX,
                                     '프레임 %d %s: 바깥에서 안으로 알파가 튀어오른다(반사 구름) — %d'
                                     % (i, side, worst))
        self.assertGreaterEqual(peak, 60,
                                '김이 경계에서 그냥 잘려 있다 — 패딩 쪽에 이어지는 김이 없다')


if __name__ == '__main__':
    unittest.main(verbosity=2)
