// GeoNEXA AI — feature switches (admin can turn one function off). Needs config.js (supabaseClient).
(function () {
  // ---- Feature switches: admin can turn one function off without closing the site ----
  var PAGE_KEY = {
    "map-explorer.html": "map", "ai-assistant.html": "ai", "marketplace.html": "marketplace", "notaires.html": "notaires",
    "engineers.html": "engineers", "engineer-panel.html": "engineer_panel", "reports.html": "reports", "alerts.html": "alerts",
    "messages.html": "messages", "community.html": "community",
    "property-analysis.html": "property_analysis", "saved-properties.html": "saved"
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
            var p = await window.supabaseClient.from("profiles").select("role,user_type,preferences").eq("id", s.data.session.user.id).single();
            role = String((p.data && (p.data.role || p.data.user_type)) || "").toLowerCase();
            try { if (p.data && p.data.preferences) localStorage.setItem("gx_prefs", JSON.stringify(p.data.preferences)); } catch (_) {}
            try { var mh = p.data && p.data.preferences && p.data.preferences.menu_hidden;  } catch (_) {}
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
            box.style.cssText = "position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center;padding:20px;font-family:-apple-system,BlinkMacSystemFont,sans-serif";
            box.innerHTML = '<div style="background:#0f1620;color:#e8edf2;border:1px solid #1d2a38;border-radius:18px;padding:28px 24px;max-width:360px;width:100%;text-align:center"><div style="font-size:44px">🔧</div><h3 style="margin:10px 0 6px">' + off[key] + '</h3><p style="margin:0 0 6px;color:#9fb0c2;line-height:1.6">This function is under preparation and correction. It will be uploaded soon.</p><p style="margin:0 0 18px;color:#eab308;font-size:12.5px;font-weight:700">Admin view: users cannot open this page right now.</p><button type="button" style="background:#14b8a6;color:#04231d;border:0;border-radius:10px;padding:11px 24px;font-weight:700;cursor:pointer">Continue as admin</button></div>';
            box.addEventListener("click", function (ev) { if (ev.target === box || ev.target.tagName === "BUTTON") { box.remove(); try { sessionStorage.setItem("gx_adm_seen_" + key, "1"); } catch (_) {} } });
          } else {
            box.style.cssText = "position:fixed;inset:0;z-index:99999;background:#080d13;color:#e8edf2;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:24px;text-align:center;font-family:-apple-system,BlinkMacSystemFont,sans-serif";
            box.innerHTML = '<div style="font-size:48px">🔧</div><h2 style="margin:0">' + off[key] + '</h2><p style="margin:0;color:#9fb0c2;max-width:340px;line-height:1.6;font-size:16px">This function is under preparation and correction. It will be uploaded soon.</p><a href="dashboard.html" style="margin-top:8px;background:#14b8a6;color:#04231d;padding:12px 22px;border-radius:10px;font-weight:700;text-decoration:none">Back to dashboard</a>';
          }
          var seen = false; try { seen = isAdmin && sessionStorage.getItem("gx_adm_seen_" + key) === "1"; } catch (_) {}
          if (!seen) document.body.appendChild(box);
        }
      } catch (e) { /* never block the page because of the switch check */ }
    }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", featureGate); else featureGate();
})();

// ---- Coming soon: visible in the menu with a 🔒, but only admins can open it for now ----
(function () {
  var SOON = { "qs-tracker.html": "QS Tracker", "boq.html": "BOQ & Drawing AI", "quantity-surveying.html": "QS Workspace", "qs-measurement.html": "Measurement & Take-off", "qs-estimator.html": "Cost Estimator", "qs-tenders.html": "Tender Comparison", "qs-cost-control.html": "Cost Control & Valuation" };
  var KEY = { "qs-tracker.html": "qs", "boq.html": "boq", "quantity-surveying.html": "qs", "qs-measurement.html": "qs", "qs-estimator.html": "qs", "qs-tenders.html": "qs", "qs-cost-control.html": "qs" };
  var open = {}; // pages the admin has switched ON for everyone
  var role = null;
  try { var c = JSON.parse(sessionStorage.getItem("gx_flags") || "null"); if (c && c.role) role = c.role; } catch (_) {}
  var here = (location.pathname.split("/").pop() || "").toLowerCase();

  function modal(name) {
    var old = document.getElementById("gxSoon"); if (old) old.remove();
    var m = document.createElement("div"); m.id = "gxSoon";
    m.style.cssText = "position:fixed;inset:0;z-index:100000;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center;padding:20px";
    m.innerHTML = '<div style="background:#0f1620;color:#e8edf2;border:1px solid #1d2a38;border-radius:18px;padding:28px 24px;max-width:340px;width:100%;text-align:center;font-family:-apple-system,BlinkMacSystemFont,sans-serif">' +
      '<div style="font-size:44px">🚀</div><h3 style="margin:10px 0 6px">' + name + '</h3><p style="margin:0 0 18px;color:#9fb0c2;line-height:1.5">This function is under preparation and correction. It will be uploaded soon.</p>' +
      '<button type="button" style="background:#14b8a6;color:#04231d;border:0;border-radius:10px;padding:11px 26px;font-weight:700;cursor:pointer">OK</button></div>';
    m.addEventListener("click", function (e) { if (e.target === m || e.target.tagName === "BUTTON") m.remove(); });
    document.body.appendChild(m);
  }

  function decorate() {
    document.querySelectorAll("a[href]").forEach(function (a) {
      var h = (a.getAttribute("href") || "").split("?")[0].split("#")[0].toLowerCase();
      if (!SOON[h] || a.dataset.soon) return;
      a.dataset.soon = h;
      if (role !== "admin" && !open[h] && !/🔒/.test(a.textContent)) a.insertAdjacentHTML("beforeend", ' <span style="opacity:.7;font-size:.85em">🔒</span>');
    });
  }
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest("a[data-soon]");
    if (!a || role === "admin" || open[a.dataset.soon]) return;
    e.preventDefault(); e.stopPropagation(); modal(SOON[a.dataset.soon]);
  }, true);

  var MSG = '<div style="font-size:52px">🚀</div><h2 style="margin:0">' + (SOON[here] || "") + '</h2><p style="margin:0;color:#9fb0c2;max-width:340px;line-height:1.6;font-size:16px">This function is under preparation and correction. It will be uploaded soon.</p><a href="dashboard.html" style="margin-top:8px;background:#14b8a6;color:#04231d;padding:12px 22px;border-radius:10px;font-weight:700;text-decoration:none">Back to dashboard</a>';
  // The cover goes up first and stays blank until the server confirms who is opening the page,
  // so an admin never sees the "coming soon" notice flash before the page opens.
  function gatePage() {
    if (!SOON[here]) return;
    var box = document.createElement("div"); box.id = "gxSoonPage";
    box.style.cssText = "position:fixed;inset:0;z-index:99999;background:#080d13;color:#e8edf2;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:24px;text-align:center;font-family:-apple-system,BlinkMacSystemFont,sans-serif";
    document.body.appendChild(box);
    setTimeout(function () { settle(); }, 6000); // server too slow or offline: treat as a normal user
  }
  var settled = false;
  function settle() {
    if (settled) return; settled = true;
    var o = document.getElementById("gxSoonPage"); if (!o) return;
    if (role === "admin" || open[here]) o.remove(); else o.innerHTML = MSG;
  }

  function resolveRole() {
    var tries = 0;
    (function wait() {
      if (window.supabaseClient && window.supabaseClient.auth) return go();
      if (++tries < 60) setTimeout(wait, 100);
    })();
    async function go() {
      try {
        var s = await window.supabaseClient.auth.getSession();
        if (!s.data || !s.data.session) { settle(); return; }
        var p = await window.supabaseClient.from("profiles").select("role,user_type").eq("id", s.data.session.user.id).single();
        role = String((p.data && (p.data.role || p.data.user_type)) || "").toLowerCase() || "user";
        try {
          var fl = await window.supabaseClient.from("feature_flags").select("key,enabled");
          (fl.data || []).forEach(function (r) { Object.keys(KEY).forEach(function (pg) { if (KEY[pg] === r.key && r.enabled) open[pg] = true; }); });
        } catch (_) {}
        var anyOpen = Object.keys(open).length > 0;
        settle();
        document.querySelectorAll("a[data-soon]").forEach(function (a) {
          if (role === "admin" || open[a.dataset.soon]) a.querySelectorAll("span").forEach(function (sp) { if (sp.textContent.trim() === "🔒") sp.remove(); });
        });
      } catch (_) { settle(); }
    }
  }
  function start() { decorate(); gatePage(); resolveRole(); setTimeout(decorate, 800); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();


// ---- Personal menu: each user can hide buttons they don't need (Settings → My menu buttons) ----
(function () {
  var PAGES = { map: "map-explorer.html", ai: "ai-assistant.html", marketplace: "marketplace.html", notaires: "notaires.html", engineers: "engineers.html",
    reports: "reports.html", alerts: "alerts.html", messages: "messages.html", community: "community.html", property_analysis: "property-analysis.html", saved: "saved-properties.html" };
  function apply() {
    var hidden = []; try { localStorage.removeItem("gx_menu_hidden"); } catch (_) {}
    if (!Array.isArray(hidden)) return;
    hidden.forEach(function (k) {
      var pg = PAGES[k]; if (!pg) return;
      document.querySelectorAll('.sidebar a[href^="' + pg + '"], .gx-dock a[href^="' + pg + '"]').forEach(function (a) { a.style.display = "none"; });
    });
  }
  function start() { apply(); setTimeout(apply, 600); setTimeout(apply, 1800); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
  window.addEventListener("storage", function (e) { if (e.key === "gx_menu_hidden") apply(); });
})();
