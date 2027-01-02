/* ============================================================================
   지수 통합 관제 상황실 — 로그인 · 구역 QR 가입 승인 · 관리자 창  (2026-12-01)
   ----------------------------------------------------------------------------
   · 계정
       관리자  JISU   (비밀번호는 서버에만 — Vercel 환경변수 JISU_ADMIN_PW · 사진 등록 없음)
       개발자  7777   (비밀번호는 서버에만 — Vercel 환경변수 JISU_DEV_PW · 기기 승인 없이 언제든)
       작업자  이름만 (비밀번호 없음) — 관리자 화면의 구역 QR로 가입 → 관리자 승인 → 삭제 전까지 유지
   · 전체 대시보드(?zone= 없음)는 관리자·개발자로 로그인한 기기에서만 열린다(PC·모바일 공통).
     승인된 작업자는 전체 대시보드 주소로 들어와도 본인 구역(?zone=...) 화면으로 보낸다.
   · 관리자(JISU) 기기 제한
       모바일 : 최초로 로그인한 폰 1대만 허용(그 폰의 deviceId를 DB에 등록) · 다른 폰은 차단
       데스크탑: 바로 열리지 않고 '등록된 관리자 모바일에서 승인'을 받아야 열린다.
                 승인되면 그 PC만 active 세션이 되고, 먼저 쓰던 PC는 즉시 로그아웃된다.
   · 저장: Firebase RTDB( jisu/auth_users · jisu/auth_admin · jisu/auth_desktop )
           SDK를 못 쓰면 localStorage 로만 동작한다(같은 기기 안에서 시험 가능).
   · 기존 운영 데이터(jisu-commands-v1 · jisu-memos-v1 · jisu-env-v1 …)는 읽지도 쓰지도 않는다.
   ============================================================================ */
(function () {
  'use strict';

  /* ── 계정 ─────────────────────────────────────────────────────────────── */
  /* 2026-12-11 수뽕 님 지시: "서버에 숨겨" — 비밀번호는 공개 화면 코드에 두지 않는다.
     아이디만 표시용으로 남기고, 관리자·개발자 로그인은 반드시 POST /api/session 이 확인한다. */
  var ADMIN_ID = 'JISU';
  var DEV_ID = '7777';

  /* ── 저장 키 ───────────────────────────────────────────────────────────── */
  var K_ADMIN = 'jisu-admin-session-v1';
  var K_WORKER = 'jisu-worker-session-v1';
  var K_PENDING = 'jisu-worker-pending-v1';
  var K_USERS = 'jisu-auth-users-v1';
  var K_DEVICE = 'jisu-device-id';
  var K_ADMINDEV = 'jisu-auth-admin-v1';
  var K_DESK = 'jisu-auth-desktop-v1';
  var K_TOAST = 'jisu-auth-toast-v1';
  /* 2026-12-20: 작업자 (+) 초대 요청 → 관리자 창 승인(대근·지원 초대 승인) */
  var K_TZREQ = 'jisu-temp-zone-requests-v1';
  var K_TZPASS = 'jisu-temp-zone-passes-v1';
  /* 2026-12-21: 4조 2교대(주주휴휴야야) 작업자 소속 조 */
  var CREW_OPTS = ['1조', '2조', '3조', '4조'];

  var ROOT = String((window.JISU_DB_ROOT || 'jisu')).replace(/^\/+|\/+$/g, '');
  var SITE = (function () {
    try { return location.origin + location.pathname.replace(/index\.html$/, ''); } catch (_) { return './'; }
  })();

  /* 뒷단 자동 토큰 연결 API (2026-12-11). 화면·로그인 방식은 그대로이고, 실패해도 조용히 건너뛴다. */
  var SESSION_API = (function () {
    try { return String(window.JISU_SESSION_API || 'https://posco-m.vercel.app/api/session'); } catch (_) { return ''; }
  })();

  var ZONES = [
    { k: 'outbound', label: '출고', en: 'OUTBOUND' },
    { k: 'inbound', label: '입고', en: 'INBOUND' },
    { k: 'pitch', label: '피칭', en: 'PITCH' },
    { k: 'packaging', label: '포장', en: 'PACKAGING' },
    { k: 'packaging-d', label: '포장D', en: 'PACKAGING-D' },
    { k: 'environment', label: '환경', en: 'ENVIRONMENT' },
    { k: 'production-a', label: '생산 A', en: 'PRODUCTION A' },
    { k: 'production-b', label: '생산 B', en: 'PRODUCTION B' },
    { k: 'production-c', label: '생산 C', en: 'PRODUCTION C' },
    { k: 'production-d', label: '생산 D', en: 'PRODUCTION D' },
    { k: 'production-e', label: '생산 E', en: 'PRODUCTION E' },
    { k: 'production-f', label: '생산 F', en: 'PRODUCTION F' },
    { k: 'production-g', label: '생산 G', en: 'PRODUCTION G' },
    { k: 'production-h', label: '생산 H', en: 'PRODUCTION H' }
  ];

  /* ── 작은 도구들 ───────────────────────────────────────────────────────── */
  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function readJson(k, def) {
    try { var v = JSON.parse(localStorage.getItem(k) || 'null'); return v == null ? def : v; } catch (_) { return def; }
  }
  function writeJson(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) { } }
  function dropKey(k) { try { localStorage.removeItem(k); } catch (_) { } }
  function zoneOf(k) { for (var i = 0; i < ZONES.length; i++) if (ZONES[i].k === k) return ZONES[i]; return null; }
  function zoneLabel(k) { var z = zoneOf(k); return z ? z.label : String(k || ''); }
  function zoneEn(k) { var z = zoneOf(k); return z ? z.en : String(k || '').toUpperCase(); }

  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function kst(ts) {
    try {
      var d = new Date(Number(ts) || Date.now());
      var f = new Intl.DateTimeFormat('ko-KR', {
        timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', hour12: false
      }).formatToParts(d);
      var o = {}; f.forEach(function (p) { o[p.type] = p.value; });
      return o.year + '-' + o.month + '-' + o.day + ' ' + o.hour + ':' + o.minute;
    } catch (_) {
      var x = new Date(Number(ts) || Date.now());
      return x.getFullYear() + '-' + pad2(x.getMonth() + 1) + '-' + pad2(x.getDate()) + ' ' + pad2(x.getHours()) + ':' + pad2(x.getMinutes());
    }
  }
  function nowMs() { return Date.now(); }
  function randId(p) {
    var s = Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6);
    return (p || 's') + '_' + s;
  }
  function deviceId() {
    var d = '';
    try { d = localStorage.getItem(K_DEVICE) || ''; } catch (_) { }
    if (!d) { d = randId('dv'); try { localStorage.setItem(K_DEVICE, d); } catch (_) { } }
    return d;
  }
  function isMobile() {
    try {
      var ua = navigator.userAgent || '';
      if (/Android|iPhone|iPad|iPod|Mobile|Windows Phone/i.test(ua)) return true;
      /* PC 브라우저 창을 좁힌 경우까지 '폰'으로 보면 관리자 폰 1대 자리를 PC가 먹는다.
         터치가 있는 기기에서만 좁은 화면을 모바일로 본다(태블릿 포함). */
      var touch = (navigator.maxTouchPoints || 0) > 0;
      return touch && (window.innerWidth || 0) <= 900;
    } catch (_) { return false; }
  }
  function b64key(name) {
    try {
      var s = String(name || '').trim().toLowerCase();
      return 'u_' + btoa(unescape(encodeURIComponent(s))).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
    } catch (_) {
      var t = String(name || '').trim().toLowerCase(), h = 0;
      for (var i = 0; i < t.length; i++) h = ((h << 5) - h + t.charCodeAt(i)) | 0;
      return 'u_' + Math.abs(h).toString(36);
    }
  }
  function normCrew(v) {
    var s = String(v == null ? '' : v).trim().replace(/\s+/g, '');
    return /^[1-4]조$/.test(s) ? s : '';
  }

  /* ── 상태 ─────────────────────────────────────────────────────────────── */
  var S = {
    users: readJson(K_USERS, {}) || {},
    adminDev: readJson(K_ADMINDEV, null),
    desk: readJson(K_DESK, null) || null,        /* { req:{...}, active:{...} } */
    pending: readJson(K_PENDING, null),
    gateMode: '',                                 /* admin | worker | enroll | pending | askdesk | rejected */
    gateMsg: '',
    adminTab: 'users',                            /* users | qr | shift */
    qrZone: 'outbound',
    enrollPhoto: '',
    enrollCrew: '',                               /* 4조 2교대 가입 신청 시 선택한 소속 조 */
    shiftDraft: null,                             /* 관리자 교대 편성 탭의 임시 선택(1조~4조 → 주1~휴2) */
    lastFocus: null,
    remote: { users: false, admin: false, desk: false, usersListed: false },
    deskWait: null,                               /* 데스크탑 승인 대기 중인 요청 id */
    booted: false,
    /* ── 뒷단 자동 토큰 연결 (2026-12-11) ── */
    authLink: '',                                 /* '' | 'linked' | 'skipped' — 이번 화면에서의 마지막 결과 */
    authApiOff: false,                            /* API 가 503(환경변수 미설정) → 더 부르지 않는다 */
    dbDenied: false,                              /* RTDB 직접 접근이 권한 거부 → API 로 갈아탄다 */
    statusTimer: null,
    syncAttached: false,
    tzReqs: readJson(K_TZREQ, {}) || {}          /* 대근·지원 초대 요청 { shiftKey: { reqId: req } } */
  };
  /* 관리자·개발자 비밀번호는 메모리에만 둔다(저장 안 함).
     2026-12-22 — 공개 state(S) 에 두면 페이지의 모든 스크립트가 평문 비밀번호를 읽을 수 있어,
     클로저 내부 변수로 분리하고 로그아웃 시 즉시 비운다. */
  var adminCreds = null;

  /* ── Firebase / REST ──────────────────────────────────────────────────── */
  var DB = null;
  function dbUrl() {
    try { return String((window.JISU_FIREBASE_CONFIG && window.JISU_FIREBASE_CONFIG.databaseURL) || '').replace(/\/+$/, ''); } catch (_) { return ''; }
  }
  function initDb() {
    try {
      if (typeof window.firebase === 'undefined' || !window.firebase.database) return null;
      if (!firebase.apps || !firebase.apps.length) {
        if (!window.JISU_FIREBASE_CONFIG) return null;
        firebase.initializeApp(window.JISU_FIREBASE_CONFIG);
      }
      return firebase.database();
    } catch (_) { return null; }
  }
  function restUrl(path) { return dbUrl() + '/' + ROOT + '/' + path + '.json'; }
  function restGet(path) {
    return restGetR(path).then(function (r) { return r.value; });
  }
  /* 상태 코드까지 돌려주는 읽기(권한 거부 401/403 을 구분해야 API 로 갈아탈 수 있다) */
  function restGetR(path) {
    if (!dbUrl()) return Promise.resolve({ status: 0, value: null });
    return fetch(restUrl(path), { cache: 'no-store' }).then(function (r) {
      return r.json().catch(function () { return null; }).then(function (v) {
        return { status: r.status, value: r.ok ? v : null };
      });
    }).catch(function () { return { status: -1, value: null }; });
  }
  function restPut(path, v) {
    return restPutR(path, v).then(function (r) { return r.ok; });
  }
  function restPutR(path, v) {
    if (!dbUrl()) return Promise.resolve({ ok: true, status: 0 });
    return fetch(restUrl(path), { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(v == null ? null : v) })
      .then(function (r) { return { ok: r.ok, status: r.status }; })
      .catch(function () { return { ok: false, status: -1 }; });
  }
  function dbDeniedStatus(st) { return st === 401 || st === 403; }
  function dbErrStatus(e) {
    var code = String((e && (e.code || e.message)) || '');
    return /PERMISSION_DENIED|permission_denied/i.test(code) ? 403 : 0;
  }
  var dbFailWarned = false;
  function dbFail() {
    /* 저장이 막히면(권한·오프라인) 기기끼리 안 맞을 수 있으니 한 번만 알린다 */
    if (dbFailWarned) return;
    dbFailWarned = true;
    try { toast('DB 저장에 실패했습니다. 이 기기에는 저장됐지만 다른 기기로는 전달되지 않을 수 있습니다.'); } catch (_) { }
  }
  function dbSet(path, v, opts) {
    var quiet = !!(opts && opts.quiet);
    if (DB) {
      try {
        return DB.ref(ROOT + '/' + path).set(v).then(function () { return { ok: true, status: 200 }; }, function (e) {
          if (!quiet) dbFail();
          return { ok: false, status: dbErrStatus(e) };
        });
      } catch (e) {
        if (!quiet) dbFail();
        return Promise.resolve({ ok: false, status: dbErrStatus(e) });
      }
    }
    return restPutR(path, v).then(function (r) { if (!r.ok && !quiet) dbFail(); return r; });
  }
  function dbRemove(path, opts) {
    var quiet = !!(opts && opts.quiet);
    if (DB) {
      try {
        return DB.ref(ROOT + '/' + path).remove().then(function () { return { ok: true, status: 200 }; }, function (e) {
          if (!quiet) dbFail();
          return { ok: false, status: dbErrStatus(e) };
        });
      } catch (e) {
        if (!quiet) dbFail();
        return Promise.resolve({ ok: false, status: dbErrStatus(e) });
      }
    }
    return restPutR(path, null).then(function (r) { if (!r.ok && !quiet) dbFail(); return r; });
  }

  /* ── 사용자(작업자) ───────────────────────────────────────────────────── */
  /* 2026-12-19: 구역 헤더 작업자 아바타 알약(index.html #zone-av-pill JS)이 사용자·세션 변화를 바로 반영하도록 알린다 */
  function notifyZoneAvatars() {
    try { document.dispatchEvent(new CustomEvent('jisu-auth-changed')); } catch (_) { }
  }
  function saveUsersLocal() { writeJson(K_USERS, S.users); notifyZoneAvatars(); }
  function saveUser(key, u, opts) {
    S.users[key] = u; saveUsersLocal();
    return dbSet('auth_users/' + key, u, opts);
  }
  function dropUser(key, opts) {
    delete S.users[key]; saveUsersLocal();
    return dbRemove('auth_users/' + key, opts);
  }
  function pendingList() {
    return Object.keys(S.users).map(function (k) { return { key: k, u: S.users[k] }; })
      .filter(function (x) { return x.u && x.u.status === 'pending'; })
      .sort(function (a, b) { return (a.u.at || 0) - (b.u.at || 0); });
  }
  function approvedList() {
    return Object.keys(S.users).map(function (k) { return { key: k, u: S.users[k] }; })
      .filter(function (x) { return x.u && x.u.status === 'approved'; })
      .sort(function (a, b) { return (b.u.approvedAt || b.u.at || 0) - (a.u.approvedAt || a.u.at || 0); });
  }

  /* ── 대근·지원 초대 요청 → 관리자 승인 (2026-12-20) ─────────────────────────
     · 작업자 (+) → temp_zone_requests/{shiftKey}/{reqId} 에 pending 요청만 등록(로컬 캐시 jisu-temp-zone-requests-v1)
     · 관리자 창(#jgAdmin)의 ‘대근·지원 초대 승인’ 목록에서 승인 → window.grantTempZonePass 로 1교대 패스 발급 + 요청 approved
     · 거절 → rejected. 승인·발급은 관리자(role admin|dev)만. */
  function tzShiftKey(d) {
    var now = d || new Date();
    var kst = new Date(now.getTime() + (9 * 60 + now.getTimezoneOffset()) * 60000);
    function p2(n) { return n < 10 ? '0' + n : '' + n; }
    function ymd(x) { return x.getFullYear() + '-' + p2(x.getMonth() + 1) + '-' + p2(x.getDate()); }
    var hh = kst.getHours();
    if (hh < 8) { var prev = new Date(kst.getTime()); prev.setDate(prev.getDate() - 1); return ymd(prev) + '_NIGHT'; }
    if (hh < 18) return ymd(kst) + '_DAY';
    return ymd(kst) + '_NIGHT';
  }
  function tzReqRead() {
    var v = readJson(K_TZREQ, {});
    if (v && typeof v === 'object' && !Array.isArray(v)) S.tzReqs = v;
    return S.tzReqs || {};
  }
  function tzReqWrite(v) { S.tzReqs = v || {}; writeJson(K_TZREQ, S.tzReqs); }
  function tzPendingList() {
    var sk = tzShiftKey();
    var all = tzReqRead();
    var bucket = (all && all[sk]) || {};
    return Object.keys(bucket).map(function (id) {
      var r = bucket[id];
      return r && r.status === 'pending' ? { id: id, shiftKey: sk, r: r } : null;
    }).filter(Boolean).sort(function (a, b) { return (a.r.ts || 0) - (b.r.ts || 0); });
  }
  function tzReqRowHtml(x) {
    var r = x.r || {};
    var w = S.users[r.workerKey] || {};
    var name = r.workerName || w.name || '작업자';
    var initial = esc(String(name).slice(0, 1) || '?');
    var ph = safePhotoUrl(w.photo) ? '<img class="ph" src="' + safePhotoUrl(w.photo) + '" alt="">' : '<div class="ph">' + initial + '</div>';
    var modeTxt = r.mode === 'support' ? '지원 요청' : '대근 요청';
    var meta = esc(zoneLabel(r.fromZone)) + ' → ' + esc(zoneLabel(r.toZone)) + ' · ' + modeTxt +
      ' · 요청 ' + esc(String(r.requestedByName || r.requestedBy || '-')) + ' · ' + esc(kst(r.ts));
    return '<div class="jg-row jg-tzreq" data-tz-req="' + esc(x.id) + '" data-tz-shift="' + esc(x.shiftKey) + '">' + ph +
      '<div class="jg-info"><div class="jg-id">' + esc(name) + ' <span class="jg-zone">' + esc(zoneLabel(r.fromZone)) + ' → ' + esc(zoneLabel(r.toZone)) + '</span></div>' +
      '<div class="jg-meta">' + meta + '</div></div>' +
      '<div class="jg-btns"><button type="button" class="jg-del" data-jg-act="tz-no" data-jg-req="' + esc(x.id) + '" data-jg-shift="' + esc(x.shiftKey) + '">거절</button>' +
      '<button type="button" class="jg-ok" data-jg-act="tz-ok" data-jg-req="' + esc(x.id) + '" data-jg-shift="' + esc(x.shiftKey) + '">승인</button></div></div>';
  }
  /* 2026-12-21 버그 1 — 승인 실패 은폐 수정:
     · RTDB 저장이 실제로 성공했을 때만 이 기기 로컬 패스 캐시(K_TZPASS)를 확정한다(실패 시 캐시 불변, 유령 패스 없음).
     · 어떤 키든 저장이 실패하면 {ok:false} — 호출자(decideTempZoneRequest)가 성공 토스트·상태 변경을 하지 않는다. */
  function tzPassApplyLocal(updates) {
    try {
      var cache = readJson(K_TZPASS, {}) || {};
      var re = new RegExp('^' + ROOT.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '/temp_zone_passes/([^/]+)/([^/]+)$');
      Object.keys(updates || {}).forEach(function (path) {
        var m = re.exec(path);
        if (m) { cache[m[1]] = cache[m[1]] || {}; cache[m[1]][m[2]] = updates[path]; }
      });
      writeJson(K_TZPASS, cache);
    } catch (_) { }
  }
  function tzPassAdapter() {
    return {
      ref: function () {
        return {
          update: function (updates) {
            if (DB) {
              try {
                return DB.ref().update(updates).then(function () {
                  tzPassApplyLocal(updates);
                  return { ok: true };
                }, function () { return { ok: false }; });
              } catch (_) { return Promise.resolve({ ok: false }); }
            }
            var keys = Object.keys(updates || {});
            if (!keys.length) return Promise.resolve({ ok: true });
            return Promise.all(keys.map(function (k) {
              var rel = k.indexOf(ROOT + '/') === 0 ? k.slice(ROOT.length + 1) : k;
              return restPutR(rel, updates[k]);
            })).then(function (rs) {
              var ok = rs.length > 0 && rs.every(function (r) { return r && r.ok; });
              if (ok) tzPassApplyLocal(updates);
              return { ok: ok };
            }, function () { return { ok: false }; });
          }
        };
      }
    };
  }
  function decideTempZoneRequest(reqId, shiftKey, approve) {
    var s = adminSession();
    if (!s || (s.role !== 'admin' && s.role !== 'dev')) { toast('관리자만 대근·지원 초대를 승인할 수 있습니다.'); return; }
    var all = tzReqRead();
    var bucket = all && all[shiftKey] ? all[shiftKey] : {};
    var req = bucket[reqId];
    if (!req) { toast('초대 요청을 찾을 수 없습니다.'); return; }
    if (req.status !== 'pending') { toast('이미 처리된 초대 요청입니다.'); renderPanel(); return; }
    var w = S.users[req.workerKey];
    if (approve && (!w || w.status !== 'approved')) { toast('승인된 작업자가 아니어서 초대를 승인할 수 없습니다.'); return; }
    var next = JSON.parse(JSON.stringify(all));
    var decidedAt = nowMs();
    if (!approve) {
      next[shiftKey][reqId].status = 'rejected';
      next[shiftKey][reqId].decidedBy = s.id || 'admin';
      next[shiftKey][reqId].decidedAt = decidedAt;
      tzReqWrite(next);
      dbSet('temp_zone_requests/' + shiftKey + '/' + reqId, next[shiftKey][reqId], { quiet: true });
      toast((req.workerName || '작업자') + ' 님 대근·지원 초대 요청을 거절했습니다.');
      renderPanel(); paintBadge();
      return;
    }
    var grant = window.grantTempZonePass;
    if (typeof grant !== 'function') { toast('임시 구역 권한 기능을 찾지 못했습니다.'); return; }
    var worker = { key: req.workerKey, name: w.name || req.workerName || '', zone: w.zone || req.fromZone || '', status: 'approved' };
    var modeArg = req.mode === 'support' ? 'extra' : 'cover';
    var p;
    try {
      p = Promise.resolve(grant(tzPassAdapter(), ROOT, shiftKey, s, worker, req.toZone, modeArg));
    } catch (e) {
      toast(String((e && e.message) || e));
      return;
    }
    var approveFailed = function () { toast('승인 저장에 실패했습니다. 잠시 후 다시 시도해 주세요.'); };
    p.then(function (res) {
      /* 2026-12-21 버그 1: 패스 발급 저장 결과를 확인한다. 실패({ok:false}·미반환)면 요청 상태를 바꾸지 않고
         승인 토스트도 띄우지 않는다 — 오프라인·권한 오류 때 유령 패스·허위 승인 표시가 남지 않게. */
      if (!res || res.ok !== true) { approveFailed(); return; }
      next[shiftKey][reqId].status = 'approved';
      next[shiftKey][reqId].decidedBy = s.id || 'admin';
      next[shiftKey][reqId].decidedAt = decidedAt;
      tzReqWrite(next);
      dbSet('temp_zone_requests/' + shiftKey + '/' + reqId, next[shiftKey][reqId], { quiet: true });
      try { document.dispatchEvent(new CustomEvent('jisu-temp-pass-changed', { detail: { zone: req.toZone, worker: req.workerKey, mode: modeArg === 'extra' ? 'support' : 'cover', shiftKey: shiftKey } })); } catch (_) { }
      try { document.dispatchEvent(new CustomEvent('jisu-auth-changed')); } catch (_) { }
      toast(worker.name + ' 님 ' + zoneLabel(req.toZone) + ' ' + (modeArg === 'extra' ? '지원' : '대근') + ' 초대를 승인했습니다.');
      renderPanel(); paintBadge();
    }, approveFailed);
  }
  function approveTempZoneRequest(reqId, shiftKey) { decideTempZoneRequest(reqId, shiftKey, true); }
  function rejectTempZoneRequest(reqId, shiftKey) { decideTempZoneRequest(reqId, shiftKey, false); }
  function applyTzReqs(v) {
    if (!v || typeof v !== 'object') return;
    var local = readJson(K_TZREQ, {}) || {};
    var out = {};
    Object.keys(local).forEach(function (sk) { out[sk] = local[sk]; });
    Object.keys(v).forEach(function (sk) {
      out[sk] = out[sk] || {};
      Object.keys(v[sk] || {}).forEach(function (id) { out[sk][id] = v[sk][id]; });
    });
    S.tzReqs = out;
    writeJson(K_TZREQ, out);
    if ($('jgAdmin') && $('jgAdmin').classList.contains('on')) renderPanel();
    paintBadge();
  }

  /* ── 세션 ─────────────────────────────────────────────────────────────── */
  function adminSession() {
    var s = readJson(K_ADMIN, null);
    if (!s || (s.role !== 'admin' && s.role !== 'dev')) return null;
    /* 2026-12-22 — 7777 은 개발자(role 'dev') 세션으로 유지한다.
       예전 버전이 admin 으로 저장해 둔 세션이 남아 있으면 dev 로 되돌린다(기기 제한 없음·reset-phone 노출). */
    if (s.role === 'admin' && s.id === DEV_ID) {
      s.role = 'dev';
      setAdminSession(s);
    }
    return s;
  }
  function workerSession() {
    var s = readJson(K_WORKER, null);
    if (!s || !s.key) return null;
    return s;
  }
  function setAdminSession(s) { writeJson(K_ADMIN, s); }
  function clearAdminSession() { dropKey(K_ADMIN); }
  function setWorkerSession(s) { writeJson(K_WORKER, s); }
  function clearWorkerSession() { dropKey(K_WORKER); }
  function hasAdminAccess() { return !!adminSession(); }

  /* ── 뒷단 자동 토큰 연결 (2026-12-11) ───────────────────────────────────────
     수뽕 님 선택 「2번: 기존 로그인 100% 유지 + 뒷단 자동 토큰 연결」
       · 화면(로그인 폼·QR 가입·승인 창)은 하나도 바꾸지 않는다.
       · 로그인에 성공하면 조용히 /api/session 에서 Custom Token 을 받아
         setPersistence(LOCAL) → signInWithCustomToken 으로 뒤쪽 Firebase 인증만 맞춘다.
       · 환경변수 미설정(503)·네트워크 오류·SDK 없음 → 경고 로그만 남기고 화면·동기화는 그대로.
       · DB 규칙을 잠근 뒤에는 작업자 가입 신청·승인 확인을 worker_enroll·worker_status 로 잇는다. */
  var warnedOnce = {};
  function warnOnce(key, msg) { if (warnedOnce[key]) return; warnedOnce[key] = true; try { console.warn(msg); } catch (_) { } }

  /* 2026-12-11 DB 규칙 잠금: 화면 로그아웃과 함께 Firebase 세션도 끝낸다.
     토큰을 남겨 두면 잠근 규칙 아래에서도 그 브라우저가 계속 DB 를 읽고 쓸 수 있다. */
  function signOutFirebase() {
    try {
      var a = firebaseAuth();
      if (a && a.currentUser && a.signOut) {
        var p = a.signOut();
        if (p && p.catch) p.catch(function () { });
      }
    } catch (_) { }
  }

  function ensureFirebaseApp() {
    try {
      if (typeof window.firebase === 'undefined') return false;
      if (!firebase.apps || !firebase.apps.length) {
        if (!window.JISU_FIREBASE_CONFIG) return false;
        firebase.initializeApp(window.JISU_FIREBASE_CONFIG);
      }
      return true;
    } catch (_) { warnOnce('fbinit', '[jisu-login] Firebase 초기화 실패 — 뒷단 토큰 연결을 건너뜁니다.'); return false; }
  }
  function firebaseAuth() {
    try {
      if (!ensureFirebaseApp() || !firebase.auth) return null;
      return firebase.auth();
    } catch (_) { return null; }
  }
  function decodePart(s) {
    try {
      var t = String(s || '').replace(/-/g, '+').replace(/_/g, '/');
      while (t.length % 4) t += '=';
      var bin = atob(t), out = '';
      for (var i = 0; i < bin.length; i++) out += '%' + ('00' + bin.charCodeAt(i).toString(16)).slice(-2);
      return JSON.parse(decodeURIComponent(out));
    } catch (_) { return null; }
  }

  /* /api/session 호출 — 실패해도 절대 throw 하지 않는다(화면을 막지 않기 위해서) */
  function sessionCall(body, opts) {
    var force = !!(opts && opts.force);
    if (!SESSION_API || (S.authApiOff && !force)) return Promise.resolve(null);
    var ctrl = null, timer = null;
    try {
      if (typeof AbortController === 'function') {
        ctrl = new AbortController();
        timer = setTimeout(function () { try { ctrl.abort(); } catch (_) { } }, 8000);
      }
    } catch (_) { }
    return fetch(SESSION_API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {}),
      cache: 'no-store',
      signal: ctrl ? ctrl.signal : undefined
    }).then(function (r) {
      if (timer) clearTimeout(timer);
      if (r.status === 503 && !(opts && opts.noOff)) S.authApiOff = true;   /* 서비스 계정 미설정 — 더 부르지 않는다 */
      return r.json().catch(function () { return {}; }).then(function (j) { return { status: r.status, body: j || {} }; });
    }).catch(function () {
      if (timer) clearTimeout(timer);
      return null;
    });
  }

  /* Custom Token 으로 조용히 로그인 (실패는 경고만) */
  function signInWithToken(token, uid) {
    var auth = firebaseAuth();
    if (!auth || !token || !auth.signInWithCustomToken) {
      warnOnce('noauth', '[jisu-login] Firebase Auth 가 없어 뒷단 토큰 연결을 건너뜁니다.');
      return Promise.resolve(false);
    }
    try { if (auth.currentUser && uid && auth.currentUser.uid === uid) { S.authLink = 'linked'; return Promise.resolve(true); } } catch (_) { }
    function go() { return auth.signInWithCustomToken(token); }
    var p = null;
    try {
      var P = window.firebase.auth && window.firebase.auth.Auth;
      if (auth.setPersistence && P && P.Persistence) {
        var keep = auth.setPersistence(P.Persistence.LOCAL);
        if (keep && keep.then) p = keep.then(go, go);   /* 저장 방식 설정 실패해도 로그인은 계속 */
      }
    } catch (_) { p = null; }
    if (!p) { try { p = go(); } catch (_) { p = null; } }
    if (!p || !p.then) return Promise.resolve(false);
    return p.then(function () {
      S.authLink = 'linked';
      attachSync();            /* 로그인 전 권한 거부로 끊긴 실시간 구독을 다시 붙인다 */
      return true;
    }).catch(function (e) {
      warnOnce('signin', '[jisu-login] 뒷단 토큰 로그인 실패 — 화면은 그대로 사용합니다: ' + ((e && e.code) || (e && e.message) || e));
      S.authLink = 'skipped';
      return false;
    });
  }

  /* 2026-12-12 — 저장된 관리자 세션으로 다시 들어올 때의 뒷단 인증 복구.
     기기에는 `jisu-admin-session-v1`(아이디·세션ID)만 남고 Firebase 로그인(LOCAL)이 없으면
     예전에는 아무 것도 하지 않아 잠근 규칙 아래에서 로컬 수정이 조용히 동기화되지 않았다.
       ① Firebase 가 저장해 둔 로그인을 먼저 기다린다(onAuthStateChanged 첫 응답).
       ② 이번 화면에서 비밀번호를 받아 둔 경우(클로저 메모리 변수 adminCreds, 저장 안 함)에만 /api/session 으로 다시 발급받는다.
       ③ 둘 다 없으면 화면에 한 번만 알리고 `jisu:auth-missing` 이벤트를 보낸다 — 조용한 실패를 만들지 않는다.
     비밀번호를 저장하지 않으므로 서버 토큰을 혼자 다시 발급할 수는 없다(발급 권한은 로그인 확인만). */
  var resumeWarned = false;
  function resumeAdminAuth() {
    var auth = firebaseAuth();
    if (!auth) { S.authLink = 'skipped'; return Promise.resolve(false); }
    try { if (auth.currentUser) { S.authLink = 'linked'; attachSync(); return Promise.resolve(true); } } catch (_) { }
    var waitRestore = new Promise(function (resolve) {
      var done = false;
      function finish(v) { if (done) return; done = true; resolve(v); }
      if (typeof auth.onAuthStateChanged !== 'function') { finish(false); return; }
      var un = null;
      try {
        un = auth.onAuthStateChanged(function (u) {
          try { if (typeof un === 'function') un(); } catch (_) { }
          if (u) { S.authLink = 'linked'; attachSync(); finish(true); }
          else finish(false);
        });
      } catch (_) { finish(false); return; }
      setTimeout(function () { finish(false); }, 1500);
    });
    return waitRestore.then(function (ok) {
      if (ok) return true;
      if (adminCreds && adminCreds.id && adminCreds.pw != null) {
        return linkAuth({ mode: (String(adminCreds.id) === DEV_ID ? 'dev' : 'admin'), id: adminCreds.id, pw: adminCreds.pw });
      }
      S.authLink = 'needs-login';
      if (!resumeWarned) {
        resumeWarned = true;
        try { toast('동기화 인증이 만료되었습니다. 한 번만 다시 로그인해 주세요.'); } catch (_) { }
      }
      try { window.dispatchEvent(new CustomEvent('jisu:auth-missing')); } catch (_) { }
      return false;
    }).catch(function () { return false; });
  }

  /* 로그인 성공 시 조용히 호출 — 관리자/개발자 {id,pw} · 작업자 {workerId} */
  function linkAuth(spec) {
    if (!SESSION_API || S.authApiOff) return Promise.resolve(false);
    spec = spec || {};
    var body = null;
    if (spec.mode === 'admin' || spec.mode === 'dev') {
      if (!spec.id || spec.pw == null) return Promise.resolve(false);
      body = { mode: spec.mode, id: spec.id, pw: spec.pw };
    } else if (spec.mode === 'worker') {
      if (!spec.workerId) return Promise.resolve(false);
      body = { mode: 'worker', workerId: spec.workerId, device: deviceId() };
      /* 2026-12-14 — 구역 QR 서명 토큰(?qr=)이 주소에 있으면 서버가 서명·구역을 검증한다(없어도 기존대로 동작) */
      var qrv = '';
      try { qrv = String(new URLSearchParams(location.search).get('qr') || '').trim(); } catch (_) { qrv = ''; }
      if (qrv) body.qr = qrv;
    }
    if (!body) return Promise.resolve(false);
    return sessionCall(body).then(function (r) {
      if (!r || r.status !== 200 || !r.body || !r.body.token) {
        warnOnce('link-' + spec.mode, '[jisu-login] 뒷단 토큰 연결을 건너뜁니다 (HTTP ' + (r ? r.status : 'network') + ') — 화면·로그인은 그대로입니다.');
        S.authLink = 'skipped';
        return false;
      }
      var info = decodePart(String(r.body.token).split('.')[1]) || {};
      return signInWithToken(r.body.token, String(r.body.uid || info.uid || ''));
    }).catch(function () { return false; });
  }

  /* 작업자 가입 신청 — RTDB 직접 쓰기가 권한 거부면 API 로 (화면 흐름은 그대로) */
  function enrollViaApi(key, u) {
    if (!SESSION_API || S.authApiOff) return Promise.resolve(false);
    return sessionCall({
      mode: 'worker_enroll', workerId: key, name: u.name, zone: u.zone,
      photo: u.photo || '', device: u.device || deviceId(), crew: normCrew(u.crew)
    }).then(function (r) {
      if (r && (r.status === 200 || r.status === 201)) return true;
      warnOnce('enroll', '[jisu-login] 가입 신청을 서버에 전달하지 못했습니다 (HTTP ' + (r ? r.status : 'network') + ')');
      return false;
    }).catch(function () { return false; });
  }

  function myAuthKey() {
    var w = workerSession();
    return (S.pending && S.pending.key) || (w && w.key) || '';
  }

  /* 승인 대기·세션 작업자의 상태를 API 에서 확인 (DB 규칙이 잠겨 직접 읽을 수 없을 때) */
  function syncMyStatusFromApi() {
    var key = myAuthKey();
    if (!key || !SESSION_API || S.authApiOff) return Promise.resolve(false);
    return sessionCall({ mode: 'worker_status', workerId: key, device: deviceId() }).then(function (r) {
      if (!r || r.status !== 200 || !r.body || r.body.ok !== true) return false;
      var st = String(r.body.status || '');
      var cur = S.users[key] || {};
      if (st === 'none') {
        if (S.users[key]) { delete S.users[key]; saveUsersLocal(); }
        if (S.pending && S.pending.key === key) { S.pending = null; dropKey(K_PENDING); }
        enforceSessions();
        if (S.gateMode === 'pending') { S.gateMode = 'worker'; S.gateMsg = '가입 요청이 취소되었습니다. 다시 신청해 주세요.'; renderGate(); }
        paintBadge(); paintWorkerCard();
        return true;
      }
      if (st !== 'approved' && st !== 'pending') return false;
      var next = {
        name: r.body.name || cur.name || '', zone: r.body.zone || cur.zone || '',
        crew: normCrew(r.body.crew != null ? r.body.crew : cur.crew),
        photo: r.body.photo || cur.photo || '', status: st,
        at: Number(r.body.at) || cur.at || nowMs()
      };
      if (st === 'approved') next.approvedAt = Number(r.body.approvedAt) || cur.approvedAt || nowMs();
      S.users[key] = next; saveUsersLocal();
      S.remote.users = true;
      enforceSessions();
      paintBadge(); paintWorkerCard();
      return true;
    }).catch(function () { return false; });
  }

  function startStatusPoll() {
    if (S.statusTimer || !SESSION_API) return;
    S.statusTimer = setInterval(function () {
      if (!alive()) { clearInterval(S.statusTimer); S.statusTimer = null; return; }
      if (S.authApiOff) { clearInterval(S.statusTimer); S.statusTimer = null; return; }
      if (!myAuthKey()) { clearInterval(S.statusTimer); S.statusTimer = null; return; }
      syncMyStatusFromApi();
    }, 5000);
  }

  /* RTDB 직접 읽기가 권한 거부(PERMISSION_DENIED)되면 API 경로로 갈아탄다 */
  function onUsersDenied() {
    S.dbDenied = true;
    syncMyStatusFromApi();
    if (S.pending || workerSession()) startStatusPoll();
  }

  /* ── 토스트 ───────────────────────────────────────────────────────────── */
  var toastTimer = null;
  function toast(msg) {
    ensureDom();
    var el = $('jgToast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('on'); }, 3600);
  }

  /* ── DOM ──────────────────────────────────────────────────────────────── */
  function injectStyle() {
    if ($('jgStyle')) return;
    var st = document.createElement('style');
    st.id = 'jgStyle';
    st.textContent = [
      /* 게이트 */
      '#jgGate{position:fixed;inset:0;z-index:2147483300;display:none;align-items:center;justify-content:center;padding:16px;overflow:auto;font-family:"Pretendard","Apple SD Gothic Neo","Noto Sans KR","Malgun Gothic",system-ui,sans-serif;color:#0f172a;-webkit-font-smoothing:antialiased;}',
      '#jgGate.on{display:flex;}',
      '#jgGate *{box-sizing:border-box;}',
      '#jgGate .jg-bgwrap{position:absolute;inset:0;overflow:hidden;background:#050b16;}',
      '#jgGate .jg-bg{position:absolute;inset:-4%;width:108%;height:108%;object-fit:cover;filter:blur(16px) saturate(.86) brightness(.52) contrast(1.02);}',
      '#jgGate .jg-tint{position:absolute;inset:0;background:linear-gradient(180deg,rgba(7,16,32,.72) 0%,rgba(9,22,42,.42) 38%,rgba(6,16,32,.56) 68%,rgba(2,7,14,.88) 100%),radial-gradient(64% 58% at 50% 44%,rgba(86,146,214,.20),rgba(4,10,20,0) 74%);}',
      '#jgGate .jg-vig{position:absolute;inset:0;background:radial-gradient(130% 105% at 50% 45%,rgba(0,0,0,0) 46%,rgba(0,0,0,.58) 100%);}',
      '#jgGate .jg-scrim{position:absolute;inset:0;background:radial-gradient(120% 92% at 50% 46%,rgba(3,9,18,.30) 0%,rgba(3,9,18,.52) 62%,rgba(2,6,12,.72) 100%);}',
      '#jgGate .jg-wrap{position:relative;z-index:3;display:flex;align-items:center;justify-content:center;width:100%;}',
      /* ── 2026-12-05 2안(수뽕 님 선택): 퓨처엠 유니폼 지수 전신이 로그인 카드를 반긴다 ──
         PC = 카드 왼쪽(약 440px 높이) · 모바일 = 카드 위(약 190px) · 카드/입력칸/버튼과 겹침 0 · 클릭 통과 */
      '#jgGate .jg-mascot{position:absolute; right:calc(50% + 304px); bottom:0; height:min(440px,44vh); min-height:300px; width:auto; display:flex; flex-direction:column; align-items:center; justify-content:flex-end; pointer-events:none; z-index:1;}',
      '#jgGate .jg-mfig{position:relative; height:100%; display:flex; align-items:flex-end; justify-content:center;}',
      '#jgGate .jg-mfig img{height:100%; width:auto; display:block; filter:drop-shadow(0 18px 30px rgba(2,8,20,.66)) drop-shadow(0 0 26px rgba(120,196,255,.18));}',
      '#jgGate .jg-mshadow{position:absolute; left:50%; bottom:-4px; width:74%; height:14px; margin-left:-37%; background:radial-gradient(ellipse at 50% 50%, rgba(0,0,0,.66) 0%, rgba(0,0,0,0) 74%); filter:blur(3px);}',
      '#jgGate .jg-mbub{position:absolute; left:50%; bottom:calc(100% + 8px); transform:translateX(-50%); display:flex; flex-direction:column; align-items:center; gap:2px; padding:11px 16px 12px; border-radius:18px; background:linear-gradient(160deg,#fffdf9 0%,#f4f7ff 62%,#e7efff 100%); border:1px solid rgba(255,255,255,.98); white-space:nowrap; box-shadow:0 20px 40px -14px rgba(2,10,26,.85),0 4px 12px rgba(2,10,26,.4),inset 0 1px 0 #fff;}',
      '#jgGate .jg-mbub b{font-size:15px; font-weight:900; letter-spacing:-.4px; color:#0b1526;}',
      '#jgGate .jg-mbub span{font-size:10.5px; font-weight:700; letter-spacing:-.2px; color:rgba(30,48,72,.62);}',
      '#jgGate .jg-mbub::after{content:""; position:absolute; left:50%; bottom:-7px; width:14px; height:14px; margin-left:-7px; transform:rotate(45deg); background:#e9f0ff; border-right:1px solid rgba(255,255,255,.98); border-bottom:1px solid rgba(255,255,255,.98);}',

      '#jgGate .jg-card{position:relative;width:min(524px,100%);border-radius:28px;padding:30px 32px 26px;background:radial-gradient(120% 92% at 6% -8%,#fff 0%,rgba(255,255,255,0) 60%),linear-gradient(158deg,#fff 0%,#fdfeff 40%,#eef5ff 100%);-webkit-backdrop-filter:blur(38px) saturate(180%);backdrop-filter:blur(38px) saturate(180%);border:1px solid rgba(255,255,255,.98);box-shadow:0 0 80px rgba(146,196,255,.18),0 48px 96px -30px rgba(2,8,20,.92),0 14px 34px rgba(2,8,20,.38),inset 0 1px 0 #fff;animation:jgIn .2s cubic-bezier(.22,.9,.3,1);}',
      '@keyframes jgIn{from{opacity:0;transform:translateY(10px) scale(.985);}to{opacity:1;transform:none;}}',
      '#jgGate .jg-card::before{content:"";position:absolute;inset:0;border-radius:inherit;pointer-events:none;background:linear-gradient(118deg,rgba(255,255,255,.60) 0%,rgba(255,255,255,.14) 26%,rgba(255,255,255,0) 52%);opacity:.5;}',
      '#jgGate .jg-card > *{position:relative;}',
      '.jg-brand{display:flex;align-items:center;gap:11px;}',
      '.jg-brand img{width:42px;height:42px;border-radius:13px;display:block;box-shadow:0 6px 14px rgba(2,14,26,.28),0 0 0 1px rgba(255,255,255,.55);}',
      '.jg-bt{font-size:17px;font-weight:700;letter-spacing:-.35px;line-height:1.2;color:#0b1526;}',
      '.jg-bs{margin-top:3px;font-size:11px;font-weight:600;letter-spacing:.02em;color:rgba(30,48,72,.52);}',
      '.jg-field{margin-top:24px;}',
      '.jg-field + .jg-field{margin-top:15px;}',
      '.jg-lb{display:block;font-size:13px;font-weight:700;letter-spacing:-.2px;color:#2b3a4f;margin:0 0 7px 6px;}',
      '.jg-inp{width:100%;height:54px;border-radius:999px;border:1px solid rgba(30,50,80,.13);background:linear-gradient(180deg,#fbfdff,#f4f8ff);box-shadow:inset 0 1px 2px rgba(15,23,42,.06),0 1px 0 #fff;padding:0 22px;font-size:15px;font-weight:500;letter-spacing:-.2px;color:#0f172a;outline:none;font-family:inherit;}',
      '.jg-inp::placeholder{color:#93a3b8;font-weight:500;}',
      '.jg-inp:focus{border-color:rgba(30,80,140,.42);box-shadow:0 0 0 4px rgba(96,156,224,.16),inset 0 1px 2px rgba(15,23,42,.06);}',
      '.jg-pw{position:relative;}',
      '.jg-pw .jg-inp{padding-right:58px;}',
      '.jg-eye{position:absolute;right:7px;top:50%;transform:translateY(-50%);width:40px;height:40px;border:0;border-radius:999px;background:transparent;display:flex;align-items:center;justify-content:center;color:#78899f;padding:0;cursor:pointer;}',
      '.jg-eye:hover{background:rgba(30,50,80,.055);color:#4a5f77;}',
      '.jg-eye svg{width:20px;height:20px;}',
      '.jg-hint{margin:10px 2px 0 6px;font-size:11.5px;font-weight:500;letter-spacing:-.15px;color:rgba(35,52,74,.55);line-height:1.5;}',
      '.jg-err{min-height:16px;margin:10px 6px 0;font-size:12px;font-weight:700;color:#b4232f;letter-spacing:-.2px;}',
      '.jg-btn{display:flex;align-items:center;justify-content:center;gap:8px;width:100%;height:56px;margin-top:14px;border:0;border-radius:999px;background:#0f172a;color:#f8fafc;font-family:inherit;font-size:16px;font-weight:700;letter-spacing:-.2px;cursor:pointer;box-shadow:0 14px 26px -10px rgba(15,23,42,.75),inset 0 1px 0 rgba(255,255,255,.16);}',
      '.jg-btn:disabled{opacity:.6;cursor:default;}',
      '.jg-ghost{display:flex;align-items:center;justify-content:center;gap:7px;width:100%;height:46px;border-radius:999px;background:#f5f9ff;border:1px solid rgba(30,50,80,.13);color:#334155;font-size:13.5px;font-weight:700;letter-spacing:-.2px;box-shadow:inset 0 1px 0 #fff;cursor:pointer;font-family:inherit;}',
      '.jg-link{background:none;border:0;padding:0;font-family:inherit;font-size:inherit;font-weight:800;color:#0b1526;text-decoration:underline;text-underline-offset:3px;cursor:pointer;}',
      '.jg-foot{margin-top:20px;padding-top:15px;border-top:1px solid rgba(30,50,80,.10);display:flex;align-items:center;justify-content:center;gap:8px;font-size:12.5px;font-weight:500;letter-spacing:-.2px;color:rgba(35,52,74,.62);text-align:center;}',
      '.jg-foot b{color:#0f172a;font-weight:700;}',
      '.jg-foot svg{width:16px;height:16px;opacity:.62;flex:0 0 auto;}',
      /* 가입 카드 */
      '.jg-head{text-align:center;margin-top:18px;}',
      '.jg-zbadge{display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 12px;border-radius:999px;background:linear-gradient(160deg,rgba(16,185,129,.22),rgba(5,150,105,.14));border:1px solid rgba(16,185,129,.38);color:#046a4f;font-size:11.5px;font-weight:800;letter-spacing:-.2px;box-shadow:inset 0 1px 0 rgba(255,255,255,.6);}',
      '.jg-zbadge .dot{width:6px;height:6px;border-radius:999px;background:#10b981;box-shadow:0 0 0 3px rgba(16,185,129,.18);}',
      '.jg-title{font-size:19px;font-weight:800;letter-spacing:-.6px;color:#0b1526;margin-top:10px;}',
      '.jg-sub{margin-top:5px;font-size:11.5px;line-height:1.55;font-weight:500;letter-spacing:-.15px;color:rgba(32,48,70,.6);}',
      '.jg-up{display:flex;align-items:center;gap:13px;padding:13px;border-radius:20px;background:linear-gradient(180deg,rgba(255,255,255,.72),rgba(246,250,255,.5));border:1px dashed rgba(70,100,140,.32);box-shadow:inset 0 1px 0 rgba(255,255,255,.7);}',
      '.jg-up-thumb{position:relative;width:66px;height:66px;border-radius:16px;flex:0 0 auto;overflow:hidden;background:#e7eef8;box-shadow:0 6px 14px rgba(6,20,40,.22),0 0 0 2px rgba(255,255,255,.9);display:flex;align-items:center;justify-content:center;color:#93a3b8;cursor:pointer;}',
      '.jg-up-thumb img{width:100%;height:100%;object-fit:cover;display:block;}',
      '.jg-up-thumb .tick{position:absolute;right:-4px;bottom:-4px;width:22px;height:22px;border-radius:999px;background:#0f9d6b;border:2px solid #fff;display:flex;align-items:center;justify-content:center;box-shadow:0 3px 8px rgba(4,60,44,.35);}',
      '.jg-up-txt{flex:1;min-width:0;}',
      '.jg-up-txt .t1{font-size:12.5px;font-weight:800;letter-spacing:-.25px;color:#12233a;}',
      '.jg-up-txt .t2{margin-top:3px;font-size:10.5px;font-weight:500;color:rgba(35,52,74,.55);letter-spacing:-.1px;}',
      '.jg-up-txt .re{margin-top:6px;display:inline-block;font-size:11px;font-weight:800;color:#0b1526;text-decoration:underline;text-underline-offset:2px;background:none;border:0;padding:0;font-family:inherit;cursor:pointer;}',
      '.jg-up-btns{display:flex;gap:8px;margin-top:9px;}',
      '.jg-chip{flex:1;height:40px;border-radius:999px;display:flex;align-items:center;justify-content:center;gap:6px;background:#f5f9ff;border:1px solid rgba(30,50,80,.12);color:#26374d;font-size:12px;font-weight:700;letter-spacing:-.2px;box-shadow:inset 0 1px 0 #fff;cursor:pointer;font-family:inherit;}',
      '.jg-chip svg{opacity:.72;}',
      '.jg-note{margin:12px 4px 0;font-size:10.5px;line-height:1.55;font-weight:500;letter-spacing:-.1px;color:rgba(35,52,74,.55);text-align:center;}',
      /* 대기 */
      '.jg-waitico{width:66px;height:66px;border-radius:999px;margin:0 auto;display:flex;align-items:center;justify-content:center;background:linear-gradient(160deg,rgba(255,255,255,.92),rgba(232,242,255,.7));border:1px solid rgba(255,255,255,.95);box-shadow:0 12px 26px -12px rgba(6,20,40,.5),inset 0 1px 0 #fff;}',
      '.jg-waith{text-align:center;margin-top:14px;font-size:17.5px;font-weight:800;letter-spacing:-.55px;color:#0b1526;}',
      '.jg-waitp{text-align:center;margin:7px 2px 0;font-size:11.5px;line-height:1.6;font-weight:500;letter-spacing:-.15px;color:rgba(32,48,70,.6);}',
      '.jg-req{display:flex;align-items:center;gap:11px;margin-top:16px;padding:11px;border-radius:18px;background:#fbfdff;border:1px solid rgba(30,50,80,.09);box-shadow:inset 0 1px 0 #fff;}',
      '.jg-req img{width:46px;height:46px;border-radius:13px;object-fit:cover;box-shadow:0 4px 10px rgba(6,20,40,.2);}',
      '.jg-req .id{font-size:13.5px;font-weight:800;letter-spacing:-.2px;color:#12233a;}',
      '.jg-req .meta{margin-top:3px;font-size:10.5px;font-weight:600;color:rgba(35,52,74,.55);}',
      '.jg-steps{display:flex;align-items:center;gap:5px;margin-top:16px;}',
      '.jg-step{flex:1;height:30px;border-radius:999px;display:flex;align-items:center;justify-content:center;font-size:10px;font-weight:800;letter-spacing:-.2px;color:#4a5f77;background:#f2f6fc;border:1px solid rgba(30,50,80,.08);}',
      '.jg-step.done{background:rgba(15,23,42,.09);color:#1e3a5f;}',
      '.jg-step.now{background:#0f172a;color:#f8fafc;border-color:#0f172a;box-shadow:0 8px 16px -8px rgba(15,23,42,.8);}',
      '.jg-zone{display:inline-flex;align-items:center;height:24px;padding:0 10px;border-radius:999px;font-size:10.5px;font-weight:800;background:rgba(59,130,246,.14);color:#1d4ed8;border:1px solid rgba(59,130,246,.28);}',
      '.jg-sel{appearance:none;-webkit-appearance:none;background-image:linear-gradient(45deg,transparent 50%,#64748b 50%),linear-gradient(135deg,#64748b 50%,transparent 50%);background-position:calc(100% - 22px) 25px,calc(100% - 16px) 25px;background-size:6px 6px,6px 6px;background-repeat:no-repeat;padding-right:46px;cursor:pointer;}',
      '.jg-crew-sel{height:28px;border-radius:999px;border:1px solid rgba(30,50,80,.18);background:#fff;color:#1e293b;font-size:11.5px;font-weight:800;font-family:inherit;padding:0 8px;cursor:pointer;}',
      '.jg-shift-details{margin-top:16px;padding:12px 14px;border-radius:22px;background:linear-gradient(180deg,#fdfeff,#f6faff);border:1px solid rgba(30,50,80,.09);box-shadow:inset 0 1px 0 #fff;}',
      '.jg-shift-details > summary{cursor:pointer;font-size:12.5px;font-weight:900;letter-spacing:-.2px;color:#0b1526;outline:none;}',
      '.jg-shift-details[open] > summary{margin-bottom:10px;}',
      '.jg-shift-head{margin:2px 2px 12px;padding:13px 15px;border-radius:18px;background:linear-gradient(160deg,rgba(222,255,59,.22),rgba(163,197,0,.08));border:1px solid rgba(163,197,0,.34);}',
      '.jg-shift-head .t{font-size:14px;font-weight:900;letter-spacing:-.3px;color:#1f2a08;}',
      '.jg-shift-head .d{margin-top:5px;font-size:11.5px;font-weight:600;line-height:1.55;color:#3d4a10;}',
      '.jg-shift-row{display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:18px;background:linear-gradient(180deg,#fdfeff,#f6faff);border:1px solid rgba(30,50,80,.09);}',
      '.jg-shift-row + .jg-shift-row{margin-top:8px;}',
      '.jg-shift-crew{flex:0 0 44px;font-size:14px;font-weight:900;color:#0b1526;}',
      '.jg-shift-opts{display:flex;flex-wrap:wrap;gap:6px;flex:1;}',
      '.jg-shift-opt{min-width:52px;height:36px;padding:0 10px;border-radius:999px;border:1px solid rgba(30,50,80,.14);background:#fff;color:#334155;font-size:12.5px;font-weight:800;font-family:inherit;cursor:pointer;}',
      '.jg-shift-opt.on{background:#0f172a;border-color:#0f172a;color:#DEFF3B;box-shadow:0 10px 18px -12px rgba(15,23,42,.9);}',
      '.jg-shift-save{width:100%;height:46px;margin-top:12px;border-radius:999px;border:0;background:linear-gradient(160deg,#10a878,#0b7f5b);color:#fff;font-size:14px;font-weight:900;font-family:inherit;cursor:pointer;box-shadow:0 12px 22px -12px rgba(11,127,91,.95);}',
      '.jg-shift-prev{margin-top:14px;padding:12px 14px;border-radius:18px;background:#f8fbff;border:1px solid rgba(30,50,80,.09);font-size:11.5px;font-weight:700;color:#334155;line-height:1.7;white-space:pre-wrap;}',
      /* 관리자 창 */
      '#jgAdmin{position:fixed;inset:0;z-index:2147483200;display:none;align-items:center;justify-content:center;padding:16px;overflow:auto;font-family:"Pretendard","Apple SD Gothic Neo","Noto Sans KR","Malgun Gothic",system-ui,sans-serif;color:#0f172a;background:radial-gradient(120% 92% at 50% 46%,rgba(3,9,18,.46) 0%,rgba(3,9,18,.66) 62%,rgba(2,6,12,.82) 100%);-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px);}',
      '#jgAdmin.on{display:flex;}',
      '#jgAdmin *{box-sizing:border-box;}',
      '#jgAdmin .jg-adm{position:relative;width:min(980px,100%);max-height:calc(100vh - 32px);overflow:auto;border-radius:28px;padding:24px 28px 20px;background:radial-gradient(120% 92% at 6% -8%,#fff 0%,rgba(255,255,255,0) 60%),linear-gradient(158deg,#fff 0%,#fdfeff 40%,#eef5ff 100%);border:1px solid rgba(255,255,255,.98);box-shadow:0 0 80px rgba(146,196,255,.18),0 48px 96px -30px rgba(2,8,20,.92),0 14px 34px rgba(2,8,20,.38),inset 0 1px 0 #fff;}',
      '.jg-atop{display:flex;align-items:center;justify-content:space-between;gap:16px;}',
      '.jg-abrand{display:flex;align-items:center;gap:10px;min-width:0;}',
      '.jg-abrand img{width:36px;height:36px;border-radius:11px;flex:0 0 auto;box-shadow:0 6px 14px rgba(2,14,26,.24);}',
      '.jg-abrand .bt{font-size:15px;font-weight:800;letter-spacing:-.35px;color:#0b1526;}',
      '.jg-abrand .bs{margin-top:2px;font-size:10.5px;font-weight:600;color:rgba(30,48,72,.52);}',
      '.jg-aright{display:flex;align-items:center;gap:8px;flex:0 0 auto;}',
      '.jg-out{height:32px;padding:0 13px;border-radius:999px;background:#f5f9ff;border:1px solid rgba(30,50,80,.12);color:#5a6c82;font-size:11.5px;font-weight:800;cursor:pointer;font-family:inherit;}',
      '.jg-x{width:32px;height:32px;border-radius:999px;display:flex;align-items:center;justify-content:center;background:#f5f9ff;border:1px solid rgba(30,50,80,.12);color:#5a6c82;font-size:13px;font-weight:700;cursor:pointer;box-shadow:inset 0 1px 0 #fff;}',
      '.jg-tabs{display:inline-flex;align-items:center;gap:4px;margin-top:18px;padding:5px;border-radius:999px;background:#eef4fb;border:1px solid rgba(30,50,80,.07);box-shadow:inset 0 1px 0 #fff,0 6px 16px -14px rgba(4,14,32,.6);}',
      '.jg-tab{display:flex;align-items:center;gap:8px;height:40px;padding:0 20px;border-radius:999px;font-size:13.5px;font-weight:800;letter-spacing:-.25px;color:#46586e;background:none;border:0;cursor:pointer;font-family:inherit;}',
      '.jg-tab .tc{display:inline-flex;align-items:center;justify-content:center;min-width:22px;height:22px;padding:0 7px;border-radius:999px;background:rgba(15,23,42,.10);color:#1e3a5f;font-size:11px;font-weight:900;}',
      '.jg-tab.on{background:#0f172a;color:#f8fafc;box-shadow:0 12px 22px -12px rgba(15,23,42,.95),inset 0 1px 0 rgba(255,255,255,.16);}',
      '.jg-tab.on .tc{background:rgba(244,63,94,.92);color:#fff;}',
      '.jg-tab.on svg{stroke:#DEFF3B;}',
      /* 2026-12-21 — 무료 관리자 KPI 대시보드(admin-kpi-kakao.html) 바로 열기 링크 (새 창) */
      '.jg-kpi-row{margin-top:10px;display:flex;}',
      '.jg-kpi-link{display:inline-flex;align-items:center;gap:6px;height:34px;padding:0 14px;border-radius:999px;background:linear-gradient(160deg,#e0f2fe,#bae6fd);border:1px solid rgba(3,105,161,.28);color:#075985;font-size:12px;font-weight:800;letter-spacing:-.2px;text-decoration:none;white-space:nowrap;box-shadow:inset 0 1px 0 #fff,0 6px 16px -12px rgba(4,14,32,.6);}',
      '.jg-kpi-link:hover{filter:brightness(1.03);}',
      /* 2026-12-19 18:43 수뽕 님 — 보고서·실적 버튼은 상단 헤더 오른쪽으로 복원, 관리자 창 안 보고서 바로 열기 버튼(.jg-quick)은 제거 */
      '.jg-panel{margin-top:18px;}',
      '.jg-psub{margin:0 0 12px 2px;font-size:12px;font-weight:600;letter-spacing:-.15px;color:rgba(32,48,70,.58);}',
      '.jg-list{display:flex;flex-direction:column;gap:10px;}',
      '.jg-row{display:flex;align-items:center;gap:14px;padding:12px 14px;border-radius:22px;background:linear-gradient(180deg,#fdfeff,#f6faff);border:1px solid rgba(30,50,80,.09);box-shadow:inset 0 1px 0 #fff;}',
      '.jg-row .ph{width:56px;height:56px;border-radius:16px;object-fit:cover;flex:0 0 auto;box-shadow:0 6px 14px rgba(6,20,40,.22),0 0 0 2px rgba(255,255,255,.9);background:#e7eef8;display:flex;align-items:center;justify-content:center;font-weight:900;color:#93a3b8;font-size:18px;}',
      '.jg-info{flex:1;min-width:0;}',
      '.jg-id{display:flex;align-items:center;gap:8px;font-size:15px;font-weight:800;letter-spacing:-.3px;color:#0b1526;flex-wrap:wrap;}',
      '.jg-meta{margin-top:5px;font-size:11.5px;font-weight:600;letter-spacing:-.1px;color:rgba(35,52,74,.55);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
      '.jg-btns{display:flex;gap:8px;flex:0 0 auto;}',
      '.jg-ok{min-width:78px;height:44px;border-radius:999px;border:0;background:linear-gradient(160deg,#10a878,#0b7f5b);color:#fff;font-family:inherit;font-size:13.5px;font-weight:800;letter-spacing:-.2px;box-shadow:0 12px 22px -12px rgba(11,127,91,.95),inset 0 1px 0 rgba(255,255,255,.25);cursor:pointer;}',
      '.jg-del{min-width:64px;height:44px;border-radius:999px;background:#fff8f8;border:1px solid rgba(190,60,70,.38);color:#b4232f;font-family:inherit;font-size:13px;font-weight:800;letter-spacing:-.2px;box-shadow:inset 0 1px 0 #fff;cursor:pointer;}',
      '.jg-empty{padding:22px 14px;border-radius:20px;background:#f8fbff;border:1px dashed rgba(30,50,80,.16);text-align:center;font-size:12.5px;font-weight:600;color:rgba(35,52,74,.55);}',
      '.jg-gtitle{margin:16px 0 8px 2px;font-size:11px;font-weight:800;letter-spacing:.06em;color:rgba(32,48,70,.5);}',
      '.jg-afoot{margin-top:16px;padding-top:14px;border-top:1px solid rgba(30,50,80,.10);display:flex;align-items:center;gap:8px;font-size:11.5px;font-weight:600;letter-spacing:-.15px;color:rgba(35,52,74,.6);flex-wrap:wrap;}',
      '.jg-afoot b{color:#0f172a;font-weight:800;}',
      /* 데스크탑 로그인 요청 카드 */
      '.jg-dreq{margin-top:16px;padding:14px 16px;border-radius:22px;background:linear-gradient(160deg,rgba(222,255,59,.26),rgba(163,197,0,.10));border:1px solid rgba(163,197,0,.42);box-shadow:inset 0 1px 0 rgba(255,255,255,.7);}',
      '.jg-dreq .t{display:flex;align-items:center;gap:8px;font-size:14px;font-weight:900;letter-spacing:-.3px;color:#243005;}',
      '.jg-dreq .d{margin-top:5px;font-size:11.5px;font-weight:600;line-height:1.55;color:#3d4a10;}',
      '.jg-dreq .row{display:flex;gap:8px;margin-top:11px;}',
      '.jg-dreq .ok{background:linear-gradient(160deg,#0f172a,#1e293b);box-shadow:0 12px 22px -12px rgba(15,23,42,.95),inset 0 1px 0 rgba(255,255,255,.16);}',
      '.jg-dreq .no{background:#fff;border:1px solid rgba(30,50,80,.16);color:#334155;box-shadow:none;}',
      /* 구역 QR */
      '.jg-zlabel{display:flex;align-items:center;gap:8px;margin:0 0 9px 2px;font-size:11px;font-weight:800;letter-spacing:.06em;color:rgba(32,48,70,.5);}',
      '.jg-zones{display:grid;grid-template-columns:repeat(7,1fr);gap:7px;}',
      '.jg-zchip{height:36px;border-radius:999px;display:flex;align-items:center;justify-content:center;gap:6px;background:#f5f9fe;border:1px solid rgba(30,50,80,.12);color:#2b3a4f;font-size:12.5px;font-weight:800;letter-spacing:-.25px;box-shadow:inset 0 1px 0 #fff;cursor:pointer;font-family:inherit;}',
      '.jg-zchip .zd{width:5px;height:5px;border-radius:999px;background:rgba(45,64,88,.35);}',
      '.jg-zchip.on{background:#0f172a;border-color:#0f172a;color:#fff;box-shadow:0 12px 22px -14px rgba(15,23,42,.95),inset 0 1px 0 rgba(255,255,255,.18);}',
      '.jg-zchip.on .zd{background:#DEFF3B;box-shadow:0 0 0 3px rgba(222,255,59,.22);}',
      '.jg-qrbody{display:flex;gap:20px;margin-top:18px;align-items:stretch;}',
      '.jg-qrcard{width:396px;flex:0 0 auto;border-radius:26px;padding:16px 16px 15px;background:#fff;border:1px solid #fff;box-shadow:0 22px 46px -26px rgba(4,14,32,.55),0 0 0 1px rgba(15,23,42,.05),inset 0 1px 0 #fff;}',
      '.jg-qb{display:flex;align-items:center;justify-content:space-between;gap:8px;}',
      '.jg-qzone{display:inline-flex;align-items:center;gap:7px;height:27px;padding:0 11px;border-radius:999px;background:#0f172a;color:#fff;font-size:11px;font-weight:900;}',
      '.jg-qzone i{width:6px;height:6px;border-radius:999px;background:#DEFF3B;display:block;}',
      '.jg-qen{font-size:9.5px;font-weight:900;letter-spacing:.14em;color:rgba(35,52,74,.42);}',
      '.jg-qimg{display:block;width:100%;max-width:348px;aspect-ratio:1/1;height:auto;margin:11px auto 0;border-radius:12px;background:#fff;}',
      '.jg-qt1{margin-top:12px;text-align:center;font-size:15px;font-weight:900;letter-spacing:-.45px;color:#0b1526;}',
      '.jg-qt2{margin-top:5px;text-align:center;font-size:11.5px;font-weight:600;color:rgba(35,52,74,.58);}',
      '.jg-qbtns{display:flex;gap:8px;margin-top:13px;}',
      '.jg-qbtns .b1{flex:1;height:44px;border-radius:999px;border:0;background:#0f172a;color:#f8fafc;font-family:inherit;font-size:13px;font-weight:800;display:flex;align-items:center;justify-content:center;gap:7px;box-shadow:0 12px 22px -12px rgba(15,23,42,.9),inset 0 1px 0 rgba(255,255,255,.16);cursor:pointer;}',
      '.jg-qbtns .b2{flex:1;height:44px;border-radius:999px;background:#f5f9fe;border:1px solid rgba(30,50,80,.14);color:#26374d;font-size:13px;font-weight:800;display:flex;align-items:center;justify-content:center;gap:6px;cursor:pointer;font-family:inherit;}',
      '.jg-guide{flex:1;min-width:0;display:flex;flex-direction:column;gap:10px;}',
      '.jg-gd{display:flex;gap:11px;padding:12px 13px;border-radius:18px;flex:1;align-items:center;background:linear-gradient(180deg,#fdfeff,#f6faff);border:1px solid rgba(30,50,80,.09);box-shadow:inset 0 1px 0 #fff;}',
      '.jg-gd .n{width:24px;height:24px;flex:0 0 auto;border-radius:999px;display:flex;align-items:center;justify-content:center;background:#0f172a;color:#fff;font-size:11.5px;font-weight:900;}',
      '.jg-gd .t{font-size:12.5px;font-weight:800;letter-spacing:-.25px;color:#12233a;}',
      '.jg-gd .d{margin-top:3px;font-size:11px;line-height:1.5;font-weight:500;color:rgba(35,52,74,.6);}',
      '.jg-gnote{display:flex;gap:8px;padding:11px 13px;border-radius:16px;background:rgba(222,255,59,.16);border:1px solid rgba(163,197,0,.28);font-size:11px;line-height:1.5;font-weight:700;letter-spacing:-.1px;color:#3d4a10;}',
      /* 작업자 표시 — 상단 흰색 바 대신 구역 카드 안 (2026-12-02 수뽕 님 지시) */
      '.expand-card .enscape-logo-badge.jg-wbadge{padding:0 !important;overflow:hidden !important;background:#dbe6f3 !important;border:1px solid rgba(255,255,255,.90) !important;box-shadow:0 4px 12px rgba(2,10,24,.35),0 0 0 1px rgba(255,255,255,.55) !important;cursor:pointer;}',
      '.expand-card .enscape-logo-badge.jg-wbadge .jg-wph{display:block;width:100% !important;height:100% !important;object-fit:cover;border-radius:inherit !important;}',
      '.expand-card .enscape-logo-badge.jg-wbadge:active{transform:scale(.97);}',
      '.expand-card .enscape-title-group .jg-wname{margin-top:3px;font-size:12.5px !important;font-weight:800 !important;letter-spacing:-.2px;line-height:1.2 !important;color:rgba(255,255,255,.95) !important;text-shadow:0 1px 3px rgba(0,0,0,.55) !important;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:42vw;}',
      '@media (max-width:900px){.expand-card .enscape-title-group .jg-wname{font-size:12px !important;max-width:46vw;}}',
      /* 사진 보기 */
      '#jgPhoto{position:fixed;inset:0;z-index:2147483500;display:none;align-items:center;justify-content:center;flex-direction:column;gap:14px;background:rgba(4,10,20,.86);-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);font-family:"Pretendard","Noto Sans KR",system-ui,sans-serif;}',
      '#jgPhoto.on{display:flex;}',
      '#jgPhoto img{width:min(70vw,320px);height:min(70vw,320px);object-fit:cover;border-radius:26px;box-shadow:0 30px 70px -20px rgba(0,0,0,.8),0 0 0 3px rgba(255,255,255,.2);}',
      '#jgPhoto .cap{color:#e8eef8;font-size:14px;font-weight:800;}',
      '#jgPhoto .lo{padding:9px 18px;border-radius:999px;background:rgba(255,255,255,.12);border:1px solid rgba(255,255,255,.28);color:#e8eef8;font-size:12px;font-weight:800;cursor:pointer;font-family:inherit;}',
      /* QR 크게 보기 */
      '#jgQrBig{position:fixed;inset:0;z-index:2147483500;display:none;align-items:center;justify-content:center;flex-direction:column;gap:16px;background:rgba(4,10,20,.92);-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px);font-family:"Pretendard","Noto Sans KR",system-ui,sans-serif;}',
      '#jgQrBig.on{display:flex;}',
      '#jgQrBig .box{background:#fff;border-radius:24px;padding:20px;box-shadow:0 30px 80px -20px rgba(0,0,0,.9);}',
      '#jgQrBig canvas{display:block;width:min(74vw,74vh);height:min(74vw,74vh);}',
      '#jgQrBig .t{color:#fff;font-size:16px;font-weight:900;letter-spacing:-.4px;}',
      '#jgQrBig .x{position:absolute;top:16px;right:16px;width:40px;height:40px;border-radius:999px;background:rgba(255,255,255,.14);border:1px solid rgba(255,255,255,.3);color:#fff;font-size:16px;cursor:pointer;font-family:inherit;}',
      /* 토스트 */
      '#jgToast{position:fixed;left:50%;bottom:26px;transform:translate(-50%,14px);z-index:2147483600;max-width:calc(100vw - 32px);padding:11px 18px;border-radius:999px;background:rgba(15,23,42,.94);border:1px solid rgba(255,255,255,.18);color:#f8fafc;font-size:12.5px;font-weight:800;letter-spacing:-.2px;box-shadow:0 18px 40px -18px rgba(0,0,0,.9);opacity:0;pointer-events:none;transition:opacity .2s,transform .2s;font-family:"Pretendard","Noto Sans KR",system-ui,sans-serif;text-align:center;}',
      '#jgToast.on{opacity:1;transform:translate(-50%,0);}',
      /* 헤더 로그인 버튼: 글자 + 배지 */
      'html:not(.kiosk) body:not(.worker-zone-only) > header #loginBtn.login-btn{width:auto !important;height:auto !important;min-width:0 !important;padding:7px 14px 7px 11px !important;border-radius:9999px !important;display:inline-flex !important;align-items:center !important;gap:6px !important;background:transparent !important;border:1px solid rgba(255,255,255,.34) !important;color:#fff !important;box-shadow:none !important;}',
      'html:not(.kiosk) body:not(.worker-zone-only) > header #loginBtn.login-btn #loginLabel{display:inline !important;font-size:12.5px !important;font-weight:800 !important;letter-spacing:-.2px !important;}',
      'html:not(.kiosk) body:not(.worker-zone-only) > header #loginBtn.login-btn svg{width:15px !important;height:15px !important;}',
      '#loginBtn .jg-badge{display:none;min-width:18px;height:18px;padding:0 5px;border-radius:999px;background:#ef4444;color:#fff;font-size:10.5px;font-weight:900;line-height:18px;text-align:center;box-shadow:0 0 0 2px rgba(15,23,42,.35);}',
      '#loginBtn .jg-badge.on{display:inline-block;}',
      '#jgDeskPill{position:fixed;bottom:84px;left:50%;transform:translateX(-50%);z-index:2147483000;display:none;align-items:center;gap:8px;padding:9px 14px;border-radius:999px;background:#0f172a;color:#f8fafc;font-size:12px;font-weight:800;border:1px solid rgba(255,255,255,.16);box-shadow:0 16px 34px -16px rgba(0,0,0,.9);cursor:pointer;font-family:"Pretendard","Noto Sans KR",system-ui,sans-serif;}',
      '#jgDeskPill.on{display:inline-flex;}',
      '#jgDeskPill .d{width:7px;height:7px;border-radius:999px;background:#DEFF3B;box-shadow:0 0 0 3px rgba(222,255,59,.22);}',
      /* ── 2026-12-12 수뽕 님 지시(파트 A): 리퀴드 글래스 로그인 — 첨부 가이드 §3① 그대로 ──
         카드는 반투명 다크 유리(블러 20·채도 160·24px·흰 테두리 .35) 위에 HSV 밝은 글자, 주요 버튼은 Action Blue.
         기존 흰 카드 규칙은 지우지 않고 덮어쓴다(되돌릴 때 이 블록만 빼면 된다). */
      '#jgGate .jg-card{background:linear-gradient(135deg,rgba(255,255,255,.22) 0%,rgba(255,255,255,.08) 100%);-webkit-backdrop-filter:blur(20px) saturate(160%);backdrop-filter:blur(20px) saturate(160%);border:1px solid rgba(255,255,255,.35);border-radius:24px;box-shadow:0 20px 40px rgba(0,0,0,.35),inset 0 1px 1px rgba(255,255,255,.45);}',
      '#jgGate .jg-card::before{background:linear-gradient(118deg,rgba(255,255,255,.30) 0%,rgba(255,255,255,.08) 30%,rgba(255,255,255,0) 60%);opacity:1;}',
      /* 로고: 네모 배지·테두리·그림자 없이 투명 누끼만 + 가이드의 drop-shadow */
      '.jg-brand img{width:42px;height:42px;border-radius:0;background:none;box-shadow:none;filter:drop-shadow(0 4px 12px rgba(15,23,42,.45));}',
      '.jg-abrand img{width:36px;height:36px;border-radius:0;background:none;box-shadow:none;filter:drop-shadow(0 4px 12px rgba(15,23,42,.45));}',
      '.jg-bt{color:#f8fafc;}',
      '.jg-bs{color:rgba(226,232,240,.66);}',
      '.jg-lb{color:#e2e8f0;}',
      '.jg-inp{border:1px solid rgba(255,255,255,.26);background:rgba(15,23,42,.34);color:#f8fafc;box-shadow:inset 0 1px 2px rgba(2,8,20,.34);}',
      '.jg-inp.jg-sel{background-image:linear-gradient(45deg,transparent 50%,rgba(226,232,240,.88) 50%),linear-gradient(135deg,rgba(226,232,240,.88) 50%,transparent 50%);background-position:calc(100% - 22px) 25px,calc(100% - 16px) 25px;background-size:6px 6px,6px 6px;background-repeat:no-repeat;cursor:pointer;}',
      '.jg-inp::placeholder{color:rgba(226,232,240,.48);}',
      '.jg-inp:focus{border-color:rgba(147,197,253,.75);box-shadow:0 0 0 4px rgba(37,99,235,.28),inset 0 1px 2px rgba(2,8,20,.34);}',
      '.jg-eye{color:rgba(226,232,240,.66);}',
      '.jg-eye:hover{background:rgba(255,255,255,.10);color:#fff;}',
      '.jg-hint{color:rgba(226,232,240,.58);}',
      '.jg-err{color:#fda4af;}',
      '.jg-btn{background:linear-gradient(135deg,#2563EB 0%,#1D4ED8 100%);color:#fff;box-shadow:0 14px 26px -10px rgba(29,78,216,.80),inset 0 1px 0 rgba(255,255,255,.28);}',
      '.jg-btn:disabled{opacity:.55;}',
      '.jg-ghost{background:rgba(255,255,255,.10);border:1px solid rgba(255,255,255,.28);color:#e8eef8;box-shadow:inset 0 1px 0 rgba(255,255,255,.16);}',
      '.jg-link{color:#fff;}',
      '.jg-foot{border-top:1px solid rgba(255,255,255,.18);color:rgba(226,232,240,.70);}',
      '.jg-foot b{color:#fff;}',
      '.jg-foot svg{opacity:.85;stroke:#cbd5e1;}',
      '.jg-title{color:#f8fafc;}',
      '.jg-sub{color:rgba(226,232,240,.70);}',
      '.jg-zbadge{background:linear-gradient(160deg,rgba(16,185,129,.32),rgba(5,150,105,.18));border:1px solid rgba(52,211,153,.55);color:#bbf7d0;box-shadow:inset 0 1px 0 rgba(255,255,255,.20);}',
      '.jg-up{background:rgba(15,23,42,.26);border:1px dashed rgba(203,213,225,.42);box-shadow:none;}',
      '.jg-up-txt .t1{color:#f1f5f9;}',
      '.jg-up-txt .t2{color:rgba(226,232,240,.62);}',
      '.jg-up-txt .re{color:#bfdbfe;}',
      '.jg-up-thumb{background:rgba(15,23,42,.42);box-shadow:0 6px 14px rgba(2,8,20,.42),0 0 0 1px rgba(255,255,255,.24);}',
      '.jg-chip{background:rgba(255,255,255,.10);border:1px solid rgba(255,255,255,.24);color:#e8eef8;box-shadow:inset 0 1px 0 rgba(255,255,255,.14);}',
      '.jg-chip svg{stroke:#e8eef8;}',
      '.jg-note{color:rgba(226,232,240,.60);}',
      '.jg-waitico{background:linear-gradient(160deg,rgba(255,255,255,.22),rgba(255,255,255,.08));border:1px solid rgba(255,255,255,.30);box-shadow:inset 0 1px 0 rgba(255,255,255,.30);}',
      '.jg-waitico svg{stroke:#dbeafe;}',
      '.jg-waith{color:#f8fafc;}',
      '.jg-waitp{color:rgba(226,232,240,.70);}',
      '.jg-req{background:rgba(15,23,42,.28);border:1px solid rgba(255,255,255,.18);box-shadow:none;}',
      '.jg-req .id{color:#f1f5f9;}',
      '.jg-req .meta{color:rgba(226,232,240,.60);}',
      '.jg-step{background:rgba(255,255,255,.10);border:1px solid rgba(255,255,255,.18);color:#cbd5e1;}',
      '.jg-step.done{background:rgba(37,99,235,.28);color:#dbeafe;}',
      '.jg-step.now{background:linear-gradient(135deg,#2563EB,#1D4ED8);color:#fff;border-color:rgba(191,219,254,.62);box-shadow:0 8px 16px -8px rgba(29,78,216,.85);}',
      '.jg-zone{background:rgba(37,99,235,.24);color:#bfdbfe;border:1px solid rgba(96,165,250,.45);}',
      /* 관리자 창(#jgAdmin)도 같은 유리 계열로 맞춘다 — QR 카드만 종이처럼 흰색 유지(스캔용) */
      '#jgAdmin .jg-adm{background:linear-gradient(135deg,rgba(255,255,255,.20) 0%,rgba(255,255,255,.07) 100%);-webkit-backdrop-filter:blur(20px) saturate(160%);backdrop-filter:blur(20px) saturate(160%);border:1px solid rgba(255,255,255,.35);border-radius:24px;box-shadow:0 20px 40px rgba(0,0,0,.35),inset 0 1px 1px rgba(255,255,255,.45);}',
      '.jg-abrand .bt{color:#f8fafc;}',
      '.jg-abrand .bs{color:rgba(226,232,240,.62);}',
      '.jg-out{background:rgba(255,255,255,.10);border:1px solid rgba(255,255,255,.26);color:#e2e8f0;}',
      '.jg-x{background:rgba(255,255,255,.10);border:1px solid rgba(255,255,255,.26);color:#e2e8f0;}',
      '.jg-kpi-link{background:rgba(56,189,248,.16);border:1px solid rgba(125,211,252,.45);color:#e0f2fe;box-shadow:inset 0 1px 0 rgba(255,255,255,.16);}',
      '.jg-tabs{background:rgba(15,23,42,.30);border:1px solid rgba(255,255,255,.16);box-shadow:inset 0 1px 0 rgba(255,255,255,.16),0 6px 16px -14px rgba(2,8,20,.7);}',
      '.jg-tab{color:#cbd5e1;}',
      '.jg-tab .tc{background:rgba(255,255,255,.16);color:#f1f5f9;}',
      '.jg-tab.on{background:linear-gradient(135deg,#2563EB,#1D4ED8);color:#fff;box-shadow:0 12px 22px -12px rgba(29,78,216,.95),inset 0 1px 0 rgba(255,255,255,.28);}',
      '.jg-tab.on .tc{background:rgba(255,255,255,.26);color:#fff;}',
      '.jg-tab.on svg{stroke:#fff;}',
      '.jg-psub{color:rgba(226,232,240,.70);}',
      '.jg-row{background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.16);box-shadow:inset 0 1px 0 rgba(255,255,255,.14);}',
      '.jg-row .ph{background:rgba(15,23,42,.42);color:rgba(226,232,240,.60);box-shadow:0 6px 14px rgba(2,8,20,.42),0 0 0 1px rgba(255,255,255,.22);}',
      '.jg-id{color:#f8fafc;}',
      '.jg-meta{color:rgba(226,232,240,.60);}',
      '.jg-empty{background:rgba(255,255,255,.06);border:1px dashed rgba(255,255,255,.28);color:rgba(226,232,240,.64);}',
      '.jg-gtitle{color:rgba(226,232,240,.55);}',
      '.jg-afoot{border-top:1px solid rgba(255,255,255,.16);color:rgba(226,232,240,.68);}',
      '.jg-afoot b{color:#fff;}',
      '.jg-afoot svg{stroke:#cbd5e1;}',
      '.jg-del{background:rgba(244,63,94,.16);border:1px solid rgba(251,113,133,.48);color:#fecdd3;box-shadow:none;}',
      '.jg-zlabel{color:rgba(226,232,240,.60);}',
      '.jg-zchip{background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.20);color:#e2e8f0;box-shadow:inset 0 1px 0 rgba(255,255,255,.12);}',
      '.jg-zchip .zd{background:rgba(226,232,240,.45);}',
      '.jg-zchip.on{background:linear-gradient(135deg,#2563EB,#1D4ED8);border-color:rgba(191,219,254,.62);color:#fff;}',
      '.jg-zchip.on .zd{background:#DEFF3B;box-shadow:0 0 0 3px rgba(222,255,59,.24);}',
      '.jg-gd{background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.16);box-shadow:inset 0 1px 0 rgba(255,255,255,.12);}',
      '.jg-gd .n{background:linear-gradient(135deg,#2563EB,#1D4ED8);color:#fff;}',
      '.jg-gd .t{color:#f1f5f9;}',
      '.jg-gd .d{color:rgba(226,232,240,.64);}',
      '.jg-gnote{background:rgba(222,255,59,.12);border:1px solid rgba(222,255,59,.32);color:#e9f3c2;}',
      '.jg-gnote svg{stroke:#DEFF3B;}',
      '.jg-qrcard{background:#fff;border:1px solid #fff;}',
      '.jg-qt1{color:#0b1526;}',
      '.jg-qt2{color:rgba(35,52,74,.58);}',
      /* 좁은 화면 */
      '@media (max-width:900px){',
      '  #jgGate{padding:16px;align-items:flex-start;}',
      '  #jgGate .jg-wrap{align-items:flex-start;padding-top:14px;flex-direction:column;gap:0;}',
      '  #jgGate .jg-mascot{position:relative; right:auto; bottom:auto; height:auto; min-height:0; width:100%; margin:0 auto 2px;}',
      '  #jgGate .jg-mfig{height:clamp(120px,21vh,190px); width:auto; margin:0 auto;}',
      '  #jgGate .jg-mbub{position:relative; left:auto; bottom:auto; transform:none; margin-bottom:9px;}',
      '  #jgGate .jg-mbub b{font-size:13.5px;}',
      '  #jgGate .jg-mbub span{font-size:10px;}',
      '  #jgGate .jg-card{width:100%;border-radius:26px;padding:20px 20px 18px;}',
      '  #jgGate .jg-brand img{width:32px;height:32px;border-radius:10px;}',
      '  #jgGate .jg-bt{font-size:13px;}',
      '  #jgGate .jg-bs{font-size:9.5px;}',
      '  .jg-field{margin-top:18px;}',
      '  .jg-inp{height:50px;font-size:14.5px;}',
      '  .jg-btn{height:52px;font-size:15px;}',
      '  .jg-foot{font-size:11px;gap:6px;}',
      '  #jgAdmin{padding:10px;}',
      '  #jgAdmin .jg-adm{width:100%;border-radius:24px;padding:16px 14px 14px;max-height:calc(100vh - 20px);}',
      '  .jg-tabs{margin-top:14px;}',
      '  .jg-tab{height:36px;padding:0 13px;font-size:12px;gap:6px;}',
      '  .jg-kpi-row{margin-top:8px;}',
      '  .jg-kpi-link{height:32px;padding:0 11px;font-size:11px;}',
      '  .jg-row{gap:10px;padding:10px 11px;border-radius:18px;}',
      '  .jg-row .ph{width:44px;height:44px;border-radius:13px;}',
      '  .jg-id{font-size:13.5px;}',
      '  .jg-meta{font-size:10.5px;}',
      '  .jg-ok{min-width:56px;height:38px;font-size:12px;}',
      '  .jg-del{min-width:52px;height:38px;font-size:11.5px;}',
      '  .jg-zones{grid-template-columns:repeat(4,1fr);gap:6px;}',
      '  .jg-zchip{height:33px;font-size:11.5px;}',
      '  .jg-qrbody{flex-direction:column;gap:14px;}',
      '  .jg-qrcard{width:100%;border-radius:22px;}',
      '  .jg-qimg{max-width:min(72vw,300px);}',
      '  .jg-guide{gap:8px;}',
      '  .jg-gd{padding:10px 12px;border-radius:16px;}',
      '}',
      /* 아주 낮은 화면: 캐릭터·말풍선을 줄여 카드가 스크롤 없이 들어오게 */
      '@media (max-width:900px) and (max-height:760px){',
      '  #jgGate .jg-mfig{height:104px;}',
      '  #jgGate .jg-mbub{display:none;}',
      '}',
      /* 잠금 중 배경 깜빡임 방지 */
      'html.jg-pending-lock body{opacity:0;}'
    ].join('\n');
    document.head.appendChild(st);
  }

  function ensureDom() {
    injectStyle();
    if (!$('jgGate')) {
      var g = document.createElement('div');
      g.id = 'jgGate';
      g.setAttribute('role', 'dialog');
      g.setAttribute('aria-modal', 'true');
      g.setAttribute('aria-label', '지수 통합 관제 상황실 로그인');
      g.innerHTML =
        '<div class="jg-bgwrap"><img class="jg-bg" src="./assets/plant-map-real-rain.webp?v=202701011940" alt=""><div class="jg-tint"></div><div class="jg-vig"></div></div>' +
        '<div class="jg-scrim"></div>' +
        '<div class="jg-wrap">' +
          /* 2026-12-05 2안: 어서 오세요! 말풍선 + 퓨처엠 유니폼 전신 (클릭 통과 · aria-hidden) */
          '<div class="jg-mascot" id="jgMascot" aria-hidden="true">' +
            '<div class="jg-mbub"><b>어서 오세요!</b><span>오늘도 안전제일, 지수예요</span></div>' +
            '<div class="jg-mfig"><span class="jg-mshadow"></span><img src="./assets/jisu-futurem-hero.png?v=202612161040" alt="" draggable="false"></div>' +
          '</div>' +
          '<div class="jg-card" id="jgCard"></div>' +
        '</div>';
      document.body.appendChild(g);
    }
    if (!$('jgAdmin')) {
      var a = document.createElement('div');
      a.id = 'jgAdmin';
      a.setAttribute('role', 'dialog');
      a.setAttribute('aria-modal', 'true');
      a.setAttribute('aria-label', '관리자 창');
      a.innerHTML = '<div class="jg-adm" id="jgAdminCard"></div>';
      document.body.appendChild(a);
    }
    if (!$('jgPhoto')) {
      var p = document.createElement('div');
      p.id = 'jgPhoto';
      p.innerHTML = '<img id="jgPhotoImg" alt=""><div class="cap" id="jgPhotoCap"></div><button type="button" class="lo" id="jgPhotoLogout">로그아웃</button>';
      document.body.appendChild(p);
      p.addEventListener('click', function (e) { if (e.target === p) p.classList.remove('on'); });
      var lo = $('jgPhotoLogout');
      if (lo) lo.addEventListener('click', function () { p.classList.remove('on'); logoutWorker(); });
    }
    if (!$('jgQrBig')) {
      var q = document.createElement('div');
      q.id = 'jgQrBig';
      q.innerHTML = '<button type="button" class="x" id="jgQrBigClose" aria-label="닫기">✕</button><div class="t" id="jgQrBigTitle"></div><div class="box"><canvas id="jgQrBigCanvas"></canvas></div>';
      document.body.appendChild(q);
      q.addEventListener('click', function (e) { if (e.target === q) q.classList.remove('on'); });
      var qc = $('jgQrBigClose');
      if (qc) qc.addEventListener('click', function () { q.classList.remove('on'); });
    }
    if (!$('jgToast')) {
      var t = document.createElement('div');
      t.id = 'jgToast';
      t.setAttribute('role', 'status');
      document.body.appendChild(t);
    }
    if (!$('jgDeskPill')) {
      var dp = document.createElement('button');
      dp.type = 'button';
      dp.id = 'jgDeskPill';
      dp.innerHTML = '<span class="d"></span>PC 로그인 요청 · 승인하기';
      dp.addEventListener('click', function () { openPanel(); });
      document.body.appendChild(dp);
    }
    paintBadge();
  }

  function brandHtml(sub) {
    return '<div class="jg-brand"><img src="./hs-logo-clear.png?v=202612161040" alt="HS">' +
      '<div><div class="jg-bt">지수 통합 관제 상황실</div><div class="jg-bs">POSCO-M · ' + esc(sub) + '</div></div></div>';
  }

  var EYE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.6 12S6.2 5.9 12 5.9 21.4 12 21.4 12 17.8 18.1 12 18.1 2.6 12 2.6 12Z" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"/><circle cx="12" cy="12" r="3.1" fill="none" stroke="currentColor" stroke-width="1.85"/></svg>';
  var QRICO = '<svg viewBox="0 0 24 24" fill="none" stroke="#23344a" stroke-width="1.9" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1.6"/><rect x="14" y="3" width="7" height="7" rx="1.6"/><rect x="3" y="14" width="7" height="7" rx="1.6"/><path d="M14 14h3v3h-3zM20 14h1M20 20h1M14 20h3"/></svg>';
  var CLOCKICO = '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#1c2f49" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 7v5.4l3.4 2"/><circle cx="12" cy="12" r="8.2"/></svg>';

  function badgeSvg(txt) { return '<svg viewBox="0 0 24 24" aria-hidden="true" style="width:11px;height:11px" fill="none" stroke="#059669" stroke-width="2.4"><rect x="3" y="3" width="7" height="7" rx="1.4"/><rect x="14" y="3" width="7" height="7" rx="1.4"/><rect x="3" y="14" width="7" height="7" rx="1.4"/><path d="M14 14h3v3h-3zM20 14h1M20 20h1M14 20h3"/></svg>'; }

  /* ── 게이트 렌더 ──────────────────────────────────────────────────────── */
  function renderGate() {
    if (!S.gateMode) { hideGate(); return; }
    ensureDom();
    var card = $('jgCard');
    if (!card) return;
    var zone = currentZone();
    var html = '';

    if (S.gateMode === 'admin') {
      html =
        brandHtml('관리자 로그인') +
        '<div class="jg-field"><label class="jg-lb" for="jgAdminId">아이디</label>' +
        '<input class="jg-inp" id="jgAdminId" type="text" placeholder="관리자 아이디를 입력하세요" autocomplete="username" spellcheck="false"></div>' +
        '<div class="jg-field"><label class="jg-lb" for="jgAdminPw">비밀번호</label>' +
        '<div class="jg-pw"><input class="jg-inp" id="jgAdminPw" type="password" placeholder="비밀번호를 입력하세요" autocomplete="current-password">' +
        '<button type="button" class="jg-eye" id="jgAdminEye" aria-label="비밀번호 보기" aria-pressed="false">' + EYE + '</button></div>' +
        '<div class="jg-hint">관리자·개발자 계정으로 로그인합니다. 지수 관리자는 등록된 폰 1대에서만, PC는 그 폰의 승인을 받아 로그인됩니다.</div></div>' +
        '<div class="jg-err" id="jgErr">' + esc(S.gateMsg || '') + '</div>' +
        '<button type="button" class="jg-btn" id="jgAdminGo">로그인</button>' +
        '<div class="jg-foot">' + QRICO + '<span>가입이 필요하신가요? <b>관리자 화면의 구역 QR로 가입</b></span></div>';
      card.innerHTML = html;
      bindAdminLogin();
    } else if (S.gateMode === 'worker') {
      html =
        brandHtml('작업자 로그인') +
        '<div class="jg-field"><label class="jg-lb" for="jgWorkerName">이름 (아이디)</label>' +
        '<input class="jg-inp" id="jgWorkerName" type="text" placeholder="이름을 입력하세요 (예: 홍길동)" autocomplete="off" maxlength="20">' +
        '<div class="jg-hint">가입할 때 등록한 이름으로 로그인됩니다.</div></div>' +
        '<div class="jg-err" id="jgErr">' + esc(S.gateMsg || '') + '</div>' +
        '<button type="button" class="jg-btn" id="jgWorkerGo">로그인</button>' +
        '<div class="jg-foot">' + QRICO + '<span>가입이 필요하신가요? <button type="button" class="jg-link" id="jgGoEnroll">QR로 가입하기</button></span></div>';
      card.innerHTML = html;
      bindWorkerLogin();
    } else if (S.gateMode === 'enroll') {
      var zp = zone || zoneOf(S.enrollZone || '') || null;
      var zk = (zp && zp.k) || S.enrollZone || '';
      var ep = safePhotoUrl(S.enrollPhoto);   /* 2026-12-23 H-10 — 가입 사진을 주소 검증 뒤에만 img src 로 넣는다 */
      html =
        brandHtml('작업자 가입') +
        '<div class="jg-head"><span class="jg-zbadge">' + badgeSvg() + esc(zoneLabel(zk)) + ' 구역 가입</span>' +
        '<div class="jg-title">가입 요청</div>' +
        '<div class="jg-sub">구역 QR로 접속했습니다.<br>이름과 본인 사진을 등록해 주세요.</div></div>' +
        '<div class="jg-field"><label class="jg-lb" for="jgEnrollName">이름 (아이디)</label>' +
        '<input class="jg-inp" id="jgEnrollName" type="text" placeholder="이름을 입력하세요 (예: 홍길동)" autocomplete="off" maxlength="20"></div>' +
        '<div class="jg-field"><label class="jg-lb" for="jgEnrollCrew">소속 조</label>' +
        '<select class="jg-inp jg-sel" id="jgEnrollCrew"><option value="">조 선택 (미지정)</option>' +
        CREW_OPTS.map(function (c) { return '<option value="' + c + '"' + (S.enrollCrew === c ? ' selected' : '') + '>' + c + '</option>'; }).join('') +
        '</select><div class="jg-hint">4조 2교대(주주휴휴야야 · 08/18시) 근무조입니다. 승인 후 관리자가 바꿀 수 있습니다.</div></div>' +
        '<div class="jg-field"><label class="jg-lb">사진 등록</label>' +
        '<div class="jg-up"><div class="jg-up-thumb" id="jgUpThumb">' + (ep ? '<img src="' + ep + '" alt=""><span class="tick"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12.5l5 5L20 6.5"/></svg></span>' : '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#93a3b8" stroke-width="1.8"><circle cx="12" cy="9" r="3.4"/><path d="M5 20c1.4-3.6 4-5.4 7-5.4s5.6 1.8 7 5.4"/></svg>') + '</div>' +
        '<div class="jg-up-txt"><div class="t1" id="jgUpT1">' + (ep ? '본인 사진 등록됨' : '본인 사진을 등록해 주세요') + '</div>' +
        '<div class="t2">얼굴이 잘 보이는 사진으로 갤러리에서 선택해 주세요</div>' +
        (ep ? '<button type="button" class="re" id="jgUpRe">다시 선택</button>' : '') + '</div></div>' +
        '<div class="jg-up-btns">' +
        '<button type="button" class="jg-chip" id="jgAlb"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#26374d" stroke-width="2"><rect x="3.5" y="4.5" width="17" height="15" rx="3"/><path d="M6 16l4-4.6 3.2 3.4L16 12l3 4" stroke-linejoin="round"/><circle cx="9" cy="9" r="1.4"/></svg>갤러리에서 사진 선택</button></div>' +
        '<input type="file" id="jgAlbInput" accept="image/*" style="display:none"></div>' +
        '<div class="jg-err" id="jgErr">' + esc(S.gateMsg || '') + '</div>' +
        '<button type="button" class="jg-btn" id="jgEnrollGo">가입 승인 요청</button>' +
        '<div class="jg-note">관리자가 사진과 이름을 확인한 뒤 승인합니다.<br>승인되면 삭제 전까지 계속 로그인됩니다.</div>';
      card.innerHTML = html;
      bindEnroll();
    } else if (S.gateMode === 'pending') {
      var p = S.pending || {};
      html =
        brandHtml('가입 승인 대기') +
        '<div class="jg-waitico">' + CLOCKICO + '</div>' +
        '<div class="jg-waith">관리자 승인 대기 중입니다</div>' +
        '<div class="jg-waitp">가입 요청이 접수되었습니다.<br>관리자가 확인하면 바로 로그인됩니다.</div>' +
        '<div class="jg-req">' + (safePhotoUrl(p.photo) ? '<img src="' + safePhotoUrl(p.photo) + '" alt="">' : '<div class="ph" style="width:46px;height:46px;border-radius:13px;background:#e7eef8;display:flex;align-items:center;justify-content:center;font-weight:900;color:#93a3b8">' + esc((p.name || '?').slice(0, 1)) + '</div>') +
        '<div style="flex:1;min-width:0"><div class="id">' + esc(p.name || '') + '</div>' +
        '<div class="meta">' + esc(zoneLabel(p.zone)) + ' 구역' + (normCrew(p.crew) ? ' · ' + esc(normCrew(p.crew)) : '') + ' · ' + esc(kst(p.at)) + ' 신청</div></div>' +
        '<span class="jg-zone">' + esc(zoneLabel(p.zone)) + '</span></div>' +
        '<div class="jg-steps"><div class="jg-step done">요청 접수</div><div class="jg-step now">관리자 확인</div><div class="jg-step">승인 완료</div></div>' +
        '<div class="jg-err" id="jgErr"></div>' +
        '<button type="button" class="jg-ghost" id="jgPendingRe" style="margin-top:16px">사진·이름 다시 등록</button>' +
        '<button type="button" class="jg-ghost" id="jgPendingBack" style="margin-top:9px">로그인 화면으로</button>' +
        '<div class="jg-note">승인 전에는 대시보드에 들어갈 수 없습니다.</div>';
      card.innerHTML = html;
      var b1 = $('jgPendingBack'); if (b1) b1.addEventListener('click', function () { S.pending = null; dropKey(K_PENDING); showLoginForContext(); });
      var b2 = $('jgPendingRe'); if (b2) b2.addEventListener('click', function () { S.pending = null; dropKey(K_PENDING); S.enrollPhoto = ''; openEnroll(zone && zone.k); });
    } else if (S.gateMode === 'askdesk') {
      var req = (S.desk && S.desk.req) || {};
      html =
        brandHtml('관리자 PC 승인') +
        '<div class="jg-waitico">' + CLOCKICO + '</div>' +
        '<div class="jg-waith">등록된 관리자 모바일에서 승인해 주세요</div>' +
        '<div class="jg-waitp">지수 관리자 폰의 관리자 창에 <b>PC 로그인 요청</b>이 떠 있습니다.<br>폰에서 [승인]을 누르면 이 PC가 바로 열립니다.</div>' +
        '<div class="jg-req"><div class="ph" style="width:46px;height:46px;border-radius:13px;background:#0f172a;color:#DEFF3B;display:flex;align-items:center;justify-content:center;font-weight:900;font-size:11px">PC</div>' +
        '<div style="flex:1;min-width:0"><div class="id">지수 관리자 · 데스크탑</div>' +
        '<div class="meta">' + esc(kst(req.at)) + ' 요청 · 승인 대기</div></div></div>' +
        '<div class="jg-steps"><div class="jg-step done">요청 접수</div><div class="jg-step now">모바일 승인</div><div class="jg-step">로그인 완료</div></div>' +
        '<div class="jg-err" id="jgErr">' + esc(S.gateMsg || '') + '</div>' +
        '<button type="button" class="jg-ghost" id="jgDeskCancel" style="margin-top:16px">요청 취소</button>' +
        '<div class="jg-note">데스크탑은 1대만 로그인됩니다. 승인되면 먼저 쓰던 PC는 자동 로그아웃됩니다.</div>';
      card.innerHTML = html;
      var dc = $('jgDeskCancel');
      if (dc) dc.addEventListener('click', function () {
        if (S.desk && S.desk.req && S.desk.req.dev === deviceId()) {
          S.desk.req = null; dbRemove('auth_desktop/req'); writeJson(K_DESK, S.desk);
        }
        S.deskWait = null; S.gateMode = 'admin'; S.gateMsg = ''; renderGate();
      });
    } else if (S.gateMode === 'rejected') {
      html = brandHtml('관리자 로그인') +
        '<div class="jg-waith" style="margin-top:26px">로그인 요청이 거부되었습니다</div>' +
        '<div class="jg-waitp">등록된 관리자 모바일에서 이 PC의 로그인을 거부했습니다.<br>다시 시도하려면 로그인해 주세요.</div>' +
        '<button type="button" class="jg-ghost" id="jgRejBack" style="margin-top:18px">로그인 화면으로</button>';
      card.innerHTML = html;
      var rb = $('jgRejBack');
      if (rb) rb.addEventListener('click', function () { S.gateMode = 'admin'; S.gateMsg = ''; renderGate(); });
    }

    var gate = $('jgGate');
    if (gate) gate.classList.add('on');
    document.documentElement.classList.add('jg-locked');
    document.documentElement.classList.remove('jg-pending-lock');
    setTimeout(function () {
      var f = card.querySelector('input:not([type=file])');
      if (f && S.gateMode !== 'askdesk') { try { f.focus({ preventScroll: true }); } catch (_) { } }
    }, 40);
  }


  /* ── 2026-12-18 반응형(데스크탑+모바일) v2 로그인/2초 랜덤 스플래시 (#jgSplashV2) ──
     · 인증·세션·Firebase 토큰 로직(POST /api/session · adminSession · workerSession · jg-locked)은 건드리지 않는다.
     · 화면만 덮는 오버레이이고, hideGate()/재방문 세션에서 2초 뒤 스스로 걷힌다.
     · ?kiosk=1(공장 화면)·?enroll=1(구역 QR 가입) 은 boot() 에서 이 스플래시를 아예 만들지 않는다. */
  var JSV2_DURATION_MS = 2000;
  var jsv2Timer = null;

  function jsv2Shuffle(arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  function ensureSplashV2(isReturningUser) {
    if ($('jgSplashV2')) return $('jgSplashV2');
    if (!$('jgSplashV2Style')) {
      var st = document.createElement('style');
      st.id = 'jgSplashV2Style';
      st.textContent = [
        '#jgSplashV2{position:fixed;inset:0;z-index:2147483410;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;height:100dvh;min-height:100vh;padding:calc(env(safe-area-inset-top,0px) + 16px) 22px calc(env(safe-area-inset-bottom,0px) + 28px);background:#f6f5f2;font-family:"Pretendard","Apple SD Gothic Neo","Inter","Noto Sans KR",sans-serif;overflow:hidden;opacity:1;transition:opacity .45s cubic-bezier(.22,1,.36,1),visibility .45s ease;user-select:none;-webkit-tap-highlight-color:transparent;}',
        '#jgSplashV2.is-hidden{opacity:0;visibility:hidden;pointer-events:none;}',
        '#jgSplashV2 .jsv2-blob{position:absolute;top:-32px;left:-34px;width:356px;height:360px;pointer-events:none;z-index:1;animation:jsv2Breathe 7s ease-in-out infinite;}',
        '#jgSplashV2 .jsv2-blob svg{width:100%;height:100%;overflow:visible;filter:drop-shadow(0 18px 28px rgba(251,146,60,.22));}',
        '#jgSplashV2 .jsv2-eyes{position:absolute;top:142px;left:118px;display:flex;gap:22px;z-index:2;}',
        '#jgSplashV2 .jsv2-eye{display:block;width:24px;height:24px;border-radius:50%;background:#fff;box-shadow:0 3px 10px rgba(194,65,12,.18);transform-origin:50% 50%;animation:jsv2Blink 5.2s ease-in-out infinite;}',
        '#jgSplashV2 .jsv2-stack{position:relative;z-index:6;display:flex;flex-direction:column;align-items:center;width:100%;max-width:440px;}',
        '#jgSplashV2 .jsv2-trio{display:flex;align-items:center;justify-content:center;width:100%;max-width:340px;height:134px;margin-bottom:18px;cursor:pointer;touch-action:pan-y;}',
        '#jgSplashV2 .jsv2-slot{position:relative;display:flex;align-items:center;justify-content:center;transition:transform .35s cubic-bezier(.22,1,.36,1),opacity .25s ease;will-change:transform;}',
        '#jgSplashV2 .jsv2-slot.is-sw{opacity:.35;transform:scale(.86) translateY(8px) !important;}',
        '#jgSplashV2 .jsv2-l{width:106px;height:106px;margin-right:-14px;z-index:2;animation:jsv2FL 4.4s ease-in-out infinite;}',
        '#jgSplashV2 .jsv2-c{width:122px;height:122px;z-index:4;animation:jsv2FC 3.9s ease-in-out infinite;}',
        '#jgSplashV2 .jsv2-r{width:106px;height:106px;margin-left:-14px;z-index:3;animation:jsv2FR 4.6s ease-in-out infinite;}',
        '#jgSplashV2 .jsv2-shape{position:absolute;inset:0;width:100%;height:100%;overflow:visible;filter:drop-shadow(0 12px 18px rgba(15,23,42,.14));}',
        '#jgSplashV2 .jsv2-ch{position:relative;z-index:4;width:78%;height:78%;object-fit:contain;filter:drop-shadow(0 8px 12px rgba(15,23,42,.22));pointer-events:none;}',
        '#jgSplashV2 .jsv2-c .jsv2-ch{width:86%;height:86%;}',
        '#jgSplashV2 .jsv2-dots{display:flex;align-items:center;justify-content:center;gap:7px;margin:4px 0 16px;}',
        '#jgSplashV2 .jsv2-dot{width:7px;height:7px;padding:0;border:0;border-radius:999px;background:#d4d4d8;cursor:pointer;transition:width .26s cubic-bezier(.22,1,.36,1),background .22s ease;}',
        '#jgSplashV2 .jsv2-dot.on{width:18px;background:#18181b;}',
        '#jgSplashV2 .jsv2-copy{text-align:center;margin-bottom:30px;}',
        '#jgSplashV2 .jsv2-sub{font-size:18px;line-height:1.35;font-weight:800;color:#18181b;letter-spacing:-.025em;margin:0;}',
        '#jgSplashV2 .jsv2-halo{width:100%;padding:5px;border-radius:999px;background:linear-gradient(180deg,#ede9dd 0%,#e4dfd0 100%);box-shadow:0 6px 18px rgba(0,0,0,.07),inset 0 1px 1.5px rgba(255,255,255,.85);}',
        '#jgSplashV2 .jsv2-btn{width:100%;height:54px;border:0;border-radius:999px;background:#09090b;color:#fff;font-family:inherit;font-size:15.5px;font-weight:700;letter-spacing:-.01em;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:8px;}',
        '#jgSplashV2.is-returning .jsv2-btn{opacity:.92;pointer-events:none;}',
        '@media (max-width:380px){',
        '  #jgSplashV2 .jsv2-trio{max-width:290px;height:114px;}',
        '  #jgSplashV2 .jsv2-l,#jgSplashV2 .jsv2-r{width:90px;height:90px;}',
        '  #jgSplashV2 .jsv2-c{width:104px;height:104px;}',
        '}',
        '@media (min-width:901px){',
        '  #jgSplashV2{justify-content:center;padding:32px;}',
        '  #jgSplashV2 .jsv2-blob{top:-68px;left:-58px;width:520px;height:520px;}',
        '  #jgSplashV2 .jsv2-eyes{top:204px;left:168px;gap:28px;}',
        '  #jgSplashV2 .jsv2-eye{width:30px;height:30px;}',
        '  #jgSplashV2 .jsv2-trio{max-width:380px;height:152px;margin-bottom:20px;}',
        '  #jgSplashV2 .jsv2-l,#jgSplashV2 .jsv2-r{width:120px;height:120px;}',
        '  #jgSplashV2 .jsv2-c{width:138px;height:138px;}',
        '  #jgSplashV2 .jsv2-halo{max-width:360px;}',
        '}',
        '@keyframes jsv2Breathe{0%,100%{transform:scale(1) translate3d(0,0,0)}50%{transform:scale(1.035) translate3d(4px,5px,0)}}',
        '@keyframes jsv2Blink{0%,45%,49%,94%,98%,100%{transform:scaleY(1)}47%,96%{transform:scaleY(.12)}}',
        '@keyframes jsv2FL{0%,100%{transform:translateY(6px) rotate(-8deg)}50%{transform:translateY(0) rotate(-5deg)}}',
        '@keyframes jsv2FC{0%,100%{transform:translateY(-4px)}50%{transform:translateY(-10px)}}',
        '@keyframes jsv2FR{0%,100%{transform:translateY(8px) rotate(8deg)}50%{transform:translateY(2px) rotate(5deg)}}',
        '@media (prefers-reduced-motion:reduce){#jgSplashV2 .jsv2-blob,#jgSplashV2 .jsv2-eye,#jgSplashV2 .jsv2-l,#jgSplashV2 .jsv2-c,#jgSplashV2 .jsv2-r{animation:none !important;}}'
      ].join('');
      document.head.appendChild(st);
    }

    var v = '?v=202701011830';
    var pool = [
      './assets/chief-terrier.webp' + v,
      './assets/zone-outbound.webp' + v,
      './assets/zone-inbound.webp' + v,
      './assets/zone-production.webp' + v,
      './assets/zone-packaging.webp' + v,
      './assets/zone-packaging-d.webp' + v,
      './assets/zone-pitch.webp' + v,
      './assets/zone-environment.webp' + v,
      './assets/peeking-cat.webp' + v
    ];
    /* 9종을 매 접속마다 Fisher-Yates 로 섞어 5조합(3+3+3 / 2조합 더)을 만든다 — 기로그인 재방문자도 매번 새 조합 */
    var p1 = jsv2Shuffle(pool), p2 = jsv2Shuffle(pool);
    var slides = [p1.slice(0, 3), p1.slice(3, 6), p1.slice(6, 9), p2.slice(0, 3), p2.slice(3, 6)];
    var cur = 0;
    try { pool.forEach(function (src) { var im = new Image(); im.src = src; }); } catch (_) { }

    var el = document.createElement('div');
    el.id = 'jgSplashV2';
    el.setAttribute('data-jgv2', '1');
    if (isReturningUser) el.className = 'is-returning';
    el.setAttribute('aria-label', '지수 대시보드 진입 화면');
    el.innerHTML =
      '<div class="jsv2-blob" aria-hidden="true">' +
        '<svg viewBox="0 0 360 360" fill="none"><defs><radialGradient id="jsv2CG" cx="34%" cy="22%" r="76%"><stop offset="0%" stop-color="#ff5e5b"/><stop offset="32%" stop-color="#ff832b"/><stop offset="68%" stop-color="#ffa94d"/><stop offset="100%" stop-color="#ffd199"/></radialGradient></defs><path d="M26,-16 C126,-28 282,-12 318,74 C350,150 286,204 236,246 C188,286 156,338 82,326 C12,314 -26,238 -20,140 C-14,52 -24,-10 26,-16 Z" fill="url(#jsv2CG)"/></svg>' +
        '<div class="jsv2-eyes" aria-hidden="true"><span class="jsv2-eye"></span><span class="jsv2-eye"></span></div>' +
      '</div>' +
      '<div class="jsv2-stack">' +
        '<div class="jsv2-trio" id="jsv2Trio" role="button" tabindex="0" aria-label="캐릭터 바꾸기">' +
          '<div class="jsv2-slot jsv2-l"><svg class="jsv2-shape" viewBox="0 0 120 120" fill="none"><defs><radialGradient id="jsv2PF" cx="35%" cy="28%" r="72%"><stop offset="0%" stop-color="#fbcfe8"/><stop offset="45%" stop-color="#f472c8"/><stop offset="100%" stop-color="#db2777"/></radialGradient></defs><path d="M60,12 C74,6 92,16 92,32 C108,36 114,56 104,70 C110,86 96,104 80,102 C70,114 50,114 40,102 C24,104 10,86 16,70 C6,56 12,36 28,32 C28,16 46,6 60,12 Z" fill="url(#jsv2PF)"/></svg><img class="jsv2-ch" id="jsv2L" src="' + slides[0][0] + '" alt=""></div>' +
          '<div class="jsv2-slot jsv2-c"><svg class="jsv2-shape" viewBox="0 0 120 120" fill="none"><defs><radialGradient id="jsv2GO" cx="36%" cy="28%" r="72%"><stop offset="0%" stop-color="#22c55e"/><stop offset="56%" stop-color="#65db62"/><stop offset="100%" stop-color="#e5e94c"/></radialGradient></defs><circle cx="60" cy="60" r="54" fill="url(#jsv2GO)"/></svg><img class="jsv2-ch" id="jsv2C" src="' + slides[0][1] + '" alt=""></div>' +
          '<div class="jsv2-slot jsv2-r"><svg class="jsv2-shape" viewBox="0 0 120 120" fill="none"><defs><radialGradient id="jsv2BC" cx="34%" cy="26%" r="74%"><stop offset="0%" stop-color="#bae6fd"/><stop offset="48%" stop-color="#38bdf8"/><stop offset="100%" stop-color="#2563eb"/></radialGradient></defs><path d="M58,14 C78,8 96,24 94,44 C110,52 112,76 96,88 C86,104 62,110 46,100 C26,106 10,88 16,68 C6,52 18,30 36,30 C40,18 48,16 58,14 Z" fill="url(#jsv2BC)"/></svg><img class="jsv2-ch" id="jsv2R" src="' + slides[0][2] + '" alt=""></div>' +
        '</div>' +
        '<div class="jsv2-dots" id="jsv2Dots">' +
          '<button type="button" class="jsv2-dot on" data-i="0" aria-label="1"></button>' +
          '<button type="button" class="jsv2-dot" data-i="1" aria-label="2"></button>' +
          '<button type="button" class="jsv2-dot" data-i="2" aria-label="3"></button>' +
          '<button type="button" class="jsv2-dot" data-i="3" aria-label="4"></button>' +
          '<button type="button" class="jsv2-dot" data-i="4" aria-label="5"></button>' +
        '</div>' +
        '<div class="jsv2-copy">' +
          '<p class="jsv2-sub">안전이 최고.</p>' +
        '</div>' +
        '<div class="jsv2-halo"><button type="button" class="jsv2-btn" id="jsv2LoginBtn">' + (isReturningUser ? '연결 중...' : '로그인') + '</button></div>' +
      '</div>';
    document.body.appendChild(el);

    var slots = el.querySelectorAll('.jsv2-slot');
    var dots = el.querySelectorAll('.jsv2-dot');
    function paint() {
      $('jsv2L').src = slides[cur][0];
      $('jsv2C').src = slides[cur][1];
      $('jsv2R').src = slides[cur][2];
      dots.forEach(function (d, i) { d.classList.toggle('on', i === cur); });
    }
    function go(idx) {
      cur = (idx + slides.length) % slides.length;
      slots.forEach(function (s) { s.classList.add('is-sw'); });
      setTimeout(function () {
        paint();
        slots.forEach(function (s) { s.classList.remove('is-sw'); });
      }, 140);
    }
    dots.forEach(function (d) { d.addEventListener('click', function () { go(Number(d.getAttribute('data-i') || 0)); }); });
    var trio = $('jsv2Trio'), sx = null, swiped = false;
    if (trio) {
      trio.addEventListener('click', function () {
        if (swiped) { swiped = false; return; }   /* 스와이프 뒤 따라오는 click 이 한 칸 더 넘기지 않게 */
        go(cur + 1);
      });
      trio.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(cur + 1); } });
      trio.addEventListener('touchstart', function (e) { sx = e.touches && e.touches[0] ? e.touches[0].clientX : null; }, { passive: true });
      trio.addEventListener('touchend', function (e) {
        if (sx == null) return;
        var dx = (e.changedTouches && e.changedTouches[0] ? e.changedTouches[0].clientX : sx) - sx;
        sx = null;
        if (Math.abs(dx) > 30) { swiped = true; go(dx < 0 ? cur + 1 : cur - 1); }
      }, { passive: true });
    }
    var btn = $('jsv2LoginBtn');
    if (btn && !isReturningUser) {
      btn.addEventListener('click', function () { dismissSplashV2(0); });
    }
    return el;
  }

  function dismissSplashV2(delayMs) {
    var el = $('jgSplashV2');
    if (!el) return;
    clearTimeout(jsv2Timer);
    jsv2Timer = setTimeout(function () {
      el.classList.add('is-hidden');
      setTimeout(function () { if (el && el.parentNode) el.parentNode.removeChild(el); }, 480);
    }, delayMs || 0);
  }

  function hideGate() {
    var g = $('jgGate');
    if (g) g.classList.remove('on');
    S.gateMode = '';
    document.documentElement.classList.remove('jg-locked');
    document.documentElement.classList.remove('jg-pending-lock');
    dismissSplashV2(JSV2_DURATION_MS);
  }
  function openGateway(mode, msg) {
    S.gateMode = mode;
    S.gateMsg = msg || '';
    renderGate();
  }

  function bindAdminLogin() {
    var id = $('jgAdminId'), pw = $('jgAdminPw'), go = $('jgAdminGo'), err = $('jgErr'), eye = $('jgAdminEye');
    if (!id || !pw || !go) return;
    if (eye) eye.addEventListener('click', function () {
      var show = pw.type === 'password';
      pw.type = show ? 'text' : 'password';
      eye.setAttribute('aria-pressed', String(show));
      eye.setAttribute('aria-label', show ? '비밀번호 가리기' : '비밀번호 보기');
    });
    function submit() {
      if (S.busyLogin) return;
      S.busyLogin = true;
      if (go) go.disabled = true;
      function done(r) {
        S.busyLogin = false;
        if (go) go.disabled = false;
        if (r && r.error) {
          /* 화면이 다시 그려져도 안내가 남도록 S.gateMsg 에도 둔다 */
          S.gateMsg = String(r.error);
          if (err) err.textContent = r.error;
          /* 서버에 연결하지 못한 경우에는 입력을 지우지 않는다(다시 누르면 된다) */
          if (/연결|서버/.test(String(r.error))) { try { pw.focus(); } catch (_) { } return; }
          pw.value = ''; try { pw.focus(); } catch (_) { }
        } else {
          S.gateMsg = '';
          if (err) err.textContent = '';
        }
      }
      var p = doAdminLogin(id.value, pw.value);
      if (p && p.then) p.then(done, function () { done({ error: '로그인 확인에 실패했습니다.' }); });
      else done(p);
    }
    go.addEventListener('click', submit);
    [id, pw].forEach(function (el) {
      el.addEventListener('keydown', function (e) {
        e.stopPropagation();
        if (e.key === 'Enter') { e.preventDefault(); submit(); }
      });
    });
  }

  function bindWorkerLogin() {
    var inp = $('jgWorkerName'), go = $('jgWorkerGo'), err = $('jgErr'), en = $('jgGoEnroll');
    if (!inp || !go) return;
    function submit() {
      var r = doWorkerLogin(inp.value);
      if (r && r.error) { if (err) err.textContent = r.error; inp.focus(); }
    }
    go.addEventListener('click', submit);
    inp.addEventListener('keydown', function (e) { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); submit(); } });
    if (en) en.addEventListener('click', function () { openEnroll(currentZone() && currentZone().k); });
  }

  function bindEnroll() {
    var name = $('jgEnrollName'), go = $('jgEnrollGo'), err = $('jgErr');
    var albBtn = $('jgAlb'), albIn = $('jgAlbInput'), thumb = $('jgUpThumb');
    var crewSel = $('jgEnrollCrew');
    if (name) name.value = S.enrollName || '';
    if (name) name.addEventListener('input', function () { S.enrollName = name.value; });
    if (crewSel) {
      crewSel.value = normCrew(S.enrollCrew);
      crewSel.addEventListener('change', function () { S.enrollCrew = normCrew(crewSel.value); });
    }
    function openGallery() { if (albIn) albIn.click(); }
    if (albBtn) albBtn.addEventListener('click', openGallery);
    if (thumb) thumb.addEventListener('click', openGallery);
    if (albIn) {
      albIn.addEventListener('change', function () {
        var f = albIn.files && albIn.files[0];
        if (!f) return;
        readPhoto(f, function (dataUrl, e) {
          if (!dataUrl) { if (err) err.textContent = '사진을 읽지 못했습니다. 다른 사진을 선택해 주세요.'; return; }
          S.enrollPhoto = dataUrl;
          renderGate();
        });
      });
    }
    var re = $('jgUpRe');
    if (re) re.addEventListener('click', function () { S.enrollPhoto = ''; renderGate(); });
    if (go) go.addEventListener('click', function () {
      var r = submitEnroll((name && name.value) || '', S.enrollPhoto, S.enrollCrew);
      if (r && r.error && err) err.textContent = r.error;
    });
    if (name) name.addEventListener('keydown', function (e) { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); if (go) go.click(); } });
  }

  /* ── 사진 주소 검증 ─────────────────────────────────────────────────────
     DB·localStorage 에서 온 값이 그대로 <img src="…"> 로 들어가면 따옴표로 속성을 끊어
     onerror 같은 이벤트를 심을 수 있다(XSS). 우리가 만드는 data:image 만 그대로 쓰고,
     오래된 http 사진은 속성에 안전한 문자로만 바꿔 쓴다. */
  function safePhotoUrl(v) {
    var t = String(v == null ? '' : v).trim();
    if (!t) return '';
    if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(t)) return t;
    if (/^https?:\/\//i.test(t)) return t.replace(/[\s"'<>`]/g, function (ch) { return '%' + ch.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0'); });
    return '';
  }

  /* ── 사진 읽기 (160×160 JPEG) ─────────────────────────────────────────── */
  function readPhoto(file, cb) {
    try {
      if (!file || !/^image\//.test(file.type || '')) return cb(null);
      var reader = new FileReader();
      reader.onload = function () {
        var img = new Image();
        img.onload = function () {
          try {
            var n = 160, cv = document.createElement('canvas');
            cv.width = n; cv.height = n;
            var cx = cv.getContext('2d');
            if (!cx) throw new Error('no canvas');
            var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
            var s = Math.min(w, h) || 1;
            cx.drawImage(img, (w - s) / 2, (h - s) / 2, s, s, 0, 0, n, n);
            cb(cv.toDataURL('image/jpeg', 0.72));
          } catch (e) { cb(null, e); }
        };
        img.onerror = function () { cb(null); };
        img.src = reader.result;
      };
      reader.onerror = function () { cb(null); };
      reader.readAsDataURL(file);
    } catch (e) { cb(null, e); }
  }

  /* ── 로그인/가입 처리 ─────────────────────────────────────────────────── */
  /* 관리자·개발자 확인은 서버만 한다 — 화면 코드에는 비밀번호가 없다.
     응답 { mode:'admin'|'dev', token, uid } 또는 { error } 를 돌려준다. */
  function verifyAdmin(id, pw) {
    var i = String(id == null ? '' : id).trim();
    var p = String(pw == null ? '' : pw);
    if (!i || !p) return Promise.resolve({ error: '아이디와 비밀번호를 입력하세요.' });
    if (!SESSION_API) return Promise.resolve({ error: '로그인 확인 서버 주소가 없습니다.' });
    /* 개발자 아이디(7777)일 때만 mode 를 dev 로 보낸다 — 서버는 어느 쪽으로 와도 두 계정을 모두 확인한다 */
    var mode = (i === DEV_ID) ? 'dev' : 'admin';
    return sessionCall({ mode: mode, id: i, pw: p }, { force: true, noOff: true }).then(function (r) {
      if (r && (r.status === 200 || r.status === 201) && r.body && r.body.token) {
        return {
          mode: (r.body.mode === 'dev') ? 'dev' : 'admin',
          token: String(r.body.token),
          uid: String(r.body.uid || '')
        };
      }
      if (r && r.status === 401) return { error: '아이디 또는 비밀번호가 맞지 않습니다.' };
      if (r && r.status === 503) return { error: '지금은 로그인 확인 서버를 쓸 수 없습니다. 잠시 뒤 다시 시도해 주세요.' };
      return { error: '로그인 확인 서버에 연결하지 못했습니다. 잠시 뒤 다시 시도해 주세요.' };
    });
  }

  /* 서버가 발급한 Custom Token 으로 뒷단 인증만 조용히 맞춘다 */
  function applyAuthToken(v) {
    if (!v || !v.token) return false;
    try {
      var info = decodePart(String(v.token).split('.')[1]) || {};
      return signInWithToken(v.token, String(v.uid || info.uid || ''));
    } catch (_) { return false; }
  }

  /* 관리자·개발자 로그인 — 서버 확인(POST /api/session) 뒤에만 세션을 만든다.
     성공: { ok:true } · 대기: { ok:true, waiting:true } · 실패: { error:'…' } */
  function doAdminLogin(id, pw) {
    return verifyAdmin(id, pw).then(function (v) {
      if (!v || v.error) return v || { error: '로그인 확인에 실패했습니다.' };
      /* 서버가 알려 준 계정 종류 — 개발자 아이디(7777)로 통과했으면 화면도 개발자 흐름으로 */
      var role = (v.mode === 'dev' || String(id == null ? '' : id).trim() === DEV_ID) ? 'dev' : 'admin';
      var device = isMobile() ? 'mobile' : 'desktop';
      var now = nowMs();
      adminCreds = { id: String(id || ''), pw: String(pw || '') };   /* 메모리에만 — 저장 안 함(공개 state 에 노출하지 않음) */

      if (role === 'dev') {
        setAdminSession({ role: 'dev', id: DEV_ID, sid: randId('am'), device: 'desktop', at: now });
        hideGate(); S.gateMode = '';
        refreshAuthSurface();
        openPanel();
        toast('관리자(7777)로 로그인했습니다.');
        applyAuthToken(v);
        return { ok: true };
      }

      /* 관리자 JISU */
      if (device === 'mobile') {
        var reg = S.adminDev && S.adminDev.deviceId ? S.adminDev : null;
        if (reg && reg.deviceId !== deviceId()) {
          return { error: '등록된 관리자 폰이 아닙니다.' };
        }
        setAdminSession({ role: 'admin', id: ADMIN_ID, sid: randId('am'), device: 'mobile', at: now });
        hideGate(); S.gateMode = '';
        refreshAuthSurface();
        openPanel();
        var link = applyAuthToken(v);
        /* 2026-12-11 DB 규칙 잠금: 첫 폰 등록(auth_admin/phone)은 관리자 토큰을 받은 뒤에 쓴다.
           로그인 전에는 그 경로가 관리자만이라, 먼저 쓰면 조용히 실패한다(PC 승인에 필요한 값). */
        if (!reg) {
          var saveReg = function () { saveAdminDev({ deviceId: deviceId(), at: now, ua: (navigator.userAgent || '').slice(0, 90) }); };
          if (link && link.then) link.then(saveReg, saveReg); else saveReg();
        }
        return { ok: true };
      }

      /* 데스크탑: 등록된 관리자 폰의 승인 필요 */
      var phone = S.adminDev && S.adminDev.deviceId ? S.adminDev : null;
      if (!phone) {
        return { error: '등록된 관리자 모바일이 없습니다. 지수 관리자 폰에서 먼저 JISU 로그인을 해 주세요.' };
      }
      var req = { id: randId('ds'), dev: deviceId(), at: now, status: 'pending', ua: (navigator.userAgent || '').slice(0, 90) };
      S.desk = S.desk || {};
      S.desk.req = req;
      writeJson(K_DESK, S.desk);
      dbSet('auth_desktop/req', req);
      S.deskWait = req.id;
      openGateway('askdesk');
      watchDeskRequest(req.id);
      return { ok: true, waiting: true };
    }, function () {
      return { error: '로그인 확인에 실패했습니다. 잠시 뒤 다시 시도해 주세요.' };
    });
  }

  function finishDeskLogin(rid) {
    clearInterval(S._deskTimer);
    setAdminSession({ role: 'admin', id: ADMIN_ID, sid: rid, device: 'desktop', at: nowMs() });
    hideGate(); S.gateMode = ''; S.deskWait = null;
    refreshAuthSurface();
    openPanel();
    /* 데스크탑은 폰 승인이 끝나는 순간이 관리자 로그인 성공 시점 — 그때 받아 둔 입력으로 토큰을 연결한다 */
    if (adminCreds && adminCreds.id && adminCreds.pw != null) {
      linkAuth({ mode: 'admin', id: adminCreds.id, pw: adminCreds.pw });
    }
  }
  function finishDeskReject() {
    clearInterval(S._deskTimer);
    S.deskWait = null; S.gateMode = 'rejected'; renderGate();
  }

  function watchDeskRequest(rid) {
    /* DB 이벤트가 오면 바로 반영되고, 없으면 2초마다 한 번 확인한다 */
    clearInterval(S._deskTimer);
    var tries = 0;
    S._deskTimer = setInterval(function () {
      tries++;
      if (!alive()) { clearInterval(S._deskTimer); return; }
      var r = S.desk && S.desk.req;
      if (!r || r.id !== rid) { clearInterval(S._deskTimer); return; }
      if (r.status === 'approved') { finishDeskLogin(rid); return; }
      if (r.status === 'rejected') { finishDeskReject(); return; }
      if (!DB && dbUrl()) {
        restGet('auth_desktop').then(function (v) {
          if (v && v.req && v.req.id === rid) { S.desk = S.desk || {}; S.desk.req = v.req; writeJson(K_DESK, S.desk); }
        });
      }
      if (tries > 900) clearInterval(S._deskTimer);
    }, 2000);
  }

  function doWorkerLogin(name) {
    var nm = String(name || '').trim();
    if (!nm) return { error: '이름을 입력하세요.' };
    var key = b64key(nm);
    var u = S.users[key];
    if (!u) {
      /* 이름 표기만 다른 경우(공백·대소문자)까지 살핀다 */
      var found = null;
      Object.keys(S.users).forEach(function (k) {
        if (!found && S.users[k] && String(S.users[k].name || '').trim().toLowerCase() === nm.toLowerCase()) found = { k: k, u: S.users[k] };
      });
      if (found) { key = found.k; u = found.u; }
    }
    if (!u) return { error: '등록된 이름이 없습니다. 구역 QR로 가입해 주세요.' };
    if (u.status === 'pending') {
      S.pending = { key: key, name: u.name, zone: u.zone, crew: normCrew(u.crew), photo: u.photo || '', at: u.at || nowMs() };
      writeJson(K_PENDING, S.pending);
      S.gateMode = 'pending'; S.gateMsg = ''; renderGate();
      return { ok: true, pending: true };
    }
    if (u.status !== 'approved') return { error: '관리자 승인 후 사용할 수 있습니다.' };
    setWorkerSession({ key: key, name: u.name, zone: u.zone, crew: normCrew(u.crew), at: u.at || nowMs(), loggedAt: nowMs() });
    try { localStorage.setItem('jisu-user', u.name); } catch (_) { }
    hideGate(); S.gateMode = '';
    refreshAuthSurface();
    toast(u.name + ' 님, 로그인되었습니다.');
    linkAuth({ mode: 'worker', workerId: key });   /* 뒷단 토큰 연결(실패해도 화면은 그대로) */
    return { ok: true };
  }

  function submitEnroll(name, photo, crew) {
    var nm = String(name || '').trim();
    if (!nm) return draggingError('이름을 입력하세요.');
    if (nm.length < 2 || nm.length > 20) return draggingError('이름은 2~20자로 입력하세요.');
    if (!photo) return draggingError('본인 사진을 등록해 주세요.');
    var cr = normCrew(crew != null ? crew : S.enrollCrew);
    photo = safePhotoUrl(photo);
    if (!photo) return draggingError('사진 형식을 읽지 못했습니다. 다른 사진으로 다시 해 주세요.');
    var zone = (currentZone() && currentZone().k) || S.enrollZone || '';
    if (!zone) return draggingError('구역 QR로 접속해야 가입할 수 있습니다.');
    var key = b64key(nm);
    var old = S.users[key];
    if (old && old.status === 'approved') return draggingError('이미 승인된 이름입니다. 로그인해 주세요.');
    if (old && old.status === 'pending') return draggingError('이미 승인 요청 중입니다. 관리자 승인을 기다려 주세요.');
    var u = { name: nm, zone: zone, crew: cr, photo: photo, status: 'pending', at: nowMs(), device: deviceId() };
    /* RTDB 직접 쓰기가 권한 거부(규칙 잠금)면 서버 API(worker_enroll)로 신청한다 — 화면 흐름은 같다 */
    var w = saveUser(key, u, { quiet: true });
    if (w && w.then) w.then(function (r) {
      if (r && !r.ok && dbDeniedStatus(r.status)) enrollViaApi(key, u);
    });
    S.pending = { key: key, name: nm, zone: zone, crew: cr, photo: photo, at: u.at };
    writeJson(K_PENDING, S.pending);
    S.enrollPhoto = '';
    S.enrollCrew = '';
    openGateway('pending');
    return { ok: true };
  }
  function draggingError(m) { return { error: m }; }

  function approveUser(key) {
    var u = S.users[key];
    if (!u) return;
    u.status = 'approved';
    u.approvedAt = nowMs();
    saveUser(key, u);
    enforceSessions();
    renderPanel();
    toast((u.name || '') + ' 님을 승인했습니다.');
  }
  function removeUserExec(key) {
    var u = S.users[key];
    if (!u) return;
    dropUser(key);
    if (S.pending && S.pending.key === key) { S.pending = null; dropKey(K_PENDING); }
    enforceSessions();
    renderPanel();
    toast((u.name || '') + ' 님의 사진·계정을 삭제했습니다.');
  }

  function logoutAdmin() {
    adminCreds = null;            /* 메모리 평문 비밀번호 즉시 삭제 */
    var s = adminSession();
    if (s && s.role === 'admin' && s.device === 'desktop' && S.desk && S.desk.active && S.desk.active.id === s.sid) {
      S.desk.active = null; writeJson(K_DESK, S.desk); dbRemove('auth_desktop/active');
    }
    clearAdminSession();
    closePanel();
    signOutFirebase();
    openGateway('admin');
  }
  function logoutWorker() {
    var w = workerSession();
    clearWorkerSession();
    try { localStorage.removeItem('jisu-user'); } catch (_) { }
    signOutFirebase();
    paintWorkerCard();
    if (currentZone()) openGateway('worker');
    else openGateway('admin');
  }

  /* ── 현재 위치(구역) ──────────────────────────────────────────────────── */
  function currentZone() {
    var z = '';
    try { z = String(new URLSearchParams(location.search).get('zone') || '').split(':')[0]; } catch (_) { }
    return z ? zoneOf(z) : null;
  }
  function isEnrollUrl() {
    try { return new URLSearchParams(location.search).get('enroll') === '1'; } catch (_) { return false; }
  }
  function isKioskUrl() {
    try { return new URLSearchParams(location.search).get('kiosk') === '1'; } catch (_) { return false; }
  }
  function goEnrollUrl() {
    var z = currentZone();
    if (!z) return;
    try {
      var u = new URL(location.href);
      u.searchParams.set('zone', z.k);
      u.searchParams.set('enroll', '1');
      location.href = u.toString();
    } catch (_) { location.href = '?zone=' + z.k + '&enroll=1'; }
  }
  function openEnroll(zoneKey) {
    S.enrollZone = zoneKey || (currentZone() && currentZone().k) || '';
    S.enrollPhoto = S.enrollPhoto || '';
    S.gateMode = 'enroll';
    S.gateMsg = '';
    renderGate();
  }

  function showLoginForContext() {
    if (currentZone()) openGateway('worker');
    else openGateway('admin');
  }

  /* ── 화면 표면(헤더 배지·작업자 상단·잠금) ─────────────────────────────── */
  function refreshAuthSurface() {
    paintBadge();
    applyLock();
    paintWorkerCard();
    paintDeskPill();
    notifyZoneAvatars();
  }

  function applyLock() {
    var admin = adminSession();
    var a = admin && (admin.role === 'admin' || admin.role === 'dev');
    var w = workerSession();
    var me = w && S.users[w.key];
    var okWorker = !!(w && currentZone() && me && me.status === 'approved');
    if (a || okWorker) {
      hideGate();
      document.documentElement.classList.remove('jg-pending-lock');
    } else if (!S.gateMode) {
      showLoginForContext();
    }
  }

  /* ── 작업자 표시: 구역 카드 안 (2026-12-02 수뽕 님 지시) ─────────────────────
     "상단에 흰색쪽에 이름 인바운드 적혀있는데 거기가 아니고 밑에 작은박스 이모티콘있는데
      사진이 들어가고 인바운드 밑에 이름 나오게"
       · 맨 위 흰색 띠(#jgWorkerTop, INBOUND/김민서 + PHOTO)를 없앤다.
       · 카드 본문 왼쪽 작은 아이콘 박스(.enscape-logo-badge, 44×44·둥근 사각) 자리에
         로그인한 작업자의 사진을 같은 크기·비율로 채운다(사진 없으면 기존 구역 아이콘 그대로).
       · 구역명(.enscape-title, INBOUND) 바로 밑 줄에 작업자 이름을 쓴다.
       · 사진을 누르면 크게 보기 창이 열리고, 거기 [로그아웃]으로 나간다(기존 경로). */
  function workerCard() {
    return document.querySelector('body.worker-zone-only .hotspot-wrapper.is-worker-zone .expand-card');
  }
  function paintWorkerCard() {
    var cardEl = workerCard();
    if (!cardEl) return;
    var badge = cardEl.querySelector('.enscape-logo-badge');
    var group = cardEl.querySelector('.enscape-title-group');
    var title = group && group.querySelector('.enscape-title');
    /* 원래 모습(구역 아이콘·제목)을 한 번만 기억해 두고, 로그아웃하면 그대로 되돌린다 */
    if (badge && badge.getAttribute('data-jg-base') === null) badge.setAttribute('data-jg-base', badge.innerHTML);
    if (group && group.getAttribute('data-jg-base') === null) group.setAttribute('data-jg-base', group.innerHTML);

    var w = workerSession();
    var zone = currentZone();
    var admin = adminSession();
    var u = (w && S.users[w.key]) || null;
    /* 자기 구역 카드에만 표시한다(승인된 작업자가 다른 구역 주소를 열어도 그 카드에는 사진·이름을 넣지 않는다) */
    var show = !!(w && zone && u && u.status === 'approved' && String(u.zone || w.zone) === zone.k && !(admin && (admin.role === 'admin' || admin.role === 'dev')));

    if (!show) {
      if (badge && badge.getAttribute('data-jg-base') !== null) {
        badge.classList.remove('jg-wbadge');
        badge.innerHTML = badge.getAttribute('data-jg-base');
        badge.removeAttribute('data-jg-photo'); badge.removeAttribute('data-jg-name');
        badge.removeAttribute('title'); badge.removeAttribute('role'); badge.removeAttribute('tabindex');
        ['background', 'box-shadow', 'border', 'overflow'].forEach(function (p) { badge.style.removeProperty(p); });
      }
      if (group && group.getAttribute('data-jg-base') !== null) {
        group.innerHTML = group.getAttribute('data-jg-base');
      }
      return;
    }

    var photo = u.photo || '';
    var name = u.name || w.name || '';

    /* 1) 아이콘 박스 자리에 작업자 사진 (같은 44×44 · 둥근 사각, object-fit:cover) */
    if (badge && safePhotoUrl(photo)) {
      /* 2027-01-02 P1-8 — 재로그인 때마다 click/keydown 리스너가 겹쳐 붙던 문제.
         단일 바인딩 가드(data-jg-bound) + 지금 세션을 다시 읽는 리스너 + 최신 사진·이름을 담는 data-jg-* 속성으로 교체. */
      var jgPhotoUrl = safePhotoUrl(photo);
      var jgPrevPhoto = badge.getAttribute('data-jg-photo');
      badge.setAttribute('data-jg-photo', jgPhotoUrl);
      badge.setAttribute('data-jg-name', name);
      if (!badge.classList.contains('jg-wbadge')) {
        badge.classList.add('jg-wbadge');
        /* 구역 아이콘 박스의 주황/초록 그라데이션·발광은 페이지 규칙이 !important 로 세게 잡고 있어,
           사진 상자에서는 인라인 !important 로 덮어 조용한 사진 모서리만 남긴다. */
        badge.style.setProperty('background', '#dbe6f3', 'important');
        badge.style.setProperty('box-shadow', '0 4px 12px rgba(2,10,24,.35), 0 0 0 1px rgba(255,255,255,.55)', 'important');
        badge.style.setProperty('border', '1px solid rgba(255,255,255,.90)', 'important');
        badge.style.setProperty('overflow', 'hidden', 'important');
        badge.innerHTML = '<img class="jg-wph" src="' + safePhotoUrl(photo) + '" alt="">';
      } else if (jgPrevPhoto !== jgPhotoUrl || !badge.querySelector('img.jg-wph')) {
        badge.innerHTML = '<img class="jg-wph" src="' + jgPhotoUrl + '" alt="">';
      }
      badge.title = name + ' 님 사진 · 누르면 크게 보기';
      badge.setAttribute('role', 'button');
      badge.setAttribute('tabindex', '0');
      if (badge.getAttribute('data-jg-bound') !== '1') {
        badge.setAttribute('data-jg-bound', '1');
        var jgOpenCurrentPhoto = function () {
          /* 로그아웃 뒤에는 닫힌 상태여야 한다 — 지금 세션의 승인 작업자만 연다 */
          var ws = workerSession();
          var uu = (ws && S.users[ws.key]) || null;
          if (!ws || !uu || uu.status !== 'approved') return;
          openPhotoView(badge.getAttribute('data-jg-photo') || uu.photo || '', badge.getAttribute('data-jg-name') || uu.name || '');
        };
        badge.addEventListener('click', function (e) { try { e.stopPropagation(); } catch (_) {} jgOpenCurrentPhoto(); });
        badge.addEventListener('keydown', function (e) {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); jgOpenCurrentPhoto(); }
        });
      }
    }

    /* 2) 구역명(INBOUND) 바로 밑에 작업자 이름 */
    if (group && title) {
      var nl = group.querySelector('.jg-wname');
      if (!nl) {
        nl = document.createElement('div');
        nl.className = 'jg-wname';
        title.parentNode.insertBefore(nl, title.nextSibling);
      }
      if (nl.textContent !== name) nl.textContent = name;
      if (nl.getAttribute('title') !== name) nl.setAttribute('title', name);
    }
  }

  function openPhotoView(src, name) {
    ensureDom();
    var p = $('jgPhoto');
    if (!p) return;
    var img = $('jgPhotoImg');
    if (img) img.src = safePhotoUrl(src);
    var cap = $('jgPhotoCap');
    if (cap) cap.textContent = (name || '') + (name ? ' 님' : '');
    p.classList.add('on');
  }

  function paintBadge() {
    var btn = $('loginBtn');
    if (!btn) return;
    var lbl = $('loginLabel');
    var s = adminSession();
    if (lbl) lbl.textContent = s ? '관리자' : '로그인';
    btn.title = s ? '관리자 창 열기' : '관리자 로그인 · 관리자 창';
    var n = pendingList().length + tzPendingList().length;
    if (S.desk && S.desk.req && S.desk.req.status === 'pending' && s && (s.role === 'dev' || (s.role === 'admin' && s.device === 'mobile'))) n += 1;
    var b = btn.querySelector('.jg-badge');
    if (!b) { b = document.createElement('span'); b.className = 'jg-badge'; btn.appendChild(b); }
    b.textContent = n > 99 ? '99+' : String(n);
    b.classList.toggle('on', n > 0);
  }

  function paintDeskPill() {
    var el = $('jgDeskPill');
    if (!el) return;
    var s = adminSession();
    var show = !!(S.desk && S.desk.req && S.desk.req.status === 'pending' && s && (s.role === 'dev' || (s.role === 'admin' && s.device === 'mobile')));
    el.classList.toggle('on', show);
  }

  /* ── 관리자 창 ────────────────────────────────────────────────────────── */
  function openPanel() {
    ensureDom();
    var s = adminSession();
    if (!s) { openGateway('admin'); return; }
    if (s.role === 'admin' && s.device === 'desktop' && S.desk && S.desk.active && S.desk.active.id !== s.sid) {
      logoutByOtherDesktop();
      return;
    }
    hideGate();
    S.adminTab = S.adminTab || 'users';
    S.shiftDraft = null;
    renderPanel();
    var el = $('jgAdmin'); if (el) el.classList.add('on');
    document.documentElement.classList.add('jg-locked');
  }
  function closePanel() {
    var el = $('jgAdmin'); if (el) el.classList.remove('on');
    document.documentElement.classList.remove('jg-locked');
    S.shiftDraft = null;
    if (!adminSession() && !S.gateMode) showLoginForContext();
  }

  function renderPanel() {
    var card = $('jgAdminCard');
    if (!card) return;
    var s = adminSession() || {};
    var pend = pendingList();
    var appr = approvedList();
    var tzPend = tzPendingList();
    var req = S.desk && S.desk.req;
    var showReq = !!(req && req.status === 'pending' && (s.role === 'dev' || (s.role === 'admin' && s.device === 'mobile')));
    var roleLabel = 'POSCO-M · 가입 관리';

    var h = '<div class="jg-atop"><div class="jg-abrand"><img src="./hs-logo-clear.png?v=202612161040" alt="HS"><div>' +
      '<div class="bt">지수 통합 관제 상황실 · 관리자</div><div class="bs">' + roleLabel + '</div></div></div>' +
      '<div class="jg-aright"><button type="button" class="jg-out" id="jgLogout">로그아웃</button>' +
      '<button type="button" class="jg-x" id="jgClose" aria-label="닫기">✕</button></div></div>';

    h += '<div class="jg-tabs">' +
      '<button type="button" class="jg-tab' + (S.adminTab === 'users' ? ' on' : '') + '" data-jg-tab="users">가입 승인 요청 <span class="tc">' + pend.length + '</span>' +
      (tzPend.length ? '<span class="tc jg-tc-tz" style="background:#f97316;color:#fff" title="대근·지원 초대 승인 대기">초대 ' + tzPend.length + '</span>' : '') + '</button>' +
      '<button type="button" class="jg-tab' + (S.adminTab === 'qr' ? ' on' : '') + '" data-jg-tab="qr"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="' + (S.adminTab === 'qr' ? '#DEFF3B' : '#46586e') + '" stroke-width="2" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.4"/><rect x="14" y="3" width="7" height="7" rx="1.4"/><rect x="3" y="14" width="7" height="7" rx="1.4"/><path d="M14 14h3v3h-3zM20 14h1M20 20h1M14 20h3"/></svg>구역 QR 발급</button></div>';
    /* 2026-12-19 18:43 수뽕 님 — 관리자 창 안 보고서 바로 열기 버튼(.jg-quick) 제거: 엑셀·실적 버튼은 상단 헤더 오른쪽에 표시 */
    /* 2026-12-21 — 무료 관리자 KPI 대시보드(새 창) 링크. [data-jg-tab] 탭 수는 기존 2개 그대로 둔다 */
    h += '<div class="jg-kpi-row"><a class="jg-kpi-link" id="jgKpiLink" href="./admin-kpi-kakao.html" target="_blank" rel="noopener" title="관리자 KPI 대시보드 (새 창)">📊 관리자 KPI 대시보드 <span aria-hidden="true">↗</span></a></div>';

    if (S.adminTab === 'users') {
      h += '<div class="jg-panel">';
      if (showReq) {
        h += '<div class="jg-dreq"><div class="t">🖥️ 데스크탑 로그인 요청</div>' +
          '<div class="d">' + esc(kst(req.at)) + ' · ' + esc(shortUa(req.ua)) + '<br>승인하면 이 PC만 로그인되고, 먼저 쓰던 PC는 자동 로그아웃됩니다.</div>' +
          '<div class="row"><button type="button" class="jg-ok no" data-jg-act="desk-no" style="flex:1">거부</button>' +
          '<button type="button" class="jg-ok ok" data-jg-act="desk-ok" style="flex:1">승인</button></div></div>';
      }
      h += '<div class="jg-psub">신청자의 사진과 이름·구역을 확인한 뒤 승인하거나 삭제하세요.</div>';
      h += '<div class="jg-list">';
      if (!pend.length) {
        h += '<div class="jg-empty">아직 승인 대기 중인 가입 요청이 없습니다.</div>';
      } else {
        pend.forEach(function (x) {
          h += rowHtml(x.key, x.u, true);
        });
      }
      h += '</div>';
      /* 2026-12-20: 작업자가 (+) 로 보낸 대근·지원 초대 요청 — 승인하면 grantTempZonePass 로 1교대 패스 발급 */
      h += '<div class="jg-gtitle">대근·지원 초대 승인 · ' + tzPend.length + '건</div><div class="jg-list jg-tzreq-list">';
      if (!tzPend.length) {
        h += '<div class="jg-empty">대기 중인 대근·지원 초대 요청이 없습니다.</div>';
      } else {
        tzPend.forEach(function (x) { h += tzReqRowHtml(x); });
      }
      h += '</div>';
      if (appr.length) {
        h += '<div class="jg-gtitle">승인된 작업자 · ' + appr.length + '명</div><div class="jg-list">';
        appr.forEach(function (x) { h += rowHtml(x.key, x.u, false); });
        h += '</div>';
      }
      h += '<div class="jg-afoot"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#23344a" stroke-width="1.9" stroke-linejoin="round"><path d="M12 3l7 3v6c0 4.2-2.9 7.4-7 9-4.1-1.6-7-4.8-7-9V6z"/><path d="M9 12.2l2.2 2.2L15.5 10" stroke-linecap="round"/></svg>' +
        '<span>승인하면 <b>삭제 전까지 영구 로그인</b>이 유지됩니다 · 삭제하면 즉시 로그인이 차단됩니다.</span></div>';
      h += shiftPanelHtml();
      if (s.role === 'dev') {
        h += '<div class="jg-afoot" style="border-top:0;padding-top:6px"><button type="button" class="jg-out" data-jg-act="reset-phone">관리자 폰 등록 초기화</button>' +
          '<span style="font-size:11px">' + (S.adminDev && S.adminDev.deviceId ? '등록된 관리자 폰: ' + esc(String(S.adminDev.deviceId).slice(0, 10)) + '…' : '등록된 관리자 폰 없음') + '</span></div>';
      }
      h += '</div>';
    } else {
      var z = zoneOf(S.qrZone) || ZONES[0];
      h += '<div class="jg-panel"><div class="jg-zlabel">구역 선택 <span style="font-weight:700;color:rgba(32,48,70,.38)">· 14개 구역</span></div><div class="jg-zones">';
      ZONES.forEach(function (zz) {
        h += '<button type="button" class="jg-zchip' + (zz.k === z.k ? ' on' : '') + '" data-jg-zone="' + zz.k + '"><span class="zd"></span>' + esc(zz.label) + '</button>';
      });
      h += '</div>';
      h += '<div class="jg-qrbody"><div class="jg-qrcard">' +
        '<div class="jg-qb"><span class="jg-qzone"><i></i>' + esc(z.label) + ' 구역</span><span class="jg-qen">' + esc(z.en) + '</span></div>' +
        '<canvas class="jg-qimg" id="jgQrCanvas"></canvas>' +
        '<div class="jg-qt1">' + esc(z.label) + ' 구역 전용 가입 QR</div>' +
        '<div class="jg-qt2">작업자 폰 카메라로 스캔하세요</div>' +
        '<div class="jg-qbtns"><button type="button" class="b1" data-jg-act="qr-png"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#f8fafc" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11m0 0l-4-4m4 4l4-4M4 19h16"/></svg>PNG 저장</button>' +
        '<button type="button" class="b2" data-jg-act="qr-big"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#26374d" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>크게 보기</button></div></div>';
      h += '<div class="jg-guide">' +
        gd(1, '관리자 화면을 작업자에게 보여주기', '이 창을 그대로 띄워 두면 됩니다. 모니터·노트북·태블릿 모두 가능합니다.') +
        gd(2, '작업자 폰 카메라로 QR 스캔', '스캔하면 그 구역으로 가입 화면이 열리고, 이름·사진만 등록하면 됩니다.') +
        gd(3, '가입 승인 요청 → 관리자가 승인', '승인 전까지는 대시보드에 들어올 수 없습니다.') +
        gd(4, '승인 후에는 삭제 전까지 계속 로그인', '작업자가 이름만 입력해 들어오고, 관리자가 삭제하면 바로 차단됩니다.', true) +
        '<div class="jg-gnote"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#4a5a12" stroke-width="2" stroke-linejoin="round" style="flex:0 0 auto;margin-top:1px"><circle cx="12" cy="12" r="8.6"/><path d="M12 8.2v.2M12 11.4v4.2" stroke-linecap="round"/></svg>' +
        '<span>구역마다 QR이 달라서, 스캔한 구역으로 자동 가입됩니다. 인원이 바뀌어도 QR은 그대로 두면 됩니다.</span></div>' +
        '</div></div>';
      h += '<div class="jg-afoot"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#23344a" stroke-width="1.9"><rect x="3" y="3" width="7" height="7" rx="1.4"/><rect x="14" y="3" width="7" height="7" rx="1.4"/><rect x="3" y="14" width="7" height="7" rx="1.4"/><path d="M14 14h3v3h-3zM20 14h1M20 20h1M14 20h3" stroke-linejoin="round"/></svg>' +
        '<span>PNG로 저장하면 <b>출력해서 구역 입구에 붙여 둘 수도</b> 있습니다 · QR은 관리자만 볼 수 있습니다.</span></div>';
      h += '</div>';
    }

    card.innerHTML = h;
    wirePanel();
    if (S.adminTab === 'qr') drawPanelQr();
  }

  /* 2027-01-02 P2-2 — 교대 주기 문구·오프셋 범례를 하드코딩 대신 SH.STATE_LABELS 에서 만든다 */
  function shiftStateLabels(SH) {
    try { return (SH && Array.isArray(SH.STATE_LABELS) && SH.STATE_LABELS.length) ? SH.STATE_LABELS.map(String) : []; } catch (_) { return []; }
  }
  function shiftPeriodText(SH) {
    var labels = shiftStateLabels(SH);
    if (!labels.length) return '6일 주기 주주휴휴야야(주·주·휴·휴·야·야)';
    var base = labels.map(function (l) { return l.replace(/[0-9]/g, ''); });
    return labels.length + '일 주기 ' + base.join('') + '(' + base.join('·') + ')';
  }
  function shiftOffsetLegend(SH) {
    var labels = shiftStateLabels(SH);
    if (!labels.length) return '0=주1 · 1=주2 · 2=야1 · 3=야2 · 4=휴1 · 5=휴2';
    return labels.map(function (l, i) { return i + '=' + l; }).join(' · ');
  }
  /* 4조 2교대 편성 설정 — #jgAdmin (가입 승인 탭 안의 접이식 설정 블록) */
  function shiftPanelHtml() {
    var SH = window.JISU_SHIFT || null;
    if (!SH || typeof SH.getConfig !== 'function' || typeof SH.saveFromTodayStates !== 'function') {
      return '<div class="jg-shift-details"><div class="jg-empty">4조 2교대 편성 엔진을 불러오지 못했습니다. 새로고침 후 다시 시도해 주세요.</div></div>';
    }
    var shCtx = SH.context(new Date());
    var shCfg = SH.getConfig();
    var curStates = {};
    SH.CREWS.forEach(function (cr) { curStates[cr] = SH.stateAt(shCfg, cr, shCtx.shiftDate).label; });
    if (!S.shiftDraft) S.shiftDraft = Object.assign({}, curStates);
    var draftStates = Object.assign({}, curStates, S.shiftDraft || {});
    var shiftTxt = shCtx.shift === 'day' ? '주간 (08:00~18:00)' : '야간 (18:00~08:00)';
    var h = '<details class="jg-shift-details" open><summary>4조 2교대 편성 · 오늘 기준 ' + esc(shCtx.shiftDate) + ' ' + esc(shiftTxt) + '</summary>' +
      '<div class="jg-shift-head"><div class="t">각 조가 오늘(교대일) 현재 어떤 상태인지 고르고 저장하세요</div>' +
      '<div class="d">' + shiftPeriodText(SH) + '로 순환하며, 저장하면 기준일과 조별 시작 위치가 즉시 다시 계산되어 아바타·히어로·근무조 배지에 반영됩니다.</div></div>';
    SH.CREWS.forEach(function (cr) {
      h += '<div class="jg-shift-row" data-crew="' + esc(cr) + '"><div class="jg-shift-crew">' + esc(cr) + '</div><div class="jg-shift-opts">';
      SH.STATE_LABELS.forEach(function (lbl) {
        var on = draftStates[cr] === lbl;
        h += '<button type="button" class="jg-shift-opt' + (on ? ' on' : '') + '" data-jg-shift-opt="1" data-jg-shift-crew="' + esc(cr) + '" data-jg-shift-state="' + esc(lbl) + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + esc(lbl) + '</button>';
      });
      h += '</div></div>';
    });
    h += '<button type="button" class="jg-shift-save" data-jg-act="shift-save">저장하고 바로 적용</button>';
    h += '<div class="jg-shift-prev">저장된 기준일 ' + esc(shCfg.anchorDate) + ' · ' + SH.CREWS.map(function (cr) { return cr + ' ' + shCfg.offsets[cr]; }).join(' / ') + '  (' + shiftOffsetLegend(SH) + ')<br>' +
      SH.nextDays(6).map(function (r) { return esc(r.date) + '  ' + SH.CREWS.map(function (cr) { return cr + ' ' + r.states[cr].label; }).join(' · '); }).join('\n') + '</div></details>';
    return h;
  }
  function setUserCrew(key, crew) {
    var u = S.users[key];
    if (!u) return;
    var next = normCrew(crew);
    if (normCrew(u.crew) === next) return;
    u.crew = next;
    saveUser(key, u);
    var w = workerSession();
    if (w && w.key === key) { w.crew = next; setWorkerSession(w); }
    renderPanel();
    paintBadge();
    toast((u.name || '') + ' 님 소속 조를 ' + (next || '미지정') + '으로 변경했습니다.');
    return u;
  }
  function saveShiftFromPanel() {
    var SH = window.JISU_SHIFT;
    if (!SH || typeof SH.saveFromTodayStates !== 'function') { toast('4조 2교대 편성 엔진을 찾지 못했습니다.'); return null; }
    var draft = S.shiftDraft || {};
    var cfg = SH.saveFromTodayStates(draft);
    S.shiftDraft = null;
    renderPanel();
    try { document.dispatchEvent(new CustomEvent('jisu-auth-changed')); } catch (_) { }
    toast('4조 2교대 편성을 저장했습니다. 아바타·히어로·근무조 배지에 바로 반영됩니다.');
    return cfg;
  }
  function rowHtml(key, u, isPending) {
    var initial = esc(String(u.name || '?').slice(0, 1));
    var ph = safePhotoUrl(u.photo) ? '<img class="ph" src="' + safePhotoUrl(u.photo) + '" alt="">' : '<div class="ph">' + initial + '</div>';
    var meta = isPending
      ? 'QR 접속 · ' + esc(kst(u.at)) + ' · 사진 1장'
      : '승인 ' + esc(kst(u.approvedAt || u.at)) + ' · ' + esc(kst(u.at)) + ' 신청';
    var crewCur = normCrew(u.crew);
    var crewSel = '<select class="jg-crew-sel" data-jg-crew="' + esc(key) + '" aria-label="' + esc(String(u.name || '') + ' 소속 조') + '">' +
      '<option value=""' + (crewCur === '' ? ' selected' : '') + '>미지정</option>' +
      CREW_OPTS.map(function (c) { return '<option value="' + c + '"' + (crewCur === c ? ' selected' : '') + '>' + c + '</option>'; }).join('') + '</select>';
    return '<div class="jg-row">' + ph +
      '<div class="jg-info"><div class="jg-id">' + esc(u.name || '') + ' <span class="jg-zone">' + esc(zoneLabel(u.zone)) + '</span> ' + crewSel + '</div>' +
      '<div class="jg-meta">' + meta + '</div></div>' +
      '<div class="jg-btns"><button type="button" class="jg-del" data-jg-act="del" data-jg-key="' + esc(key) + '">삭제</button>' +
      (isPending ? '<button type="button" class="jg-ok" data-jg-act="ok" data-jg-key="' + esc(key) + '">승인</button>' : '') +
      '</div></div>';
  }
  function gd(n, t, d, green) {
    return '<div class="jg-gd"><div class="n"' + (green ? ' style="background:#0b7f5b"' : '') + '>' + n + '</div><div><div class="t">' + esc(t) + '</div><div class="d">' + esc(d) + '</div></div></div>';
  }
  function shortUa(ua) {
    var s = String(ua || '');
    if (/iPhone|iPad|iPod/i.test(s)) return 'iPhone';
    if (/Android/i.test(s)) return 'Android';
    if (/Windows/i.test(s)) return 'Windows PC';
    if (/Mac OS X|Macintosh/i.test(s)) return 'Mac';
    return 'PC';
  }

  function wirePanel() {
    var card = $('jgAdminCard');
    if (!card) return;
    var cl = $('jgClose'); if (cl) cl.addEventListener('click', closePanel);
    var lo = $('jgLogout'); if (lo) lo.addEventListener('click', function () { logoutAdmin(); });
    card.querySelectorAll('[data-jg-tab]').forEach(function (b) {
      b.addEventListener('click', function () { S.adminTab = b.getAttribute('data-jg-tab'); renderPanel(); });
    });
    card.querySelectorAll('[data-jg-crew]').forEach(function (sel) {
      sel.addEventListener('change', function () {
        setUserCrew(sel.getAttribute('data-jg-crew'), sel.value);
      });
    });
    card.querySelectorAll('[data-jg-shift-opt]').forEach(function (b) {
      b.addEventListener('click', function (ev) {
        ev.preventDefault();
        var cr = b.getAttribute('data-jg-shift-crew');
        var st = b.getAttribute('data-jg-shift-state');
        if (!S.shiftDraft) S.shiftDraft = {};
        S.shiftDraft[cr] = st;
        var row = b.closest ? b.closest('.jg-shift-row') : null;
        if (row) row.querySelectorAll('.jg-shift-opt').forEach(function (x) {
          var on = x === b;
          x.classList.toggle('on', on);
          x.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
      });
    });
    card.querySelectorAll('[data-jg-zone]').forEach(function (b) {
      b.addEventListener('click', function () { S.qrZone = b.getAttribute('data-jg-zone'); renderPanel(); });
    });
    card.querySelectorAll('[data-jg-act]').forEach(function (b) {
      b.addEventListener('click', function () {
        var act = b.getAttribute('data-jg-act');
        var key = b.getAttribute('data-jg-key');
        var tzReq = b.getAttribute('data-jg-req');
        var tzShift = b.getAttribute('data-jg-shift');
        if (act === 'ok') approveUser(key);
        else if (act === 'shift-save') saveShiftFromPanel();
        else if (act === 'tz-ok') approveTempZoneRequest(tzReq, tzShift);
        else if (act === 'tz-no') rejectTempZoneRequest(tzReq, tzShift);
        else if (act === 'del') {
          var u = S.users[key] || {};
          if (window.confirm((u.name || '') + ' 님의 사진·계정을 삭제할까요?\n삭제하면 그 사람은 바로 로그아웃됩니다.')) removeUserExec(key);
        } else if (act === 'desk-ok') approveDesk();
        else if (act === 'desk-no') rejectDesk();
        else if (act === 'qr-png') saveQrPng();
        else if (act === 'qr-big') showQrBig();
        else if (act === 'reset-phone') {
          if (window.confirm('등록된 관리자 폰을 초기화할까요?\n초기화하면 다음에 JISU로 로그인하는 폰이 새 관리자 폰이 됩니다.')) {
            S.adminDev = null; dropKey(K_ADMINDEV); dbRemove('auth_admin/phone'); renderPanel();
            toast('관리자 폰 등록을 초기화했습니다.');
          }
        }
      });
    });
  }

  function approveDesk() {
    if (!S.desk || !S.desk.req) return;
    var r = S.desk.req;
    r.status = 'approved';
    S.desk.req = r;
    S.desk.active = { id: r.id, at: nowMs() };
    writeJson(K_DESK, S.desk);
    dbSet('auth_desktop/req', r);
    dbSet('auth_desktop/active', S.desk.active);
    renderPanel(); paintBadge(); paintDeskPill();
    toast('PC 로그인을 승인했습니다.');
  }
  function rejectDesk() {
    if (!S.desk || !S.desk.req) return;
    var r = S.desk.req;
    r.status = 'rejected';
    S.desk.req = r;
    writeJson(K_DESK, S.desk);
    dbSet('auth_desktop/req', r);
    renderPanel(); paintBadge(); paintDeskPill();
    toast('PC 로그인 요청을 거부했습니다.');
  }

  /* ── QR ───────────────────────────────────────────────────────────────── */
  function enrollUrl(zoneKey) {
    var base = SITE;
    if (!/\/$/.test(base)) base += '/';
    return base + '?zone=' + encodeURIComponent(zoneKey) + '&enroll=1';
  }
  function qrMatrix(text) {
    if (typeof window.qrcode !== 'function') return null;
    try {
      var q = window.qrcode(0, 'M');
      q.addData(text, 'Byte');
      q.make();
      return q;
    } catch (e) { return null; }
  }
  function drawQr(canvas, text, px) {
    if (!canvas) return null;
    var q = qrMatrix(text);
    if (!q) return null;
    try {
      var n = q.getModuleCount(), quiet = 4, total = n + quiet * 2;
      var scale = Math.max(1, Math.floor(px / total));
      var size = total * scale;
      canvas.width = size; canvas.height = size;
      var cx = canvas.getContext('2d');
      if (!cx) return null;
      cx.fillStyle = '#ffffff'; cx.fillRect(0, 0, size, size);
      cx.fillStyle = '#0b1526';
      for (var r = 0; r < n; r++) for (var c = 0; c < n; c++) if (q.isDark(r, c)) cx.fillRect((c + quiet) * scale, (r + quiet) * scale, scale, scale);
      return { q: q, size: size, count: n };
    } catch (e) { return null; }
  }
  function drawPanelQr() {
    var cv = $('jgQrCanvas');
    if (!cv) return;
    drawQr(cv, enrollUrl(S.qrZone), 696);
  }
  function showQrBig() {
    ensureDom();
    var z = zoneOf(S.qrZone) || ZONES[0];
    var t = $('jgQrBigTitle');
    if (t) t.textContent = z.label + ' 구역 가입 QR · 작업자 폰으로 스캔하세요';
    drawQr($('jgQrBigCanvas'), enrollUrl(z.k), 900);
    var el = $('jgQrBig'); if (el) el.classList.add('on');
  }
  function saveQrPng() {
    var z = zoneOf(S.qrZone) || ZONES[0];
    var cv = document.createElement('canvas');
    var q = drawQr(cv, enrollUrl(z.k), 1024);
    if (!q) { toast('QR을 만들지 못했습니다. 새로고침 후 다시 시도해 주세요.'); return; }
    try {
      var pad = 64, capH = 150, W = q.size + pad * 2, H = q.size + pad + capH;
      var out = document.createElement('canvas');
      out.width = W; out.height = H;
      var cx = out.getContext('2d');
      cx.fillStyle = '#ffffff'; cx.fillRect(0, 0, W, H);
      cx.drawImage(cv, pad, pad);
      cx.fillStyle = '#0b1526';
      cx.font = '900 64px "Noto Sans KR","Malgun Gothic",sans-serif';
      cx.textAlign = 'center';
      cx.fillText(z.label + ' 구역 가입 QR', W / 2, q.size + pad + 66);
      cx.fillStyle = '#5a6c82';
      cx.font = '600 34px "Noto Sans KR","Malgun Gothic",sans-serif';
      cx.fillText('지수 통합 관제 상황실 · POSCO-M', W / 2, q.size + pad + 116);
      var a = document.createElement('a');
      a.href = out.toDataURL('image/png');
      a.download = 'jisu-qr-' + z.k + '.png';
      document.body.appendChild(a); a.click(); a.remove();
      toast(z.label + ' 구역 QR을 PNG로 저장했습니다.');
    } catch (e) { toast('이 브라우저에서는 PNG 저장을 지원하지 않습니다.'); }
  }

  /* ── 원격 동기화 ──────────────────────────────────────────────────────── */
  function applyUsers(v) {
    var next = {};
    if (v && typeof v === 'object') {
      Object.keys(v).forEach(function (k) { if (v[k] && v[k].name) next[k] = v[k]; });
    }
    /* 2026-12-10 M-4 — 원격 목록이 아직 한 번도 오지 않았을 때의 빈 응답 1회는 "사용자가 없다"가 아니라
       "아직 모른다"로 본다(네트워크·권한 실패·초기 응답). 이때는 로컬 사용자 캐시·작업자 세션을 지우지 않는다.
       ※ 2026-12-23 H-09 — 원격 목록을 이미 받은 뒤(S.remote.usersListed) 빈 목록이 오면 마지막 남은 작업자까지
       삭제된 것이므로 그대로 반영해 세션을 정리한다. */
    if (!Object.keys(next).length && !S.remote.usersListed) { S.remote.users = true; notifyZoneAvatars(); return; }
    S.users = next;
    saveUsersLocal();
    S.remote.users = true;
    if (Object.keys(next).length) S.remote.usersListed = true;
    enforceSessions();
    if (S.gateMode === 'worker' || S.gateMode === 'admin') renderGate();
    if ($('jgAdmin') && $('jgAdmin').classList.contains('on')) renderPanel();
    paintBadge();
    notifyZoneAvatars();
  }

  /* 사용자 목록이 바뀔 때마다 세션을 맞춘다(승인된 대기 → 로그인 · 삭제된 작업자 → 로그아웃) */
  function enforceSessions() {
    /* 대기 중이던 내 요청이 승인되면 바로 들어간다 */
    if (S.pending && S.pending.key) {
      var mine = S.users[S.pending.key];
      if (mine && mine.status === 'approved') {
        S.pending = null; dropKey(K_PENDING);
        var ok = doWorkerLogin(mine.name);
        if (ok && ok.ok && !ok.pending) { /* entered */ }
        toast('관리자가 승인했습니다. 바로 로그인됩니다.');
      } else if (!mine) {
        S.pending = null; dropKey(K_PENDING);
        if (S.gateMode === 'pending') { S.gateMode = 'worker'; S.gateMsg = '가입 요청이 취소되었습니다. 다시 신청해 주세요.'; renderGate(); }
      }
    }

    /* 로그인한 작업자가 삭제·차단되면 즉시 로그아웃 */
    var w = workerSession();
    if (w) {
      var me = S.users[w.key];
      if (!me || me.status !== 'approved') {
        clearWorkerSession();
        try { localStorage.removeItem('jisu-user'); } catch (_) { }
        paintWorkerCard();
        openGateway('worker', '관리자에 의해 삭제되었습니다. 다시 가입하거나 관리자에게 문의하세요.');
        toast('관리자에 의해 로그아웃되었습니다.');
      } else if (normCrew(w.crew) !== normCrew(me.crew)) {
        w.crew = normCrew(me.crew);
        setWorkerSession(w);
        notifyZoneAvatars();
      }
    }
  }

  function saveAdminDev(v) {
    S.adminDev = v;
    writeJson(K_ADMINDEV, v);
    dbSet('auth_admin/phone', v);
  }

  function applyAdminDev(v) {
    var incoming = (v && v.deviceId) ? v : null;
    /* 방금 이 폰이 등록했는데 DB 의 옛(빈) 값이 늦게 도착하면 등록을 지우지 않는다 */
    if (!incoming && S.adminDev && S.adminDev.deviceId === deviceId() && (nowMs() - (S.adminDev.at || 0) < 120000)) {
      /* 한 번만 되돌려 쓴다(값이 같으면 DB 가 다시 알리지 않지만, 무한 반복을 막아 둔다) */
      if (!S.adminRePushAt || nowMs() - S.adminRePushAt > 30000) {
        S.adminRePushAt = nowMs();
        dbSet('auth_admin/phone', S.adminDev);
      }
      S.remote.admin = true;
      return;
    }
    S.adminDev = incoming;
    writeJson(K_ADMINDEV, S.adminDev);
    S.remote.admin = true;
    var s = adminSession();
    if (s && s.role === 'admin' && s.device === 'mobile' && S.adminDev && S.adminDev.deviceId !== deviceId()) {
      clearAdminSession(); closePanel(); openGateway('admin', '관리자 폰이 초기화되어 로그아웃되었습니다.');
      toast('관리자 폰 등록이 바뀌어 로그아웃되었습니다.');
    }
    if ($('jgAdmin') && $('jgAdmin').classList.contains('on')) renderPanel();
  }

  function applyDesk(v) {
    S.desk = (v && typeof v === 'object') ? v : null;
    writeJson(K_DESK, S.desk);
    S.remote.desk = true;
    /* 이 PC가 승인을 기다리는 중이면 결과를 바로 반영한다 */
    if (S.deskWait && S.desk && S.desk.req && S.desk.req.id === S.deskWait) {
      if (S.desk.req.status === 'approved') { finishDeskLogin(S.deskWait); return; }
      if (S.desk.req.status === 'rejected') { finishDeskReject(); return; }
    }
    var s = adminSession();
    /* 데스크탑 1대: 다른 PC가 새로 승인되면 이 PC는 즉시 로그아웃 */
    if (s && s.role === 'admin' && s.device === 'desktop') {
      var active = S.desk && S.desk.active;
      if (active && active.id && active.id !== s.sid) { logoutByOtherDesktop(); return; }
    }
    if ($('jgAdmin') && $('jgAdmin').classList.contains('on')) renderPanel();
    paintBadge(); paintDeskPill();
  }

  function logoutByOtherDesktop() {
    adminCreds = null;            /* 메모리 평문 비밀번호 즉시 삭제 */
    clearAdminSession();
    signOutFirebase();
    closePanel();
    openGateway('admin', '다른 기기에서 로그인되어 로그아웃되었습니다.');
    toast('다른 기기에서 로그인되어 로그아웃되었습니다.');
  }

  /* ── 실시간 구독(재)연결 ─────────────────────────────────────────────────
     DB 규칙을 잠그면 로그인 전 구독이 PERMISSION_DENIED 로 끝난다(Firebase는 그 구독을 멈춘다).
     뒷단 토큰 로그인에 성공하면 attachSync() 로 다시 붙여 승인·PC요청 변동을 계속 받는다. */
  var syncRefs = [];
  function detachSync() {
    for (var i = 0; i < syncRefs.length; i++) {
      try { syncRefs[i].ref.off('value', syncRefs[i].cb); } catch (_) { }
    }
    syncRefs = [];
  }
  function attachSync() {
    if (!DB) return;
    detachSync();
    var specs = [
      ['auth_users', function (v) { applyUsers(v); }, function () { onUsersDenied(); }],
      ['auth_admin', function (v) { applyAdminDev((v && v.phone) || null); }, function () { }],
      ['auth_desktop', function (v) { applyDesk(v || null); }, function () { }],
      ['temp_zone_requests', function (v) { applyTzReqs(v); }, function () { }]
    ];
    for (var i = 0; i < specs.length; i++) {
      try {
        var sp = specs[i];
        var cb = (function (fn) { return function (snap) { fn(snap.val()); }; })(sp[1]);
        var ref = DB.ref(ROOT + '/' + sp[0]);
        ref.on('value', cb, sp[2]);
        syncRefs.push({ ref: ref, cb: cb });
      } catch (_) { }
    }
    S.syncAttached = true;
  }

  function initSync() {
    DB = initDb();
    if (DB) {
      attachSync();
      /* DB 첫 응답 전에 로컬 값으로 판단하지 않도록 잠시 여유를 준다 */
      setTimeout(function () {
        if (!S.remote.users) { S.remote.users = true; }
      }, 2500);
      return;
    }
    /* SDK 없음: REST 8초 폴링(설정이 있을 때) + 같은 브라우저 다른 탭 동기화 */
    if (dbUrl()) {
      function poll() {
        restGetR('auth_users').then(function (r) {
          if (r.value !== null) applyUsers(r.value);
          else if (dbDeniedStatus(r.status)) onUsersDenied();   /* 규칙 잠금 → API 로 */
        });
        restGetR('auth_admin').then(function (r) { if (r.value !== null) applyAdminDev((r.value && r.value.phone) || null); });
        restGetR('auth_desktop').then(function (r) { if (r.value !== null) applyDesk(r.value); });
        restGetR('temp_zone_requests').then(function (r) { if (r.value !== null) applyTzReqs(r.value); });
      }
      setTimeout(poll, 900);
      setInterval(poll, 8000);
    } else {
      S.remote.users = S.remote.admin = S.remote.desk = true;
    }
    try {
      window.addEventListener('storage', function (e) {
        if (!e || !e.key) return;
        if (e.key === K_USERS) applyUsers(readJson(K_USERS, {}));
        else if (e.key === K_ADMINDEV) applyAdminDev(readJson(K_ADMINDEV, null));
        else if (e.key === K_DESK) applyDesk(readJson(K_DESK, null));
        else if (e.key === K_PENDING) { S.pending = readJson(K_PENDING, null); }
        else if (e.key === K_TZREQ) { applyTzReqs(readJson(K_TZREQ, {})); }
        else if (e.key === K_ADMIN) refreshAuthSurface();
      });
    } catch (_) { }
  }

  /* ── 시작 ─────────────────────────────────────────────────────────────── */
  function boot() {
    if (S.booted) return;
    S.booted = true;
    S.pending = readJson(K_PENDING, null);
    ensureDom();
    initSync();

    var admin = adminSession();
    var worker = workerSession();
    var zone = currentZone();

    /* 2026-12-19 수뽕 님 지시 [#54339]: 첫 페인트부터 상황실이 먼저 보였다가 로그인 V2 화면이 덮는 깜빡임 제거.
       html.jg-pending-lock 은 head 스크립트가 (?kiosk=1·?enroll=1 이 아닌 한) 로그인 세션 유무와 무관하게 걸어 둔다.
       · 일반 화면: #jgSplashV2 를 body 에 먼저 붙인 다음에 잠금을 풀어, 첫 장면이 바로 오프화이트 진입 화면이 된다.
       · 키오스크·구역 QR 가입: 스플래시 없이 기존처럼 즉시 연다. */
    var kioskUrl = isKioskUrl(), enrollUrl = isEnrollUrl();
    if (!kioskUrl && !enrollUrl) {
      var hasSession = !!(admin || worker);
      ensureSplashV2(hasSession);
      if (hasSession) dismissSplashV2(JSV2_DURATION_MS);
    }
    document.documentElement.classList.remove('jg-pending-lock');

    /* 뒷단 토큰 연결 (2026-12-11) — 화면은 그대로, 저장된 세션으로 다시 들어올 때만 조용히 맞준다.
       · 관리자·개발자: Firebase 로그인(LOCAL)이 기기에 남아 있으면 그대로 쓰고(재로그인 없음), 없으면 입력이
         필요한데 비밀번호를 저장하지 않으므로 이때는 건너뛴다(실패 아님 — 화면은 그대로).
       · 작업자: 이름만으로 승인 상태를 서버에 물을 수 있어 항상 조용히 다시 맞춘다. */
    if (!admin && worker) linkAuth({ mode: 'worker', workerId: worker.key });
    if (S.pending && S.pending.key) { syncMyStatusFromApi(); startStatusPoll(); }

    /* 관리자·개발자: 전체 대시보드 */
    if (admin) {
      hideGate();
      /* 2026-12-12 — 저장된 세션만으로 들어온 기기에서 뒷단 Firebase 토큰을 조용히 복구/확인한다. */
      try { resumeAdminAuth(); } catch (_) { }
      if (admin.role === 'admin' && admin.device === 'desktop') {
        /* 원격 active 확인은 applyDesk 에서 한다 */
      }
      if (admin.role === 'admin' && admin.device === 'mobile' && S.remote.admin && S.adminDev && S.adminDev.deviceId !== deviceId()) {
        clearAdminSession(); openGateway('admin', '등록된 관리자 폰이 아닙니다.');
      }
      refreshAuthSurface();
      return;
    }

    /* 승인된 작업자 */
    if (worker) {
      var me = S.users[worker.key];
      if (me && me.status === 'approved') {
        if (!zone) {
          /* 전체 대시보드는 관리자 전용 — 자기 구역으로 보낸다 */
          var to = worker.zone || me.zone || 'outbound';
          S.redirectedTo = to;
          openGateway('worker');   /* 이동 전까지는 화면을 가려 둔다 */
          try {
            var u = new URL(location.href);
            u.searchParams.set('zone', to);
            u.searchParams.delete('enroll');
            location.replace(u.toString());
          } catch (_) { }
          return;
        }
        refreshAuthSurface();
        return;
      }
      if (S.remote.users && (!me || me.status !== 'approved')) {
        /* 2026-12-10 M-4 — 로컬 사용자 캐시가 비어 있다는 이유만으로(!me) 세션을 지우지 않는다.
           원격 목록이 한 번이라도 도착했을 때(S.remote.users)만 판단하고, 도착하면 applyUsers → enforceSessions 가 다시 판단한다. */
        clearWorkerSession();
        try { localStorage.removeItem('jisu-user'); } catch (_) { }
      }
    }

    /* 잠금 */
    if (!zone) { openGateway('admin'); return; }
    if (isEnrollUrl()) { openEnroll(zone.k); return; }
    if (S.pending && S.pending.key) { S.gateMode = 'pending'; renderGate(); return; }
    openGateway('worker');
  }

  /* 화면이 살아 있는지 (테스트·닫힌 탭에서 타이머가 뒤늦게 도는 것을 막는다) */
  function alive() { try { return !!document && !!document.body && !!document.getElementById('jgGate'); } catch (_) { return false; } }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  /* ── 공개 API (화면·테스트·미리보기) ──────────────────────────────────── */
  window.JISU_LOGIN = {
    ZONES: ZONES,
    state: S,
    adminSession: adminSession,
    workerSession: workerSession,
    deviceId: deviceId,
    isMobile: isMobile,
    zoneLabel: zoneLabel,
    enrollUrl: enrollUrl,
    qrMatrix: qrMatrix,
    drawQr: drawQr,
    openAdminLogin: function () { openGateway('admin'); },
    openWorkerLogin: function () { openGateway('worker'); },
    openEnroll: openEnroll,
    openPanel: openPanel,
    closePanel: closePanel,
    loginAdmin: function (id, pw) { return doAdminLogin(id, pw); },
    loginWorker: function (name) { return doWorkerLogin(name); },
    submitEnroll: submitEnroll,
    approve: approveUser,
    removeUser: removeUserExec,
    approveDesk: approveDesk,
    rejectDesk: rejectDesk,
    approveTempZoneRequest: approveTempZoneRequest,
    rejectTempZoneRequest: rejectTempZoneRequest,
    setUserCrew: setUserCrew,
    saveShiftFromPanel: saveShiftFromPanel,
    crewOptions: CREW_OPTS,
    tempZonePendingList: tzPendingList,
    tempZoneRequests: tzReqRead,
    logoutAdmin: logoutAdmin,
    logoutWorker: logoutWorker,
    onLoginButton: function () {
      var s = adminSession();
      if (s) { openPanel(); return; }
      openGateway('admin');
    },
    refresh: function () { paintBadge(); applyLock(); paintWorkerCard(); },
    workerCard: paintWorkerCard,
    hasAdminAccess: hasAdminAccess,
    gateMode: function () { return S.gateMode; },
    /* 뒷단 자동 토큰 연결 (2026-12-11) — 화면·로그인 흐름은 그대로이고 아래는 시험·점검용 */
    sessionApi: sessionCall,
    linkAuth: linkAuth,
    syncMyStatus: syncMyStatusFromApi,
    attachSync: attachSync,
    resumeAuth: function () { try { return resumeAdminAuth(); } catch (_) { return Promise.resolve(false); } },
    authState: function () {
      return { link: S.authLink, apiOff: S.authApiOff, dbDenied: S.dbDenied, sessionApi: SESSION_API };
    },
    firebaseUser: function () { var a = firebaseAuth(); try { return a && a.currentUser ? a.currentUser.uid : ''; } catch (_) { return ''; } }
  };
})();
