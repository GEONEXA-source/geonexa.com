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


  // ---- shape of a tapped parcel, read back from the tile ----
  function t2ll(px, py, n, c, u, ts) {
    var N = Math.pow(2, n), fx = c + px / ts, fy = u + py / ts;
    var lng = fx / N * 360 - 180, a = Math.PI * (1 - 2 * fy / N);
    return [lng, 180 / Math.PI * Math.atan(0.5 * (Math.exp(a) - Math.exp(-a)))];
  }
  function inRing(pt, ring) {
    var x = pt[0], y = pt[1], ins = false;
    for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      var xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) ins = !ins;
    }
    return ins;
  }
  function ringArea(r) { // m2, local flat approximation (fine for parcels)
    var lat0 = r[0][1] * Math.PI / 180, kx = 111320 * Math.cos(lat0), ky = 110574, s = 0;
    for (var i = 0, j = r.length - 1; i < r.length; j = i++) s += (r[j][0] * kx) * (r[i][1] * ky) - (r[i][0] * kx) * (r[j][1] * ky);
    return s / 2;
  }
  function geomToGeo(f, latlng) {
    var z = Math.round(map.getZoom()), pt = [latlng.lng, latlng.lat], TS = [512, 256, 1024];
    for (var k = 0; k < TS.length * 4; k++) {
      var ts = TS[Math.floor(k / 4)], n = Math.min(z, 16) - (k % 4); if (n < 0) continue;
      var N = Math.pow(2, n), fx = (latlng.lng + 180) / 360 * N, la = latlng.lat * Math.PI / 180;
      var fy = (1 - Math.log(Math.tan(la) + 1 / Math.cos(la)) / Math.PI) / 2 * N, c = Math.floor(fx), u = Math.floor(fy);
      var rings = (f.geom || []).map(function (r) { return r.map(function (p) { return t2ll(p.x, p.y, n, c, u, ts); }); });
      if (!rings.length) continue;
      var hit = rings.some(function (r) { return inRing(pt, r); });
      if (!hit) continue;
      var s0 = ringArea(rings[0]) >= 0 ? 1 : -1, polys = [];
      rings.forEach(function (r) {
        if (r.length < 3) return;
        var cl = r.slice(); var a = cl[0], b = cl[cl.length - 1]; if (a[0] !== b[0] || a[1] !== b[1]) cl.push(a);
        if ((ringArea(r) >= 0 ? 1 : -1) === s0 || !polys.length) polys.push([cl]); else polys[polys.length - 1].push(cl);
      });
      return polys.length === 1 ? { type: "Polygon", coordinates: polys[0] } : { type: "MultiPolygon", coordinates: polys };
    }
    return null;
  }

  function pickAt(latlng) {
    var out = null;
    layers.forEach(function (l) {
      if (out) return;
      try {
        var m = l.queryTileFeaturesDebug(latlng.lng, latlng.lat, 6);
        m.forEach(function (arr) { (arr || []).forEach(function (pf) { if (!out && pf.feature && pf.feature.props && pf.feature.props.upi) { out = Object.assign({}, pf.feature.props); try { out._geo = geomToGeo(pf.feature, latlng); } catch (_) {} } }); });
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
      if (b) b.onclick = function () { map.closePopup(); analyse(p, e.latlng); };
    }, 0);
  }

  // open the full parcel panel (boundary, area, map layers, scores) for a parcel from the tiles
  async function analyse(p, ll) {
    if (typeof selectLocation === "function") selectLocation(ll.lat, ll.lng, p.upi);
    var a = null; try { var f = await find(p.upi); if (f && f.area) a = f.area; } catch (_) {}
    var geo = p._geo || null;
    if (!a && geo) { try { var r = geo.type === "Polygon" ? geo.coordinates[0] : geo.coordinates[0][0]; a = Math.abs(ringArea(r)); } catch (_) {} }
    var nm = {}; try {
      var rr = await fetch("https://nominatim.openstreetmap.org/reverse?format=json&zoom=16&addressdetails=1&lat=" + ll.lat + "&lon=" + ll.lng, { headers: { "Accept-Language": "en" } });
      var ad = rr.ok ? ((await rr.json()).address || {}) : {};
      nm.district = (ad.county || ad.state_district || ad.city || ad.town || "").replace(/ District$/i, "");
      nm.sector = (ad.suburb || ad.city_district || ad.municipality || "").replace(/ Sector$/i, "");
      nm.cell = ad.neighbourhood || ad.quarter || ad.village || "";
    } catch (_) {}
    var par = { upi: p.upi, district: nm.district || undefined, sector: nm.sector || undefined, cell: nm.cell || undefined, village_co: p.village_co, status: p.status, area_sqm: a || undefined, boundary: geo || undefined };
    try { if (typeof currentSelection !== "undefined" && currentSelection) currentSelection.parcel = par; } catch (_) {}
    if (window.GX_PARCEL) GX_PARCEL.show(par, typeof currentSelection !== "undefined" ? currentSelection : null);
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
      return { upi: upi, lng: c[0], lat: c[1], area: c[2] || 0 };
    } catch (e) { console.warn("UPI index", e); return null; }
  }
  async function go(q) {
    var f = await find(q); if (!f) return false;
    await readyP;
    if (!on) toggle();
    map.flyTo([f.lat, f.lng], 18, { duration: 1.2 });
    map.once("moveend", function () {
      L.popup().setLatLng([f.lat, f.lng]).setContent("<b>" + esc(f.upi) + "</b>").openOn(map);
      var p = pickAt(L.latLng(f.lat, f.lng)) || { upi: f.upi };
      analyse(p, L.latLng(f.lat, f.lng));
    });
    return true;
  }
  window.GX_NATIONAL = { layers: function () { return layers; }, pick: pickAt, find: find, go: go, isUpi: isUpi, toggle: toggle };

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
