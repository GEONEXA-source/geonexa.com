// GeoNEXA — Staff area: shows only the tools this person's role allows.
(function () {
  "use strict";
  var TOOLS = [
    ["payments", "admin-payments.html", "Payments", "Every payment and any that need attention."],
    ["inbox", "admin-approvals.html", "Approvals", "Service requests waiting for a reply."],
    ["chat", "chat-moderation.html", "Chat moderation", "Review and remove messages in the community chat."],
    ["reports", "admin-reports.html", "Reported content", "Review what people reported."],
    ["users", "staff-users.html", "Users", "Look up an account (read-only)."]
  ];
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  window.addEventListener("load", async function () {
    var n = 0; while (!window.supabaseClient && n++ < 60) await new Promise(function (r) { setTimeout(r, 100); });
    var sb = window.supabaseClient; if (!sb) { document.getElementById("stGrid").textContent = "Could not connect. Refresh the page."; return; }
    var s = await sb.auth.getSession(); if (!s.data.session) { location.href = "login.html"; return; }
    var h = document.getElementById("hamb"); if (h) h.onclick = function () { document.getElementById("sidebar").classList.toggle("open"); };
    var r = await sb.rpc("gx_my_access"), a = r && r.data;
    if (r.error || !a) { var ad = await sb.rpc("gx_is_admin"); if (ad && ad.data === true) { document.getElementById("stGrid").innerHTML = TOOLS.map(function (x) { return "<a class='st-card' href='" + x[1] + "'><b>" + esc(x[2]) + "</b><span>" + esc(x[3]) + "</span></a>"; }).join(""); return; } location.replace("dashboard.html"); return; }
    if (false) { document.getElementById("stGrid").innerHTML = "<div class='au-m' style='color:#ff6b78'>Team access is not set up yet — ask a full admin to run supabase/staff-access.sql.</div>"; return; }
    var mine = a.full ? TOOLS : TOOLS.filter(function (t) { return (a.perms || []).indexOf(t[0]) >= 0; });
    if (a.full) { var sub = document.querySelector(".title p"); if (sub) sub.textContent = "All the tools staff can use. As a full admin you can open every one."; }
    if (!mine.length) { location.replace("dashboard.html"); return; }
    document.getElementById("stGrid").innerHTML = mine.map(function (t) { return "<a class='st-card' href='" + t[1] + "'><b>" + esc(t[2]) + "</b><span>" + esc(t[3]) + "</span></a>"; }).join("");
  });
})();
