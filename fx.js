// GeoNEXA — decorative effects: page fade between pages, tap ripple, floating map dots.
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

  // ---- Floating map dots (one light canvas behind the page) ----
  if ((navigator.hardwareConcurrency || 4) <= 2) return;
  function dots() {
    var c = document.createElement("canvas");
    c.className = "gx-dots";
    c.setAttribute("aria-hidden", "true");
    document.body.appendChild(c);
    var x = c.getContext("2d"), W = 0, H = 0, pts = [], raf = 0;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    function size() {
      W = innerWidth; H = innerHeight;
      c.width = W * dpr; c.height = H * dpr; c.style.width = W + "px"; c.style.height = H + "px";
      x.setTransform(dpr, 0, 0, dpr, 0, 0);
      var n = Math.round(Math.min(46, Math.max(18, W * H / 26000)));
      pts = [];
      for (var i = 0; i < n; i++) pts.push({ x: Math.random() * W, y: Math.random() * H, vx: (Math.random() - .5) * .22, vy: (Math.random() - .5) * .22, r: 1 + Math.random() * 1.6 });
    }
    function frame() {
      x.clearRect(0, 0, W, H);
      for (var i = 0; i < pts.length; i++) {
        var a = pts[i];
        a.x += a.vx; a.y += a.vy;
        if (a.x < 0 || a.x > W) a.vx *= -1;
        if (a.y < 0 || a.y > H) a.vy *= -1;
        for (var j = i + 1; j < pts.length; j++) {
          var b = pts[j], dx = a.x - b.x, dy = a.y - b.y, dd = dx * dx + dy * dy;
          if (dd < 15000) { x.strokeStyle = "rgba(34,224,171," + (0.10 * (1 - dd / 15000)).toFixed(3) + ")"; x.lineWidth = 1; x.beginPath(); x.moveTo(a.x, a.y); x.lineTo(b.x, b.y); x.stroke(); }
        }
        x.fillStyle = "rgba(34,224,171,.32)"; x.beginPath(); x.arc(a.x, a.y, a.r, 0, 6.283); x.fill();
      }
      raf = requestAnimationFrame(frame);
    }
    size(); frame();
    var t; window.addEventListener("resize", function () { clearTimeout(t); t = setTimeout(size, 200); });
    document.addEventListener("visibilitychange", function () { cancelAnimationFrame(raf); if (!document.hidden) frame(); });
  }
  if (document.body) dots(); else document.addEventListener("DOMContentLoaded", dots);
})();
