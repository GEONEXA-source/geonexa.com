// GeoNEXA AI — 3D view for Map Explorer: tilt the map over real terrain (hills and valleys),
// with satellite imagery and the parcel outlines. Press the 3D button again to go back to 2D.
(function () {
  var LIB_JS = ["https://cdn.jsdelivr.net/npm/maplibre-gl@4.7.1/dist/maplibre-gl.js", "https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.js"];
  var LIB_CSS = "https://cdn.jsdelivr.net/npm/maplibre-gl@4.7.1/dist/maplibre-gl.css";
  var SRC = {
    satellite: { t: ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"], max: 18, name: "Satellite" },
    street: { t: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"], max: 18, name: "Street" },
    topo: { t: ["https://a.tile.opentopomap.org/{z}/{x}/{y}.png"], max: 17, name: "Topo" }
  };
  var lmap, area, gl = null, box, btn, on = false, base = "satellite", exag = 1.8, orbit = 0, ui, marker;

  var css = document.createElement("style");
  css.textContent =
    ".gx3d{position:absolute;inset:0;z-index:1001;background:#0b1117}.gx3d .maplibregl-ctrl-top-right{top:auto;bottom:70px}" +
    ".map-area.gx-3d .gx-tools{z-index:1100}.map-area.gx-3d .gx-pill{z-index:1090}.map-area.gx-3d .gx-plegend,.map-area.gx-3d .gx-phint{display:none!important}" +
    ".gx3d-ui{position:absolute;left:12px;bottom:34px;z-index:5;display:flex;flex-direction:column;gap:6px;font:600 12px Inter,system-ui,sans-serif}" +
    ".gx3d-ui div{display:flex;gap:4px;flex-wrap:wrap;padding:5px;border-radius:12px;background:rgba(14,20,28,.88);border:1px solid rgba(255,255,255,.14)}" +
    ".gx3d-ui b{color:#8b99a6;font-weight:600;align-self:center;padding:0 4px}" +
    ".gx3d-ui button{border:0;border-radius:8px;padding:6px 10px;background:transparent;color:#e8eef2;font:inherit;cursor:pointer}.gx3d-ui button.on{background:#14b8a6;color:#04201b}" +
    ".gx3d-note{position:absolute;top:12px;left:12px;right:70px;z-index:5;padding:7px 12px;border-radius:12px;background:rgba(14,20,28,.88);color:#e8eef2;font:12px Inter,system-ui,sans-serif;border:1px solid rgba(255,255,255,.14);max-width:420px}" +
    "@media(max-width:600px){.gx3d-ui{bottom:26px;right:64px}}";
  document.head.appendChild(css);

  function loadScript(urls, test) {
    return new Promise(function (res, rej) {
      if (test()) return res();
      var i = 0; (function next() {
        if (i >= urls.length) return rej(new Error("Couldn't load the 3D tools. Check your internet and try again."));
        var s = document.createElement("script"); s.src = urls[i++]; s.onload = function () { test() ? res() : next(); }; s.onerror = next; document.head.appendChild(s);
      })();
    });
  }
  function style() {
    var b = SRC[base], st = {
      version: 8,
      sources: {
        base: { type: "raster", tiles: b.t, tileSize: 256, maxzoom: b.max, attribution: "Imagery/Map data © Esri, OpenStreetMap, OpenTopoMap" },
        dem: { type: "raster-dem", tiles: ["https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"], tileSize: 256, maxzoom: 14, encoding: "terrarium" }
      },
      layers: [{ id: "bg", type: "background", paint: { "background-color": "#0b1117" } }, { id: "base", type: "raster", source: "base" }]
    };
    return st;
  }
  function empty() { return { type: "FeatureCollection", features: [] }; }
  function data() {
    var sel = empty(), oth = empty();
    try { if (typeof explorerBoundaryLayer !== "undefined" && explorerBoundaryLayer) sel = explorerBoundaryLayer.toGeoJSON(); } catch (_) {}
    try {
      var P = window.GX_PARCELS, ly = P && P.layer();
      if (ly) { var g = ly.toGeoJSON(); g.features.forEach(function (f) { f.properties = Object.assign({}, f.properties, { c: P.color(f.properties.land_use) }); }); oth = g; }
    } catch (_) {}
    return { sel: sel, oth: oth };
  }
  function addOverlays() {
    var d = data();
    gl.addSource("oth", { type: "geojson", data: d.oth });
    gl.addSource("sel", { type: "geojson", data: d.sel });
    gl.addLayer({ id: "oth-fill", type: "fill", source: "oth", paint: { "fill-color": ["get", "c"], "fill-opacity": 0.28 } });
    gl.addLayer({ id: "oth-line", type: "line", source: "oth", paint: { "line-color": "#ffe14d", "line-width": 1.4 } });
    gl.addLayer({ id: "sel-3d", type: "fill-extrusion", source: "sel", paint: { "fill-extrusion-color": "#ff8c00", "fill-extrusion-height": 10, "fill-extrusion-opacity": 0.78 } });
    gl.addLayer({ id: "sel-line", type: "line", source: "sel", paint: { "line-color": "#ff8c00", "line-width": 3 } });
  }
  function setTerrain() { gl.setTerrain({ source: "dem", exaggeration: exag }); }

  function uiHtml() {
    var h = "<div><b>Map</b>" + Object.keys(SRC).map(function (k) { return "<button data-b='" + k + "'" + (k === base ? " class='on'" : "") + ">" + SRC[k].name + "</button>"; }).join("") + "</div>";
    h += "<div><b>Terrain</b>" + [[1, "True"], [1.8, "×2"], [3, "×3"]].map(function (x) { return "<button data-e='" + x[0] + "'" + (x[0] === exag ? " class='on'" : "") + ">" + x[1] + "</button>"; }).join("") + "</div>";
    h += "<div><button data-o='1' class='" + (orbit ? "on" : "") + "'>⟳ Orbit</button><button data-v='flat'>Top view</button><button data-v='tilt'>Tilt 65°</button></div>";
    return h;
  }
  function wire() {
    ui.innerHTML = uiHtml();
    ui.querySelectorAll("[data-b]").forEach(function (b) {
      b.onclick = function () {
        base = b.dataset.b; var s = gl.getSource("base"), c = gl.getCenter(), z = gl.getZoom(), p = gl.getPitch(), br = gl.getBearing();
        gl.removeLayer("base"); gl.removeSource("base");
        gl.addSource("base", { type: "raster", tiles: SRC[base].t, tileSize: 256, maxzoom: SRC[base].max });
        gl.addLayer({ id: "base", type: "raster", source: "base" }, "oth-fill"); wire();
      };
    });
    ui.querySelectorAll("[data-e]").forEach(function (b) { b.onclick = function () { exag = +b.dataset.e; setTerrain(); wire(); }; });
    ui.querySelectorAll("[data-v]").forEach(function (b) { b.onclick = function () { gl.easeTo({ pitch: b.dataset.v === "flat" ? 0 : 65, bearing: b.dataset.v === "flat" ? 0 : gl.getBearing(), duration: 700 }); }; });
    ui.querySelector("[data-o]").onclick = function () { orbit = orbit ? 0 : 1; wire(); if (orbit) spin(); };
  }
  function spin() {
    if (!orbit || !gl) return;
    gl.setBearing(gl.getBearing() + 0.18); requestAnimationFrame(spin);
  }

  async function enter() {
    btn.classList.add("on"); btn.disabled = true; if (window.GX_REPORT) GX_REPORT("map_3d");
    try {
      if (!document.querySelector("link[data-gl3d]")) { var l = document.createElement("link"); l.rel = "stylesheet"; l.href = LIB_CSS; l.setAttribute("data-gl3d", ""); document.head.appendChild(l); }
      await loadScript(LIB_JS, function () { return window.maplibregl; });
    } catch (e) { btn.classList.remove("on"); btn.disabled = false; alert(e.message); return; }
    btn.disabled = false; on = true;
    area.classList.add("gx-3d");
    box = document.createElement("div"); box.className = "gx3d"; area.appendChild(box);
    var c = lmap.getCenter();
    gl = new maplibregl.Map({ container: box, style: style(), center: [c.lng, c.lat], zoom: Math.max(1, lmap.getZoom() - 1), pitch: 62, bearing: -18, maxPitch: 80, maxZoom: 20, attributionControl: { compact: true } });
    gl.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "top-right");
    ui = document.createElement("div"); ui.className = "gx3d-ui"; box.appendChild(ui);
    var note = document.createElement("div"); note.className = "gx3d-note"; note.textContent = "3D view. Drag to rotate, pinch to zoom, two fingers up/down to tilt. Data layers (rasters) show in 2D.";
    box.appendChild(note); setTimeout(function () { note.style.display = "none"; }, 7000);
    gl.on("load", function () {
      addOverlays(); setTerrain();
      if (typeof currentSelection !== "undefined" && currentSelection) marker = new maplibregl.Marker({ color: "#ff8c00" }).setLngLat([currentSelection.lng, currentSelection.lat]).addTo(gl);
      wire();
    });
    gl.on("error", function (e) { console.warn("3D", e && e.error && e.error.message); });
  }
  function leave() {
    on = false; orbit = 0; btn.classList.remove("on");
    if (gl) { var c = gl.getCenter(), z = gl.getZoom(); try { gl.remove(); } catch (_) {} gl = null; lmap.setView([c.lat, c.lng], Math.round(z + 1), { animate: false }); }
    if (box) { box.remove(); box = null; }
    area.classList.remove("gx-3d");
  }

  function init() {
    lmap = explorerMap; area = GX_TOOLS.area;
    var ic = '<svg class="gx-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3 9 5v8l-9 5-9-5V8l9-5Z"/><path d="m3 8 9 5 9-5M12 13v8"/></svg>';
    btn = GX_TOOLS.add(ic, "3D view", function () { on ? leave() : enter(); });
    btn.insertAdjacentHTML("beforeend", "<span style='position:absolute;font:800 8px Inter,sans-serif;bottom:3px;right:5px'>3D</span>"); btn.style.position = "relative";
  }
  // the admin can switch this function off (hidden for users, still visible to admins and chosen testers)
  function start() { if (window.GX_FEATURES) GX_FEATURES.ready(function (f) { if (f.on("map_3d")) init(); }); else init(); }
  if (window.GX_TOOLS) start(); else window.addEventListener("gx-tools-ready", start, { once: true });
})();
