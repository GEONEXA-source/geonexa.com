// GeoNEXA — Rwanda administrative boundaries (country, province, district, sector, cell, village).
// Drawn on top of every basemap (Street, Satellite, Terrain, Dark) and in the 3D map.
// Data: data/admin/*.json (GADM-style shapefile converted). Big levels load per district, only for the area on screen.
(function () {
  var BASE = "data/admin/";
  var LV = [
    { k: 0, name: "Country", c: "#ff2d6f", w: 3.6, min: 0, file: "adm0.json" },
    { k: 1, name: "Province", c: "#ff9f1c", w: 2.6, min: 0, file: "adm1.json" },
    { k: 2, name: "District", c: "#ffe14d", w: 2.0, min: 7, file: "adm2.json" },
    { k: 3, name: "Sector", c: "#22d3ee", w: 1.4, min: 10, file: "adm3.json" },
    { k: 4, name: "Cell", c: "#5eead4", w: 1.1, min: 12, dir: "adm4/", dash: "5 4" },
    { k: 5, name: "Village", c: "#e9d5ff", w: 0.9, min: 14, dir: "adm5/", dash: "2 4" }
  ];
  var cache = {}, on = {}, layers = {}, dist = null, map, pane, rend, pop, btn, shown = {};
  try { on = JSON.parse(localStorage.getItem("gx_bounds") || "null") || {}; } catch (_) {}
  LV.forEach(function (l) { if (on[l.k] === undefined) on[l.k] = l.k <= 3; });
  function save() { try { localStorage.setItem("gx_bounds", JSON.stringify(on)); } catch (_) {} }

  function get(url) { // one download per file, shared by 2D and 3D
    if (!cache[url]) cache[url] = fetch(url).then(function (r) { if (!r.ok) throw new Error(url + " " + r.status); return r.json(); }).catch(function (e) { delete cache[url]; throw e; });
    return cache[url];
  }
  function districts() { // names + bounds, from the small district file
    if (!dist) dist = get(BASE + "adm2.json").then(function (g) {
      return g.features.map(function (f) { var b = L.geoJSON(f).getBounds(); return { n: f.properties.n, b: b }; });
    });
    return dist;
  }
  function fileOf(n) { return n.replace(/ /g, "_") + ".json"; }
  // every file a level needs for the current view
  function need(l, bounds) {
    if (!l.dir) return Promise.resolve([BASE + l.file]);
    return districts().then(function (ds) { return ds.filter(function (d) { return d.b.intersects(bounds); }).map(function (d) { return BASE + l.dir + fileOf(d.n); }); });
  }
  function label(p) { return [p.n, p.c && p.s, p.s && p.d, p.d].filter(Boolean).filter(function (x, i, a) { return a.indexOf(x) === i; }).join(" · "); }

  function draw(l, url) {
    if (layers[url]) return;
    layers[url] = { lv: l.k, layer: null };
    get(url).then(function (g) {
      if (!layers[url]) return;
      var ly = L.geoJSON(g, { pane: "gxb", renderer: rend, interactive: false, style: { color: l.c, weight: l.w, opacity: 0.95, fill: false, dashArray: l.dash || null, lineJoin: "round" } });
      layers[url].layer = ly; if (visible(l)) ly.addTo(map);
    }).catch(function (e) { delete layers[url]; console.warn("boundaries", e.message); });
  }
  function visible(l) { return on[l.k] && map.getZoom() >= l.min; }
  function refresh() {
    if (!map) return;
    var b = map.getBounds().pad(0.15);
    LV.forEach(function (l) {
      if (!visible(l)) { Object.keys(layers).forEach(function (u) { var e = layers[u]; if (e.lv === l.k && e.layer && map.hasLayer(e.layer)) map.removeLayer(e.layer); }); return; }
      need(l, b).then(function (urls) {
        urls.forEach(function (u) { draw(l, u); var e = layers[u]; if (e && e.layer && !map.hasLayer(e.layer)) e.layer.addTo(map); });
      }).catch(function () {});
    });
    status();
  }
  function status() {
    if (!pop) return;
    var z = map.getZoom();
    pop.querySelectorAll("[data-l]").forEach(function (r) {
      var l = LV[+r.dataset.l]; r.querySelector("input").checked = !!on[l.k];
      r.querySelector("small").textContent = z < l.min ? "zoom in" : "";
    });
  }

  function ui() {
    var T = window.GX_TOOLS; if (!T) return;
    var icon = '<svg class="gx-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7l5-3 6 3 5-3v13l-5 3-6-3-5 3V7z"/><path d="M9 4v13M15 7v13"/></svg>';
    pop = T.popup("gxBoundPop");
    pop.innerHTML = "<div style='font-weight:700;margin:2px 4px 6px'>Boundaries</div>" + LV.map(function (l, i) {
      return "<label data-l='" + i + "' class='gx-base' style='cursor:pointer'><i style='background:none;border:0;border-top:3px " + (l.dash ? "dashed" : "solid") + " " + l.c + ";border-radius:0;height:0;margin:12px 0'></i><span style='flex:1'>" + l.name + "</span><small style='opacity:.6'></small><input type='checkbox' style='accent-color:#14b8a6;width:16px;height:16px'></label>";
    }).join("");
    pop.querySelectorAll("input").forEach(function (inp, i) {
      inp.addEventListener("change", function () { on[LV[i].k] = inp.checked; save(); refresh(); window.dispatchEvent(new CustomEvent("gx-bounds")); });
    });
    btn = T.add(icon, "Boundaries", function () { var s = !pop.classList.contains("show"); T.closePops(); pop.classList.toggle("show", s); });
    status();
  }

  function init(m) {
    map = m;
    pane = map.createPane("gxb"); pane.style.zIndex = 420; pane.style.pointerEvents = "none";
    pane.style.filter = "drop-shadow(0 0 1.5px rgba(0,0,0,.85))"; // dark edge so lines read on satellite and light maps
    rend = L.canvas({ pane: "gxb", padding: 0.3 });
    map.on("moveend zoomend", refresh);
    if (window.GX_TOOLS) ui(); else window.addEventListener("gx-tools-ready", ui, { once: true });
    refresh();
  }

  window.GX_BOUNDS = {
    levels: LV, base: BASE, on: function () { return on; },
    // for the 3D map: the files a level needs for a lng/lat box
    files: function (l, bounds) { return need(l, bounds); },
    get: get
  };

  var tries = 0;
  (function wait() {
    if (window.L && typeof explorerMap !== "undefined" && explorerMap) return init(explorerMap);
    if (++tries < 100) setTimeout(wait, 100);
  })();
})();
