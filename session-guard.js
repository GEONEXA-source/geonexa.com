// GeoNEXA — session guard for every signed-in page.
// Sends the person back to the login page when they sign out (in any tab), when the session ends,
// when they press Back after logging out, (the 30-minute inactivity sign-out is switched off; see IDLE_LOGOUT).
(function () {
  var IDLE_LOGOUT = false; // 30-minute inactivity sign-out is OFF. Set to true to turn it back on.
  var IDLE = IDLE_LOGOUT ? 30 * 60 * 1000 : 1e15, WARN = 60 * 1000, KEY = "gx_last_active", sb = null, gone = false, toast = null;
  var ls = { get: function () { try { return +localStorage.getItem(KEY) || 0; } catch (_) { return 0; } }, set: function (v) { try { localStorage.setItem(KEY, String(v)); } catch (_) {} }, del: function () { try { localStorage.removeItem(KEY); } catch (_) {} } };

  function goLogin(reason) {
    if (gone) return; gone = true;
    try { sessionStorage.removeItem("gx_flags"); } catch (_) {}
    location.replace("login.html" + (reason ? "?reason=" + reason : ""));
  }
  async function signOutAndGo(reason) { try { if (sb) await sb.auth.signOut(); } catch (_) {} ls.del(); goLogin(reason); }
  function expired() { if (window.GX_IN_CALL) { ls.set(Date.now()); return false; } var t = ls.get(); return t && Date.now() - t > IDLE; }

  async function verify() {
    if (!sb || gone) return;
    if (expired()) return signOutAndGo("idle");
    try {
      var r = await sb.auth.getSession(); if (r && r.data && !r.data.session) { goLogin("signedout"); return; }
      // 2-step sign-in: a person who turned on the authenticator code must enter it before using the site
      if (r && r.data && r.data.session && sb.auth.mfa && !/admin-mfa\.html$/i.test(location.pathname)) {
        var a = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
        if (a && a.data && a.data.nextLevel === "aal2" && a.data.currentLevel !== "aal2") { gone = true; location.replace("admin-mfa.html?next=" + encodeURIComponent((location.pathname.split("/").pop() || "dashboard.html"))); }
      }
    }
    catch (_) { /* offline: keep the page, check again later */ }
  }

  var last = 0;
  function touch() {
    var n = Date.now(); if (n - last < 15000) return; last = n; ls.set(n); hideWarn();
  }
  function showWarn() {
    if (toast || gone) return;
    toast = document.createElement("div");
    toast.style.cssText = "position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:100001;background:#0f1620;color:#e8edf2;border:1px solid #eab308;border-radius:14px;padding:12px 16px;font:600 13.5px -apple-system,BlinkMacSystemFont,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.5);max-width:92vw;text-align:center;cursor:pointer";
    toast.textContent = "You will be signed out in 1 minute because of inactivity. Tap here to stay signed in.";
    toast.onclick = function () { last = 0; touch(); };
    document.body.appendChild(toast);
  }
  function hideWarn() { if (toast) { toast.remove(); toast = null; } }

  function tick() {
    if (gone) return;
    if (window.GX_IN_CALL) { ls.set(Date.now()); hideWarn(); return; } // a live class counts as activity
    var t = ls.get(), idle = t ? Date.now() - t : 0;
    if (idle > IDLE) return signOutAndGo("idle");
    if (idle > IDLE - WARN) showWarn();
    verify();
  }

  function start() {
    sb = window.supabaseClient;
    if (!sb) return false;
    if (expired()) { signOutAndGo("idle"); return true; }
    last = 0; touch();
    ["pointerdown", "keydown", "touchstart", "wheel", "scroll"].forEach(function (e) { window.addEventListener(e, touch, { passive: true, capture: true }); });
    setInterval(tick, 30000);
    document.addEventListener("visibilitychange", function () { if (!document.hidden) verify(); });
    window.addEventListener("focus", verify);
    window.addEventListener("online", verify);
    // back/forward cache: a private page must never reappear after logging out
    window.addEventListener("pageshow", function (e) {
      if (!e.persisted) return;
      document.documentElement.style.visibility = "hidden";
      verify().then(function () { if (!gone) document.documentElement.style.visibility = ""; });
    });
    try { sb.auth.onAuthStateChange(function (ev) { if (ev === "SIGNED_OUT") { ls.del(); goLogin("signedout"); } }); } catch (_) {}
    verify();
    return true;
  }

  var tries = 0;
  (function wait() { if (start()) return; if (++tries < 80) setTimeout(wait, 100); })();
})();
