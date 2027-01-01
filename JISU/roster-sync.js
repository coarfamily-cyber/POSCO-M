/* ============================================================================
   POSCO-M 편성관리 초상화·근무조 편성 실시간 동기화 (2027-01-01)
   · RTDB 경로:  jisu/state/shift_roster_sync_v1
       - 기존 jisu/state 권한(관리자·승인 작업자 읽기/쓰기)을 그대로 쓰는 경로다.
         (같은 state 아래의 jisu/state/zone_hero_photos 와 동일한 규칙 — 새 규칙 배포 불필요)
   · 로컬 저장소: localStorage['factory_shift_roster_v3'] (shift-manager.html · index.html 공용)
   · 레코드: workers/{id} = { id, name, role, group, shift,
                              avatarIdx, avatarId, avatarName, avatarCustom, avatarSrc,
                              avatarUpdatedAt, metaUpdatedAt }
       - 초상화(아바타)는 avatarUpdatedAt, 근무조 배정·이름 등은 metaUpdatedAt 으로 각각 최신 우선(LWW).
       - avatarSrc 는 Riot Data Dragon URL 그대로 또는 128px 이하 썸네일(dataURL ≤ 15,000자)만 올린다.
         (운영 RTDB 무료 Spark 트래픽을 지키기 위해 원본 업로드 사진은 올리지 않는다)
       - 루트 clearedAt: shift-manager 의 '초기화'가 모든 기기에 적용되게 하는 시각.
       - 2027-01-01 일반 근무자 삭제: deletedWorkers/{id} = deletedAt(ms) tombstone.
         삭제 시각이 workers/{id} 의 최신 수정 시각(avatarUpdatedAt·metaUpdatedAt)보다 최신이면
         그 근무자를 모든 기기의 편성 명단에서 제거한다(되살아남 방지). '초기화'는 tombstone 을 지운다.
   · 2027-01-01 실제 가입 계정(jisu/auth_users) 미러의 편성·초상화·담당 공정 덮어쓰기:
       - jisu/state/shift_roster_sync_v1/authWorkers/{authKey} = { authKey, group, shift, role,
           avatarIdx, avatarId, avatarName, avatarCustom, avatarSrc, avatarUpdatedAt, metaUpdatedAt }
       - role(담당 공정)은 group·shift 와 같이 metaUpdatedAt 으로 최신 우선(LWW)이며,
         비어 있으면 기본 역할(예: '출고 · 실제 계정')을 쓴다는 뜻이다.
       - localStorage roster.authOverrides{authKey} 에 같은 모양으로 저장한다.
       - 이 값은 workers 배열에 넣지 않는다(index.html 의 근무자 선택·구역 아바타에 같은 계정이
         두 번 뜨지 않게). auth_users 원본은 절대 쓰지 않는다.
   · 로그아웃·오프라인·권한 거부·SDK 없음이어도 localStorage 동작은 그대로이고,
     연결되면 자동으로 다시 붙는다(로그·재시도만).
   ========================================================================== */
(function () {
  'use strict';
  if (window.JISU_ROSTER_SYNC) return;

  var STORAGE_KEY = 'factory_shift_roster_v3';
  var ROOT = String(window.JISU_DB_ROOT || 'jisu').replace(/^\/+|\/+$/g, '');
  var PATH = ROOT + '/state/shift_roster_sync_v1';
  var MAX_AVATAR_CHARS = 15000;        /* RTDB 에 올리는 썸네일 dataURL 길이 상한(≈11KB 바이너리) */
  var MAX_REMOTE_AVATAR_CHARS = 40000; /* 받는 쪽 상한(비정상적으로 큰 값 차단) */
  var MAX_AVATAR_PX = 128;
  var MAX_SUP_AVATAR_CHARS = 1800;   /* 근무조 리더 초상화: CDN URL·작은 데이터만 올림(추천 초상화는 avatarIdx 로 복원) — supervisors 필드 ≤ 2KB */
  var RETRY_MAX = 80;

  var attached = false, ref = null, cb = null, errCb = null;
  var authHooked = false, authUid = '', retryTimer = null, retryTries = 0;
  var hasSnapshot = false, lastRaw = null;
  var lastRemote = { workers: {}, supervisors: {}, authWorkers: {}, deletedWorkers: {}, clearedAt: 0 };
  var pushTimer = null, pendingIds = {}, pendingAll = false;
  var pendingSupIds = {}, pendingSupAll = false;
  var pendingAuthKeys = {}, pendingAuthAll = false;
  var pendingDeletes = {};   /* 2027-01-01 삭제 tombstone: id → deletedAt(ms) */
  var warned = {};

  function warnOnce(key, msg, err) {
    try {
      if (warned[key]) return; warned[key] = true;
      if (window.console && console.warn) {
        console.warn('[jisu-roster-sync] ' + msg + ((err && (err.code || err.message)) ? ' (' + (err.code || err.message) + ')' : ''));
      }
    } catch (_) {}
  }
  function ts(v) { var n = Number(v); return (isFinite(n) && n > 0) ? Math.floor(n) : 0; }
  function num(v) { var n = Number(v); return (isFinite(n) && n >= 0) ? Math.floor(n) : 0; }
  function safeText(v, max) {
    var t = String(v == null ? '' : v);
    return t.slice(0, max || 60).replace(/[\u0000-\u001f\u007f]/g, '');
  }
  function safeId(v) {
    var t = String(v == null ? '' : v).trim();
    return /^[A-Za-z0-9_-]{1,64}$/.test(t) ? t : '';
  }
  /* 초상화 소스 허용: data:image/(png|jpeg|jpg|webp|gif);base64 또는 Riot Data Dragon 공식 CDN PNG */
  function safeAvatar(v) {
    var t = String(v == null ? '' : v).trim();
    if (!t) return '';
    if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(t)) return t;
    if (/^https:\/\/ddragon\.leagueoflegends\.com\/cdn\/\d+\.\d+\.\d+\/img\/champion\/[A-Za-z0-9_]+\.png$/.test(t)) return t;
    return '';
  }
  function isUrlAvatar(s) { return /^https:\/\//.test(String(s || '')); }
  function isCompactAvatar(s) { return isUrlAvatar(s) || (String(s || '').length <= MAX_AVATAR_CHARS); }

  /* ── Firebase 준비(이미 초기화된 앱이 있으면 그대로 쓴다) ────────────────── */
  function fbApp() {
    try {
      if (!window.firebase || typeof window.firebase.database !== 'function') return null;
      if (!window.firebase.apps || !window.firebase.apps.length) {
        if (window.JISU_FIREBASE_CONFIG && typeof window.firebase.initializeApp === 'function') {
          try { window.firebase.initializeApp(window.JISU_FIREBASE_CONFIG); } catch (_) {}
        }
      }
      if (!window.firebase.apps || !window.firebase.apps.length) return null;
      return window.firebase;
    } catch (_) { return null; }
  }
  function fbAuth() {
    try {
      var fb = fbApp();
      if (!fb || typeof fb.auth !== 'function') return null;
      return fb.auth() || null;
    } catch (_) { return null; }
  }
  function authReady() {
    try { var a = fbAuth(); return !!(a && a.currentUser); } catch (_) { return false; }
  }
  function dbHandle() {
    try { var fb = fbApp(); if (!fb) return null; return fb.database(); } catch (_) { return null; }
  }

  /* ── 128px 이하 썸네일 압축 ───────────────────────────────────────────────── */
  function compactAvatar(src) {
    var s = safeAvatar(src);
    if (!s) return Promise.resolve('');
    if (isUrlAvatar(s)) return Promise.resolve(s);
    if (s.length <= MAX_AVATAR_CHARS) return Promise.resolve(s);   /* 이미 올린 썸네일(또는 작은 기본값) — 그대로 */
    return new Promise(function (resolve) {
      try {
        var img = new Image();
        img.onload = function () {
          try {
            var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
            if (!w || !h) return resolve('');
            var sizes = [MAX_AVATAR_PX, 96, 64], qs = [0.78, 0.66, 0.56, 0.46, 0.38];
            var best = '';
            for (var si = 0; si < sizes.length; si++) {
              var sc = Math.min(1, sizes[si] / Math.max(w, h));
              var cw = Math.max(1, Math.round(w * sc)), ch = Math.max(1, Math.round(h * sc));
              var cv = document.createElement('canvas'); cv.width = cw; cv.height = ch;
              var cx = cv.getContext('2d');
              if (!cx) break;
              cx.drawImage(img, 0, 0, cw, ch);
              for (var qi = 0; qi < qs.length; qi++) {
                var out = cv.toDataURL('image/webp', qs[qi]);
                if (!/^data:image\/webp;base64,/.test(out)) out = cv.toDataURL('image/jpeg', qs[qi]);
                if (!out || out === 'data:,') break;
                if (!best || out.length < best.length) best = out;
                if (out.length <= MAX_AVATAR_CHARS) return resolve(out);
              }
            }
            resolve(best && best.length <= MAX_REMOTE_AVATAR_CHARS ? best : '');
          } catch (_) { resolve(''); }
        };
        img.onerror = function () { resolve(''); };
        img.src = s;
      } catch (_) { resolve(''); }
    });
  }

  /* ── 로컬 저장소 ──────────────────────────────────────────────────────────── */
  function readRoster() {
    try {
      var r = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
      if (r && typeof r === 'object' && Array.isArray(r.workers)) return r;
    } catch (_) {}
    return null;
  }
  function writeRoster(roster) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(roster)); return true; } catch (_) { return false; }
  }
  function workerMaxTs(w) {
    if (!w || typeof w !== 'object') return 0;
    return Math.max(ts(w.avatarUpdatedAt), ts(w.metaUpdatedAt));
  }
  function notifyOwn() {
    try { document.dispatchEvent(new CustomEvent('jisu-shift-roster-changed', { detail: { remote: true, source: 'rtdb' } })); } catch (_) {}
  }

  /* ── 원격 레코드 정규화 ───────────────────────────────────────────────────── */
  function normalizeRemoteWorker(keyId, raw) {
    if (!raw || typeof raw !== 'object') return null;
    var id = safeId(raw.id) || safeId(keyId);
    if (!id) return null;
    var name = safeText(raw.name, 40);
    var group = (raw.group === 'fixed' || raw.group === 'prod' || raw.group === 'pack') ? raw.group : '';
    var shiftHas = (raw.shift !== undefined && raw.shift !== null);
    var shiftRaw = String(raw.shift == null ? '' : raw.shift);
    var shift = /^[0-4]$/.test(shiftRaw) ? shiftRaw : '';
    var avatarSrc = safeAvatar(raw.avatarSrc);
    var avatarValid = !!avatarSrc && avatarSrc.length <= MAX_REMOTE_AVATAR_CHARS;
    return {
      id: id, name: name, role: safeText(raw.role, 60), group: group, shift: shift,
      avatarIdx: num(raw.avatarIdx), avatarId: safeText(raw.avatarId, 64), avatarName: safeText(raw.avatarName, 64),
      avatarCustom: !!raw.avatarCustom, avatarSrc: avatarValid ? avatarSrc : '',
      avatarUpdatedAt: ts(raw.avatarUpdatedAt), metaUpdatedAt: ts(raw.metaUpdatedAt),
      avatarValid: avatarValid, metaValid: !!name && !!group && shiftHas
    };
  }

  /* ── 근무조 리더(상주 파트장·조 주임) 레코드 — 기존 workers 와 같은 경로 아래 supervisors 필드 ── */
  function normalizeRemoteSupervisor(keyId, raw) {
    if (!raw || typeof raw !== 'object') return null;
    var id = safeId(raw.id) || safeId(keyId);
    if (!id) return null;
    var name = safeText(raw.name, 40);
    if (id === 'fixed' && name === '상주 주임') name = '상주 파트장';   /* 예전 명칭 이관 */
    var avatarSrc = safeAvatar(raw.avatarSrc);
    var avatarId = safeText(raw.avatarId, 64);
    var avatarValid = (!!avatarSrc && avatarSrc.length <= MAX_SUP_AVATAR_CHARS) || !!avatarId;
    return {
      id: id, name: name, avatarIdx: num(raw.avatarIdx), avatarId: avatarId,
      avatarName: safeText(raw.avatarName, 64), avatarCustom: !!raw.avatarCustom,
      avatarSrc: (avatarSrc && avatarSrc.length <= MAX_SUP_AVATAR_CHARS) ? avatarSrc : '',
      avatarUpdatedAt: ts(raw.avatarUpdatedAt), metaUpdatedAt: ts(raw.metaUpdatedAt),
      avatarValid: avatarValid, metaValid: !!name
    };
  }
  function supervisorPayload(s) {
    var id = safeId(s && s.id);
    if (!id) return null;
    var av = safeAvatar(s.avatarSrc);
    if (av && av.length > MAX_SUP_AVATAR_CHARS) av = '';   /* 큰 추천 초상화 dataURL 은 avatarIdx 로 복원 */
    return {
      id: id, name: safeText(s.name, 40), avatarIdx: num(s.avatarIdx),
      avatarId: safeText(s.avatarId, 64), avatarName: safeText(s.avatarName, 64),
      avatarCustom: !!s.avatarCustom, avatarSrc: av,
      avatarUpdatedAt: ts(s.avatarUpdatedAt), metaUpdatedAt: ts(s.metaUpdatedAt)
    };
  }

  /* ── 실제 가입 계정(auth_users) 미러의 편성·초상화 덮어쓰기 레코드 ───────────────
     · auth_<key> 근무자는 localStorage roster.workers 가 아니라 roster.authOverrides[authKey] 에만
       덮어쓰기를 남긴다(= index.html 근무자 선택 시트와 중복 없음). · metaUpdatedAt 은 group 이 비어
       있어도 '미배정'이라는 뜻으로 전송한다. */
  function normalizeRemoteAuthOverride(keyId, raw) {
    if (!raw || typeof raw !== 'object') return null;
    var key = safeId(raw.authKey) || safeId(keyId);
    if (!key) return null;
    var group = (raw.group === 'fixed' || raw.group === 'prod' || raw.group === 'pack') ? raw.group : '';
    var shiftRaw = String(raw.shift == null ? '' : raw.shift);
    var shift = (group && /^[0-4]$/.test(shiftRaw)) ? shiftRaw : '';
    var avatarSrc = safeAvatar(raw.avatarSrc);
    var avatarValid = !!avatarSrc && avatarSrc.length <= MAX_REMOTE_AVATAR_CHARS;
    return {
      key: key, group: group, shift: shift, role: safeText(raw.role, 30).trim(),
      avatarIdx: num(raw.avatarIdx), avatarId: safeText(raw.avatarId, 64), avatarName: safeText(raw.avatarName, 64),
      avatarCustom: !!raw.avatarCustom, avatarSrc: avatarValid ? avatarSrc : '',
      avatarUpdatedAt: ts(raw.avatarUpdatedAt), metaUpdatedAt: ts(raw.metaUpdatedAt), avatarValid: avatarValid
    };
  }
  function authOverridePayload(key, o) {
    key = safeId(key);
    if (!key || !o || typeof o !== 'object') return null;
    var group = (o.group === 'fixed' || o.group === 'prod' || o.group === 'pack') ? o.group : '';
    var shiftRaw = String(o.shift == null ? '' : o.shift);
    var av = safeAvatar(o.avatarSrc);
    return {
      authKey: key, group: group, shift: (group && /^[0-4]$/.test(shiftRaw)) ? shiftRaw : '',
      role: safeText(o.role, 30).trim(),
      avatarIdx: num(o.avatarIdx), avatarId: safeText(o.avatarId, 64), avatarName: safeText(o.avatarName, 64),
      avatarCustom: !!o.avatarCustom, avatarSrc: av,
      avatarUpdatedAt: ts(o.avatarUpdatedAt), metaUpdatedAt: ts(o.metaUpdatedAt)
    };
  }
  function pushOneAuth(db, pay) {
    var r = (lastRemote.authWorkers || {})[pay.authKey] || null;
    var rAv = r ? r.avatarUpdatedAt : 0, rMeta = r ? r.metaUpdatedAt : 0;
    var needAv = !!pay.avatarSrc && pay.avatarUpdatedAt > rAv;
    var needMeta = pay.metaUpdatedAt > 0 && pay.metaUpdatedAt > rMeta;
    if (!needAv && !needMeta) return;
    function go(avatarSrc) {
      var fields = {}, any = false;
      if (needAv && avatarSrc) {
        fields.avatarSrc = avatarSrc;
        fields.avatarIdx = pay.avatarIdx;
        fields.avatarId = pay.avatarId;
        fields.avatarName = pay.avatarName;
        fields.avatarCustom = pay.avatarCustom;
        fields.avatarUpdatedAt = pay.avatarUpdatedAt;
        any = true;
      }
      if (needMeta) {
        fields.group = pay.group;
        fields.shift = pay.shift;
        fields.role = pay.role || '';
        fields.metaUpdatedAt = pay.metaUpdatedAt;
        any = true;
      }
      if (!any) return;
      fields.authKey = pay.authKey;
      try {
        var p = db.ref(PATH + '/authWorkers/' + pay.authKey).update(fields);
        if (p && typeof p.then === 'function') {
          p.then(function () {
            var cur = (lastRemote.authWorkers || {})[pay.authKey] || { key: pay.authKey, avatarUpdatedAt: 0, metaUpdatedAt: 0 };
            if (fields.avatarUpdatedAt && fields.avatarUpdatedAt > (cur.avatarUpdatedAt || 0)) {
              cur.avatarUpdatedAt = fields.avatarUpdatedAt; cur.avatarSrc = fields.avatarSrc; cur.avatarValid = true;
            }
            if (fields.metaUpdatedAt && fields.metaUpdatedAt > (cur.metaUpdatedAt || 0)) {
              cur.metaUpdatedAt = fields.metaUpdatedAt; cur.group = fields.group; cur.shift = fields.shift; cur.role = fields.role || '';
            }
            lastRemote.authWorkers[pay.authKey] = cur;
          }, function (err) { warnOnce('pushAuth', '실제 계정 편성 정보를 DB에 올리지 못했습니다.', err); });
        }
      } catch (err) { warnOnce('pushAuth2', '실제 계정 편성 정보를 DB에 올리지 못했습니다.', err); }
    }
    if (needAv && !isCompactAvatar(pay.avatarSrc)) {
      compactAvatar(pay.avatarSrc).then(function (out) { go(out || ''); });
    } else {
      go(pay.avatarSrc);
    }
  }

  /* ── 원격 스냅샷 → 로컬 병합 (최신 우선·영역별) ───────────────────────────── */
  function applyRemote(val) {
    hasSnapshot = true; lastRaw = val;
    val = (val && typeof val === 'object') ? val : {};
    var rw = (val.workers && typeof val.workers === 'object') ? val.workers : {};
    var remoteWorkers = {};
    Object.keys(rw).forEach(function (k) {
      var rec = normalizeRemoteWorker(k, rw[k]);
      if (rec) remoteWorkers[rec.id] = rec;
    });
    var rs = (val.supervisors && typeof val.supervisors === 'object') ? val.supervisors : {};
    var remoteSups = {};
    Object.keys(rs).forEach(function (k) {
      var rec = normalizeRemoteSupervisor(k, rs[k]);
      if (rec) remoteSups[rec.id] = rec;
    });
    var ra = (val.authWorkers && typeof val.authWorkers === 'object') ? val.authWorkers : {};
    var remoteAuth = {};
    Object.keys(ra).forEach(function (k) {
      var rec = normalizeRemoteAuthOverride(k, ra[k]);
      if (rec) remoteAuth[rec.key] = rec;
    });
    /* 2027-01-01 삭제 tombstone: deletedWorkers/{id} = deletedAt(ms) (또는 {deletedAt}) */
    var rd = (val.deletedWorkers && typeof val.deletedWorkers === 'object') ? val.deletedWorkers : {};
    var remoteDeleted = {};
    Object.keys(rd).forEach(function (k) {
      var did = safeId(k);
      if (!did) return;
      var rawD = rd[k];
      var dt = (rawD && typeof rawD === 'object') ? ts(rawD.deletedAt || rawD.at || rawD.ts) : ts(rawD);
      if (dt > 0) remoteDeleted[did] = dt;
    });
    lastRemote = { workers: remoteWorkers, supervisors: remoteSups, authWorkers: remoteAuth, deletedWorkers: remoteDeleted, clearedAt: ts(val.clearedAt) };

    var roster = readRoster();
    if (!roster) return;       /* 이 기기에 편성 데이터가 생기기 전에는 건드리지 않는다 */
    var changed = false, needPush = [], needSupPush = false;

    /* 1-0) 2027-01-01 삭제 tombstone — 원격·로컬 삭제 기록을 합치고, 삭제 시각이 근무자 최신 수정 시각보다
       최신이면 그 근무자를 로컬 명단에서도 제거한다(다른 기기에서 되살아나지 않게). */
    if (!roster.deletedWorkers || typeof roster.deletedWorkers !== 'object' || Array.isArray(roster.deletedWorkers)) roster.deletedWorkers = {};
    var localDeleted = roster.deletedWorkers;
    Object.keys(remoteDeleted).forEach(function (id) {
      var t = remoteDeleted[id];
      if (t > ts(localDeleted[id])) { localDeleted[id] = t; changed = true; }
    });
    if (roster.workers.length) {
      var beforeDelCount = roster.workers.length;
      roster.workers = roster.workers.filter(function (w) {
        if (!w || typeof w !== 'object') return true;
        var id = safeId(w.id);
        if (!id) return true;
        var delT = Math.max(ts(localDeleted[id]), ts(remoteDeleted[id]));
        if (delT > 0 && delT >= workerMaxTs(w)) return false;
        return true;
      });
      if (roster.workers.length !== beforeDelCount) changed = true;
    }

    /* 1) 원격 초기화(clearedAt) — 그 시각 이전에 마지막으로 수정된 로컬 근무자는 제거 */
    var localCleared = ts(roster.syncClearedAt);
    if (lastRemote.clearedAt > localCleared) {
      var before = roster.workers.length;
      roster.workers = roster.workers.filter(function (w) { return w && workerMaxTs(w) >= lastRemote.clearedAt; });
      if (roster.workers.length !== before) changed = true;
      roster.syncClearedAt = lastRemote.clearedAt;
      changed = true;
    }

    /* 2) 같은 id 근무자 — 초상화(avatarUpdatedAt) / 배정·이름(metaUpdatedAt) 각각 최신 우선 */
    var seen = {};
    roster.workers.forEach(function (w) {
      if (!w || typeof w !== 'object') return;
      var id = safeId(w.id);
      if (!id) return;
      seen[id] = true;
      var r = remoteWorkers[id];
      if (r) {
        if (r.avatarValid && r.avatarUpdatedAt > ts(w.avatarUpdatedAt)) {
          w.avatarIdx = r.avatarIdx;
          w.avatarId = r.avatarId;
          w.avatarName = r.avatarName;
          w.avatarCustom = r.avatarCustom;
          w.avatarSrc = r.avatarSrc;
          w.avatarUpdatedAt = r.avatarUpdatedAt;
          changed = true;
        }
        if (r.metaValid && r.metaUpdatedAt > ts(w.metaUpdatedAt)) {
          w.name = r.name;
          w.role = r.role;
          w.group = r.group;
          w.shift = r.shift;
          w.metaUpdatedAt = r.metaUpdatedAt;
          changed = true;
        }
      }
      var lAv = ts(w.avatarUpdatedAt), lMeta = ts(w.metaUpdatedAt);
      var rAv = r ? r.avatarUpdatedAt : 0, rMeta = r ? r.metaUpdatedAt : 0;
      if (lAv > rAv || lMeta > rMeta) needPush.push(id);
    });

    /* 3) 다른 기기에서 새로 등록한 원격 근무자 추가 */
    Object.keys(remoteWorkers).forEach(function (id) {
      if (seen[id]) return;
      var r = remoteWorkers[id];
      if (!r.metaValid) return;
      var delT = Math.max(ts(localDeleted[id]), ts(remoteDeleted[id]));
      if (delT > 0 && delT >= workerMaxTs(r)) return;   /* 삭제된 근무자는 되살리지 않는다 */
      if (lastRemote.clearedAt && workerMaxTs(r) < lastRemote.clearedAt) return;
      roster.workers.push({
        id: r.id, name: r.name, role: r.role, group: r.group, shift: r.shift,
        avatarIdx: r.avatarIdx, avatarId: r.avatarId, avatarName: r.avatarName,
        avatarCustom: r.avatarCustom, avatarSrc: r.avatarSrc,
        avatarUpdatedAt: r.avatarUpdatedAt, metaUpdatedAt: r.metaUpdatedAt
      });
      changed = true;
    });

    /* 2b) 근무조 리더 — 같은 id 의 초상화(avatarUpdatedAt) / 이름(metaUpdatedAt) 각각 최신 우선 */
    var localSups = Array.isArray(roster.supervisors) ? roster.supervisors : [];
    localSups.forEach(function (s) {
      if (!s || typeof s !== 'object') return;
      var id = safeId(s.id);
      if (!id) return;
      var r = remoteSups[id];
      if (r) {
        if (r.avatarValid && r.avatarUpdatedAt > ts(s.avatarUpdatedAt)) {
          s.avatarIdx = r.avatarIdx; s.avatarId = r.avatarId; s.avatarName = r.avatarName;
          s.avatarCustom = r.avatarCustom; s.avatarSrc = r.avatarSrc; s.avatarUpdatedAt = r.avatarUpdatedAt;
          changed = true;
        }
        if (r.metaValid && r.metaUpdatedAt > ts(s.metaUpdatedAt)) {
          s.name = r.name; s.metaUpdatedAt = r.metaUpdatedAt;
          changed = true;
        }
      }
      var lAv = ts(s.avatarUpdatedAt), lMeta = ts(s.metaUpdatedAt);
      var rAv = r ? r.avatarUpdatedAt : 0, rMeta = r ? r.metaUpdatedAt : 0;
      if (lAv > rAv || lMeta > rMeta) { pendingSupIds[id] = true; needSupPush = true; }
    });

    /* 2c) 실제 가입 계정(auth_users) 미러의 편성·초상화 덮어쓰기 — authWorkers/{authKey}, 최신 우선 */
    var localAuth = (roster.authOverrides && typeof roster.authOverrides === 'object') ? roster.authOverrides : (roster.authOverrides = {});
    if (lastRemote.clearedAt > localCleared) {
      Object.keys(localAuth).forEach(function (k) {
        var o = localAuth[k];
        if (!o || typeof o !== 'object') { delete localAuth[k]; changed = true; return; }
        if (Math.max(ts(o.avatarUpdatedAt), ts(o.metaUpdatedAt)) < lastRemote.clearedAt) { delete localAuth[k]; changed = true; }
      });
    }
    Object.keys(remoteAuth).forEach(function (k) {
      var r = remoteAuth[k];
      if (lastRemote.clearedAt && Math.max(r.avatarUpdatedAt, r.metaUpdatedAt) < lastRemote.clearedAt) return;
      var o = localAuth[k];
      if (!o || typeof o !== 'object') {
        o = localAuth[k] = { group: '', shift: '', role: '', avatarSrc: '', avatarIdx: 0, avatarId: '', avatarName: '', avatarCustom: false, avatarUpdatedAt: 0, metaUpdatedAt: 0 };
      }
      if (r.avatarValid && r.avatarUpdatedAt > ts(o.avatarUpdatedAt)) {
        o.avatarSrc = r.avatarSrc; o.avatarIdx = r.avatarIdx; o.avatarId = r.avatarId; o.avatarName = r.avatarName;
        o.avatarCustom = r.avatarCustom; o.avatarUpdatedAt = r.avatarUpdatedAt;
        changed = true;
      }
      if (r.metaUpdatedAt > 0 && r.metaUpdatedAt > ts(o.metaUpdatedAt)) {
        o.group = r.group; o.shift = r.shift; o.role = r.role || ''; o.metaUpdatedAt = r.metaUpdatedAt;
        changed = true;
      }
    });
    var needAuthPush = false;
    Object.keys(localAuth).forEach(function (k) {
      var o = localAuth[k];
      if (!o || typeof o !== 'object') return;
      var r = remoteAuth[k];
      var lAv = ts(o.avatarUpdatedAt), lMeta = ts(o.metaUpdatedAt);
      var rAv = r ? r.avatarUpdatedAt : 0, rMeta = r ? r.metaUpdatedAt : 0;
      if ((lAv > rAv && !!safeAvatar(o.avatarSrc)) || (lMeta > 0 && lMeta > rMeta)) { pendingAuthKeys[k] = true; needAuthPush = true; }
    });
    if (needAuthPush) schedulePush();

    if (changed) {
      if (writeRoster(roster)) notifyOwn();
    }
    if (needPush.length) {
      needPush.forEach(function (id) { pendingIds[id] = true; });
      schedulePush();
    }
    if (needSupPush) schedulePush();
  }

  /* ── 연결(subscribe) ──────────────────────────────────────────────────────── */
  function detach() {
    if (ref) { try { if (cb) ref.off('value', cb); else ref.off(); } catch (_) {} }
    ref = null; cb = null; errCb = null; attached = false;
  }
  function attach() {
    if (attached) return true;
    if (!authReady()) return false;
    var db = dbHandle(); if (!db) return false;
    try {
      var r = db.ref(PATH);
      var c = function (snap) { try { applyRemote(snap && snap.val ? snap.val() : null); } catch (_) {} };
      var e = function (err) {
        attached = false; ref = null; cb = null;
        warnOnce('listen', '편성·초상화 구독이 끊겼습니다 — 로그인·연결되면 다시 붙입니다.', err);
        scheduleRetry();
      };
      r.on('value', c, e);
      ref = r; cb = c; errCb = e; attached = true; retryTries = 0;
      return true;
    } catch (_) { return false; }
  }
  function scheduleRetry() {
    if (retryTimer) return;
    if (retryTries >= RETRY_MAX) return;
    retryTries++;
    var delay = retryTries <= 4 ? 800 : 5000;
    retryTimer = setTimeout(function () {
      retryTimer = null;
      try { ensureAttached(); } catch (_) {}
    }, delay);
  }
  function hookAuth() {
    if (authHooked) return;
    var a = fbAuth();
    if (!a || typeof a.onAuthStateChanged !== 'function') return;
    authHooked = true;
    try {
      a.onAuthStateChanged(function (u) {
        var uid = (u && u.uid) ? String(u.uid) : '';
        if (!uid) { authUid = ''; detach(); return; }
        var changed = uid !== authUid;
        authUid = uid; retryTries = 0;
        if (changed) detach();
        if (ensureAttached() && changed) {
          /* 다른 계정으로 다시 붙었으면 서버 스냅샷을 다시 병합 */
          hasSnapshot = false;
        }
      });
    } catch (_) {}
  }
  function ensureAttached() {
    hookAuth();
    if (attached) return true;
    if (!authReady()) return false;
    if (attach()) return true;
    scheduleRetry();
    return false;
  }

  /* ── 로컬 변경 → 원격 쓰기 ────────────────────────────────────────────────── */
  function localPayload(w) {
    var id = safeId(w && w.id);
    if (!id) return null;
    var sh = String(w.shift == null ? '' : w.shift);
    return {
      id: id,
      name: safeText(w.name, 40),
      role: safeText(w.role, 60),
      group: (w.group === 'fixed' || w.group === 'prod' || w.group === 'pack') ? w.group : '',
      shift: /^[0-4]$/.test(sh) ? sh : '',
      avatarIdx: num(w.avatarIdx),
      avatarId: safeText(w.avatarId, 64),
      avatarName: safeText(w.avatarName, 64),
      avatarCustom: !!w.avatarCustom,
      avatarSrc: safeAvatar(w.avatarSrc),
      avatarUpdatedAt: ts(w.avatarUpdatedAt),
      metaUpdatedAt: ts(w.metaUpdatedAt)
    };
  }
  function pushOne(db, pay) {
    var r = lastRemote.workers[pay.id] || null;
    var rAv = r ? r.avatarUpdatedAt : 0, rMeta = r ? r.metaUpdatedAt : 0;
    /* 삭제 tombstone 이 더 최신이면 삭제된 근무자를 다시 올리지 않는다 */
    var delT = ts((lastRemote.deletedWorkers || {})[pay.id]);
    if (delT > 0 && delT >= Math.max(pay.avatarUpdatedAt, pay.metaUpdatedAt)) return;
    var needAv = !!pay.avatarSrc && pay.avatarUpdatedAt > rAv;
    var needMeta = !!pay.group && pay.metaUpdatedAt > rMeta;
    if (!needAv && !needMeta) return;
    function go(avatarSrc) {
      var fields = {}, any = false;
      if (needAv && avatarSrc) {
        fields.avatarSrc = avatarSrc;
        fields.avatarIdx = pay.avatarIdx;
        fields.avatarId = pay.avatarId;
        fields.avatarName = pay.avatarName;
        fields.avatarCustom = pay.avatarCustom;
        fields.avatarUpdatedAt = pay.avatarUpdatedAt;
        any = true;
      }
      if (needMeta) {
        fields.name = pay.name;
        fields.role = pay.role;
        fields.group = pay.group;
        fields.shift = pay.shift;
        fields.metaUpdatedAt = pay.metaUpdatedAt;
        any = true;
      }
      if (!any) return;
      fields.id = pay.id;
      try {
        var p = db.ref(PATH + '/workers/' + pay.id).update(fields);
        if (p && typeof p.then === 'function') {
          p.then(function () {
            /* 내 쓰기 에코가 오기 전에 같은 값을 또 쓰지 않도록 낙관 반영 */
            var cur = lastRemote.workers[pay.id] || { id: pay.id, avatarUpdatedAt: 0, metaUpdatedAt: 0 };
            if (fields.avatarUpdatedAt && fields.avatarUpdatedAt > (cur.avatarUpdatedAt || 0)) {
              cur.avatarUpdatedAt = fields.avatarUpdatedAt; cur.avatarSrc = fields.avatarSrc; cur.avatarValid = true;
            }
            if (fields.metaUpdatedAt && fields.metaUpdatedAt > (cur.metaUpdatedAt || 0)) {
              cur.metaUpdatedAt = fields.metaUpdatedAt; cur.metaValid = true;
              cur.name = fields.name; cur.role = fields.role; cur.group = fields.group; cur.shift = fields.shift;
            }
            lastRemote.workers[pay.id] = cur;
          }, function (err) { warnOnce('push', '초상화·편성을 DB에 올리지 못했습니다.', err); });
        }
      } catch (err) { warnOnce('push2', '초상화·편성을 DB에 올리지 못했습니다.', err); }
    }
    if (needAv && !isCompactAvatar(pay.avatarSrc)) {
      compactAvatar(pay.avatarSrc).then(function (out) {
        go(out || '');
      });
    } else {
      go(pay.avatarSrc);
    }
  }
  function flushPush() {
    pushTimer = null;
    if (!hasSnapshot || !attached || !authReady()) {
      /* 스냅샷·연결 전 — 첫 스냅샷(applyRemote)이 로컬 최신 근무자를 다시 큐에 올린다 */
      return;
    }
    var roster = readRoster();
    if (!roster) { pendingIds = {}; pendingAll = false; pendingSupIds = {}; pendingSupAll = false; pendingAuthKeys = {}; pendingAuthAll = false; pendingDeletes = {}; return; }
    var want = pendingAll ? null : pendingIds;
    pendingIds = {}; pendingAll = false;
    var wantSup = pendingSupAll ? null : pendingSupIds;
    pendingSupIds = {}; pendingSupAll = false;
    var wantAuth = pendingAuthAll ? null : pendingAuthKeys;
    pendingAuthKeys = {}; pendingAuthAll = false;
    var wantDel = pendingDeletes;
    pendingDeletes = {};
    var db = dbHandle(); if (!db) return;
    Object.keys(wantDel).forEach(function (id) {
      var delTs = ts(wantDel[id]);
      if (!delTs || delTs <= ts((lastRemote.deletedWorkers || {})[id])) return;
      try {
        var fields = {};
        fields['deletedWorkers/' + id] = delTs;
        fields['workers/' + id] = null;
        var pd = db.ref(PATH).update(fields);
        if (pd && typeof pd.then === 'function') {
          pd.then(function () {
            if (!lastRemote.deletedWorkers) lastRemote.deletedWorkers = {};
            lastRemote.deletedWorkers[id] = Math.max(ts(lastRemote.deletedWorkers[id]), delTs);
            delete lastRemote.workers[id];
          }, function (err) { warnOnce('delPush', '근무자 삭제를 DB에 반영하지 못했습니다.', err); });
        }
      } catch (err) { warnOnce('delPush2', '근무자 삭제를 DB에 반영하지 못했습니다.', err); }
    });
    roster.workers.forEach(function (w) {
      if (!w || typeof w !== 'object') return;
      var id = safeId(w.id);
      if (!id) return;
      if (want && !want[id]) return;
      var pay = localPayload(w);
      if (pay) pushOne(db, pay);
    });
    (Array.isArray(roster.supervisors) ? roster.supervisors : []).forEach(function (s) {
      if (!s || typeof s !== 'object') return;
      var id = safeId(s.id);
      if (!id) return;
      if (wantSup && !wantSup[id]) return;
      var pay = supervisorPayload(s);
      if (pay) pushOneSup(db, pay);
    });
    var authMap = (roster.authOverrides && typeof roster.authOverrides === 'object') ? roster.authOverrides : {};
    Object.keys(authMap).forEach(function (k) {
      if (wantAuth && !wantAuth[k]) return;
      var payA = authOverridePayload(k, authMap[k]);
      if (payA) pushOneAuth(db, payA);
    });
  }
  function schedulePush() {
    if (pushTimer) clearTimeout(pushTimer);
    pushTimer = setTimeout(function () { try { flushPush(); } catch (_) {} }, 300);
  }
  function pushWorkers(list) {
    if (!list || typeof list.length !== 'number') return;
    var any = false;
    for (var i = 0; i < list.length; i++) {
      var id = safeId(list[i] && list[i].id);
      if (id) { pendingIds[id] = true; any = true; }
    }
    if (any) schedulePush();
  }
  function pushSupervisors(list) {
    if (!list || typeof list.length !== 'number') return;
    var any = false;
    for (var i = 0; i < list.length; i++) {
      var id = safeId(list[i] && list[i].id);
      if (id) { pendingSupIds[id] = true; any = true; }
    }
    if (any) schedulePush();
  }
  function pushAuthWorkers(keys) {
    if (!keys || typeof keys.length !== 'number') return;
    var any = false;
    for (var i = 0; i < keys.length; i++) {
      var k = safeId(keys[i]);
      if (k) { pendingAuthKeys[k] = true; any = true; }
    }
    if (any) schedulePush();
  }
  function pushAll() { pendingAll = true; pendingSupAll = true; pendingAuthAll = true; schedulePush(); }
  /* 2027-01-01 삭제 tombstone 올리기 — 로컬 deletedWorkers{id: ts} 중 원격보다 최신인 것만 큐에 넣는다 */
  function pushDeletes(map) {
    if (!map || typeof map !== 'object') return;
    var any = false;
    Object.keys(map).forEach(function (k) {
      var id = safeId(k);
      var t = ts(map[k]);
      if (!id || !t) return;
      if (t > ts((lastRemote.deletedWorkers || {})[id])) { pendingDeletes[id] = t; any = true; }
    });
    if (any) schedulePush();
  }
  /* '초기화'가 기본 근무자를 다시 보이게 할 때 — 원격 삭제 tombstone 을 모두 지운다 */
  function clearDeletions() {
    pendingDeletes = {};
    if (!authReady()) return Promise.resolve(false);
    var db = dbHandle(); if (!db) return Promise.resolve(false);
    try {
      var p = db.ref(PATH + '/deletedWorkers').remove();
      return Promise.resolve(p).then(function () {
        lastRemote.deletedWorkers = {};
        return true;
      }, function () { return false; });
    } catch (_) { return Promise.resolve(false); }
  }
  function clearRemote() {
    if (!authReady()) return Promise.resolve(false);
    var db = dbHandle(); if (!db) return Promise.resolve(false);
    var now = Date.now();
    pendingDeletes = {};
    try {
      var p = db.ref(PATH).set({ clearedAt: now });
      return Promise.resolve(p).then(function () {
        lastRemote = { workers: {}, supervisors: {}, authWorkers: {}, deletedWorkers: {}, clearedAt: now };
        return true;
      }, function () { return false; });
    } catch (_) { return Promise.resolve(false); }
  }
  function pushOneSup(db, pay) {
    var r = (lastRemote.supervisors || {})[pay.id] || null;
    var rAv = r ? r.avatarUpdatedAt : 0, rMeta = r ? r.metaUpdatedAt : 0;
    var needAv = pay.avatarUpdatedAt > rAv && (!!pay.avatarSrc || !!pay.avatarId);
    var needMeta = !!pay.name && pay.metaUpdatedAt > rMeta;
    if (!needAv && !needMeta) return;
    var fields = { id: pay.id };
    if (needAv) {
      fields.avatarSrc = pay.avatarSrc; fields.avatarIdx = pay.avatarIdx;
      fields.avatarId = pay.avatarId; fields.avatarName = pay.avatarName;
      fields.avatarCustom = pay.avatarCustom; fields.avatarUpdatedAt = pay.avatarUpdatedAt;
    }
    if (needMeta) { fields.name = pay.name; fields.metaUpdatedAt = pay.metaUpdatedAt; }
    try {
      var p = db.ref(PATH + '/supervisors/' + pay.id).update(fields);
      if (p && typeof p.then === 'function') {
        p.then(function () {
          var cur = (lastRemote.supervisors || {})[pay.id] || { id: pay.id, avatarUpdatedAt: 0, metaUpdatedAt: 0 };
          if (fields.avatarUpdatedAt && fields.avatarUpdatedAt > (cur.avatarUpdatedAt || 0)) {
            cur.avatarUpdatedAt = fields.avatarUpdatedAt; cur.avatarSrc = fields.avatarSrc; cur.avatarValid = true;
          }
          if (fields.metaUpdatedAt && fields.metaUpdatedAt > (cur.metaUpdatedAt || 0)) {
            cur.metaUpdatedAt = fields.metaUpdatedAt; cur.metaValid = true;
          }
          lastRemote.supervisors[pay.id] = cur;
        }, function (err) { warnOnce('pushSup', '근무조 리더 정보를 DB에 올리지 못했습니다.', err); });
      }
    } catch (err) { warnOnce('pushSup2', '근무조 리더 정보를 DB에 올리지 못했습니다.', err); }
  }
  function recheck() {
    if (!hasSnapshot) return;
    try { applyRemote(lastRaw); } catch (_) {}
  }

  window.JISU_ROSTER_SYNC = {
    path: PATH, storageKey: STORAGE_KEY, maxAvatarChars: MAX_AVATAR_CHARS, maxAvatarPx: MAX_AVATAR_PX,
    compactAvatar: compactAvatar,
    pushWorkers: pushWorkers, pushSupervisors: pushSupervisors, pushAuthWorkers: pushAuthWorkers, pushAll: pushAll, clearRemote: clearRemote,
    pushDeletes: pushDeletes, clearDeletions: clearDeletions,
    recheck: recheck, ensure: ensureAttached,
    state: function () {
      return { attached: attached, auth: authReady(), hasSnapshot: hasSnapshot,
        remoteWorkers: Object.keys(lastRemote.workers).length,
        remoteAuthWorkers: Object.keys(lastRemote.authWorkers || {}).length,
        remoteDeleted: Object.keys(lastRemote.deletedWorkers || {}).length,
        clearedAt: lastRemote.clearedAt };
    }
  };

  function boot() { hookAuth(); ensureAttached(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
  setTimeout(boot, 600);
  setTimeout(function () { retryTries = 0; ensureAttached(); }, 2500);
})();
