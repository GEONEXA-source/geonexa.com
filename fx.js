// GeoNEXA — decorative effects: page fade between pages, tap ripple, night-sky stars.
// Skipped on admin/owner/staff pages, for "reduce motion", and on very weak devices.
(function () {
  var p = (location.pathname.split("/").pop() || "index.html").toLowerCase();
  if (/^(admin|staff|owner|chat-moderation|class-room|emergency|maintenance)/.test(p)) return;
  var reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduce) return;
  var root = document.documentElement;
  root.classList.add("gx-fx");

  // ---- Page transitions: fade out on link click, fade in on load ----
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest("a[href]");
    if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (a.target && a.target !== "_self") return;
    if (a.hasAttribute("download")) return;
    var u; try { u = new URL(a.href, location.href); } catch (_) { return; }
    if (u.origin !== location.origin || (u.pathname === location.pathname && u.search === location.search)) return;
    if (!/\.html?$|\/$/.test(u.pathname)) return;
    e.preventDefault();
    root.classList.add("gx-leaving");
    setTimeout(function () { location.href = u.href; }, 170);
  }, false);
  window.addEventListener("pageshow", function () { root.classList.remove("gx-leaving"); });

  // ---- Tap ripple on main buttons ----
  document.addEventListener("pointerdown", function (e) {
    var b = e.target.closest && e.target.closest("button[type=submit], .btn, .btn-solid, .btn-primary, .primary, .cta, a.btn");
    if (!b || b.disabled) return;
    var r = b.getBoundingClientRect(), d = Math.max(r.width, r.height) * 1.6;
    var s = document.createElement("span");
    s.className = "gx-ripple";
    s.style.cssText = "width:" + d + "px;height:" + d + "px;left:" + (e.clientX - r.left - d / 2) + "px;top:" + (e.clientY - r.top - d / 2) + "px";
    var cs = getComputedStyle(b);
    if (cs.position === "static") b.style.position = "relative";
    b.style.overflow = "hidden";
    b.appendChild(s);
    setTimeout(function () { s.remove(); }, 650);
  }, { passive: true });

  // ---- Night-sky stars (one light canvas over the page): white twinkling stars + an occasional shooting star ----
  if ((navigator.hardwareConcurrency || 4) <= 2) return;
  // Never draw over map pages (the map must stay clean and sharp).
  if (/^(dashboard|map-explorer|parcel|property-analysis)/.test(p) || document.querySelector("#map, .leaflet-container, .maplibregl-map, .mapboxgl-map")) return;
  function dots() {
    var c = document.createElement("canvas");
    c.className = "gx-dots";
    c.setAttribute("aria-hidden", "true");
    document.body.appendChild(c);
    var x = c.getContext("2d"), W = 0, H = 0, stars = [], shoot = null, nextShoot = 0, raf = 0;
    var dpr = Math.min(window.devicePixelRatio || 1, 3);
    var tints = ["255,255,255", "255,255,255", "255,255,255", "205,225,255", "255,244,220"];   // white, blue-white, warm
    function size() {
      W = innerWidth; H = innerHeight;
      c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); c.style.width = W + "px"; c.style.height = H + "px";
      x.setTransform(dpr, 0, 0, dpr, 0, 0);
      var n = Math.round(Math.min(140, Math.max(50, W * H / 8000)));
      stars = [];
      for (var i = 0; i < n; i++) {
        var q = Math.random(), big = q > .93, mid = q > .72;
        stars.push({ x: Math.round(Math.random() * W * dpr) / dpr, y: Math.round(Math.random() * H * dpr) / dpr,
          r: big ? 1.15 : mid ? .85 : .55, ph: Math.random() * 6.283, sp: .8 + Math.random() * 2.4,
          tint: tints[(Math.random() * tints.length) | 0], big: big, mid: mid });
      }
    }
    function frame(t) {
      t = (t || 0) / 1000;
      x.clearRect(0, 0, W, H);
      for (var i = 0; i < stars.length; i++) {
        var s = stars[i];
        // quick, uneven twinkle like atmospheric scintillation
        var tw = .55 + .45 * Math.sin(t * s.sp + s.ph) * Math.sin(t * s.sp * .37 + s.ph * 2);
        tw = Math.max(.25, Math.min(1, tw));
        x.globalAlpha = tw * (s.big ? 1 : s.mid ? .9 : .75);
        x.fillStyle = "rgb(" + s.tint + ")";
        x.beginPath(); x.arc(s.x, s.y, s.r, 0, 6.283); x.fill();      // crisp hard-edged point, no blur
        if (s.big) {                                                    // sharp 4-point diffraction spikes
          var L = 7 + 2 * tw;
          x.globalAlpha = tw * .85;
          x.fillRect(s.x - L, s.y - .35, L * 2, .7);
          x.fillRect(s.x - .35, s.y - L, .7, L * 2);
          x.globalAlpha = tw * .35;
          x.fillRect(s.x - 2.2, s.y - .2, 4.4, .4); x.fillRect(s.x - .2, s.y - 2.2, .4, 4.4);
        }
      }
      if (!shoot && t > nextShoot) {
        shoot = { x: Math.random() * W * .8 + W * .15, y: Math.random() * H * .35, vx: 9 + Math.random() * 4, vy: 4 + Math.random() * 2.2, life: 0 };
      }
      if (shoot) {
        shoot.x += shoot.vx; shoot.y += shoot.vy; shoot.life++;
        var tx = shoot.x - shoot.vx * 11, ty = shoot.y - shoot.vy * 11;
        var g = x.createLinearGradient(shoot.x, shoot.y, tx, ty);
        g.addColorStop(0, "rgba(255,255,255,1)"); g.addColorStop(.25, "rgba(220,235,255,.55)"); g.addColorStop(1, "rgba(200,225,255,0)");
        var fade = Math.max(0, 1 - shoot.life / 55);
        x.globalAlpha = fade; x.strokeStyle = g; x.lineWidth = 1.1; x.lineCap = "round";
        x.beginPath(); x.moveTo(shoot.x, shoot.y); x.lineTo(tx, ty); x.stroke();
        x.fillStyle = "#fff"; x.beginPath(); x.arc(shoot.x, shoot.y, 1.3, 0, 6.283); x.fill();   // sharp bright head
        if (shoot.life > 55 || shoot.x > W + 80 || shoot.y > H + 80) { shoot = null; nextShoot = t + 5; }
      }
      x.globalAlpha = 1;
      raf = requestAnimationFrame(frame);
    }
    size(); nextShoot = 1; raf = requestAnimationFrame(frame);
    var tt; window.addEventListener("resize", function () { clearTimeout(tt); tt = setTimeout(size, 200); });
    document.addEventListener("visibilitychange", function () { cancelAnimationFrame(raf); if (!document.hidden) raf = requestAnimationFrame(frame); });
  }
  if (document.body) dots(); else document.addEventListener("DOMContentLoaded", dots);
})();
