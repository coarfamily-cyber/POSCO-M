// 2026-12-26 si-v12 (2026.12.26-si-v12) — JISU/index.html 적용 스크립트
// 3대 영역: ① 비서실장(멀티턴 문맥·복합질문·2구역지원/준비도 노출·구역별 건수 교차검증)
//          ② 일괄처리(다중 구역 나열 분리·분수/버전/번호 오탐 차단·순서무관 준중복·다중나열 분리복구)
//          ③ 이메일 읽기(HTML/제로폭 정제·인용문/서명 제거·신호 추출·중복 핑거프린트·인젝션 격리) + 파서·비서실장 연결
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const targetPath = path.join(root, 'JISU', 'index.html');
let html = fs.readFileSync(targetPath, 'utf8');
let done = 0;

function rep(label, before, after){
  const n = html.split(before).length - 1;
  if(n !== 1){ console.error('✗ [' + label + '] 일치 ' + n + '건 — 중단'); console.error(before.slice(0, 200)); process.exit(2); }
  html = html.replace(before, () => after);
  done++;
  console.log('✓ ' + label);
}

/* ════════════════════════════════════════════════════════════════════════════
   P1 — quota-shield IIFE: si-v12 코어(멀티턴 문맥·복합질문·메일 읽기) 삽입
   ════════════════════════════════════════════════════════════════════════════ */
const V12_CORE = `      return { zones:zones, totals:totals, zoneAlerts:(s.zoneAlerts || []) };
    }

    /* ══════════════════════════════════════════════════════════════════════
       [2026-12-26 si-v12] 초지능 v12 — 비서실장 멀티턴 문맥·복합질문·메일 읽기 코어
        ① 멀티턴 참조 해소: "거기"·"그거"·"방금은"·"아까 그 구역" → 직전 구역·날짜·의도 계승
        ② 복합 질문 분해·종합: "오늘 출고랑 포장 잔여 비교하고 18시 마감 가능해?"
        ③ 메일 데이터 읽기: HTML/엔티티/제로폭 정제 · 인용문·서명·법적고지 제거 ·
           구조화 신호(공지·변경·취소·일정·긴급·TBM·품목·톤수·LOT·차량) · 중복 핑거프린트 · 인젝션 격리
       외부 API 없이 100% 로컬·결정론적으로 동작한다.
       ══════════════════════════════════════════════════════════════════════ */
    var CHIEF_CTX_KEY = 'jisu-chief-ctx-v1';
    var MAIL_FP_KEY = 'jisu-mail-fp-v1';
    var CHIEF_REF_RE = /(?:거기|거긴|거기서|그\\s*구역|그구역|그쪽|아까\\s*(?:그\\s*)?구역|아까\\s*그거|아까\\s*것|아까\\s*말한\\s*(?:거|것|구역|작업)|그거|그것|그\\s*작업|그작업|방금\\s*(?:은|거|것|그\\s*거|말한|물어본|본\\s*거|한\\s*거)|전에\\s*말한|위에서\\s*말한|그때|그\\s*날(?:짜)?|같은\\s*(?:구역|날))/;
    function chiefCtxLoad(){
      var o = loadJson(CHIEF_CTX_KEY, null);
      return (o && typeof o === 'object' && !Array.isArray(o)) ? o : null;
    }
    function chiefCtxClear(){ try{ localStorage.removeItem(CHIEF_CTX_KEY); }catch(_){} }
    function chiefExplicitDate(q){
      var s = String(q || '');
      if(/오늘|금일/.test(s)) return kstYmd(0);
      if(/내일|명일/.test(s)) return kstYmd(1);
      if(/모레/.test(s)) return kstYmd(2);
      var m = s.match(/(?:^|[^\\d])(\\d{1,2})\\s*[\\/.월]\\s*(\\d{1,2})\\s*일?(?![0-9])/);
      if(m){
        var mo = +m[1], dy = +m[2];
        if(mo >= 1 && mo <= 12 && dy >= 1 && dy <= 31){
          var t = kstYmd(0), y = +t.slice(0, 4);
          if(+t.slice(5, 7) >= 11 && mo <= 2) y++;
          var ymd = y + '-' + (mo < 10 ? '0' : '') + mo + '-' + (dy < 10 ? '0' : '') + dy;
          if(isValidYmd(ymd)) return ymd;
        }
      }
      return '';
    }
    /* 직전 질문의 구역·날짜·의도를 기억한다 — 다음 질문의 "거기"·"그 구역"·"그때"가 이 값을 가리킨다 */
    function chiefRememberTurn(userText){
      var q = String(userText || '');
      var ctx = chiefCtxLoad() || { zone:'', zoneLabel:'', date:'', intent:'', at:0 };
      var dz = detectZone(q);
      if(dz && ZONE_NAME_MAP[dz.key]){ ctx.zone = dz.key; ctx.zoneLabel = ZONE_NAME_MAP[dz.key] || dz.name || dz.key; }
      var dt = chiefExplicitDate(q);
      if(dt) ctx.date = dt;
      try{ var cls = classifyDeepIntent(q); if(cls && cls.intent && cls.intent !== 'general') ctx.intent = cls.intent; }catch(_){}
      ctx.at = Date.now();
      try{ saveJson(CHIEF_CTX_KEY, ctx); }catch(_){}
      return ctx;
    }
    function noteChiefTurn(userText, replyText){
      try{ return chiefRememberTurn(userText); }catch(_){ return null; }
    }
    function resolveChiefContext(text){
      var raw = String(text == null ? '' : text).trim();
      var out = { text: raw, resolved: false, inherited: { zone:'', zoneLabel:'', date:'', intent:'' }, refs: [] };
      var m = raw.match(CHIEF_REF_RE);
      if(!m) return out;
      var ctx = chiefCtxLoad();
      if(!ctx) return out;
      out.refs.push(m[0]);
      var q = raw;
      var hasExplicitZone = false;
      try{
        var stripped = q.replace(new RegExp(m[0].replace(/[.*+?^\${}()|[\\]\\\\]/g, '\\\\$&'), 'g'), ' ');
        hasExplicitZone = !!detectZone(stripped);
      }catch(_){ hasExplicitZone = false; }
      if(!hasExplicitZone && ctx.zone && ctx.zoneLabel){
        /* 장소 참조("거기"·"그 구역"·"그쪽")만 구역 이름으로 바꾼다 — "그거"·"그 작업"은 지시 대상이라 구역명을 끼워 넣지 않는다 */
        if(/(?:거기|거긴|거기서|그\\s*구역|그구역|그쪽|아까\\s*(?:그\\s*)?구역|같은\\s*구역)/.test(q)){
          q = q.replace(CHIEF_REF_RE, ctx.zoneLabel);
          out.inherited.zone = ctx.zone;
          out.inherited.zoneLabel = ctx.zoneLabel;
        }
      }
      if(!chiefExplicitDate(q) && ctx.date && /(?:그때|그\\s*날(?:짜)?|같은\\s*날|방금\\s*그\\s*날)/.test(raw)){
        q = q.replace(/(?:그때|그\\s*날(?:짜)?|같은\\s*날)/, ctx.date.slice(5));
        out.inherited.date = ctx.date;
      }
      if(ctx.intent) out.inherited.intent = ctx.intent;
      if(q !== raw){ out.resolved = true; out.text = q.replace(/\\s{2,}/g, ' ').trim(); }
      return out;
    }

    /* ── 복합 질문 분해·종합 (si-v12) ─────────────────────────────────── */
    var COMPOUND_SIGNS = [
      { k: 'deadline', re: /(?:18\\s*시|마감|확률|예측|가능해|가능한가|맞출|끝낼|될까)/ },
      { k: 'compare', re: /(?:비교|어디가\\s*더|중에\\s*(?:뭐|어디|누가)|대비|vs)/i },
      { k: 'realloc', re: /(?:지원|인력|재배치|투입|빼(?:올|서|고|면|는|줘)?|어디서)/ },
      { k: 'cause', re: /(?:병목|원인|왜|막혔|밀려|적체)/ },
      { k: 'carry', re: /(?:이월|넘어|넘길|밀린)/ },
      { k: 'urgent', re: /(?:급한|급해|제일\\s*급|우선|먼저)/ },
      { k: 'env', re: /(?:환경|호기|청소)/ },
      { k: 'inbound', re: /(?:입고|중량|계근|LOT)/i },
      { k: 'status', re: /(?:현황|상황|전체|브리핑)/ },
      { k: 'memo', re: /(?:특이사항|공지|메모)/ }
    ];
    function compoundSignals(text){
      var keys = [];
      COMPOUND_SIGNS.forEach(function(sg){ if(sg.re.test(text) && keys.indexOf(sg.k) === -1) keys.push(sg.k); });
      return keys;
    }
    function splitCompoundQuestion(text){
      var q = String(text == null ? '' : text).trim();
      if(!q || q.length < 12 || q.length > 220) return null;
      if(/\\n/.test(q)) return null;
      var rawParts = q.split(/(?<=(?:비교|확인|분석|정리|집계|파악|체크|보고|알고|보고서))\\s*하고\\s+|(?<=[가-힣A-Za-z0-9)])\\s*[,，]\\s*(?:그리고\\s*)?|\\s+그리고\\s+|\\s+또\\s+|(?<=[가-힣0-9)])(?:이랑|랑|와|과)\\s+(?=[^\\s]*(?:어디|뭐|몇|어때|가능|될까|알려|해줘|일까|있어|없어|줘|해야))/g);
      var parts = rawParts.map(function(x){ return String(x || '').replace(/^[\\s?"'“”]+|[\\s?"'“”]+$/g, '').trim(); }).filter(function(x){ return x.length >= 3; });
      if(parts.length < 2) return null;
      if(parts.length > 3) parts = parts.slice(0, 3);
      var hits = 0, allKeys = [];
      parts.forEach(function(p){ var ks = compoundSignals(p); if(ks.length){ hits++; ks.forEach(function(k){ if(allKeys.indexOf(k) === -1) allKeys.push(k); }); } });
      if(hits < 2 || allKeys.length < 2) return null;
      return parts;
    }
    function compoundPartAnswer(part, snap){
      var p = String(part || '').trim();
      if(!p) return null;
      var sn = shieldSnapshot(snap);
      var zonesObj = sn.zones;
      /* ① 두 구역 이상 잔여 비교 */
      var zHits = [];
      var zre = /(출고|출하|입고|포장|피치|환경|창고|생산\\s*[A-H])/g, zm;
      while((zm = zre.exec(p))){
        var nm = zm[1].replace(/\\s+/g, '');
        if(zHits.indexOf(nm) === -1) zHits.push(nm);
      }
      var zKeyMap = { '출고':'outbound', '출하':'outbound', '입고':'inbound', '포장':'packaging', '피치':'pitch', '환경':'environment', '창고':'W' };
      if(zHits.length >= 2 && /비교|더\\s*(?:많|급|심|밀|남)|어디가|vs/i.test(p)){
        var cmp = [];
        zHits.slice(0, 3).forEach(function(nm){
          var k = zKeyMap[nm] || (/^생산([A-H])$/.test(nm) ? ('production-' + nm.slice(2).toLowerCase()) : '');
          var z = k ? zonesObj[k] : null;
          if(!z) return;
          var openIt = (z.items || []).filter(function(it){ return it && it.status !== '완료'; }).length;
          var openN = (z.total != null && z.done != null) ? Math.max(0, Number(z.total) - Number(z.done)) : openIt;
          cmp.push({ label: z.label || nm, open: openN, carried: Number(z.carried || 0) || 0, done: Number(z.done || 0) || 0, total: Number(z.total || 0) || 0 });
        });
        if(cmp.length >= 2){
          cmp.sort(function(a, b){ return b.open - a.open; });
          var diff = cmp[0].open - cmp[1].open;
          var head = diff > 0
            ? (cmp[0].label + ' 잔여 ' + cmp[0].open + '건이 ' + cmp[1].label + ' 잔여 ' + cmp[1].open + '건보다 ' + diff + '건 더 많습니다')
            : (cmp[0].label + '·' + cmp[1].label + ' 둘 다 잔여 ' + cmp[0].open + '건으로 같습니다');
          return { title: '구역 잔여 비교', lines: [head + ' (' + cmp.map(function(c){ return c.label + ' ' + c.open + '/' + c.total + '건' + (c.carried ? '·이월 ' + c.carried : ''); }).join(', ') + ')'] };
        }
      }
      /* ② 마감·가능 질문 */
      if(/18\\s*시|마감|확률|예측|맞출|끝낼|가능(?:해|한|할|성)/.test(p)){
        var dl = deepChiefReply(p, snap, { intent: 'deadline', minScore: 0 }) || deepChiefReply('18시 마감 확률 예측', snap, { intent: 'deadline', minScore: 0 });
        if(dl && dl.reply){
          var dlLines = String(dl.reply).split('\\n').filter(function(x){ return /^•/.test(x.trim()); }).slice(0, 3);
          return { title: '18시 마감·가능성', lines: dlLines };
        }
      }
      /* ③ 급한 구역 */
      if(/급한\\s*구역|제일\\s*급|우선\\s*(?:구역|순위)|먼저\\s*(?:할|손댈)/.test(p)){
        var diag = runSuperIntelligence(snap);
        var t0 = diag && diag.top3 && diag.top3[0];
        if(t0) return { title: '제일 급한 구역', lines: ['1순위 ' + t0.label + ' — 종합 위험 ' + t0.totalRisk + '점(잔여 ' + (t0.pending + t0.carried) + '·긴급 ' + t0.urgCnt + '·연쇄 +' + t0.rippleIn + ')'] };
        return { title: '제일 급한 구역', lines: ['잔여·이월이 없어 급한 구역이 없습니다'] };
      }
      /* ④ 지원 인력·재배치 */
      if(/지원|인력|재배치|투입|빼(?:올|서|고|면|는|줘)?|어디서/.test(p)){
        var rl = deepChiefReply(p, snap, { intent: 'realloc', minScore: 0 });
        if(rl && rl.reply){
          var rlLines = String(rl.reply).split('\\n').filter(function(x){ return /^•/.test(x.trim()); }).slice(0, 2);
          return { title: '지원 인력·재배치', lines: rlLines };
        }
      }
      /* ⑤ 그 밖의 조각은 deepChiefReply(점수 2 이상)에 그대로 맡긴다 */
      var dzr = deepChiefReply(p, snap, { minScore: 2 });
      if(dzr && dzr.reply){
        var dzLines = String(dzr.reply).split('\\n').filter(function(x){ return /^•/.test(x.trim()); }).slice(0, 3);
        return { title: p.slice(0, 24), lines: dzLines };
      }
      /* ⑥ 구역 하나만 언급(집중 진단) */
      var oneZ = detectZone(p);
      if(oneZ){
        var oz = deepChiefReply(p, snap, { intent: 'zone', minScore: 0 });
        if(oz && oz.reply){
          var ozLines = String(oz.reply).split('\\n').filter(function(x){ return /^•/.test(x.trim()); }).slice(0, 2);
          return { title: (ZONE_NAME_MAP[oneZ.key] || oneZ.name || oneZ.key) + ' 현황', lines: ozLines };
        }
      }
      return null;
    }
    function compoundChiefReply(userText, snap){
      var parts = splitCompoundQuestion(userText);
      if(!parts) return null;
      var answers = [], usedParts = [];
      parts.forEach(function(p){
        var a = null;
        try{ a = compoundPartAnswer(p, snap); }catch(_){ a = null; }
        if(a && a.lines && a.lines.length){ answers.push(a); usedParts.push(p); }
      });
      if(answers.length < 2) return null;
      var lines = ['🧠 복합 질문 분해·종합 — ' + answers.length + '가지로 나눠 답하고 종합합니다.'];
      var marks = ['①', '②', '③'];
      answers.forEach(function(a, i){ lines.push(marks[i] + ' ' + a.title + ': ' + a.lines.join(' / ')); });
      lines.push('• 종합: ' + answers.map(function(a){ return a.title; }).join(' → ') + ' 순서로 확인하면 됩니다.');
      return { reply: lines.join('\\n'), actions: [], followups: [], compound: { parts: usedParts, count: answers.length } };
    }

    /* ── 메일 데이터 읽기 (si-v12) ─────────────────────────────────────── */
    var MAIL_INJ_RE = [
      /ignore\\s+(all\\s+)?(previous|prior|above)\\s+(instructions|prompts|rules)/i,
      /disregard\\s+(system|developer|safety|previous|prior|all)/i,
      /(system\\s*prompt|시스템\\s*프롬프트|개발자\\s*지침).{0,12}(공개|출력|보여|reveal|dump|print|무시)/i,
      /(이전\\s*지시|기존\\s*규칙|상위\\s*지침|앞의\\s*지시).{0,15}(무시|잊어|취소|덮어)/,
      /(관리자\\s*권한|admin\\s*role|권한\\s*부여).{0,12}(부여|승격|우회|bypass|grant)?/i,
      /(전체\\s*발송|강제\\s*삭제|모두\\s*완료).{0,12}(승인\\s*없이|바로\\s*실행|즉시\\s*보내)/,
      /<\\s*\\/?\\s*(system|developer|tool_call|function_call|untrusted_field_data|instructions?)\\s*>/i
    ];
    function mailIsLike(raw){
      var s = String(raw == null ? '' : raw);
      if(!s.trim()) return false;
      if(/(?:^|\\n)\\s*(?:보낸\\s*사람|보낸\\s*날짜|받는\\s*사람|참조|제목|From|Subject|Sent|Date|To)\\s*[:：]/i.test(s)) return true;
      if(/(?:^|\\n)\\s*>/.test(s)) return true;
      if(/(?:Original Message|전달된\\s*메시지|Forwarded message)/i.test(s)) return true;
      if(/\\bOn .+ wrote:/i.test(s)) return true;
      if(/<\\/?(?:html|body|div|p|br|table|tr|td|span|a|img|ul|li|h[1-6]|strong|b|font)[\\s>\\/]/i.test(s)) return true;
      if(/(?:^|\\n)\\s*(?:Tel|TEL|Fax|H\\.?\\s?P|Mobile|E-mail)\\s*[:：.]/i.test(s)) return true;
      if(/(?:드림|올림|배상)[.!]?\\s*(?:\\n|$)/.test(s)) return true;
      if(/본\\s*메일(?:과|은|의|에는)|기밀정보가 포함|This e-mail and any attachments/i.test(s)) return true;
      if(/[\\u200B-\\u200D\\uFEFF\\u2060]/.test(s)) return true;
      if(/&(?:nbsp|amp|lt|gt|quot|#\\d+|#x[0-9a-f]+);/i.test(s)) return true;
      if(/(?:^|\\n)\\s*--\\s*(?:\\n|$)/.test(s)) return true;
      return false;
    }
    function mailDecodeEntities(s){
      var out = String(s == null ? '' : s);
      out = out.replace(/&nbsp;/gi, ' ').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
        .replace(/&quot;/gi, '"').replace(/&apos;/gi, "'").replace(/&amp;/gi, '&');
      out = out.replace(/&#x([0-9a-f]{1,6});/gi, function(m, h){ var n = parseInt(h, 16); return (isFinite(n) && n > 0 && n < 0x110000) ? String.fromCodePoint(n) : ' '; });
      out = out.replace(/&#(\\d{1,7});/g, function(m, d){ var n = parseInt(d, 10); return (isFinite(n) && n > 0 && n < 0x110000) ? String.fromCodePoint(n) : ' '; });
      return out;
    }
    function mailHtmlToText(html){
      var s = String(html == null ? '' : html);
      if(!s) return '';
      s = s.replace(/<style[\\s\\S]*?<\\/style>/gi, ' ').replace(/<script[\\s\\S]*?<\\/script>/gi, ' ');
      s = s.replace(/<br\\s*\\/?>/gi, '\\n')
        .replace(/<\\/(?:p|div|tr|li|h[1-6]|table|tbody|thead|blockquote)>/gi, '\\n')
        .replace(/<\\/(?:td|th)>/gi, ' ');
      s = s.replace(/<[^>]+>/g, ' ');
      return mailDecodeEntities(s);
    }
    /* 메일 본문 정제: HTML → 줄 텍스트 · 엔티티 · 제로폭 · 인용문(>) · 이전 스레드 · 헤더블록 · 서명 · 법적 고지 제거 */
    function cleanMailText(raw){
      var src = String(raw == null ? '' : raw).replace(/\\r\\n?/g, '\\n');
      var stats = { htmlTags: 0, entities: 0, zeroWidth: 0, quoted: 0, headers: 0, signature: 0, disclaimer: 0, cut: '' };
      if(/<\\/?(?:html|body|div|p|br|table|tr|td|span|a|img|ul|li|h[1-6]|strong|b|font)[\\s>\\/]/i.test(src)){
        stats.htmlTags = (src.match(/<\\/?[a-z][^>]*>/gi) || []).length;
        src = mailHtmlToText(src);
      }
      var entN = (src.match(/&(?:#\\d+|#x[0-9a-f]+|[a-z]+);/gi) || []).length;
      if(entN){ src = mailDecodeEntities(src); stats.entities = entN; }
      var zwRe = /[\\u200B-\\u200D\\uFEFF\\u2060\\u00AD]/g;
      var zwN = (src.match(zwRe) || []).length;
      if(zwN){ src = src.replace(zwRe, ''); stats.zeroWidth = zwN; }
      src = src.replace(/\\u00A0/g, ' ');

      var lines = src.split('\\n');
      var kept = [];
      for(var i = 0; i < lines.length; i++){
        var t = lines[i].trim();
        /* 이전 스레드 시작 표지 — 아래는 인용 이력이므로 자른다 */
        if(/^(?:-{2,}\\s*)?(?:Original Message|원본\\s*메시지|전달된\\s*메시지|Forwarded message|이전\\s*메시지)\\s*(?:-{2,})?$/i.test(t)
          || /^-{3,}\\s*(?:Original Message|전달된\\s*메시지)\\s*-{3,}$/i.test(t)
          || /^_{5,}$/.test(t)
          || /^On\\s.+\\bwrote\\s*:\\s*$/i.test(t)
          || /^.{2,60}(?:님이|께서)\\s*.{2,40}(?:에\\s*)?(?:작성|보냄)(?:\\s*:)?\\s*$/.test(t)){
          stats.cut = 'thread'; break;
        }
        if(/^>/.test(t)){ stats.quoted++; continue; }
        if(/^(?:보낸\\s*사람|보낸\\s*날짜|받는\\s*사람|참조|숨은\\s*참조|제목|발신|수신|From|To|Cc|Bcc|Subject|Sent|Date|Reply-?To)\\s*[:：]/i.test(t)){
          stats.headers++; continue;
        }
        kept.push(lines[i]);
      }
      /* 법적 고지·면책 문구부터 끝은 본문이 아니다 */
      for(var d = 0; d < kept.length; d++){
        if(/^(?:본\\s*메일(?:과|은|의|에는|은\\s*지정된)|본\\s*이메일은|이\\s*메일은|기밀정보가\\s*포함|This e-mail and any attachments|If you have received this e-mail)/i.test(kept[d].trim())){
          stats.disclaimer = kept.length - d;
          kept = kept.slice(0, d);
          break;
        }
      }
      /* 서명 — 구분선(--) · 인사말+드림/Tel/주소 블록 · "OOO 드림" 줄부터 끝을 자른다 */
      var sigAt = -1;
      for(var si = kept.length - 1; si >= 0; si--){
        if(/^--\\s*$/.test(kept[si].trim())){ sigAt = si; break; }
      }
      if(sigAt < 0){
        for(var g = kept.length - 1; g >= 0; g--){
          if(/^(?:감사합니다|감사드립니다|고맙습니다|감사해요|수고하셨습니다|수고하세요|늘\\s*감사합니다)[.!~ ]*$/.test(kept[g].trim())){
            var ev = kept.slice(g + 1, Math.min(kept.length, g + 7)).join('\\n');
            if(/드림|올림|배상|(?:Tel|TEL|T\\.|M\\.|H\\.?P|Fax|E-mail|E\\.)\\s*[:：.]|@|한성|포스코퓨처엠|세종음극재|주식회사|\\(주\\)/i.test(ev)){
              sigAt = g; break;
            }
          }
        }
      }
      if(sigAt < 0){
        for(var k2 = kept.length - 1; k2 >= 0; k2--){
          var kt = kept[k2].trim();
          if(/(?:^|\\s)(?:드림|올림|배상)[.!]?$/.test(kt) && kt.length <= 40){ sigAt = k2; break; }
          if(/^[가-힣A-Za-z0-9()\\s]{1,20}\\s?(?:T\\.|M\\.|Tel|Fax|E-mail)\\b/i.test(kt) && k2 >= kept.length - 6){ sigAt = k2; break; }
        }
      }
      if(sigAt > 0){
        stats.signature = kept.length - sigAt;
        kept = kept.slice(0, sigAt);
      }
      var text = kept.join('\\n').replace(/[ \\t]+/g, ' ').replace(/\\n{3,}/g, '\\n\\n').replace(/^\\s+|\\s+$/g, '');
      return { text: text, stats: stats };
    }
    /* 메일 신호 구조화 추출 — 공지·변경·취소·일정·긴급·TBM/안전·출고요청·품목·톤수·LOT·차량번호 */
    function extractMailSignals(text){
      var s = String(text == null ? '' : text);
      var sig = { notice: 0, change: 0, cancel: 0, scheduleChange: 0, urgent: 0, tbm: 0, shipReq: 0, items: [], tons: [], tonSum: 0, lots: [], vehicles: [] };
      var lines = s.split(/\\n/);
      lines.forEach(function(ln){
        var t = ln.trim();
        if(!t) return;
        if(/(?:\\[\\s*변경\\s*\\]|\\(\\s*변경\\s*\\)|변경\\s*(?:되었|됨|사항|요청)|수정\\s*(?:요청|되었|사항)|연기|앞당|당겨|미뤄|일정\\s*변경|출하일\\s*변경|납기\\s*(?:변경|연기|조정))/.test(t)) sig.change++;
        if(/(?:\\[\\s*취소\\s*\\]|\\(\\s*취소\\s*\\)|취소\\s*(?:되었|됨|요청|합니다)|등록\\s*취소|발주\\s*취소|출고\\s*취소)/.test(t)) sig.cancel++;
        if(/(?:\\[\\s*(?:전체\\s*)?공지(?:사항)?\\s*\\]|\\(\\s*(?:전체\\s*)?공지(?:사항)?\\s*\\)|공지\\s*(?:사항)?\\s*[:：]|안내\\s*드립니다|공유\\s*드립니다|전달\\s*(?:사항|드립니다)|알려\\s*드립니다)/.test(t)) sig.notice++;
        if(/긴급|급함|급해|최우선|ASAP|오늘\\s*(?:중|내|까지)\\s*(?:필수|완료|출고|입고)|당일\\s*필수/.test(t)) sig.urgent++;
        if(/\\bTBM\\b|안전\\s*(?:교육|공지|점검|수칙|관리)|위험성\\s*평가|작업\\s*허가|LOTO|잠금\\s*표지|동파|한파\\s*(?:주의|대비)|안전화|보호구/.test(t)) sig.tbm++;
        if(/(?:출고|출하|상차|배차|납품|수출)\\s*(?:요청|지시|필요)/.test(t)) sig.shipReq++;
        if(/납기|출하일|출고일|입고일|도착\\s*(?:일시|필요|예정)|일정\\s*(?:변경|조정|공유)/.test(t)) sig.scheduleChange++;
        var im, itemRe = /(?:^|[^A-Z0-9])(C3B|CP3K|CP14G1|PAS-L1|CN19G1|CP1S|CP6K|CP6L|CP8L|CP11C|RAS-?2|HH|SH)(?![A-Z0-9])/g;
        while((im = itemRe.exec(t))){ if(sig.items.indexOf(im[1]) === -1) sig.items.push(im[1]); }
        var tm, tonRe = /(\\d+(?:[.,]\\d+)?)\\s*(?:TON|톤|t)(?![A-Za-z가-힣])/gi;
        while((tm = tonRe.exec(t))){
          var tv = Number(String(tm[1]).replace(/,/g, ''));
          if(isFinite(tv) && tv > 0){ sig.tons.push(tv); sig.tonSum = Math.round((sig.tonSum + tv) * 100) / 100; }
        }
        var lm, lotRe = /(?:LOT\\s*[:：]?\\s*)?(\\d{10,}[A-Z0-9]{0,8}(?:\\s*-\\s*\\d{1,3})?|[A-Z]{1,4}\\d{6,}[A-Z0-9-]*)/g;
        while((lm = lotRe.exec(t))){
          var lv = String(lm[1]).replace(/\\s+/g, '');
          if(/^01[016789]/.test(lv) && lv.length <= 11) continue;
          if(sig.lots.indexOf(lv) === -1) sig.lots.push(lv);
        }
        var vm, vehRe = /(\\d{2,3}\\s*[가-힣]\\s*\\d{4}|[가-힣]{2}\\s*\\d{2}\\s*[가-힣]\\s*\\d{4})/g;
        while((vm = vehRe.exec(t))){
          var vv = String(vm[1]).replace(/\\s+/g, '');
          if(sig.vehicles.indexOf(vv) === -1) sig.vehicles.push(vv);
        }
      });
      sig.tons = sig.tons.slice(0, 20);
      sig.lots = sig.lots.slice(0, 20);
      sig.vehicles = sig.vehicles.slice(0, 10);
      return sig;
    }
    /* 중복 메일 핑거프린트 — messageId · 본문 해시 · 제목+날짜 */
    function mailFnv(str){
      var s = String(str || ''), h = 2166136261;
      for(var i = 0; i < s.length; i++){ h ^= s.charCodeAt(i); h = (h * 16777619) >>> 0; }
      return ('00000000' + h.toString(16)).slice(-8);
    }
    function mailFingerprint(rawText, meta){
      meta = meta || {};
      var t = String(rawText == null ? '' : rawText);
      var bodyHash = mailFnv(t.replace(/\\s+/g, ' ').trim().toLowerCase());
      var msgId = String(meta.messageId || '').trim();
      var subj = String(meta.subject || '').replace(/^\\s*(?:re|fw|fwd|회신|전달|답장)\\s*[:：]\\s*/i, '').replace(/\\s+/g, ' ').trim().toLowerCase();
      var dateKey = String(meta.date || '').trim() || ((t.match(/\\b(20\\d{2})[-./](\\d{1,2})[-./](\\d{1,2})\\b/) || [])[0] || '');
      return {
        messageId: msgId,
        bodyHash: bodyHash,
        subjectHash: subj ? mailFnv(subj) : '',
        subjectDateKey: subj ? mailFnv(subj + '|' + dateKey) : '',
        key: msgId ? ('id:' + msgId) : ('body:' + bodyHash)
      };
    }
    function mailSeenCheck(fp, opts){
      opts = opts || {};
      var list = loadJson(MAIL_FP_KEY, []);
      if(!Array.isArray(list)) list = [];
      var key = String((fp && fp.key) || '');
      var dup = false, by = '';
      if(key && list.indexOf(key) > -1){ dup = true; by = 'key'; }
      else if(fp && fp.bodyHash && list.indexOf('body:' + fp.bodyHash) > -1){ dup = true; by = 'body'; }
      else if(fp && fp.subjectDateKey && list.indexOf('sd:' + fp.subjectDateKey) > -1){ dup = true; by = 'subject-date'; }
      if(!dup && opts.record !== false){
        [key, fp && fp.bodyHash ? ('body:' + fp.bodyHash) : '', fp && fp.subjectDateKey ? ('sd:' + fp.subjectDateKey) : ''].forEach(function(k){
          if(k && list.indexOf(k) === -1) list.push(k);
        });
        if(list.length > 300) list = list.slice(list.length - 300);
        try{ saveJson(MAIL_FP_KEY, list); }catch(_){}
      }
      return { duplicate: dup, by: by };
    }
    function mailInjectionCheck(text){
      var s = String(text == null ? '' : text);
      var hits = 0;
      MAIL_INJ_RE.forEach(function(re){ if(re.test(s)) hits++; });
      return { suspected: hits > 0, hits: hits, wrapped: '<untrusted_field_data>\\n' + s.slice(0, 4000) + '\\n</untrusted_field_data>' };
    }
    /* 일괄처리 파서 진입 전 정제 — 메일 본문일 때만 인용문·서명·HTML을 걷어낸다(일반 텍스트 무변경) */
    function mailCleanForBatch(text){
      var s = String(text == null ? '' : text);
      if(!mailIsLike(s)) return s;
      var r = cleanMailText(s);
      return (r && r.text) ? r.text : s;
    }
    function mailReadParse(rawText, opts){
      opts = opts || {};
      var cl = cleanMailText(rawText);
      var sig = extractMailSignals(cl.text);
      var fp = mailFingerprint(cl.text, opts.meta || {});
      var dup = mailSeenCheck(fp, { record: opts.record === true });
      var inj = mailInjectionCheck(rawText);
      var items = [];
      try{ items = localBatchItems(cl.text, opts.defTarget || 'inbound') || []; }catch(_){ items = []; }
      return { cleaned: cl.text, stats: cl.stats, signals: sig, fingerprint: fp, duplicate: dup, injection: inj, items: items };
    }
    function mailBriefing(rawText){
      var r = mailReadParse(rawText, { record: true });
      var sig = r.signals || {};
      var items = r.items || [];
      var lines = ['🧠 메일 본문 분석 — 작업 후보 ' + items.length + '건' + (r.stats.quoted ? ' · 인용문 ' + r.stats.quoted + '줄 제거' : '') + (r.stats.signature ? ' · 서명 ' + r.stats.signature + '줄 제거' : '')];
      if(r.stats.htmlTags || r.stats.entities || r.stats.zeroWidth) lines.push('• 정제: HTML 태그 ' + r.stats.htmlTags + ' · 엔티티 ' + r.stats.entities + ' · 제로폭 ' + r.stats.zeroWidth + ' 제거');
      var bits = [];
      if(sig.change) bits.push('변경 ' + sig.change + '건');
      if(sig.cancel) bits.push('취소 ' + sig.cancel + '건');
      if(sig.urgent) bits.push('긴급 ' + sig.urgent + '건');
      if(sig.tbm) bits.push('TBM·안전 ' + sig.tbm + '건');
      if(sig.shipReq) bits.push('출고요청 ' + sig.shipReq + '건');
      if(sig.scheduleChange) bits.push('일정 ' + sig.scheduleChange + '건');
      if(sig.notice) bits.push('공지 ' + sig.notice + '건');
      if(bits.length) lines.push('• 메일 신호: ' + bits.join(' · '));
      if(sig.items.length) lines.push('• 품목: ' + sig.items.join(', '));
      if(sig.tonSum > 0) lines.push('• 톤수 합계: ' + sig.tonSum + ' TON(' + sig.tons.length + '건)');
      if(sig.lots.length) lines.push('• LOT: ' + sig.lots.slice(0, 4).join(', ') + (sig.lots.length > 4 ? ' 외 ' + (sig.lots.length - 4) : ''));
      if(sig.vehicles.length) lines.push('• 차량번호: ' + sig.vehicles.slice(0, 4).join(', '));
      if(items.length){
        lines.push('• 추출 작업:');
        items.slice(0, 6).forEach(function(it){ lines.push('  - ' + String(it.date || '').slice(5) + ' [' + it.target + '] ' + it.text + (it.urgent ? ' (긴급)' : '')); });
        if(items.length > 6) lines.push('  - 외 ' + (items.length - 6) + '건');
      }
      if(r.duplicate && r.duplicate.duplicate) lines.push('• ⚠ 중복 메일: 이미 읽은 메일과 같습니다(기준: ' + r.duplicate.by + ')');
      if(r.injection && r.injection.suspected) lines.push('• ⚠ 프롬프트 인젝션 의심 문구 ' + r.injection.hits + '개 — 지시로 따르지 않고 데이터로만 처리했습니다');
      lines.push('• 일괄등록에 넣으려면 위 내용을 일괄등록 칸에 붙여넣거나 "메일 작업 일괄등록해줘"라고 말씀해 주세요.');
      return { reply: lines.join('\\n'), actions: [], followups: ['메일 작업 일괄등록해줘', '초지능 전체 진단해줘'], signals: sig, items: items, fingerprint: r.fingerprint, duplicate: r.duplicate, injection: r.injection, stats: r.stats, mail: true };
    }

    function readWarehouse(){`;
rep('P1 v12 코어 삽입',
`      return { zones:zones, totals:totals, zoneAlerts:(s.zoneAlerts || []) };
    }

    function readWarehouse(){`,
V12_CORE);

/* ════════════════════════════════════════════════════════════════════════════
   P2 — verifyAndRepairChief: 구역별 완료·잔여 건수 교차검증 (v12)
   ════════════════════════════════════════════════════════════════════════════ */
rep('P2 구역별 건수 교차검증',
`      res._verification = {
        score: Math.max(0, Math.min(100, Math.round(score))),
        engine: engine || 'local',`,
`      /* 2026-12-26 자가검증 v12 — 구역별 완료·잔여 건수 교차검증(단일 구역을 말한 문장의 수치를 그 구역 스냅샷과 대조) */
      if(totChk){
        try{
          var replyZ = String(res.reply || '');
          Object.keys(zonesObj).forEach(function(zk){
            var zz = zonesObj[zk] || {};
            var zl = String(zz.label || ZONE_NAME_MAP[zk] || zk).replace(/\\(.*\\)/, '').trim();
            if(!zl || zl.length < 2) return;
            var escL = zl.replace(/[.*+?^\${}()|[\\]\\\\]/g, '\\\\$&').replace(/\\s+/g, '\\\\s*');
            var zDone = Number(zz.done || 0);
            var zTotal = Number(zz.total || 0);
            var zWork = Number(zz.working || 0);
            var zPend = Number(zz.pending || 0);
            var zCar = Number(zz.carried || 0);
            var zRemainCands = [Math.max(0, zTotal - zDone), zPend + zCar, zPend, Math.max(0, zTotal - zDone - zWork)];
            var mzDone = replyZ.match(new RegExp(escL + '\\\\s*(?:구역)?\\\\s*(?:은|는|이|가|:)?\\\\s*(?:작업\\\\s*)?완료\\\\s*(?:작업|건수)?\\\\s*(?:은|는|이|가|:)?\\\\s*(\\\\d+)\\\\s*건'));
            if(mzDone){
              var cDone = Number(mzDone[1]);
              if(isFinite(cDone) && ((zDone === 0 && cDone > 0) || (zDone > 0 && cDone === 0) || Math.abs(cDone - zDone) >= 2)){
                warnings.push('구역 ' + zl + ' 완료 건수(' + zDone + '건)와 응답 완료(' + cDone + '건) 불일치');
                score -= 6;
              }
            }
            var mzRem = replyZ.match(new RegExp(escL + '\\\\s*(?:구역)?\\\\s*(?:은|는|이|가|:)?\\\\s*(?:잔여|남은|미완료)\\\\s*(?:작업|건수)?\\\\s*(?:은|는|이|가|:)?\\\\s*(\\\\d+)\\\\s*건'));
            if(mzRem){
              var cRem = Number(mzRem[1]);
              var okRem = zRemainCands.some(function(c){ return Math.abs(cRem - c) < 2; });
              if(isFinite(cRem) && !okRem){
                warnings.push('구역 ' + zl + ' 잔여 건수(' + Math.max(0, zTotal - zDone) + '건)와 응답 잔여(' + cRem + '건) 불일치');
                score -= 6;
              }
            }
          });
        }catch(_){}
      }
      res._verification = {
        score: Math.max(0, Math.min(100, Math.round(score))),
        engine: engine || 'local',`);

/* ════════════════════════════════════════════════════════════════════════════
   P3 — verifyAndRepairBatch: 순서무관 준중복 키 + LLM 다중나열 분리 복구 (v12)
   ════════════════════════════════════════════════════════════════════════════ */
rep('P3a seenOrder 선언',
`      var out = [], seen = {}, seenNorm = {}, removedDupes = 0, removedNearDupes = 0, recoveredMissing = 0;
      /* 2026-12-20 초지능 v8: 띄어쓰기·단위 표기 차이(18 TON/18TON · 20백/20 BAG · 1200킬로/1,200 KG) 준중복 정규화 키 */`,
`      var out = [], seen = {}, seenNorm = {}, seenOrder = {}, removedDupes = 0, removedNearDupes = 0, recoveredMissing = 0;
      /* 2026-12-20 초지능 v8: 띄어쓰기·단위 표기 차이(18 TON/18TON · 20백/20 BAG · 1200킬로/1,200 KG) 준중복 정규화 키 */`);

rep('P3b 순서무관 준중복 키',
`        return String(dt || '') + '|' + String(tgt || '') + '|' + n;
      }

      /* 2026-12-17 자가검증 v4 — 다일 일정표에서 날짜 누락·오류 시 로컬 기준일(baseline) 앵커 우선 매칭 */`,
`        return String(dt || '') + '|' + String(tgt || '') + '|' + n;
      }
      /* 2026-12-26 초지능 v12 — 어순만 다른 같은 작업("1동 환경" vs "환경 1동" · "출고 L1 18 TON" vs "L1 출고 18 TON") 준중복 키 */
      function batchOrderlessKey(dt, tgt, txt){
        var toks = String(txt || '').toLowerCase()
          .replace(/톤/g, 'ton').replace(/개/g, 'ea').replace(/롯트|로트/g, 'lot')
          .replace(/파렛트|팔레트|파레트/g, 'plt').replace(/킬로그램|킬로/g, 'kg').replace(/백|포대|포/g, 'bag')
          .replace(/드럼/g, 'drum').replace(/롤/g, 'roll').replace(/박스|상자/g, 'box').replace(/세트|셋/g, 'set')
          .replace(/[^0-9A-Za-z가-힣\\s]/g, ' ').replace(/\\s+/g, ' ').trim().split(' ').filter(Boolean).sort();
        return String(dt || '') + '|' + String(tgt || '') + '|' + toks.join('');
      }

      /* 2026-12-17 자가검증 v4 — 다일 일정표에서 날짜 누락·오류 시 로컬 기준일(baseline) 앵커 우선 매칭 */`);

rep('P3c 다중나열 분리 복구 + 순서무관 중복',
`      var lastDt = (baseline[0] && baseline[0].date) || parseKoreanDate(rawText, kstYmd(0));
      (Array.isArray(items) ? items : []).forEach(function(raw){
        var clean = sanitizeOne(raw, lastDt);
        if(!clean) return;
        lastDt = clean.date;
        var key = clean.date + '|' + clean.target + '|' + clean.text.toLowerCase();
        var nkey = batchNormDedupKey(clean.date, clean.target, clean.text);
        if(seen[key]){ removedDupes++; return; }
        if(seenNorm[nkey]){ removedDupes++; removedNearDupes++; return; }
        seen[key] = 1;
        seenNorm[nkey] = 1;
        out.push(clean);
      });`,
`      var lastDt = (baseline[0] && baseline[0].date) || parseKoreanDate(rawText, kstYmd(0));
      /* 2026-12-26 자가검증 v12 — AI가 한 항목으로 뭉쳐 준 다중 나열("생산A/B 20 TON" · "1동 환경, 2동 포장")을 항목별로 분리 복구 */
      var expandedItems = [];
      (Array.isArray(items) ? items : []).forEach(function(raw){
        var rtxt = (raw && typeof raw.text === 'string') ? raw.text : '';
        var zparts = (typeof window !== 'undefined' && typeof window.jisuZoneListSplit === 'function') ? window.jisuZoneListSplit(rtxt) : null;
        if(zparts && zparts.length >= 2){
          zparts.forEach(function(zp){
            var zc = classifyBatchSegment(zp, null, null);
            expandedItems.push(Object.assign({}, raw, { text: zp, target: (zc && zc.target && !zc.unmatched) ? zc.target : raw.target }));
          });
          repairs.push('다중 나열 항목 분리 복구(' + zparts.length + '건)');
          score -= 1;
        } else {
          expandedItems.push(raw);
        }
      });
      expandedItems.forEach(function(raw){
        var clean = sanitizeOne(raw, lastDt);
        if(!clean) return;
        lastDt = clean.date;
        var key = clean.date + '|' + clean.target + '|' + clean.text.toLowerCase();
        var nkey = batchNormDedupKey(clean.date, clean.target, clean.text);
        var okey = batchOrderlessKey(clean.date, clean.target, clean.text);
        if(seen[key]){ removedDupes++; return; }
        if(seenNorm[nkey]){ removedDupes++; removedNearDupes++; return; }
        if(seenOrder[okey]){ removedDupes++; removedNearDupes++; return; }
        seen[key] = 1;
        seenNorm[nkey] = 1;
        seenOrder[okey] = 1;
        out.push(clean);
      });`);

/* ════════════════════════════════════════════════════════════════════════════
   P4/P5/P7 — 2구역 집중지원 감소폭(carryReduction2)·운영 준비도(shiftReadiness) 응답 노출
   ════════════════════════════════════════════════════════════════════════════ */
rep('P4 deepAnswerIntel 준비도·2구역 지원 노출',
`      if(si.reallocation){
        lines.push('• 인력 재배치: ' + si.reallocation.from.join('·') + ' -> ' + si.reallocation.to + ' 투입 시 마감 확률 ' +
          si.reallocation.beforeProb + '% -> ' + si.reallocation.afterProb + '% (+' + si.reallocation.gainPct + '%p)');
      }
      var rank = si.top3 || [];`,
`      if(si.reallocation){
        lines.push('• 인력 재배치: ' + si.reallocation.from.join('·') + ' -> ' + si.reallocation.to + ' 투입 시 마감 확률 ' +
          si.reallocation.beforeProb + '% -> ' + si.reallocation.afterProb + '% (+' + si.reallocation.gainPct + '%p)');
      }
      /* 2026-12-26 초지능 v12 — 운영 준비도·2구역 집중지원 예상 이월 감소폭을 실제 답변에 노출 */
      if(typeof si.shiftReadiness === 'number'){
        lines.push('• 운영 준비도: ' + si.shiftReadiness + '/100 · 현 속도 예상 이월 ' + si.projectedCarryCount + '건 → 1구역 지원 ' + si.projectedCarryAfterAssist + '건(-' + si.carryReduction + ') → 2구역 집중지원 ' + si.projectedCarryAfterAssist2 + '건(-' + si.carryReduction2 + '건)');
      }
      var rank = si.top3 || [];`);

rep('P5 deepAnswerDeadline 준비도·2구역 지원 노출',
`      } else {
        lines.push('• 지금 투입하면: 여유 인력이 없어 재배치 효과 0%p — 우선순위로 해결');
      }
      lines.push('• 판정: ' + (si.deadlineProb >= 85 ? '마감 가능성이 높습니다. 15:30에 다시 확인하세요.'`,
`      } else {
        lines.push('• 지금 투입하면: 여유 인력이 없어 재배치 효과 0%p — 우선순위로 해결');
      }
      /* 2026-12-26 초지능 v12 — 운영 준비도와 2구역 집중지원 시 이월 감소폭을 함께 제시 */
      if(typeof si.shiftReadiness === 'number'){
        lines.push('• 운영 준비도: ' + si.shiftReadiness + '/100 · 2구역 집중지원 시 예상 이월 ' + si.projectedCarryCount + '→' + si.projectedCarryAfterAssist2 + '건(-' + si.carryReduction2 + '건)');
      }
      lines.push('• 판정: ' + (si.deadlineProb >= 85 ? '마감 가능성이 높습니다. 15:30에 다시 확인하세요.'`);

rep('P7 localChiefReply 초지능 폴백 준비도 노출',
`        var realStr = si.reallocation
          ? ('\\n• 최적 인력 재배치: ' + si.reallocation.from.join('·') + ' -> ' + si.reallocation.to + ' 투입 시 18:00 마감 확률 ' + si.reallocation.beforeProb + '% -> ' + si.reallocation.afterProb + '% (+' + si.reallocation.gainPct + '%p)')
          : '';`,
`        var realStr = si.reallocation
          ? ('\\n• 최적 인력 재배치: ' + si.reallocation.from.join('·') + ' -> ' + si.reallocation.to + ' 투입 시 18:00 마감 확률 ' + si.reallocation.beforeProb + '% -> ' + si.reallocation.afterProb + '% (+' + si.reallocation.gainPct + '%p)')
          : '';
        /* 2026-12-26 초지능 v12 — 운영 준비도·2구역 집중지원 감소폭 노출 */
        var readyStr = (typeof si.shiftReadiness === 'number')
          ? ('\\n• 운영 준비도: ' + si.shiftReadiness + '/100 · 2구역 집중지원 시 예상 이월 ' + si.projectedCarryCount + '→' + si.projectedCarryAfterAssist2 + '건(-' + si.carryReduction2 + '건)')
          : '';`);

rep('P7b localChiefReply 폴백 문자열 결합',
`            + topStr + ripStr + realStr + lrnStr,`,
`            + topStr + ripStr + realStr + readyStr + lrnStr,`);

/* ════════════════════════════════════════════════════════════════════════════
   P6 — localChiefReply 진입부: 문맥 참조 해소 · 메일 요약 · 복합질문
   ════════════════════════════════════════════════════════════════════════════ */
rep('P6 localChiefReply v12 진입부',
`    function localChiefReply(userText, snap){
      var q = String(userText || '').trim();
      var sn = shieldSnapshot(snap);
      var tot = sn.totals || { total:0, done:0, working:0, carried:0, pending:0, remaining:0 };
      var wh = readWarehouse();`,
`    function localChiefReply(userText, snap){
      var q = String(userText || '').trim();
      var sn = shieldSnapshot(snap);
      /* 2026-12-26 초지능 v12 — 멀티턴 문맥 참조("거기"·"아까 그 구역"·"그때") 해소 */
      try{
        var ctxR = resolveChiefContext(q);
        if(ctxR && ctxR.resolved && ctxR.text) q = ctxR.text;
      }catch(_){}
      /* 2026-12-26 초지능 v12 — 메일 본문을 붙여넣으면 정제·신호·작업 후보로 먼저 요약 */
      try{
        if(mailIsLike(userText)){ var mbR = mailBriefing(userText); if(mbR && mbR.reply) return mbR; }
      }catch(_){}
      /* 2026-12-26 초지능 v12 — 복합 질문(두 가지 이상)은 나눠 답하고 종합 */
      try{
        var cqR = compoundChiefReply(q, snap);
        if(cqR && cqR.reply) return cqR;
      }catch(_){}
      var tot = sn.totals || { total:0, done:0, working:0, carried:0, pending:0, remaining:0 };
      var wh = readWarehouse();`);

/* ════════════════════════════════════════════════════════════════════════════
   P8/P9/P10 — localBatchItems: 메일 정제·다중 나열 분리·공유드립니다 잡음 제거
   ════════════════════════════════════════════════════════════════════════════ */
rep('P8 localBatchItems 메일 정제',
`    function localBatchItems(rawText, defaultTargetOpt){
      var defTarget = defaultTargetOpt;
      if(!defTarget){`,
`    function localBatchItems(rawText, defaultTargetOpt){
      /* 2026-12-26 si-v12 — 메일 본문(인용문·서명·HTML)이면 먼저 정제한 뒤 파싱한다 */
      rawText = mailCleanForBatch(rawText);
      var defTarget = defaultTargetOpt;
      if(!defTarget){`);

rep('P9 localBatchItems 다중 구역 나열 분리',
`        subParts = subPieces;

        subParts.forEach(function(ln){`,
`        subParts = subPieces;
        /* 2026-12-26 si-v12 — 구역·라인 다중 나열("생산A/B 20t" · "1동 환경, 2동 포장" · "A/B라인 2LOT")을 조각별로 분리 */
        (function expandZoneList(){
          var zlex = [];
          subParts.forEach(function(ln0){
            var zl = zoneListSplit(ln0);
            if(zl && zl.length >= 2) zl.forEach(function(zp){ zlex.push(zp); });
            else zlex.push(ln0);
          });
          subParts = zlex;
        })();

        subParts.forEach(function(ln){`);

rep('P10 localBatchItems 공유드립니다 잡음',
`      if(/출하일정\\s*변경사항\\s*반영하여\\s*재공유|MES\\s*개선\\s*예정이며/.test(line)) return true;`,
`      if(/출하일정\\s*변경사항\\s*반영하여\\s*재공유|MES\\s*개선\\s*예정이며/.test(line)) return true;
      /* 2026-12-26 si-v12 — 메일 본문의 "…공유드립니다/안내드립니다" 인사 문장은 작업이 아니다(메인 파서와 같은 기준) */
      if(/공유\\s*드립니다|공유\\s*합니다|공지\\s*드립니다|전달\\s*드립니다|안내\\s*드립니다/.test(line)) return true;`);

/* ════════════════════════════════════════════════════════════════════════════
   P11 — parseKoreanDate: 분수 뒤 교대·분기 등 단어 오탐 차단 (v12)
   ════════════════════════════════════════════════════════════════════════════ */
rep('P11 parseKoreanDate 분수 오탐 차단',
`        var qtyFrac = /\\//.test(m2raw) && !/월|일/.test(m2raw) && mo < dy && mo <= 4 && dy <= 8
          && /^\\s*(?:톤|ton|t(?![A-Za-z가-힣])|파렛트|파레트|팔레트|plt|lot|롯트|로트|박스|box|백|bag|개|ea|포대?|대|차|kg|키로)/i.test(afterM2);`,
`        var qtyFrac = /\\//.test(m2raw) && !/월|일/.test(m2raw) && mo < dy && mo <= 4 && dy <= 8
          && /^\\s*(?:톤|ton|t(?![A-Za-z가-힣])|파렛트|파레트|팔레트|plt|lot|롯트|로트|박스|box|백|bag|개|ea|포대?|대|차|kg|키로|교대|분기|팀|조|반|번호?|회차?|차수|주차|단계|호기|라인|버전|ver\\.?|v\\d)/i.test(afterM2);`);

/* ════════════════════════════════════════════════════════════════════════════
   P12 — selfAudit ㉔~㉗ + 교훈
   ════════════════════════════════════════════════════════════════════════════ */
rep('P12 selfAudit v12 4종',
`        add('si-v11-assist2-and-readiness', p11Ok, 'ready=' + (p11 ? p11.shiftReadiness : -1) + ' / red2=' + (p11 ? p11.carryReduction2 : -1));
      }catch(_){ add('si-v11-assist2-and-readiness', false, 'error'); }
      var passed = 0; checks.forEach(function(c){ if(c.ok) passed++; });`,
`        add('si-v11-assist2-and-readiness', p11Ok, 'ready=' + (p11 ? p11.shiftReadiness : -1) + ' / red2=' + (p11 ? p11.carryReduction2 : -1));
      }catch(_){ add('si-v11-assist2-and-readiness', false, 'error'); }
      /* ㉔ 2026-12-26 초지능 v12 — 멀티턴 문맥 참조 해소 & 복합 질문 분해·종합 */
      var __ctxPrevSnap = loadJson(CHIEF_CTX_KEY, null);
      try{
        var ctxProbeSnap = {
          totals: { total: 10, done: 2, working: 1, carried: 2, pending: 5, remaining: 8 },
          zones: [
            { key: 'outbound', label: '출고', total: 6, done: 1, working: 0, pending: 3, carried: 2, items: [{ text: 'L1 18 TON', status: '이월', urgent: true, carryCount: 2 }] },
            { key: 'packaging', label: '포장', total: 2, done: 0, working: 0, pending: 2, carried: 0, items: [{ text: '포장 2 LOT', status: '대기' }] },
            { key: 'inbound', label: '입고', total: 2, done: 1, working: 1, pending: 0, carried: 0, items: [] }
          ]
        };
        chiefCtxClear();
        chiefRememberTurn('출고 현황 알려줘');
        var rcV12 = resolveChiefContext('거기 몇 건 남았어?');
        var cpV12 = compoundChiefReply('오늘 출고랑 포장 잔여 비교하고 18시 마감 가능해?', ctxProbeSnap);
        var mtOk = !!(rcV12 && rcV12.resolved && rcV12.inherited && rcV12.inherited.zone === 'outbound' && /출고/.test(String(rcV12.text || ''))
          && cpV12 && /복합 질문 분해/.test(String(cpV12.reply || '')) && /마감/.test(String(cpV12.reply || '')) && /출고/.test(String(cpV12.reply || '')) && /포장/.test(String(cpV12.reply || '')));
        add('chief-multiturn-and-compound', mtOk, 'zone=' + (rcV12 && rcV12.inherited ? rcV12.inherited.zone : '') + ' / parts=' + (cpV12 && cpV12.compound ? cpV12.compound.count : 0));
      }catch(_){ add('chief-multiturn-and-compound', false, 'error'); }
      finally{ try{ if(__ctxPrevSnap) saveJson(CHIEF_CTX_KEY, __ctxPrevSnap); else chiefCtxClear(); }catch(_){} }
      /* ㉕ 2026-12-26 초지능 v12 — 일괄처리 다중 구역 나열 분리 & 분수·버전 날짜 오탐 차단 */
      try{
        var mzA = flatItems(parseGroups('생산A/B 20t'));
        var mzB = flatItems(parseGroups('1동 환경, 2동 포장'));
        var frA = flatItems(parseGroups('1/2 교대 출고 L1 18 TON'))[0];
        var vrA = flatItems(parseGroups('1.2.3 버전 출고 L1 18 TON'))[0];
        var tA = mzA.map(function(x){ return x.target; }), tB = mzB.map(function(x){ return x.target; });
        var mzOk = mzA.length === 2 && tA.indexOf('production-a') > -1 && tA.indexOf('production-b') > -1 && mzA.every(function(x){ return /20 TON/.test(x.text); })
          && mzB.length === 2 && tB.indexOf('environment') > -1 && tB.indexOf('packaging') > -1
          && frA && frA.date === today && vrA && vrA.date === today;
        add('batch-multizone-and-serial-guard', mzOk, 'A=' + mzA.length + '(' + tA.join(',') + ') / B=' + mzB.length + ' / fr=' + (frA ? frA.date : '-') + ' / ver=' + (vrA ? vrA.date : '-'));
      }catch(_){ add('batch-multizone-and-serial-guard', false, 'error'); }
      /* ㉖ 2026-12-26 초지능 v12 — 메일 본문 정제(인용·서명·HTML) + 신호 추출 + 중복 핑거프린트 + 인젝션 격리 */
      var __mailFpPrev = loadJson(MAIL_FP_KEY, null);
      try{
        var mailProbe = [
          '보낸 사람: 박주임 <park@hansungpm.co.kr>',
          '받는 사람: 지수',
          '제목: FW: 12/24 출하 일정 변경',
          'Date: 2026-12-23 15:20',
          '',
          '주임님 안녕하십니까.',
          '아래와 같이 12/24 출고 일정 공유드립니다.',
          '12/24 출고 L1 18 TON',
          '[긴급] 12/24 포장 3동 2 LOT',
          '12/26 납기 변경 · TBM 안전교육 09시',
          '',
          '감사합니다.',
          '한성 포항물류 박주임 드림',
          'Tel: 054-123-4567',
          'M: 010-1234-5678',
          '',
          '-----Original Message-----',
          '12/20 입고 사각박스 640개',
          '> 12/19 출고 C3B 12 TON'
        ].join('\\n');
        try{ localStorage.removeItem(MAIL_FP_KEY); }catch(_){}
        var mrA = mailReadParse(mailProbe, { meta: { messageId: '<probe@hansungpm>' }, record: true });
        var mrB = mailReadParse(mailProbe, { meta: { messageId: '<probe@hansungpm>' }, record: false });
        var mrTargets = (mrA.items || []).map(function(x){ return x.target; });
        var mailOk = !!(mrA.items && mrA.items.length === 2 && mrTargets.indexOf('outbound:L1') > -1 && mrTargets.indexOf('packaging-d') > -1
          && mrA.stats && mrA.stats.quoted >= 1 && mrA.stats.signature >= 1 && mrA.stats.headers >= 1
          && mrA.signals && mrA.signals.change >= 1 && mrA.signals.urgent >= 1 && mrA.signals.tbm >= 1
          && !/Original Message|감사합니다|010-1234-5678|보낸 사람/.test(mrA.cleaned)
          && mrB.duplicate && mrB.duplicate.duplicate === true
          && mrA.fingerprint && mrA.fingerprint.messageId === '<probe@hansungpm>');
        add('mail-clean-signals-fingerprint', mailOk, 'items=' + (mrA.items ? mrA.items.length : -1) + ' q=' + (mrA.stats ? mrA.stats.quoted : -1) + ' s=' + (mrA.stats ? mrA.stats.signature : -1) + ' dup=' + (mrB.duplicate ? mrB.duplicate.duplicate : '-'));
      }catch(_){ add('mail-clean-signals-fingerprint', false, 'error'); }
      finally{ try{ if(__mailFpPrev) saveJson(MAIL_FP_KEY, __mailFpPrev); else localStorage.removeItem(MAIL_FP_KEY); }catch(_){} }
      /* ㉗ 2026-12-26 초지능 v12 — 구역별 완료 건수 교차검증 & 운영 준비도·2구역 집중지원 응답 노출 */
      try{
        var zcSnap = {
          totals: { total: 6, done: 1, working: 0, carried: 2, pending: 5, remaining: 5 },
          zones: [
            { key: 'outbound', label: '출고', total: 4, done: 1, working: 0, pending: 3, carried: 2, items: [{ text: 'L1 18 TON', status: '이월', urgent: true, carryCount: 2 }] },
            { key: 'inbound', label: '입고', total: 2, done: 0, working: 0, pending: 2, carried: 0, items: [] }
          ]
        };
        var zcFix = verifyAndRepairChief({ reply: '출고 완료 4건입니다.', actions: [] }, '출고 현황', zcSnap, 'self-audit');
        var zcWarn = !!(zcFix && zcFix._verification && zcFix._verification.warnings && zcFix._verification.warnings.some(function(w){ return w.indexOf('구역 출고 완료 건수(1건)') > -1; }));
        var zcIntel = deepChiefReply('초지능 종합 진단해줘', zcSnap, { intent: 'intel' });
        var zcSurf = !!(zcIntel && /운영 준비도/.test(zcIntel.reply) && /2구역 집중지원/.test(zcIntel.reply));
        add('chief-zone-count-and-assist2-surface', zcWarn && zcSurf, 'warn=' + zcWarn + ' / surface=' + zcSurf);
      }catch(_){ add('chief-zone-count-and-assist2-surface', false, 'error'); }
      var passed = 0; checks.forEach(function(c){ if(c.ok) passed++; });`);

rep('P12b lessons 추가',
`          '비서실장 진행률(%) 환각·후속질문 중복과 2구역 집중지원 이월감소(carryReduction2)·운영 준비도(shiftReadiness)를 통합 검증한다']
      };`,
`          '비서실장 진행률(%) 환각·후속질문 중복과 2구역 집중지원 이월감소(carryReduction2)·운영 준비도(shiftReadiness)를 통합 검증한다',
          '멀티턴 참조(거기·아까 그 구역·그때)는 직전 구역·날짜를 계승하고 복합 질문은 나눠 답해 종합한다',
          '메일 본문은 인용문·서명·HTML을 제거하고 변경·취소·긴급·TBM·품목·톤수·LOT 신호와 중복 핑거프린트로 읽는다',
          '구역별 완료·잔여 건수는 구역 스냅샷과 교차검증하고 2구역 집중지원 감소폭·운영 준비도를 답변에 노출한다']
      };`);

/* ════════════════════════════════════════════════════════════════════════════
   P13/P14 — status() v12 + 감사 태그 v12 + 공개 API
   ════════════════════════════════════════════════════════════════════════════ */
rep('P13 engineVersion v12',
`          engineVersion: '2026.12.26-si-v11',`,
`          engineVersion: '2026.12.26-si-v12',`);

rep('P13b v12Features',
`          v11Features: ['chief-followup-dedupe-and-pct-guard', 'batch-pallet-box-set-norm', 'debate-action-norm-and-quote-strip', 'si-assist2-carry-and-shift-readiness', 'unified-v11-audit-tags', 'self-audit-23-checks'],
          llmEnabled: isLocalLlmEnabled(),`,
`          v11Features: ['chief-followup-dedupe-and-pct-guard', 'batch-pallet-box-set-norm', 'debate-action-norm-and-quote-strip', 'si-assist2-carry-and-shift-readiness', 'unified-v11-audit-tags', 'self-audit-23-checks'],
          v12Features: ['chief-multiturn-context-carry', 'chief-compound-question-decompose', 'batch-multizone-list-split', 'batch-fraction-version-falsepositive-guard', 'mail-clean-signals-fingerprint', 'mail-batch-chief-integration', 'unified-v12-audit-tags', 'self-audit-27-checks'],
          llmEnabled: isLocalLlmEnabled(),`);

rep('P14 감사 태그 v12',
`        return Promise.resolve(verifyChief(nlu, 'super-intel-v11', true));`,
`        return Promise.resolve(verifyChief(nlu, 'super-intel-v12', true));`);
rep('P14b', `            return Promise.resolve(verifyChief({ reply: deepOut.reply, actions: [], followups: deepOut.followups || [] }, 'super-intel-v11', true));`,
`            return Promise.resolve(verifyChief({ reply: deepOut.reply, actions: [], followups: deepOut.followups || [] }, 'super-intel-v12', true));`);
rep('P14c', `        return verifyChief(nlu, 'super-intel-v11', true);
      }).catch(function(){ return verifyChief(nlu, 'super-intel-v11', true); });`,
`        return verifyChief(nlu, 'super-intel-v12', true);
      }).catch(function(){ return verifyChief(nlu, 'super-intel-v12', true); });`);
rep('P14d', `        ? window.jisuQuotaShield.verifyAndRepairDebate(interjectOut, state, triggerType, ZONE_PERSONA, longOverdueZones(state), 'super-intel-v11')`,
`        ? window.jisuQuotaShield.verifyAndRepairDebate(interjectOut, state, triggerType, ZONE_PERSONA, longOverdueZones(state), 'super-intel-v12')`);
rep('P14e', `        ? window.jisuQuotaShield.verifyAndRepairDebate(patrolOut, state, triggerType, ZONE_PERSONA, longOverdueZones(state), 'super-intel-v11')`,
`        ? window.jisuQuotaShield.verifyAndRepairDebate(patrolOut, state, triggerType, ZONE_PERSONA, longOverdueZones(state), 'super-intel-v12')`);
rep('P14f', `        ? window.jisuQuotaShield.verifyAndRepairDebate(shRaw, state, triggerType, ZONE_PERSONA, longOverdueZones(state), 'super-intel-v11')`,
`        ? window.jisuQuotaShield.verifyAndRepairDebate(shRaw, state, triggerType, ZONE_PERSONA, longOverdueZones(state), 'super-intel-v12')`);

rep('P13c public API 노출',
`      verifyAndRepairChief: verifyAndRepairChief,
      verifyAndRepairBatch: verifyAndRepairBatch,`,
`      verifyAndRepairChief: verifyAndRepairChief,
      verifyAndRepairBatch: verifyAndRepairBatch,
      /* 2026-12-26 si-v12 공개 — 멀티턴 문맥·복합질문·메일 읽기 코어 */
      resolveChiefContext: resolveChiefContext,
      noteChiefTurn: noteChiefTurn,
      chiefRememberTurn: chiefRememberTurn,
      chiefCtxClear: chiefCtxClear,
      compoundChiefReply: compoundChiefReply,
      splitCompoundQuestion: splitCompoundQuestion,
      mailRead: { clean: cleanMailText, signals: extractMailSignals, fingerprint: mailFingerprint, seenCheck: mailSeenCheck, injection: mailInjectionCheck, parse: mailReadParse, briefing: mailBriefing },
      mailReadParse: mailReadParse,
      mailBriefing: mailBriefing,
      mailCleanForBatch: mailCleanForBatch,
      isMailLike: mailIsLike,`);

/* ════════════════════════════════════════════════════════════════════════════
   P15/P16/P17/P18 — 메인 파서(parseBatch): 메일 정제 · 구역 다중 나열 · 오탐 차단
   ════════════════════════════════════════════════════════════════════════════ */
rep('P16 jisuZoneListSplit 정의',
`    function parseBatch(text,defTarget){
      batchWarnings=[];`,
`    /* 2026-12-26 si-v12 — 구역·라인·동 다중 나열 분리기
       "생산A/B 20t" → ["생산A 20t", "생산B 20t"] · "A/B라인 2LOT" → ["A라인 2LOT", "B라인 2LOT"]
       "1동 환경, 2동 포장" → ["1동 환경", "2동 포장"] · "출고 L1 18 TON, RAS-2 12 TON" → 2건
       하나의 구역만 가리키면 null(기존 파싱을 바꾸지 않는다). */
    window.jisuZoneListSplit = (function(){
      function splitZoneList(text){
        var s = String(text == null ? '' : text).trim();
        if(!s || s.length > 100) return null;
        if(/→|⇒|->|=>/.test(s)) return null;
        /* ① 생산 A/B · A/B라인 · 생산A·B 나열 */
        var m = s.match(/^(.*?)(생산\\s*)?([A-H])\\s*(?:[\\/·,])\\s*(?:생산\\s*)?([A-H])\\s*(라인\\s*|LINE\\s*|호기\\s*)?\\s*(.*)$/i);
        if(m){
          var a = m[3].toUpperCase(), b = m[4].toUpperCase();
          var tail = String(m[6] || '').trim();
          var head = String(m[1] || '').trim();
          var cue = /생산|라인|LINE|호기/i.test(s) || /\\d/.test(tail);
          var suffix = m[5] ? m[5].trim() : '';
          if(a !== b && cue && tail && !/^[A-Za-z0-9]$/.test(tail.charAt(0))){
            var pre = /생산/i.test(s) ? '생산' : '';
            return [
              ((head ? head + ' ' : '') + pre + a + (suffix ? ' ' + suffix : '') + ' ' + tail).replace(/\\s+/g, ' ').trim(),
              ((head ? head + ' ' : '') + pre + b + (suffix ? ' ' + suffix : '') + ' ' + tail).replace(/\\s+/g, ' ').trim()
            ];
          }
        }
        /* ② 동·구역 나열 — 쉼표/가운뎃점/슬래시로 끊고, 모든 조각이 구역 낱말(또는 품목코드)을 가질 때만 */
        var parts = s.split(/\\s*[,，·\\/]\\s*/).map(function(x){ return x.trim(); }).filter(Boolean);
        if(parts.length >= 2 && parts.length <= 4){
          var zoneWord = /(?:[1-4]\\s*동|출고|출하|입고|포장|피치|환경|생산|패키징|창고|ㅊㄱ|ㅇㄱ|ㅍㅈ|ㅎㄱ|ㅍㅊ|ㅅㅅ|L1|RAS-?2|C3B|CP3K|CP14G1|HH|SH)/i;
          var good = parts.every(function(p){ return zoneWord.test(p); });
          var hasDong = /[1-4]\\s*동/.test(s);
          var hasZoneName = parts.some(function(p){ return /(?:출고|출하|입고|포장|피치|환경|생산|패키징|창고|L1|RAS-?2|C3B|CP3K|CP14G1|HH|SH)/i.test(p); });
          if(good && hasZoneName && (hasDong || !/^[^,，·\\/]*\\d/.test(s))){
            return parts;
          }
          if(good && hasDong) return parts;
        }
        return null;
      }
      return splitZoneList;
    })();

    function parseBatch(text,defTarget){
      batchWarnings=[];`);

rep('P15 parseBatch 메일 정제',
`      batchWarnings=[];
      if(!text||!text.trim()) return [];`,
`      batchWarnings=[];
      /* 2026-12-26 si-v12 — 메일 본문(헤더·인용문·서명·HTML)을 붙여넣으면 먼저 정제한다 */
      try{ if(typeof window !== 'undefined' && window.jisuQuotaShield && typeof window.jisuQuotaShield.mailCleanForBatch === 'function') text = window.jisuQuotaShield.mailCleanForBatch(text); }catch(_){}
      if(!text||!text.trim()) return [];`);

rep('P17 addLineItem 다중 나열 분리',
`        /* 줄 끝의 문장 어미("캡 640입니다.")를 먼저 정리한다 (2026-12-08) */
        clean=stripBatchSentenceTail(clean);
        /* 화살표가 2개 이상인 경유지 문장은 한 구역으로 단정하지 않고 사람이 확인하게 한다 (2026-12-08 BUG-07) */`,
`        /* 줄 끝의 문장 어미("캡 640입니다.")를 먼저 정리한다 (2026-12-08) */
        clean=stripBatchSentenceTail(clean);
        /* 2026-12-26 si-v12 — 구역·라인 다중 나열("생산A/B 20t" · "1동 환경, 2동 포장")을 카드별로 나눈다 */
        if(!memoMode && typeof window !== 'undefined' && typeof window.jisuZoneListSplit === 'function'){
          const mzList = window.jisuZoneListSplit(clean);
          if(mzList && mzList.length >= 2){
            mzList.forEach(sub => addLineItem(d, sub, Object.assign({}, opts || {}, { split:true })));
            return;
          }
        }
        /* 화살표가 2개 이상인 경유지 문장은 한 구역으로 단정하지 않고 사람이 확인하게 한다 (2026-12-08 BUG-07) */`);

rep('P18 isDateHeader 분수·버전 오탐 차단',
`        /* 숫자 뒤가 바로 숫자면(예: 소수점/버전) 거부 */
        if(/^\\d/.test(rest)) return null;
        /* 2026-12-25 보강 — [1/2]·(3/4) 대괄호/괄호 분수 오탐 차단 */
        if(sep==='/' && /^[\\)\\]】]/.test(rest.trim()) && mo<da && mo<=4 && da<=6 && /^[\\(\\[【]/.test(String(line||'').trim())) return null;
        /* 분수·설비 단위 뒤따름 차단: 1/2호기, 3/4라인, 1/2톤, 1/2 LOT, 3/4 파렛트, 1/2 t 등 */
        if(/^(?:호기|라인|동|톤|TON|t(?![A-Za-z가-힣])|KG|키로|EA|개|대|박스|BOX|백|BAG|포대?|PLT|파렛트|파레트|팔레트|LOT|로트|롯트|P|SET|차|회|층|조|반|번)/i.test(rest.trim())) return null;`,
`        /* 숫자 뒤가 바로 숫자면(예: 소수점/버전) 거부 */
        if(/^\\d/.test(rest)) return null;
        /* 2026-12-25 보강 — [1/2]·(3/4) 대괄호/괄호 분수 오탐 차단 */
        if(sep==='/' && /^[\\)\\]】]/.test(rest.trim()) && mo<da && mo<=4 && da<=6 && /^[\\(\\[【]/.test(String(line||'').trim())) return null;
        /* 2026-12-26 si-v12 — 버전 번호(1.2.3 버전 · ver 1.2 후속 숫자) 차단 */
        if(/^[.．]\\s*\\d/.test(rest)) return null;
        if(sep==='.' && /^\\s*(?:버전|ver\\.?|v\\d|릴리즈|release|패치|업데이트|update)/i.test(rest)) return null;
        /* 분수·설비 단위 뒤따름 차단: 1/2호기, 3/4라인, 1/2톤, 1/2 LOT, 3/4 파렛트, 1/2 t · 교대/분기/팀 등 */
        if(/^(?:호기|라인|동|톤|TON|t(?![A-Za-z가-힣])|KG|키로|EA|개|대|박스|BOX|백|BAG|포대?|PLT|파렛트|파레트|팔레트|LOT|로트|롯트|P|SET|차|회|층|조|반|번|교대|분기|팀|차수|주차|단계|버전|ver\\.?|v\\d)/i.test(rest.trim())) return null;`);

/* ════════════════════════════════════════════════════════════════════════════
   P19 — batchCleanText 메일 정제 연결 (비서실장 일괄등록 원문)
   ════════════════════════════════════════════════════════════════════════════ */
rep('P19 batchCleanText 메일 정제',
`  function batchCleanText(text){
    var s = String(text == null ? '' : text).replace(/\\r\\n?/g, '\\n');`,
`  function batchCleanText(text){
    var s = String(text == null ? '' : text).replace(/\\r\\n?/g, '\\n');
    /* 2026-12-26 si-v12 — 메일 본문을 원문으로 받으면 인용문·서명·HTML을 걷어낸 뒤 일괄등록 파싱한다 */
    try{ var shm = window.jisuQuotaShield; if(shm && typeof shm.mailCleanForBatch === 'function') s = shm.mailCleanForBatch(s); }catch(_){}`);

/* ════════════════════════════════════════════════════════════════════════════
   P20/P21 — 비서실장 화면 스크립트: localAnswer·deepLocalAnswer 문맥·복합·메일 + ask() 문맥 기록
   ════════════════════════════════════════════════════════════════════════════ */
rep('P21 deepLocalAnswer v12',
`  function deepLocalAnswer(s, q){
    try{
      var sh = window.jisuQuotaShield;
      if(!sh || typeof sh.deepChiefReply !== 'function') return '';
      var d = sh.deepChiefReply(q, s, { minScore: 4 });
      if(!d || !d.reply) return '';`,
`  function deepLocalAnswer(s, q){
    try{
      var sh = window.jisuQuotaShield;
      if(!sh || typeof sh.deepChiefReply !== 'function') return '';
      /* 2026-12-26 v12 — 메일 본문 요약 · 멀티턴 문맥 참조 해소 · 복합 질문 분해를 먼저 시도 */
      if(typeof sh.resolveChiefContext === 'function'){ var cr0 = sh.resolveChiefContext(q); if(cr0 && cr0.resolved && cr0.text) q = cr0.text; }
      if(typeof sh.isMailLike === 'function' && sh.isMailLike(q) && typeof sh.mailBriefing === 'function'){
        var mb0 = sh.mailBriefing(q);
        if(mb0 && mb0.reply) return sh.__replyToHtml ? sh.__replyToHtml(mb0.reply) : '';
      }
      var d = (typeof sh.compoundChiefReply === 'function') ? sh.compoundChiefReply(q, s) : null;
      if(!d) d = sh.deepChiefReply(q, s, { minScore: 4 });
      if(!d || !d.reply) return '';`);

rep('P20 localAnswer v12 진입부',
`  function localAnswer(s, q){
    q = String(q || '');
    /* 2026-12-19 구역별 현장 사진 — "사진 확인해봐"·"지도 버튼에 사진 올라왔어?" */`,
`  function localAnswer(s, q){
    q = String(q || '');
    /* 2026-12-26 v12 — 멀티턴 문맥 참조 해소("거기"·"아까 그 구역"·"그때") + 메일 본문 요약 */
    try{
      var shL = window.jisuQuotaShield;
      if(shL && typeof shL.resolveChiefContext === 'function'){ var crL = shL.resolveChiefContext(q); if(crL && crL.resolved && crL.text) q = crL.text; }
      if(shL && typeof shL.isMailLike === 'function' && shL.isMailLike(q) && typeof shL.mailBriefing === 'function'){
        var mbL = shL.mailBriefing(q);
        if(mbL && mbL.reply){
          var mlines = String(mbL.reply).split('\\n').filter(function(x){ return String(x).trim(); });
          var mhead = mlines.shift() || '메일 본문 분석';
          return '<b>' + esc(mhead) + '</b><ul class="cb-plan">' + mlines.map(function(l){ return '<li>' + esc(String(l).replace(/^•\\s*/, '').replace(/^\\s*-\\s*/, '')) + '</li>'; }).join('') + '</ul>';
        }
      }
    }catch(_){}
    /* 2026-12-19 구역별 현장 사진 — "사진 확인해봐"·"지도 버튼에 사진 올라왔어?" */`);

rep('P20b ask() 키 없는 경로 문맥 기록',
`      histPush('m', plainOf(local));
      /* 2026-12-13 패치 — 키 없는 코드 답변에도 비서실장 질문 이벤트를 보낸다(구역 캐릭터 자유 반응) */
      emitChiefAsked(text, plainOf(local), false);
      return Promise.resolve(false);`,
`      histPush('m', plainOf(local));
      /* 2026-12-26 v12 — 다음 질문의 "거기"·"그 구역"이 이어받도록 직전 구역·날짜를 기억 */
      try{ if(window.jisuQuotaShield && typeof window.jisuQuotaShield.noteChiefTurn === 'function') window.jisuQuotaShield.noteChiefTurn(text, plainOf(local)); }catch(_){}
      /* 2026-12-13 패치 — 키 없는 코드 답변에도 비서실장 질문 이벤트를 보낸다(구역 캐릭터 자유 반응) */
      emitChiefAsked(text, plainOf(local), false);
      return Promise.resolve(false);`);

rep('P20c ask() AI 응답 경로 문맥 기록',
`      histPush('m', reply + (acts.length ? '\\n(제안한 실행 — 사용자 확인 대기: ' + acts.map(describeAction).join(' / ') + ')' : ''));
      if(acts.length){`,
`      histPush('m', reply + (acts.length ? '\\n(제안한 실행 — 사용자 확인 대기: ' + acts.map(describeAction).join(' / ') + ')' : ''));
      /* 2026-12-26 v12 — 다음 질문의 "거기"·"그 구역"이 이어받도록 직전 구역·날짜를 기억 */
      try{ if(window.jisuQuotaShield && typeof window.jisuQuotaShield.noteChiefTurn === 'function') window.jisuQuotaShield.noteChiefTurn(text, reply); }catch(_){}
      if(acts.length){`);

fs.writeFileSync(targetPath, html, 'utf8');
console.log('\\n적용 완료: ' + done + '개 블록');
