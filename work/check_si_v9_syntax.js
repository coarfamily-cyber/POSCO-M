const fs=require('fs'), os=require('os'), path=require('path'), cp=require('child_process');
const html=fs.readFileSync(path.join(__dirname,'..','JISU','index.html'),'utf8');
// inline scripts (no src)
const re=/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
let m,i=0,ok=0,bad=0; const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'siv9-'));
while((m=re.exec(html))){
  i++;
  const f=path.join(tmp,'s'+i+'.js'); fs.writeFileSync(f,m[1]);
  const r=cp.spawnSync(process.execPath,['--check',f],{encoding:'utf8'});
  if(r.status===0) ok++; else { bad++; console.log('FAIL script#'+i, r.stderr.slice(0,500)); }
}
console.log(`inline scripts: total ${i}, ok ${ok}, fail ${bad}`);
// style brace balance
let st=0, sOk=0, sBad=0; const sre=/<style[^>]*>([\s\S]*?)<\/style>/gi;
while((m=sre.exec(html))){
  st++; const t=m[1];
  const open=(t.match(/\{/g)||[]).length, close=(t.match(/\}/g)||[]).length;
  if(open===close) sOk++; else { sBad++; console.log('STYLE UNBALANCED #'+st, open, close); }
}
console.log(`styles: total ${st}, balanced ${sOk}, fail ${sBad}`);
fs.rmSync(tmp,{recursive:true,force:true});
process.exit(bad||sBad?1:0);
