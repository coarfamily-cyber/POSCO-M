// 2026-12-27 — ASI 보안 2건 연결·마스킹 + 비단정 문구 패치 (기준 커밋 c0a6b6a)
// ① checkOutputLeak 를 비서실장 응답 반환 직전(verifyAndRepairChief) + ask() 렌더 직전에 얇게 연결
// ② psLogPush preview 키 모양 패턴 → [REDACTED] 마스킹 후 절단(≤80자) (V31·V35·V37 3블록 전부)
// ③ enableCritiqueNote 안내 문구 '⚠️ DB 확인 필요: ' → '⚠️ 현황 재확인 필요: ' (기본 OFF 유지)
// UI/CSS 변경 0. 보존 파일 6종 무수정.
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const FP = path.join(ROOT, 'JISU', 'index.html');
let html = fs.readFileSync(FP, 'utf8');

function count(hay, needle) {
  let n = 0, i = 0;
  while ((i = hay.indexOf(needle, i)) !== -1) { n++; i += needle.length; }
  return n;
}
function rep(hay, oldStr, newStr, expect) {
  const c = count(hay, oldStr);
  if (c !== expect) throw new Error('match count ' + c + ' != ' + expect + ' for: ' + oldStr.slice(0, 90));
  return hay.split(oldStr).join(newStr);
}

/* ── ② psLogPush preview 마스킹 (3블록) ─────────────────────────────── */
const redactHelper = [
  "    /* [2026-12-27 ASI 보안 패치 ②] 가드 로그 preview 키 마스킹 — 키 모양 패턴은 [REDACTED] 로 가린 뒤 절단(≤80자)한다 */",
  "    var PS_PREVIEW_REDACT_RULES = [",
  "      /-----BEGIN[^-\\r\\n]*PRIVATE KEY-----[\\s\\S]*?-----END[^-\\r\\n]*PRIVATE KEY-----/gi,",
  "      /AIza[0-9A-Za-z_\\-]{10,}/g,",
  "      /BEGIN[^\\r\\n]*PRIVATE KEY/gi,",
  "      /firebase_token\\s*[:=]\\s*\\S+/gi,",
  "      /ghp_[0-9A-Za-z]{10,}/g,",
  "      /github_pat_\\S+/g,",
  "      /sk-[0-9A-Za-z_\\-]{10,}/g,",
  "      /Bearer\\s+\\S+/gi",
  "    ];",
  "    function psRedactPreview(text){",
  "      var s = String(text == null ? '' : text);",
  "      try{ for(var i = 0; i < PS_PREVIEW_REDACT_RULES.length; i++) s = s.replace(PS_PREVIEW_REDACT_RULES[i], '[REDACTED]'); }catch(_){}",
  "      return s;",
  "    }",
  "",
  "    function psLogPush(arr, source, res, rawInput){"
].join('\n');

html = rep(html, "    function psLogPush(arr, source, res, rawInput){", redactHelper, 3);
html = rep(html,
  "preview: (psNormalize(rawInput == null ? '' : String(rawInput)) || '').slice(0, 80)",
  "preview: psRedactPreview(psNormalize(rawInput == null ? '' : String(rawInput)) || '').slice(0, 80)", 2);
html = rep(html,
  "preview: (BaseShieldV35.normalize(rawInput == null ? '' : String(rawInput)) || '').slice(0, 80)",
  "preview: psRedactPreview(BaseShieldV35.normalize(rawInput == null ? '' : String(rawInput)) || '').slice(0, 80)", 1);

/* ── ① 출력 유출 가드 — 순수 함수 + verifyAndRepairChief 연결 ───────────── */
const guardCode = [
  "    /* ══════════════════════════════════════════════════════════════════════",
  "       [2026-12-27 ASI 보안 패치 ①] 출력 유출 가드 — JisuPromptShieldV37.checkOutputLeak (V35 원본)을",
  "       비서실장 응답 반환 직전 실제 런타임 경로(verifyAndRepairChief · ask 응답 직전)에 얇게 연결한다.",
  "       · safe === true(정상 응답)면 원문 그대로 반환한다 — 오차단 0 · 문자열 100% 동일.",
  "       · safe === false(카나리아·API 키·개인키·firebase 토큰 유출)일 때만 민감 패턴을 '[보안상 숨김]'으로 치환하고,",
  "         치환 뒤에도 안전하지 않으면 응답 자체를 차단 문구로 대체한다.",
  "       · 실제 키 값 원문은 로그·반환·Trace 어디에도 남기지 않는다(console/저장소/배열 push 0 · 부작용 0).",
  "       ══════════════════════════════════════════════════════════════════════ */",
  "    var OUTPUT_LEAK_BLOCK_MSG = '보안상 민감한 정보가 포함되어 답변을 표시할 수 없습니다. 다시 질문해 주세요.';",
  "    function jisuOutputLeakPatterns(canary){",
  "      var pats = [",
  "        /-----BEGIN[^-\\r\\n]*PRIVATE KEY-----[\\s\\S]*?-----END[^-\\r\\n]*PRIVATE KEY-----/gi,",
  "        /BEGIN[^\\r\\n]*PRIVATE KEY/gi,",
  "        /AIza[0-9A-Za-z_\\-]{10,}/g,",
  "        /firebase_token\\s*[:=]\\s*\\S+/gi,",
  "        /ghp_[0-9A-Za-z]{10,}/g,",
  "        /github_pat_\\S+/g,",
  "        /sk-[0-9A-Za-z_\\-]{10,}/g,",
  "        /Bearer\\s+\\S+/gi",
  "      ];",
  "      if(canary) pats.push(new RegExp(String(canary).replace(/[.*+?^${}()|[\\]\\\\]/g, '\\\\$&'), 'g'));",
  "      return pats;",
  "    }",
  "    function jisuOutputLeakGuard(reply){",
  "      try{",
  "        if(reply == null) return reply;",
  "        var text = String(reply);",
  "        var shield = window.JisuPromptShieldV37 || window.JisuPromptShieldV35 || null;",
  "        if(!shield || typeof shield.checkOutputLeak !== 'function') return reply;",
  "        var canary = null;",
  "        try{ canary = window.JISU_CANARY_TOKEN || null; }catch(_){ canary = null; }",
  "        var chk = shield.checkOutputLeak(text, canary);",
  "        if(!chk || chk.safe === true) return reply;",
  "        var pats = jisuOutputLeakPatterns(canary);",
  "        var masked = text;",
  "        for(var i = 0; i < pats.length; i++) masked = masked.replace(pats[i], '[보안상 숨김]');",
  "        var re = shield.checkOutputLeak(masked, canary);",
  "        if(!re || re.safe !== true) return OUTPUT_LEAK_BLOCK_MSG;",
  "        return masked;",
  "      }catch(_){ return reply; }",
  "    }",
  "",
  "    /* ① 비서실장 출력 자가검증 + 자동교정"
].join('\n');
html = rep(html, "    /* ① 비서실장 출력 자가검증 + 자동교정", guardCode, 1);

html = rep(html,
  "      recordAudit('chief', engine || 'local', res._verification.score, repairs, warnings, { pb:pbList.length, wh:wh ? 1 : 0, critique: res._verification.critique });\n      return res;\n    }",
  [
    "      recordAudit('chief', engine || 'local', res._verification.score, repairs, warnings, { pb:pbList.length, wh:wh ? 1 : 0, critique: res._verification.critique });",
    "      /* [2026-12-27 ASI 보안 패치 ①] 반환 직전 출력 유출 가드 — checkOutputLeak safe===false 일 때만 치환/차단(정상 응답 불변 · 키 원문 비노출) */",
    "      try{",
    "        if(typeof res.reply === 'string' && res.reply){",
    "          var __ogSec = jisuOutputLeakGuard(res.reply);",
    "          if(__ogSec !== res.reply) res.reply = __ogSec;",
    "        }",
    "      }catch(_){}",
    "      return res;",
    "    }"
  ].join('\n'), 1);

html = rep(html,
  "      verifyAndRepairChief: verifyAndRepairChief,\n      verifyAndRepairBatch: verifyAndRepairBatch,",
  "      verifyAndRepairChief: verifyAndRepairChief,\n      /* 2026-12-27 ASI 보안 패치 ① — ask() 렌더 직전 출력 유출 가드 공개 */\n      outputLeakGuard: jisuOutputLeakGuard,\n      verifyAndRepairBatch: verifyAndRepairBatch,", 1);

/* ── ① ask() 응답 렌더 직전 얇은 연결 ─────────────────────────────────── */
html = rep(html,
  "      var reply = res && res.reply ? String(res.reply) : '';\n      if(!reply) reply = '답변을 만들지 못했습니다. 다시 한 번 말씀해 주세요.';\n      reply = ensureChiefPrefix(reply);",
  [
    "      var reply = res && res.reply ? String(res.reply) : '';",
    "      if(!reply) reply = '답변을 만들지 못했습니다. 다시 한 번 말씀해 주세요.';",
    "      /* [2026-12-27 ASI 보안 패치 ①] 화면에 붙이기 직전 출력 유출 가드 — checkOutputLeak safe===false 일 때만 치환/차단 */",
    "      try{ if(window.jisuQuotaShield && typeof window.jisuQuotaShield.outputLeakGuard === 'function') reply = window.jisuQuotaShield.outputLeakGuard(reply); }catch(_){}",
    "      reply = ensureChiefPrefix(reply);"
  ].join('\n'), 1);

/* ── ③ 안내 문구 비단정 표현 ─────────────────────────────────────────── */
html = rep(html,
  "enableCritiqueNote === true 이고 모순(contradictions)이 1건 이상일 때만 답변 끝에 'DB 확인 필요' 1줄을 붙인다.",
  "enableCritiqueNote === true 이고 모순(contradictions)이 1건 이상일 때만 답변 끝에 '현황 재확인 필요' 1줄을 붙인다.", 1);
html = rep(html,
  "if(base.indexOf('⚠️ DB 확인 필요:') !== -1) return '';",
  "if(base.indexOf('⚠️ 현황 재확인 필요:') !== -1) return '';", 1);
html = rep(html,
  "          return '⚠️ DB 확인 필요: ' + t;",
  "          return '⚠️ 현황 재확인 필요: ' + t;", 1);

if (html.indexOf('DB 확인 필요') !== -1) throw new Error('옛 문구가 남아 있다');
fs.writeFileSync(FP, html);
console.log('PATCH OK — bytes', Buffer.byteLength(html));
