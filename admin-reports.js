// GeoNEXA — Reported content queue. Reads admin_reports_list (admins and Support staff). Needs supabase/reports.sql.
(function () {
  "use strict";
  var sb = null, rows = [], status = "open";
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function when(iso) { try { return new Date(iso).toLocaleString([], { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }); } catch (_) { return iso || ""; } }
  var TYPE = { listing: ["Listing", "#22d3ee"], post: ["Community post", "#a78bfa"], dm: ["Direct message", "#ffc145"], account: ["Account", "#ff6b78"] };
  var REASON = { spam: "Spam", scam: "Scam or fraud", inappropriate: "Inappropriate", wrong_info: "False information", harassment: "Harassment", other: "Other" };
  var REMOVE = { listing: "Take listing down", post: "Delete post", dm: "Hide message" };
  var STATUS = [["open", "Open"], ["actioned", "Action taken"], ["dismissed", "Dismissed"]];
  function isFull() { return !!(window.GX_ACCESS && window.GX_ACCESS.full); }
  function chips() { $("payKind").innerHTML = STATUS.map(function (f) { return "<button type='button' class='au-chip" + (status === f[0] ? " on" : "") + "' data-s='" + f[0] + "'>" + f[1] + "</button>"; }).join(""); }
  function card(r, i) {
    var t = TYPE[r.target_type] || [r.target_type, "#8391a0"], open = r.status === "open", b = "";
    if (open) {
      b = "<button class='btn' data-act='dismiss' data-i='" + i + "'>Dismiss</button>";
      if (REMOVE[r.target_type]) b += "<button class='btn danger' data-act='remove' data-i='" + i + "'>" + REMOVE[r.target_type] + "</button>";
      if (r.owner_id && !r.owner_is_admin && !r.owner_deactivated && isFull()) b += "<button class='btn danger' data-act='deactivate' data-i='" + i + "'>Deactivate " + (r.target_type === "account" ? "account" : "owner's account") + "</button>";
    }
    return "<div class='au-row'><div class='pay-top'><div><span class='au-tag' style='background:" + t[1] + "22;color:" + t[1] + "'>" + t[0] + "</span><b>" + esc(r.target_label || "") + "</b></div><div class='pay-amt' style='color:" + (r.report_count > 2 ? "#ff6b78" : "inherit") + "'>" + r.report_count + " report" + (r.report_count > 1 ? "s" : "") + "</div></div>" +
      (r.snapshot ? "<div class='ap-msg'>" + esc(r.snapshot) + "</div>" : "") +
      "<div class='au-m'>Why: <b>" + (r.reasons || []).map(function (x) { return esc(REASON[x] || x); }).join(", ") + "</b> · first reported " + esc(when(r.first_at)) + "</div>" +
      (r.details && r.details.length ? r.details.map(function (d) { return "<div class='au-m'>“" + esc(d) + "”</div>"; }).join("") : "") +
      (r.owner_name ? "<div class='au-m'>Posted by <b>" + esc(r.owner_name) + "</b>" + (r.owner_email ? " · " + esc(r.owner_email) : "") + (r.owner_deactivated ? " · <b style='color:#ff6b78'>account deactivated</b>" : "") + (r.owner_targets > 1 ? " · <b style='color:#ffc145'>" + r.owner_targets + " different things reported from this person</b>" : "") + "</div>" : "") +
      (!open ? "<div class='au-m'>" + (r.status === "dismissed" ? "Dismissed" : "Action taken") + " " + esc(when(r.handled_at)) + (r.admin_note ? " — " + esc(r.admin_note) : "") + "</div>" : "") +
      (b ? "<div class='ap-btns'>" + b + "</div>" : "") + "</div>";
  }
  function paint() {
    chips();
    $("auList").innerHTML = rows.length ? rows.map(card).join("") : "<div class='au-m'>" + (status === "open" ? "Nothing to review. Reports from users will appear here." : "Nothing here yet.") + "</div>";
    $("auMore").style.display = "none";
  }
  function setupMsg(e) { return /function|exist|schema/i.test(e.message || "") ? "Reports are not set up yet — run supabase/reports.sql in Supabase." : (e.message || "Something went wrong."); }
  async function load() {
    var r = await sb.rpc("admin_reports_list", { p_status: status, p_limit: 100 });
    if (r.error) { $("auList").innerHTML = "<div class='au-m' style='color:#ff6b78'>" + esc(setupMsg(r.error)) + "</div>"; return; }
    rows = r.data || []; paint(); if (window.gxApprovalsRefresh) window.gxApprovalsRefresh();
  }
  document.addEventListener("click", async function (e) {
    var t = e.target; if (!t || !t.dataset) return;
    if (t.dataset.s !== undefined && t.classList.contains("au-chip")) { status = t.dataset.s; load(); return; }
    if (!t.dataset.act) return;
    var r = rows[Number(t.dataset.i)]; if (!r) return;
    var note = "";
    if (t.dataset.act === "deactivate") { if (!confirm("Deactivate this person's account? They will not be able to sign in.")) return; }
    else if (t.dataset.act === "remove") { if (!confirm((REMOVE[r.target_type] || "Remove") + "? This cannot be undone from here.")) return; }
    var asked = prompt("Short note for the record (optional):", ""); if (asked === null) return; note = asked;
    t.disabled = true;
    var res = await sb.rpc("admin_report_decide", { p_type: r.target_type, p_target: r.target_id, p_action: t.dataset.act, p_note: note });
    if (res.error) { alert(res.error.message); t.disabled = false; return; }
    load();
  });
  window.addEventListener("load", async function () {
    var n = 0; while (!window.supabaseClient && n++ < 60) await new Promise(function (r) { setTimeout(r, 100); });
    sb = window.supabaseClient; if (!sb) { $("auList").textContent = "Could not connect. Refresh the page."; return; }
    var s = await sb.auth.getSession(); if (!s.data.session) { location.href = "login.html"; return; }
    var h = $("hamb"); if (h) h.onclick = function () { $("sidebar").classList.toggle("open"); };
    window.addEventListener("gx-access", function () { if (rows.length) paint(); });
    load();
  });
})();
