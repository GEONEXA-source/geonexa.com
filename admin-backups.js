// GeoNEXA — admin Backups page: make a copy now, see the copies, restore one table as a copy.
(function () {
  "use strict";
  var sb = null;
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function note(t, bad) { var m = $("msg"); m.style.color = bad ? "#ff6b78" : "#22e0ab"; m.textContent = t || ""; }
  function size(b) { b = Number(b) || 0; return b > 1048576 ? (b / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(b / 1024)) + " KB"; }
  function ago(d) { var h = (Date.now() - new Date(d).getTime()) / 3600e3; return h < 1 ? "less than an hour ago" : h < 48 ? Math.round(h) + " hours ago" : Math.round(h / 24) + " days ago"; }
  function when(d) { return new Date(d).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }); }
  var data = null;
  function paint() {
    var runs = (data && data.runs) || [], sched = (data && data.schedule) || [];
    var good = runs.filter(function (r) { return r.status === "ok" || r.status === "partial"; })[0];
    var old = good ? (Date.now() - new Date(good.started_at).getTime()) / 86400e3 : 999;
    var b = $("banner"), cls = "pg-card", msg;
    if (!good) { cls += " bad2"; msg = "<b style='color:#ff6b78'>No backup yet.</b> Press “Back up now”."; }
    else if (old > 9) { cls += " bad2"; msg = "<b style='color:#ff6b78'>Last backup is " + ago(good.started_at) + ".</b> The weekly schedule may not be running."; }
    else msg = "<b style='color:#22e0ab'>Last backup " + ago(good.started_at) + "</b> (" + esc(when(good.started_at)) + ").";
    if (!sched.length) { if (good && old <= 9) cls += " warn"; msg += "<div class='pg-mut' style='margin-top:6px'>Weekly schedule is not set up, so copies happen only when you press the button. Run the SQL file again to set it up.</div>"; }
    else msg += "<div class='pg-mut' style='margin-top:6px'>Weekly schedule is on (Sundays 02:00 UTC).</div>";
    b.className = cls; b.innerHTML = msg;
    if (!runs.length) { $("list").innerHTML = "<div class='pg-mut'>No copies yet.</div>"; return; }
    $("list").innerHTML = runs.map(function (r) {
      var tag = r.status === "ok" ? "<span class='pill'>Complete</span>" : r.status === "partial" ? "<span class='pill' style='background:#f59e0b22;color:#f59e0b'>Partly</span>" : r.status === "running" ? "<span class='pill' style='background:#22d3ee22;color:#22d3ee'>Running</span>" : "<span class='pill' style='background:#ef444422;color:#ef4444'>Failed</span>";
      var h = "<div class='pg-card'><div class='pg-top'><b>" + esc(when(r.started_at)) + "</b>" + tag + "<button class='pg-btn' data-t='" + esc(r.schema) + "'>Tables</button></div>" +
        "<div class='pg-mut' style='margin-top:6px'>" + r.tables + " tables · " + Number(r.rows).toLocaleString() + " rows · " + size(r.bytes) + "</div>";
      if (r.skipped && r.skipped.length) h += "<div class='pg-mut'>Too big to copy: " + esc(r.skipped.join(", ")) + "</div>";
      if (r.error) h += "<div class='pg-mut' style='color:#ff6b78'>" + esc(r.error) + "</div>";
      h += "<div class='tl' id='tl-" + esc(r.schema) + "'>" + (r.items || []).map(function (it) { return "<div class='pg-row'><span class='n'>" + esc(it) + "</span><button class='pg-btn' data-r='" + esc(it) + "' data-s='" + esc(r.schema) + "'>Restore as copy</button></div>"; }).join("") + "</div></div>";
      return h;
    }).join("");
  }
  async function load() {
    var r = await sb.rpc("admin_backup_list");
    if (r.error) { $("banner").textContent = "Could not load: " + (r.error.message || "run backups.sql first"); $("list").innerHTML = ""; return; }
    data = r.data; paint();
  }
  document.addEventListener("click", async function (e) {
    var t = e.target.closest && e.target.closest("button"); if (!t) return;
    if (t.id === "run") {
      t.disabled = true; note("Making a copy… this can take a minute."); var r = await sb.rpc("admin_backup_run_now");
      note(r.error ? "Backup failed: " + r.error.message : "Backup finished.", !!r.error); t.disabled = false; load(); return;
    }
    if (t.getAttribute("data-t")) { var el = $("tl-" + t.getAttribute("data-t")); if (el) el.style.display = el.style.display === "block" ? "none" : "block"; return; }
    if (t.getAttribute("data-r")) {
      var it = t.getAttribute("data-r");
      if (!confirm("Make a copy of " + it + " from this backup?\nIt is saved as " + it + "_restored. Your current table is not changed.")) return;
      t.disabled = true; var q = await sb.rpc("admin_backup_restore_copy", { p_schema: t.getAttribute("data-s"), p_item: it });
      note(q.error ? "Could not restore: " + q.error.message : "Saved as " + q.data + ". Check it in the Table Editor.", !!q.error); t.disabled = false;
    }
  });
  window.addEventListener("load", async function () {
    var n = 0; while (!window.supabaseClient && n++ < 60) await new Promise(function (r) { setTimeout(r, 100); });
    sb = window.supabaseClient; if (!sb) { $("list").textContent = "Could not connect. Refresh the page."; return; }
    load();
  });
})();
