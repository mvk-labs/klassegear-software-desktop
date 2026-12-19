(function () {
  var MAGIC = [0x57, 0x4d, 0x4a, 0x31];
  var KEY = "witmod-app-0x5a";
  var SRC = './app.js?v=1796986689585';

  function fail(msg) {
    var el = document.getElementById('app');
    if (el) el.innerHTML = '<pre style="color:#ff6b6b;padding:24px;font:12px/1.6 monospace">资源加载失败：' + msg + '</pre>';
    if (window.console) console.error('[boot] ' + msg);
  }

  fetch(SRC).then(function (r) {
    if (!r.ok) throw new Error('app.js ' + r.status);
    return r.arrayBuffer();
  }).then(function (ab) {
    var bytes = new Uint8Array(ab);
    for (var i = 0; i < 4; i++) {
      if (bytes[i] !== MAGIC[i]) { fail('app.js 未加密或已损坏'); return; }
    }
    for (var j = 4; j < bytes.length; j++) bytes[j] ^= KEY.charCodeAt((j - 4) % KEY.length);
    var code = new TextDecoder().decode(bytes.subarray(4)) + '\n//# sourceURL=app.js';
    (0, eval)(code);
  }).catch(function (e) { fail(e && e.message ? e.message : String(e)); });
})();
