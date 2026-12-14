// 실행: node --test tests/chief-voice-kore-20261214.test.js
// 2026-12-14 사용자 지시 — 기존 Despina 음성 제거, Kore 기본 음색 + 상황별 4종 안내 음성 적용
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');

const html = fs.readFileSync(path.join(__dirname, '..', 'JISU', 'index.html'), 'utf8');
const BUILD = (html.match(/<meta name="jisu-build" content="(\d{12})">/) || [])[1];

test('비서실장 음성은 Kore 하나로 교체되고 Despina 는 남아 있지 않다', () => {
  assert.ok(BUILD, '빌드 태그가 없다');
  assert.equal(html.indexOf('Despina'), -1, 'Despina 가 남아 있다');
  assert.match(html, /const DEFAULT_CHIRP_VOICE = 'ko-KR-Chirp3-HD-Kore';/);
  assert.match(html, /const CHIRP_VOICES = \['ko-KR-Chirp3-HD-Kore'\];/);
  assert.match(html, /var VOICE = 'Kore';/, '실시간 통화 목소리가 Kore 가 아니다');
  assert.match(html, /id="cbVoiceFixed"[^>]*>Kore · 기본톤</);
});

test('상황별 4종 안내 음성 버튼·문구·파일 경로가 있다', () => {
  const clips = [
    ['normal', '출근 · 기본', '안녕하세요, 지수 비서실장입니다. 오늘 작업 일정을 확인해 주세요.'],
    ['angry', '이월 경고', '잠깐만요, 아직 처리되지 않은 이월 작업이 남아 있습니다. 지금 바로 확인해 주세요!'],
    ['detect', '신규 감지', '새 출하 일정이 도착했습니다. 구역별로 자동 분배해 두었으니 확인해 보세요.'],
    ['done', '작업 완료', '작업 완료 처리되었습니다. 오늘도 정말 수고하셨습니다.']
  ];
  clips.forEach(([id, label, script]) => {
    assert.ok(html.includes('data-cb-voice-clip="' + id + '"'), id + ' 버튼이 없다');
    assert.ok(html.includes(label), label + ' 라벨이 없다');
    assert.ok(html.includes(script), id + ' 문구가 없다');
    assert.ok(
      html.includes("'./assets/chief-voice-" + id + ".mp3?v=" + BUILD + "'"),
      id + ' 음성 파일 경로/빌드 태그가 맞지 않는다'
    );
  });
});

test('속도 선택 0.9x·1.0x·1.15x 가 재생에 적용된다', () => {
  ['0.9', '1.0', '1.15'].forEach(r => {
    assert.ok(html.includes('data-cb-voice-rate="' + r + '"'), r + 'x 버튼이 없다');
  });
  assert.match(html, /const CHIEF_VOICE_RATES = \[0\.9, 1\.0, 1\.15\];/);
  assert.match(html, /audio\.playbackRate = chiefVoiceRate;/);
  assert.match(html, /playClip: playChiefVoiceClip,/);
});
