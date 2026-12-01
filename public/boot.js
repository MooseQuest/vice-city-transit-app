// SPDX-License-Identifier: MIT
// Self-repair for the few seconds after a deploy. A server can briefly hand out
// the new page before it has the new script or stylesheet, and answer for the
// missing file with a page instead. The browser (or the service worker) would
// then keep that wrong answer. If the app's script or stylesheet fails to load,
// fetch it again past every cache, then reload once.
(function () {
  var KEY = 'vct-boot-retry';
  addEventListener(
    'error',
    function (e) {
      var el = e.target;
      if (!el || (el.tagName !== 'SCRIPT' && el.tagName !== 'LINK')) return;
      var url = el.src || el.href;
      if (!url || url.indexOf(location.origin + '/assets/') !== 0) return;
      try {
        // at most once a minute, so a real outage cannot cause a reload loop
        if (Date.now() - Number(sessionStorage.getItem(KEY) || 0) < 60000) return;
        sessionStorage.setItem(KEY, String(Date.now()));
      } catch (_) {
        return;
      }
      var clear = window.caches
        ? caches.keys().then(function (names) {
            return Promise.all(names.map(function (n) { return caches.open(n).then(function (c) { return c.delete(url); }); }));
          })
        : Promise.resolve();
      clear
        .then(function () { return fetch(url, { cache: 'reload' }); })
        .catch(function () {})
        .then(function () { setTimeout(function () { location.reload(); }, 1500); });
    },
    true,
  );
})();
