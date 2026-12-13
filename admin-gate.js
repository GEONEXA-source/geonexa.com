// GeoNEXA — admin pages stay hidden until the server confirms the visitor is an admin.
// (The real protection is in the database; this stops the page from showing to anyone else.)
(function () {
  var st = document.createElement("style"); st.id = "gxAdminHide"; st.textContent = "html{visibility:hidden!important}";
  (document.head || document.documentElement).appendChild(st);
  function msg(t, link) {
    var d = document.createElement("div");
    d.style.cssText = "visibility:visible;position:fixed;inset:0;display:flex;flex-direction:column;gap:12px;align-items:center;justify-content:center;background:#080d13;color:#e8edf2;font:16px -apple-system,BlinkMacSystemFont,sans-serif;text-align:center;padding:24px;z-index:2147483647";
    d.innerHTML = "<div>" + t + "</div>" + (link ? "<a href='dashboard.html' style='color:#14b8a6;font-weight:700'>Back to dashboard</a>" : "");
    document.documentElement.appendChild(d);
  }
  function show() { var s = document.getElementById("gxAdminHide"); if (s) s.remove(); }
  async function run() {
    try {
      var t = 0; while (!window.supabaseClient && t++ < 60) await new Promise(function (r) { setTimeout(r, 100); });
      var sb = window.supabaseClient; if (!sb) throw new Error("no client");
      var s = await sb.auth.getSession();
      if (!s.data.session) { location.replace("login.html"); return; }
      var need = window.GX_NEED;
      var a = need ? await sb.rpc("gx_can", { p: need }) : await sb.rpc("gx_is_admin");
      // the permission function only exists after supabase/staff-access.sql was run: until then, fall back to the plain admin check
      if (need && a.error) a = await sb.rpc("gx_is_admin");
      if (a.error) throw a.error;
      if (a.data === true) show();
      else {
        // an admin who only needs to type their security code goes to the code page, anyone else to the dashboard
        var m = await sb.rpc("gx_admin_pending_mfa");
        if (m && m.data === true) location.replace("admin-mfa.html?next=" + encodeURIComponent((location.pathname.split("/").pop() || "admin-panel.html")));
        else location.replace("dashboard.html");
      }
    } catch (e) { msg("Couldn't confirm admin access. Check your connection and refresh.", true); }
  }
  window.addEventListener("load", run);
})();
