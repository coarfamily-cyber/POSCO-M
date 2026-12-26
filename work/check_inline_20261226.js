const fs = require('fs'), cp = require('child_process'), os = require('os'), path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'JISU', 'index.html'), 'utf8');
const re = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
let m, n = 0, bad = 0;
while ((m = re.exec(html))) {
  const code = m[1]; n++;
  const f = path.join(os.tmpdir(), 'chk_' + n + '.js');
  fs.writeFileSync(f, code);
  const r = cp.spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' });
  if (r.status !== 0) { bad++; console.log('BAD script #' + n + ' at char ' + m.index + ': ' + String(r.stderr).split('\n').slice(0, 4).join(' | ')); }
}
console.log('inline scripts:', n, 'bad:', bad);
let st = 0, en = 0, mr;
const sre = /<style[^>]*>/gi, ere = /<\/style>/gi;
while ((mr = sre.exec(html))) st++;
while ((mr = ere.exec(html))) en++;
console.log('style open', st, 'close', en);
