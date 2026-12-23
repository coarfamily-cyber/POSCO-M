/* 지수 대시보드 인증 게이트 (1단계)
   · window.JISU_AUTH_GATE === true 일 때만 동작합니다. 기본값은 꺼짐이라 기존 화면·동기화에 영향이 없습니다.
   · 로그인하지 않으면 전체 화면을 가리는 로그인 창을 보여 줍니다. 로그인하면 창이 사라지고 기존 기능을 그대로 씁니다.
   · 계정 이름 = 사번. 내부 주소는 사번@jisu.local 이며, 실제 메일은 사용하지 않습니다.
   · 보안 규칙은 이 단계에서 바꾸지 않습니다. 이 파일은 화면 게이트만 담당합니다.
   · 승인(custom claim approved === true) 이 없으면 "승인 대기" 를 보여 주고 기능을 가립니다.
   · 한 번 로그인하면 브라우저·PWA(홈 화면 앱)를 껐다 켜도 로그인이 유지됩니다(로컬 저장).
     강제 토큰 갱신이 일시적 네트워크 오류로 실패해도, 기기에 저장된 토큰에 승인 정보가 있으면 그대로 사용합니다. */
(function(){
  'use strict';
  if (window.JISU_AUTH_GATE !== true) return;

  var DOMAIN = 'jisu.local';
  var GATE_ID = 'jisuAuthGate';
  var MSG = {
    'auth/invalid-credential': '사번 또는 비밀번호가 맞지 않습니다.',
    'auth/wrong-password': '사번 또는 비밀번호가 맞지 않습니다.',
    'auth/user-not-found': '사번 또는 비밀번호가 맞지 않습니다.',
    'auth/invalid-email': '사번을 확인해 주세요.',
    'auth/user-disabled': '비활성화된 계정입니다. 관리자에게 문의하세요.',
    'auth/too-many-requests': '시도가 너무 많습니다. 잠시 후 다시 시도하세요.',
    'auth/network-request-failed': '네트워크 연결을 확인해 주세요.'
  };
  var tokenFailed = false;   /* C-2: 권한 확인 실패로 로그아웃시킨 직후, 안내 문구를 지우지 않기 위한 표시 */

  function toEmail(id){ return String(id || '').trim() + '@' + DOMAIN; }
  function msgOf(err){ return (err && MSG[err.code]) || '로그인에 실패했습니다. 다시 시도하세요.'; }
  function sabunOf(user){ return String((user && user.email) || '').split('@')[0]; }
  function claimsApproved(c){ return !!c && (c.approved === true || c.role === 'admin'); }   /* 관리자 계정은 승인 표시가 없어도 통과 */

  function injectStyle(){
    if (document.getElementById(GATE_ID + '-style')) return;
    var st = document.createElement('style');
    st.id = GATE_ID + '-style';
    st.textContent =
      '#' + GATE_ID + '{position:fixed;inset:0;z-index:2147483646;display:none;align-items:center;justify-content:center;padding:16px;background:rgba(2,6,23,.92);color:#f8fafc;font-family:inherit;}' +
      '#' + GATE_ID + '.is-open{display:flex;}' +
      '#' + GATE_ID + ' .jag-box{width:100%;max-width:340px;box-sizing:border-box;padding:22px 18px;border-radius:18px;background:#0f172a;border:1px solid rgba(148,163,184,.3);}' +
      '#' + GATE_ID + ' h2{margin:0 0 4px;font-size:17px;font-weight:900;}' +
      '#' + GATE_ID + ' .jag-sub{margin:0 0 14px;font-size:12px;color:#94a3b8;line-height:1.5;}' +
      '#' + GATE_ID + ' label{display:block;margin:10px 0 4px;font-size:12px;font-weight:800;color:#cbd5e1;}' +
      '#' + GATE_ID + ' input{width:100%;box-sizing:border-box;height:42px;padding:0 12px;border-radius:10px;border:1px solid rgba(148,163,184,.4);background:#020617;color:#f8fafc;font-size:15px;}' +
      '#' + GATE_ID + ' .jag-btn{width:100%;height:44px;margin-top:16px;border:0;border-radius:12px;background:linear-gradient(135deg,#f3d478,#d4af37);color:#0f172a;font-size:14px;font-weight:900;cursor:pointer;}' +
      '#' + GATE_ID + ' .jag-btn:disabled{opacity:.6;cursor:default;}' +
      '#' + GATE_ID + ' .jag-err{min-height:18px;margin:10px 0 0;font-size:12px;font-weight:700;color:#fca5a5;}' +
      /* 알림 버튼(#jisuNotifAsk, 우하단)과 겹치지 않도록 로그아웃은 좌하단에 둔다.
         z-index 는 앱 화면 수준(2147483000)으로 둔다 — login-gate 의 로그인 창·관리자 창보다 위로 올리면
         그 창들을 덮으므로, 로그아웃은 앱이 열려 있는 상태(=로그인 세션이 있는 상태)에서 누른다. */
      '#jisuAuthLogout{position:fixed;left:12px;bottom:12px;z-index:2147483000;display:none;padding:6px 10px;border-radius:9999px;border:1px solid rgba(255,255,255,.25);background:rgba(15,23,42,.85);color:#e2e8f0;font-size:11px;font-weight:800;cursor:pointer;}';
    document.head.appendChild(st);
  }

  function buildGate(){
    if (document.getElementById(GATE_ID)) return document.getElementById(GATE_ID);
    var g = document.createElement('div');
    g.id = GATE_ID;
    g.setAttribute('role', 'dialog');
    g.setAttribute('aria-label', '로그인');
    g.innerHTML =
      '<div class="jag-box">' +
        '<h2 id="jisuAuthTitle">지수 관제 로그인</h2>' +
        '<p class="jag-sub" id="jisuAuthSub">사번과 비밀번호를 입력하세요.</p>' +
        '<form id="jisuAuthForm" autocomplete="on">' +
          '<label for="jisuAuthId">사번</label>' +
          '<input id="jisuAuthId" name="username" type="text" inputmode="numeric" autocomplete="username" required>' +
          '<label for="jisuAuthPw">비밀번호</label>' +
          '<input id="jisuAuthPw" name="password" type="password" autocomplete="current-password" required>' +
          '<button type="submit" class="jag-btn" id="jisuAuthOk">로그인</button>' +
          '<p class="jag-err" id="jisuAuthErr" role="alert"></p>' +
        '</form>' +
      '</div>';
    document.body.appendChild(g);
    return g;
  }

  function setGate(open, opts){
    var g = document.getElementById(GATE_ID);
    if (!g) return;
    g.classList.toggle('is-open', !!open);
    var title = document.getElementById('jisuAuthTitle');
    var sub = document.getElementById('jisuAuthSub');
    var form = document.getElementById('jisuAuthForm');
    var err = document.getElementById('jisuAuthErr');
    var btn = document.getElementById('jisuAuthOk');
    opts = opts || {};
    if (title) title.textContent = opts.title || '지수 관제 로그인';
    if (sub) sub.textContent = opts.sub || '사번과 비밀번호를 입력하세요.';
    if (form) form.style.display = opts.hideForm ? 'none' : '';
    if (err) err.textContent = opts.err || '';
    if (btn) btn.disabled = false;
  }

  function showLogout(show){
    var b = document.getElementById('jisuAuthLogout');
    if (b) b.style.display = show ? 'block' : 'none';
  }

  /* 게이트를 그릴 수 없는 상황(설정 누락·모듈 실패)에서도 화면을 그대로 쓰게 두지 않고 이유를 보여 준다 (M-5) */
  function showFatal(sub){
    try { injectStyle(); buildGate(); } catch (_) {}
    setGate(true, { title: '연결 오류', sub: sub, hideForm: true });
  }

  function start(){
    if (typeof window.firebase === 'undefined' || !window.firebase.auth) {
      console.warn('[jisu-auth] Firebase Auth SDK 가 없어 로그인 게이트를 열 수 없습니다.');
      showFatal('인증 모듈을 불러오지 못했습니다. 새로고침 해 주세요.');
      return;
    }
    var cfg = window.JISU_FIREBASE_CONFIG;
    if (!cfg || !cfg.apiKey || !cfg.projectId) {
      /* M-5: 설정이 없으면 initializeApp 이 실패하고 firebase.auth() 예외로 게이트가 아예 안 떴다 */
      console.warn('[jisu-auth] JISU_FIREBASE_CONFIG 가 없어 로그인할 수 없습니다.');
      showFatal('인증 설정이 없습니다. 관리자에게 문의해 주세요.');
      return;
    }
    try {
      if (!firebase.apps || !firebase.apps.length) firebase.initializeApp(cfg);
    } catch (e) {
      /* 이미 초기화된 경우(중복 초기화)만 무시한다. 설정 오류는 아래 firebase.auth() 에서 잡는다. */
      console.warn('[jisu-auth] Firebase 초기화 경고:', e && e.message);
    }

    var auth;
    try {
      auth = firebase.auth();
    } catch (e) {
      console.warn('[jisu-auth] 인증 초기화 실패:', e && e.message);
      showFatal('인증 모듈을 초기화하지 못했습니다. 새로고침 해 주세요.');
      return;
    }

    /* 로그인 유지: 브라우저(IndexedDB)에 로그인 정보를 저장해, 껐다 켜도 다시 묻지 않는다.
       기본값도 LOCAL 이지만 명시해 두고, 브라우저가 막으면(사파리 프라이빗 모드 등) 조용히 기본 동작으로 넘어간다. */
    try {
      if (auth.setPersistence && window.firebase.auth.Auth && window.firebase.auth.Auth.Persistence) {
        var keep = auth.setPersistence(window.firebase.auth.Auth.Persistence.LOCAL);
        if (keep && keep.then) keep.then(null, function(){});
      }
    } catch (_) { /* 저장 방식 설정 실패 = 세션 저장. 로그인 자체는 계속 진행한다 */ }

    try {
      injectStyle(); buildGate();
    } catch (e) {
      console.warn('[jisu-auth] 로그인 화면 생성 실패:', e && e.message);
      showFatal('로그인 화면을 그리지 못했습니다. 새로고침 해 주세요.');
      return;
    }

    // 로그인 상태를 확인하는 동안에는 앱을 가려 둔다 (앱이 잠깐 보이는 것을 막음)
    setGate(true, { title: '확인 중', sub: '잠시만 기다려 주세요.', hideForm: true });
    var resolved = false;
    setTimeout(function(){
      /* C-2: 확인이 끝나지 않아도 로그인 폼은 열어 둔다 (새로고침 말고 다시 시도할 수 있게) */
      if (!resolved) setGate(true, { title: '연결 확인 실패', sub: '네트워크를 확인한 뒤 다시 시도해 주세요.', err: '로그인 상태를 확인하지 못했습니다.', hideForm: false });
    }, 8000);

    var lo = document.createElement('button');
    lo.id = 'jisuAuthLogout'; lo.type = 'button'; lo.textContent = '로그아웃';
    document.body.appendChild(lo);
    lo.addEventListener('click', function(){
      try { var p = auth.signOut(); if (p && p.catch) p.catch(function(){}); } catch (_) {}
    });

    /* 승인 정보 반영. approved/ admin 이면 게이트를 닫고, 아니면 승인 대기 화면 */
    function applyClaims(user, res){
      var c = (res && res.claims) || {};
      if (claimsApproved(c)) { setGate(false, {}); showLogout(true); return; }
      showLogout(true);
      setGate(true, {
        title: '승인 대기 중',
        sub: '사번 ' + sabunOf(user) + ' 계정은 관리자 승인 후 사용할 수 있습니다.',
        hideForm: true
      });
    }

    /* 완전히 실패했을 때만 잠근다: 로그아웃시켜 로그인 폼을 되살리고 안내를 남긴다 */
    function lockOut(){
      tokenFailed = true;
      try { var p = auth.signOut(); if (p && p.catch) p.catch(function(){}); } catch (_) {}
      showLogout(true);
      setGate(true, {
        title: '지수 관제 로그인',
        sub: '사번과 비밀번호를 입력하세요.',
        err: '권한 확인에 실패했습니다. 다시 로그인하세요.',
        hideForm: false
      });
    }

    function checkUser(user){
      if (!user) { showLogout(false); setGate(true, {}); return; }
      /* 토큰을 새로 받아 최신 승인 정보를 본다 */
      var forced;
      try { forced = user.getIdTokenResult(true); } catch (_) { forced = null; }
      if (!forced || !forced.then) { lockOut(); return; }
      forced.then(function(res){
        applyClaims(user, res);
      }).catch(function(){
        /* 일시적 네트워크 오류: 기기에 저장된(캐시) 토큰에 승인 정보가 있으면 그대로 계속 사용한다.
           최초 로그인·승인 대기 상태는 캐시에도 승인 정보가 없으므로 그대로 잠근다. */
        var cached;
        try { cached = user.getIdTokenResult(false); } catch (_) { cached = null; }
        if (!cached || !cached.then) { lockOut(); return; }
        cached.then(function(res){
          /* 캐시 토큰을 읽었다면 그 안의 승인 정보로 판단한다: 승인 상태면 계속 사용, 아니면 승인 대기 화면.
             토큰조차 읽을 수 없을 때만 로그인 폼으로 돌린다. */
          var c = (res && res.claims) || {};
          if (claimsApproved(c)) console.warn('[jisu-auth] 토큰 갱신 실패 — 저장된 승인 정보로 계속 사용합니다.');
          applyClaims(user, res);
        }).catch(function(){ lockOut(); });
      });
    }

    document.getElementById('jisuAuthForm').addEventListener('submit', function(e){
      e.preventDefault();
      var id = document.getElementById('jisuAuthId').value;
      var pw = document.getElementById('jisuAuthPw').value;
      var btn = document.getElementById('jisuAuthOk');
      btn.disabled = true;
      var cur = null;
      try { cur = auth.currentUser; } catch (_) { cur = null; }
      /* 이미 로그인된 상태(권한 확인만 실패)면 새로 로그인하지 않고 다시 확인한다 */
      if (cur && cur.email === toEmail(id)) { checkUser(cur); return; }
      var p;
      try { p = auth.signInWithEmailAndPassword(toEmail(id), pw); } catch (_) { p = null; }
      if (!p || !p.catch) { btn.disabled = false; setGate(true, { err: '로그인을 시작하지 못했습니다. 새로고침 해 주세요.' }); return; }
      p.catch(function(err){
        btn.disabled = false;
        setGate(true, { err: msgOf(err) });
      });
    });

    auth.onAuthStateChanged(function(user){
      resolved = true;
      if (!user) {
        /* 권한 확인에 실패해 로그아웃된 경우에는 안내 문구를 지우지 않는다 (C-2) */
        if (tokenFailed) { tokenFailed = false; showLogout(true); return; }
        showLogout(false);
        setGate(true, {});
        return;
      }
      checkUser(user);
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function(){ try { start(); } catch (e) { showFatal('로그인 화면을 그리지 못했습니다. 새로고침 해 주세요.'); } });
  else { try { start(); } catch (e) { showFatal('로그인 화면을 그리지 못했습니다. 새로고침 해 주세요.'); } }
})();
