// GeoNEXA — Sale tax page. GeoNEXA does not collect tax: it estimates it, the seller pays on RRA/Irembo, then records the receipt number here.
(function () {
  "use strict";
  var sb = null;
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function rwf(n) { return Math.round(Number(n) || 0).toLocaleString("en-US") + " RWF"; }
  var PILL = { due: ["Tax to pay", "wait"], proof_submitted: ["Receipt sent, waiting for check", "wait"], verified: ["Tax verified", "ok"], rejected: ["Receipt rejected", "bad"] };

  function calcHtml(c) {
    return "Gain: <b>" + rwf(c.gain) + "</b><br>Capital gains tax" + (c.cgt_rate !== "" ? " (" + c.cgt_rate + "%)" : "") + ": <b>" + rwf(c.cgt_due) + "</b><br>Transfer fee" + (c.fee_rate !== "" ? " (" + c.fee_rate + "%)" : "") + ": <b>" + rwf(c.fee_due) + "</b><br>Total to pay: <b style='color:#22e0ab'>" + rwf(c.total_due) + "</b>";
  }
  async function estimate() {
    var p = Number($("eP").value.replace(/[^\d.]/g, "")), c = Number($("eC").value.replace(/[^\d.]/g, "")) || 0;
    if (!p) { $("eOut").textContent = "Enter the sale price."; return; }
    var r = await sb.rpc("tax_estimate", { p_price: p, p_cost: c });
    $("eOut").innerHTML = r.error ? esc(r.error.message) : calcHtml(r.data);
  }

  function saleHtml(s, i) {
    var t = s.tax, h = "<div class='tx-item'><div><b>" + esc(s.title || "Land sale") + "</b> <span class='m'>" + esc(s.upi || "") + "</span></div><div class='m'>Price: " + rwf(s.price) + " · You are the " + esc(s.i_am) + "</div>";
    if (!t) {
      if (s.i_am === "seller") h += "<label class='m'>What did you pay for this land? (RWF, 0 if unknown)<input class='tx-in' id='cost" + i + "' inputmode='numeric' value='0'></label><div><button class='tx-btn' data-act='open' data-i='" + i + "'>Work out the tax</button></div>";
      else h += "<div class='m'>The seller has not worked out the tax yet.</div>";
    } else {
      var p = PILL[t.status] || [t.status, ""];
      h += "<div><span class='tx-pill " + p[1] + "'>" + p[0] + "</span></div><div class='tx-out'>" + calcHtml({ gain: Math.max(t.sale_price - t.acquisition_cost, 0), cgt_rate: "", fee_rate: "", cgt_due: t.cgt_due, fee_due: t.fee_due, total_due: t.total_due }) + "</div>";
      if (t.status === "rejected" && t.reject_reason) h += "<div class='m' style='color:#f87171'>Reason: " + esc(t.reject_reason) + "</div>";
      if (t.rra_receipt_no) h += "<div class='m'>RRA receipt: " + esc(t.rra_receipt_no) + "</div>";
      if (s.i_am === "seller" && (t.status === "due" || t.status === "rejected")) {
        h += "<div class='m'>1. Pay <b>" + rwf(t.total_due) + "</b> on <a href='https://www.rra.gov.rw' target='_blank' rel='noopener' style='color:#22e0ab'>RRA</a> or Irembo. 2. Type the receipt number below.</div>" +
             "<input class='tx-in' id='rc" + i + "' placeholder='RRA receipt / payment number'><input class='tx-in' id='nt" + i + "' placeholder='Note (optional)'>" +
             "<div><button class='tx-btn' data-act='proof' data-i='" + i + "'>Send receipt number</button></div>";
      }
    }
    return h + "<div class='m' id='msg" + i + "'></div></div>";
  }
  var sales = [];
  async function loadMine() {
    var r = await sb.rpc("my_sale_taxes");
    if (r.error) { $("txList").innerHTML = "<div class='empty-state'><p>Not ready yet. Ask the admin to run run-sale-tax.sql.</p></div>"; return; }
    sales = r.data || [];
    $("txList").innerHTML = sales.length ? sales.map(saleHtml).join("") : "<div class='empty-state'><p>No land sales yet. Your sales from the Marketplace will show here.</p></div>";
  }
  async function loadReview() {
    var r = await sb.rpc("tax_review_list");
    if (r.error) return;                       // not a notary/admin
    $("rvBox").style.display = "";
    var rows = (r.data || []).filter(function (x) { return x.status === "proof_submitted"; });
    $("rvList").innerHTML = rows.length ? rows.map(function (x, i) {
      return "<div class='tx-item'><div><b>" + esc(x.title || "Land sale") + "</b> <span class='m'>" + esc(x.upi || "") + "</span></div><div class='m'>Seller: " + esc(x.seller) + " · Tax due: " + rwf(x.total_due) + "</div><div>RRA receipt: <b>" + esc(x.rra_receipt_no) + "</b></div>" + (x.proof_note ? "<div class='m'>" + esc(x.proof_note) + "</div>" : "") +
        "<input class='tx-in' id='why" + i + "' placeholder='Reason (needed to reject)'><div style='display:flex;gap:8px'><button class='tx-btn' data-act='ok' data-t='" + esc(x.transaction_id) + "' data-i='" + i + "'>Accept</button><button class='tx-btn no' data-act='no' data-t='" + esc(x.transaction_id) + "' data-i='" + i + "'>Reject</button></div><div class='m' id='rmsg" + i + "'></div></div>";
    }).join("") : "<div class='empty-state'><p>No receipts waiting.</p></div>";
  }
  document.addEventListener("click", async function (e) {
    var b = e.target.closest && e.target.closest("button[data-act]"); if (!b) return;
    var a = b.getAttribute("data-act"), i = +b.getAttribute("data-i"), m;
    b.disabled = true;
    try {
      if (a === "open" || a === "proof") {
        var s = sales[i]; m = $("msg" + i);
        var r = a === "open" ? await sb.rpc("tax_open", { p_tx: s.transaction_id, p_cost: Number($("cost" + i).value.replace(/[^\d.]/g, "")) || 0 })
                             : await sb.rpc("tax_submit_proof", { p_tx: s.transaction_id, p_receipt: $("rc" + i).value, p_note: $("nt" + i).value });
        if (r.error) { m.textContent = r.error.message; m.style.color = "#f87171"; } else await loadMine();
      } else {
        m = $("rmsg" + i);
        var r2 = await sb.rpc("tax_review", { p_tx: b.getAttribute("data-t"), p_ok: a === "ok", p_reason: $("why" + i).value });
        if (r2.error) { m.textContent = r2.error.message; m.style.color = "#f87171"; } else await loadReview();
      }
    } finally { b.disabled = false; }
  });
  window.addEventListener("load", async function () {
    var n = 0; while (!window.supabaseClient && n++ < 60) await new Promise(function (r) { setTimeout(r, 100); });
    sb = window.supabaseClient; if (!sb) return;
    var s = await sb.auth.getSession(); if (!s.data.session) { location.href = "login.html"; return; }
    $("eGo").addEventListener("click", estimate);
    loadMine(); loadReview();
  });
})();
