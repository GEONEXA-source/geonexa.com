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
  function dots() {
    var c = document.createElement("canvas");
    c.className = "gx-dots";
    c.setAttribute("aria-hidden", "true");
    document.body.appendChild(c);
    var x = c.getContext("2d"), W = 0, H = 0, stars = [], shoot = null, nextShoot = 0, raf = 0;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    function size() {
      W = innerWidth; H = innerHeight;
      c.width = W * dpr; c.height = H * dpr; c.style.width = W + "px"; c.style.height = H + "px";
      x.setTransform(dpr, 0, 0, dpr, 0, 0);
      var n = Math.round(Math.min(110, Math.max(40, W * H / 9000)));
      stars = [];
      for (var i = 0; i < n; i++) {
        var big = Math.random() < .12;
        stars.push({ x: Math.random() * W, y: Math.random() * H, r: big ? 1.4 + Math.random() * .9 : .4 + Math.random() * .8,
          ph: Math.random() * 6.283, sp: .5 + Math.random() * 1.6, d: (Math.random() - .5) * .05, big: big });
      }
    }
    function frame(t) {
      t = (t || 0) / 1000;
      x.clearRect(0, 0, W, H);
      for (var i = 0; i < stars.length; i++) {
        var s = stars[i];
        s.x += s.d; if (s.x < 0) s.x = W; else if (s.x > W) s.x = 0;
        var tw = .35 + .65 * (.5 + .5 * Math.sin(t * s.sp + s.ph));
        x.globalAlpha = tw * (s.big ? .95 : .7);
        x.fillStyle = "#fff";
        x.beginPath(); x.arc(s.x, s.y, s.r, 0, 6.283); x.fill();
        if (s.big) {            // soft glow + tiny cross sparkle on the bigger stars
          x.globalAlpha = tw * .22; x.beginPath(); x.arc(s.x, s.y, s.r * 3.2, 0, 6.283); x.fill();
          x.globalAlpha = tw * .5; x.fillRect(s.x - s.r * 3, s.y - .4, s.r * 6, .8); x.fillRect(s.x - .4, s.y - s.r * 3, .8, s.r * 6);
        }
      }
      if (!shoot && t > nextShoot) {
        shoot = { x: Math.random() * W * .8 + W * .15, y: Math.random() * H * .35, vx: 7 + Math.random() * 4, vy: 3.2 + Math.random() * 2, life: 0 };
      }
      if (shoot) {
        shoot.x += shoot.vx; shoot.y += shoot.vy; shoot.life++;
        var g = x.createLinearGradient(shoot.x, shoot.y, shoot.x - shoot.vx * 9, shoot.y - shoot.vy * 9);
        g.addColorStop(0, "rgba(255,255,255,.95)"); g.addColorStop(1, "rgba(255,255,255,0)");
        x.globalAlpha = Math.max(0, 1 - shoot.life / 55); x.strokeStyle = g; x.lineWidth = 1.6;
        x.beginPath(); x.moveTo(shoot.x, shoot.y); x.lineTo(shoot.x - shoot.vx * 9, shoot.y - shoot.vy * 9); x.stroke();
        if (shoot.life > 55 || shoot.x > W + 80 || shoot.y > H + 80) { shoot = null; nextShoot = t + 6 + Math.random() * 9; }
      }
      x.globalAlpha = 1;
      raf = requestAnimationFrame(frame);
    }
    size(); nextShoot = 3; raf = requestAnimationFrame(frame);
    var tt; window.addEventListener("resize", function () { clearTimeout(tt); tt = setTimeout(size, 200); });
    document.addEventListener("visibilitychange", function () { cancelAnimationFrame(raf); if (!document.hidden) raf = requestAnimationFrame(frame); });
  }
  if (document.body) dots(); else document.addEventListener("DOMContentLoaded", dots);
})();
