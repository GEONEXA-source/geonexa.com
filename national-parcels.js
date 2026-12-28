// GeoNEXA — National parcels (all of Rwanda) drawn from a free tile file on Cloudflare R2,
// plus UPI search from small per-sector index files. No database space used.
(function () {
  var BASE = window.GX_TILES_BASE || "https://pub-95239850bc7a4b368016a0e2a0c99938.r2.dev";
  var FILES = window.GX_TILE_FILES || ["parcels1.pmtiles"];   // add more tile files here (e.g. part 2)
  var readyRes, readyP = new Promise(function (r) { readyRes = r; });
  var MINZ = 13, map, layers = [], on = false, btn, hint, idxCache = {};

  function esc(s) { var d = document.createElement("div"); d.textContent = String(s == null ? "" : s); return d.innerHTML; }
  function sat() { return window.GX_TOOLS && GX_TOOLS.baseKey && GX_TOOLS.baseKey() === "satellite"; }

  function rules() {
    var s = sat();
    return [
      { dataLayer: "parcels", minzoom: MINZ, symbolizer: new protomapsL.PolygonSymbolizer({ fill: s ? "#ffe14d" : "#14b8a6", opacity: s ? 0.12 : 0.18 }) },
      { dataLayer: "parcels", minzoom: MINZ, symbolizer: new protomapsL.LineSymbolizer({ color: s ? "#ffe14d" : "#0f766e", width: s ? 1.4 : 1 }) }
    ];
  }
  function build() {
    return FILES.map(function (f) {
      return protomapsL.leafletLayer({ url: BASE + "/" + f, paintRules: rules(), labelRules: [], maxDataZoom: 16, pane: "overlayPane" });
    });
  }
  function show() {
    if (layers.length) return;
    layers = build(); layers.forEach(function (l) { l.addTo(map); });
  }
  function hide() { layers.forEach(function (l) { map.removeLayer(l); }); layers = []; }
  function refresh() { if (on) { hide(); show(); } }

  function toggle() {
    on = !on; btn.classList.toggle("on", on);
    if (on) { show(); upd(); } else { hide(); hint.classList.remove("show"); }
  }
  function upd() { hint.classList.toggle("show", on && map.getZoom() < MINZ); }

  function pickAt(latlng) {
    var out = null;
    layers.forEach(function (l) {
      if (out) return;
      try {
        var m = l.queryTileFeaturesDebug(latlng.lng, latlng.lat, 6);
        m.forEach(function (arr) { (arr || []).forEach(function (pf) { if (!out && pf.feature && pf.feature.props && pf.feature.props.upi) out = pf.feature.props; }); });
      } catch (e) { /* ignore */ }
    });
    return out;
  }
  function onClick(e) {
    if (!on || window.gxMeasuring || map.getZoom() < MINZ) return;
    var p = pickAt(e.latlng); if (!p) return;
    var h = "<div style='font:13px Inter,system-ui,sans-serif;min-width:170px'><b>" + esc(p.upi) + "</b>" +
      (p.village_co ? "<br><small>Village code " + esc(p.village_co) + "</small>" : "") +
      (p.status ? "<br><small>Status: " + esc(p.status) + "</small>" : "") +
      "<br><button type='button' id='gxNpAn' style='margin-top:6px;padding:5px 10px;border:0;border-radius:8px;background:#0f766e;color:#fff;font-weight:600;cursor:pointer'>Analyse this parcel</button></div>";
    L.popup({ closeButton: true }).setLatLng(e.latlng).setContent(h).openOn(map);
    setTimeout(function () {
      var b = document.getElementById("gxNpAn");
      if (b) b.onclick = function () { map.closePopup(); if (typeof selectLocation === "function") selectLocation(e.latlng.lat, e.latlng.lng, p.upi); };
    }, 0);
  }

  // ---- UPI search ----
  function norm(q) { return String(q || "").trim().replace(/[\s\\-]+/g, "/").replace(/\/+/g, "/"); }
  function isUpi(q) { return /^\d\/\d{1,2}\/\d{1,2}\/\d{1,2}\/\d+$/.test(norm(q)); }
  function pad2(x) { return ("0" + x).slice(-2); }
  async function find(q) {
    var u = norm(q); if (!isUpi(u)) return null;
    var a = u.split("/"); var key = a[0] + "-" + pad2(a[1]) + "-" + pad2(a[2]);
    var upi = a[0] + "/" + pad2(a[1]) + "/" + pad2(a[2]) + "/" + pad2(a[3]) + "/" + a[4];
    try {
      if (!idxCache[key]) { var r = await fetch(BASE + "/idx/" + key + ".json"); if (!r.ok) return null; idxCache[key] = await r.json(); }
      var c = idxCache[key][upi] || idxCache[key][u]; if (!c) return null;
      return { upi: upi, lng: c[0], lat: c[1] };
    } catch (e) { console.warn("UPI index", e); return null; }
  }
  async function go(q) {
    var f = await find(q); if (!f) return false;
    await readyP;
    if (!on) toggle();
    map.flyTo([f.lat, f.lng], 18, { duration: 1.2 });
    map.once("moveend", function () {
      L.popup().setLatLng([f.lat, f.lng]).setContent("<b>" + esc(f.upi) + "</b>").openOn(map);
      if (typeof selectLocation === "function") selectLocation(f.lat, f.lng, f.upi);
    });
    return true;
  }
  window.GX_NATIONAL = { pick: pickAt, find: find, go: go, isUpi: isUpi, toggle: toggle };

  function init() {
    if (typeof protomapsL === "undefined") { console.warn("protomaps-leaflet missing"); return; }
    map = explorerMap;
    var css = document.createElement("style");
    css.textContent = ".gx-nphint{position:absolute;left:50%;top:14px;transform:translateX(-50%);z-index:650;padding:6px 12px;border-radius:999px;background:rgba(14,20,28,.9);color:#ffd166;font:600 12px Inter,system-ui,sans-serif;display:none;white-space:nowrap}.gx-nphint.show{display:block}";
    document.head.appendChild(css);
    hint = document.createElement("div"); hint.className = "gx-nphint"; hint.textContent = "Zoom in to see all parcels"; GX_TOOLS.area.appendChild(hint);
    var ic = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/></svg>';
    btn = GX_TOOLS.add(ic, "All Rwanda parcels", toggle);
    map.on("zoomend", upd); map.on("click", onClick);
    window.addEventListener("gx-basemap", refresh);
    readyRes();
  }
  if (window.GX_TOOLS && window.explorerMap) init(); else window.addEventListener("gx-tools-ready", init, { once: true });
})();
