// GeoNEXA — "Parcels" map layer: parcel outlines coloured by land use, with area labels when zoomed in.
// Tap a parcel to open it (boundary + what's inside + AI scores).
(function () {
  var MINZ = 16, LABELZ = 18, map, layer = null, labels = null, on = false, tok = 0, timer = null, btn, legend, hint;
  var COL = [
    [/resid|habit/i, "#3b82f6", "Residential"], [/commerc|trade|business/i, "#f59e0b", "Commercial"],
    [/agri|farm|crop/i, "#84cc16", "Agriculture"], [/indust/i, "#a855f7", "Industrial"],
    [/forest|protect|park|conserv/i, "#15803d", "Forest / protected"], [/wet|water|marsh|lake/i, "#14b8a6", "Wetland / water"],
    [/public|institu|school|health|admin|religio/i, "#ec4899", "Public / institution"]
  ];
  function colorOf(u) { for (var i = 0; i < COL.length; i++) if (COL[i][0].test(u || "")) return COL[i][1]; return "#e5e7eb"; }
  function esc(s) { var d = document.createElement("div"); d.textContent = String(s == null ? "" : s); return d.innerHTML; }
  function fa(a) { a = +a; if (!a) return ""; return a >= 10000 ? (a / 10000).toFixed(2) + " ha" : Math.round(a).toLocaleString("en") + " m²"; }

  var css = document.createElement("style");
  css.textContent =
    ".gx-plbl{background:rgba(0,0,0,.55)!important;color:#fff!important;border:0!important;border-radius:6px!important;font:700 11px Inter,system-ui,sans-serif!important;padding:1px 5px!important;box-shadow:none!important;white-space:nowrap}.gx-plbl:before{display:none!important}" +
    ".gx-plegend{position:absolute;left:12px;bottom:34px;z-index:650;max-width:200px;padding:8px 10px;border-radius:12px;background:rgba(14,20,28,.9);color:#e6edf3;font:12px Inter,system-ui,sans-serif;border:1px solid rgba(255,255,255,.14);display:none}" +
    ".gx-plegend.show{display:block}.gx-plegend div{display:flex;gap:7px;align-items:center;margin:3px 0}.gx-plegend i{width:12px;height:12px;border-radius:3px;flex:none;border:1px solid rgba(255,255,255,.4)}" +
    ".gx-phint{position:absolute;left:50%;top:14px;transform:translateX(-50%);z-index:650;padding:6px 12px;border-radius:999px;background:rgba(14,20,28,.9);color:#ffd166;font:600 12px Inter,system-ui,sans-serif;display:none;white-space:nowrap}.gx-phint.show{display:block}" +
    "html[data-theme=light] .gx-plegend{background:rgba(255,255,255,.95);color:#0f1720}";
  document.head.appendChild(css);

  function sat() { return window.GX_TOOLS && GX_TOOLS.baseKey() === "satellite"; }
  function clear() { if (layer) { map.removeLayer(layer); layer = null; } if (labels) { map.removeLayer(labels); labels = null; } }

  function style(f) {
    var c = colorOf(f.properties.land_use);
    return { color: sat() ? "#ffe14d" : "#1f2937", weight: sat() ? 1.6 : 1.2, fillColor: c, fillOpacity: sat() ? 0.22 : 0.4, bubblingMouseEvents: false };
  }
  function pick(f, lyr) {
    var p = f.properties, c = lyr.getBounds().getCenter(), label = p.upi || ("Parcel " + p.gid);
    if (typeof selectLocation === "function") {
      selectLocation(c.lat, c.lng, label);
      if (currentSelection) currentSelection.parcel = { gid: p.gid, upi: p.upi, land_use: p.land_use, area_sqm: p.area_sqm };
    }
    if (window.GX_PARCEL) GX_PARCEL.show(p, typeof currentSelection !== "undefined" ? currentSelection : null);
  }

  async function load() {
    if (!on) return;
    var z = map.getZoom();
    hint.classList.toggle("show", z < MINZ);
    if (z < MINZ) { clear(); legend.classList.remove("show"); return; }
    legend.classList.add("show");
    var my = ++tok, b = map.getBounds(), data = null;
    try {
      var r = await supabaseClient.rpc("get_parcels_in_bounds", { p_west: b.getWest(), p_south: b.getSouth(), p_east: b.getEast(), p_north: b.getNorth(), p_limit: 600 });
      if (!r.error) data = r.data; else console.warn("parcels", r.error.message);
    } catch (e) { console.warn(e); }
    if (my !== tok || !on || !data) return;
    clear();
    var feats = data.features || [], n = 0;
    layer = L.geoJSON(data, {
      style: style,
      onEachFeature: function (f, l) {
        var p = f.properties;
        l.bindTooltip(esc(p.upi || "Parcel") + (p.area_sqm ? " · " + fa(p.area_sqm) : ""), { sticky: true, className: "gx-plbl" });
        l.on("click", function (e) { if (window.gxMeasuring) return; L.DomEvent.stopPropagation(e); pick(f, l); });
      }
    }).addTo(map);
    if (layer.bringToFront) layer.bringToFront();
    if (z >= LABELZ) {
      labels = L.layerGroup().addTo(map);
      layer.eachLayer(function (l) {
        if (n++ > 150) return;
        var p = l.feature.properties, t = (p.area_sqm ? fa(p.area_sqm) : "");
        if (!t) return;
        L.marker(l.getBounds().getCenter(), { interactive: false, icon: L.divIcon({ className: "", html: '<div class="gx-plbl" style="position:relative;transform:translate(-50%,-50%);width:max-content">' + esc(t) + '</div>', iconSize: [0, 0] }) }).addTo(labels);
      });
    }
  }
  function later() { clearTimeout(timer); timer = setTimeout(load, 350); }

  function legendHtml() {
    var seen = {}, h = "<b style='display:block;margin-bottom:3px'>Land use</b>";
    COL.forEach(function (c) { h += "<div><i style='background:" + c[1] + "'></i>" + c[2] + "</div>"; });
    return h + "<div><i style='background:#e5e7eb'></i>Not recorded</div><div><i style='background:#ff8c00'></i>Selected parcel</div>";
  }

  function toggle() {
    on = !on; btn.classList.toggle("on", on);
    if (on) {
      if (!sat() && GX_TOOLS.setBase) GX_TOOLS.setBase("satellite");
      if (map.getZoom() < MINZ) { hint.textContent = "Zoom in to see parcels"; }
      load();
    } else { tok++; clear(); legend.classList.remove("show"); hint.classList.remove("show"); }
  }

  window.GX_PARCELS = { layer: function () { return layer; }, color: colorOf, toggle: function () { toggle(); }, isOn: function () { return on; } };
  function init() {
    map = explorerMap; var area = GX_TOOLS.area;
    legend = document.createElement("div"); legend.className = "gx-plegend"; legend.innerHTML = legendHtml(); area.appendChild(legend);
    hint = document.createElement("div"); hint.className = "gx-phint"; hint.textContent = "Zoom in to see parcels"; area.appendChild(hint);
    var ic = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M3 5l6-2 6 2 6-2v16l-6 2-6-2-6 2z"/><path d="M9 3v16M15 5v16"/></svg>';
    btn = GX_TOOLS.add(ic, "Parcels", toggle); btn.style.display = "none";   // one "Parcels" button now: national-parcels.js switches this layer together with its own
    map.on("moveend", later);
    window.addEventListener("gx-basemap", function () { if (layer) layer.setStyle(style); });
  }
  if (window.GX_TOOLS) init(); else window.addEventListener("gx-tools-ready", init, { once: true });
})();
