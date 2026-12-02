// GeoNEXA AI — page transition (fade) (leaving side). Entering side is CSS in responsive.css.
(function () {
  if (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  var root = document.documentElement;

  // Start downloading the next page as soon as a finger/mouse is about to tap a link.
  var seen = {};
  function prefetch(a) {
    try {
      if (!a || !a.href || a.target === "_blank" || a.hasAttribute("download")) return;
      var u = new URL(a.href, location.href);
      if (u.origin !== location.origin || /^#/.test(a.getAttribute("href") || "")) return;
      if (u.pathname === location.pathname || seen[u.pathname]) return;
      if (navigator.connection && navigator.connection.saveData) return;
      seen[u.pathname] = 1;
      var l = document.createElement("link");
      l.rel = "prefetch"; l.href = u.href; l.as = "document";
      document.head.appendChild(l);
    } catch (_) {}
  }
  function linkOf(e) { return e.target.closest && e.target.closest("a[href]"); }
  document.addEventListener("touchstart", function (e) { prefetch(linkOf(e)); }, { passive: true });
  document.addEventListener("pointerdown", function (e) { prefetch(linkOf(e)); }, { passive: true });
  var hoverT;
  document.addEventListener("mouseover", function (e) {
    var a = linkOf(e); if (!a) return;
    clearTimeout(hoverT); hoverT = setTimeout(function () { prefetch(a); }, 60);
  }, { passive: true });
  // Quietly warm up the main sidebar pages once the browser is idle
  var idle = window.requestIdleCallback || function (fn) { setTimeout(fn, 1500); };
  window.addEventListener("load", function () {
    idle(function () { document.querySelectorAll(".sidebar a[href], .gx-dock a[href]").forEach(prefetch); });
  });
  window.addEventListener("pageshow", function () { root.classList.remove("gx-flip-out"); });
  document.addEventListener("click", function (e) {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    var a = e.target.closest && e.target.closest("a[href]");
    if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
    var href = a.getAttribute("href");
    if (!href || href.charAt(0) === "#" || /^(mailto:|tel:|javascript:)/i.test(href)) return;
    var u; try { u = new URL(a.href, location.href); } catch (_) { return; }
    if (u.origin !== location.origin) return;
    if (u.pathname === location.pathname && u.search === location.search) return;
    e.preventDefault();
    root.classList.add("gx-flip-out");
    setTimeout(function () { location.href = u.href; }, 90);
  });
})();
