// GeoNEXA AI — Map Explorer smart controls: basemaps, locate me, measure, reset view, live coordinates.
// One toolbar on the right; other scripts (raster-layers.js) add their buttons with GX_TOOLS.add().
(function () {
  var I = {
    layers: '<path d="M12 3 3 8l9 5 9-5-9-5Z"/><path d="m3 12 9 5 9-5"/><path d="m3 16 9 5 9-5"/>',
    base: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M3 9h18M9 21V9"/>',
    locate: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/><circle cx="12" cy="12" r="7"/>',
    measure: '<path d="m3 17 4 4L21 7l-4-4L3 17Z"/><path d="m7 13 2 2M10 10l2 2M13 7l2 2"/>',
    reset: '<path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/>',
    undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
    close: '<path d="M18 6 6 18M6 6l12 12"/>'
  };
  function svg(k) { return '<svg class="gx-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + I[k] + '</svg>'; }

  var BASES = {
    street: { name: "Street", url: "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", max: 18, att: "&copy; OpenStreetMap contributors" },
    satellite: { name: "Satellite", url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", max: 18, att: "Imagery &copy; Esri" },
    topo: { name: "Terrain", url: "https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png", max: 17, att: "&copy; OpenTopoMap, OpenStreetMap" },
    dark: { name: "Dark", url: "https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png", max: 19, att: "&copy; OpenStreetMap, &copy; CARTO" }
  };

  var css = document.createElement("style");
  css.textContent =
    ".gx-tools{position:absolute;top:12px;right:12px;z-index:650;display:flex;flex-direction:column;gap:8px}" +
    ".gx-tool{width:42px;height:42px;border-radius:13px;display:flex;align-items:center;justify-content:center;cursor:pointer;color:#e8eef2;background:rgba(14,20,28,.82);border:1px solid rgba(255,255,255,.16);-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px);box-shadow:0 6px 18px rgba(0,0,0,.35);padding:0;transition:background .15s,border-color .15s,color .15s}" +
    ".gx-tool:hover{background:rgba(20,184,166,.22);border-color:rgba(20,184,166,.6)}" +
    ".gx-tool.on{background:#14b8a6;color:#04201b;border-color:#14b8a6}" +
    ".gx-tool .gx-ic{width:20px;height:20px}" +
    ".gx-pop{position:absolute;top:12px;right:62px;z-index:660;display:none;min-width:170px;padding:8px;border-radius:14px;color:#e8eef2;font:13px Inter,system-ui,sans-serif;background:rgba(14,20,28,.9);border:1px solid rgba(255,255,255,.16);-webkit-backdrop-filter:blur(18px);backdrop-filter:blur(18px);box-shadow:0 14px 40px rgba(0,0,0,.5)}" +
    ".gx-pop.show{display:block}" +
    ".gx-base{display:flex;align-items:center;gap:10px;width:100%;padding:8px 10px;border:0;border-radius:10px;background:transparent;color:inherit;font:600 13px inherit;cursor:pointer;text-align:left}" +
    ".gx-base:hover{background:rgba(20,184,166,.16)}.gx-base.on{background:rgba(20,184,166,.24)}" +
    ".gx-base i{width:26px;height:26px;border-radius:8px;border:1px solid rgba(255,255,255,.2);flex:none}" +
    ".gx-pill{position:absolute;z-index:640;padding:7px 12px;border-radius:999px;font:600 12px Inter,system-ui,sans-serif;color:#e8eef2;background:rgba(14,20,28,.86);border:1px solid rgba(255,255,255,.16);-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px)}" +
    ".gx-coord{right:12px;bottom:30px;display:none;font-variant-numeric:tabular-nums;color:#9fb0bd}" +
    "@media (hover:hover){.gx-coord{display:block}.gx-coord:empty{display:none}}" +
    ".gx-measure{top:60px;left:50%;transform:translateX(-50%);display:none;align-items:center;gap:10px;white-space:nowrap}" +
    ".gx-measure.show{display:flex}.gx-measure b{color:#2dd4bf}" +
    ".gx-measure button{border:0;background:rgba(255,255,255,.1);color:inherit;border-radius:8px;padding:4px 8px;font:600 12px inherit;cursor:pointer;display:inline-flex;gap:4px;align-items:center}" +
    ".gx-measure button:hover{background:rgba(20,184,166,.3)}.gx-measure .gx-ic{width:14px;height:14px}" +
    ".gx-dot{width:12px;height:12px;border-radius:50%;background:#14b8a6;border:2px solid #fff}" +
    "html[data-theme=light] .gx-tool,html[data-theme=light] .gx-pop,html[data-theme=light] .gx-pill{color:#0f1720;background:rgba(255,255,255,.9);border-color:rgba(15,23,32,.14)}" +
    "html[data-theme=light] .gx-tool.on{color:#04201b;background:#14b8a6}" +
    "@media (max-width:600px){.gx-tool{width:40px;height:40px}.gx-pop{right:58px}.gx-measure{top:56px;max-width:calc(100vw - 80px);white-space:normal}}";
  document.head.appendChild(css);

  var map, area, bar, pop, curBase = null, baseKey = "street", baseLayer = null;
  var tools = [];

  function stop(el) {
    ["click", "dblclick", "mousedown", "touchstart", "wheel"].forEach(function (ev) { el.addEventListener(ev, function (e) { e.stopPropagation(); }); });
  }
  function add(iconHtml, label, fn, opts) {
    var b = document.createElement("button");
    b.type = "button"; b.className = "gx-tool"; b.title = label; b.setAttribute("aria-label", label);
    b.innerHTML = iconHtml; stop(b);
    b.addEventListener("click", function (e) { fn(b, e); });
    (opts && opts.first ? bar.insertBefore(b, bar.firstChild) : bar.appendChild(b));
    return b;
  }
  function popup(id) {
    var p = document.createElement("div"); p.className = "gx-pop"; p.id = id; stop(p); area.appendChild(p); return p;
  }
  function closePops(except) { var a = document.querySelectorAll(".gx-pop"); for (var i = 0; i < a.length; i++) if (a[i] !== except) a[i].classList.remove("show"); }

  /* ---------- basemaps ---------- */
  function setBase(key) {
    var b = BASES[key] || BASES.street; baseKey = BASES[key] ? key : "street";
    if (baseLayer) map.removeLayer(baseLayer);
    baseLayer = L.tileLayer(b.url, { attribution: b.att, maxZoom: b.max, subdomains: "abc", keepBuffer: 8, updateWhenZooming: false, updateWhenIdle: true, zIndex: 0 }).addTo(map);
    try { localStorage.setItem("gx_basemap", baseKey); } catch (_) {}
    window.dispatchEvent(new CustomEvent("gx-basemap", { detail: baseKey }));
    var bs = document.querySelectorAll(".gx-base");
    for (var i = 0; i < bs.length; i++) bs[i].classList.toggle("on", bs[i].dataset.k === baseKey);
  }

  /* ---------- measure ---------- */
  var pts = [], line = null, poly = null, dots = [], measuring = false, mBox, mBtn;
  function fmtLen(m) { return m >= 1000 ? (m / 1000).toFixed(2) + " km" : Math.round(m) + " m"; }
  function fmtArea(a) { return a >= 1e6 ? (a / 1e6).toFixed(2) + " km²" : a >= 1e4 ? (a / 1e4).toFixed(2) + " ha" : Math.round(a) + " m²"; }
  function areaOf(ll) { // spherical polygon area, m²
    var R = 6378137, s = 0, n = ll.length;
    for (var i = 0; i < n; i++) {
      var p1 = ll[i], p2 = ll[(i + 1) % n];
      s += (p2.lng - p1.lng) * Math.PI / 180 * (2 + Math.sin(p1.lat * Math.PI / 180) + Math.sin(p2.lat * Math.PI / 180));
    }
    return Math.abs(s * R * R / 2);
  }
  function drawMeasure() {
    if (line) { map.removeLayer(line); line = null; } if (poly) { map.removeLayer(poly); poly = null; }
    if (pts.length > 1) line = L.polyline(pts, { color: "#14b8a6", weight: 3, dashArray: "6 6" }).addTo(map);
    if (pts.length > 2) poly = L.polygon(pts, { color: "#14b8a6", weight: 1, fillOpacity: .15, interactive: false }).addTo(map);
    var d = 0; for (var i = 1; i < pts.length; i++) d += pts[i - 1].distanceTo(pts[i]);
    var t = !pts.length ? "Tap the map to start measuring" : pts.length === 1 ? "Tap another point" : "Distance <b>" + fmtLen(d) + "</b>" + (pts.length > 2 ? " · Area <b>" + fmtArea(areaOf(pts)) + "</b>" : "");
    mBox.querySelector(".gx-m-txt").innerHTML = t;
  }
  function clearMeasure() {
    pts = []; dots.forEach(function (m) { map.removeLayer(m); }); dots = [];
    if (line) { map.removeLayer(line); line = null; } if (poly) { map.removeLayer(poly); poly = null; }
  }
  function setMeasure(on) {
    measuring = on; window.gxMeasuring = on;
    mBtn.classList.toggle("on", on); mBox.classList.toggle("show", on);
    map.getContainer().style.cursor = on ? "crosshair" : "";
    if (on) { closePops(); drawMeasure(); } else clearMeasure();
  }

  function init(m) {
    map = m; area = document.querySelector(".map-area") || document.body;
    bar = document.createElement("div"); bar.className = "gx-tools"; stop(bar); area.appendChild(bar);

    // basemap
    var bp = popup("gxBasePop");
    bp.innerHTML = Object.keys(BASES).map(function (k) {
      var bg = { street: "#e8e4d8", satellite: "linear-gradient(135deg,#355e3b,#7a6a4f)", topo: "linear-gradient(135deg,#b5c99a,#d9c9a3)", dark: "#1a2028" }[k];
      return '<button class="gx-base" type="button" data-k="' + k + '"><i style="background:' + bg + '"></i>' + BASES[k].name + "</button>";
    }).join("");
    bp.addEventListener("click", function (e) { var b = e.target.closest(".gx-base"); if (b) { setBase(b.dataset.k); bp.classList.remove("show"); } });
    add(svg("base"), "Map style", function () { var s = !bp.classList.contains("show"); closePops(); bp.classList.toggle("show", s); });
    var saved = "street"; try { saved = localStorage.getItem("gx_basemap") || "street"; } catch (_) {}
    // swap the page's default street layer for ours so we control it
    map.eachLayer(function (l) { if (l instanceof L.TileLayer) map.removeLayer(l); });
    setBase(saved);

    // locate me
    var me = null;
    add(svg("locate"), "My location", function (b) {
      if (!navigator.geolocation) return;
      b.classList.add("on");
      navigator.geolocation.getCurrentPosition(function (p) {
        b.classList.remove("on");
        var ll = [p.coords.latitude, p.coords.longitude];
        if (me) map.removeLayer(me);
        me = L.circle(ll, { radius: Math.max(p.coords.accuracy || 30, 15), color: "#14b8a6", fillOpacity: .15, weight: 2 }).addTo(map);
        map.flyTo(ll, 15);
      }, function () { b.classList.remove("on"); alert("Couldn't get your location. Allow location access for this site."); }, { enableHighAccuracy: true, timeout: 12000 });
    });

    // measure
    mBox = document.createElement("div"); mBox.className = "gx-pill gx-measure"; stop(mBox);
    mBox.innerHTML = '<span class="gx-m-txt"></span><button type="button" data-a="undo">' + svg("undo") + 'Undo</button><button type="button" data-a="done">' + svg("close") + 'Done</button>';
    area.appendChild(mBox);
    mBox.addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b) return;
      if (b.dataset.a === "undo") { pts.pop(); var d = dots.pop(); if (d) map.removeLayer(d); drawMeasure(); } else setMeasure(false);
    });
    mBtn = add(svg("measure"), "Measure distance and area", function () { setMeasure(!measuring); });
    map.on("click", function (e) {
      if (!measuring) return;
      pts.push(e.latlng);
      dots.push(L.marker(e.latlng, { interactive: false, icon: L.divIcon({ className: "", html: '<div class="gx-dot"></div>', iconSize: [12, 12], iconAnchor: [6, 6] }) }).addTo(map));
      drawMeasure();
    });

    // reset view
    add(svg("reset"), "Back to all of Rwanda", function () { map.flyToBounds([[-2.85, 28.85], [-1.04, 30.9]], { duration: .8 }); });

    // live coordinates
    var co = document.createElement("div"); co.className = "gx-pill gx-coord"; co.setAttribute("data-no-i18n", ""); area.appendChild(co);
    map.on("mousemove", function (e) { co.textContent = e.latlng.lat.toFixed(5) + ", " + e.latlng.lng.toFixed(5) + "  ·  z" + map.getZoom(); });

    map.on("click", function () { closePops(); });
    window.GX_TOOLS = { add: add, svg: svg, popup: popup, closePops: closePops, bar: bar, area: area, setBase: setBase, baseKey: function () { return baseKey; } };
    window.dispatchEvent(new CustomEvent("gx-tools-ready"));
  }

  var tries = 0;
  (function wait() {
    if (typeof explorerMap !== "undefined" && explorerMap && window.L) return init(explorerMap);
    if (++tries < 100) setTimeout(wait, 100);
  })();
})();
