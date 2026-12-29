// SnapTrack PWA extras: service worker, Android "Install app" button, iOS "Add to Home Screen" hint.
(function () {
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(function (err) { console.warn('SW failed', err); });
    });
  }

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
