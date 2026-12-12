// GeoNEXA — Admin approvals inbox. Reads admin_approvals_list / admin_approvals_counts (admins only). Needs supabase/approvals.sql.
(function () {
  "use strict";
  var sb = null, rows = [], kind = "", counts = {};
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function when(iso) { try { return new Date(iso).toLocaleString([], { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }); } catch (_) { return iso || ""; } }
  function ago(iso) { var h = Math.floor((Date.now() - new Date(iso).getTime()) / 36e5); return h < 1 ? "just now" : h < 24 ? h + " h waiting" : Math.floor(h / 24) + " d waiting"; }
  var TAG = { project: ["Project", "#22d3ee"], verification: ["Verification", "#a78bfa"], request: ["Service request", "#ffc145"] };
  function chips() {
    var list = [["", "All", counts.total], ["project", "Projects", counts.projects], ["verification", "Engineers & notaires", counts.verifications], ["request", "Service requests", counts.requests]];
    $("payKind").innerHTML = list.map(function (f) { return "<button type='button' class='au-chip" + (kind === f[0] ? " on" : "") + "' data-k='" + f[0] + "'>" + f[1] + (f[2] ? " (" + f[2] + ")" : "") + "</button>"; }).join("");
  }
  function card(r) {
    var t = TAG[r.kind] || [r.kind, "#8391a0"], id = esc(r.id), b = "";
    if (r.kind === "project") b = "<button class='btn' data-open='" + esc(r.file) + "' data-bucket='" + esc(r.bucket) + "'>Open file</button><button class='btn primary' data-act='p-ok' data-id='" + id + "'>Approve</button><button class='btn danger' data-act='p-no' data-id='" + id + "'>Reject</button>";
    else if (r.kind === "verification") b = "<button class='btn' data-open='" + esc(r.file) + "' data-bucket='" + esc(r.bucket) + "'>Open document</button><button class='btn primary' data-act='v-ok' data-id='" + id + "'>Approve</button><button class='btn danger' data-act='v-no' data-id='" + id + "'>Reject</button>";
    else b = "<button class='btn' data-act='r-prog' data-id='" + id + "'>In progress</button><button class='btn primary' data-act='r-done' data-id='" + id + "'>Done</button><button class='btn danger' data-act='r-no' data-id='" + id + "'>Decline</button>";
    return "<div class='au-row'><div><span class='au-tag' style='background:" + t[1] + "22;color:" + t[1] + "'>" + t[0] + "</span><b>" + esc(r.title) + "</b></div>" +
      "<div class='au-m'>" + esc(r.who || "Unknown") + (r.email ? " · " + esc(r.email) : "") + " · " + esc(when(r.created_at)) + " · " + esc(ago(r.created_at)) + "</div>" +
      (r.detail && r.kind !== "verification" ? "<div class='au-m'>" + esc(r.detail) + "</div>" : "") +
      (r.message ? "<div class='ap-msg'>" + esc(r.message) + "</div>" : "") +
      (r.contact ? "<div class='au-m'>Contact: <b>" + esc(r.contact) + "</b></div>" : "") +
      "<div class='ap-btns'>" + b + "</div></div>";
  }
  function paint() {
    chips();
    var list = kind ? rows.filter(function (r) { return r.kind === kind; }) : rows;
    $("auList").innerHTML = list.length ? list.map(card).join("") : "<div class='au-m'>Nothing is waiting for you. New projects, verifications and service requests appear here.</div>";
    $("auMore").style.display = "none";
  }
  function setupMsg(e) { return /function|exist|schema/i.test(e.message || "") ? "Approvals are not set up yet — run supabase/approvals.sql in Supabase." : (e.message || "Something went wrong."); }
  async function load() {
    var c = await sb.rpc("admin_approvals_counts"); counts = (c && c.data) || {};
    var r = await sb.rpc("admin_approvals_list", { p_kind: null });
    if (r.error) { $("auList").innerHTML = "<div class='au-m' style='color:#ff6b78'>" + esc(setupMsg(r.error)) + "</div>"; return; }
    rows = r.data || []; paint(); if (window.gxApprovalsRefresh) window.gxApprovalsRefresh();
  }
  async function act(a, id, btn) {
    var res;
    if (a === "p-ok" || a === "p-no") {
      var note = ""; if (a === "p-no") { note = prompt("Reason for rejecting (the person will receive it by email):"); if (note === null) return; }
      btn.disabled = true; res = await sb.rpc("admin_project_decide", { p_id: id, p_decision: a === "p-ok" ? "approved" : "rejected", p_note: note.trim() });
      if (!res.error) { try { await sb.functions.invoke("project-notify", { body: { id: id } }); } catch (_) {} }
    } else if (a === "v-ok" || a === "v-no") {
      var args = { p_verification_id: id, p_approve: a === "v-ok" };
      if (a === "v-no") { var why = prompt("Reason for rejection (shown to the applicant):"); if (why === null) return; args.p_rejection_reason = why; }
      btn.disabled = true; res = await sb.rpc("review_professional_verification", args);
    } else {
      var st = a === "r-prog" ? "in_progress" : a === "r-done" ? "done" : "declined";
      if (st === "declined" && !confirm("Decline this request?")) return;
      btn.disabled = true; res = await sb.rpc("admin_set_request_status", { p_id: Number(id), p_status: st });
    }
    if (res.error) { alert("Failed: " + res.error.message); btn.disabled = false; return; }
    load();
  }
  document.addEventListener("click", async function (e) {
    var t = e.target; if (!t || !t.dataset) return;
    if (t.dataset.k !== undefined && t.classList.contains("au-chip")) { kind = t.dataset.k; paint(); }
    else if (t.dataset.open) {
      t.disabled = true; var r = await sb.storage.from(t.dataset.bucket).createSignedUrl(t.dataset.open, 300); t.disabled = false;
      if (r.error) alert("Couldn't open the file: " + r.error.message); else window.open(r.data.signedUrl, "_blank");
    } else if (t.dataset.act) act(t.dataset.act, t.dataset.id, t);
  });
  window.addEventListener("load", async function () {
    var n = 0; while (!window.supabaseClient && n++ < 60) await new Promise(function (r) { setTimeout(r, 100); });
    sb = window.supabaseClient; if (!sb) { $("auList").textContent = "Could not connect. Refresh the page."; return; }
    var s = await sb.auth.getSession(); if (!s.data.session) { location.href = "login.html"; return; }
    var h = $("hamb"); if (h) h.onclick = function () { $("sidebar").classList.toggle("open"); };
    load();
  });
})();
