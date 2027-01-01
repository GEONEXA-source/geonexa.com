// GeoNEXA — search a UPI → see that parcel's boundary on the map plus what's inside it
// (elevation, land cover, soil…) and the GeoNEXA Engine's scores. Used by Map Explorer.
(function () {
  var css = document.createElement("style");
  css.textContent =
    ".gx-parcel{filter:drop-shadow(0 0 5px rgba(255,140,0,.8))}" +
    ".gx-parcel-tip{background:rgba(14,20,28,.92)!important;color:#ffd166!important;border:1px solid rgba(255,209,102,.5)!important;border-radius:8px!important;font:700 12px Inter,system-ui,sans-serif!important;box-shadow:0 6px 18px rgba(0,0,0,.4)!important;padding:3px 8px!important}" +
    ".gx-parcel-tip:before{display:none!important}" +
    ".pi-card{margin:10px 0 4px;padding:12px;border-radius:14px;background:rgba(255,209,102,.07);border:1px solid rgba(255,209,102,.32);font-size:13px;line-height:1.45}" +
    ".pi-head b{display:block;font-size:14px;color:#ffd166;word-break:break-all}.pi-head span{color:var(--muted,#8b99a6);font-size:12px}" +
    ".pi-facts{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:10px 0}.pi-facts div{padding:8px 10px;border-radius:10px;background:rgba(255,255,255,.05)}.pi-facts small{display:block;color:var(--muted,#8b99a6);font-size:11px}.pi-facts b{font-size:14px}" +
    ".pi-card h5{margin:12px 0 6px;font-size:12.5px}.pi-row{display:flex;gap:9px;margin:7px 0;align-items:flex-start}.pi-row>i{width:12px;height:12px;border-radius:4px;flex:none;margin-top:4px;border:1px solid rgba(255,255,255,.3)}" +
    ".pi-row small{display:block;color:var(--muted,#8b99a6);font-size:12px}.pi-bar{display:flex;height:10px;border-radius:5px;overflow:hidden;margin:5px 0;border:1px solid rgba(255,255,255,.15)}" +
    ".pi-cls{display:flex;flex-wrap:wrap;gap:4px 12px;font-size:12px}.pi-cls span{display:inline-flex;gap:5px;align-items:center}.pi-cls i{width:10px;height:10px;border-radius:3px;display:inline-block}" +
    ".pi-note{color:var(--muted,#8b99a6);font-size:12px;margin-top:6px}.pi-btn{margin-top:10px;width:100%;padding:9px;border-radius:10px;border:0;background:#14b8a6;color:#04201b;font:700 13px inherit;cursor:pointer}";
  document.head.appendChild(css);

  var token = 0;
  function esc(s) { var d = document.createElement("div"); d.textContent = String(s == null ? "" : s); return d.innerHTML; }
  function area(a) { a = +a; if (!a) return "–"; return a >= 10000 ? (a / 10000).toFixed(2) + " ha" : Math.round(a).toLocaleString("en") + " m²"; }
  function fmt(n) { return window.GX_RASTER ? GX_RASTER.fmt(n) : String(Math.round(n)); }

  function drawBoundary(geo, label, areaTxt) {
    try {
      if (explorerBoundaryLayer) explorerMap.removeLayer(explorerBoundaryLayer);
      explorerBoundaryLayer = L.geoJSON(geo, { style: { color: "#ff8c00", weight: 3, fillColor: "#ff8c00", fillOpacity: 0.45, className: "gx-parcel" } }).addTo(explorerMap);
      explorerBoundaryLayer.bindTooltip(label + (areaTxt ? " · " + areaTxt : ""), { permanent: true, direction: "center", className: "gx-parcel-tip" });
      explorerMap.fitBounds(explorerBoundaryLayer.getBounds(), { padding: [60, 60], maxZoom: 19 });
    } catch (e) { console.warn("parcel outline failed", e); }
  }


  // district and sector outlines around the parcel, so you see where it sits (dashed)
  var ctxLayer = null, ctxCache = {};
  async function outline(q) {
    if (ctxCache[q]) return ctxCache[q];
    try {
      var res = await fetch("https://nominatim.openstreetmap.org/search?format=json&countrycodes=rw&polygon_geojson=1&limit=1&q=" + encodeURIComponent(q), { headers: { "Accept-Language": "en" } });
      var a = res.ok ? await res.json() : [];
      var g = a[0] && a[0].geojson && /Polygon/.test(a[0].geojson.type) ? a[0].geojson : null;
      return (ctxCache[q] = g);
    } catch (_) { return null; }
  }
  function clearCtx() { try { if (ctxLayer && explorerMap) explorerMap.removeLayer(ctxLayer); } catch (_) {} ctxLayer = null; }
  async function drawContext(m, my) {
    clearCtx(); if (!m || !m.district || typeof explorerMap === "undefined") return;
    var grp = L.layerGroup(), items = [];
    if (m.sector) items.push([m.sector + " sector, " + m.district + " district, Rwanda", m.sector + " sector", "#35d0ff"]);
    items.push([m.district + " district, Rwanda", m.district + " district", "#ffffff"]);
    for (var i = 0; i < items.length; i++) {
      var g = await outline(items[i][0]); if (my !== token) return;
      if (g) {
        var lyr = L.geoJSON(g, { style: { color: items[i][2], weight: 2, dashArray: "7 6", fill: false, opacity: .85 }, interactive: false });
        lyr.bindTooltip(items[i][1], { sticky: true, className: "gx-parcel-tip" }); grp.addLayer(lyr);
      }
    }
    if (my !== token) return; ctxLayer = grp.addTo(explorerMap);
    if (typeof explorerBoundaryLayer !== "undefined" && explorerBoundaryLayer) explorerBoundaryLayer.bringToFront();
  }

  function layerHtml(r) {
    if (!r.covered) return "";
    if (r.categorical) {
      var top = r.classes.slice(0, 5);
      var bar = top.map(function (c) { return "<i style='width:" + c.pct + "%;background:" + c.color + "'></i>"; }).join("");
      var leg = top.map(function (c) { return "<span><i style='background:" + c.color + "'></i>" + esc(c.label) + " " + c.pct + "%</span>"; }).join("");
      return "<div class='pi-row'><div style='flex:1'><b>" + esc(r.name) + "</b> mostly <b>" + esc(r.label) + "</b><div class='pi-bar'>" + bar + "</div><div class='pi-cls'>" + leg + "</div></div></div>";
    }
    var u = r.unit ? " " + r.unit : "";
    return "<div class='pi-row'><i style='background:" + (r.color || "#14b8a6") + "'></i><div><b>" + esc(r.name) + "</b>: " + fmt(r.value) + u + " average<small>" + (r.max > r.min ? "from " + fmt(r.min) + " to " + fmt(r.max) + u + " · " : "") + esc(r.label || "") + "</small>" + (r.say ? "<small>" + esc(r.say) + "</small>" : "") + "</div></div>";
  }

  async function show(p, sel) {
    var my = ++token, box = document.getElementById("parcelIntel"); if (!box) return;
    var label = p.upi || ("Parcel " + p.gid);
    box.innerHTML = "<div class='pi-card'><div class='pi-head'><b>" + esc(label) + "</b><span>Finding the boundary and reading the map layers…</span></div></div>";
    var info = null;
    if (p.boundary) info = { geojson: p.boundary, area_sqm: p.area_sqm, land_use: p.land_use, district: p.district, sector: p.sector, cell: p.cell };
    else try { var r = await supabaseClient.rpc("get_parcel_geojson", { p_gid: p.gid == null ? null : p.gid, p_upi: p.upi || null }); if (!r.error) info = r.data; } catch (_) {}
    if (my !== token) return;
    if ((!info || !info.geojson) && p.fallbackBoundary) info = { geojson: p.fallbackBoundary, area_sqm: p.area_sqm };
    var geo = info && info.geojson;
    if (geo) drawBoundary(geo, label, info && info.area_sqm ? area(info.area_sqm) : (p.area_sqm ? area(p.area_sqm) : ""));
    var merged = Object.assign({}, p, info ? { area_sqm: info.area_sqm, land_use: info.land_use || p.land_use, district: info.district || p.district, sector: info.sector || p.sector, cell: info.cell || p.cell } : {});
    delete merged.fallbackBoundary; delete merged.boundary;
    if (geo && geo.type) merged.geojson = geo;   // so the report page can draw the shape without another lookup
    if (sel) sel.parcel = Object.assign(sel.parcel || {}, merged);
    drawContext(merged, my);
    var where = [merged.district, merged.sector, merged.cell].filter(Boolean).map(esc).join(" › ");
    var head = "<div class='pi-head'><b>" + esc(label) + "</b><span>" + (where || "Cadastral parcel") + "</span></div>" +
      "<div class='pi-facts'><div><small>Area</small><b>" + area(merged.area_sqm) + "</b></div><div><small>Land use</small><b>" + esc(merged.land_use || "Not recorded") + "</b></div></div>" +
      (merged.zoning_source && merged.land_use ? "<div class='pi-note' style='margin-top:6px'>Zoning from " + esc(merged.zoning_source) + (merged.zone_code ? " · code " + esc(merged.zone_code) : "") + "</div>" : "");
    box.innerHTML = "<div class='pi-card'>" + head + "<div class='pi-note'>Reading what's inside the parcel…</div></div>";

    var stats = [];
    try { stats = window.GX_RASTER ? (geo ? await GX_RASTER.polygonStats(geo) : await GX_RASTER.readAll(+sel.lat, +sel.lng)) : []; } catch (e) { console.warn(e); }
    if (my !== token) return;
    if (sel) sel.rasters = stats;
    var rows = stats.map(layerHtml).join("");
    var eng = "";
    if (window.GX_ENGINE) {
      try { var res = GX_ENGINE.assess({ parcel: merged, rasters: stats, nearbyCount: null }); eng = "<h5>GeoNEXA Engine · " + (res.scores[res.best] < 45 ? "no use recommended yet" : esc(res.ratings[res.best]) + " for " + ({ build: "building", farm: "farming", invest: "investment" })[res.best]) + "</h5>" + GX_ENGINE.toMini(res); } catch (e) { console.warn(e); }
    }
    box.innerHTML = "<div class='pi-card'>" + head +
      "<h5>Inside this parcel</h5>" + (rows || "<div class='pi-note'>No map layers cover this parcel yet.</div>") + eng +
      (geo ? "" : "<div class='pi-note'>The parcel outline isn't available yet. Ask the admin to run <b>supabase/parcel-geometry.sql</b>.</div>") +
      "<button class='pi-btn' type='button' id='piFull'>Full report with GeoNEXA</button>" +
      (merged.upi ? "<button class='pi-btn' type='button' id='piWatch' style='margin-top:8px;background:transparent;border:1.5px solid currentColor'>🔔 Watch this parcel</button><div class='pi-note' id='piWatchMsg'></div>" : "") + "</div>";
    var b = document.getElementById("piFull"); if (b) b.onclick = function () { if (window.handleAnalyze) handleAnalyze(); };
    var wb = document.getElementById("piWatch"); if (wb) watchButton(wb, merged, sel);
  }
  async function watchButton(wb, m, sel) {
    var msg = document.getElementById("piWatchMsg"), upi = String(m.upi), on = false;
    function paint() { wb.textContent = on ? "✓ Watching — tap to stop" : "🔔 Watch this parcel"; }
    try { var r = await supabaseClient.rpc("my_watches"); if (!r.error) on = (r.data || []).some(function (x) { return String(x.upi).toLowerCase() === upi.toLowerCase(); }); } catch (_) {}
    paint();
    wb.onclick = async function () {
      wb.disabled = true; if (msg) msg.textContent = "";
      var r = on ? await supabaseClient.rpc("unwatch_parcel", { p_upi: upi }) : await supabaseClient.rpc("watch_parcel", { p_upi: upi, p_label: [m.sector, m.district].filter(Boolean).join(", ") || null, p_lat: sel && sel.lat != null ? +sel.lat : null, p_lng: sel && sel.lng != null ? +sel.lng : null });
      wb.disabled = false;
      if (r.error) { if (msg) msg.textContent = /parcel_watch|watch_parcel|function|schema/i.test(r.error.message) ? "Parcel watch is not switched on yet. Run supabase/parcel-watch.sql." : r.error.message; return; }
      if (r.data && r.data.ok === false) { if (msg) msg.textContent = "You can watch up to 20 parcels. Remove one first."; return; }
      on = !on; paint(); if (msg) msg.textContent = on ? "We'll send you a notice if this parcel changes or is listed for sale. See all in Watchlist." : "";
    };
  }
  window.GX_PARCEL = { show: show, clear: function () { token++; clearCtx(); var b = document.getElementById("parcelIntel"); if (b) b.innerHTML = ""; } };
})();
