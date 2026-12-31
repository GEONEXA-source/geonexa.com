// GeoNEXA — free-trial reminder. New accounts get 15 days free; this shows the days left, then asks to subscribe when it ends.
// Reads only the person's own profile. Does nothing for paid plans and admins.
(function () {
  "use strict";
  function css() {
    var s = document.createElement("style");
    s.textContent = ".gx-trial{position:fixed;left:50%;transform:translateX(-50%);bottom:14px;z-index:9000;max-width:min(560px,calc(100% - 20px));display:flex;gap:10px;align-items:center;padding:11px 14px;border-radius:14px;font:600 13.5px system-ui,sans-serif;box-shadow:0 8px 28px rgba(0,0,0,.45);background:#10312d;color:#e9f5f2;border:1px solid #29e0d3}.gx-trial.warn{background:#3a2c07;border-color:#ffc145;color:#ffe9b0}.gx-trial.end{background:#3a1015;border-color:#ff6b78;color:#ffd5d9}.gx-trial a{background:#29e0d3;color:#04211e;padding:8px 12px;border-radius:10px;text-decoration:none;font-weight:800;white-space:nowrap}.gx-trial.warn a{background:#ffc145}.gx-trial.end a{background:#ff6b78;color:#2a0508}.gx-trial button{background:none;border:0;color:inherit;font-size:18px;cursor:pointer;opacity:.7}";
    document.head.appendChild(s);
  }
  function show(cls, html, dismissKey) {
    css();
    var d = document.createElement("div"); d.className = "gx-trial " + cls; d.setAttribute("role", "status");
    d.innerHTML = "<span style='flex:1'>" + html + "</span><a href='subscription.html'>Subscribe</a>" + (dismissKey ? "<button type='button' aria-label='Close'>×</button>" : "");
    var b = d.querySelector("button"); if (b) b.onclick = function () { d.remove(); try { sessionStorage.setItem(dismissKey, "1"); } catch (_) {} };
    document.body.appendChild(d);
  }
  window.addEventListener("load", async function () {
    try {
      if (/subscription|login|signup|admin|staff|owner/i.test(location.pathname)) return;
      var n = 0; while (!(window.supabaseClient && window.supabaseClient.auth) && n++ < 50) await new Promise(function (r) { setTimeout(r, 100); });
      var sb = window.supabaseClient; if (!sb) return;
      var s = await sb.auth.getSession(); if (!s.data.session) return;
      var r = await sb.from("profiles").select("role,user_type,is_subscribed,subscription_plan,subscription_expires_at").eq("id", s.data.session.user.id).single();
      var p = r.data; if (!p) return;
      var role = String(p.role || p.user_type || "").toLowerCase(); if (role === "admin") return;
      if (String(p.subscription_plan || "").toLowerCase() !== "trial") return;
      var left = p.subscription_expires_at ? (new Date(p.subscription_expires_at) - new Date()) / 86400000 : null; if (left == null) return;
      var key = "gx_trial_dismiss";
      if (left <= 0) return show("end", "Your 15-day free trial has ended. Subscribe to keep using AI and reports.", null);
      var days = Math.ceil(left);
      if (sessionStorage.getItem(key)) return;
      if (days <= 5) show("warn", "Free trial: " + days + (days === 1 ? " day" : " days") + " left. Subscribe so you don't lose access.", key);
      else show("", "Free trial: " + days + " days left. Enjoy AI and reports for free.", key);
    } catch (_) {}
  });
})();
