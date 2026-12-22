// 2026-12-22 si-v9 패치 문서 Before/After 블록을 JISU/index.html 에 유일 일치 확인 후 적용
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const patchPath = path.join(root, '..', '..', 'attachments', '2026-12-22', 'Posco M Jisu 초지능 자가검증 업데이트 패치 20261222-f8e7c4070538459da1794a04f8c1d511.md');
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
for (const p of pairs) {
  const cnt = html.split(p.before).length - 1;
  console.log(`Patch ${p.no}: Before 일치 ${cnt}건 (Before ${p.before.length}자 → After ${p.after.length}자)`);
  if (cnt !== 1) { console.error('  ✗ 유일 일치 실패 — 중단'); process.exit(2); }
  html = html.replace(p.before, () => p.after);
  n++;
}
fs.writeFileSync(targetPath, html, 'utf8');
console.log(`적용 완료: ${n}/8`);
