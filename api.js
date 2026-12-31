// SnapTrack PWA <-> Google Apps Script bridge.
// The ONE place to change the backend: your published Apps Script web app URL (ends in /exec).
const SNAPTRACK_API_URL = 'https://script.google.com/macros/s/AKfycbwUrsAOhB_kkAYhq5xw7WC96HYAopfk9hPPysbzAjfQW54EMBIICbcw0JnOr7N6SS-s/exec';

// Replaces google.script.run with fetch calls, keeping the same call style:
//   google.script.run.withSuccessHandler(fn).withFailureHandler(fn).saveExpense(expense)
// Reads go out as GET ?api=<name>; writes as POST with a text/plain JSON body (no CORS preflight).
(function (root) {
  const READ_ACTIONS = ['getData', 'getGrokitoInsights', 'getTaxonomy', 'getBudgets', 'getAskHistory'];

  function callApi(name, args, opts) {
    opts = opts || {};
    const url = opts.url || SNAPTRACK_API_URL;
    const doFetch = opts.fetch || (typeof root.fetch === 'function' ? root.fetch.bind(root) : null);
    if (!doFetch) return Promise.reject(new Error('fetch is not available'));
    const req = READ_ACTIONS.indexOf(name) >= 0
      ? doFetch(url + (url.indexOf('?') >= 0 ? '&' : '?') + 'api=' + encodeURIComponent(name),
          { method: 'GET', redirect: 'follow', cache: 'no-store' })
      : doFetch(url, {
          method: 'POST', redirect: 'follow', cache: 'no-store',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({ api: name, args: Array.prototype.slice.call(args || []) })
        });
    return Promise.resolve(req).then(function (res) {
      if (!res || !res.ok) throw new Error('Server error ' + (res ? res.status : '?'));
      return res.text();
    }).then(function (text) {
      let data;
      try { data = JSON.parse(text); } catch (e) { throw new Error('Unexpected reply from server'); }
      if (!data || data.ok !== true) throw new Error((data && data.error) || 'Request failed');
      return data.result;
    });
  }

  function makeRunner(opts) {
    function build(onOk, onErr, userObj) {
      const base = {
        withSuccessHandler: function (fn) { return build(fn, onErr, userObj); },
        withFailureHandler: function (fn) { return build(onOk, fn, userObj); },
        withUserObject: function (o) { return build(onOk, onErr, o); }
      };
      return new Proxy(base, {
        get: function (target, prop) {
          if (prop in target) return target[prop];
          if (typeof prop !== 'string' || prop === 'then') return undefined;
          return function () {
            const args = Array.prototype.slice.call(arguments);
            callApi(prop, args, opts).then(
              function (result) { if (onOk) onOk(result, userObj); },
              function (err) { if (onErr) onErr(err, userObj); else console.error(err); }
            );
          };
        }
      });
    }
    return build(null, null, undefined);
  }

  const api = { SNAPTRACK_API_URL: SNAPTRACK_API_URL, READ_ACTIONS: READ_ACTIONS, callApi: callApi, makeRunner: makeRunner };
  root.SnapTrackApi = api;
  root.google = root.google || {};
  root.google.script = root.google.script || {};
  root.google.script.run = makeRunner();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
