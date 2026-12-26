// 2026-12-27 si-v13 패치 문서 Before/After 블록 6개(Patch 1~6)를
// JISU/index.html 에 유일 일치 확인 후 적용한다.
// Patch 5 는 패치 문서 After 블록에 빠진 기존 주석 1줄
//   /* 2026-12-22 패치 5 After 블록에 빠진 기존 필드(llm: localLlmState) 복원 — 이전 상태 계약 유지 */
// 을 Before 블록末尾에서 그대로 가져와 After 의 llmEnabled 줄 뒤에 보존한다.
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const patchPath = '/workspace/attachments/2026-12-27/Posco M Jisu 초지능 자가검증 업데이트 패치 20261227-14bdd5890aaa407281a45a784e1cecc3.md';
const targetPath = path.join(root, 'JISU', 'index.html');
const md = fs.readFileSync(patchPath, 'utf8');
let html = fs.readFileSync(targetPath, 'utf8');

const re = /## Patch ([0-9A-Z-]+)\.([^\n]*)\n[\s\S]*?### Before\n````js\n([\s\S]*?)\n````\n\n### After\n````js\n([\s\S]*?)\n````/g;
let m, pairs = [];
while ((m = re.exec(md))) pairs.push({ id: m[1], before: m[3], after: m[4] });
const want = ['1', '2', '3', '4', '5', '6'];
if (pairs.length !== 6 || pairs.map(p => p.id).join(',') !== want.join(',')) {
  console.error('패치 블록 구성이 다르다:', pairs.map(p => p.id).join(','));
  process.exit(1);
}

const PRESERVE_COMMENT = '          /* 2026-12-22 패치 5 After 블록에 빠진 기존 필드(llm: localLlmState) 복원 — 이전 상태 계약 유지 */';
let n = 0, kept = 0;
for (const p of pairs) {
  const cnt = html.split(p.before).length - 1;
  console.log(`Patch ${p.id}: Before 일치 ${cnt}건 (Before ${p.before.length}자 → After ${p.after.length}자)`);
  if (cnt !== 1) { console.error('  ✗ 유일 일치 실패 — 중단'); process.exit(2); }
  let after = p.after;
  if (p.id === '5') {
    const beforeEndsWithComment = p.before.split('\n').pop() === PRESERVE_COMMENT;
    if (!beforeEndsWithComment) { console.error('  ✗ Patch 5 Before 끝 주석 줄이 예상과 다르다'); process.exit(3); }
    if (after.split(PRESERVE_COMMENT).length - 1 !== 0) { console.error('  ✗ Patch 5 After 에 이미 주석이 있다'); process.exit(3); }
    if (after.split('\n').pop() !== '          llmEnabled: isLocalLlmEnabled(),') { console.error('  ✗ Patch 5 After 끝 줄이 예상과 다르다'); process.exit(3); }
    after = after + '\n' + PRESERVE_COMMENT;
    kept = 1;
  }
  html = html.replace(p.before, () => after);
  n++;
}
fs.writeFileSync(targetPath, html, 'utf8');
console.log(`적용 완료: ${n}/6 (Patch 5 보존 주석 ${kept}줄)`);
