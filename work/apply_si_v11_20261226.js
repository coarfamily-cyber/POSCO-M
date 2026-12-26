// 2026-12-26 si-v11 패치 문서 Before/After 블록 9개(1-A, 1-B, 2, 3, 4, 5-A, 5-B, 6-A, 6-B)를
// JISU/index.html 에 유일 일치 확인 후 적용한다.
// 소소한 정리(지시된 허용 범위): Patch 2 After 의 `/파렛트|팔레트|파레트/g` 중복 오타를
// `/파렛트|팔레트/g` 로 정리한다(앞선 v8 체인에 이미 파레트→plt 처리가 있어 동작 동일).
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const patchPath = path.join(root, '..', '..', 'attachments', '2026-12-26', 'Posco M Jisu 초지능 자가검증 업데이트 패치 20261226-9f22313a482143e6a910a995a32241b0.md');
const targetPath = path.join(root, 'JISU', 'index.html');
const md = fs.readFileSync(patchPath, 'utf8');
let html = fs.readFileSync(targetPath, 'utf8');

const re = /## Patch ([0-9A-Z-]+)\.([^\n]*)\n[\s\S]*?### Before\n````js\n([\s\S]*?)\n````\n\n### After\n````js\n([\s\S]*?)\n````/g;
let m, pairs = [];
while ((m = re.exec(md))) pairs.push({ id: m[1], before: m[3], after: m[4] });
const want = ['1-A', '1-B', '2', '3', '4', '5-A', '5-B', '6-A', '6-B'];
if (pairs.length !== 9 || pairs.map(p => p.id).join(',') !== want.join(',')) {
  console.error('패치 블록 구성이 다르다:', pairs.map(p => p.id).join(','));
  process.exit(1);
}
const P2_DUP = ".replace(/파렛트|팔레트|파레트/g, 'plt')";
const P2_FIX = ".replace(/파렛트|팔레트/g, 'plt')";
let n = 0, cleaned = 0;
for (const p of pairs) {
  const cnt = html.split(p.before).length - 1;
  console.log(`Patch ${p.id}: Before 일치 ${cnt}건 (Before ${p.before.length}자 → After ${p.after.length}자)`);
  if (cnt !== 1) { console.error('  ✗ 유일 일치 실패 — 중단'); process.exit(2); }
  let after = p.after;
  if (p.id === '2') {
    const c = after.split(P2_DUP).length - 1;
    if (c !== 1) { console.error('  ✗ Patch 2 중복 오타 정리 대상 불일치:', c); process.exit(3); }
    after = after.replace(P2_DUP, () => P2_FIX);
    cleaned = c;
  }
  html = html.replace(p.before, () => after);
  n++;
}
fs.writeFileSync(targetPath, html, 'utf8');
console.log(`적용 완료: ${n}/9 (Patch 2 중복 정규식 정리 ${cleaned}건)`);
