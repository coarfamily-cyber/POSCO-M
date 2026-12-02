// 테스트가 끝난 뒤 닫힌 창에서 남아 있던 타이머·약속이 돌면서 오류를 내는 것을 막는다.
// (실제 브라우저에서는 탭을 닫으면 멈춘다 — jsdom 은 창을 닫아도 예약된 콜백을 부른다)
//  · install(w): beforeParse 에서 타이머를 감싸 두고
//  · stop(w)   : 테스트가 끝날 때 예약된 타이머만 끈다(창은 살려 둔다 — 진행 중이던 읽기가
//                돌아올 때 document 가 없어 터지는 것을 막는다)
//  · closeAll(): 파일의 test.after 에서 한 번에 창을 닫는다
const windows = new Set();
const quietWindow = {
  install(w) {
    windows.add(w);
    w.__jisuClosed = false;
    w.__jisuTimers = new Set();
    const st = w.setTimeout.bind(w), si = w.setInterval.bind(w);
    w.setTimeout = (fn, ms, ...a) => {
      const id = st(() => { w.__jisuTimers.delete(id); if (!w.__jisuClosed) fn(...a); }, ms);
      w.__jisuTimers.add(id);
      return id;
    };
    w.setInterval = (fn, ms, ...a) => {
      const id = si(() => { if (!w.__jisuClosed) fn(...a); }, ms);
      w.__jisuTimers.add(id);
      return id;
    };
  },
  stop(w) {
    if (!w) return;
    try { w.__jisuClosed = true; } catch (_) { }
    try {
      (w.__jisuTimers || new Set()).forEach(id => { try { w.clearTimeout(id); w.clearInterval(id); } catch (_) { } });
      if (w.__jisuTimers) w.__jisuTimers.clear();
    } catch (_) { }
  },
  closeAll() {
    windows.forEach(w => { try { w.close(); } catch (_) { } });
    windows.clear();
  }
};
module.exports = quietWindow;
