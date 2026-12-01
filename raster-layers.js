// GeoNEXA AI — Map Explorer: big raster layers (Cloud Optimized GeoTIFF files on Cloudflare R2).
// Layer list comes from the Supabase table `raster_layers`. Files are read in small pieces
// (HTTP Range requests), so a 690 MB COG never downloads in full.
(function () {
  var LIBS = {
    georaster: [
      "https://cdn.jsdelivr.net/npm/georaster@1.6.0/dist/georaster.browser.bundle.min.js",
      "https://unpkg.com/georaster@1.6.0/dist/georaster.browser.bundle.min.js"
    ],
    layer: [
      "https://cdn.jsdelivr.net/npm/georaster-layer-for-leaflet@3.10.0/dist/v3/georaster-layer-for-leaflet.min.js",
      "https://unpkg.com/georaster-layer-for-leaflet@3.10.0/dist/v3/georaster-layer-for-leaflet.min.js"
    ]
  };

  var css = document.createElement("style");
  css.textContent =
    ".rl-btn{position:absolute;top:12px;right:12px;z-index:600;padding:9px 13px;border-radius:12px;cursor:pointer;font:600 13px Inter,system-ui,sans-serif;color:#f3f6f8;background:rgba(14,20,28,.78);border:1px solid rgba(255,255,255,.16);-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px)}" +
    ".rl-panel{position:absolute;top:56px;right:12px;z-index:600;width:min(300px,calc(100vw - 24px));max-height:60vh;overflow:auto;padding:12px;border-radius:16px;display:none;color:#f3f6f8;font:13px Inter,system-ui,sans-serif;background:rgba(14,20,28,.86);border:1px solid rgba(255,255,255,.16);-webkit-backdrop-filter:blur(18px);backdrop-filter:blur(18px);box-shadow:0 14px 40px rgba(0,0,0,.5)}" +
    ".rl-panel.show{display:block}.rl-panel h4{margin:0 0 8px;font-size:13px}" +
    ".rl-item{padding:8px 0;border-top:1px solid rgba(255,255,255,.08)}.rl-item label{display:flex;gap:8px;align-items:center;cursor:pointer;font-weight:600}" +
    ".rl-item small{display:block;color:#8b99a6;margin:2px 0 0 26px}.rl-item input[type=range]{width:100%;margin-top:6px}" +
    ".rl-msg{color:#8b99a6;font-size:12px;margin-top:4px}.rl-err{color:#ff8d8d}";
  document.head.appendChild(css);

  function loadScript(urls) {
    return new Promise(function (resolve, reject) {
      var i = 0;
      (function next() {
        if (i >= urls.length) return reject(new Error("could not load " + urls[0]));
        var s = document.createElement("script");
        s.src = urls[i++]; s.onload = resolve; s.onerror = function () { s.remove(); next(); };
        document.head.appendChild(s);
      })();
    });
  }
  var libsReady = null;
  function ensureLibs() {
    if (window.GeoRasterLayer && (window.parseGeoraster || window.GeoRaster)) return Promise.resolve();
    if (!libsReady) libsReady = loadScript(LIBS.georaster).then(function () { return loadScript(LIBS.layer); });
    return libsReady.catch(function (e) { libsReady = null; throw e; });
  }

  function ramp(t) { // 0..1 → green → yellow → brown → white (elevation-style)
    var stops = [[34,139,34],[240,230,100],[160,110,60],[255,255,255]];
    var p = Math.min(Math.max(t, 0), 1) * (stops.length - 1), i = Math.min(Math.floor(p), stops.length - 2), f = p - i;
    var a = stops[i], b = stops[i + 1];
    return "rgb(" + [0, 1, 2].map(function (k) { return Math.round(a[k] + (b[k] - a[k]) * f); }).join(",") + ")";
  }

  function makeLayer(row, georaster) {
    var opts = { georaster: georaster, opacity: 0.8, resolution: 128 };
    var nd = georaster.noDataValue;
    if (georaster.numberOfRasters === 1) {
      var lo = row.vmin != null ? +row.vmin : (georaster.mins ? georaster.mins[0] : 0);
      var hi = row.vmax != null ? +row.vmax : (georaster.maxs ? georaster.maxs[0] : 3000);
      if (!(hi > lo)) { lo = 0; hi = 3000; }
      opts.pixelValuesToColorFn = function (v) {
        var x = v[0];
        if (x == null || isNaN(x) || (nd != null && x === nd)) return null;
        return ramp((x - lo) / (hi - lo));
      };
    }
    return new GeoRasterLayer(opts);
  }

  function init(map) {
    var area = document.querySelector(".map-area") || document.body;
    var btn = document.createElement("button");
    btn.type = "button"; btn.className = "rl-btn"; btn.textContent = "🗺️ Layers";
    var panel = document.createElement("div");
    panel.className = "rl-panel";
    panel.innerHTML = "<h4>Raster layers</h4><div class='rl-msg'>Loading…</div>";
    area.appendChild(btn); area.appendChild(panel);
    ["click", "dblclick", "mousedown", "touchstart", "wheel"].forEach(function (ev) {
      btn.addEventListener(ev, function (e) { e.stopPropagation(); });
      panel.addEventListener(ev, function (e) { e.stopPropagation(); });
    });
    btn.addEventListener("click", function () { panel.classList.toggle("show"); });

    var active = {};
    function render(rows) {
      panel.innerHTML = "<h4>Raster layers</h4>";
      if (!rows.length) { panel.insertAdjacentHTML("beforeend", "<div class='rl-msg'>No layers published yet.</div>"); return; }
      rows.forEach(function (row) {
        var d = document.createElement("div"); d.className = "rl-item";
        var l = document.createElement("label"), cb = document.createElement("input");
        cb.type = "checkbox"; l.appendChild(cb); l.appendChild(document.createTextNode(row.name));
        d.appendChild(l);
        if (row.description) { var s = document.createElement("small"); s.textContent = row.description; d.appendChild(s); }
        var msg = document.createElement("div"); msg.className = "rl-msg"; d.appendChild(msg);
        var rng = document.createElement("input"); rng.type = "range"; rng.min = 10; rng.max = 100; rng.value = 80; rng.style.display = "none"; d.appendChild(rng);
        rng.addEventListener("input", function () { if (active[row.id]) active[row.id].setOpacity(rng.value / 100); });
        cb.addEventListener("change", async function () {
          if (!cb.checked) { if (active[row.id]) { map.removeLayer(active[row.id]); delete active[row.id]; } rng.style.display = "none"; msg.textContent = ""; return; }
          msg.className = "rl-msg"; msg.textContent = "Loading raster…";
          try {
            await ensureLibs();
            var parse = window.parseGeoraster || window.GeoRaster;
            var georaster = await parse(row.url);
            var layer = makeLayer(row, georaster);
            layer.setOpacity(rng.value / 100);
            layer.addTo(map); active[row.id] = layer;
            try { map.fitBounds(layer.getBounds()); } catch (_) {}
            rng.style.display = "block"; msg.textContent = "";
          } catch (err) {
            console.error("Raster layer failed:", err);
            cb.checked = false; msg.className = "rl-msg rl-err";
            msg.textContent = "Couldn't load this layer. Check the file link and R2 CORS settings.";
          }
        });
        panel.appendChild(d);
      });
    }

    supabaseClient.from("raster_layers").select("id,name,description,url,vmin,vmax")
      .eq("is_active", true).order("created_at", { ascending: false })
      .then(function (r) {
        if (r.error) {
          // vmin/vmax columns may not exist yet — retry without them
          return supabaseClient.from("raster_layers").select("id,name,description,url").eq("is_active", true)
            .then(function (r2) { if (r2.error) throw r2.error; render(r2.data || []); });
        }
        render(r.data || []);
      })
      .catch(function (e) { console.error(e); panel.innerHTML = "<h4>Raster layers</h4><div class='rl-msg rl-err'>Couldn't load the layer list.</div>"; });
  }

  var tries = 0;
  (function wait() {
    if (typeof explorerMap !== "undefined" && explorerMap && typeof supabaseClient !== "undefined") return init(explorerMap);
    if (++tries < 100) setTimeout(wait, 100);
  })();
})();
