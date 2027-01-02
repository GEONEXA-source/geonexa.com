// GeoNEXA — turn phone alerts on/off from Settings. Needs push-config.js, supabase/push.sql and the send-push function.
(function () {
  "use strict";
  var KEY = window.GX_VAPID_PUBLIC;
  function b64(u) { var p = "=".repeat((4 - u.length % 4) % 4), s = (u + p).replace(/-/g, "+").replace(/_/g, "/"), r = atob(s), a = new Uint8Array(r.length); for (var i = 0; i < r.length; i++) a[i] = r.charCodeAt(i); return a; }
  function buf(b) { return btoa(String.fromCharCode.apply(null, new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); }
  window.addEventListener("load", async function () {
    var row = document.getElementById("pushRow"), head = document.getElementById("pushHead"); if (!row) return;
    var tg = document.getElementById("pushToggle"), sub = document.getElementById("pushSub");
    if (!KEY || !("serviceWorker" in navigator) || !("PushManager" in window)) { row.style.display = head.style.display = KEY ? "" : "none"; if (KEY) { tg.disabled = true; sub.textContent = /iphone|ipad/i.test(navigator.userAgent) ? "On iPhone: install GeoNEXA to your Home Screen first, then turn this on." : "This browser does not support phone alerts."; } return; }
    row.style.display = head.style.display = "";
    var n = 0; while (!window.supabaseClient && n++ < 60) await new Promise(function (r) { setTimeout(r, 100); });
    var sb = window.supabaseClient; if (!sb) return;
    var reg = await navigator.serviceWorker.ready, cur = await reg.pushManager.getSubscription();
    tg.checked = !!cur && Notification.permission === "granted";
    tg.addEventListener("change", async function () {
      try {
        if (tg.checked) {
          var perm = await Notification.requestPermission(); if (perm !== "granted") { tg.checked = false; sub.textContent = "Alerts are blocked. Allow notifications for GeoNEXA in your phone settings."; return; }
          var s = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(KEY) });
          var r = await sb.rpc("save_push_sub", { p_endpoint: s.endpoint, p_p256dh: buf(s.getKey("p256dh")), p_auth: buf(s.getKey("auth")) });
          if (r.error) { await s.unsubscribe(); tg.checked = false; sub.textContent = "Phone alerts are not switched on on the server yet."; return; }
          sub.textContent = "On. You'll get parcel updates and reminders on this phone.";
        } else {
          var c = await reg.pushManager.getSubscription(); if (c) { await sb.rpc("remove_push_sub", { p_endpoint: c.endpoint }); await c.unsubscribe(); }
          sub.textContent = "Get parcel updates and reminders on your phone, even when GeoNEXA is closed.";
        }
      } catch (e) { tg.checked = false; sub.textContent = "Could not change phone alerts. Try again."; }
    });
  });
})();
