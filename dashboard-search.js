/* Dashboard top search: jump to any page or setting, or send a place name to Map Explorer. */
(function () {
  var input = document.getElementById("globalSearch"); if (!input) return;
  var ITEMS = [
    ["Dashboard", "dashboard.html", "home overview"],
    ["Map Explorer", "map-explorer.html", "map parcel upi land plot location"],
    ["Property Analysis", "property-analysis.html", "analysis parcels district suitability"],
    ["Reports", "reports.html", "report pdf transactions generated"],
    ["Saved Properties", "saved-properties.html", "saved bookmarks favourites favorites"],
    ["Marketplace", "marketplace.html", "buy sell land listings market"],
    ["Notaires", "notaires.html", "notary notaire directory legal"],
    ["Find an Engineer", "engineers.html", "engineer surveyor verified hire"],
    ["QS Tracker", "qs-tracker.html", "quantity surveying budget progress cost"],
    ["BOQ & Drawing AI", "boq.html", "boq bill quantities drawings estimate"],
    ["Alerts", "alerts.html", "alerts notifications disputes risk"],
    ["GeoNEXA AI", "ai-assistant.html", "ai assistant ask chat question"],
    ["Community", "community.html", "community public chat group"],
    ["Messages", "messages.html", "messages chat inbox"],
    ["Subscription", "subscription.html", "plan billing pay upgrade price weekly monthly annual"],
    ["Settings", "settings.html", "settings account profile"],
    ["Settings — Change password", "settings.html", "password security change"],
    ["Settings — Language", "settings.html", "language english kinyarwanda french francais"],
    ["Settings — Theme & appearance", "settings.html", "theme dark light appearance accent density text size contrast"],
    ["Settings — Notifications", "settings.html", "notifications email sms weather"],
    ["Settings — Map defaults", "settings.html", "default zoom layer units currency"]
  ];
  var box = document.createElement("div");
  box.className = "gx-gsearch"; box.setAttribute("role", "listbox"); box.hidden = true;
  document.body.appendChild(box);
  var cur = [], sel = 0;

  function visibleLink(href) {
    var a = document.querySelector('.sidebar a[href^="' + href + '"]');
    return !a || a.style.display !== "none";    // hide pages that are switched off for this account
  }
  function esc(t) { return t.replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function place() {
    var r = input.getBoundingClientRect();
    box.style.left = r.left + "px"; box.style.top = (r.bottom + 6) + "px"; box.style.width = Math.max(r.width, 280) + "px";
  }
  function render() {
    var q = input.value.trim().toLowerCase();
    if (!q) { box.hidden = true; return; }
    var words = q.split(/\s+/);
    cur = ITEMS.filter(function (it) {
      var hay = (it[0] + " " + it[2]).toLowerCase();
      return visibleLink(it[1]) && words.every(function (w) { return hay.indexOf(w) >= 0; });
    }).slice(0, 6).map(function (it) { return { label: it[0], href: it[1], kind: "Go to" }; });
    cur.push({ label: "Search “" + input.value.trim() + "” on the map", href: "map-explorer.html?q=" + encodeURIComponent(input.value.trim()), kind: "Place", place: true });
    sel = 0; paint(); place(); box.hidden = false;
  }
  function paint() {
    box.innerHTML = cur.map(function (c, i) {
      return '<a role="option" href="' + c.href + '" data-i="' + i + '" class="' + (i === sel ? "on" : "") + (c.place ? " place" : "") + '"><span>' + esc(c.label) + '</span><small>' + c.kind + '</small></a>';
    }).join("");
  }
  input.addEventListener("input", render);
  input.addEventListener("focus", function () { if (input.value.trim()) render(); });
  input.addEventListener("keydown", function (e) {
    if (box.hidden) return;
    if (e.key === "ArrowDown") { sel = (sel + 1) % cur.length; paint(); e.preventDefault(); }
    else if (e.key === "ArrowUp") { sel = (sel - 1 + cur.length) % cur.length; paint(); e.preventDefault(); }
    else if (e.key === "Enter") { e.preventDefault(); if (cur[sel]) location.href = cur[sel].href; }
    else if (e.key === "Escape") { box.hidden = true; }
  });
  document.addEventListener("click", function (e) { if (e.target !== input && !box.contains(e.target)) box.hidden = true; });
  window.addEventListener("resize", function () { if (!box.hidden) place(); });
})();
