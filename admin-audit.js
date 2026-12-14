// GeoNEXA — Admin audit log page. Reads through admin_audit_list (admins only). Needs supabase/audit-log.sql.
(function () {
  "use strict";
  var sb = null, rows = [], filter = "", q = "", busy = false, done = false, timer = null, PAGE = 50;
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function when(iso) { try { return new Date(iso).toLocaleString([], { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" }); } catch (_) { return iso || ""; } }
  var KIND = {
    role_changed: ["Role changed", "#ffc145"], account_changed: ["Account changed", "#ffc145"], subscription_changed: ["Subscription changed", "#ffc145"], account_deleted: ["Account deleted", "#ff6b78"], maintenance_changed: ["Maintenance mode", "#ff6b78"],
    function_toggled: ["Function ON/OFF", "#22d3ee"], function_hidden_changed: ["Function hidden/shown", "#22d3ee"],
    tester_added: ["Test account added", "#a78bfa"], tester_removed: ["Test account removed", "#a78bfa"],
    project_approved: ["Project approved", "#22e0ab"], project_rejected: ["Project rejected", "#ff6b78"],
    staff_added: ["Team: staff added", "#a78bfa"], staff_changed: ["Team: role changed", "#a78bfa"], staff_removed: ["Team: staff removed", "#ff6b78"],
    report_dismiss: ["Report dismissed", "#8391a0"], report_remove: ["Reported content removed", "#ffc145"], report_deactivate: ["Account deactivated (report)", "#ff6b78"],
    verification_approved: ["Verification approved", "#22e0ab"], verification_rejected: ["Verification rejected", "#ff6b78"], request_status_changed: ["Service request updated", "#22d3ee"],
    announcement_sent: ["Announcement sent", "#ffc145"], group_message_deleted: ["Group message deleted", "#ff6b78"], group_message_pinned: ["Group message pinned", "#22d3ee"], group_message_unpinned: ["Group message unpinned", "#8391a0"], group_announcement_posted: ["Group announcement", "#ffc145"],
    community_message_deleted: ["Community post deleted", "#ff6b78"], community_message_pin_changed: ["Community post pin changed", "#22d3ee"], backup_run: ["Backup made", "#22e0ab"], backup_restore_copy: ["Backup table restored as copy", "#ffc145"], mfa_required_changed: ["Sign-in code requirement", "#a78bfa"],
    payment_seat_granted: ["Payment: seat given", "#22e0ab"],
    class_scheduled: ["Class scheduled", "#22d3ee"], class_live: ["Class went live", "#22d3ee"], class_ended: ["Class ended", "#8391a0"], class_cancelled: ["Class cancelled", "#ff6b78"]
  };
  var FILTERS = [["", "All"], ["role", "Roles"], ["account", "Accounts"], ["subscription", "Subscriptions"], ["maintenance", "Maintenance"], ["function", "Functions"], ["tester", "Test accounts"], ["project", "Projects"], ["class", "Classes"], ["payment", "Payments"], ["staff", "Team access"], ["report", "Reports"], ["verification", "Verifications"], ["request", "Requests"], ["announcement", "Announcements"], ["group,community", "Chat moderation"], ["mfa", "Security"], ["backup", "Backups"]];
  function sentence(r) {
    var d = r.detail || {}, x = esc(r.target_label || r.target || "");
    function ft(k) { return d[k] ? "<b>" + esc(JSON.stringify(d[k].from)) + "</b> → <b>" + esc(JSON.stringify(d[k].to)) + "</b>" : ""; }
    if (r.action === "role_changed") return "<b>" + x + "</b>: " + Object.keys(d).map(function (k) { return esc(k) + " " + ft(k); }).join(", ");
    if (r.action === "subscription_changed") return "<b>" + x + "</b>: " + Object.keys(d).map(function (k) { return esc(k) + " " + ft(k); }).join(", ");
    if (r.action === "account_deleted") return "<b>" + x + "</b> was deleted";
    if (r.action === "maintenance_changed") return "Maintenance mode: " + (d.maintenance_mode ? (d.maintenance_mode.to ? "<b>ON</b>" : "<b>OFF</b>") : "message changed");
    if (r.action === "account_changed") return "<b>" + x + "</b>: " + Object.keys(d).map(function (k) { return esc(k) + " " + ft(k); }).join(", ");
    if (r.action === "function_toggled") return "<b>" + x + "</b> switched " + (d.enabled && d.enabled.to ? "ON" : "OFF");
    if (r.action === "function_hidden_changed") return "<b>" + x + "</b> " + (d.hidden && d.hidden.to ? "hidden completely" : "no longer hidden");
    if (/^report_/.test(r.action)) return "<b>" + x + "</b> (" + (d.reports || 1) + " report" + ((d.reports || 1) > 1 ? "s" : "") + ")" + (d.note ? " — " + esc(d.note) : "");
    if (/^verification_/.test(r.action)) return "<b>" + x + "</b>" + (d.reason ? " — " + esc(d.reason) : "");
    if (r.action === "request_status_changed") return "<b>" + x + "</b>: " + (d.status ? esc(d.status.from) + " → " + esc(d.status.to) : "status changed");
    if (r.action === "announcement_sent") return "<b>" + x + "</b> to " + (d.audience === "specific" ? (d.people || 0) + " chosen people" : esc(d.audience || "everyone"));
    if (/^(group|community)_/.test(r.action)) return "<b>" + x + "</b>" + (d.text ? " — “" + esc(d.text) + "”" : "");
    if (r.action === "mfa_required_changed") return "Admin sign-in code is now <b>" + (d.required ? "required" : "optional") + "</b>";
    if (/^staff_/.test(r.action)) return "<b>" + x + "</b>" + (d.role ? (d.role.to ? ": " + esc(d.role.from) + " → " + esc(d.role.to) : ": " + esc(d.role)) : "");
    if (r.action === "tester_added") return "<b>" + x + "</b> can test <b>" + esc(r.target) + "</b>";
    if (r.action === "tester_removed") return "<b>" + x + "</b> removed from testing <b>" + esc(r.target) + "</b>";
    if (/^project_/.test(r.action)) return "<b>" + x + "</b>" + (d.note ? " — note: " + esc(d.note) : "");
    if (/^class_/.test(r.action)) return "<b>" + x + "</b>";
    return "<b>" + x + "</b>";
  }
  function card(r) {
    var k = KIND[r.action] || [r.action.replace(/_/g, " "), "#8391a0"];
    return "<div class='au-row'><div><span class='au-tag' style='background:" + k[1] + "22;color:" + k[1] + "'>" + esc(k[0]) + "</span>" + sentence(r) + "</div>" +
      "<div class='au-m'>" + esc(when(r.at)) + " · by " + esc(r.actor_email || "unknown") + " · <a href='#' data-more='1' style='color:#14b8a6'>details</a></div>" +
      "<div class='au-d'>" + esc(JSON.stringify(r.detail || {}, null, 2)) + "</div></div>";
  }
  function paint() {
    $("auChips").innerHTML = FILTERS.map(function (f) { return "<button type='button' class='au-chip" + (filter === f[0] ? " on" : "") + "' data-f='" + f[0] + "'>" + f[1] + "</button>"; }).join("");
    $("auList").innerHTML = rows.length ? rows.map(card).join("") : "<div class='au-m'>" + (filter || q ? "No " + esc((FILTERS.filter(function (f) { return f[0] === filter; })[0] || [0, "matching"])[1].toLowerCase()) + " changes yet. Tap <b>All</b> to see everything recorded." : "Nothing recorded yet. Changes made after you run audit-log.sql will appear here.") + "</div>";
    $("auMore").style.display = rows.length && !done ? "" : "none";
  }
  async function load(more) {
    if (busy) return; busy = true;
    var r = await sb.rpc("admin_audit_list", { p_limit: PAGE, p_before: more && rows.length ? rows[rows.length - 1].at : null, p_q: q || null, p_action: filter || null });
    busy = false;
    if (r.error) { $("auList").innerHTML = "<div class='au-m' style='color:#ff6b78'>" + esc(/function|exist|schema/i.test(r.error.message) ? "The audit log is not set up yet — run supabase/audit-log.sql in Supabase." : r.error.message) + "</div>"; $("auMore").style.display = "none"; return; }
    var a = r.data || []; rows = more ? rows.concat(a) : a; done = a.length < PAGE; paint();
  }
  document.addEventListener("click", function (e) {
    var t = e.target;
    if (t.dataset && t.dataset.f !== undefined && t.classList.contains("au-chip")) { filter = t.dataset.f; rows = []; load(false); }
    else if (t.dataset && t.dataset.more) { e.preventDefault(); t.closest(".au-row").classList.toggle("open"); }
    else if (t.id === "auMore") load(true);
  });
  window.addEventListener("load", async function () {
    var n = 0; while (!window.supabaseClient && n++ < 60) await new Promise(function (r) { setTimeout(r, 100); });
    sb = window.supabaseClient; if (!sb) { $("auList").textContent = "Could not connect. Refresh the page."; return; }
    var s = await sb.auth.getSession(); if (!s.data.session) { location.href = "login.html"; return; }
    var h = $("hamb"); if (h) h.onclick = function () { $("sidebar").classList.toggle("open"); };
    $("auQ").addEventListener("input", function () { clearTimeout(timer); timer = setTimeout(function () { q = $("auQ").value.trim(); rows = []; load(false); }, 350); });
    load(false);
  });
})();
