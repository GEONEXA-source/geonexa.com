// GeoNEXA — read-only user lookup for Support. Uses staff_users_list (needs supabase/staff-access.sql).
(function () {
  "use strict";
  var sb = null, timer = null;
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function when(iso) { try { return new Date(iso).toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" }); } catch (_) { return ""; } }
  var COL = { active: "#22e0ab", banned: "#ff6b78", deactivated: "#ffc145" };
  async function load() {
    var r = await sb.rpc("staff_users_list", { p_q: $("auQ").value.trim() || null, p_limit: 50 });
    if (r.error) { $("auList").innerHTML = "<div class='au-m' style='color:#ff6b78'>" + esc(/function|exist|schema/i.test(r.error.message) ? "Not set up yet — run supabase/staff-access.sql in Supabase." : r.error.message) + "</div>"; return; }
    var a = r.data || [];
    $("auList").innerHTML = a.length ? a.map(function (u) {
      var c = COL[u.status] || "#8391a0";
      return "<div class='au-row'><div class='pay-top'><div><span class='au-tag' style='background:" + c + "22;color:" + c + "'>" + esc(u.status) + "</span><b>" + esc(u.name) + "</b></div></div>" +
        "<div class='au-m'>" + esc(u.email) + " · " + esc(u.role) + " · " + (u.subscribed ? "subscribed" : "not subscribed") + " · joined " + esc(when(u.created_at)) + "</div></div>";
    }).join("") : "<div class='au-m'>No accounts match.</div>";
  }
  window.addEventListener("load", async function () {
    var n = 0; while (!window.supabaseClient && n++ < 60) await new Promise(function (r) { setTimeout(r, 100); });
    sb = window.supabaseClient; if (!sb) { $("auList").textContent = "Could not connect. Refresh the page."; return; }
    var s = await sb.auth.getSession(); if (!s.data.session) { location.href = "login.html"; return; }
    var h = $("hamb"); if (h) h.onclick = function () { $("sidebar").classList.toggle("open"); };
    $("auQ").addEventListener("input", function () { clearTimeout(timer); timer = setTimeout(load, 350); });
    load();
  });
})();
