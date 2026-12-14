// GeoNEXA — Receipts page: the person's own payment receipts, opened as a printable receipt.
(function () {
  "use strict";
  var sb = null, list = [];
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function money(n, c) { return Math.round(Number(n) || 0).toLocaleString("en-US") + " " + (c || "RWF"); }
  function dt(d) { return d ? new Date(d).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "-"; }
  function paint() {
    if (!list.length) { $("rcList").innerHTML = "<div class='empty-state'><p>No receipts yet. When you pay for a class, a project upload or a subscription, your receipt appears here and is emailed to you.</p></div>"; return; }
    $("rcList").innerHTML = list.map(function (r, i) {
      return "<button type='button' class='rc' data-i='" + i + "'><div class='l'><div class='t'>" + esc(r.label) + "</div><div class='m'>" + esc(r.receipt_no) + " · " + esc(dt(r.paid_at)) + "</div></div><div class='a'>" + esc(money(r.amount, r.currency)) + "</div></button>";
    }).join("");
  }
  function show(r) {
    var row = function (a, b) { return b ? "<tr><td>" + esc(a) + "</td><td>" + esc(b) + "</td></tr>" : ""; };
    $("rcSheet").innerHTML = "<div class='co'><b>GeoNEXA</b><br>GEONEXA GEO-SPATIAL &amp; FIELD SOLUTIONS LTD, Rwanda</div><h2>Payment receipt</h2>" +
      "<table>" + row("Receipt number", r.receipt_no) + row("Date", dt(r.paid_at)) + row("For", r.label) + row("Paid by", r.name) + row("Email", r.email) + row("Paid with", r.via) + row("Reference", r.ref) + "</table>" +
      "<div class='tot'><span>Total paid</span><span>" + esc(money(r.amount, r.currency)) + "</span></div><div class='btns'><button type='button' class='pr' id='rcPrint'>Print or save PDF</button><button type='button' id='rcClose'>Close</button></div>";
    $("rcModal").classList.add("open");
    $("rcPrint").onclick = function () { window.print(); };
    $("rcClose").onclick = function () { $("rcModal").classList.remove("open"); };
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest(".rc"); if (b) { show(list[+b.getAttribute("data-i")]); return; }
    if (e.target === $("rcModal")) $("rcModal").classList.remove("open");
  });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") $("rcModal").classList.remove("open"); });
  window.addEventListener("load", async function () {
    var n = 0; while (!window.supabaseClient && n++ < 60) await new Promise(function (r) { setTimeout(r, 100); });
    sb = window.supabaseClient; if (!sb) { $("rcList").innerHTML = "<div class='empty-state'><p>Could not connect. Refresh the page.</p></div>"; return; }
    var r = await sb.rpc("my_receipts");
    if (r.error) { $("rcList").innerHTML = "<div class='empty-state'><p>Could not load your receipts. Try again in a moment.</p></div>"; return; }
    list = r.data || []; paint();
  });
})();
