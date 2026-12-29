// GeoNEXA — parcel map picture for reports: satellite basemap + neighbouring plots + the plot itself
// with lettered corners and side lengths. Returns a JPEG (for the PDF) and a data URL (for the page).
(function (g) {
  var R = 6378137, TS = 256;
  function mx(lon) { return R * lon * Math.PI / 180; }
  function my(lat) { return R * Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)); }
  function ringsOf(geo) {
    if (!geo) return [];
    var polys = geo.type === "Polygon" ? [geo.coordinates] : geo.type === "MultiPolygon" ? geo.coordinates : [];
    return polys; // array of polygons -> each is array of rings
  }
  function groundDist(a, b) {
    var la = (a[1] + b[1]) / 2 * Math.PI / 180, dx = (b[0] - a[0]) * 111320 * Math.cos(la), dy = (b[1] - a[1]) * 110574;
    return Math.sqrt(dx * dx + dy * dy);
  }
  function bearing(a, b) {
    var la = (a[1] + b[1]) / 2 * Math.PI / 180, dx = (b[0] - a[0]) * Math.cos(la), dy = b[1] - a[1];
    return (Math.atan2(dx, dy) * 180 / Math.PI + 360) % 360;
  }
  var DIRS = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];
  function dirName(b) { return DIRS[Math.round(b / 45) % 8]; }
  function lineDirName(b) { b = b % 180; var n = Math.round(b / 45) % 4; return ["north–south", "north-east to south-west", "east–west", "north-west to south-east"][n]; }

  function loadTile(url) {
    return new Promise(function (res) {
      var im = new Image(); im.crossOrigin = "anonymous";
      var t = setTimeout(function () { res(null); }, 9000);
      im.onload = function () { clearTimeout(t); res(im); };
      im.onerror = function () { clearTimeout(t); res(null); };
      im.src = url;
    });
  }
  function nice(m) { var n = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000], b = n[0]; n.forEach(function (v) { if (v <= m) b = v; }); return b; }

  async function render(opts) {
    var geo = opts.geo, polys = ringsOf(geo);
    if (!polys.length) return null;
    var W = 1200, H = 800, all = [];
    polys.forEach(function (p) { p.forEach(function (r) { r.forEach(function (c) { all.push(c); }); }); });
    var minLo = 1e9, maxLo = -1e9, minLa = 1e9, maxLa = -1e9;
    all.forEach(function (c) { minLo = Math.min(minLo, c[0]); maxLo = Math.max(maxLo, c[0]); minLa = Math.min(minLa, c[1]); maxLa = Math.max(maxLa, c[1]); });
    var cLo = (minLo + maxLo) / 2, cLa = (minLa + maxLa) / 2;
    var dxm = Math.max((maxLo - minLo) * 111320 * Math.cos(cLa * Math.PI / 180), 1), dym = Math.max((maxLa - minLa) * 110574, 1);
    var cosl = Math.cos(cLa * Math.PI / 180);
    // frame in Mercator metres (3:2), with room around the plot for neighbours
    var fw = Math.max(dxm * 2.0 / cosl, dym * 2.0 / cosl * W / H, 140 / cosl), fh = fw * H / W;
    var cMx = mx(cLo), cMy = my(cLa), minMx = cMx - fw / 2, maxMy = cMy + fh / 2;
    function px(c) { return (mx(c[0]) - minMx) / fw * W; }
    function py(c) { return (maxMy - my(c[1])) / fh * H; }
    // neighbours
    var neigh = [];
    try {
      var sb = opts.sb;
      if (sb) {
        var halfLo = fw / 2 / R * 180 / Math.PI, halfLa = (fh / 2 / R * 180 / Math.PI) * cosl;
        var r = await sb.rpc("get_parcels_in_bounds", { p_west: cLo - halfLo, p_south: cLa - halfLa, p_east: cLo + halfLo, p_north: cLa + halfLa, p_limit: 250 });
        var feats = (r && r.data && r.data.features) || [];
        feats.forEach(function (f) {
          var pr = f.properties || {};
          if ((opts.upi && pr.upi === opts.upi) || (opts.gid && pr.gid === opts.gid)) return;
          neigh.push(f);
        });
      }
    } catch (_) {}
    (opts.neighbours || []).forEach(function (n) {   // neighbours supplied by the national tiles
      if (!n || !n.geometry || (opts.upi && n.upi === opts.upi)) return;
      if (neigh.some(function (f) { return f.properties && f.properties.upi === n.upi; })) return;
      neigh.push({ type: "Feature", properties: { upi: n.upi }, geometry: n.geometry });
    });
    function draw(withBase) {
      var cv = document.createElement("canvas"); cv.width = W; cv.height = H;
      var x = cv.getContext("2d");
      x.fillStyle = "#e9f1ef"; x.fillRect(0, 0, W, H);
      return { cv: cv, x: x };
    }
    // basemap tiles
    var base = draw(), basemap = false;
    if (!opts.noBase) try {
      var mpp = fw / W, z = Math.max(10, Math.min(18, Math.ceil(Math.log(156543.034 / mpp) / Math.LN2)));
      var n = Math.pow(2, z), size = 2 * Math.PI * R / n, org = -Math.PI * R;
      var tx0 = Math.floor((minMx - org) / size), tx1 = Math.floor((minMx + fw - org) / size);
      var ty0 = Math.floor((Math.PI * R - maxMy) / size), ty1 = Math.floor((Math.PI * R - (maxMy - fh)) / size);
      var jobs = [];
      for (var ty = ty0; ty <= ty1; ty++) for (var tx = tx0; tx <= tx1; tx++) (function (tx, ty) {
        jobs.push(loadTile("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/" + z + "/" + ty + "/" + tx).then(function (im) {
          if (!im) return;
          var x0 = (org + tx * size - minMx) / fw * W, y0 = (maxMy - (Math.PI * R - ty * size)) / fh * H, tw = size / fw * W, th = size / fh * H;
          base.x.drawImage(im, x0 - .5, y0 - .5, tw + 1, th + 1);
          basemap = true;
        }));
      })(tx, ty);
      if (jobs.length <= 36) await Promise.all(jobs);
    } catch (_) {}
    var cv = base.cv, x = base.x;
    function path(ring) { ring.forEach(function (c, i) { if (i) x.lineTo(px(c), py(c)); else x.moveTo(px(c), py(c)); }); x.closePath(); }
    // neighbours
    x.lineJoin = "round";
    neigh.forEach(function (f) {
      ringsOf(f.geometry).forEach(function (p) {
        x.beginPath(); p.forEach(path);
        x.fillStyle = "rgba(255,255,255,.10)"; x.fill("evenodd");
        x.lineWidth = 2; x.strokeStyle = basemap ? "rgba(255,236,150,.95)" : "rgba(120,140,140,.9)"; x.stroke();
      });
    });
    function label(t, lx, ly, size, col) {
      x.font = "700 " + size + "px Arial, sans-serif"; x.textAlign = "center"; x.textBaseline = "middle";
      x.lineWidth = Math.max(4, size / 4); x.strokeStyle = "rgba(0,0,0,.75)"; x.strokeText(t, lx, ly);
      x.fillStyle = col || "#fff"; x.fillText(t, lx, ly);
    }
    neigh.forEach(function (f) {
      var pr = f.properties || {}, p = ringsOf(f.geometry)[0]; if (!p || !pr.upi) return;
      var xs = p[0].map(px), ys = p[0].map(py), w = Math.max.apply(0, xs) - Math.min.apply(0, xs), h = Math.max.apply(0, ys) - Math.min.apply(0, ys);
      if (w < 110 || h < 40) return;
      label(String(pr.upi).split("/").pop(), (Math.max.apply(0, xs) + Math.min.apply(0, xs)) / 2, (Math.max.apply(0, ys) + Math.min.apply(0, ys)) / 2, 20, "#ffe9a8");
    });
    // the plot itself
    polys.forEach(function (p) {
      x.beginPath(); p.forEach(path);
      x.fillStyle = "rgba(34,224,171,.30)"; x.fill("evenodd");
      x.lineWidth = 9; x.strokeStyle = "rgba(0,0,0,.55)"; x.stroke();
      x.lineWidth = 5; x.strokeStyle = "#22e0ab"; x.stroke();
    });
    // corners + side lengths (first polygon's outer ring)
    var ring = polys[0][0].slice(); if (ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1]) ring.pop();
    var info = { corners: ring.length, longest: null, widthM: dxm, heightM: dym, neighbors: neigh.length, basemap: basemap, sides: [] };
    var cx = ring.reduce(function (s, c) { return s + px(c); }, 0) / ring.length, cy = ring.reduce(function (s, c) { return s + py(c); }, 0) / ring.length;
    var showSides = ring.length <= 12;
    for (var i = 0; i < ring.length; i++) {
      var a = ring[i], b = ring[(i + 1) % ring.length], len = groundDist(a, b);
      info.sides.push(len);
      if (!info.longest || len > info.longest.m) info.longest = { m: len, bearing: bearing(a, b) };
      if (showSides && len >= 2) {
        var mxp = (px(a) + px(b)) / 2, myp = (py(a) + py(b)) / 2, vx = mxp - cx, vy = myp - cy, vl = Math.sqrt(vx * vx + vy * vy) || 1;
        label((len >= 10 ? Math.round(len) : len.toFixed(1)) + " m", mxp + vx / vl * 34, myp + vy / vl * 22, 22, "#fff");
      }
    }
    if (showSides) ring.forEach(function (c, i) {
      x.beginPath(); x.arc(px(c), py(c), 9, 0, 6.283); x.fillStyle = "#fff"; x.fill(); x.lineWidth = 3; x.strokeStyle = "#0a8f80"; x.stroke();
      x.font = "700 13px Arial"; x.fillStyle = "#064"; x.textAlign = "center"; x.textBaseline = "middle"; x.fillText(String.fromCharCode(65 + i), px(c), py(c) + .5);
    });
    label(opts.upi ? "Your plot" : "Plot", cx, cy, 26, "#aaffea");
    // scale bar, north arrow, attribution
    var bar = nice(fw * cosl * 0.2), barPx = bar / cosl / fw * W;
    x.fillStyle = "rgba(0,0,0,.55)"; x.fillRect(16, H - 62, barPx + 52, 46);
    x.strokeStyle = "#fff"; x.lineWidth = 3; x.beginPath(); x.moveTo(30, H - 30); x.lineTo(30 + barPx, H - 30); x.moveTo(30, H - 38); x.lineTo(30, H - 24); x.moveTo(30 + barPx, H - 38); x.lineTo(30 + barPx, H - 24); x.stroke();
    x.font = "700 16px Arial"; x.fillStyle = "#fff"; x.textAlign = "left"; x.textBaseline = "alphabetic"; x.fillText(bar + " m", 30, H - 42);
    x.fillStyle = "rgba(0,0,0,.55)"; x.fillRect(W - 62, 14, 48, 74);
    x.fillStyle = "#fff"; x.beginPath(); x.moveTo(W - 38, 22); x.lineTo(W - 50, 62); x.lineTo(W - 26, 62); x.closePath(); x.fill();
    x.font = "700 16px Arial"; x.textAlign = "center"; x.fillText("N", W - 38, 82);
    if (basemap) { x.font = "12px Arial"; x.textAlign = "right"; x.fillStyle = "rgba(255,255,255,.85)"; x.fillText("Imagery © Esri, Maxar, Earthstar Geographics", W - 8, H - 8); }
    var url;
    try { url = cv.toDataURL("image/jpeg", 0.88); }
    catch (e) { return opts._retry ? null : render(Object.assign({}, opts, { _retry: true, sb: opts.sb, noBase: true })); }
    var b64 = url.split(",")[1], bin = atob(b64), bytes = new Uint8Array(bin.length);
    for (var k = 0; k < bin.length; k++) bytes[k] = bin.charCodeAt(k);
    return { dataUrl: url, jpeg: bytes, w: W, h: H, info: info };
  }

  function describe(info, upi, areaSqm) {
    var parts = [];
    parts.push("This plot" + (upi ? " (UPI " + upi + ")" : "") + " has " + info.corners + " corner" + (info.corners === 1 ? "" : "s") + (info.corners <= 12 ? " (marked A" + (info.corners > 1 ? " to " + String.fromCharCode(64 + info.corners) : "") + ")" : "") + " and measures about " + Math.round(info.widthM) + " m by " + Math.round(info.heightM) + " m" + (areaSqm ? ", with an area of about " + Math.round(areaSqm).toLocaleString() + " m²" : "") + ".");
    if (info.longest) parts.push("Its longest side is about " + Math.round(info.longest.m) + " m and runs " + lineDirName(info.longest.bearing) + ".");
    parts.push(info.neighbors ? info.neighbors + " neighbouring plot" + (info.neighbors === 1 ? " is" : "s are") + " shown around it, outlined in " + (info.basemap ? "yellow" : "grey") + "." : "No neighbouring plots were found in the data around it.");
    return parts.join(" ");
  }
  g.GeoNexaParcelMap = { render: render, describe: describe };
})(window);
