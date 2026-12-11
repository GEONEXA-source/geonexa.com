// GeoNEXA — feature switches. Needs config.js (supabaseClient).
// Every function of the site is listed ONCE below. The admin panel shows this list, so a function added here appears there at once
// (new ones start OFF: only admins and chosen test accounts can see them, until the admin turns them ON for everyone).
window.GX_REGISTRY = [
  { key: "map", label: "Map Explorer", group: "Map", pages: ["map-explorer.html"], on: true },
  { key: "map_3d", label: "Map: 3D view", group: "Map", pages: [], on: true },
  { key: "map_nav", label: "Map: Directions & navigation", group: "Map", pages: [], on: true },
  { key: "property_analysis", label: "Property Analysis", group: "Land", pages: ["property-analysis.html"], on: true },
  { key: "saved", label: "Saved Properties", group: "Land", pages: ["saved-properties.html"], on: true },
  { key: "marketplace", label: "Marketplace", group: "Land", pages: ["marketplace.html"], on: true },
  { key: "ai", label: "AI Assistant", group: "AI", pages: ["ai-assistant.html", "ai-report.html"], on: true },
  { key: "reports", label: "Reports", group: "AI", pages: ["reports.html"], on: true },
  { key: "alerts", label: "Alerts", group: "AI", pages: ["alerts.html"], on: true },
  { key: "notaires", label: "Notaires directory", group: "People", pages: ["notaires.html"], on: true },
  { key: "engineers", label: "Find an Engineer", group: "People", pages: ["engineers.html"], on: true },
  { key: "engineer_panel", label: "Engineer Panel", group: "People", pages: ["engineer-panel.html", "engineer-chat.html"], on: true },
  { key: "messages", label: "Private messages", group: "Chat", pages: ["messages.html"], on: true },
  { key: "community", label: "Community chat", group: "Chat", pages: ["community.html"], on: true },
  { key: "services", label: "Our Services page", group: "Company", pages: ["services.html"], on: true },
  { key: "online_classes", label: "Online Classes", group: "Learning", pages: ["online-classes.html", "class-room.html"], on: false },
  { key: "projects", label: "Submit a Project", group: "Learning", pages: ["projects.html"], on: false },
  // internal switches: "hide completely" for QS Tracker / BOQ (the admin list shows them as a third choice, not as rows)
  { key: "qs_hidden", label: "QS hidden", group: "System", pages: [], on: false },
  { key: "boq_hidden", label: "BOQ hidden", group: "System", pages: [], on: false }
  // To add a function: add one line here (new ones start OFF). QS and BOQ ("coming soon") are handled below.
];
(function () {
  var REG = window.GX_REGISTRY, PAGE_KEY = {};
  REG.forEach(function (f) { f.pages.forEach(function (p) { PAGE_KEY[p] = f.key; }); });
  var state = null, waiters = [];
  function settle(st) { state = st; waiters.splice(0).forEach(function (w) { try { w(st); } catch (_) {} }); }
  // GX_FEATURES.ready(cb): cb(api) once flags are known.  api.on(key) = may THIS person use the function now?
  window.GX_FEATURES = {
    ready: function (cb) { if (state) cb(state); else waiters.push(cb); },
    on: function (k) { return state ? state.on(k) : true; }
  };
  function featureGate() {
    var tries = 0, settled = false;
    (function wait() {
      if (window.supabaseClient && window.supabaseClient.from) return run();
      if (++tries < 60) setTimeout(wait, 100); else settle({ on: function () { return true; } });
    })();
    function rd(k) { try { return JSON.parse((k === "ls" ? localStorage : sessionStorage).getItem("gx_flags") || "null"); } catch (_) { return null; } }
    function wr(f) { try { var j = JSON.stringify(f); sessionStorage.setItem("gx_flags", j); localStorage.setItem("gx_flags", j); } catch (_) {} }
    function apply(flags) {
      var isAdmin = !!flags.admin, off = {};
      flags.list.forEach(function (f) { if (!f.enabled) off[f.key] = f.label; });
      var api = { admin: isAdmin, on: function (k) { return !off[k] || isAdmin || flags.tester.indexOf(k) >= 0; }, hidden: function (k) { return !!off[k]; } };
      if (!settled) { settled = true; settle(api); }
      // menu links: hide the ones that are OFF for this person (and show them again if they were switched ON)
      Object.keys(PAGE_KEY).forEach(function (pg) {
        var show = api.on(PAGE_KEY[pg]);
        document.querySelectorAll('a[href^="' + pg + '"]').forEach(function (a) { a.style.display = show ? "" : "none"; });
      });
      var key = PAGE_KEY[(location.pathname.split("/").pop() || "").toLowerCase()];
      ["gx-feat-bar", "gx-feat-block"].forEach(function (id) { var o = document.getElementById(id); if (o) o.remove(); });
      if (key && off[key]) {
        if (api.on(key)) {
          // admin or chosen tester: allowed in, with a small reminder that nobody else can see it yet
          var bar = document.createElement("div"); bar.id = "gx-feat-bar";
          bar.style.cssText = "position:fixed;left:50%;top:8px;transform:translateX(-50%);z-index:99998;background:#3b2a00;color:#ffd166;border:1px solid #eab308;border-radius:999px;padding:6px 14px;font:700 12px -apple-system,Segoe UI,sans-serif;box-shadow:0 4px 18px rgba(0,0,0,.4);max-width:92vw;text-align:center;pointer-events:none";
          bar.textContent = "🧪 Testing mode — \u201c" + off[key] + "\u201d is OFF for everyone else";
          document.body.appendChild(bar);
        } else {
          var box = document.createElement("div"); box.id = "gx-feat-block";
          box.style.cssText = "position:fixed;inset:0;z-index:99999;background:#080d13;color:#e8edf2;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:24px;text-align:center;font-family:-apple-system,BlinkMacSystemFont,sans-serif";
          box.innerHTML = '<div style="font-size:48px">🔧</div><h2 style="margin:0"></h2><p style="margin:0;color:#9fb0c2;max-width:340px;line-height:1.6;font-size:16px">This function is under preparation. It will be back soon.</p><a href="dashboard.html" style="margin-top:8px;color:#14b8a6;font-weight:700">← Back to dashboard</a>';
          box.querySelector("h2").textContent = off[key];
          document.body.appendChild(box);
        }
      }
    }
    async function run() {
      try {
        var sbc = window.supabaseClient, s = await sbc.auth.getSession(), uid = s.data && s.data.session ? s.data.session.user.id : null;
        // 1) answer at once from what this device remembers (same person), so nothing waits for the network
        var old = rd("ls") || rd("ss");
        if (old && old.v === 2 && old.uid === uid) apply(old);
        if (old && old.v === 2 && old.uid === uid && Date.now() - old.t < 30000) return;
        // 2) refresh from the database, all questions at the same time
        var q = [sbc.from("feature_flags").select("key,label,enabled")];
        if (uid) q.push(sbc.from("profiles").select("role,user_type,preferences").eq("id", uid).single(), sbc.rpc("gx_is_admin"), sbc.from("feature_testers").select("feature_key"));
        var res = await Promise.all(q.map(function (p) { return Promise.resolve(p).then(function (x) { return x; }, function () { return { error: true }; }); }));
        var r = res[0]; if (r.error || !r.data) { if (!settled) { settled = true; settle({ on: function () { return true; } }); } return; }
        var role = "", mine = [], adm = false;
        if (uid) {
          var p = res[1]; role = String((p.data && (p.data.role || p.data.user_type)) || "").toLowerCase();
          try { if (p.data && p.data.preferences) localStorage.setItem("gx_prefs", JSON.stringify(p.data.preferences)); } catch (_) {}
          adm = !!(res[2] && res[2].data); mine = ((res[3] && res[3].data) || []).map(function (x) { return x.feature_key; });
        }
        var flags = { v: 2, t: Date.now(), uid: uid, role: role, admin: adm || role === "admin", tester: mine, list: r.data };
        wr(flags); apply(flags);
      } catch (e) { if (!settled) { settled = true; settle({ on: function () { return true; } }); } /* never block the page because of the switch check */ }
    }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", featureGate); else featureGate();
})();

// ---- Coming soon: visible in the menu with a 🔒, but only admins can open it for now ----
(function () {
  var SOON = { "qs-tracker.html": "QS Tracker", "boq.html": "BOQ & Drawing AI", "quantity-surveying.html": "QS Workspace", "qs-measurement.html": "Measurement & Take-off", "qs-estimator.html": "Cost Estimator", "qs-tenders.html": "Tender Comparison", "qs-cost-control.html": "Cost Control & Valuation" };
  var KEY = { "qs-tracker.html": "qs", "boq.html": "boq", "quantity-surveying.html": "qs", "qs-measurement.html": "qs", "qs-estimator.html": "qs", "qs-tenders.html": "qs", "qs-cost-control.html": "qs" };
  var open = {}; // pages the admin has switched ON for everyone
  var hid = {};  // pages the admin has hidden completely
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
    if (role === "admin" || open[here]) o.remove();
    else if (hid[here]) o.innerHTML = '<div style="font-size:52px">🔒</div><h2 style="margin:0">Not available</h2><p style="margin:0;color:#9fb0c2;max-width:340px;line-height:1.6;font-size:16px">This function is not available right now.</p><a href="dashboard.html" style="color:#14b8a6;font-weight:700">Back to dashboard</a>';
    else o.innerHTML = MSG;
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
          (fl.data || []).forEach(function (r) { Object.keys(KEY).forEach(function (pg) { if (KEY[pg] === r.key && r.enabled) open[pg] = true; if (KEY[pg] + "_hidden" === r.key && r.enabled) hid[pg] = true; }); });
        } catch (_) {}
        var anyOpen = Object.keys(open).length > 0;
        settle();
        document.querySelectorAll("a[data-soon]").forEach(function (a) {
          if (role !== "admin" && hid[a.dataset.soon] && !open[a.dataset.soon]) { a.style.display = "none"; return; }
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
