// 2026-12-24 si-v10 패치 문서 Before/After 블록을 JISU/index.html 에 유일 일치 확인 후 적용
// Patch 3 은 state 인자가 객체({alerts,list})/배열([{key,...}]) 양쪽으로 들어오므로
// state.alerts 대신 양쪽을 안전하게 읽는 한 줄만 보정한다(나머지 After 본문은 문서와 동일).
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const patchPath = path.join(root, '..', '..', 'attachments', '2026-12-24', 'Posco M Jisu 초지능 자가검증 업데이트 패치 20261224-bc8561922d4546639a3c3f1175e25b3f.md');
const targetPath = path.join(root, 'JISU', 'index.html');
const md = fs.readFileSync(patchPath, 'utf8');
let html = fs.readFileSync(targetPath, 'utf8');

const re = /## Patch (\d+)\.[^\n]*\n[\s\S]*?### Before\n````js\n([\s\S]*?)\n````\n\n### After\n````js\n([\s\S]*?)\n````/g;
let m, n = 0;
const pairs = [];
while ((m = re.exec(md))) {
  pairs.push({ no: Number(m[1]), before: m[2], after: m[3] });
}
if (pairs.length !== 8) { console.error('패치 블록 수가 8이 아니다:', pairs.length); process.exit(1); }
pairs.sort((a, b) => a.no - b.no);
const P3_OLD = "        var inferredPz = (state && Array.isArray(state.alerts) && state.alerts[0] && VALID_ZONE_KEYS[state.alerts[0].key])\n          ? state.alerts[0].key\n          : ((cleanTurns[0] && VALID_ZONE_KEYS[cleanTurns[0].zone]) ? cleanTurns[0].zone : (fallback.verdict && fallback.verdict.primaryZone) || 'outbound');";
const P3_NEW = "        var pzAlerts = state ? (Array.isArray(state.alerts) ? state.alerts : (Array.isArray(state) ? state : [])) : [];\n        var inferredPz = (pzAlerts[0] && VALID_ZONE_KEYS[pzAlerts[0].key])\n          ? pzAlerts[0].key\n          : ((cleanTurns[0] && VALID_ZONE_KEYS[cleanTurns[0].zone]) ? cleanTurns[0].zone : (fallback.verdict && fallback.verdict.primaryZone) || 'outbound');";
for (const p of pairs) {
  const cnt = html.split(p.before).length - 1;
  console.log(`Patch ${p.no}: Before 일치 ${cnt}건 (Before ${p.before.length}자 → After ${p.after.length}자)`);
  if (cnt !== 1) { console.error('  ✗ 유일 일치 실패 — 중단'); process.exit(2); }
  let after = p.after;
  if (p.no === 3) {
    if (after.split(P3_OLD).length - 1 !== 1) { console.error('  ✗ Patch 3 state 읽기 줄 불일치 — 중단'); process.exit(3); }
    after = after.replace(P3_OLD, () => P3_NEW);
  }
  html = html.replace(p.before, () => after);
  n++;
}
fs.writeFileSync(targetPath, html, 'utf8');
console.log(`적용 완료: ${n}/8`);
