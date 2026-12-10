// GeoNEXA AI — Directions and live navigation for Map Explorer.
// Route from "my location" (or any point) to the selected plot/place, by car, bike or on foot,
// with step-by-step directions, live follow-me mode with spoken turns, and "Open in Google Maps".
(function () {
  var map, tools, pop, btn, route = null, line = null, casing = null, mk = [], me = null, meAcc = null, watch = null, following = false, speak = false;
  var start = null, end = null, mode = "car", picking = null, lastReroute = 0, stepIdx = 0, banner = null;
  var PROFILE = { car: "routed-car", bike: "routed-bike", foot: "routed-foot" };
  var LABEL = { car: "Drive", bike: "Bike", foot: "Walk" };

  var css = document.createElement("style");
  css.textContent =
    ".gx-nav{width:300px;max-height:68vh;overflow-y:auto}.gx-nav h4{margin:0 0 8px;font-size:14px}.gx-nav label{display:block;font-size:11px;opacity:.7;margin:8px 0 3px}" +
    ".gx-nav .row{display:flex;gap:6px;align-items:center}.gx-nav .pt{flex:1;padding:8px 10px;border-radius:9px;background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.14);font-size:12.5px;min-height:34px;word-break:break-word}" +
    ".gx-nav button{border:0;border-radius:9px;padding:8px 10px;font-family:inherit;font-weight:700;font-size:12px;cursor:pointer;background:rgba(255,255,255,.1);color:inherit}.gx-nav button.go{background:#14b8a6;color:#04201b}.gx-nav button.on{background:#14b8a6;color:#04201b}" +
    ".gx-nav .modes{display:flex;gap:6px;margin:10px 0}.gx-nav .modes button{flex:1}" +
    ".gx-nav .sum{margin:10px 0;padding:10px;border-radius:10px;background:rgba(20,184,166,.15);font-size:13px}.gx-nav .sum b{font-size:18px;display:block}" +
    ".gx-nav ol{margin:8px 0 0;padding:0;list-style:none;font-size:12.5px}.gx-nav li{display:flex;gap:8px;padding:7px 0;border-bottom:1px solid rgba(255,255,255,.1)}.gx-nav li.cur{background:rgba(20,184,166,.18);border-radius:8px;padding:7px 6px}" +
    ".gx-nav li i{font-style:normal;width:22px;text-align:center;flex:none}.gx-nav li span{opacity:.65;margin-left:auto;white-space:nowrap}" +
    ".gx-nav .err{color:#f87171;font-size:12.5px;margin-top:8px}" +
    ".gx-navbar{position:absolute;left:12px;right:70px;top:12px;z-index:660;max-width:440px;padding:12px 14px;border-radius:14px;background:rgba(14,20,28,.94);color:#fff;font:600 14px Inter,system-ui,sans-serif;border:1px solid rgba(20,184,166,.6);display:none}.gx-navbar.show{display:block}.gx-navbar small{display:block;font-weight:500;opacity:.7;margin-top:3px;font-size:12px}" +
    ".gx-navdot{width:18px;height:18px;border-radius:50%;background:#3b82f6;border:3px solid #fff;box-shadow:0 0 0 6px rgba(59,130,246,.3)}" +
    ".gx-pin{width:26px;height:26px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);border:3px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,.5)}";
  document.head.appendChild(css);

  function esc(s) { var d = document.createElement("div"); d.textContent = String(s == null ? "" : s); return d.innerHTML; }
  function km(m) { return m >= 1000 ? (m / 1000).toFixed(m >= 10000 ? 0 : 1) + " km" : Math.round(m / 10) * 10 + " m"; }
  function dur(s) { var m = Math.round(s / 60); return m >= 60 ? Math.floor(m / 60) + " h " + (m % 60) + " min" : Math.max(1, m) + " min"; }
  function fmtPt(p) { return p ? (p.label || p.lat.toFixed(5) + ", " + p.lng.toFixed(5)) : "Not set"; }

  function say(step) {
    var m = step.maneuver || {}, t = m.type, md = (m.modifier || "").replace("sharp ", "sharp ").replace("slight ", "slightly "), nm = step.name ? " onto " + step.name : "";
    if (t === "depart") return "Head " + (m.bearing_after != null ? compass(m.bearing_after) : "out") + (step.name ? " on " + step.name : "");
    if (t === "arrive") return "You have arrived at your destination";
    if (t === "roundabout" || t === "rotary") return "At the roundabout, take exit " + (m.exit || "") + nm;
    if (t === "continue" || (t === "new name")) return "Continue straight" + (step.name ? " on " + step.name : "");
    if (t === "merge") return "Merge " + md + nm;
    if (t === "fork") return "Keep " + (md.indexOf("left") >= 0 ? "left" : "right") + " at the fork" + nm;
    if (t === "end of road") return "At the end of the road turn " + md + nm;
    return "Turn " + (md || "ahead") + nm;
  }
  function compass(b) { return ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"][Math.round(b / 45) % 8]; }
  function icon(step) {
    var m = step.maneuver || {}, md = m.modifier || "";
    if (m.type === "arrive") return "🏁"; if (m.type === "depart") return "🚩";
    if (m.type === "roundabout" || m.type === "rotary") return "⭮";
    if (md.indexOf("left") >= 0) return md.indexOf("slight") >= 0 ? "↖" : "⬅"; if (md.indexOf("right") >= 0) return md.indexOf("slight") >= 0 ? "↗" : "➡";
    if (md === "uturn") return "↩"; return "⬆";
  }

  /* ---------- geometry ---------- */
  function dist(a, b) { return map.distance(a, b); }
  function offRoute(pos, coords) { // metres from pos to the nearest route segment (flat approximation)
    var best = Infinity, k = Math.cos(pos[0] * Math.PI / 180);
    for (var i = 0; i < coords.length - 1; i++) {
      var ax = coords[i][1] * k, ay = coords[i][0], bx = coords[i + 1][1] * k, by = coords[i + 1][0], px = pos[1] * k, py = pos[0];
      var dx = bx - ax, dy = by - ay, t = dx || dy ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy))) : 0;
      var d = Math.sqrt(Math.pow(px - (ax + t * dx), 2) + Math.pow(py - (ay + t * dy), 2)) * 111320;
      if (d < best) best = d;
    }
    return best;
  }

  /* ---------- routing ---------- */
  async function fetchRoute(a, b, m) {
    var c = a.lng + "," + a.lat + ";" + b.lng + "," + b.lat, q = "?overview=full&geometries=geojson&steps=true";
    var urls = ["https://routing.openstreetmap.de/" + PROFILE[m] + "/route/v1/driving/" + c + q];
    if (m === "car") urls.push("https://router.project-osrm.org/route/v1/driving/" + c + q);
    var last = "No route service answered.";
    for (var i = 0; i < urls.length; i++) {
      try {
        var ctl = new AbortController(), to = setTimeout(function () { ctl.abort(); }, 12000);
        var r = await fetch(urls[i], { signal: ctl.signal }); clearTimeout(to);
        var j = await r.json();
        if (j.code === "Ok" && j.routes && j.routes[0]) return j.routes[0];
        last = j.code === "NoRoute" ? "No road or path connects these two points." : (j.message || "No route found.");
      } catch (e) { last = "Couldn't reach the route service. Check your internet and try again."; }
    }
    throw new Error(last);
  }
  function clearRoute(keepPts) {
    [line, casing].forEach(function (l) { if (l) map.removeLayer(l); }); line = casing = null;
    mk.forEach(function (m) { map.removeLayer(m); }); mk = []; route = null; stepIdx = 0;
    if (banner) banner.classList.remove("show");
  }
  function pin(p, color) { return L.marker([p.lat, p.lng], { interactive: false, icon: L.divIcon({ className: "", html: '<div class="gx-pin" style="background:' + color + '"></div>', iconSize: [26, 26], iconAnchor: [4, 24] }) }).addTo(map); }

  async function go(keepView) {
    var err = pop.querySelector(".err"); err.textContent = "";
    if (!end && typeof currentSelection !== "undefined" && currentSelection) end = { lat: currentSelection.lat, lng: currentSelection.lng, label: currentSelection.label };
    if (!end) { err.textContent = "Choose a destination first: tap a plot or place on the map, or use \"Pick on map\"."; return; }
    if (!start) { try { start = await locate(); } catch (e) { err.textContent = e.message; return; } }
    if (window.GX_REPORT) GX_REPORT("navigation");
    var g = pop.querySelector("button.go"); g.disabled = true; g.textContent = "Finding the way…";
    try {
      route = await fetchRoute(start, end, mode);
      clearRouteLayers();
      var pts = route.geometry.coordinates.map(function (c) { return [c[1], c[0]]; });
      casing = L.polyline(pts, { color: "#fff", weight: 9, opacity: .9 }).addTo(map);
      line = L.polyline(pts, { color: "#0d9488", weight: 5 }).addTo(map);
      mk = [pin(start, "#3b82f6"), pin(end, "#ff8c00")];
      if (!keepView) map.fitBounds(line.getBounds(), { padding: [60, 60] });
      stepIdx = 0; render();
    } catch (e) { err.textContent = e.message; }
    g.disabled = false; g.textContent = "Get directions";
  }
  function clearRouteLayers() { [line, casing].forEach(function (l) { if (l) map.removeLayer(l); }); line = casing = null; mk.forEach(function (m) { map.removeLayer(m); }); mk = []; }

  function locate() {
    return new Promise(function (res, rej) {
      if (!navigator.geolocation) return rej(new Error("This device can't share its location. Pick the start on the map instead."));
      navigator.geolocation.getCurrentPosition(function (p) { res({ lat: p.coords.latitude, lng: p.coords.longitude, label: "My location" }); },
        function () { rej(new Error("Couldn't get your location. Allow location for this site, or pick the start on the map.")); }, { enableHighAccuracy: true, timeout: 12000 });
    });
  }

  /* ---------- panel ---------- */
  function render() {
    var steps = route ? route.legs.reduce(function (a, l) { return a.concat(l.steps); }, []) : [];
    var gm = end ? "https://www.google.com/maps/dir/?api=1" + (start && start.label !== "My location" ? "&origin=" + start.lat + "," + start.lng : "") + "&destination=" + end.lat + "," + end.lng + "&travelmode=" + (mode === "car" ? "driving" : mode === "bike" ? "bicycling" : "walking") : "#";
    pop.innerHTML =
      "<h4>🧭 Directions</h4>" +
      "<label>From</label><div class='row'><div class='pt'>" + esc(fmtPt(start)) + "</div><button data-a='me' title='Use my location'>📍</button><button data-a='pickStart' title='Pick on map'>🗺️</button></div>" +
      "<label>To</label><div class='row'><div class='pt'>" + esc(fmtPt(end)) + "</div><button data-a='sel' title='Use selected plot'>🏷️</button><button data-a='pickEnd' title='Pick on map'>🗺️</button></div>" +
      "<div class='modes'>" + ["car", "bike", "foot"].map(function (m) { return "<button data-m='" + m + "' class='" + (m === mode ? "on" : "") + "'>" + ({ car: "🚗 ", bike: "🚲 ", foot: "🚶 " })[m] + LABEL[m] + "</button>"; }).join("") + "</div>" +
      "<button class='go' data-a='go' style='width:100%'>Get directions</button><div class='err'></div>" +
      (route ? "<div class='sum'><b>" + dur(route.duration) + " · " + km(route.distance) + "</b>" + LABEL[mode] + " via the quickest route</div>" +
        "<div class='row'><button data-a='follow' class='go' style='flex:1'>" + (following ? "■ Stop navigation" : "▶ Start navigation") + "</button><button data-a='voice' class='" + (speak ? "on" : "") + "' title='Spoken turns'>🔊</button></div>" +
        "<div class='row' style='margin-top:6px'><a href='" + gm + "' target='_blank' rel='noopener' style='flex:1;text-align:center;padding:8px;border-radius:9px;background:rgba(255,255,255,.1);color:inherit;text-decoration:none;font-weight:700;font-size:12px'>Open in Google Maps</a><button data-a='clear'>Clear</button></div>" +
        "<ol>" + steps.map(function (s, i) { return "<li class='" + (following && i === stepIdx ? "cur" : "") + "'><i>" + icon(s) + "</i><div>" + esc(say(s)) + "</div><span>" + (s.distance ? km(s.distance) : "") + "</span></li>"; }).join("") + "</ol>" : "");
    pop.querySelectorAll("[data-m]").forEach(function (b) { b.onclick = function () { mode = b.dataset.m; if (route) go(true); else render(); }; });
    pop.querySelectorAll("[data-a]").forEach(function (b) { b.onclick = function () { act(b.dataset.a); }; });
  }
  async function act(a) {
    var err = pop.querySelector(".err");
    if (a === "go") return go();
    if (a === "me") { try { start = await locate(); render(); } catch (e) { err.textContent = e.message; } return; }
    if (a === "sel") { if (typeof currentSelection !== "undefined" && currentSelection) { end = { lat: currentSelection.lat, lng: currentSelection.lng, label: currentSelection.label }; render(); } else err.textContent = "Nothing selected yet. Tap a plot or place on the map."; return; }
    if (a === "pickStart" || a === "pickEnd") { pickOnMap(a === "pickStart" ? "start" : "end"); return; }
    if (a === "clear") { stopFollow(); clearRoute(); end = null; render(); return; }
    if (a === "follow") return following ? stopFollow() : startFollow();
    if (a === "voice") { speak = !speak; if (speak) talk("Spoken directions on"); render(); }
  }
  function pickOnMap(which) {
    picking = which; GX_TOOLS.closePops(); window.gxMeasuring = true;
    var n = document.createElement("div"); n.className = "gx-pill"; n.style.cssText = "top:12px;left:50%;transform:translateX(-50%)"; n.textContent = "Tap the map to set the " + (which === "start" ? "start" : "destination"); GX_TOOLS.area.appendChild(n);
    map.once("click", function (e) {
      var p = { lat: e.latlng.lat, lng: e.latlng.lng, label: null }; if (which === "start") start = p; else end = p;
      n.remove(); setTimeout(function () { window.gxMeasuring = false; }, 50); picking = null;
      pop.classList.add("show"); render(); if (start && end) go();
    });
  }

  /* ---------- live navigation ---------- */
  function talk(t) { try { if (speak && window.speechSynthesis) { speechSynthesis.cancel(); speechSynthesis.speak(new SpeechSynthesisUtterance(t)); } } catch (_) {} }
  function startFollow() {
    if (!route) return;
    if (!navigator.geolocation) { pop.querySelector(".err").textContent = "This device can't share its location."; return; }
    following = true; GX_TOOLS.closePops();
    if (!banner) { banner = document.createElement("div"); banner.className = "gx-navbar"; GX_TOOLS.area.appendChild(banner); }
    banner.classList.add("show"); banner.innerHTML = "Finding your position…";
    var steps = route.legs.reduce(function (a, l) { return a.concat(l.steps); }, []); stepIdx = 1;
    watch = navigator.geolocation.watchPosition(function (p) {
      var pos = [p.coords.latitude, p.coords.longitude];
      if (!me) { me = L.marker(pos, { interactive: false, zIndexOffset: 1000, icon: L.divIcon({ className: "", html: '<div class="gx-navdot"></div>', iconSize: [18, 18], iconAnchor: [9, 9] }) }).addTo(map); } else me.setLatLng(pos);
      map.setView(pos, Math.max(map.getZoom(), 17), { animate: true });
      // stepIdx = the next manoeuvre still ahead of us (step 0 is just "depart")
      if (stepIdx < 1) stepIdx = 1;
      steps = route.legs.reduce(function (a, l) { return a.concat(l.steps); }, []);
      stepIdx = Math.min(stepIdx, steps.length - 1);
      var ml = steps[stepIdx].maneuver.location;
      if (dist(pos, [ml[1], ml[0]]) < 30 && stepIdx < steps.length - 1) { stepIdx++; ml = steps[stepIdx].maneuver.location; talk(say(steps[stepIdx])); }
      var cur = steps[stepIdx], toNext = dist(pos, [ml[1], ml[0]]);
      banner.innerHTML = icon(cur) + " " + esc(say(cur)) + "<small>in " + km(toNext) + " · " + km(dist(pos, [end.lat, end.lng])) + " to go</small>";
      if (pop && pop.classList.contains("show")) render();
      if (dist(pos, [end.lat, end.lng]) < 25) { banner.innerHTML = "🏁 You have arrived<small>" + esc(fmtPt(end)) + "</small>"; talk("You have arrived"); stopFollow(true); return; }
      var pts = route.geometry.coordinates.map(function (c) { return [c[1], c[0]]; });
      if (Date.now() - lastReroute > 15000 && offRoute(pos, pts) > 80) { lastReroute = Date.now(); start = { lat: pos[0], lng: pos[1], label: "My location" }; banner.innerHTML = "Off route. Finding a new way…"; go(true).then(function () { stepIdx = 1; }); }
    }, function () { banner.innerHTML = "Can't get your position. Allow location for this site."; }, { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 });
  }
  function stopFollow(arrived) {
    following = false; if (watch != null) { navigator.geolocation.clearWatch(watch); watch = null; }
    if (me) { map.removeLayer(me); me = null; }
    if (banner && !arrived) banner.classList.remove("show");
    if (pop && pop.classList.contains("show")) render();
  }

  function init() {
    map = explorerMap; tools = GX_TOOLS;
    pop = tools.popup("gxNavPop"); pop.classList.add("gx-nav");
    var ic = '<svg class="gx-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="m3 11 18-8-8 18-2-8-8-2Z"/></svg>';
    btn = tools.add(ic, "Directions", function () {
      var open = pop.classList.contains("show"); tools.closePops();
      if (!open) {
        if (typeof currentSelection !== "undefined" && currentSelection && !end) end = { lat: currentSelection.lat, lng: currentSelection.lng, label: currentSelection.label };
        pop.classList.add("show"); render();
      }
    });
  }
  function start() { if (window.GX_FEATURES) GX_FEATURES.ready(function (f) { if (f.on("map_nav")) init(); }); else init(); }
  if (window.GX_TOOLS && window.explorerMap) start(); else window.addEventListener("gx-tools-ready", start, { once: true });
})();
