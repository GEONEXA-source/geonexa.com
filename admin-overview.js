// GeoNEXA — today's numbers on the Admin Panel. One call: admin_overview() (full admins only).
(function () {
  "use strict";
  var sb = null, box = null;
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function rwf(n) { return Math.round(Number(n) || 0).toLocaleString("en-US") + " RWF"; }
  function ago(d) { var h = (Date.now() - new Date(d).getTime()) / 3600e3; return h < 1 ? "just now" : h < 48 ? Math.round(h) + " hours ago" : Math.round(h / 24) + " days ago"; }
  function tile(href, label, big, small, tone) {
    return "<a class='ov-t " + (tone || "") + "' href='" + href + "'><span class='ov-l'>" + esc(label) + "</span><strong>" + esc(big) + "</strong><span class='ov-s'>" + small + "</span></a>";
  }
  function paint(o) {
    var h = "";
    if (o.users) h += tile("admin-panel.html#users", "New users today", o.users.today, "Last 7 days: " + o.users.week + " · All: " + o.users.total);
    if (o.money) h += tile("admin-payments.html", "Money received today", rwf(o.money.today), "7 days: " + rwf(o.money.week) + "<br>30 days: " + rwf(o.money.month), "good");
    var wait = (o.approvals ? o.approvals.total : 0) + (o.reports_open || 0);
    if (o.approvals || o.reports_open != null) {
      var parts = []; if (o.approvals) parts.push(o.approvals.total + " approvals"); if (o.reports_open != null) parts.push(o.reports_open + " reports");
      h += tile(o.approvals && o.approvals.total ? "admin-approvals.html" : "admin-reports.html", "Waiting for you", wait, parts.join(" · "), wait ? "warn" : "good");
    }
    if (o.health) {
      var p = o.health.problems || 0;
      h += tile("admin-health.html", "System health", p ? p + (p === 1 ? " problem" : " problems") : "All clear", (o.health.stuck ? o.health.stuck + " payment(s) stuck<br>" : "") + (o.health.live_now ? o.health.live_now + " class live now" : "Tap for live checks"), p ? "bad" : "good");
    }
    if (o.backup !== undefined) {
      var at = o.backup && o.backup.at, d = at ? (Date.now() - new Date(at).getTime()) / 86400e3 : 999;
      h += tile("admin-backups.html", "Last backup", at ? ago(at) : "None yet", at ? (d > 9 ? "Older than a week. Check the schedule." : "Saved inside the database") : "Press Back up now", d > 9 ? "bad" : "good");
    }
    if (o.health && o.health.live_now) h += tile("admin-classes.html", "Classes live now", o.health.live_now, "Tap to control", "good");
    box.innerHTML = h;
    box.style.display = h ? "grid" : "none";
  }
  async function load() { var r = await sb.rpc("admin_overview"); if (!r.error && r.data) paint(r.data); }
  window.addEventListener("load", async function () {
    var anchor = document.querySelector(".stats"); if (!anchor) return;
    var n = 0; while (!window.supabaseClient && n++ < 60) await new Promise(function (r) { setTimeout(r, 100); });
    sb = window.supabaseClient; if (!sb) return;
    box = document.createElement("div"); box.className = "ov"; box.style.display = "none"; anchor.parentNode.insertBefore(box, anchor);
    load(); setInterval(load, 60000);
  });
})();
