// GeoNEXA AI — feature switches (admin can turn one function off). Needs config.js (supabaseClient).
(function () {
  // ---- Feature switches: admin can turn one function off without closing the site ----
  var PAGE_KEY = {
    "map-explorer.html": "map", "ai-assistant.html": "ai", "marketplace.html": "marketplace", "notaires.html": "notaires",
    "engineers.html": "engineers", "engineer-panel.html": "engineer_panel", "reports.html": "reports", "alerts.html": "alerts",
    "messages.html": "messages", "qs-tracker.html": "qs", "boq.html": "boq", "community.html": "community"
  };
  function featureGate() {
    var tries = 0;
    (function wait() {
      if (window.supabaseClient && window.supabaseClient.from) return run();
      if (++tries < 60) setTimeout(wait, 100);
    })();
    async function run() {
      try {
        var flags = null, cached = null;
        try { cached = JSON.parse(sessionStorage.getItem("gx_flags") || "null"); } catch (_) {}
        if (cached && Date.now() - cached.t < 30000) flags = cached;
        if (!flags) {
          var r = await window.supabaseClient.from("feature_flags").select("key,label,enabled");
          if (r.error || !r.data) return;
          var s = await window.supabaseClient.auth.getSession(), role = "";
          if (s.data && s.data.session) {
            var p = await window.supabaseClient.from("profiles").select("role,user_type").eq("id", s.data.session.user.id).single();
            role = String((p.data && (p.data.role || p.data.user_type)) || "").toLowerCase();
          }
          flags = { t: Date.now(), role: role, list: r.data };
          try { sessionStorage.setItem("gx_flags", JSON.stringify(flags)); } catch (_) {}
        }
        var isAdmin = flags.role === "admin", off = {};
        flags.list.forEach(function (f) { if (!f.enabled) off[f.key] = f.label; });
        if (!isAdmin) {
          Object.keys(PAGE_KEY).forEach(function (pg) {
            if (!off[PAGE_KEY[pg]]) return;
            document.querySelectorAll('a[href^="' + pg + '"]').forEach(function (a) { a.style.display = "none"; });
          });
        }
        var key = PAGE_KEY[(location.pathname.split("/").pop() || "").toLowerCase()];
        if (key && off[key]) {
          var box = document.createElement("div");
          if (isAdmin) {
            box.style.cssText = "position:fixed;top:0;left:0;right:0;z-index:99998;background:#eab308;color:#2b2100;font:700 12.5px sans-serif;text-align:center;padding:6px 10px";
            box.textContent = "⚠️ " + off[key] + " is switched OFF for users (you can still see it as admin)";
          } else {
            box.style.cssText = "position:fixed;inset:0;z-index:99999;background:#080d13;color:#e8edf2;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:24px;text-align:center;font-family:-apple-system,BlinkMacSystemFont,sans-serif";
            box.innerHTML = '<div style="font-size:48px">🔧</div><h2 style="margin:0">' + off[key] + ' is switched off for now</h2><p style="margin:0;color:#9fb0c2;max-width:340px;line-height:1.5">The GeoNEXA team is working on it. Everything else still works — please check back soon.</p><a href="dashboard.html" style="margin-top:8px;background:#14b8a6;color:#04231d;padding:12px 22px;border-radius:10px;font-weight:700;text-decoration:none">Back to dashboard</a>';
          }
          document.body.appendChild(box);
        }
      } catch (e) { /* never block the page because of the switch check */ }
    }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", featureGate); else featureGate();
})();
