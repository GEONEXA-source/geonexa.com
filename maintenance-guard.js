// Site on/off guard. Loaded on every public/user page right after config.js.
// Site ON  -> does nothing.   Site OFF -> visitors go to maintenance.html; owner and admins keep using the normal site.
(async function () {
  try {
    var p = (location.pathname.split("/").pop() || "index.html").toLowerCase();
    if (/^(maintenance|emergency|login|signup|verify-otp|reset-password|owner-|admin|staff|chat-moderation|404)/.test(p)) return;
    for (var i = 0; i < 80 && !(window.supabaseClient && window.supabaseClient.rpc); i++) await new Promise(function (ok) { setTimeout(ok, 100); });   // config.js may load deferred
    if (!window.supabaseClient) return;
    var r = await window.supabaseClient.rpc("get_site_status");
    if (r.error || !r.data) return;
    var row = Array.isArray(r.data) ? r.data[0] : r.data;
    if (!row || !row.maintenance_mode || row.bypass) return;
    try { sessionStorage.setItem("geonexa_maintenance_message", row.maintenance_message || ""); } catch (_) {}
    location.replace("maintenance.html");
  } catch (_) { /* fail open: never trap visitors behind a broken check */ }
})();
