// GeoNEXA — Admin payments page. Reads through admin_payments_list / admin_payments_summary (admins only). Needs supabase/payments-admin.sql.
(function () {
  "use strict";
  var sb = null, rows = [], kind = "", status = "", q = "", busy = false, done = false, timer = null, PAGE = 50;
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function money(n, cur) { return Number(n || 0).toLocaleString() + " " + (cur || "RWF"); }
  function when(iso) { try { return new Date(iso).toLocaleString([], { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }); } catch (_) { return iso || ""; } }
  var KINDS = [["", "All"], ["class", "Classes"], ["project", "Project fee"], ["subscription", "Subscriptions"]];
  var KIND_NAME = { "class": "Class", project: "Project fee", subscription: "Subscription" };
  var STATUSES = [["", "Any status"], ["successful", "Paid"], ["pending", "Pending"], ["failed", "Failed"], ["problem", "Needs attention"]];
  var ST = { successful: ["Paid", "#22e0ab"], pending: ["Pending", "#ffc145"], failed: ["Failed", "#ff6b78"] };
  var ADVICE = {
    "Failed": "The payment did not go through. Nothing was received.",
    "Stuck pending": "Waiting more than 15 minutes. Check this reference in your Flutterwave / mobile money dashboard before telling the person anything.",
    "Paid, no seat": "Money received but the learner has no place in the class. Tap the button to give the seat.",
    "Paid, not subscribed": "Subscription paid but the account is not subscribed. Check the account in the Admin Panel."
  };
  function chips(el, list, cur, key) { $(el).innerHTML = list.map(function (f) { return "<button type='button' class='au-chip" + (cur === f[0] ? " on" : "") + "' data-" + key + "='" + f[0] + "'>" + f[1] + "</button>"; }).join(""); }
  function card(r) {
    var s = ST[r.status] || [r.status, "#8391a0"];
    var p = r.problem ? "<div class='au-m' style='color:#ff6b78'><b>" + esc(r.problem) + "</b> — " + esc(ADVICE[r.problem] || "") + "</div>" : "";
    var fix = r.problem === "Paid, no seat" && r.kind === "class" ? "<button type='button' class='btn pay-fix' data-fix='" + esc(r.ref) + "'>Give the seat</button>" : "";
    return "<div class='au-row'><div class='pay-top'><div><span class='au-tag' style='background:" + s[1] + "22;color:" + s[1] + "'>" + esc(s[0]) + "</span><b>" + esc(KIND_NAME[r.kind] || r.kind) + "</b> · " + esc(r.label || "") + "</div><div class='pay-amt'>" + esc(money(r.amount, r.currency)) + "</div></div>" +
      "<div class='au-m'>" + esc(r.name || "Unknown") + (r.email ? " · " + esc(r.email) : "") + "</div>" +
      "<div class='au-m'>" + esc(when(r.created_at)) + (r.confirmed_at ? " · confirmed " + esc(when(r.confirmed_at)) : "") + (r.via ? " · " + esc(r.via) : "") + " · ref " + esc(r.ref) + "</div>" + p + fix + "</div>";
  }
  function paint() {
    chips("payKind", KINDS, kind, "k"); chips("payStatus", STATUSES, status, "s");
    var filtered = !!(kind || status || q);
    $("auList").innerHTML = rows.length ? rows.map(card).join("") : "<div class='au-m'>" + (filtered ? "No payments match these filters. Tap <b>All</b> and <b>Any status</b> to see everything." : "No payments yet. They appear here as soon as someone pays.") + "</div>";
    $("auMore").style.display = rows.length && !done ? "" : "none";
  }
  function setupMsg(e) { return /function|exist|schema/i.test(e.message || "") ? "Payments are not set up yet — run supabase/payments-admin.sql in Supabase." : (e.message || "Something went wrong."); }
  async function summary() {
    var r = await sb.rpc("admin_payments_summary");
    if (r.error || !r.data) { $("paySum").innerHTML = ""; return; }
    var d = r.data;
    $("paySum").innerHTML =
      "<div class='ok'><span>Received (all time)</span><b>" + esc(money(d.received_total)) + "</b></div>" +
      "<div class='ok'><span>Received, last 30 days</span><b>" + esc(money(d.received_30d)) + "</b></div>" +
      "<div><span>Classes</span><b>" + esc(money(d["class"])) + "</b></div>" +
      "<div><span>Project fees</span><b>" + esc(money(d.project)) + "</b></div>" +
      "<div><span>Subscriptions</span><b>" + esc(money(d.subscription)) + "</b></div>" +
      "<div><span>Pending</span><b>" + (d.pending || 0) + "</b></div>" +
      "<div class='" + (d.failed ? "warn" : "") + "'><span>Failed</span><b>" + (d.failed || 0) + "</b></div>" +
      "<div class='" + (d.no_access ? "warn" : "") + "'><span>Paid, no access</span><b>" + (d.no_access || 0) + "</b></div>";
  }
  async function load(more) {
    if (busy) return; busy = true;
    var r = await sb.rpc("admin_payments_list", { p_limit: PAGE, p_before: more && rows.length ? rows[rows.length - 1].created_at : null, p_kind: kind || null, p_status: status === "problem" ? null : (status || null), p_q: q || null, p_problem: status === "problem" });
    busy = false;
    if (r.error) { $("auList").innerHTML = "<div class='au-m' style='color:#ff6b78'>" + esc(setupMsg(r.error)) + "</div>"; $("auMore").style.display = "none"; return; }
    var a = r.data || []; rows = more ? rows.concat(a) : a; done = a.length < PAGE; paint();
  }
  document.addEventListener("click", async function (e) {
    var t = e.target;
    if (t.dataset && t.dataset.k !== undefined && t.classList.contains("au-chip")) { kind = t.dataset.k; rows = []; load(false); }
    else if (t.dataset && t.dataset.s !== undefined && t.classList.contains("au-chip")) { status = t.dataset.s; rows = []; load(false); }
    else if (t.id === "auMore") load(true);
    else if (t.dataset && t.dataset.fix) {
      if (!confirm("Give this learner a seat in the class? Only do this if the money really arrived.")) return;
      t.disabled = true; t.textContent = "Working…";
      var r = await sb.rpc("admin_payment_fix_class", { p_tx: t.dataset.fix });
      if (r.error) { alert(r.error.message); t.disabled = false; t.textContent = "Give the seat"; return; }
      rows = []; summary(); load(false);
    }
  });
  window.addEventListener("load", async function () {
    var n = 0; while (!window.supabaseClient && n++ < 60) await new Promise(function (r) { setTimeout(r, 100); });
    sb = window.supabaseClient; if (!sb) { $("auList").textContent = "Could not connect. Refresh the page."; return; }
    var s = await sb.auth.getSession(); if (!s.data.session) { location.href = "login.html"; return; }
    var h = $("hamb"); if (h) h.onclick = function () { $("sidebar").classList.toggle("open"); };
    $("auQ").addEventListener("input", function () { clearTimeout(timer); timer = setTimeout(function () { q = $("auQ").value.trim(); rows = []; load(false); }, 350); });
    summary(); load(false);
  });
})();
