// GeoNEXA — PWA: registers the service worker, offers "Install app" (Android/desktop) and explains Add to Home Screen (iPhone).
(function () {
  "use strict";
  if ("serviceWorker" in navigator) window.addEventListener("load", function () { navigator.serviceWorker.register("./sw.js").catch(function () {}); });
  var path = location.pathname, skip = /admin|owner|staff|login|signup|check|class-room|maintenance|emergency|404/i.test(path);
  var standalone = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  if (skip || standalone) return;
  var KEY = "gx_pwa_dismiss", dismissed = false;
  try { dismissed = Date.now() - Number(localStorage.getItem(KEY) || 0) < 7 * 864e5; } catch (_) {}
  var deferred = null;
  function css() {
    if (document.getElementById("gxPwaCss")) return;
    var s = document.createElement("style"); s.id = "gxPwaCss";
    s.textContent = ".gx-pwa{position:fixed;left:50%;transform:translateX(-50%);bottom:14px;z-index:9001;display:flex;gap:10px;align-items:center;max-width:min(520px,calc(100% - 20px));padding:11px 14px;border-radius:14px;background:#10312d;color:#e9f5f2;border:1px solid #29e0d3;box-shadow:0 8px 28px rgba(0,0,0,.45);font:600 13.5px system-ui,sans-serif}.gx-pwa img{width:34px;height:34px;border-radius:9px}.gx-pwa span{flex:1}.gx-pwa b{display:block;font-size:14px}.gx-pwa a,.gx-pwa .go{background:#29e0d3;color:#04211e;border:0;padding:9px 13px;border-radius:10px;font:800 13px system-ui;cursor:pointer}.gx-pwa .x{background:none;border:0;color:inherit;font-size:18px;opacity:.7;cursor:pointer}";
    document.head.appendChild(s);
  }
  function bar(html, withBtn) {
    if (document.querySelector(".gx-pwa")) return; css();
    var d = document.createElement("div"); d.className = "gx-pwa"; d.setAttribute("role", "dialog");
    d.innerHTML = "<img src='icon-192.png' alt=''><span>" + html + "</span>" + (withBtn ? "<button class='go' type='button'>Install</button>" : "") + "<button class='x' type='button' aria-label='Close'>×</button>";
    d.querySelector(".x").onclick = function () { d.remove(); try { localStorage.setItem(KEY, String(Date.now())); } catch (_) {} };
    if (withBtn) d.querySelector(".go").onclick = async function () { if (!deferred) return; deferred.prompt(); try { await deferred.userChoice; } catch (_) {} deferred = null; d.remove(); };
    document.body.appendChild(d);
  }
  window.addEventListener("beforeinstallprompt", function (e) { e.preventDefault(); deferred = e; window.GX_PWA_CAN_INSTALL = true; if (!dismissed) setTimeout(function () { bar("<b>Install GeoNEXA</b>Open it like an app, faster and full screen.", true); }, 4000); });
  window.addEventListener("appinstalled", function () { var b = document.querySelector(".gx-pwa"); if (b) b.remove(); });
  // iPhone / iPad Safari has no install prompt: show the manual steps once in a while
  var ios = /iphone|ipad|ipod/i.test(navigator.userAgent) && !/crios|fxios/i.test(navigator.userAgent);
  if (ios && !dismissed) window.addEventListener("load", function () { setTimeout(function () { bar("<b>Install GeoNEXA</b>Tap the Share button, then “Add to Home Screen”.", false); }, 5000); });
  window.GXInstall = function () { if (deferred) { deferred.prompt(); } else if (ios) bar("<b>Install GeoNEXA</b>Tap the Share button, then “Add to Home Screen”.", false); };
})();
