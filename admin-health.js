// GeoNEXA — System health page (full admins). Database checks: supabase/health.sql. Live provider checks: Edge Function admin-health.
(function () {
  "use strict";
  var sb = null, busy = false;
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  var RANK = { ok: 0, unknown: 0, warn: 1, down: 2 };
  var LABEL = { ok: "Working", warn: "Needs a look", down: "Not working", unknown: "Not checked" };
  function worst(a, b) { return RANK[b] > RANK[a] ? b : a; }
  function from_edge(r) { // edge result -> card status + a line
    if (!r) return { s: "unknown", l: "Live check unavailable." };
    var s = r.status === "unset" ? "warn" : r.status; return { s: s, l: r.note + (r.ms ? " (" + r.ms + " ms)" : "") };
  }
  function ago(iso) { if (!iso) return "never"; var m = Math.floor((Date.now() - new Date(iso).getTime()) / 60000); return m < 1 ? "just now" : m < 60 ? m + " min ago" : m < 1440 ? Math.floor(m / 60) + " h ago" : Math.floor(m / 1440) + " d ago"; }
  function card(name, s, lines) {
    return "<div class='hl-card " + s + "'><div class='hl-top'><b>" + esc(name) + "</b><span class='hl-pill'>" + LABEL[s] + "</span></div>" +
      lines.map(function (l) { return "<div class='hl-line" + (l[1] ? " bad" : "") + "'>" + esc(l[0]) + "</div>"; }).join("") + "</div>";
  }
  function build(db, ms, dbErr, live, liveErr) {
    var cards = [], d = db || {};
    // Database
    var s = "ok", L = [];
    if (dbErr) { s = "down"; L.push(["The database did not answer: " + dbErr, 1]); }
    else { if (ms > 1500) { s = "warn"; L.push(["Slow: answered in " + ms + " ms.", 1]); } else L.push(["Answered in " + ms + " ms."]); L.push(["Size: " + d.db_mb + " MB."]); }
    cards.push(["Database", s, L]);
    // Payments
    var p = d.payments || {}, e = from_edge(live && live.payments); s = e.s; L = [[e.l, e.s !== "ok" && e.s !== "unknown"]];
    if (p.stuck > 0) { s = worst(s, "warn"); L.push([p.stuck + " payment(s) waiting more than 15 minutes. Open Payments.", 1]); }
    if (p.total_24h > 0 && p.failed_24h >= 3 && p.failed_24h / p.total_24h >= 0.5) { s = worst(s, "down"); L.push([p.failed_24h + " of " + p.total_24h + " payments failed in the last 24 hours.", 1]); }
    else if (p.failed_24h > 0) L.push([p.failed_24h + " failed in the last 24 hours (of " + p.total_24h + ")."]);
    L.push(["Last payment received: " + ago(p.last_paid_at) + "."]);
    cards.push(["Payments", dbErr ? worst(s, "unknown") : s, L]);
    // Email
    e = from_edge(live && live.email); s = e.s; L = [[e.l, e.s !== "ok" && e.s !== "unknown"]];
    var em = d.email || {}, ev = (d.events && d.events.errors_24h_by_kind) || {};
    if (em.unsent > 0) { s = worst(s, "warn"); L.push([em.unsent + " project decision email(s) were never sent. Open Approvals / Projects and tap resend.", 1]); }
    if (ev.email > 0) { s = worst(s, "warn"); L.push([ev.email + " email error(s) in the last 24 hours (see Site Statistics).", 1]); }
    cards.push(["Email", s, L]);
    // Video classes
    var c = d.classes || {}; e = from_edge(live && live.video); s = e.s; L = [[e.l, e.s !== "ok" && e.s !== "unknown"]];
    if (c.stale_live > 0) { s = worst(s, "warn"); L.push([c.stale_live + " class(es) still marked live long after they should have ended.", 1]); }
    L.push([(c.live_now || 0) + " class(es) live now."]);
    cards.push(["Video classes", s, L]);
    // Storage
    var b = (d.storage && d.storage.buckets) || []; e = from_edge(live && live.storage); s = e.s; L = [[e.l, e.s !== "ok" && e.s !== "unknown"]];
    L.push([b.length ? b.map(function (x) { return x.bucket + ": " + x.files + " files, " + x.mb + " MB"; }).join(" · ") : "No stored files yet."]);
    cards.push(["Storage", s, L]);
    // App errors
    var ae = d.events ? d.events.errors_1h : null; s = "ok"; L = [];
    if (ae == null) { s = "unknown"; L.push(["Error log not set up (run supabase/system-log.sql)."]); }
    else if (ae >= 10) { s = "down"; L.push([ae + " errors reported by the site in the last hour.", 1]); }
    else if (ae > 0) { s = "warn"; L.push([ae + " error(s) reported by the site in the last hour.", 1]); }
    else L.push(["No errors reported in the last hour."]);
    cards.push(["Site errors", s, L]);
    return cards;
  }
  function paint(cards, liveErr) {
    var w = "ok", unk = 0; cards.forEach(function (c) { w = worst(w, c[1]); if (c[1] === "unknown") unk++; });
    var bad = cards.filter(function (c) { return RANK[c[1]] > 0; }).map(function (c) { return c[0]; });
    var b = $("hBanner"); b.className = "hl-banner " + (w === "ok" && unk ? "warn" : w);
    b.textContent = w === "ok" ? (unk ? "Partly checked: " + unk + " check" + (unk > 1 ? "s" : "") + " could not run (see below)." : "Everything is working.") : (w === "down" ? "Something is not working: " : "Needs a look: ") + bad.join(", ") + ".";
    $("hGrid").innerHTML = cards.map(function (c) { return card(c[0], c[1], c[2]); }).join("");
    $("hStamp").textContent = "Last checked " + new Date().toLocaleTimeString() + "." + (liveErr ? " Live provider checks need the admin-health function: run  supabase functions deploy admin-health  (" + liveErr + ")." : "");
  }
  async function run() {
    if (busy) return; busy = true; $("hRefresh").disabled = true;
    var t0 = Date.now(), db = null, dbErr = "", live = null, liveErr = "";
    var a = sb.rpc("admin_health_db").then(function (r) { if (r.error) dbErr = /function|exist|schema/i.test(r.error.message) ? "not set up — run supabase/health.sql" : r.error.message; else db = r.data; }).catch(function (e) { dbErr = String(e && e.message || e); });
    var ms = 0; a = a.then(function () { ms = Date.now() - t0; });
    var l = sb.functions.invoke("admin-health", { body: {} }).then(async function (r) {
      if (!r.error) { live = r.data; return; }
      var st = r.error.context && r.error.context.status, msg = "";
      try { if (r.error.context && r.error.context.json) msg = (await r.error.context.json()).error || ""; } catch (_) {}
      liveErr = st === 404 ? "function admin-health is not deployed (name must be exactly admin-health)"
        : st === 401 || st === 403 ? (msg || "sign out and in again, then retry (needs a full admin)")
        : st ? "function error " + st + (msg ? ": " + msg : "")
        : "could not reach the function (not deployed, or blocked: " + (r.error.name || "network") + ")";
    }).catch(function (e) { liveErr = "could not reach the function (" + (e && e.message || "network") + ")"; });
    await Promise.all([a, l]);
    paint(build(db, ms, dbErr, live, liveErr), liveErr);
    busy = false; $("hRefresh").disabled = false;
  }
  window.addEventListener("load", async function () {
    var n = 0; while (!window.supabaseClient && n++ < 60) await new Promise(function (r) { setTimeout(r, 100); });
    sb = window.supabaseClient; if (!sb) { $("hBanner").textContent = "Could not connect. Refresh the page."; return; }
    var s = await sb.auth.getSession(); if (!s.data.session) { location.href = "login.html"; return; }
    var h = $("hamb"); if (h) h.onclick = function () { $("sidebar").classList.toggle("open"); };
    $("hRefresh").addEventListener("click", run);
    run(); setInterval(run, 60000);
  });
})();
