// SnapTrack PWA extras: service worker, "Pull down to update" hint + pull-to-refresh hook, Android "Install app" button, iOS "Add to Home Screen" hint.
(function () {
  const UPDATE_CHECK_MS = 60 * 1000;   // check for a new version at most once a minute
  const DATA_REFRESH_MS = 60 * 1000;   // refresh expenses when coming back after a minute or more away
  const RELOAD_KEY = 'snaptrack.updateReloaded';
  const FRESH_LOAD_MS = 3000;          // a worker that finishes installing this soon after load counts as "found on load"
  const LOOP_GUARD_MS = 60 * 1000;     // never auto-apply twice within a minute (prevents reload loops)

  // Only the GitHub Pages app has a service worker; never run this inside the Apps Script page.
  function isAppsScript() {
    try {
      const h = (window.location && window.location.hostname) || '';
      if (/(^|\.)script\.google\.com$|(^|\.)googleusercontent\.com$/.test(h)) return true;
      return window.self !== window.top && !window.SnapTrackApi;
    } catch (e) { return true; }   // cross-origin frame we can't inspect: assume Apps Script
  }

  function setupUpdates() {
    if (!('serviceWorker' in navigator) || isAppsScript()) return;
    const sw = navigator.serviceWorker;
    let reg = null;
    let hadController = !!sw.controller;   // false on the very first visit
    let updateRequested = false;           // an update was applied (auto on a fresh load, or by tapping the hint)
    let reloading = false;
    let lastCheck = 0;
    let hiddenAt = document.visibilityState === 'hidden' ? Date.now() : 0;
    let dataLoading = false;
    const loadedAt = Date.now();

    // Small, non-blocking hint pill near the top, shown when an update is found mid-session. Pull down (native refresh) or tap it to apply.
    function showUpdateHint(worker) {
      if (!hadController || !worker) return;          // never during the first install
      let bar = document.getElementById('updateHint');
      if (!bar) {
        const style = document.createElement('style');
        style.textContent =
          '.update-hint{position:fixed;left:50%;z-index:64;top:calc(10px + env(safe-area-inset-top));transform:translateX(-50%);' +
          'border:2px solid #f3e4ee;border-radius:999px;padding:6px 14px;font:inherit;font-size:13px;font-weight:800;' +
          'color:#3b2f4a;cursor:pointer;white-space:nowrap;background:linear-gradient(135deg,#ffe3ef,#efe8ff 55%,#e3f9ef);' +
          'box-shadow:0 6px 18px rgba(120,80,160,.2);animation:updateHintIn .35s ease}' +
          '.update-hint:active{transform:translateX(-50%) scale(.97)}' +
          '@keyframes updateHintIn{from{transform:translateX(-50%) translateY(-150%);opacity:0}to{transform:translateX(-50%);opacity:1}}';
        document.head.appendChild(style);
        bar = document.createElement('button');
        bar.type = 'button';
        bar.id = 'updateHint';
        bar.className = 'update-hint';
        bar.setAttribute('role', 'status');
        bar.textContent = 'Pull down to update ✨';
        document.body.appendChild(bar);
      }
      bar.hidden = false;
      bar.onclick = function () { applyUpdate(worker, bar); };
    }

    function applyUpdate(worker, el) {
      const w = (reg && reg.waiting) || worker;
      if (!w) return false;
      updateRequested = true;
      if (el) { el.disabled = true; el.textContent = 'Updating… 🐷'; }
      w.postMessage({ type: 'SKIP_WAITING' });
      return true;
    }

    // A plain (native pull-down) reload does not activate a waiting worker, so on a fresh load we apply it ourselves.
    // Fresh loads are safe moments: nothing is being typed yet.
    function autoApplyOnFreshLoad(worker) {
      if (!hadController || updateRequested) return false;   // never during the first install
      const w = (reg && reg.waiting) || worker;
      if (!w) return false;
      let last = 0;
      try { last = Number(sessionStorage.getItem(RELOAD_KEY)) || 0; } catch (e) {}
      if (last && Date.now() - last < LOOP_GUARD_MS) { showUpdateHint(w); return false; }   // loop guard: offer the hint instead
      try { sessionStorage.setItem(RELOAD_KEY, String(Date.now())); } catch (e) {}
      return applyUpdate(w, null);
    }

    function isFreshLoad() { return Date.now() - loadedAt < FRESH_LOAD_MS; }

    function watch(worker) {
      if (!worker) return;
      const check = function () {
        if (worker.state !== 'installed') return;
        if (isFreshLoad() && autoApplyOnFreshLoad(worker)) return;   // finished installing right after a (pull-down) reload
        showUpdateHint(worker);
      };
      worker.addEventListener('statechange', check);
      check();
    }

    sw.addEventListener('controllerchange', function () {
      if (!hadController) { hadController = true; return; }   // first install claiming the page
      if (!updateRequested || reloading) return;              // only reload after we applied an update
      reloading = true;
      try { sessionStorage.setItem(RELOAD_KEY, String(Date.now())); } catch (e) {}
      window.location.reload();
    });

    function checkForUpdate(force) {
      if (!reg) return;
      const now = Date.now();
      if (!force && now - lastCheck < UPDATE_CHECK_MS) return;
      lastCheck = now;
      try { Promise.resolve(reg.update()).catch(function () {}); } catch (e) {}
      if (reg.waiting) showUpdateHint(reg.waiting);
    }

    function refreshDataQuietly() {
      if (typeof loadData !== 'function' || dataLoading) return;
      const st = document.getElementById('status');
      if (st && st.textContent === 'Syncing') return;   // a load is already running
      dataLoading = true;
      try { loadData(); } catch (e) {}
      // loadData has no completion callback we can hook; release the guard shortly after.
      setTimeout(function () { dataLoading = false; }, 5000);
    }

    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return; }
      if (document.visibilityState !== 'visible') return;
      checkForUpdate(false);
      if (hiddenAt && Date.now() - hiddenAt >= DATA_REFRESH_MS) refreshDataQuietly();
      hiddenAt = 0;
    });

    window.addEventListener('load', function () {
      navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' }).then(function (r) {
        reg = r;
        if (sw.controller) hadController = true;
        if (reg.waiting && sw.controller && !autoApplyOnFreshLoad(reg.waiting)) showUpdateHint(reg.waiting);
        if (reg.installing) watch(reg.installing);
        reg.addEventListener('updatefound', function () { watch(reg.installing); });
        checkForUpdate(true);
      }).catch(function (err) { console.warn('SW failed', err); });
    });
  }
  setupUpdates();

  const isStandalone = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true;
  const $ = function (id) { return document.getElementById(id); };

  // Android / desktop Chrome: keep the install prompt and show our own button.
  let deferredPrompt = null;
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    deferredPrompt = e;
    const btn = $('installBtn');
    if (btn && !isStandalone) btn.hidden = false;
  });
  document.addEventListener('DOMContentLoaded', function () {
    const btn = $('installBtn');
    if (btn) btn.onclick = function () {
      if (!deferredPrompt) return;
      btn.hidden = true;
      deferredPrompt.prompt();
      deferredPrompt.userChoice.finally(function () { deferredPrompt = null; });
    };

    // iOS Safari: there is no install prompt, so show a one-time hint.
    const ua = navigator.userAgent || '';
    const isIOS = /iphone|ipad|ipod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const isSafari = /safari/i.test(ua) && !/crios|fxios|edgios|opios|gsa\//i.test(ua);
    const KEY = 'snaptrack.iosHintShown';
    let seen = false;
    try { seen = localStorage.getItem(KEY) === '1'; } catch (e) {}
    const hint = $('iosHint');
    if (hint && isIOS && isSafari && !isStandalone && !seen) {
      hint.hidden = false;
      try { localStorage.setItem(KEY, '1'); } catch (e) {}
      $('iosHintClose').onclick = function () { hint.hidden = true; };
    }
  });
  window.addEventListener('appinstalled', function () {
    const btn = $('installBtn'); if (btn) btn.hidden = true;
    deferredPrompt = null;
  });

  // Re-sync when the phone comes back online.
  window.addEventListener('online', function () { if (typeof loadData === 'function') loadData(); });
})();
