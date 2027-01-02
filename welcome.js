// GeoNEXA — first-time guide: shown once to new accounts on the dashboard, with the free-trial countdown.
(function () {
  "use strict";
  var KEY = "gx_welcome_done";
  window.addEventListener("load", async function () {
    try {
      if (localStorage.getItem(KEY)) return;
      var n = 0; while (!(window.supabaseClient && window.supabaseClient.auth) && n++ < 50) await new Promise(function (r) { setTimeout(r, 100); });
      var sb = window.supabaseClient; if (!sb) return;
      var s = await sb.auth.getSession(); if (!s.data.session) return;
      var u = s.data.session.user, age = (Date.now() - new Date(u.created_at).getTime()) / 864e5;
      if (age > 14) { localStorage.setItem(KEY, "1"); return; }        // only for new accounts
      var left = null; try { var p = await sb.from("profiles").select("subscription_plan,subscription_expires_at").eq("id", u.id).single(); if (p.data && p.data.subscription_plan === "trial" && p.data.subscription_expires_at) left = Math.max(0, Math.ceil((new Date(p.data.subscription_expires_at) - Date.now()) / 864e5)); } catch (_) {}
      var st = document.createElement("style");
      st.textContent = ".gx-wl{position:fixed;inset:0;z-index:9500;background:rgba(3,10,9,.72);display:grid;place-items:center;padding:16px}.gx-wl-c{width:min(460px,100%);background:#0e2a27;color:#e9f5f2;border:1px solid #29e0d3;border-radius:20px;padding:22px;font:15px/1.5 system-ui,sans-serif;box-shadow:0 20px 60px rgba(0,0,0,.6)}.gx-wl h2{margin:0 0 4px;font-size:21px}.gx-wl-t{display:inline-block;margin:6px 0 14px;padding:6px 11px;border-radius:999px;background:rgba(34,224,171,.15);color:#22e0ab;font-weight:800;font-size:13px}.gx-wl ol{list-style:none;margin:0 0 16px;padding:0}.gx-wl li{display:flex;gap:12px;padding:10px 0;border-top:1px solid rgba(255,255,255,.08)}.gx-wl li b{flex:none;width:28px;height:28px;border-radius:50%;background:#29e0d3;color:#04211e;display:grid;place-items:center}.gx-wl li span{color:#9bb5af;display:block;font-size:13px}.gx-wl-b{display:flex;gap:10px}.gx-wl-b a,.gx-wl-b button{flex:1;text-align:center;padding:13px;border-radius:12px;border:0;font:800 15px system-ui;cursor:pointer;text-decoration:none}.gx-wl-b a{background:#29e0d3;color:#04211e}.gx-wl-b button{background:rgba(255,255,255,.08);color:#e9f5f2}";
      document.head.appendChild(st);
      var d = document.createElement("div"); d.className = "gx-wl"; d.setAttribute("role", "dialog"); d.setAttribute("aria-modal", "true");
      d.innerHTML = "<div class='gx-wl-c'><h2>Welcome to GeoNEXA 👋</h2>" + (left != null ? "<div class='gx-wl-t'>🎁 " + left + " days of free AI and reports left</div>" : "") +
        "<ol><li><b>1</b><div>Search a parcel<span>Type a UPI or tap a plot on the map.</span></div></li><li><b>2</b><div>See zoning and risks<span>Land use, area, flood and slope, in seconds.</span></div></li><li><b>3</b><div>Get your report<span>Ask the AI and download a professional PDF.</span></div></li></ol>" +
        "<div class='gx-wl-b'><a href='map-explorer.html'>Start with the map</a><button type='button'>Later</button></div></div>";
      function close() { d.remove(); try { localStorage.setItem(KEY, "1"); } catch (_) {} }
      d.querySelector("button").onclick = close; d.querySelector("a").addEventListener("click", function () { try { localStorage.setItem(KEY, "1"); } catch (_) {} });
      d.addEventListener("keydown", function (e) { if (e.key === "Escape") close(); });
      document.body.appendChild(d); d.querySelector("a").focus();
    } catch (_) {}
  });
})();
