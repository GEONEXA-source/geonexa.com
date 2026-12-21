// GeoNEXA legal pages: builds hero, table of contents and numbered sections from the plain page.
(function () {
  var wrap = document.querySelector(".wrap"); if (!wrap) return;
  document.body.classList.add("lg");
  var h1 = wrap.querySelector("h1"), upd = wrap.querySelector(".updated"), back = wrap.querySelector(".back");
  var pages = [["terms.html", "Terms of Service"], ["privacy.html", "Privacy Policy"], ["refund.html", "Refund Policy"]];
  var cur = location.pathname.split("/").pop() || "";
  var hero = document.createElement("header"); hero.className = "lg-hero";
  var tabs = pages.map(function (p) { return '<a href="' + p[0] + '"' + (p[0] === cur ? ' class="on"' : "") + ">" + p[1] + "</a>"; }).join("");
  hero.innerHTML = '<div class="in"><a class="lg-back" href="#" id="lgBack">← Back</a><h1></h1><span class="lg-chip"></span><nav class="lg-tabs">' + tabs + '</nav></div>' +
    '<svg class="lg-wave" viewBox="0 0 400 90" preserveAspectRatio="none" aria-hidden="true"><path d="M0 40 C 70 10, 130 70, 200 42 S 340 8, 400 38 L400 90 L0 90Z" fill="rgba(255,255,255,0.10)"><animate attributeName="d" dur="6s" repeatCount="indefinite" calcMode="spline" keyTimes="0;0.5;1" keySplines="0.45 0 0.55 1;0.45 0 0.55 1" values="M0 40 C 70 10, 130 70, 200 42 S 340 8, 400 38 L400 90 L0 90Z;M0 28 C 70 64, 130 12, 200 40 S 340 66, 400 32 L400 90 L0 90Z;M0 40 C 70 10, 130 70, 200 42 S 340 8, 400 38 L400 90 L0 90Z"/></path>' +
    '<path d="M0 62 C 90 44, 160 88, 230 66 S 340 48, 400 68 L400 90 L0 90Z" fill="#061312"/></svg>';
  hero.querySelector("h1").textContent = h1 ? h1.textContent : document.title;
  hero.querySelector(".lg-chip").textContent = upd ? upd.textContent : "";
  var h2s = [].slice.call(wrap.querySelectorAll("h2"));
  var body = document.createElement("article"); body.className = "lg-body";
  [].slice.call(wrap.childNodes).forEach(function (n) { if (n === h1 || n === upd || n === back) return; body.appendChild(n); });
  var toc = document.createElement("aside"); toc.className = "lg-toc"; toc.innerHTML = "<b>ON THIS PAGE</b>";
  h2s.forEach(function (h, i) {
    var t = h.textContent.replace(/^\s*\d+\.\s*/, ""); h.id = "s" + (i + 1);
    h.innerHTML = '<span class="n">' + (i + 1) + "</span><span></span>"; h.lastChild.textContent = t;
    var a = document.createElement("a"); a.href = "#s" + (i + 1); a.textContent = t; toc.appendChild(a);
  });
  var grid = document.createElement("div"); grid.className = "lg-grid"; grid.appendChild(toc); grid.appendChild(body);
  wrap.parentNode.insertBefore(hero, wrap); wrap.parentNode.insertBefore(grid, wrap); wrap.remove();
  document.getElementById("lgBack").addEventListener("click", function (e) {
    e.preventDefault();
    try { if (document.referrer && new URL(document.referrer).origin === location.origin) { history.back(); return; } } catch (_) {}
    location.href = "index.html";
  });
  if ("IntersectionObserver" in window) {
    var links = [].slice.call(toc.querySelectorAll("a"));
    var io = new IntersectionObserver(function (es) { es.forEach(function (e) { if (e.isIntersecting) { links.forEach(function (l) { l.classList.toggle("on", l.getAttribute("href") === "#" + e.target.id); }); } }); }, { rootMargin: "-20% 0px -70% 0px" });
    h2s.forEach(function (h) { io.observe(h); });
  }
})();
