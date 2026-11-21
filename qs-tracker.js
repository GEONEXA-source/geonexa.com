/*
  QS Project Tracker for the GeoNEXA dashboard (one self-contained file).

  HOW TO ADD IT (dashboard.html):
  1. In the tabs row add:
       <div class="tab" data-t="qs">QS Tracker</div>
  2. Add a panel next to the other panels:
       <div class="tab-panel" id="qs"><div id="qs-root"></div></div>
  3. Before </body> add:
       <script src="qs-tracker.js"></script>
     and inside your tab-click code add this line
     (use your own Supabase client name instead of sb if it differs):
       if (t.dataset.t === "qs" && !window._qsOn) { window._qsOn = true; QSTracker.mount("qs-root", sb); }

  Needs the tables from qs-tracker.sql. Chart.js is optional: the chart shows only if it is loaded.
*/
(function (global) {
  "use strict";

  /* ---------- maths (no screen code here) ---------- */

  function pad(n) { return n < 10 ? "0" + n : "" + n; }
  function todayStr() {
    var d = new Date();
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  }
  function toDay(s) {
    var a = String(s).split("-").map(Number);
    return Date.UTC(a[0], a[1] - 1, a[2]);
  }

  // How much of the item should be done by this date, in percent (straight line from start to end).
  function plannedPct(item, asOf) {
    var s = toDay(item.planned_start), e = toDay(item.planned_end), t = toDay(asOf);
    if (e === s) return t >= e ? 100 : 0;
    return Math.max(0, Math.min(100, (t - s) / (e - s) * 100));
  }

  // Judge one item, or the whole project (same rules for both).
  function evaluate(x) {
    var bac = x.bac, ev = x.ev, ac = x.ac;
    var cv = ev - ac;
    var cvPct = ev > 0 ? cv / ev * 100 : null;
    var costBad = x.hasData && (ev > 0 ? cvPct < -5 : ac > 0);
    var timeGap = x.actualPct - x.plannedPct;
    var timeBad = x.hasData && timeGap < -10;
    var eac;
    if (!x.hasData || ac === 0) eac = bac;
    else if (ev === 0) eac = null;
    else eac = ac + (bac - ev) * ac / ev;
    var overrun = eac !== null && bac > 0 && eac > bac * 1.05;
    var status = !x.hasData ? "nodata" : overrun ? "overrun" : (costBad || timeBad) ? "alert" : "ok";

    var reasons = [];
    if (costBad) reasons.push(cvPct === null ? "Money spent but no work recorded" : "Cost gap " + cvPct.toFixed(1) + "%");
    if (timeBad) reasons.push("Behind plan by " + Math.abs(timeGap).toFixed(0) + " points");
    if (overrun) reasons.push("Forecast " + ((eac / bac - 1) * 100).toFixed(0) + "% over budget");

    var action = "";
    if (costBad && timeBad) action = "Behind schedule and over cost. Review the method of work and the resources, and check for rework.";
    else if (costBad) action = "Spending is ahead of the work done. Check material prices, waste and unapproved variations.";
    else if (timeBad) action = "Work is behind plan. Add resources or change the order of tasks, and check material deliveries.";
    else if (overrun) action = "The forecast is above budget. Compare the remaining work with the remaining budget now.";

    return {
      bac: bac, pv: x.pv, ev: ev, ac: ac, plannedPct: x.plannedPct, actualPct: x.actualPct,
      hasData: x.hasData, cv: cv, cvPct: cvPct, timeGap: timeGap, costBad: costBad, timeBad: timeBad,
      eac: eac, overrun: overrun, status: status, reasons: reasons, action: action
    };
  }

  // prog = { itemId: [entries sorted by entry_date] }
  function compute(items, prog, asOf) {
    var rows = [];
    var T = { bac: 0, pv: 0, ev: 0, ac: 0, hasData: false };
    items.forEach(function (it) {
      var list = prog[it.id] || [];
      var e = null;
      for (var i = 0; i < list.length; i++) if (list[i].entry_date <= asOf) e = list[i];
      var bac = Number(it.budget) || 0;
      var pp = plannedPct(it, asOf);
      var ap = e ? Number(e.percent_complete) : 0;
      var ac = e ? Number(e.cost_to_date) : 0;
      var base = { bac: bac, pv: bac * pp / 100, ev: bac * ap / 100, ac: ac, plannedPct: pp, actualPct: ap, hasData: !!e };
      var r = evaluate(base);
      r.item = it;
      rows.push(r);
      T.bac += base.bac; T.pv += base.pv; T.ev += base.ev; T.ac += base.ac;
      if (e) T.hasData = true;
    });
    T.plannedPct = T.bac > 0 ? T.pv / T.bac * 100 : 0;
    T.actualPct = T.bac > 0 ? T.ev / T.bac * 100 : 0;
    return { rows: rows, total: evaluate(T) };
  }

  function history(items, prog) {
    var seen = {};
    items.forEach(function (it) { (prog[it.id] || []).forEach(function (e) { seen[e.entry_date] = 1; }); });
    var dates = Object.keys(seen).sort();
    var out = { dates: dates, pv: [], ev: [], ac: [] };
    dates.forEach(function (d) {
      var t = compute(items, prog, d).total;
      out.pv.push(Math.round(t.pv)); out.ev.push(Math.round(t.ev)); out.ac.push(Math.round(t.ac));
    });
    return out;
  }

  /* ---------- screen ---------- */

  var S = { sb: null, root: null, projects: [], pid: null, items: [], prog: {}, creating: false, msg: "", chart: null };
  var LABEL = { ok: "On track", alert: "Alert", overrun: "Overrun likely", nodata: "No update" };

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function money(n, cur) {
    if (n === null || n === undefined || isNaN(n)) return "n/a";
    return Math.round(n).toLocaleString("en-US") + " " + cur;
  }
  function pc(n) { return Math.round(n) + "%"; }
  function current() {
    for (var i = 0; i < S.projects.length; i++) if (S.projects[i].id === S.pid) return S.projects[i];
    return null;
  }

  function injectStyle() {
    if (document.getElementById("qs-style")) return;
    var st = document.createElement("style");
    st.id = "qs-style";
    st.textContent =
      ".qs{padding:12px;font-size:15px;line-height:1.5}" +
      ".qs h3{margin:18px 0 8px;font-size:16px}" +
      ".qs-row{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:10px}" +
      ".qs select,.qs input{width:100%;padding:11px;margin:4px 0;border-radius:10px;border:1px solid rgba(127,127,127,.45);background:rgba(127,127,127,.14);color:inherit;font:inherit;box-sizing:border-box}" +
      ".qs-row select{flex:1;min-width:140px;width:auto}" +
      ".qs label{display:block;font-size:13px;opacity:.8;margin-top:6px}" +
      ".qs-btn{padding:11px 14px;border-radius:10px;border:0;background:var(--accent,#2dd4a7);color:#062;font:inherit;font-weight:600;cursor:pointer}" +
      ".qs-btn.ghost{background:transparent;color:inherit;border:1px solid rgba(127,127,127,.5)}" +
      ".qs-btn.full{width:100%;margin-top:10px}" +
      ".qs-btn:disabled{opacity:.5}" +
      ".qs-card{background:rgba(127,127,127,.12);border-radius:14px;padding:14px;margin:10px 0}" +
      ".qs-stats{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:10px 0}" +
      ".qs-stat{background:rgba(127,127,127,.12);border-radius:14px;padding:12px}" +
      ".qs-stat b{display:block;font-size:17px;word-break:break-word}" +
      ".qs-stat span{font-size:12px;opacity:.75}" +
      ".qs-banner{border-radius:14px;padding:12px 14px;margin:10px 0;color:#fff;font-weight:600}" +
      ".qs-banner.ok{background:#15803d}.qs-banner.alert{background:#b45309}.qs-banner.overrun{background:#b91c1c}.qs-banner.nodata{background:#4b5563}" +
      ".qs-badge{display:inline-block;white-space:nowrap;padding:2px 10px;border-radius:20px;font-size:12px;font-weight:600;color:#fff}" +
      ".qs-badge.ok{background:#15803d}.qs-badge.alert{background:#b45309}.qs-badge.overrun{background:#b91c1c}.qs-badge.nodata{background:#4b5563}" +
      ".qs-err{color:#ef4444;font-size:13px;min-height:16px;margin:6px 0 0}" +
      ".qs-ok{color:#22c55e;font-size:14px;margin:6px 0}" +
      ".qs-small{font-size:13px;opacity:.8}" +
      ".qs-chart{position:relative;height:230px}" +
      ".qs-link{background:none;border:0;color:#ef4444;font:inherit;font-size:13px;padding:0;cursor:pointer;text-decoration:underline}" +
      ".qs-item-top{display:flex;justify-content:space-between;gap:8px;align-items:flex-start}" +
      ".qs details{margin:14px 0}.qs summary{cursor:pointer;font-weight:600}";
    document.head.appendChild(st);
  }

  function header() {
    var h = '<div class="qs-row">';
    if (S.projects.length) {
      h += '<select data-act="pick" aria-label="Project">';
      S.projects.forEach(function (p) {
        h += '<option value="' + esc(p.id) + '"' + (p.id === S.pid ? " selected" : "") + ">" + esc(p.name) + "</option>";
      });
      h += "</select>";
      h += '<button type="button" class="qs-btn ghost" data-act="new-project">New project</button>';
    }
    h += "</div>";
    return h;
  }

  function newProjectForm() {
    return '<form novalidate class="qs-card" data-form="project"><b>New project</b>' +
      '<label>Project name</label><input name="name" maxlength="80" placeholder="e.g. Borehole and water tank">' +
      '<label>Currency</label><input name="currency" maxlength="6" value="RWF">' +
      '<p class="qs-err"></p><button class="qs-btn full" type="submit">Create project</button></form>';
  }

  function projectView(p) {
    var cur = p.currency || "RWF";
    var m = compute(S.items, S.prog, todayStr());
    var t = m.total;
    var h = "";

    if (!S.items.length) {
      h += '<div class="qs-banner nodata">Add the work items first, with a budget and dates. Then enter progress each week.</div>';
    } else if (t.status === "nodata") {
      h += '<div class="qs-banner nodata">No progress entered yet. Add your first weekly update below.</div>';
    } else if (t.status === "ok") {
      h += '<div class="qs-banner ok">On track. Cost and progress are within the limits.</div>';
    } else if (t.status === "alert") {
      h += '<div class="qs-banner alert">Needs attention: ' + esc(t.reasons.join(". ")) + ".</div>";
    } else {
      h += '<div class="qs-banner overrun">Overrun likely: ' + esc(t.reasons.join(". ")) + ".</div>";
    }

    h += '<div class="qs-stats">' +
      '<div class="qs-stat"><span>Budget</span><b>' + money(t.bac, cur) + "</b></div>" +
      '<div class="qs-stat"><span>Spent so far</span><b>' + money(t.ac, cur) + "</b></div>" +
      '<div class="qs-stat"><span>Value of work done</span><b>' + money(t.ev, cur) + "</b></div>" +
      '<div class="qs-stat"><span>Forecast final cost</span><b>' + (t.eac === null ? "Cannot forecast yet" : money(t.eac, cur)) + "</b></div></div>";
    if (S.items.length) {
      h += '<p class="qs-small">Planned so far: ' + pc(t.plannedPct) + ". Done so far: " + pc(t.actualPct) + ". Items with no update count as 0% done.</p>";
    }

    var flagged = m.rows.filter(function (r) { return r.status === "alert" || r.status === "overrun"; });
    if (flagged.length) {
      h += "<h3>Alerts</h3>";
      flagged.forEach(function (r) {
        h += '<div class="qs-card"><div class="qs-item-top"><b>' + esc(r.item.name) + '</b><span class="qs-badge ' + r.status + '">' + LABEL[r.status] + "</span></div>" +
          "<div>" + esc(r.reasons.join(". ")) + ".</div><div class=\"qs-small\">" + esc(r.action) + "</div></div>";
      });
    }

    var hist = history(S.items, S.prog);
    h += "<h3>Planned, done and spent</h3>";
    if (global.Chart && hist.dates.length >= 2) h += '<div class="qs-card qs-chart"><canvas id="qs-chart"></canvas></div>';
    else h += '<p class="qs-small">Enter progress on at least two dates to see the chart.</p>';

    h += "<h3>Work items</h3>";
    if (!m.rows.length) h += '<p class="qs-small">No items yet.</p>';
    m.rows.forEach(function (r) {
      h += '<div class="qs-card"><div class="qs-item-top"><b>' + esc(r.item.name) + '</b><span class="qs-badge ' + r.status + '">' + LABEL[r.status] + "</span></div>" +
        '<div class="qs-small">Budget ' + money(r.bac, cur) + " | " + esc(r.item.planned_start) + " to " + esc(r.item.planned_end) + "</div>" +
        "<div>Planned " + pc(r.plannedPct) + " | Done " + pc(r.actualPct) + "</div>" +
        "<div>Spent " + money(r.ac, cur) + " | Work value " + money(r.ev, cur) + "</div>" +
        '<div style="margin-top:6px"><button type="button" class="qs-link" data-act="del-item" data-id="' + esc(r.item.id) + '">Remove item</button></div></div>';
    });

    if (S.items.length) {
      h += '<form novalidate class="qs-card" data-form="progress"><b>Weekly progress</b>' +
        '<label>Item</label><select name="item_id">';
      S.items.forEach(function (it) { h += '<option value="' + esc(it.id) + '">' + esc(it.name) + "</option>"; });
      h += "</select>" +
        '<label>Date</label><input type="date" name="entry_date" value="' + todayStr() + '">' +
        '<label>Percent complete (0 to 100)</label><input type="number" name="percent_complete" inputmode="decimal" step="any" min="0" max="100">' +
        "<label>Total cost spent so far (the running total, not just this week)</label>" +
        '<input type="number" name="cost_to_date" inputmode="decimal" step="any" min="0">' +
        '<label>Note (optional)</label><input name="note" maxlength="200">' +
        '<p class="qs-err"></p><button class="qs-btn full" type="submit">Save progress</button></form>';
    }

    h += '<form novalidate class="qs-card" data-form="item"><b>Add a work item</b>' +
      '<label>Item name</label><input name="name" maxlength="80" placeholder="e.g. Foundation concrete">' +
      "<label>Budget (" + esc(cur) + ')</label><input type="number" name="budget" inputmode="decimal" step="any" min="0">' +
      '<label>Planned start</label><input type="date" name="planned_start" value="' + todayStr() + '">' +
      '<label>Planned finish</label><input type="date" name="planned_end">' +
      '<p class="qs-err"></p><button class="qs-btn full" type="submit">Add item</button></form>';

    h += '<div style="margin-top:14px"><button type="button" class="qs-link" data-act="del-project">Delete this project</button></div>';

    h += "<details><summary>How these numbers are worked out</summary>" +
      '<p class="qs-small">Planned % = share of the time between start and finish that has passed.<br>' +
      "Value of work done = budget x percent complete.<br>" +
      "Cost gap % = (value of work done - spent) / value of work done. Alert when it is below -5%.<br>" +
      "Time gap = percent complete - planned %. Alert when it is below -10 points.<br>" +
      "Efficiency = value of work done / spent.<br>" +
      "Forecast final cost = spent + (budget - value of work done) / efficiency.<br>" +
      "Overrun warning when the forecast is more than 5% above the budget.</p></details>";
    return h;
  }

  function render() {
    if (!S.root) return;
    var h = '<div class="qs">' + header();
    if (S.msg) h += '<p class="qs-ok" role="status">' + esc(S.msg) + "</p>";
    if (!S.projects.length || S.creating) h += newProjectForm();
    var p = current();
    if (p) h += projectView(p);
    h += "</div>";
    S.root.innerHTML = h;
    drawChart();
  }

  function drawChart() {
    if (S.chart) { S.chart.destroy(); S.chart = null; }
    var cv = document.getElementById("qs-chart");
    if (!cv || !global.Chart) return;
    var hs = history(S.items, S.prog);
    var grid = "rgba(127,127,127,.25)", txt = "#9ca3af";
    S.chart = new global.Chart(cv, {
      type: "line",
      data: {
        labels: hs.dates,
        datasets: [
          { label: "Planned", data: hs.pv, borderColor: "#9ca3af", borderDash: [6, 4], pointRadius: 2, tension: 0.2 },
          { label: "Done", data: hs.ev, borderColor: "#2dd4a7", pointRadius: 3, tension: 0.2 },
          { label: "Spent", data: hs.ac, borderColor: "#ef4444", pointRadius: 3, tension: 0.2 }
        ]
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: { legend: { labels: { color: txt, boxWidth: 14 } } },
        scales: {
          x: { ticks: { color: txt }, grid: { color: grid } },
          y: { beginAtZero: true, ticks: { color: txt }, grid: { color: grid } }
        }
      }
    });
  }

  /* ---------- data ---------- */

  async function loadProject() {
    S.items = []; S.prog = {};
    if (!S.pid) return;
    var r = await S.sb.from("qs_items").select("*").eq("project_id", S.pid).order("created_at");
    if (r.error) throw r.error;
    S.items = r.data || [];
    if (!S.items.length) return;
    var ids = S.items.map(function (i) { return i.id; });
    var g = await S.sb.from("qs_progress").select("*").in("item_id", ids).order("entry_date");
    if (g.error) throw g.error;
    (g.data || []).forEach(function (e) { (S.prog[e.item_id] = S.prog[e.item_id] || []).push(e); });
  }

  async function loadAll() {
    var r = await S.sb.from("qs_projects").select("*").order("created_at");
    if (r.error) throw r.error;
    S.projects = r.data || [];
    if (!current()) S.pid = S.projects.length ? S.projects[0].id : null;
    await loadProject();
  }

  function fail(err) {
    var text = "Could not load the tracker. Check that qs-tracker.sql was run in Supabase. (" + (err && err.message ? err.message : err) + ")";
    S.root.innerHTML = '<div class="qs"><p class="qs-err">' + esc(text) + "</p></div>";
  }

  /* ---------- actions ---------- */

  function setErr(form, text) {
    var el = form.querySelector(".qs-err");
    if (el) el.textContent = text;
  }

  async function onSubmit(e) {
    var form = e.target.closest("form[data-form]");
    if (!form) return;
    e.preventDefault();
    var kind = form.getAttribute("data-form");
    var f = new FormData(form);
    var btn = form.querySelector("button[type=submit]");
    setErr(form, "");
    var res;
    try {
      if (kind === "project") {
        var name = String(f.get("name") || "").trim();
        var cur = String(f.get("currency") || "").trim().toUpperCase() || "RWF";
        if (!name) return setErr(form, "Enter a project name.");
        btn.disabled = true;
        res = await S.sb.from("qs_projects").insert({ name: name, currency: cur }).select().single();
        if (res.error) throw res.error;
        S.pid = res.data.id; S.creating = false; S.msg = "Project created. Now add its work items.";
      } else if (kind === "item") {
        var iname = String(f.get("name") || "").trim();
        var budget = Number(f.get("budget"));
        var ps = String(f.get("planned_start") || ""), pe = String(f.get("planned_end") || "");
        if (!iname) return setErr(form, "Enter the item name.");
        if (f.get("budget") === "" || isNaN(budget) || budget < 0) return setErr(form, "Enter a budget of 0 or more.");
        if (!ps || !pe) return setErr(form, "Choose the start and finish dates.");
        if (pe < ps) return setErr(form, "The finish date must not be before the start date.");
        btn.disabled = true;
        res = await S.sb.from("qs_items").insert({ project_id: S.pid, name: iname, budget: budget, planned_start: ps, planned_end: pe });
        if (res.error) throw res.error;
        S.msg = "Item added.";
      } else if (kind === "progress") {
        var pct = Number(f.get("percent_complete")), cost = Number(f.get("cost_to_date"));
        var d = String(f.get("entry_date") || "");
        if (!f.get("item_id")) return setErr(form, "Choose an item.");
        if (!d) return setErr(form, "Choose the date.");
        if (d > todayStr()) return setErr(form, "The date cannot be in the future.");
        if (f.get("percent_complete") === "" || isNaN(pct) || pct < 0 || pct > 100) return setErr(form, "Percent complete must be between 0 and 100.");
        if (f.get("cost_to_date") === "" || isNaN(cost) || cost < 0) return setErr(form, "Enter the total cost spent so far (0 or more).");
        btn.disabled = true;
        res = await S.sb.from("qs_progress").upsert(
          { item_id: String(f.get("item_id")), entry_date: d, percent_complete: pct, cost_to_date: cost, note: String(f.get("note") || "").trim() || null },
          { onConflict: "item_id,entry_date" });
        if (res.error) throw res.error;
        S.msg = "Progress saved.";
      }
      await loadAll();
      render();
    } catch (err) {
      if (btn) btn.disabled = false;
      setErr(form, "Could not save: " + (err && err.message ? err.message : err));
    }
  }

  async function onClick(e) {
    var el = e.target.closest("[data-act]");
    if (!el) return;
    var act = el.getAttribute("data-act");
    try {
      if (act === "new-project") { S.creating = true; S.msg = ""; render(); }
      else if (act === "del-item") {
        if (!global.confirm("Remove this item and its progress entries?")) return;
        var r1 = await S.sb.from("qs_items").delete().eq("id", el.getAttribute("data-id"));
        if (r1.error) throw r1.error;
        S.msg = "Item removed."; await loadAll(); render();
      } else if (act === "del-project") {
        if (!global.confirm("Delete this whole project with all its items and progress?")) return;
        var r2 = await S.sb.from("qs_projects").delete().eq("id", S.pid);
        if (r2.error) throw r2.error;
        S.pid = null; S.msg = "Project deleted."; await loadAll(); render();
      }
    } catch (err) {
      S.msg = ""; fail(err);
    }
  }

  async function onChange(e) {
    var el = e.target;
    if (el.getAttribute && el.getAttribute("data-act") === "pick") {
      S.pid = el.value; S.msg = ""; S.creating = false;
      try { await loadProject(); render(); } catch (err) { fail(err); }
    }
  }

  async function mount(rootId, client) {
    var root = typeof rootId === "string" ? document.getElementById(rootId) : rootId;
    if (!root) return;
    S.root = root;
    S.sb = client || global.sb || global.supabaseClient;
    if (!S.sb) { root.textContent = "QS Tracker: no Supabase client found."; return; }
    injectStyle();
    if (!root._qsBound) {
      root.addEventListener("submit", onSubmit);
      root.addEventListener("click", onClick);
      root.addEventListener("change", onChange);
      root._qsBound = true;
    }
    root.innerHTML = '<div class="qs"><p class="qs-small">Loading...</p></div>';
    try { await loadAll(); render(); } catch (err) { fail(err); }
  }

  global.QSTracker = { mount: mount, compute: compute, evaluate: evaluate, plannedPct: plannedPct, history: history };
})(window);
