// GeoNEXA — authenticator-code page: set up a code (first time) or enter it (each new sign-in). Uses Supabase Auth TOTP.
(function () {
  "use strict";
  function $(id) { return document.getElementById(id); }
  var sb = null, factorId = null;
  function next() { var n = (new URLSearchParams(location.search).get("next") || "admin-panel.html"); return /^[a-z0-9-]+\.html$/i.test(n) ? n : "admin-panel.html"; }
  function msg(t) { $("mMsg").textContent = t || ""; }
  function show(title, sub, setup) { $("mTitle").textContent = title; $("mSub").textContent = sub; $("mSetup").hidden = !setup; $("mForm").hidden = false; $("mCode").value = ""; $("mCode").focus(); }
  async function begin() {
    var a = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
    if (a.data && a.data.currentLevel === "aal2") { location.replace(next()); return; }
    var f = await sb.auth.mfa.listFactors(); if (f.error) { $("mSub").textContent = "Could not check your security code: " + f.error.message; return; }
    var verified = (f.data.totp || []).filter(function (x) { return x.status === "verified"; })[0];
    if (verified) { factorId = verified.id; show("Enter your security code", "Open your authenticator app and type the 6-digit code for GeoNEXA.", false); return; }
    // first time: clear half-finished setups, then start a new one
    var all = (f.data.all || []).filter(function (x) { return x.factor_type === "totp" && x.status !== "verified"; });
    for (var i = 0; i < all.length; i++) { await sb.auth.mfa.unenroll({ factorId: all[i].id }); }
    var e = await sb.auth.mfa.enroll({ factorType: "totp", friendlyName: "GeoNEXA " + new Date().toISOString().slice(0, 10) });
    if (e.error) { $("mSub").textContent = "Could not start setup: " + e.error.message + (/disabled|not enabled/i.test(e.error.message) ? " — switch on Multi-Factor (TOTP) in Supabase → Authentication." : ""); return; }
    factorId = e.data.id; $("mQr").src = e.data.totp.qr_code; $("mSecret").textContent = e.data.totp.secret;
    show("Set up your security code", "This adds a second step to your sign-in so a stolen password is not enough.", true);
  }
  $("mForm").addEventListener("submit", async function (ev) {
    ev.preventDefault(); var code = $("mCode").value.replace(/\D/g, "");
    if (code.length !== 6) { msg("Type all 6 digits."); return; }
    $("mGo").disabled = true; msg("");
    var c = await sb.auth.mfa.challenge({ factorId: factorId });
    if (c.error) { msg(c.error.message); $("mGo").disabled = false; return; }
    var v = await sb.auth.mfa.verify({ factorId: factorId, challengeId: c.data.id, code: code });
    if (v.error) { msg("That code is not right. Check the time on your phone and try the newest code."); $("mGo").disabled = false; $("mCode").select(); return; }
    location.replace(next());
  });
  window.addEventListener("load", async function () {
    var n = 0; while (!window.supabaseClient && n++ < 60) await new Promise(function (r) { setTimeout(r, 100); });
    sb = window.supabaseClient; if (!sb) { $("mSub").textContent = "Could not connect. Refresh the page."; return; }
    var s = await sb.auth.getSession(); if (!s.data.session) { location.replace("login.html"); return; }
    begin();
  });
})();
