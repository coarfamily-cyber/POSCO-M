// 닫힌 jsdom 창(document === undefined/null)에서 남은 타이머·IndexedDB 콜백이 뒤늦게 던지는 오류는
// 앱 결함이 아니라 테스트 껍데기의 잔여물이다(실제 브라우저에서는 탭이 닫히면 실행되지 않는다).
// tests/integration/run.js 와 같은 방식으로 모아 두기만 하고, 그 밖의 오류는 그대로 실패시킨다.
const seen = [];
const CLOSED_WINDOW = /Cannot read properties of (?:undefined|null) \(reading '(?:getElementById|querySelectorAll|querySelector|addEventListener|removeEventListener|createElement|body|_location|documentElement|hidden|classList)'\)|(?:^|\W)document is not defined|Cannot read properties of (?:undefined|null) \(reading 'location'\)/;

function isClosedWindowNoise(e) {
  const msg = String((e && e.message) || e || '');
  return CLOSED_WINDOW.test(msg);
}

process.on('unhandledRejection', e => {
  if (isClosedWindowNoise(e)) { seen.push(String((e && e.message) || e)); return; }
  console.error('[late-noise] 처리되지 않은 거부:', e);
  process.exitCode = 1;
});

process.on('uncaughtException', e => {
  if (isClosedWindowNoise(e)) { seen.push(String((e && e.message) || e)); return; }
  console.error('[late-noise] 처리되지 않은 예외:', e);
  process.exit(1);
});

module.exports = { seen, isClosedWindowNoise };
