// GeoNEXA — Team access page (full admins only). Needs supabase/staff-access.sql.
(function () {
  "use strict";
  var sb = null;
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function when(iso) { try { return new Date(iso).toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" }); } catch (_) { return ""; } }
  var NAME = { support: ["Support", "#22d3ee"], finance: ["Finance", "#22e0ab"] };
  function setupMsg(e) { return /function|exist|schema/i.test(e.message || "") ? "Team access is not set up yet — run supabase/staff-access.sql in Supabase." : (e.message || "Something went wrong."); }
  function note(t, bad) { var m = $("tmMsg"); m.style.color = bad ? "#ff6b78" : "#22e0ab"; m.textContent = t || ""; }
  async function load() {
    var r = await sb.rpc("admin_staff_list");
    if (r.error) { $("auList").innerHTML = "<div class='au-m' style='color:#ff6b78'>" + esc(setupMsg(r.error)) + "</div>"; return; }
    var a = r.data || [];
    $("auList").innerHTML = a.length ? a.map(function (s) {
      var n = NAME[s.role] || [s.role, "#8391a0"];
      return "<div class='au-row'><div class='pay-top'><div><span class='au-tag' style='background:" + n[1] + "22;color:" + n[1] + "'>" + esc(n[0]) + "</span><b>" + esc(s.name) + "</b></div></div>" +
        "<div class='au-m'>" + esc(s.email) + " · since " + esc(when(s.since)) + "</div>" +
        "<div class='ap-btns' style='display:flex;gap:8px;flex-wrap:wrap;margin-top:6px'><button class='btn' data-role='" + (s.role === "support" ? "finance" : "support") + "' data-email='" + esc(s.email) + "'>Change to " + (s.role === "support" ? "Finance" : "Support") + "</button><button class='btn danger' data-rm='" + esc(s.user_id) + "' data-nm='" + esc(s.name) + "'>Remove access</button></div></div>";
    }).join("") : "<div class='au-m'>No staff yet. Add someone above. Full admins always keep full access.</div>";
  }
  document.addEventListener("click", async function (e) {
    var t = e.target; if (!t || !t.dataset) return;
    if (t.id === "tmAdd") {
      var em = $("tmEmail").value.trim(); if (!em) { note("Enter their account email.", true); return; }
      t.disabled = true; var r = await sb.rpc("admin_staff_set", { p_email: em, p_role: $("tmRole").value }); t.disabled = false;
      if (r.error) { note(r.error.message, true); return; }
      $("tmEmail").value = ""; note("Added."); load();
    } else if (t.dataset.role) {
      t.disabled = true; var r2 = await sb.rpc("admin_staff_set", { p_email: t.dataset.email, p_role: t.dataset.role });
      if (r2.error) { alert(r2.error.message); t.disabled = false; return; } load();
    } else if (t.dataset.rm) {
      if (!confirm("Remove staff access for " + t.dataset.nm + "? Their account stays, they just lose these tools.")) return;
      t.disabled = true; var r3 = await sb.rpc("admin_staff_remove", { p_user: t.dataset.rm });
      if (r3.error) { alert(r3.error.message); t.disabled = false; return; } load();
    }
  });
  window.addEventListener("load", async function () {
    var n = 0; while (!window.supabaseClient && n++ < 60) await new Promise(function (r) { setTimeout(r, 100); });
    sb = window.supabaseClient; if (!sb) { $("auList").textContent = "Could not connect. Refresh the page."; return; }
    var s = await sb.auth.getSession(); if (!s.data.session) { location.href = "login.html"; return; }
    var h = $("hamb"); if (h) h.onclick = function () { $("sidebar").classList.toggle("open"); };
    load();
  });
})();
