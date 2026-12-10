// GeoNEXA AI — Live Monitor. Heartbeat line, vital signs, database pulse, attack watch.
// Truth rules: the line only spikes for real events; if the database stops answering the line goes flat and red.
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { var d = document.createElement("div"); d.textContent = String(s == null ? "" : s); return d.innerHTML; };
  var sb = null, snap = null, level = "normal", dbOk = true, dbHist = [], lastBeatPoll = 0, soundOn = false, rt = "off", fails = 0, lastFail = null, okSince = Date.now();
  var KIND = {
    page_view: ["viewed a page", "#35d0ff", "◦", .28], search: ["searched", "#35d0ff", "⌕", .3], ai_request: ["asked GeoNEXA AI", "#a78bfa", "✦", .5],
    login_ok: ["signed in", "#19f58b", "→", .6], logout: ["signed out", "#6f8394", "←", .4], signup: ["new sign-up", "#19f58b", "+", .85],
    map_3d: ["opened 3D map", "#35d0ff", "◈", .4], navigation: ["asked for directions", "#35d0ff", "➤", .4],
    otp_requested: ["asked for a code", "#ffb020", "✉", .6], password_reset: ["password reset", "#ffb020", "✉", .6],
    message: ["sent a private message", "#a78bfa", "✉", .5], community_post: ["posted in the community", "#a78bfa", "✎", .5], engineer_chat: ["wrote in engineer chat", "#a78bfa", "✎", .5],
    saved_property: ["saved a property", "#35d0ff", "★", .45], listing: ["listed land for sale", "#19f58b", "⌂", .7], verification: ["sent a verification", "#ffb020", "✓", .6],
    service_request: ["requested a service", "#ffb020", "☰", .7], boq_saved: ["saved a BOQ", "#35d0ff", "▤", .45], class_seat: ["took a class seat", "#19f58b", "▶", .8],
    payment_started: ["started a payment", "#ffb020", "$", .6], payment_ok: ["PAID", "#19f58b", "$", 1], payment_failed: ["payment FAILED", "#ff4d5e", "$", .9],
    ai_answer: ["AI answered", "#a78bfa", "✦", .4], email_sent: ["email sent", "#19f58b", "✉", .35], email_failed: ["email FAILED", "#ff4d5e", "✉", 1],
    login_failed: ["FAILED sign-in", "#ff4d5e", "!", 1], xss_blocked: ["attack code in a form", "#ff4d5e", "☠", 1], rate_limited: ["blocked by rate limit", "#ffb020", "⛔", .8], error: ["error", "#ff4d5e", "!", 1]
  };
  var THREAT = { login_failed: 1, xss_blocked: 1, rate_limited: 1, error: 1, email_failed: 1, payment_failed: 1 };
  function safe(fn) { return function () { try { return fn.apply(this, arguments); } catch (e) { console.warn("monitor", e); } }; }

  /* ---------- layout: drag to move, ⇔ to resize, saved on this device ---------- */
  var LK = "gx_live_layout_v1", SIZES = ["4", "6", "8", "12"];
  function saveLayout() { try { var o = { order: [], size: {} }; document.querySelectorAll("#grid .w").forEach(function (w) { o.order.push(w.dataset.id); o.size[w.dataset.id] = w.dataset.w; }); localStorage.setItem(LK, JSON.stringify(o)); } catch (_) {} }
  function loadLayout() {
    try {
      var o = JSON.parse(localStorage.getItem(LK) || "null"); if (!o) return; var g = $("grid");
      (o.order || []).forEach(function (id) { var w = g.querySelector("[data-id='" + id + "']"); if (w) g.appendChild(w); });
      Object.keys(o.size || {}).forEach(function (id) { var w = g.querySelector("[data-id='" + id + "']"); if (w && SIZES.indexOf(o.size[id]) >= 0) w.dataset.w = o.size[id]; });
    } catch (_) {}
  }
  function initLayout() {
    loadLayout();
    document.querySelectorAll(".sz").forEach(function (b) { b.onclick = function () { var w = b.closest(".w"), i = SIZES.indexOf(w.dataset.w); w.dataset.w = SIZES[(i + 1) % SIZES.length]; saveLayout(); resizeAll(); }; });
    if (window.Sortable) Sortable.create($("grid"), { handle: ".wh", filter: "button,a", preventOnFilter: false, animation: 180, ghostClass: "sortable-ghost", chosenClass: "sortable-chosen", delay: 80, delayOnTouchOnly: true, onEnd: function () { saveLayout(); resizeAll(); } });
    else $("msg").textContent = "Drag and drop is unavailable (couldn't load it). Everything else works.";
    $("rst").onclick = function () { try { localStorage.removeItem(LK); } catch (_) {} location.reload(); };
  }

  /* ---------- audio ---------- */
  var ac = null;
  function beep(freq, ms, vol) {
    if (!soundOn) return;
    try { ac = ac || new (window.AudioContext || window.webkitAudioContext)(); var o = ac.createOscillator(), g = ac.createGain(); o.frequency.value = freq; o.type = "sine"; g.gain.value = vol || .04; o.connect(g); g.connect(ac.destination); o.start(); o.stop(ac.currentTime + ms / 1000); } catch (_) {}
  }

  /* ---------- heartbeat (ECG) ---------- */
  var ecg = $("ecg"), cx = ecg.getContext("2d"), E = { w: 0, h: 0, x: 0, lastY: 0, pulses: [], color: "#19f58b", flashUntil: 0, t: 0 };
  function sizeCanvas(c, h) { var r = c.getBoundingClientRect(), d = Math.min(2, window.devicePixelRatio || 1); c.width = Math.max(10, r.width * d); c.height = h * d; c.getContext("2d").setTransform(d, 0, 0, d, 0, 0); return { w: r.width, h: h }; }
  function gauss(u, m, s) { return Math.exp(-Math.pow(u - m, 2) / (2 * s * s)); }
  function wave(u) { return u < 0 || u > 1 ? 0 : .09 * gauss(u, .12, .04) - .12 * gauss(u, .3, .012) + gauss(u, .34, .013) - .26 * gauss(u, .385, .014) + .2 * gauss(u, .62, .06); }
  function pulse(amp, threat) { E.pulses.push({ t0: performance.now(), amp: amp, threat: !!threat }); if (E.pulses.length > 60) E.pulses.shift(); if (threat) E.flashUntil = performance.now() + 1800; }
  var ecgInit = safe(function () { var s = sizeCanvas(ecg, 210); E.w = s.w; E.h = s.h; E.x = 0; E.lastY = E.h * .62; cx.clearRect(0, 0, E.w, E.h); });
  var ecgFrame = safe(function (now) {
    var dt = Math.min(50, now - (E.t || now)); E.t = now;
    var base = E.h * .62, off = 0, i, p;
    for (i = E.pulses.length - 1; i >= 0; i--) { p = E.pulses[i]; var u = (now - p.t0) / 520; if (u > 1) { E.pulses.splice(i, 1); continue; } off += (p.threat ? -1 : 1) * wave(u) * p.amp * E.h * .5; }
    var noise = dbOk ? (Math.random() - .5) * 1.4 : 0;
    var y = dbOk ? base - off + noise : base;
    var col = !dbOk ? "#ff4d5e" : now < E.flashUntil ? "#ff4d5e" : level === "critical" ? "#ff4d5e" : level === "elevated" ? "#ffb020" : "#19f58b";
    var step = Math.max(1, dt * .16), x2 = E.x + step;
    cx.clearRect(x2 + 2, 0, 26, E.h);
    cx.strokeStyle = col; cx.lineWidth = 2.2; cx.shadowColor = col; cx.shadowBlur = 8; cx.lineJoin = "round"; cx.beginPath(); cx.moveTo(E.x, E.lastY); cx.lineTo(x2, y); cx.stroke();
    E.x = x2; E.lastY = y; if (E.x > E.w) { E.x = 0; cx.clearRect(0, 0, 30, E.h); E.lastY = y; }
    $("bpmN").style.color = col; ecgFrame.raf = requestAnimationFrame(ecgFrame);
  });

  /* ---------- feed ---------- */
  var events = new Map(), shown = new Set();
  function timeStr(t) { var d = new Date(t); return d.toLocaleTimeString([], { hour12: false }); }
  var renderFeed = safe(function () {
    var arr = Array.from(events.values()).sort(function (a, b) { return b.id - a.id; }).slice(0, 60), f = $("feed"), h = "";
    arr.forEach(function (e) {
      var k = KIND[e.kind] || [e.kind, "#6f8394", "•", .3], isNew = !shown.has(e.id);
      h += "<div class='ev" + (isNew && shown.size ? " new" : "") + "' style='--c:" + k[1] + "'><span class='t mono'>" + timeStr(e.at) + "</span><span class='k'>" + k[2] + "</span><span><b style='color:" + k[1] + "'>" + esc(e.who || "someone") + "</b> " + esc(k[0]) + "</span><span class='r mono'>" + esc(e.ref || "") + "</span></div>";
      shown.add(e.id);
    });
    f.innerHTML = h || "<div class='mut'>Waiting for activity. Open the site on your phone and tap around.</div>";
    $("fcount").textContent = arr.length ? arr.length + " latest" : "";
  });
  function addEvent(e, live) {
    if (!e || events.has(e.id)) { if (e && events.has(e.id) && e.who) events.get(e.id).who = e.who; return; }
    events.set(e.id, e);
    if (live) { var k = KIND[e.kind] || [0, 0, 0, .3]; pulse(k[3], THREAT[e.kind]); beep(THREAT[e.kind] ? 220 : 880, THREAT[e.kind] ? 220 : 60, THREAT[e.kind] ? .08 : .03); }
  }

  /* ---------- vitals (numbers bounce when they change) ---------- */
  var vals = {};
  function tile(key, label, v, cls) {
    var el = document.getElementById("v_" + key), grid = $("vit");
    if (!el) { el = document.createElement("div"); el.id = "v_" + key; el.className = "v"; el.innerHTML = "<span>" + esc(label) + "</span><b class='num'>–</b>"; grid.appendChild(el); }
    el.classList.remove("warn", "bad"); if (cls) el.classList.add(cls);
    var b = el.querySelector("b"), nv = v == null ? "–" : String(v);
    if (vals[key] !== nv) { b.textContent = nv; if (vals[key] != null) { el.classList.remove("bump"); void el.offsetWidth; el.classList.add("bump"); } vals[key] = nv; }
  }
  var renderVitals = safe(function () {
    var s = snap || {}, k60 = s.per_kind_60s || {}, k1h = s.per_kind_1h || {};
    tile("online", "Online now", s.online, null);
    tile("epm", "Actions / minute", s.epm, null);
    tile("signups", "Sign-ups, last hour", s.signups_1h, null);
    var lf = k1h.login_failed || 0; tile("lf", "Failed sign-ins, 1 h", lf, lf >= 10 ? "bad" : lf >= 4 ? "warn" : null);
    var left = s.ai_cap != null ? Math.max(0, s.ai_cap - (s.ai_used || 0)) : null; tile("ai", "AI answers left today", left, left != null && left < s.ai_cap * .1 ? "bad" : left != null && left < s.ai_cap * .3 ? "warn" : null);
    tile("err", "Errors, 24 h", s.errors_24h, (s.errors_24h || 0) >= 5 ? "bad" : (s.errors_24h || 0) >= 1 ? "warn" : null);
    $("bpmN").textContent = s.epm != null ? s.epm : "0";
  });

  /* ---------- attack watch ---------- */
  var renderThreats = safe(function () {
    var th = (snap && snap.threats) || [], lv = level, lbl = { normal: "All quiet", elevated: "Watch closely", critical: "Possible attack" };
    var h = "<div class='lv'><div class='big " + lv + "'></div><div><b style='font-size:18px'>" + lbl[lv] + "</b><div class='mut'>" + (lv === "normal" ? "No signs of attack in the last minutes." : th.length + " warning" + (th.length > 1 ? "s" : "")) + "</div></div></div>";
    h += th.map(function (t) { return "<div class='th " + (t.sev === "high" ? "high" : "") + "'><b>" + esc(t.title) + "</b>" + esc(t.detail) + "<small>What to do: " + esc(t.advice) + "</small></div>"; }).join("");
    if (!th.length) h += "<div class='mut'>Watching for: password guessing, sign-up and email-code spam, attack code typed into forms, accounts acting faster than a person, rate-limit hits and error bursts.</div>";
    $("thr").innerHTML = h;
  });

  /* ---------- charts ---------- */
  var drawMinutes = safe(function () {
    var c = $("min"), s = sizeCanvas(c, 150), g = c.getContext("2d"), a = (snap && snap.minutes) || [], w = s.w, h = s.h - 18, mx = Math.max.apply(null, a.concat([1])), bw = w / 30;
    g.clearRect(0, 0, w, s.h); g.strokeStyle = "#14202b"; g.fillStyle = "#6f8394"; g.font = "10px ui-monospace,monospace";
    for (var i = 0; i <= 3; i++) { var y = h - h * i / 3; g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); if (i) g.fillText(Math.round(mx * i / 3), 2, y - 2); }
    a.forEach(function (v, i) { var bh = v / mx * (h - 6); g.fillStyle = i === a.length - 1 ? "#35d0ff" : "#19f58b"; g.globalAlpha = i === a.length - 1 ? 1 : .8; g.fillRect(i * bw + 2, h - bh, bw - 4, bh); }); g.globalAlpha = 1;
    g.fillStyle = "#6f8394"; g.fillText("30 min ago", 2, s.h - 4); g.textAlign = "right"; g.fillText("now", w - 2, s.h - 4); g.textAlign = "left";
  });
  var drawDb = safe(function () {
    var c = $("dbc"), s = sizeCanvas(c, 130), g = c.getContext("2d"), a = dbHist.slice(-60), w = s.w, h = s.h;
    g.clearRect(0, 0, w, h); g.strokeStyle = "#14202b"; for (var i = 1; i < 4; i++) { g.beginPath(); g.moveTo(0, h * i / 4); g.lineTo(w, h * i / 4); g.stroke(); }
    var mx = Math.max.apply(null, a.filter(function (v) { return v != null; }).concat([600]));
    var col = !dbOk ? "#ff4d5e" : (a[a.length - 1] || 0) > 1000 ? "#ff4d5e" : (a[a.length - 1] || 0) > 300 ? "#ffb020" : "#19f58b";
    g.strokeStyle = col; g.lineWidth = 2; g.shadowColor = col; g.shadowBlur = 6; g.beginPath();
    a.forEach(function (v, i) { var x = (i / 59) * w, y = v == null ? h - 4 : h - 8 - (v / mx) * (h - 20); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.stroke(); g.shadowBlur = 0;
    a.forEach(function (v, i) { if (v == null) { var x = (i / 59) * w; g.fillStyle = "#ff4d5e"; g.fillRect(x - 2, h - 10, 4, 8); } });
  });
  var renderMix = safe(function () {
    var k = (snap && snap.per_kind_1h) || {}, ks = Object.keys(k).sort(function (a, b) { return k[b] - k[a]; }), mx = Math.max.apply(null, ks.map(function (x) { return k[x]; }).concat([1]));
    $("mix").innerHTML = ks.length ? ks.map(function (x) { var m = KIND[x] || [x, "#6f8394"]; return "<div class='br'><span>" + esc(m[0].replace("FAILED ", "failed ")) + "</span><div><i style='width:" + Math.max(2, k[x] / mx * 100) + "%;--c:" + m[1] + "'></i></div><b class='num'>" + k[x] + "</b></div>"; }).join("") : "<div class='mut'>Nothing recorded in the last hour yet.</div>";
  });
  function resizeAll() { ecgInit(); drawMinutes(); drawDb(); }

  /* ---------- connection + polling ---------- */
  function setConn(state) {
    rt = state; var d = $("cdot"), t = $("ctxt");
    d.className = "dot " + (state === "live" ? "live" : state === "poll" ? "poll" : "off");
    t.textContent = state === "live" ? "LIVE" : state === "poll" ? "Updating every 2 s" : "Offline";
  }
  var polling = false;
  var poll = safe(async function () {
    if (polling) return; polling = true; var t0 = performance.now();
    try {
      var r = await sb.rpc("admin_live_snapshot");
      if (r.error) throw r.error;
      var ms = Math.round(performance.now() - t0); snap = r.data; dbOk = true; dbHist.push(ms); if (fails) { fails = 0; okSince = Date.now(); }
      var prev = level; level = snap.level || "normal";
      (snap.recent || []).slice().reverse().forEach(function (e) { addEvent(e, false); });
      $("msg").textContent = ""; $("dbms").textContent = ms + " ms"; $("dbms").style.color = ms > 1000 ? "#ff4d5e" : ms > 300 ? "#ffb020" : "#19f58b";
      $("dbtxt").textContent = "Supabase is answering · up for " + Math.max(1, Math.round((Date.now() - okSince) / 60000)) + " min";
      pulse(.22, false);
      if (level === "critical" && prev !== "critical") { beep(180, 500, .09); }
      $("lvl").className = "pill " + level; $("lvl").textContent = level === "normal" ? "● Normal" : level === "elevated" ? "▲ Elevated" : "⚠ Possible attack";
      document.title = (level === "critical" ? "⚠ ATTACK? " : "") + "Live Monitor — GeoNEXA AI";
      if (rt === "off") setConn("poll");
    } catch (e) {
      dbOk = false; fails++; lastFail = new Date(); dbHist.push(null); setConn("off");
      var m = e && e.message ? e.message : String(e);
      $("dbms").textContent = "DOWN"; $("dbms").style.color = "#ff4d5e"; $("dbtxt").textContent = "No answer from Supabase for " + fails + " check" + (fails > 1 ? "s" : "") + ". Last error: " + m;
      $("msg").textContent = /function|exist|schema cache/i.test(m) ? "The monitor is not installed yet. Run supabase/live-monitor.sql in the Supabase SQL Editor." : "Can't reach the database right now: " + m;
      $("lvl").className = "pill critical"; $("lvl").textContent = "⚠ Database not answering"; if (fails === 1) beep(180, 500, .09);
    }
    if (dbHist.length > 120) dbHist = dbHist.slice(-120);
    renderVitals(); renderThreats(); renderFeed(); renderMix(); drawMinutes(); drawDb(); polling = false;
  });

  function startRealtime() {
    try {
      var ch = sb.channel("gx-live-activity").on("postgres_changes", { event: "INSERT", schema: "public", table: "activity_log" }, function (p) { addEvent(p.new, true); renderFeed(); })
        .subscribe(function (s) { if (s === "SUBSCRIBED") setConn("live"); else if (s === "CHANNEL_ERROR" || s === "TIMED_OUT" || s === "CLOSED") setConn(dbOk ? "poll" : "off"); });
    } catch (_) { setConn("poll"); }
  }

  window.addEventListener("load", async function () {
    var t = 0; while (!window.supabaseClient && t++ < 60) await new Promise(function (r) { setTimeout(r, 100); });
    sb = window.supabaseClient; if (!sb) { $("msg").textContent = "Couldn't load the connection. Refresh the page."; return; }
    initLayout(); ecgInit(); ecgFrame.raf = requestAnimationFrame(ecgFrame);
    window.addEventListener("resize", safe(function () { clearTimeout(resizeAll.t); resizeAll.t = setTimeout(resizeAll, 150); }));
    $("snd").onclick = function () { soundOn = !soundOn; this.textContent = soundOn ? "🔔 Sound on" : "🔇 Sound off"; this.classList.toggle("on", soundOn); if (soundOn) beep(880, 90, .05); };
    $("fs").onclick = function () { var d = document.documentElement; if (document.fullscreenElement) document.exitFullscreen(); else if (d.requestFullscreen) d.requestFullscreen(); document.body.classList.toggle("wall"); };
    document.addEventListener("fullscreenchange", function () { document.body.classList.toggle("wall", !!document.fullscreenElement); });
    renderVitals(); renderFeed(); renderThreats();
    await poll(); startRealtime();
    setInterval(function () { if (!document.hidden) poll(); }, 2000);
    setInterval(function () { if (document.hidden) poll(); }, 15000);
  });
})();
