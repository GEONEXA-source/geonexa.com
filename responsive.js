// GeoNEXA — shared mobile menu behaviour.
// On pages with a .sidebar: adds a backdrop, closes the drawer when a link is
// tapped / backdrop tapped / Escape pressed, and injects a ☰ button on pages
// that don't already have their own.
(function () {
  function init() {
    var sidebar = document.querySelector(".sidebar");
    if (!sidebar) return;

    var backdrop = document.createElement("div");
    backdrop.className = "gx-backdrop";
    document.body.appendChild(backdrop);

    var existing = document.querySelector(
      '[id*="amburger" i], [id="hamb"], [class~="hamb"], [class*="hamburger" i], [id*="menuBtn" i], [id*="menu-btn" i], [id*="menuToggle" i]'
    );

    var burger = null;
    if (!existing) {
      burger = document.createElement("button");
      burger.className = "gx-burger";
      burger.type = "button";
      burger.setAttribute("aria-label", "Open menu");
      burger.textContent = "☰";
      document.body.appendChild(burger);
      document.body.classList.add("gx-has-burger");
      burger.addEventListener("click", function () { sidebar.classList.toggle("open"); });
    }


    // ---- Floating navigation ----
    document.body.classList.add("gx-float");
    function setSide() { document.documentElement.style.setProperty("--gx-side", sidebar.offsetWidth + "px"); }
    setSide(); window.addEventListener("resize", setSide);

    var here = (location.pathname.split("/").pop() || "index.html").toLowerCase();
    var wanted = [
      ["dashboard.html", '<svg class="gx-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/></svg>', "Home"], ["map-explorer.html", '<svg class="gx-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2z"/><path d="M9 4v14M15 6v14"/></svg>', "Map"],
      ["ai-assistant.html", '<svg class="gx-ai-ic" viewBox="0 0 24 24" width="1.15em" height="1.15em" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z" fill="currentColor" fill-opacity=".18"/><path d="M18.5 15l.8 2.1 2.1.8-2.1.8-.8 2.1-.8-2.1-2.1-.8 2.1-.8z"/><path d="M5.5 15.5l.6 1.4 1.4.6-1.4.6-.6 1.4-.6-1.4-1.4-.6 1.4-.6z"/></svg>', "GeoNEXA"], ["messages.html#community", '<svg class="gx-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="3.500"/><path d="M2.500 20a6.500 6.500 0 0 1 13 0M16 4.500a3.500 3.500 0 0 1 0 7M18 14.500a6.500 6.500 0 0 1 3.500 5.500"/></svg>', "Community"], ["messages.html", '<svg class="gx-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.700 7L4 20l1.200-4.200A8 8 0 1 1 21 12z"/></svg>', "Chat"], ["alerts.html", '<svg class="gx-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 16v-5a6 6 0 0 1 12 0v5l2 2H4zM10 21h4"/></svg>', "Alerts"]
    ];
    // Admin pages: the bottom bar shows admin shortcuts (taken from the page's own sidebar) instead of the user app links
    var isAdminPage = !!sidebar.querySelector('a[href="admin-panel.html"]') && /^(admin-|chat-moderation|staff)/.test(here);
    if (isAdminPage) {
      document.body.classList.add("gx-admin");
      wanted = [];
      [["admin-panel.html", "Overview"], ["admin-approvals.html", "Approvals"], ["admin-reports.html", "Reports"], ["admin-payments.html", "Payments"], ["admin-health.html", "Health"]].forEach(function (x) {
        var l = sidebar.querySelector('a[href="' + x[0] + '"]'), sv = l && l.querySelector("svg");
        if (sv) wanted.push([x[0], sv.outerHTML, x[1]]);
      });
    }
    var dock = document.createElement("div");
    dock.className = "gx-dock";
    dock.setAttribute("role", "navigation"); dock.setAttribute("aria-label", "Quick navigation");
    var anyOn = false;
    wanted.forEach(function (w) {
      var a = document.createElement("a");
      a.href = w[0];
      a.innerHTML = '<span class="ic">' + w[1] + "</span><span>" + w[2] + "</span>";
      if (here === w[0]) { a.className = "on"; anyOn = true; }
      dock.appendChild(a);
    });
    var menu = document.createElement("button");
    menu.type = "button";
    menu.setAttribute("aria-label", "Open full menu");
    menu.innerHTML = '<span class="ic"><svg class="gx-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg></span><span>Menu</span>';
    if (!anyOn) menu.className = "on";
    menu.addEventListener("click", function () { sidebar.classList.toggle("open"); });
    dock.appendChild(menu);
    document.body.appendChild(dock);
    if (isAdminPage) {
      // hide shortcuts this person's role may not open (the page's own script hides those sidebar links)
      var trim = function () { dock.querySelectorAll("a").forEach(function (a) { var l = sidebar.querySelector('a[href="' + a.getAttribute("href") + '"]'); a.style.display = l && getComputedStyle(l).display === "none" ? "none" : ""; }); };
      trim(); setTimeout(trim, 800); setTimeout(trim, 2500); document.addEventListener("gx-access", trim);
    }

    function sync() {
      backdrop.classList.toggle("show", sidebar.classList.contains("open") && window.innerWidth <= 820);
    }
    new MutationObserver(sync).observe(sidebar, { attributes: true, attributeFilter: ["class"] });
    window.addEventListener("resize", function () {
      if (window.innerWidth > 820) sidebar.classList.remove("open");
      sync();
    });

    backdrop.addEventListener("click", function () { sidebar.classList.remove("open"); });
    sidebar.addEventListener("click", function (e) {
      if (e.target.closest("a")) sidebar.classList.remove("open");
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") sidebar.classList.remove("open");
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
