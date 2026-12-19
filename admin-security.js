// GeoNEXA — Sign-in security page (full admins). Needs supabase/admin-mfa.sql.
(function () {
  "use strict";
  var sb = null, st = null;
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function setupMsg(e) { return /function|exist|schema/i.test(e.message || "") ? "Not set up yet — run supabase/admin-mfa.sql in Supabase." : (e.message || "Something went wrong."); }
  function note(t, bad) { var m = $("sMsg"); m.style.color = bad ? "#ff6b78" : "#22e0ab"; m.textContent = t || ""; }
  async function load() {
    var r = await sb.rpc("admin_security_status");
    if (r.error) { $("sBanner").className = "hl-banner down"; $("sBanner").textContent = setupMsg(r.error); return; }
    st = r.data; var people = st.people || [], me = people.filter(function (p) { return p.user_id === window.__me; })[0];
    var noCode = people.filter(function (p) { return !p.enrolled; }).length, aal2 = st.my_aal === "aal2";
    var b = $("sBanner");
    if (!st.enforced_in_database) { b.className = "hl-banner warn"; b.textContent = "Protection is not active in the database. Run supabase/admin-mfa.sql again (an older file may have replaced it)."; }
    else if (st.required) { b.className = "hl-banner ok"; b.textContent = "A code is required for every admin and staff sign-in."; }
    else { b.className = "hl-banner warn"; b.textContent = "A code is not required yet. Admin accounts are protected by their password only."; }
    $("sMine").innerHTML = "<b>Your own code</b><div class='au-m'>" + (me && me.enrolled ? (aal2 ? "Set up, and you entered it in this sign-in." : "Set up, but not entered in this sign-in. <a href='admin-mfa.html?next=admin-security.html' style='color:#14b8a6'>Enter it now</a>.") : "Not set up. <a href='admin-mfa.html?next=admin-security.html' style='color:#14b8a6'>Set up my code</a> first. You need it before you can turn the requirement on.") + "</div>";
    var t = $("sToggle"); t.disabled = false; t.className = "btn " + (st.required ? "danger" : "primary"); t.textContent = st.required ? "Stop requiring a code" : "Require a code for all admins and staff";
    $("sList").innerHTML = people.length ? people.map(function (p) {
      return "<div class='au-row'><div class='pay-top'><div><span class='au-tag' style='background:" + (p.enrolled ? "#22e0ab22;color:#22e0ab" : "#ffc14522;color:#ffc145") + "'>" + (p.enrolled ? "Code set up" : "No code yet") + "</span><b>" + esc(p.name) + "</b></div></div><div class='au-m'>" + esc(p.email) + " · " + (p.kind === "admin" ? "Full admin" : "Staff") + "</div></div>";
    }).join("") : "<div class='au-m'>No admins found.</div>";
    window.__noCode = noCode;
  }
  document.addEventListener("click", async function (e) {
    if (e.target.id !== "sToggle" || !st) return;
    var on = !st.required;
    if (on && !confirm("Turn this on?" + (window.__noCode ? "\n\n" + window.__noCode + " admin/staff account(s) have no code yet. They will be asked to set one up the next time they open an admin page, and cannot use admin features until they do." : "") + "\n\nIf you are ever locked out, the Supabase SQL Editor can switch it off (instructions are at the bottom of this page).")) return;
    if (!on && !confirm("Stop requiring a code? Admin accounts will be protected by their password only.")) return;
    e.target.disabled = true; note("");
    var r = await sb.rpc("admin_mfa_set_required", { p_on: on });
    if (r.error) { note(r.error.message, true); e.target.disabled = false; return; }
    note(on ? "A code is now required." : "The code requirement is off."); load();
  });
  window.addEventListener("load", async function () {
    var n = 0; while (!window.supabaseClient && n++ < 60) await new Promise(function (r) { setTimeout(r, 100); });
    sb = window.supabaseClient; if (!sb) { $("sBanner").textContent = "Could not connect. Refresh the page."; return; }
    var s = await sb.auth.getSession(); if (!s.data.session) { location.href = "login.html"; return; }
    window.__me = s.data.session.user.id;
    var h = $("hamb"); if (h) h.onclick = function () { $("sidebar").classList.toggle("open"); };
    load();
  });
})();

(async function () {
  var el = document.getElementById("sOwner"); if (!el) return;
  try {
    var r = await window.supabaseClient.rpc("gx_owner_status");
    var d = r.data || {};
    if (!d.owner_set) { el.textContent = "Owner lock is OFF. Run run-owner-lock.sql with your email to turn it on."; el.className = "hl-banner bad"; }
    else if (d.me_owner) { el.textContent = "You are the OWNER. Only you can make admins, change staff roles and switch the sign-in code."; el.className = "hl-banner ok"; }
    else { el.textContent = "Owner lock is ON. You are not the owner, so admin, staff and sign-in code changes are blocked for you."; el.className = "hl-banner"; }
  } catch (e) { el.textContent = "Owner lock status unavailable (run run-owner-lock.sql)."; }
})();
