// GeoNEXA — admin statistics + health check.
// Built so that nothing can take the whole page down: every number and every check is loaded on its own,
// a failure only marks that one tile red, and a missing database function falls back to direct counts.
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { var d = document.createElement("div"); d.textContent = String(s == null ? "" : s); return d.innerHTML; };
  var SETUP = { qs_boqs: "boq.sql", qs_projects: "qs-tracker.sql", admin_service_requests: "service-requests.sql", service_requests: "service-requests.sql", online: "online-classes.sql", training_classes: "online-classes.sql", system_events: "system-log.sql", feature_flags: "feature-control.sql", feature_testers: "feature-control.sql" };
  function setupMsg(err) { // turns "relation x does not exist" into a plain instruction
    err = String(err || ""); if (!/does not exist|schema cache|not find the function|relation/i.test(err)) return null;
    var m = err.match(/"?(?:public\.)?([a-z_]+)"?\s+does not exist/i) || err.match(/function public\.([a-z_]+)/i) || err.match(/\.([a-z_]+)\(/);
    var f = m && SETUP[m[1]]; var f2 = f || (/service_requests/.test(err) ? "service-requests.sql" : null);
    return "Not set up yet" + (f2 ? " — run supabase/" + f2 + " in Supabase" : " — run its SQL file in Supabase");
  }
  var sb = window.supabaseClient;
  var TILES = {
    gPeople: [["users_total", "All users"], ["users_7d", "New, 7 days"], ["users_30d", "New, 30 days"], ["subscribed", "Active subscriptions"], ["engineers", "Engineers / surveyors"], ["notaires", "Notaires"], ["admins", "Admins"], ["verifications_pending", "Verifications waiting"]],
    gAct: [["online_15m", "Online now (15 min)"], ["active_24h", "Active, 24 hours"], ["active_7d", "Active, 7 days"], ["dm_24h", "Private messages, 24 h"], ["community_24h", "Community posts, 24 h"], ["ai_today", "AI requests today"]],
    gLand: [["parcels", "Parcels in database"], ["saved_properties", "Saved properties"], ["listings", "Marketplace listings"], ["boqs", "Saved BOQs"], ["qs_projects", "QS projects"]],
    gPlat: [["direct_messages", "Private messages (all)"], ["community_msgs", "Community posts (all)"], ["engineer_msgs", "Engineer chat (all)"], ["rasters_active", "Active map layers"], ["db_mb", "Database size (MB)"]]
  };
  // direct-count fallback if admin_site_stats() is not installed or fails
  var FALLBACK = { users_total: ["profiles"], saved_properties: ["saved_properties"], listings: ["land_listings"], boqs: ["qs_boqs"], qs_projects: ["qs_projects"], notaires: ["notaires"], direct_messages: ["direct_messages"], community_msgs: ["community_messages"] };

  function timeout(p, ms, what) {
    return new Promise(function (res, rej) {
      var t = setTimeout(function () { rej(new Error(what + " took longer than " + ms / 1000 + " s")); }, ms);
      Promise.resolve(p).then(function (v) { clearTimeout(t); res(v); }, function (e) { clearTimeout(t); rej(e); });
    });
  }
  function fmt(n) { return Number(n).toLocaleString("en"); }
  function tile(label, o) {
    if (!o) return "<div class='st bad'><span>" + esc(label) + "</span><b>Unavailable</b><small>no answer</small></div>";
    if (o.err) return "<div class='st bad'><span>" + esc(label) + "</span><b>Unavailable</b><small>" + esc(o.err) + "</small></div>";
    return "<div class='st'><span>" + esc(label) + "</span><b>" + fmt(o.v) + "</b></div>";
  }
  var COLORS = { gPeople: "#14b8a6", gAct: "#3b82f6", gLand: "#f59e0b", gPlat: "#a855f7" };
  function barRows(g, stats) {
    var rows = TILES[g].filter(function (t) { return t[0] !== "db_mb"; }).map(function (t) { return [t[1], stats[t[0]]]; });
    var vals = rows.map(function (r) { return r[1] && !r[1].err ? Number(r[1].v) || 0 : 0; }), mx = Math.max.apply(null, vals.concat([1]));
    var h = "<div class='bc'>" + rows.map(function (r, i) {
      var o = r[1];
      if (!o || o.err) return "<div class='sbr bad'><span>" + esc(r[0]) + "</span><div class='bt'><em class='x'>" + esc((o && o.err && setupMsg(o.err)) || ("Does not exist" + (o && o.err ? " — " + o.err : " — run admin-stats.sql"))) + "</em></div><b>–</b></div>";
      return "<div class='sbr'><span>" + esc(r[0]) + "</span><div class='bt'><i style='width:" + Math.max(vals[i] ? 1.5 : 0, vals[i] / mx * 100) + "%;background:" + COLORS[g] + "'></i></div><b>" + fmt(vals[i]) + "</b></div>";
    }).join("") + "<div class='ax'><span></span><div style='display:flex;justify-content:space-between'><span style='display:inline'>0</span><span style='display:inline'>" + fmt(Math.round(mx / 2)) + "</span><span style='display:inline'>" + fmt(mx) + "</span></div></div></div>";
    if (stats.db_mb && g === "gPlat") h += tile("Database size (MB)", stats.db_mb).replace("class='st", "style='margin-top:10px' class='st");
    return h;
  }
  var AI_CAP = 1400, MAIL_CAP = 500;
  async function setLimit(key, val) { var r = await sb.rpc('admin_set_limit', { p_key: key, p_value: val }); if (r.error) { alert('Could not save: ' + r.error.message + (/function/i.test(r.error.message) ? ' — run supabase/limits.sql first.' : '')); return; } run(); }
  function meter(title, o, cap, unit, note, key) {
    if (!o || o.err) return "<div class='lm'><div class='row'><span>" + esc(title) + "</span><b style='color:#f87171'>–</b></div><div class='m'><em>Does not exist" + (o && o.err ? " — " + esc(o.err) : "") + "</em></div><small>" + esc(note) + "</small></div>";
    var u = Number(o.v) || 0, left = Math.max(0, cap - u), pct = Math.min(100, u / cap * 100), col = pct >= 90 ? "#dc2626" : pct >= 70 ? "#eab308" : "#14b8a6";
    return "<div class='lm'><div class='row'><span>" + esc(title) + "</span><b>" + fmt(u) + " used · <span style='color:" + col + "'>" + fmt(left) + " left</span> of " + fmt(cap) + " " + unit + "</b></div><div class='m'><i style='width:" + Math.max(u ? 1 : 0, pct) + "%;background:" + col + "'></i></div><small>" + esc(note) + "</small>" + (key ? "<div style='margin-top:8px;display:flex;gap:6px;align-items:center'><input type='number' min='1' value='" + cap + "' data-lim='" + key + "' style='width:110px;background:#0b121a;color:#e8edf2;border:1px solid #1d2a38;border-radius:8px;padding:6px 8px'><button class='btn' data-save='" + key + "' type='button'>Change limit</button></div>" : "") + "</div>";
  }
  function paintLimits(stats) {
    try {
      if (document.activeElement && $("limits").contains(document.activeElement)) return;
      var d = new Date(), pac = new Date(d.toLocaleString("en-US", { timeZone: "America/Los_Angeles" })), mid = new Date(pac); mid.setHours(24, 0, 0, 0);
      var hrs = Math.max(0, Math.round((mid - pac) / 36e5 * 10) / 10);
      var em = stats.emails_today, fl = stats.emails_failed_today; var aiCap = stats.limit_ai && !stats.limit_ai.err ? stats.limit_ai.v : AI_CAP, mailCap = stats.limit_email && !stats.limit_email.err ? stats.limit_email.v : MAIL_CAP;
      $("limits").innerHTML =
        meter("AI phrases (answers) today", stats.ai_today, aiCap, "answers", "When this is used up the GeoNEXA Engine answers instead. Raise it after you upgrade Gemini. Resets in about " + hrs + " hours.", "ai_daily") +
        meter("Emails sent today", em, mailCap, "emails", "Raise it after you move to a bigger email service." + (fl && !fl.err && fl.v ? " " + fl.v + " failed today." : "") + " Counted from the weather-email function.", "email_daily");
      $("limits").querySelectorAll("[data-save]").forEach(function (b) { b.onclick = function () { var v = parseInt($("limits").querySelector("[data-lim='" + b.dataset.save + "']").value, 10); if (!(v >= 1)) { alert("Enter a number from 1 up."); return; } setLimit(b.dataset.save, v); }; });
    } catch (e) { $("limits").innerHTML = "<div class='st bad'><b>Couldn't draw the limits</b></div>"; }
  }

  /* ---- heartbeat strip on every statistics card ---- */
  var ECG = [];
  function wave(p) { // one PQRST beat, p in 0..1
    function g(c, w, a) { var d = (p - c) / w; return a * Math.exp(-d * d); }
    return g(.12, .035, .12) + g(.205, .008, -.14) + g(.225, .010, 1) + g(.248, .010, -.28) + g(.42, .05, .22);
  }
  function setupEcg() {
    document.querySelectorAll(".sx").forEach(function (card) {
      var wb = card.querySelector(".wb"); if (!wb || wb.querySelector(".ecgS")) return;
      var c = document.createElement("canvas"); c.className = "ecgS"; c.height = 54;
      wb.insertBefore(c, wb.firstChild);
      ECG.push({ card: card, c: c, amp: {}, col: "#19f58b", state: "ok" });
    });
    if (!ECG.length) return;
    var t0 = performance.now();
    function frame(now) {
      var T = (now - t0) / 1000;
      ECG.forEach(function (e) {
        var c = e.c, dpr = window.devicePixelRatio || 1, w = c.clientWidth; if (!w || !c.offsetParent) return;
        if (c.width !== Math.round(w * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(54 * dpr); }
        var x = c.getContext("2d"); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, w, 54);
        var st = e.card.dataset.ecg || "ok", col = st === "bad" ? "#ff4d5e" : st === "warn" ? "#ffb020" : "#19f58b";
        var period = st === "warn" ? .62 : .86, speed = 110, base = 36, scale = 30;
        x.lineWidth = 1.8; x.strokeStyle = col; x.shadowColor = col; x.shadowBlur = 6; x.beginPath();
        for (var px = 0; px <= w; px += 2) {
          var tm = T - (w - px) / speed, y = 0;
          if (st !== "bad") {
            var k = Math.floor(tm / period), ph = (tm - k * period) / period, a = e.amp[k] || 1;
            y = wave(ph) * a + (st === "warn" ? Math.sin(tm * 40) * .03 : 0);
          }
          var yy = base - y * scale; if (px === 0) x.moveTo(px, yy); else x.lineTo(px, yy);
        }
        x.stroke();
        x.shadowBlur = 0; x.fillStyle = col; var hy = base - (st === "bad" ? 0 : wave(((T % period) / period)) * (e.amp[Math.floor(T / period)] || 1)) * scale;
        x.beginPath(); x.arc(w - 2, hy, 3, 0, 6.3); x.fill();
      });
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
    window.__ecgBeat = function (card) { ECG.forEach(function (e) { if (e.card === card) { var k = Math.floor(((performance.now() - t0) / 1000) / (e.card.dataset.ecg === "warn" ? .62 : .86)); e.amp[k] = 1.7; e.amp[k + 1] = 1.4; } }); };
  }
  function ecgState() {
    document.querySelectorAll(".sx").forEach(function (card) {
      var bad = card.querySelectorAll(".sbr.bad, .st.bad, .lm .m em, .sev.error, #health .sdot.bad, .h .sdot.bad").length;
      var rows = card.querySelectorAll(".sbr, .st, .lm, .h").length || 1;
      var st = bad === 0 ? "ok" : bad >= rows ? "bad" : "warn";
      if (card.querySelector(".banner.bad")) st = "bad";
      card.dataset.ecg = st;
    });
  }
  var PREV = {};
  var SEL = ".bt i, .lm .m i, .sbars i";
  function snap() {
    var m = {};
    document.querySelectorAll(".sx").forEach(function (card) {
      var id = card.dataset.id; card.querySelectorAll(SEL).forEach(function (el, i) {
        var h = !!el.closest(".sbars"); m[id + ":" + i] = { p: h ? "height" : "width", v: el.style[h ? "height" : "width"], t: (el.parentNode.parentNode.querySelector("b") || {}).textContent };
      });
    });
    return m;
  }
  function animate(prev) {
    document.querySelectorAll(".sx").forEach(function (card) {
      var id = card.dataset.id; card.querySelectorAll(SEL).forEach(function (el, i) {
        var h = !!el.closest(".sbars"), p = h ? "height" : "width", fin = el.style[p], old = prev[id + ":" + i];
        el.classList.add("live");
        el.style.transition = "none"; el.style[p] = old ? old.v : "0%";
        void el.offsetWidth;
        el.style.transition = ""; el.style[p] = fin;
        var b = !h && el.parentNode.parentNode.querySelector("b");
        if (b && old && old.t !== b.textContent) { if (window.__ecgBeat) window.__ecgBeat(card); b.classList.remove("tk"); void b.offsetWidth; b.classList.add("tk"); }
      });
    });
  }
  function paint(stats) {
    var before = snap(); paintInner(stats); animate(before); ecgState();
  }
  function paintInner(stats) {
    paintLimits(stats);
    Object.keys(TILES).forEach(function (g) {
      try { $(g).innerHTML = barRows(g, stats); }
      catch (e) { $(g).innerHTML = "<div class='st bad'><b>Couldn't draw this chart</b></div>"; }
    });
    try {
      var s = stats.signups;
      if (!s || s.err) $("signups").innerHTML = "<div style='width:100%;align-self:center;background:#dc2626;color:#fff;font-weight:700;font-size:12px;padding:8px 12px;border-radius:8px'>Does not exist" + (s && s.err ? " — " + esc(s.err) : "") + "</div>";
      else { var mx = Math.max.apply(null, s.map(function (x) { return x.n; }).concat([1])); $("signups").innerHTML = s.map(function (x) { return "<div><u>" + x.n + "</u><i style='height:" + Math.max(2, x.n / mx * 80) + "px'></i><em>" + esc(x.d) + "</em></div>"; }).join(""); }
    } catch (_) {}
    try {
      var r = stats.roles;
      $("roles").innerHTML = !r ? "" : r.err ? "<span>Roles unavailable</span>" : r.map(function (x) { return "<span>" + esc(x.r) + " · <b>" + fmt(x.n) + "</b></span>"; }).join("");
    } catch (_) {}
  }

  async function loadStats() {
    try {
      var r = await timeout(sb.rpc("admin_site_stats"), 15000, "Statistics");
      if (r.error) throw r.error;
      return { data: r.data || {}, via: "rpc" };
    } catch (e) {
      // fallback: count what we can, table by table
      var out = {}, ks = Object.keys(FALLBACK);
      await Promise.all(ks.map(async function (k) {
        try {
          var q = await timeout(sb.from(FALLBACK[k][0]).select("*", { count: "exact", head: true }), 8000, FALLBACK[k][0]);
          out[k] = q.error ? { err: q.error.message } : { v: q.count || 0 };
        } catch (x) { out[k] = { err: x.message }; }
      }));
      out.__note = "Full statistics are off (" + (e.message || e) + "). Run supabase/admin-stats.sql to turn them on. Showing basic counts only.";
      return { data: out, via: "fallback" };
    }
  }

  /* ---------- health checks: each one is separate and timed ---------- */
  function check(name, fn) {
    var t0 = performance.now();
    return timeout(fn(), 9000, name).then(function (d) {
      return { name: name, st: d && d.warn ? "warn" : "ok", ms: Math.round(performance.now() - t0), note: (d && d.note) || "" };
    }, function (e) { return { name: name, st: "bad", ms: Math.round(performance.now() - t0), note: e && e.message ? e.message : String(e) }; });
  }
  function checks() {
    var list = [
      check("Database", async function () { var r = await sb.from("profiles").select("id", { head: true, count: "exact" }); if (r.error) throw r.error; return { note: fmt(r.count || 0) + " profiles reachable" }; }),
      check("Sign-in service", async function () { var r = await sb.auth.getSession(); if (r.error || !r.data.session) throw new Error(r.error ? r.error.message : "no session"); return { note: "session valid" }; }),
      check("Admin check on the server", async function () { var r = await sb.rpc("gx_is_admin"); if (r.error) throw r.error; if (!r.data) throw new Error("server does not see you as admin"); return { note: "confirmed" }; }),
      check("File storage", async function () { var r = await sb.storage.from("avatars").list("", { limit: 1 }); if (r.error) throw r.error; return { note: "avatars bucket reachable" }; }),
      check("Live updates (chat, online status)", function () {
        return new Promise(function (res, rej) {
          var ch = sb.channel("gx-health-" + Date.now()), done = false;
          var to = setTimeout(function () { if (!done) { done = true; try { sb.removeChannel(ch); } catch (_) {} rej(new Error("did not connect")); } }, 7000);
          ch.subscribe(function (s) {
            if (done) return;
            if (s === "SUBSCRIBED") { done = true; clearTimeout(to); try { sb.removeChannel(ch); } catch (_) {} res({ note: "connected" }); }
            else if (s === "CHANNEL_ERROR" || s === "TIMED_OUT" || s === "CLOSED") { done = true; clearTimeout(to); try { sb.removeChannel(ch); } catch (_) {} rej(new Error(s)); }
          });
        });
      }),
      check("Parcel search (map)", async function () { var r = await sb.rpc("get_parcels_in_bounds", { p_west: 29.78, p_south: -2.24, p_east: 29.79, p_north: -2.23, p_limit: 1 }); if (r.error) throw r.error; return { note: "ok" }; }),
      check("AI daily counter", async function () { var r = await sb.from("feature_flags").select("key,enabled").eq("key", "ai").maybeSingle(); if (r.error) throw r.error; return { warn: r.data && !r.data.enabled, note: r.data && !r.data.enabled ? "AI is switched OFF in feature switches" : "AI switch is on" }; })
    ];
    // map layer files (Cloudflare R2)
    list.push((async function () {
      var t0 = performance.now();
      try {
        var r = await sb.from("raster_layers").select("name,url").eq("is_active", true);
        if (r.error) throw r.error;
        if (!r.data.length) return { name: "Map layer files (R2)", st: "warn", ms: 0, note: "no active layers" };
        var bad = [];
        await Promise.all(r.data.map(async function (l) {
          try { var f = await timeout(fetch(l.url, { headers: { Range: "bytes=0-1" } }), 8000, l.name); if (!(f.ok || f.status === 206)) bad.push(l.name + " (" + f.status + ")"); }
          catch (e) { bad.push(l.name + " (unreachable)"); }
        }));
        return { name: "Map layer files (R2)", st: bad.length ? "bad" : "ok", ms: Math.round(performance.now() - t0), note: bad.length ? "Failing: " + bad.join(", ") : r.data.length + " layer files reachable" };
      } catch (e) { return { name: "Map layer files (R2)", st: "bad", ms: Math.round(performance.now() - t0), note: e.message || String(e) }; }
    })());
    return Promise.all(list);
  }
  function paintHealth(h) {
    $("health").innerHTML = h.map(function (x) { return "<div class='h'><div><span class='sdot " + x.st + "'></span><b>" + esc(x.name) + "</b><small>" + esc(x.note) + "</small></div><span class='ms'>" + (x.ms ? x.ms + " ms" : "") + "</span></div>"; }).join("");
    var bad = h.filter(function (x) { return x.st === "bad"; }), warn = h.filter(function (x) { return x.st === "warn"; });
    var b = $("banner");
    if (bad.length) { b.className = "banner bad"; b.textContent = bad.length + " part" + (bad.length > 1 ? "s" : "") + " not working: " + bad.map(function (x) { return x.name; }).join(", ") + "."; }
    else if (warn.length) { b.className = "banner warn"; b.textContent = "Everything runs. Check: " + warn.map(function (x) { return x.name; }).join(", ") + "."; }
    else { b.className = "banner ok"; b.textContent = "Everything is working."; }
  }

  async function loadEvents() {
    try {
      var r = await timeout(sb.rpc("admin_recent_events", { p_limit: 60 }), 9000, "Problem list");
      if (r.error) throw r.error;
      var ev = r.data || [], bad = ev.filter(function (e) { return e.level !== "info"; }), last = ev.filter(function (e) { return e.kind === "email"; })[0];
      var h = last ? "<div class='sub' style='margin:0 0 8px'>Last email run: " + esc(new Date(last.at).toLocaleString()) + " — " + esc(last.message) + "</div>" : "<div class='sub' style='margin:0 0 8px'>No email run recorded yet (redeploy the weather-email function).</div>";
      h += bad.length ? bad.map(function (e) { return "<div class='sev " + esc(e.level) + "'><span class='sk'>" + esc(e.kind) + "</span><span>" + esc(e.message) + "</span><small>" + esc(new Date(e.at).toLocaleString()) + "</small></div>"; }).join("") : "<div class='banner ok' style='margin:0'>No problems recorded.</div>";
      $("events").innerHTML = h; $("clearEv").style.display = ev.length ? "" : "none";
      return bad.filter(function (e) { return Date.now() - new Date(e.at) < 864e5 && e.level === "error"; }).length;
    } catch (e) {
      $("events").innerHTML = "<div style='background:#dc2626;color:#fff;font-weight:700;font-size:12.5px;padding:9px 12px;border-radius:8px'>Does not exist — " + esc(e.message || e) + (/function|exist/i.test(e.message || "") ? " (run supabase/system-log.sql)" : "") + "</div>";
      $("clearEv").style.display = "none"; return 0;
    }
  }
  async function loadRequests() {
    try {
      var r = await timeout(sb.rpc("admin_service_requests", { p_limit: 20 }), 9000, "Service requests");
      if (r.error) throw r.error;
      var d = r.data || [], n = d.filter(function (x) { return x.status === "new"; }).length;
      $("reqs").innerHTML = (d.length ? "<div class='sub' style='margin:0 0 8px'>" + n + " new · " + d.length + " shown</div>" : "<div class='empty'>No requests yet.</div>") +
        d.map(function (x) { return "<div class='sev " + (x.status === "new" ? "warn" : "") + "'><span class='sk'>" + esc(x.status) + "</span><span><b>" + esc(x.service) + "</b> — " + esc(x.who) + "<br>" + esc(x.message) + "<br><small>" + esc(x.contact) + "</small></span><small>" + esc(new Date(x.created_at).toLocaleString()) + "</small></div>"; }).join("");
    } catch (e) { $("reqs").innerHTML = "<div style='background:#dc2626;color:#fff;font-weight:700;font-size:12.5px;padding:9px 12px;border-radius:8px'>" + esc(setupMsg(e.message || e) || ("Could not load — " + (e.message || e))) + "</div>"; }
  }
  var busy = false; var lastTickRef = null; function lastTickSet() { if (window.__setTick) window.__setTick(); }
  async function run() {
    if (busy) return; busy = true; $("refresh").disabled = true;
    try {
      var res = await Promise.allSettled([loadStats(), checks(), loadEvents(), loadRequests()]);
      if (res[0].status === "fulfilled") { paint(res[0].value.data); $("foot").textContent = res[0].value.data.__note || ""; }
      else { paint({}); $("foot").textContent = "Statistics could not load: " + (res[0].reason && res[0].reason.message); }
      if (res[1].status === "fulfilled") paintHealth(res[1].value);
      else { $("banner").className = "banner bad"; $("banner").textContent = "The health check itself failed: " + (res[1].reason && res[1].reason.message); }
 if (res[2].status === "fulfilled" && res[2].value > 0 && $("banner").className.indexOf("bad") < 0) { $("banner").className = "banner warn"; $("banner").textContent = res[2].value + " error" + (res[2].value > 1 ? "s" : "") + " in the last 24 hours — see Problems below."; }
      lastTickSet();
    } catch (e) { $("banner").className = "banner bad"; $("banner").textContent = "Something failed: " + (e.message || e); }
    busy = false; $("refresh").disabled = false;
  }

  window.addEventListener("load", async function () {
    var t = 0; while (!window.supabaseClient && t++ < 50) await new Promise(function (r) { setTimeout(r, 100); });
    sb = window.supabaseClient;
    var s = await sb.auth.getSession();
    if (!s.data.session) { location.href = "login.html"; return; }
    var a = await sb.rpc("gx_is_admin");
    if (a.error || !a.data) { $("blocked").style.display = "block"; $("blocked").textContent = a.error ? "Couldn't confirm admin access: " + a.error.message : "Admins only."; return; }
    $("main").style.display = "block"; setupEcg();
    $("refresh").onclick = run;
    $("clearEv").onclick = async function () { if (confirm("Clear the problem list?")) { await sb.rpc("admin_clear_events"); run(); } };
    if (window.GX_STATS_AUTO) setInterval(run, window.GX_STATS_AUTO);
    var fb = false; setInterval(async function () {
      if (fb || document.hidden) return; fb = true;
      try { var r = await loadStats(); paint(r.data); lastTick = Date.now(); } catch (_) {}
      fb = false;
    }, window.GX_STATS_FAST || 4000);
    var lastTick = Date.now(); window.__setTick = function () { lastTick = Date.now(); }; setInterval(function () { var n = $("stamp"); if (n) n.textContent = "● LIVE · numbers refresh every " + Math.round((window.GX_STATS_FAST || 4000) / 1000) + "s · updated " + Math.max(0, Math.round((Date.now() - lastTick) / 1000)) + "s ago"; }, 1000);
    var tm = null; $("auto").onchange = function () { clearInterval(tm); if (this.checked) tm = setInterval(run, 60000); };
    run();
  });
})();
