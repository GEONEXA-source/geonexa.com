// GeoNEXA AI — Map Explorer: smart raster layers (Cloud Optimized GeoTIFF on Cloudflare R2).
// Layer list comes from Supabase table `raster_layers`. Files are read in small pieces (HTTP Range),
// so a 690 MB COG never downloads in full. This version adds: colour styles, 5-class view, legend,
// automatic value range, click-to-read values with a plain-language meaning, and categorical (class) maps.
(function () {
  var LIBS = {
    georaster: [
      "https://cdn.jsdelivr.net/npm/georaster@1.6.0/dist/georaster.browser.bundle.min.js",
      "https://unpkg.com/georaster@1.6.0/dist/georaster.browser.bundle.min.js",
      "https://cdn.jsdelivr.net/npm/georaster@1.6.0/dist/georaster.browser.bundle.min.js",
      "https://cdnjs.cloudflare.com/ajax/libs/georaster/1.5.6/georaster.browser.bundle.min.js"
    ],
    layer: [
      "https://cdn.jsdelivr.net/npm/georaster-layer-for-leaflet@3.10.0/dist/v3/webpack/bundle/georaster-layer-for-leaflet.min.js",
      "https://unpkg.com/georaster-layer-for-leaflet@3.10.0/dist/v3/webpack/bundle/georaster-layer-for-leaflet.min.js",
      "https://cdn.jsdelivr.net/npm/georaster-layer-for-leaflet@3.10.0/dist/v3/webpack/bundle/georaster-layer-for-leaflet.min.js",
      "https://cdn.jsdelivr.net/npm/georaster-layer-for-leaflet@3.10.0/dist/v3/georaster-layer-for-leaflet.min.js",
      "https://unpkg.com/georaster-layer-for-leaflet@3.10.0/dist/v3/georaster-layer-for-leaflet.min.js"
    ],
    proj4: ["https://cdn.jsdelivr.net/npm/proj4@2.9.2/dist/proj4.js", "https://unpkg.com/proj4@2.9.2/dist/proj4.js", "https://cdnjs.cloudflare.com/ajax/libs/proj4js/2.9.2/proj4.js"]
  };


  /* ---------- colour ramps ---------- */
  var RAMPS = {
    terrain: { name: "Terrain", stops: [[34, 139, 34], [240, 230, 100], [160, 110, 60], [255, 255, 255]] },
    heat: { name: "Heat", stops: [[255, 255, 204], [253, 141, 60], [189, 0, 38], [80, 0, 38]] },
    blue: { name: "Water", stops: [[224, 243, 248], [116, 169, 207], [43, 108, 176], [8, 29, 88]] },
    green: { name: "Vegetation", stops: [[166, 130, 90], [237, 224, 140], [120, 190, 80], [20, 100, 40]] },
    risk: { name: "Risk", stops: [[34, 170, 90], [250, 220, 60], [245, 130, 40], [200, 30, 40]] },
    viridis: { name: "Viridis", stops: [[68, 1, 84], [49, 104, 142], [53, 183, 121], [253, 231, 37]] },
    grey: { name: "Grey", stops: [[20, 20, 20], [130, 130, 130], [245, 245, 245]] }
  };
  var QUAL = [[31, 119, 180], [255, 127, 14], [44, 160, 44], [214, 39, 40], [148, 103, 189], [140, 86, 75], [227, 119, 194], [127, 127, 127], [188, 189, 34], [23, 190, 207], [174, 199, 232], [255, 187, 120]];
  var LEVELS = ["Very low", "Low", "Moderate", "High", "Very high"];

  /* What a layer means is guessed from its name/description, so no database change is needed.
     Name a layer with one of these words (e.g. "Eco slope", "Flood risk") and it gets matching colours + wording. */
  var PROFILES = [
    { id: "landcover", re: /land.?cover|land.?use|lulc|ecosystem|eco.?system|habitat|classif|class\b/i, cat: true, title: "Land cover / ecosystem" },
    { id: "risk", re: /risk|flood|landslide|susceptib|hazard|erosion|vulnerab/i, ramp: "risk", unit: "", title: "Risk level", lv: ["Very low risk", "Low risk", "Moderate risk", "High risk", "Very high risk"], say: function (l) { return "This spot is rated " + l.toLowerCase() + " compared with the rest of this layer. Check the legend for the full scale."; } },
    { id: "slope", re: /slope|steep|gradient/i, ramp: "heat", unit: "°", title: "Slope", lv: ["Flat", "Gentle", "Moderate", "Steep", "Very steep"], say: function (l, v, u) { return "The ground here is " + l.toLowerCase() + " (about " + v + u + "). Steeper land is harder and costlier to build on and more likely to erode."; } },
    { id: "elev", re: /dem|dtm|dsm|elevation|altitude|height|terrain/i, ramp: "terrain", unit: " m", title: "Elevation", lv: ["Very low ground", "Low ground", "Mid-level ground", "High ground", "Very high ground"], say: function (l, v, u) { return "This spot is about " + v + u + " above sea level (" + l.toLowerCase() + " for this area)."; } },
    { id: "veg", re: /ndvi|evi|vegetation|greenness|green|forest|canopy|biomass/i, ramp: "green", unit: "", title: "Vegetation", lv: ["Bare / built-up", "Sparse", "Moderate", "Dense", "Very dense"], say: function (l) { return "Vegetation cover here is " + l.toLowerCase() + ". Higher values mean healthier, thicker plants."; } },
    { id: "water", re: /water|depth|bathy|lake|river|ndwi|wetland|moisture/i, ramp: "blue", unit: "", title: "Water", lv: ["Very shallow / dry", "Shallow", "Medium", "Deep", "Very deep / wet"], say: function (l, v, u) { return "Water reading here is " + v + u + " (" + l.toLowerCase() + " for this layer)."; } },
    { id: "temp", re: /temp|lst|heat|thermal/i, ramp: "heat", unit: " °C", title: "Temperature", lv: ["Cool", "Mild", "Warm", "Hot", "Very hot"], say: function (l, v, u) { return "Surface temperature here is about " + v + u + " (" + l.toLowerCase() + " for this layer)."; } },
    { id: "rain", re: /rain|precip/i, ramp: "blue", unit: " mm", title: "Rainfall", lv: ["Very dry", "Dry", "Moderate", "Wet", "Very wet"], say: function (l, v, u) { return "Rainfall here is about " + v + u + " (" + l.toLowerCase() + " for this layer)."; } }
  ];
  var GENERIC = { id: "generic", ramp: "viridis", unit: "", title: "Values", lv: LEVELS, say: function (l, v, u) { return "The value here is " + v + u + ", which is " + l.toLowerCase() + " compared with the rest of this layer."; } };
  function profileOf(row) {
    var t = (row.name || "") + " " + (row.description || "");
    for (var i = 0; i < PROFILES.length; i++) if (PROFILES[i].re.test(t)) return PROFILES[i];
    return GENERIC;
  }

  function lerp(stops, t) {
    t = Math.min(Math.max(t, 0), 1);
    var p = t * (stops.length - 1), i = Math.min(Math.floor(p), stops.length - 2), f = p - i, a = stops[i], b = stops[i + 1];
    return [0, 1, 2].map(function (k) { return Math.round(a[k] + (b[k] - a[k]) * f); });
  }
  function rgb(c) { return "rgb(" + c.join(",") + ")"; }
  function fmt(v) {
    if (v == null || isNaN(v)) return "–";
    var a = Math.abs(v);
    return a >= 1000 ? Math.round(v).toLocaleString("en") : a >= 100 ? v.toFixed(0) : a >= 10 ? v.toFixed(1) : v.toFixed(2).replace(/\.?0+$/, "");
  }

  /* ---------- styles & script loading ---------- */
  var css = document.createElement("style");
  css.textContent =
    ".rl-panel{position:absolute;top:12px;right:62px;z-index:660;width:min(320px,calc(100vw - 76px));max-height:calc(100% - 24px);overflow:auto;padding:12px;border-radius:16px;display:none;color:#e8eef2;font:13px Inter,system-ui,sans-serif;background:rgba(14,20,28,.9);border:1px solid rgba(255,255,255,.16);-webkit-backdrop-filter:blur(18px);backdrop-filter:blur(18px);box-shadow:0 14px 40px rgba(0,0,0,.5)}" +
    ".rl-panel.show{display:block}.rl-panel h4{margin:0 0 4px;font-size:14px}.rl-sub{color:#8b99a6;font-size:12px;margin-bottom:8px}" +
    ".rl-item{padding:10px 0;border-top:1px solid rgba(255,255,255,.09)}.rl-item>label{display:flex;gap:8px;align-items:center;cursor:pointer;font-weight:700}" +
    ".rl-item input[type=checkbox]{accent-color:#14b8a6;width:17px;height:17px}.rl-item small{display:block;color:#8b99a6;margin:2px 0 0 25px}" +
    ".rl-more{display:none;margin:8px 0 0 25px}.rl-more.show{display:block}" +
    ".rl-row{display:flex;gap:6px;align-items:center;margin-top:6px;flex-wrap:wrap}.rl-row span{color:#8b99a6;font-size:12px;min-width:52px}" +
    ".rl-row select{flex:1;min-width:0;background:#0f161e;color:#e8eef2;border:1px solid rgba(255,255,255,.16);border-radius:8px;padding:5px 6px;font:12px inherit}" +
    ".rl-row input[type=range]{flex:1;min-width:0;accent-color:#14b8a6}" +
    ".rl-seg{display:flex;border:1px solid rgba(255,255,255,.16);border-radius:8px;overflow:hidden;flex:1}.rl-seg button{flex:1;border:0;background:transparent;color:#c5d0d8;padding:5px 4px;font:600 12px inherit;cursor:pointer}.rl-seg button.on{background:#14b8a6;color:#04201b}" +
    ".rl-link{border:0;background:transparent;color:#2dd4bf;font:600 12px inherit;cursor:pointer;padding:0}" +
    ".rl-msg{color:#8b99a6;font-size:12px;margin-top:4px}.rl-err{color:#ff8d8d}" +
    ".rl-legend{position:absolute;top:104px;left:12px;z-index:630;width:min(210px,calc(100vw - 100px));display:none;flex-direction:column;gap:10px;max-height:46vh;overflow:auto}" +
    ".rl-legend.show{display:flex}.rl-lg{padding:9px 11px;border-radius:12px;color:#e8eef2;font:12px Inter,system-ui,sans-serif;background:rgba(14,20,28,.86);border:1px solid rgba(255,255,255,.16);-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px)}" +
    ".rl-lg b{display:block;font-size:12.5px;margin-bottom:6px}.rl-bar{height:10px;border-radius:5px;border:1px solid rgba(255,255,255,.2)}.rl-ends{display:flex;justify-content:space-between;margin-top:3px;color:#9fb0bd;font-variant-numeric:tabular-nums}" +
    ".rl-cls{display:flex;align-items:center;gap:8px;margin-top:4px}.rl-cls i{width:14px;height:14px;border-radius:4px;flex:none;border:1px solid rgba(255,255,255,.25)}.rl-cls em{margin-left:auto;color:#8b99a6;font-style:normal;font-variant-numeric:tabular-nums}" +
    ".rl-read{margin:10px 0 2px;display:flex;flex-direction:column;gap:8px}.rl-rd{padding:9px 10px;border-radius:11px;background:rgba(20,184,166,.1);border:1px solid rgba(20,184,166,.28);font-size:12.5px;line-height:1.4}" +
    ".rl-rd .t{display:flex;align-items:center;gap:7px;font-weight:700}.rl-rd .t i{width:12px;height:12px;border-radius:3px;border:1px solid rgba(255,255,255,.3);flex:none}" +
    ".rl-rd .v{font-size:15px;font-weight:800;margin:3px 0}.rl-rd .m{color:#c5d0d8}" +
    "html[data-theme=light] .rl-panel,html[data-theme=light] .rl-lg{color:#0f1720;background:rgba(255,255,255,.93);border-color:rgba(15,23,32,.14)}" +
    "html[data-theme=light] .rl-row select{background:#fff;color:#0f1720}html[data-theme=light] .rl-rd .m,html[data-theme=light] .rl-seg button{color:#33414d}";
  document.head.appendChild(css);

  function loadScript(urls, test) {
    return new Promise(function (resolve, reject) {
      var i = 0;
      (function next() {
        if (i >= urls.length) return reject(new Error("could not load " + urls[0]));
        var s = document.createElement("script"); s.src = urls[i++];
        s.onload = function () { if (!test || test()) resolve(); else { s.remove(); next(); } };
        s.onerror = function () { s.remove(); next(); };
        document.head.appendChild(s);
      })();
    });
  }
  var libsReady = null;
  function ensureLibs() {
    if (window.GeoRasterLayer && (window.parseGeoraster || window.GeoRaster)) return Promise.resolve();
    if (!libsReady) libsReady = loadScript(LIBS.georaster, function () { return !!(window.parseGeoraster || window.GeoRaster); }).then(function () { return loadScript(LIBS.layer, function () { return !!window.GeoRasterLayer; }); });
    return libsReady.catch(function (e) { libsReady = null; throw e; });
  }
  function ensureProj() { return window.proj4 ? Promise.resolve() : loadScript(LIBS.proj4, function () { return !!window.proj4; }).catch(function () {}); }

  /* ---------- raster helpers ---------- */
  function projDef(code) {
    code = +code;
    if (code === 4326 || !code) return null;
    if (code === 3857) return "EPSG:3857";
    if (code >= 32601 && code <= 32660) return "+proj=utm +zone=" + (code - 32600) + " +datum=WGS84 +units=m +no_defs";
    if (code >= 32701 && code <= 32760) return "+proj=utm +zone=" + (code - 32700) + " +south +datum=WGS84 +units=m +no_defs";
    return undefined; // unknown
  }
  function toRasterXY(g, ll) {
    var d = projDef(g.projection);
    if (d === null) return [ll.lng, ll.lat];
    if (d === undefined || !window.proj4) return null;
    try { return window.proj4("EPSG:4326", d, [ll.lng, ll.lat]); } catch (_) { return null; }
  }
  async function valueAt(g, ll, band) {
    band = band || 0;
    var xy = toRasterXY(g, ll); if (!xy) return { err: "proj" };
    var col = Math.floor((xy[0] - g.xmin) / g.pixelWidth), rowi = Math.floor((g.ymax - xy[1]) / Math.abs(g.pixelHeight));
    if (col < 0 || rowi < 0 || col >= g.width || rowi >= g.height) return { out: true };
    var v;
    if (g.values) v = g.values[band][rowi][col];
    else {
      var r = await g.getValues({ left: col, top: rowi, right: col + 1, bottom: rowi + 1, width: 1, height: 1, resampleMethod: "nearest" });
      v = r && r[band] && r[band][0] && r[band][0][0];
    }
    var nd = g.noDataValue;
    if (v == null || isNaN(v) || (nd != null && v === nd)) return { nodata: true };
    return { v: v };
  }
  /* sample a coarse grid → 2–98 % range (ignores odd outliers) and whether it is a class map */
  async function sampleStats(g, band) {
    band = band || 0;
    var out = { lo: null, hi: null, cat: false, classes: [] };
    try {
      var vals;
      if (g.values) {
        var H = g.height, W = g.width, st = Math.max(1, Math.floor(Math.max(H, W) / 90)); vals = [];
        for (var y = 0; y < H; y += st) for (var x = 0; x < W; x += st) vals.push(g.values[band][y][x]);
      } else {
        var r = await g.getValues({ left: 0, top: 0, right: g.width, bottom: g.height, width: Math.min(96, g.width), height: Math.min(96, g.height), resampleMethod: "nearest" });
        vals = []; r[band].forEach(function (row) { for (var i = 0; i < row.length; i++) vals.push(row[i]); });
      }
      var nd = g.noDataValue;
      vals = vals.filter(function (v) { return v != null && !isNaN(v) && !(nd != null && v === nd) && isFinite(v); });
      if (!vals.length) return out;
      vals.sort(function (a, b) { return a - b; });
      var uniq = {}; vals.forEach(function (v) { uniq[v] = 1; });
      var keys = Object.keys(uniq).map(Number);
      out.cat = keys.length <= 24 && keys.every(function (v) { return Math.round(v) === v; });
      out.classes = keys.sort(function (a, b) { return a - b; });
      out.lo = vals[Math.floor(vals.length * 0.02)]; out.hi = vals[Math.min(vals.length - 1, Math.floor(vals.length * 0.98))];
      if (!(out.hi > out.lo)) { out.lo = vals[0]; out.hi = vals[vals.length - 1]; }
    } catch (e) { console.warn("sample failed", e); }
    return out;
  }
  Entry.prototype.setBand = async function (b) {
    this.band = b;
    if (!this.bst[b]) this.bst[b] = await sampleStats(this.g, b);
    this.stats = this.bst[b];
    this.cat = !!(this.stats.cat && (this.g.numberOfRasters === 1 || !!this.prof.cat));
  };
  Entry.prototype.title = function () { return this.g && this.g.numberOfRasters > 1 ? this.row.name + " · " + this.bandLabel(this.band) : this.row.name; };
  Entry.prototype.bandLabel = function (i) { return this.bandNames[i] || "Band " + (i + 1); };
  function parseClassNames(desc) {
    var m = {}, re = /(\d+)\s*=\s*([^,;\n]+)/g, x;
    while ((x = re.exec(desc || ""))) m[x[1]] = x[2].trim();
    return m;
  }

  /* ---------- one layer's state ---------- */
  function Entry(row) {
    this.row = row; this.prof = profileOf(row); this.rampKey = this.prof.ramp || "viridis";
    this.mode = "smooth"; this.opacity = 0.8; this.g = null; this.layer = null; this.stats = null;
    this.names = parseClassNames((row.description || "").replace(/bands?\s*:[^\n]*/i, ""));
    var bm = /bands?\s*:\s*([^\n]+)/i.exec(row.description || ""); this.bandNames = bm ? bm[1].split(",").map(function (x) { return x.trim(); }).filter(Boolean) : [];
    this.band = 0; this.bst = {};
    this.cat = !!this.prof.cat;
  }
  Entry.prototype.range = function () {
    var r = this.row, s = this.stats || {};
    var lo = r.vmin != null ? +r.vmin : s.lo, hi = r.vmax != null ? +r.vmax : s.hi;
    if (lo == null || hi == null || !(hi > lo)) { lo = this.g && this.g.mins ? this.g.mins[0] : 0; hi = this.g && this.g.maxs ? this.g.maxs[0] : 100; }
    return [lo, hi];
  };
  Entry.prototype.color = function (v) {
    if (this.cat) { var i = (this.stats && this.stats.classes || []).indexOf(Math.round(v)); return QUAL[(i < 0 ? Math.abs(Math.round(v)) : i) % QUAL.length]; }
    var r = this.range(), t = (v - r[0]) / (r[1] - r[0]);
    if (this.mode === "classes") t = (Math.min(4, Math.max(0, Math.floor(t * 5))) + 0.5) / 5;
    return lerp(RAMPS[this.rampKey].stops, t);
  };
  Entry.prototype.level = function (v) { var r = this.range(), t = (v - r[0]) / (r[1] - r[0]); return Math.min(4, Math.max(0, Math.floor(t * 5))); };
  Entry.prototype.build = function () {
    var self = this, g = this.g, nd = g.noDataValue, opts = { georaster: g, opacity: this.opacity, resolution: 128 };
    if (g.numberOfRasters >= 1) {
      opts.pixelValuesToColorFn = function (vv) {
        var x = vv[self.band]; if (x == null || isNaN(x) || (nd != null && x === nd)) return null;
        return rgb(self.color(x));
      };
    }
    return new GeoRasterLayer(opts);
  };


  /* ---------- shared reader: used by the GeoNEXA Engine (works on any page) ---------- */
  var readCache = {};
  async function fetchRows() {
    var r = await supabaseClient.from("raster_layers").select("id,name,description,url,vmin,vmax").eq("is_active", true);
    if (r.error) r = await supabaseClient.from("raster_layers").select("id,name,description,url").eq("is_active", true);
    return (r && r.data) || [];
  }
  async function readAll(lat, lng) {
    var out = [], rows = [];
    try { rows = await fetchRows(); } catch (_) { return out; }
    if (!rows.length) return out;
    try { await ensureLibs(); await ensureProj(); } catch (_) { return out; }
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      try {
        var e = readCache[row.id];
        if (!e) {
          e = new Entry(row);
          e.g = await (window.parseGeoraster || window.GeoRaster)(row.url);
          await e.setBand(0);
          readCache[row.id] = e;
        }
        var bl = e.g.numberOfRasters > 1 ? (e.bandNames.length ? e.bandNames.slice(0, 6).map(function (n, i) { return i; }) : []) : [0], keep = e.band;
        for (var bi = 0; bi < bl.length; bi++) {
          await e.setBand(bl[bi]);
          var nm = e.g.numberOfRasters > 1 ? row.name + " – " + e.bandLabel(bl[bi]) : row.name;
        var res = await valueAt(e.g, { lat: lat, lng: lng }, e.band);
        if (res.v == null) { out.push({ name: nm, kind: e.prof.id, covered: false }); continue; }
        var item = { name: nm, kind: e.prof.id, title: e.prof.title, unit: (e.prof.unit || "").trim(), value: res.v, covered: true, categorical: !!e.cat };
        if (e.cat) item.label = e.names[Math.round(res.v)] || "Class " + Math.round(res.v);
        else { item.level = e.level(res.v); item.label = e.prof.lv[item.level]; item.range = e.range(); }
        out.push(item);
        }
        await e.setBand(keep);
      } catch (err) { console.warn("raster read failed", row.name, err); }
    }
    return out;
  }

  /* ---------- stats for a whole parcel (polygon) ---------- */
  function ringsOf(geom) {
    if (!geom) return [];
    if (geom.type === "Polygon") return [geom.coordinates];
    if (geom.type === "MultiPolygon") return geom.coordinates;
    return [];
  }
  function inRing(x, y, ring) {
    var c = false;
    for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      var xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c;
    }
    return c;
  }
  function inPoly(x, y, polys) {
    for (var k = 0; k < polys.length; k++) {
      var rings = polys[k];
      if (inRing(x, y, rings[0])) { var hole = false; for (var h = 1; h < rings.length; h++) if (inRing(x, y, rings[h])) hole = true; if (!hole) return true; }
    }
    return false;
  }
  async function entryFor(row) {
    var e = readCache[row.id];
    if (!e) {
      e = new Entry(row);
      e.g = await (window.parseGeoraster || window.GeoRaster)(row.url);
      await e.setBand(0);
      readCache[row.id] = e;
    }
    return e;
  }
  async function polygonStats(geom) {
    var out = [], rows = [], polys = ringsOf(geom);
    if (!polys.length) return out;
    try { rows = await fetchRows(); await ensureLibs(); await ensureProj(); } catch (_) { return out; }
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      try {
        var e = await entryFor(row), g = e.g;
        var bl = g.numberOfRasters > 1 ? (e.bandNames.length ? e.bandNames.slice(0, 6).map(function (n, i) { return i; }) : []) : [0], keep = e.band;
        for (var bi = 0; bi < bl.length; bi++) {
          await e.setBand(bl[bi]);
          var nm = g.numberOfRasters > 1 ? row.name + " – " + e.bandLabel(bl[bi]) : row.name;
        // polygon vertices in the raster's own coordinates
        var pp = [], ok = true, minx = 1e30, maxx = -1e30, miny = 1e30, maxy = -1e30;
        polys.forEach(function (rings) {
          pp.push(rings.map(function (ring) {
            return ring.map(function (c) {
              var xy = toRasterXY(g, { lng: c[0], lat: c[1] }); if (!xy) { ok = false; return [0, 0]; }
              if (xy[0] < minx) minx = xy[0]; if (xy[0] > maxx) maxx = xy[0]; if (xy[1] < miny) miny = xy[1]; if (xy[1] > maxy) maxy = xy[1];
              return xy;
            });
          }));
        });
        if (!ok) { out.push({ name: nm, kind: e.prof.id, covered: false, note: "projection" }); continue; }
        var pw = g.pixelWidth, ph = Math.abs(g.pixelHeight);
        var c0 = Math.max(0, Math.floor((minx - g.xmin) / pw)), c1 = Math.min(g.width - 1, Math.floor((maxx - g.xmin) / pw));
        var r0 = Math.max(0, Math.floor((g.ymax - maxy) / ph)), r1 = Math.min(g.height - 1, Math.floor((g.ymax - miny) / ph));
        if (c1 < c0 || r1 < r0) { out.push({ name: nm, kind: e.prof.id, covered: false }); continue; }
        var w = c1 - c0 + 1, h = r1 - r0 + 1, n = Math.min(w, 48), m = Math.min(h, 48), grid;
        if (g.values) { grid = []; for (var yy = 0; yy < m; yy++) { var rr = g.values[e.band][r0 + Math.floor(yy * h / m)], row2 = []; for (var xx = 0; xx < n; xx++) row2.push(rr[c0 + Math.floor(xx * w / n)]); grid.push(row2); } }
        else { var rs = await g.getValues({ left: c0, top: r0, right: c1 + 1, bottom: r1 + 1, width: n, height: m, resampleMethod: "nearest" }); grid = rs[e.band]; }
        var vals = [], nd = g.noDataValue;
        for (var a = 0; a < m; a++) for (var b = 0; b < n; b++) {
          var v = grid[a][b]; if (v == null || isNaN(v) || (nd != null && v === nd)) continue;
          var x = g.xmin + (c0 + (b + .5) * w / n) * pw, y = g.ymax - (r0 + (a + .5) * h / m) * ph;
          if (inPoly(x, y, pp)) vals.push(v);
        }
        if (!vals.length) { // parcel smaller than one pixel: use the pixel under its centre
          var cx = (minx + maxx) / 2, cy = (miny + maxy) / 2, col = Math.floor((cx - g.xmin) / pw), rw = Math.floor((g.ymax - cy) / ph), v1;
          if (col >= 0 && rw >= 0 && col < g.width && rw < g.height) { v1 = g.values ? g.values[e.band][rw][col] : (await g.getValues({ left: col, top: rw, right: col + 1, bottom: rw + 1, width: 1, height: 1 }))[e.band][0][0]; if (v1 != null && !isNaN(v1) && !(nd != null && v1 === nd)) vals = [v1]; }
        }
        if (!vals.length) { out.push({ name: nm, kind: e.prof.id, covered: false }); continue; }
        var item = { name: nm, kind: e.prof.id, title: e.prof.title, unit: (e.prof.unit || "").trim(), covered: true, categorical: !!e.cat, samples: vals.length };
        if (e.cat) {
          var cnt = {}; vals.forEach(function (v) { v = Math.round(v); cnt[v] = (cnt[v] || 0) + 1; });
          item.classes = Object.keys(cnt).map(function (k) { return { value: +k, label: e.names[k] || "Class " + k, pct: Math.round(100 * cnt[k] / vals.length), color: rgb(e.color(+k)) }; }).sort(function (p, q) { return q.pct - p.pct; });
          item.value = item.classes[0].value; item.label = item.classes[0].label;
        } else {
          var sum = 0, mn = vals[0], mx = vals[0]; vals.forEach(function (v) { sum += v; if (v < mn) mn = v; if (v > mx) mx = v; });
          item.value = sum / vals.length; item.min = mn; item.max = mx; item.range = e.range(); item.level = e.level(item.value); item.label = e.prof.lv[item.level];
          item.say = e.prof.say(item.label, fmt(item.value), e.prof.unit || ""); item.color = rgb(e.color(item.value));
        }
        out.push(item);
        }
        await e.setBand(keep);
      } catch (err) { console.warn("parcel stats failed", row.name, err); }
    }
    return out;
  }

  window.GX_RASTER = { readAll: readAll, polygonStats: polygonStats, profileOf: profileOf, fmt: fmt };


  /* find out WHY a layer won't open, in words the admin can act on */
  async function diagnose(url, err) {
    var m = String((err && err.message) || err || "");
    if (/could not load/i.test(m)) return "Couldn't load the map reading tools (cdn.jsdelivr.net / unpkg.com). Check your internet connection and try again.";
    try {
      var r = await fetch(url, { headers: { Range: "bytes=0-1023" } });
      if (r.status === 401 || r.status === 403) return "R2 refused the file (" + r.status + "). Turn on Public access for the bucket, or use the public r2.dev / custom-domain link.";
      if (r.status === 404) return "File not found at this link (404). Check the file name and link in Admin → Raster layers.";
      if (!r.ok) return "The file link answered with error " + r.status + ".";
      var b = new Uint8Array(await r.arrayBuffer()), t = String.fromCharCode(b[0], b[1]);
      if (!((t === "II" || t === "MM") && (b[2] === 42 || b[3] === 42 || b[2] === 43 || b[3] === 43))) var ct = r.headers.get("content-type") || "unknown type", shown = r.url || url;
      if (!/^https?:\/\//i.test(url)) return "The saved link is not a full web address (" + url.slice(0, 60) + "). It must start with https:// and point to your R2 public link.";
      return "That link answered with " + ct + ", not a GeoTIFF. Link used: " + shown.slice(0, 90) + (shown.length > 90 ? "…" : "") + ". Open it in your browser: it should download the .tif.";
      if (r.status === 200) return "R2 sent the whole file instead of a small piece. Add \"Range\" support: in the bucket CORS, allow header * and expose Content-Range, Accept-Ranges and Content-Length.";
      return "The file opens but can't be read. It is probably not a Cloud Optimized GeoTIFF or uses an unsupported compression. Re-export it with: gdal_translate in.tif out.tif -of COG -co COMPRESS=DEFLATE";
    } catch (e) {
      return "The browser was blocked from reading the file. In Cloudflare R2 → bucket → Settings → CORS, allow origin " + location.origin + " (methods GET, HEAD; headers *; expose Content-Range, Accept-Ranges, Content-Length). Also make sure the bucket's public link is on.";
    }
  }

  /* ---------- UI ---------- */
  function init(map) {
    var area = document.querySelector(".map-area") || document.body;
    var T = window.GX_TOOLS, panel, btn;
    panel = document.createElement("div"); panel.className = "rl-panel"; panel.id = "rlPanel";
    panel.innerHTML = "<h4>Map layers</h4><div class='rl-msg'>Loading…</div>";
    area.appendChild(panel);
    function stopAll(el) { ["click", "dblclick", "mousedown", "touchstart", "wheel"].forEach(function (ev) { el.addEventListener(ev, function (e) { e.stopPropagation(); }); }); }
    stopAll(panel);
    function toggle() { var s = !panel.classList.contains("show"); if (T) T.closePops(); panel.classList.toggle("show", s); }
    if (T) btn = T.add(T.svg("layers"), "Data layers", toggle, { first: true });
    else { btn = document.createElement("button"); btn.className = "gx-tool"; btn.textContent = "Layers"; btn.style.cssText = "position:absolute;top:12px;right:12px;z-index:650"; area.appendChild(btn); stopAll(btn); btn.addEventListener("click", toggle); }
    // keep other popups from stacking on top of this panel
    if (T) T.bar.addEventListener("click", function (e) { var b = e.target.closest(".gx-tool"); if (b && b !== btn) panel.classList.remove("show"); });

    var legend = document.createElement("div"); legend.className = "rl-legend"; stopAll(legend); area.appendChild(legend);
    var readout = document.getElementById("rasterReadout");
    var active = {};

    function drawLegend() {
      var ids = Object.keys(active), h = "";
      ids.forEach(function (id) {
        var e = active[id]; if (!e.g || !e.stats) return;
        var r = e.range(), u = e.prof.unit || "";
        h += "<div class='rl-lg'><b>" + esc(e.title()) + "</b>";
        if (e.cat) {
          (e.stats.classes || []).forEach(function (c) { h += "<div class='rl-cls'><i style='background:" + rgb(e.color(c)) + "'></i>" + esc(e.names[c] || "Class " + c) + "</div>"; });
        } else if (e.mode === "classes") {
          for (var i = 4; i >= 0; i--) {
            var a = r[0] + (r[1] - r[0]) * i / 5, b = r[0] + (r[1] - r[0]) * (i + 1) / 5;
            h += "<div class='rl-cls'><i style='background:" + rgb(lerp(RAMPS[e.rampKey].stops, (i + .5) / 5)) + "'></i>" + e.prof.lv[i] + "<em>" + fmt(a) + "–" + fmt(b) + "</em></div>";
          }
        } else {
          h += "<div class='rl-bar' style='background:linear-gradient(90deg," + RAMPS[e.rampKey].stops.map(rgb).join(",") + ")'></div><div class='rl-ends'><span>" + fmt(r[0]) + u + "</span><span>" + fmt(r[1]) + u + "</span></div>";
        }
        h += "</div>";
      });
      legend.innerHTML = h; legend.classList.toggle("show", !!h);
    }
    function esc(s) { var d = document.createElement("div"); d.textContent = String(s == null ? "" : s); return d.innerHTML; }

    function restyle(e) {
      if (!e.g) return;
      var was = e.layer; e.layer = e.build(); e.layer.addTo(map);
      if (was) map.removeLayer(was);
      drawLegend();
    }

    function render(rows) {
      panel.innerHTML = "<h4>Map layers</h4><div class='rl-sub'>Switch a layer on, then tap the map to read its value.</div>";
      if (!rows.length) { panel.insertAdjacentHTML("beforeend", "<div class='rl-msg'>No layers published yet. Once a raster is uploaded in the admin panel it appears here.</div>"); return; }
      rows.forEach(function (row) {
        var e = new Entry(row);
        var d = document.createElement("div"); d.className = "rl-item";
        var l = document.createElement("label"), cb = document.createElement("input"); cb.type = "checkbox";
        l.appendChild(cb); l.appendChild(document.createTextNode(row.name)); d.appendChild(l);
        if (row.description) { var s = document.createElement("small"); s.textContent = row.description.replace(/bands?\s*:[^\n]*/i, "").replace(/(\d+)\s*=\s*[^,;\n]+[,;\n]?\s*/g, "").trim() || e.prof.title; d.appendChild(s); }
        var msg = document.createElement("div"); msg.className = "rl-msg"; d.appendChild(msg);
        var more = document.createElement("div"); more.className = "rl-more"; d.appendChild(more);

        function buildMore() {
          var h = "";
          if (e.g.numberOfRasters > 1) {
            h += "<div class='rl-row'><span>Data</span><select data-k='band'>";
            for (var bi = 0; bi < e.g.numberOfRasters; bi++) h += "<option value='" + bi + "'" + (bi === e.band ? " selected" : "") + ">" + esc(e.bandLabel(bi)) + "</option>";
            h += "</select></div>";
          }
          if (!e.cat) {
            h += "<div class='rl-row'><span>Colours</span><select data-k='ramp'>" + Object.keys(RAMPS).map(function (k) { return "<option value='" + k + "'" + (k === e.rampKey ? " selected" : "") + ">" + RAMPS[k].name + "</option>"; }).join("") + "</select></div>";
            h += "<div class='rl-row'><span>View</span><div class='rl-seg'><button type='button' data-m='smooth' class='" + (e.mode === "smooth" ? "on" : "") + "'>Smooth</button><button type='button' data-m='classes' class='" + (e.mode === "classes" ? "on" : "") + "'>5 classes</button></div></div>";
          }
          h += "<div class='rl-row'><span>Opacity</span><input type='range' min='10' max='100' value='" + Math.round(e.opacity * 100) + "' data-k='op'></div>";
          var r = e.range();
          if (!e.cat) h += "<div class='rl-msg'>Typical range: " + fmt(r[0]) + " to " + fmt(r[1]) + (e.prof.unit || "") + " · shown as " + e.prof.title.toLowerCase() + "</div>";
          else h += "<div class='rl-msg'>" + (e.stats ? e.stats.classes.length : "") + " classes · " + e.prof.title + "</div>";
          h += "<div class='rl-row'><button type='button' class='rl-link' data-k='zoom'>Zoom to this layer</button></div>";
          more.innerHTML = h;
        }
        more.addEventListener("input", function (ev) { if (ev.target.dataset.k === "op") { e.opacity = ev.target.value / 100; if (e.layer) e.layer.setOpacity(e.opacity); } });
        more.addEventListener("change", async function (ev) {
          if (ev.target.dataset.k === "ramp") { e.rampKey = ev.target.value; restyle(e); }
          if (ev.target.dataset.k === "band") { msg.className = "rl-msg"; msg.textContent = "Reading this data…"; await e.setBand(+ev.target.value); restyle(e); buildMore(); msg.textContent = ""; }
        });
        more.addEventListener("click", function (ev) {
          var m = ev.target.closest("[data-m]"), z = ev.target.closest("[data-k=zoom]");
          if (m) { e.mode = m.dataset.m; restyle(e); buildMore(); }
          if (z && e.layer) { try { map.fitBounds(e.layer.getBounds()); } catch (_) {} }
        });

        cb.addEventListener("change", async function () {
          if (!cb.checked) {
            if (e.layer) map.removeLayer(e.layer); e.layer = null; delete active[row.id];
            more.classList.remove("show"); msg.textContent = ""; drawLegend(); return;
          }
          msg.className = "rl-msg"; msg.textContent = "Loading raster…";
          try {
            await ensureLibs(); ensureProj();
            if (!e.g) {
              var parse = window.parseGeoraster || window.GeoRaster;
              e.g = await parse(row.url);
              await e.setBand(0);
              if (e.prof.cat && !e.stats.cat) e.cat = false; // "class" in the name but continuous values
            }
            e.layer = e.build(); e.layer.addTo(map); active[row.id] = e;
            try { map.fitBounds(e.layer.getBounds()); } catch (_) {}
            buildMore(); more.classList.add("show"); msg.textContent = (e.stats && e.stats.lo == null) ? "Loaded, but no readable values were found in this data." : ""; drawLegend();
          } catch (err) {
            console.error("Raster layer failed:", err);
            cb.checked = false; msg.className = "rl-msg rl-err";
            msg.textContent = "Checking why…";
            diagnose(row.url, err).then(function (t) { msg.textContent = t; });
          }
        });
        panel.appendChild(d);
      });
    }

    /* ---------- tap the map → plain-language reading ---------- */
    var tapId = 0;
    map.on("click", async function (ev) {
      if (window.gxMeasuring) return;
      var ids = Object.keys(active); window.GX_RASTER_READOUT = null;
      if (!readout) return;
      if (!ids.length) { readout.innerHTML = ""; return; }
      var my = ++tapId, out = [], html = "";
      readout.innerHTML = "<div class='rl-msg'>Reading layers…</div>";
      for (var i = 0; i < ids.length; i++) {
        var e = active[ids[i]], res; try { res = await valueAt(e.g, ev.latlng, e.band); } catch (_) { res = { err: "read" }; }
        if (my !== tapId) return;
        var u = e.prof.unit || "", name = esc(e.title());
        if (res.err === "proj") { html += "<div class='rl-rd'><div class='t'>" + name + "</div><div class='m'>Can't read values for this file's map projection yet. Re-export it as WGS84 (EPSG:4326) or UTM.</div></div>"; continue; }
        if (res.err) { html += "<div class='rl-rd'><div class='t'>" + name + "</div><div class='m'>Couldn't read this point.</div></div>"; continue; }
        if (res.out || res.nodata) { html += "<div class='rl-rd'><div class='t'>" + name + "</div><div class='m'>" + (res.out ? "This layer doesn't cover this point." : "No data at this point.") + "</div></div>"; continue; }
        var v = res.v, col = rgb(e.color(v)), txt, lab;
        if (e.cat) {
          lab = e.names[Math.round(v)] || "Class " + Math.round(v);
          txt = "This area is mapped as <b>" + esc(lab) + "</b>.";
          html += "<div class='rl-rd'><div class='t'><i style='background:" + col + "'></i>" + name + "</div><div class='v'>" + esc(lab) + "</div><div class='m'>" + txt + "</div></div>";
          out.push({ layer: e.row.name, value: v, label: lab });
        } else {
          lab = e.prof.lv[e.level(v)]; var vs = fmt(v);
          txt = esc(e.prof.say(lab, vs, u));
          html += "<div class='rl-rd'><div class='t'><i style='background:" + col + "'></i>" + name + "</div><div class='v'>" + vs + u + " · " + esc(lab) + "</div><div class='m'>" + txt + "</div></div>";
          out.push({ layer: e.row.name, value: v, unit: u.trim(), level: lab });
        }
      }
      readout.innerHTML = "<div class='rl-read'>" + html + "</div>";
      window.GX_RASTER_READOUT = out;
    });

    supabaseClient.from("raster_layers").select("id,name,description,url,vmin,vmax").eq("is_active", true).order("created_at", { ascending: false })
      .then(function (r) {
        if (r.error) {
          return supabaseClient.from("raster_layers").select("id,name,description,url").eq("is_active", true)
            .then(function (r2) { if (r2.error) throw r2.error; render(r2.data || []); });
        }
        render(r.data || []);
      })
      .catch(function (err) { console.error(err); panel.innerHTML = "<h4>Map layers</h4><div class='rl-msg rl-err'>Couldn't load the layer list.</div>"; });
  }

  var tries = 0;
  (function wait() {
    if (!document.querySelector(".map-area")) return;
    var ready = typeof explorerMap !== "undefined" && explorerMap && typeof supabaseClient !== "undefined";
    if (ready && (window.GX_TOOLS || tries > 30)) return init(explorerMap);
    if (++tries < 100) setTimeout(wait, 100);
  })();
})();
