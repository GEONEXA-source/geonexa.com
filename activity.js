// GeoNEXA AI — tells the admin Live Monitor what is happening (sign-ins, sign-ups, page views, suspicious input).
// It never sends passwords, emails or message text: accounts are shown as a short one-way code.
(function () {
  var sb = null, sent = {};
  function hash(s) {
    s = String(s || "").trim().toLowerCase(); if (!s) return Promise.resolve("");
    try { return crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)).then(function (b) { return Array.prototype.map.call(new Uint8Array(b).slice(0, 5), function (x) { return ("0" + x.toString(16)).slice(-2); }).join(""); }); }
    catch (_) { return Promise.resolve(""); }
  }
  function report(kind, ref) {
    try { if (sb) sb.rpc("gx_report", { p_kind: kind, p_ref: ref == null ? null : String(ref).slice(0, 80) }).then(function () {}, function () {}); } catch (_) {}
  }
  window.GX_REPORT = report;

  function wrap(name, fn) {
    var a = sb.auth; if (!a || typeof a[name] !== "function" || a[name].__gx) return;
    var orig = a[name].bind(a);
    a[name] = function (args) {
      var p = orig.apply(null, arguments);
      Promise.resolve(p).then(function (res) { fn(args, res); }, function () {});
      return p;
    };
    a[name].__gx = true;
  }
  function install() {
    wrap("signInWithPassword", function (args, res) {
      hash(args && args.email).then(function (h) { report(res && res.error ? "login_failed" : "login_ok", h); });
    });
    wrap("signUp", function (args, res) { if (res && !res.error) hash(args && args.email).then(function (h) { report("signup", h); }); });
    wrap("signInWithOtp", function (args, res) { hash(args && args.email).then(function (h) { report("otp_requested", h); }); });
    wrap("resetPasswordForEmail", function (email) { hash(email).then(function (h) { report("password_reset", h); }); });
    wrap("signOut", function () { report("logout"); });
  }

  // form entries that look like attack code are reported (the site never runs them: all output is escaped)
  var BAD = /<\s*script|<\s*iframe|javascript\s*:|on(error|load|click)\s*=|<\s*img[^>]+src\s*=|union\s+select|;\s*drop\s+table/i;
  document.addEventListener("change", function (e) {
    var t = e.target; if (!t || !/^(INPUT|TEXTAREA)$/.test(t.tagName) || t.type === "password") return;
    if (BAD.test(String(t.value || ""))) report("xss_blocked", (t.name || t.id || "field") + "@" + location.pathname);
  }, true);

  var tries = 0;
  (function wait() {
    sb = window.supabaseClient;
    if (!sb) { if (++tries < 80) setTimeout(wait, 100); return; }
    install();
    sb.auth.getSession().then(function (r) { if (r && r.data && r.data.session) report("page_view", location.pathname.replace(/^\//, "")); }, function () {});
  })();
})();
