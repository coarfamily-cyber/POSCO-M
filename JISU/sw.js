/* jisu-sw 202612161040 — 알림 클릭: ?openPhoto=구역:사진id 는 사진 확대창, ?chiefCall=1 은 비서실장 통화 알림 팝업.
   2026-12-05: icon 미지정(오른쪽 썸네일·회사 마크 중복 없음) 유지 · index.html 이 등록 직후 reg.update() 로 즉시 갱신 */
self.addEventListener('install', () => {
  self.skipWaiting();
});
self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});
/* 앱 아이콘 배지 지우기 (2026-12-08 수뽕 님 지시 [#41889])
   — 푸시에서 setAppBadge 만 하고 지우는 곳이 없어 홈 화면 아이콘에 '1' 이 계속 떠 있었다.
   알림을 눌렀을 때와, 앱 창이 열려 있을 때(index.html 쪽) 둘 다에서 지운다. */
function clearAppBadgeSafe(){
  try{
    if (typeof navigator !== 'undefined' && navigator && typeof navigator.clearAppBadge === 'function') {
      return Promise.resolve(navigator.clearAppBadge()).catch(function(){});
    }
  }catch(_){}
  return Promise.resolve();
}
/* 2027-01-02 P1-7 — 메인 대시보드 탭(/POSCO-M/JISU/ · /POSCO-M/JISU/index.html)만 대상으로 한다.
   독립 서브페이지(admin.html·signup.html·admin-kpi-kakao.html·shift-manager.html·warehouse-3d.html) 탭을
   대시보드로 가로채 알림 팝업·이동을 시키지 않는다. */
function isJisuDashboardPath(pathname) {
  try {
    var p = String(pathname || '');
    if (p.indexOf('/POSCO-M/JISU/') !== 0) return false;
    var rest = p.slice('/POSCO-M/JISU/'.length);
    return rest === '' || rest === 'index.html';
  } catch (_) { return false; }
}
/* 열려 있는 관리자 창에 바로 알린다 — 새로고침 없이 통화 알림 팝업이 뜨게 (2026-12-05) */
function tellAdminClients(message) {
  return self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        try {
          if (!client.url.includes('/POSCO-M/JISU/')) continue;
          var cu = new URL(client.url);
          if (cu.origin !== self.location.origin) continue;              /* 다른 출처 주소를 쓰는 창은 건너뛴다 (2026-12-17) */
          if (!isJisuDashboardPath(cu.pathname)) continue;               /* 2027-01-02 P1-7 — 메인 대시보드 탭만 (서브페이지 탭 제외) */
          if (cu.searchParams.get('zone')) continue;   /* 작업자 구역 창에는 띄우지 않는다 */
          client.postMessage(message);
        } catch (_) {}
      }
    });
  }
  self.addEventListener('push', (event) => {
    let payload = { title: '지수 통합 관제 알림', body: '새로운 작업지시 또는 공지사항이 도착했습니다.', url: '/POSCO-M/JISU/' };
    try {
      if (event.data) {
        const parsed = event.data.json();
        payload = Object.assign(payload, parsed);
      }
    } catch (e) {
      if (event.data) payload.body = event.data.text();
    }
    const isChiefCall = payload.tag === 'jisu-chief-call' || !!payload.chiefCall;
    event.waitUntil(
      Promise.all([
        self.registration.showNotification(payload.title, {
          body: payload.body,
          /* icon 은 넣지 않는다 — 안드로이드가 왼쪽 앱 마크(HS)와 오른쪽 썸네일(HS)에 같은 회사 마크를
             두 번 그리던 문제(2026-12-05 수뽕 님 지시). badge(상태줄 작은 마크)만 남긴다.
             2026-12-12: 앱 아이콘이 네이비 판 위 HS 로 바뀌어, 상태줄에는 판 없이 HS 실루엣만 흰색으로
             그리는 badge-hs.png 를 쓴다(아이콘을 그대로 쓰면 상태줄에 네이비 사각형이 찍힌다). */
          badge: './badge-hs.png?v=202612161040',
          vibrate: [150, 70, 150, 70, 260],
          data: { url: payload.url || '/POSCO-M/JISU/' },
          tag: payload.tag || 'jisu-work-alert',
          renotify: true
        }),
        (typeof navigator !== 'undefined' && typeof navigator.setAppBadge === 'function')
          ? navigator.setAppBadge(typeof payload.badge === 'number' && payload.badge > 0 ? payload.badge : 1).catch(() => {})
          : Promise.resolve(),
        isChiefCall ? tellAdminClients({ type: 'JISU_CHIEF_CALL', url: payload.url || '/POSCO-M/JISU/' }) : Promise.resolve()
      ])
    );
  });
  /* 사진 알림을 눌렀을 때: 이미 열린 관리자 창에 'JISU_OPEN_PHOTO' 를 보내 사진을 바로 띄운다.
     창이 그 메시지를 못 받으면(예전 화면) 그 창을 사진 주소로 이동시킨다. */
  function openPhotoInClient(client, targetUrl, openPhoto) {
    /* 사진 알림이 아니면 예전처럼 창만 앞으로 가져온다.
       2026-12-17 보완 — 지금 창이 다른 화면(예: ?zone= 구역 창·옛 주소)이면 앞으로 가져오는 것만으로는
       알림이 가리키는 화면이 보이지 않으므로, pathname+search 가 다를 때만 그 주소로 이동시킨다. */
    if (!openPhoto) {
      var goTarget = function(){
        var samePage = false;
        try {
          var cu = new URL(client.url), tu = new URL(targetUrl);
          samePage = (cu.pathname + cu.search) === (tu.pathname + tu.search);
        } catch (_) { samePage = false; }
        if (samePage || !client.navigate) return Promise.resolve(true);
        return Promise.resolve(client.navigate(targetUrl)).then(function(){ return true; }).catch(function(){ return true; });
      };
      return ('focus' in client) ? Promise.resolve(client.focus()).then(goTarget, goTarget) : goTarget();
    }
    return new Promise((resolve) => {
      let acked = false;
      try {
        const ch = new MessageChannel();
        ch.port1.onmessage = () => { acked = true; };
        client.postMessage({ type: 'JISU_OPEN_PHOTO', openPhoto: openPhoto, url: targetUrl }, [ch.port2]);
      } catch (_) {}
      const focus = ('focus' in client) ? Promise.resolve(client.focus()).catch(() => {}) : Promise.resolve();
      focus.then(() => {
        setTimeout(() => {
          if (acked) return resolve(true);
          if (client.navigate) {
            client.navigate(targetUrl).then(() => resolve(true)).catch(() => resolve(true));
          } else {
            resolve(true);
          }
        }, 900);
      });
    });
  }
  /* 통화 알림을 눌렀을 때: 열린 관리자 창에 'JISU_CHIEF_CALL' 을 보내 팝업을 띄우고 창을 앞으로.
     못 받으면(예전 화면) ?chiefCall=1 주소로 그 창을 이동시킨다. */
  function chiefCallInClient(client, targetUrl) {
    return new Promise((resolve) => {
      let acked = false;
      try {
        const ch = new MessageChannel();
        ch.port1.onmessage = () => { acked = true; };
        client.postMessage({ type: 'JISU_CHIEF_CALL', url: targetUrl }, [ch.port2]);
      } catch (_) {}
      const focus = ('focus' in client) ? Promise.resolve(client.focus()).catch(() => {}) : Promise.resolve();
      focus.then(() => {
        setTimeout(() => {
          if (acked) return resolve(true);
          if (client.navigate) {
            client.navigate(targetUrl).then(() => resolve(true)).catch(() => resolve(true));
          } else {
            resolve(true);
          }
        }, 900);
      });
    });
  }
  self.addEventListener('notificationclick', (event) => {
    event.notification.close();
    /* 알림을 눌러 들어오면 홈 화면 배지를 즉시 지운다 (2026-12-08) */
    const rawUrl = (event.notification.data && event.notification.data.url) || '/POSCO-M/JISU/';
    const HOME = new URL('/POSCO-M/JISU/', self.location.origin).href;
    let targetUrl = HOME;
    /* 알림 data.url 이 깨져 있어도 클릭이 실패하지 않게 — 파싱 실패·다른 사이트는 기본 페이지로 */
    try {
      const u = new URL(String(rawUrl), self.location.origin);
      targetUrl = (u.origin === self.location.origin) ? u.href : HOME;
    } catch (_) { targetUrl = HOME; }
    const target = new URL(targetUrl);
    const targetZone = target.searchParams.get('zone');
    const openPhoto = target.searchParams.get('openPhoto') || '';
    const chiefCall = target.searchParams.get('chiefCall') === '1';
    event.waitUntil(
      Promise.all([
        clearAppBadgeSafe(),
        self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
        for (const client of clients) {
          if (!client.url.includes('/POSCO-M/JISU/') || !('focus' in client)) continue;
          let cu = null;
          try { cu = new URL(client.url); } catch (_) { continue; }
          if (cu.origin !== self.location.origin) continue;              /* 다른 출처 주소를 쓰는 창은 건너뛴다 (2026-12-17) */
          /* 2027-01-02 P1-7 — 관리자·가입·KPI카카오·편성관리·창고3D 같은 서브페이지 탭은 대시보드 창이 아니다 */
          if (!isJisuDashboardPath(cu.pathname)) continue;
          const cz = cu.searchParams.get('zone');
          /* 통화 알림은 관리자 화면(?zone= 없는 창)에서만 연다. 구역 작업자 창에는 띄우지 않는다. */
          if (chiefCall && !cz) return chiefCallInClient(client, targetUrl);
          /* 사진 알림은 관리자 화면(?zone= 없는 창)에서만 연다. 구역 작업자 창에는 띄우지 않는다. */
          if (openPhoto ? !cz : (targetZone ? cz === targetZone : !cz)) {
            return openPhotoInClient(client, targetUrl, openPhoto);
          }
        }
        if (self.clients.openWindow) return self.clients.openWindow(targetUrl);
      })
    ])
  );
});
/* 테스트·검증용 (ServiceWorker 전역에는 영향 없음) */
if (typeof self !== 'undefined') { self.__jisuIsDashboardPath = isJisuDashboardPath; }
