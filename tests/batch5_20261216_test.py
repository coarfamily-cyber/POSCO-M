# -*- coding: utf-8 -*-
"""POSCO-M 2026-12-16 — 일괄등록 개선 5건(패치 zip 202612161910) 정적·quickjs 검사.

수뽕 님이 승인한 5건만 `JISU/index.html` 에 반영됐는지, zip 이 함께 들고 온
창고 날씨 브리지·404 데드 모델·옛 창고 캐시 꼬리표가 **들어오지 않았는지**를 본다.
실제 파서 동작(브라우저 실측)은 `work/batch5_qa.py`(격리 Chromium, 58검사)가 맡는다.

실행: python3 -m unicest tests.batch5_20261216_test -v
      (아래 quickjs 평가 포함)
"""
import hashlib
import io
import os
import re
import subprocess
import sys
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
JISU = os.path.join(ROOT, 'JISU')
INDEX = io.open(os.path.join(JISU, 'index.html'), encoding='utf-8').read()
BASE_COMMIT = 'f173217'   # 이번 작업의 기준 origin/main

# warehouse-3d.html 은 2026-12-16 밤 '구역 정면 입면도' 개편으로 바뀐다(창고 전용 테스트가 지킨다)
# 2026-12-18 '지수 로그인 V2' 지시가 login-gate.js 를 바꾼다(로그인 전용 검사가 지킨다). 목록에서 뺀다.
PROTECTED = ['auth.js', 'signup.html',
             'admin.html', 'database.rules.json']


def quickjs(expr):
    import quickjs
    c = quickjs.Context()
    return c.eval(expr)


class Batch5(unittest.TestCase):
    maxDiff = None

    # ── 건 1: 없는 월 슬래시 날짜 → 오늘 날짜 복구 ─────────────────────────────
    def test_01_bad_month_slash_date(self):
        """① 슬래시 구분자를 잡고(sep), 월 0·13~31 은 경고 후 본문만 오늘로 넘긴다."""
        self.assertEqual(1, INDEX.count("const mo=parseInt(m[1],10), sep=m[2], da=parseInt(m[3],10), rest=(m[4]||'')+(m[5]||'');"),
                         '슬래시 구분자(sep) 캡처가 없다')
        # 2026-12-18 1905 패치 — 슬래시 날짜 가드를 일 단위(da<1 || da>45)까지 보강
        self.assertEqual(1, INDEX.count("if(sep!=='/' || mo>31 || da<1 || da>45) return null;"),
                         '슬래시·월>31·일 범위 가드가 없다')
        self.assertEqual(1, INDEX.count("m=s.match(/^(\\d{1,2})\\s*([\\/.\\-])\\s*(\\d{1,2})(?![0-9])(\\s*)"), 
                         '구분자를 캡처하는 날짜 정규식이 없다')
        # quickjs 로 실제 정규식·가드를 그대로 평가 (index.html 에서 떼어 낸다)
        js = r"""
function loose(line){
  const s = line;
  const m = s.match(/^(\d{1,2})\s*([\/.-])\s*(\d{1,2})(?![0-9])(\s*)(?:[\(\uFF08]\s*[월화수목금토일](?:요일)?\s*[\)\uFF09])?(.*)$/);
  if(!m) return 'null';
  const mo=parseInt(m[1],10), sep=m[2], da=parseInt(m[3],10), rest=(m[4]||'')+(m[5]||'');
  if(rest && !/^[\s:：|\-]/.test(rest) && !/^일/.test(rest)) return 'null';
  if(/^(?:호기|라인|동|톤|TON|KG|EA|개|대|박스|백|BAG|PLT|P|SET|차|회|층|조|반|번)/i.test(rest.trim())) return 'null';
  if(mo<1||mo>12){
    if(sep!=='/' || mo>31 || da<1 || da>45) return 'null';
    return 'bad:'+mo+'/'+da+':'+rest.replace(/^일\.?/,'').replace(/^[\s:：|\-]+/,'').trim();
  }
  return 'ok:'+mo+'/'+da;
}
var out={};
['13/45 입고 20톤','0/5 피치 5톤','1/2호기 20톤','13.45 입고 20톤','12/9 입고 20톤'].forEach(function(t){ out[t]=loose(t); });
JSON.stringify(out);
"""
        got = quickjs(js)
        self.assertIn('"13/45 입고 20톤":"bad:13/45:입고 20톤"', got, got)
        self.assertIn('"0/5 피치 5톤":"bad:0/5:피치 5톤"', got, got)
        self.assertIn('"1/2호기 20톤":"null"', got, got)
        self.assertIn('"13.45 입고 20톤":"null"', got, got)
        self.assertIn('"12/9 입고 20톤":"ok:12/9"', got, got)
        # 경고 문구는 기존 '없는 날짜' 경로를 그대로 쓴다
        self.assertEqual(1, INDEX.count("batchWarnings.push('없는 날짜 '"),
                         "없는 날짜 경로가 없거나 늘었다")

    # ── 건 2: 카톡 복붙 잡음 필터 ──────────────────────────────────────────────
    def test_02_kakao_noise(self):
        """② 사진·동영상·이모티콘·삭제된 메시지 등 시스템 안내 줄은 카드가 아니다."""
        anchor = ("/^(?:사진|동영상|이모티콘|음성메시지|보이스톡|페이스톡|라이브톡|파일|지도|연락처|샵검색|"
                  "카카오톡\\s*프로필|삭제된\\s*메시지(?:입니다)?|메시지가\\s*삭제되었습니다)[.!~]*$/")
        self.assertEqual(1, INDEX.count(anchor), '카톡 잡음 필터 규칙이 없다/중복이다')
        i = INDEX.index(anchor)
        self.assertLess(INDEX.index('const ignoreRes=['), i, '필터가 ignoreRes 밖에 있다')
        self.assertLess(i, INDEX.index('];\n      /* 비입고·비출고 안내 줄'), '필터가 ignoreRes 배열 밖에 있다')
        got = quickjs(r"""
var re=/^(?:사진|동영상|이모티콘|음성메시지|보이스톡|페이스톡|라이브톡|파일|지도|연락처|샵검색|카카오톡\s*프로필|삭제된\s*메시지(?:입니다)?|메시지가\s*삭제되었습니다)[.!~]*$/;
JSON.stringify(['사진','동영상','이모티콘','삭제된 메시지입니다','메시지가 삭제되었습니다','입고 20톤','사진 20톤']
  .map(function(t){ return [t, re.test(t)]; }));
""")
        for word in ('사진', '동영상', '이모티콘', '삭제된 메시지입니다', '메시지가 삭제되었습니다'):
            self.assertIn('["%s",true]' % word, got, got)
        self.assertIn('["입고 20톤",false]', got, got)
        self.assertIn('["사진 20톤",false]', got, got)

    # ── 건 3: '2공장' 접두사 제거 ──────────────────────────────────────────────
    def test_03_factory_prefix(self):
        """③ '2공장 출고 L1 25톤'·'세종2공장 입고 SH 10톤' 접두사를 걷어 낸다."""
        anchor = ("t=t.replace(/^(?:세종\\s*(?:음극재\\s*)?)?2\\s*공장\\s*[:：\\/\\-]?\\s+(?=(?:[\\[\\(【]?\\s*)?"
                  "(?:입고|출고|출하|패키징|포장|피치|환경|생산|창고|공지|특이사항|긴급))/,'');")
        self.assertEqual(1, INDEX.count(anchor), "'2공장' 접두사 규칙이 없다/중복이다")
        i = INDEX.index(anchor)
        self.assertLess(INDEX.index('function normalizeLeadDecor(raw){'), i, 'normalizeLeadDecor 밖이다')
        self.assertLess(i, INDEX.index("t=t.replace(/^(오전|오후)(?=(?:입고|출고|출하|패키징|포장|피치|환경|생산|창고|공지|특이사항))/,'$1 ');"))
        got = quickjs(r"""
var re=/^(?:세종\s*(?:음극재\s*)?)?2\s*공장\s*[:：\/-]?\s+(?=(?:[\[\(【]?\s*)?(?:입고|출고|출하|패키징|포장|피치|환경|생산|창고|공지|특이사항|긴급))/;
JSON.stringify(['2공장 출고 L1 25톤','세종2공장 입고 SH 10톤','세종 음극재 2공장 포장 5LOT','2공장 점검 1대','2공장 3동 이동']
  .map(function(t){ return [t, t.replace(re,'')]; }));
""")
        self.assertIn('["2공장 출고 L1 25톤","출고 L1 25톤"]', got, got)
        self.assertIn('["세종2공장 입고 SH 10톤","입고 SH 10톤"]', got, got)
        self.assertIn('["세종 음극재 2공장 포장 5LOT","포장 5LOT"]', got, got)
        # 구역 낱말이 뒤따르지 않으면 건드리지 않는다(일반 문장 보호)
        self.assertIn('["2공장 점검 1대","2공장 점검 1대"]', got, got)

    # ── 건 4: ※ 공지·긴급·특이사항은 실제 등록 항목 ────────────────────────────
    def test_04_star_notice_alive(self):
        """④ '※ 공지/긴급/특이사항' 줄은 기호만 떼고 등록하고, 확인 메모만 경고로 남긴다."""
        anchor = r"if(/^(?:[\[\(【]?\s*(?:공지(?:사항)?|긴급|특이\s*사항)\s*[\]\)】]?)(?:[\s:：\/\-]|$)/.test(note)){ line=note; }"
        self.assertEqual(1, INDEX.count(anchor), '※ 공지/긴급/특이사항 살리기 규칙이 없다')
        i = INDEX.index(anchor)
        self.assertLess(INDEX.index("if(/^[※＊]\\s*/.test(line)){"), i, '※ 처리 블록 안이 아니다')
        self.assertLess(i, INDEX.index("else { if(note) batchWarnings.push"), 'else(경고) 갈래 앞이 아니다')
        got = quickjs(r"""
var re=/^(?:[\[\(【]?\s*(?:공지(?:사항)?|긴급|특이\s*사항)\s*[\]\)】]?)(?:[\s:：\/\-]|$)/;
JSON.stringify(['공지 전체 안전 점검 안내','[긴급] 1동 프레스 정지','특이사항 3동 컨베이어 소음','공지사항','확인: 톤수 다시 봐 주세요','공지할 내용 정리']
  .map(function(t){ return [t, re.test(t)]; }));
""")
        self.assertIn('["공지 전체 안전 점검 안내",true]', got, got)
        self.assertIn('["[긴급] 1동 프레스 정지",true]', got, got)
        self.assertIn('["특이사항 3동 컨베이어 소음",true]', got, got)
        self.assertIn('["확인: 톤수 다시 봐 주세요",false]', got, got)

    # ── 건 5: 요일 범위 ────────────────────────────────────────────────────────
    def test_05_weekday_range(self):
        """⑤ '다음주 월~수'·'이번주 화-목' 은 그 요일들 날짜 묶음으로 등록한다."""
        self.assertEqual(1, INDEX.count('const wdRange=line.match('), '요일 범위 규칙이 없다/중복이다')
        self.assertEqual(2, INDEX.count('wdRangeOk'), '요일 범위 가드(정의·사용)가 없다')
        got = quickjs(r"""
function shift(d,n){ return new Date(Date.parse(d+'T00:00:00Z')+n*86400000).toISOString().slice(0,10); }
function run(today, line){
  const wdRange=line.match(/^(이번\s*주\s*|다음\s*주\s*)?(월|화|수|목|금|토|일)(?:요일)?\s*[~–-]\s*(월|화|수|목|금|토|일)(?:요일)?(?:\s*까지|\s*에|\s*은|\s*는)?[\s,·:：-]*(.*)$/u);
  if(!wdRange) return 'none';
  const restR=String(wdRange[4]||'').trim();
  const dowMapR={일:0,월:1,화:2,수:3,목:4,금:5,토:6};
  const curDow=new Date(today+'T00:00:00Z').getUTCDay();
  const sDow=dowMapR[wdRange[2]], eDow=dowMapR[wdRange[3]];
  var startDelta;
  if(wdRange[1] && /다음/.test(wdRange[1])){
    const daysToNextMon=((1-curDow+7)%7)||7;
    const sOff=(sDow===0?6:sDow-1);
    startDelta=daysToNextMon+sOff;
  } else { startDelta=(sDow-curDow+7)%7; }
  const span=((eDow-sDow+7)%7)+1;
  var out=[];
  for(var k=0;k<span;k++) out.push(shift(today,startDelta+k));
  return out.join(',')+'|'+restR;
}
JSON.stringify({
  next: run('2026-12-16','다음주 월~수 포장2동 100EA'),
  thisw: run('2026-12-16','이번주 화-목 출고 20톤'),
  until: run('2026-12-16','월~수까지 피치 3톤'),
  single: run('2026-12-16','월요일 출고 10톤')
});
""")
        self.assertIn('"next":"2026-12-21,2026-12-22,2026-12-23|포장2동 100EA"', got, got)
        self.assertIn('"thisw":"2026-12-22,2026-12-23,2026-12-24|출고 20톤"', got, got)
        self.assertIn('"until":"2026-12-21,2026-12-22,2026-12-23|피치 3톤"', got, got)
        self.assertIn('"single":"none"', got, '요일 범위가 단일 요일 표기를 가로챈다')

    # ── zip 금지 항목 ─────────────────────────────────────────────────────────
    def test_06_zip_forbidden(self):
        """⑥ zip 의 창고 날씨 브리지·404 데드 모델·옛 창고 캐시 꼬리표는 넣지 않았다."""
        self.assertNotIn('weatherNow', INDEX, '창고 날씨 브리지(weatherNow)가 들어왔다')
        self.assertNotIn('JISU_WAREHOUSE_3D_WEATHER', INDEX, '창고 날씨 브리지가 들어왔다')
        self.assertNotIn("const baseModels=['gemini-2.5-flash','gemini-2.5-flash-lite','gemini-3.5-flash'];",
                         INDEX, '일괄등록 AI 모델 풀에 404 데드 모델이 들어왔다')
        self.assertNotIn("var EXTRA_FREE_MODELS = ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-3.5-flash-lite'];",
                         INDEX, '자유 대화 모델 풀에 404 데드 모델이 들어왔다')
        # 2026-12-18 1905 패치 — 404 데드 모델 gemini-2.0-flash 를 두 모델 풀에서 모두 제거
        self.assertIn("const baseModels=['gemini-2.5-flash','gemini-2.5-flash-lite'];", INDEX)
        self.assertIn("var EXTRA_FREE_MODELS = ['gemini-2.5-flash', 'gemini-2.5-flash-lite'];", INDEX)
        self.assertNotIn('gemini-2.0-flash', INDEX)
        # 2026-12-17 감사 보완 이후 창고 iframe 캐시 꼬리표
        self.assertIn('warehouse-3d.html?v=202612172300', INDEX, '창고 캐시 꼬리표가 옛 값으로 되돌아갔다')
        self.assertNotIn('v=202612161845', INDEX)

    # ── 불변 ─────────────────────────────────────────────────────────────────
    def test_07_protected_files_untouched(self):
        """⑦ 보호 파일(창고·인증·가입·관리자·DB 규칙·api)은 기준 커밋과 바이트 동일."""
        for rel in PROTECTED:
            path = rel if rel == 'database.rules.json' else 'JISU/' + rel
            out = subprocess.run(['git', '-C', ROOT, 'show', '%s:%s' % (BASE_COMMIT, path)],
                                 capture_output=True)
            self.assertEqual(0, out.returncode, rel + ' 기준 커밋에서 읽지 못했다')
            with io.open(os.path.join(ROOT, path), 'rb') as f:
                now = f.read()
            self.assertEqual(hashlib.sha256(out.stdout).hexdigest(),
                             hashlib.sha256(now).hexdigest(),
                             rel + ' 가 바뀌었다')
        api = subprocess.run(['git', '-C', ROOT, 'diff', '--stat', BASE_COMMIT, '--', 'JISU/api'],
                             capture_output=True, text=True)
        self.assertEqual('', api.stdout.strip(), 'JISU/api 가 바뀌었다: ' + api.stdout)

    def test_08_build_tag_unchanged(self):
        """⑧ 빌드 꼬리표 18파일 규칙(login-gate·sw·manifest)은 건드리지 않는다."""
        self.assertIn('<meta name="jisu-build" content="202612161040">', INDEX)

    def test_09_no_new_network_paths(self):
        """⑨ 운영 푸시·DB 로 나가는 호출 수가 기준 커밋과 같다."""
        for pat in ('/api/push', 'ntfy.sh', 'firebaseio.com'):
            now = INDEX.count(pat)
            old = subprocess.run(['git', '-C', ROOT, 'show', '%s:JISU/index.html' % BASE_COMMIT],
                                 capture_output=True).stdout.decode('utf-8').count(pat)
            self.assertEqual(old, now, '%s 호출 수가 달라졌다 (%d → %d)' % (pat, old, now))

    def test_10_only_index_changed(self):
        """⑩ JISU/ 안에서 기준 커밋과 달라진 파일은 index.html 하나뿐이다(보호 파일·창고·api 무접촉)."""
        out = subprocess.run(['git', '-C', ROOT, 'diff', '--name-only', BASE_COMMIT, '--', 'JISU'],
                             capture_output=True, text=True)
        changed = [ln.strip() for ln in out.stdout.splitlines() if ln.strip()]
        # 2026-12-17 창고 정면 입면도 '품목별 이미지 기억·표시' 지시(#50695)가 기본 품목 이미지
        # `JISU/assets/wh-item-*.webp` 를, 정면 일러스트 지시가 `JISU/assets/warehouse-front-*.webp` 를
        # 함께 추가한다 — 그 파일들만 허용(창고 본문은 자체 테스트가 잠근다).
        changed = [c for c in changed
                   if not c.startswith(('JISU/assets/wh-item-', 'JISU/assets/warehouse-front-'))]
        # 2026-12-17~18 이후 승인된 변경 — 창고 2안 에셋·지도 숲 배경·감사 보완(sw.js·forest-bg.png·three.min.js 삭제)·
        # 로그인 V2(login-gate.js·매니페스트·아이콘)·mascot-angry 경량화. 각 전용 테스트가 내용을 지킨다.
        for ok in ('JISU/warehouse-3d.html', 'JISU/assets/warehouse-hextech-map-v2.webp',
                   'JISU/assets/forest-bg-hextech.webp', 'JISU/assets/forest-bg.png',
                   'JISU/sw.js', 'JISU/vendor/three.min.js', 'JISU/login-gate.js',
                   'JISU/apple-touch-icon.png', 'JISU/icon-192.png', 'JISU/icon-512.png',
                   'JISU/assets/mascot-angry.webp'):
            changed = [c for c in changed if c != ok]
        changed = [c for c in changed if not re.match(r'JISU/manifest.*\.webmanifest$', c)]
        self.assertEqual(['JISU/index.html'], changed,
                         'JISU/ 안의 예상 밖 변경: ' + str(changed))
        dirty = subprocess.run(['git', '-C', ROOT, 'status', '--porcelain', '--', 'JISU'],
                               capture_output=True, text=True).stdout
        self.assertEqual('', dirty.strip(), 'JISU/ 에 커밋 안 된 변경이 남았다: ' + dirty)


if __name__ == '__main__':
    unittest.main()
