// GeoNEXA AI — Quantity Surveying workspace (measurement → estimate → BOQ, tenders, cost control)
// Data stays on this device (localStorage) so it works offline; the BOQ page can save to your account.
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { var d = document.createElement("div"); d.textContent = String(s == null ? "" : s); return d.innerHTML; };
  var uid = "guest";
  function K(k) { return "gx_qs_" + uid + "_" + k; }
  var S = {
    get: function (k, d) { try { var v = JSON.parse(localStorage.getItem(K(k))); return v == null ? d : v; } catch (_) { return d; } },
    set: function (k, v) { try { localStorage.setItem(K(k), JSON.stringify(v)); } catch (_) {} }
  };
  var cur = function () { return S.get("cur", "RWF"); };
  var num = function (v) { var n = parseFloat(v); return isFinite(n) ? n : 0; };
  var money = function (n) { return cur() + " " + Math.round(n || 0).toLocaleString("en"); };
  var q3 = function (n) { return (Math.round((n || 0) * 1000) / 1000).toLocaleString("en"); };
  function csv(name, rows) {
    var t = rows.map(function (r) { return r.map(function (v) { return '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"'; }).join(","); }).join("\n");
    var a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["﻿" + t], { type: "text/csv" })); a.download = name; a.click();
  }
  // indicative starter rates (RWF) — placeholders, replace with your own market rates
  var RATES = [["Excavation to foundations", "m3", 6000], ["Concrete C25 in foundations", "m3", 220000], ["Reinforcement steel", "kg", 1500], ["200mm blockwork walls", "m2", 18000], ["Cement/sand plaster", "m2", 6000], ["Emulsion paint (2 coats)", "m2", 3500], ["Floor tiles laid", "m2", 25000], ["Iron sheet roofing", "m2", 18000], ["Timber door, complete", "nr", 150000], ["Aluminium window, complete", "nr", 120000], ["Ceiling (gypsum)", "m2", 16000], ["Drainage pipe 110mm", "m", 9000]];
  var UNIT = { m: "m", length: "m", area: "m2", volume: "m3", count: "nr" };

  function pageHead(active) {
    var t = [["quantity-surveying.html", "Overview"], ["qs-measurement.html", "Take-off"], ["qs-estimator.html", "Estimate"], ["boq.html", "BOQ"], ["qs-tenders.html", "Tenders"], ["qs-cost-control.html", "Cost control"], ["qs-tracker.html", "Tracker"]];
    return "<div class='tnav noprint'>" + t.map(function (x) { return "<a href='" + x[0] + "'" + (x[0] === active ? " class='on'" : "") + ">" + x[1] + "</a>"; }).join("") + "</div>";
  }

  /* ---------------- hub ---------------- */
  function hub() {
    var m = S.get("meas", []), e = S.get("est", []), t = S.get("tenders", []), c = S.get("cost", {});
    var cont = S.get("cont", 5), sub = e.reduce(function (s, r) { return s + r.q * r.r; }, 0), estTot = sub * (1 + cont / 100);
    var rv = num(c.budget) + num(c.vars), fc = num(c.cert) + num(c.etc);
    $("qsRoot").innerHTML = pageHead("quantity-surveying.html") +
      "<div class='card'><label>Project name</label><input id='pn' value='" + esc(S.get("pn", "")) + "' placeholder='e.g. 3-bedroom house, Huye'><div style='height:8px'></div><label>Currency</label><select id='cu'><option>RWF</option><option>USD</option></select></div>" +
      "<div class='stats'><div class='stat'><span>Measurements</span><strong>" + m.length + "</strong></div><div class='stat'><span>Estimate (with contingency)</span><strong>" + money(estTot) + "</strong></div><div class='stat'><span>Tender quotations</span><strong>" + t.length + "</strong></div><div class='stat'><span>Forecast vs budget</span><strong>" + (rv ? (fc - rv >= 0 ? "+" : "−") + money(Math.abs(fc - rv)) : "–") + "</strong></div></div>" +
      "<div class='card'><h2>Work through a project in order</h2><div class='tools'>" +
      "<a class='tool' href='qs-measurement.html'><b>1. Measurement & take-off</b><span>Enter dimensions, get quantities.</span><em>Open</em></a>" +
      "<a class='tool' href='qs-estimator.html'><b>2. Cost estimator</b><span>Price the quantities with rates.</span><em>Open</em></a>" +
      "<a class='tool' href='boq.html'><b>3. Bill of Quantities</b><span>Read drawings with AI or build by hand.</span><em>Open</em></a>" +
      "<a class='tool' href='qs-tenders.html'><b>4. Tender comparison</b><span>Compare contractors with your estimate.</span><em>Open</em></a>" +
      "<a class='tool' href='qs-cost-control.html'><b>5. Cost control & valuation</b><span>Budget, variations and payment certificate.</span><em>Open</em></a>" +
      "<a class='tool' href='qs-tracker.html'><b>Weekly tracker</b><span>Track progress week by week.</span><em>Open</em></a></div></div>";
    $("cu").value = cur();
    $("pn").onchange = function () { S.set("pn", this.value.trim()); };
    $("cu").onchange = function () { S.set("cur", this.value); hub(); };
  }

  /* ---------------- take-off ---------------- */
  function measure() {
    var m = S.get("meas", []);
    function draw() {
      var tb = m.map(function (r, i) {
        return "<tr><td>" + esc(r.d) + "</td><td>" + esc(r.dim) + "</td><td class='n'>" + q3(r.q) + " " + esc(r.u) + "</td><td class='n'><button class='b g s' data-e='" + i + "'>To estimate</button> <button class='x' data-x='" + i + "'>✕</button></td></tr>";
      }).join("") || "<tr><td colspan='4' class='muted'>No measurements yet. Add the first one above.</td></tr>";
      $("mRows").innerHTML = tb;
      var by = {}; m.forEach(function (r) { by[r.u] = (by[r.u] || 0) + r.q; });
      $("mSum").innerHTML = Object.keys(by).map(function (u) { return "<div class='stat'><span>Total " + esc(u) + "</span><strong>" + q3(by[u]) + "</strong></div>"; }).join("") || "<div class='stat'><span>Total</span><strong>0</strong></div>";
      $("mRows").querySelectorAll("[data-x]").forEach(function (b) { b.onclick = function () { m.splice(+b.dataset.x, 1); S.set("meas", m); draw(); }; });
      $("mRows").querySelectorAll("[data-e]").forEach(function (b) { b.onclick = function () { var r = m[+b.dataset.e], e = S.get("est", []); e.push({ d: r.d, q: r.q, u: r.u, r: 0 }); S.set("est", e); b.textContent = "Added ✓"; b.disabled = true; }; });
    }
    $("mRoot").innerHTML = pageHead("qs-measurement.html") +
      "<div class='card noprint'><h2>New measurement</h2><div class='grid2'><div><label>Work item</label><input id='mD' placeholder='e.g. Ground floor wall'></div><div><label>Type</label><select id='mT'><option value='length'>Length (m)</option><option value='area' selected>Area (m²)</option><option value='volume'>Volume (m³)</option><option value='count'>Number (nr)</option></select></div></div>" +
      "<div class='grid2' style='margin-top:8px'><div><label>Length</label><input id='mA' type='number' step='any' inputmode='decimal'></div><div><label>Width</label><input id='mB' type='number' step='any' inputmode='decimal'></div><div><label>Height / depth</label><input id='mC' type='number' step='any' inputmode='decimal'></div><div><label>Times (no.)</label><input id='mN' type='number' step='any' value='1' inputmode='decimal'></div></div>" +
      "<p class='muted' id='mHint'></p><div class='acts'><button class='b' id='mAdd'>Add measurement</button><button class='b g' id='mCsv'>Export CSV</button></div></div>" +
      "<div class='stats' id='mSum'></div><div class='card'><h2>Register</h2><div class='tw'><table><thead><tr><th>Item</th><th>Dimensions</th><th class='n'>Quantity</th><th></th></tr></thead><tbody id='mRows'></tbody></table></div></div>";
    function hint() { var t = $("mT").value; $("mHint").textContent = t === "length" ? "Quantity = length × times." : t === "area" ? "Quantity = length × width × times. Deduct openings with a negative 'times'." : t === "volume" ? "Quantity = length × width × height × times." : "Quantity = the number entered in 'times'."; }
    $("mT").onchange = hint; hint();
    $("mAdd").onclick = function () {
      var t = $("mT").value, a = num($("mA").value), b = num($("mB").value), c = num($("mC").value), n = $("mN").value === "" ? 1 : num($("mN").value), q;
      q = t === "length" ? a * n : t === "area" ? a * b * n : t === "volume" ? a * b * c * n : n;
      if (!$("mD").value.trim() || !q) { alert("Add a description and the dimensions."); return; }
      m.push({ d: $("mD").value.trim(), t: t, u: UNIT[t], q: q, dim: t === "count" ? n + " nr" : [a, b, c].filter(Boolean).join(" × ") + (n !== 1 ? " × " + n : "") });
      S.set("meas", m); ["mD", "mA", "mB", "mC"].forEach(function (i) { $(i).value = ""; }); $("mN").value = 1; draw();
    };
    $("mCsv").onclick = function () { csv("measurements.csv", [["Item", "Dimensions", "Quantity", "Unit"]].concat(m.map(function (r) { return [r.d, r.dim, r.q, r.u]; }))); };
    draw();
  }

  /* ---------------- estimator ---------------- */
  function estimate() {
    var e = S.get("est", []), cont = S.get("cont", 5), vat = S.get("vat", 18);
    function draw() {
      $("eRows").innerHTML = e.map(function (r, i) {
        return "<tr><td>" + esc(r.d) + "</td><td class='n'><input data-f='q' data-i='" + i + "' type='number' step='any' value='" + r.q + "' style='width:84px'></td><td>" + esc(r.u) + "</td><td class='n'><input data-f='r' data-i='" + i + "' type='number' step='any' value='" + r.r + "' style='width:96px'></td><td class='n'>" + Math.round(r.q * r.r).toLocaleString("en") + "</td><td><button class='x' data-x='" + i + "'>✕</button></td></tr>";
      }).join("") || "<tr><td colspan='6' class='muted'>No items. Add one above, or pull quantities from your take-off.</td></tr>";
      var sub = e.reduce(function (s, r) { return s + r.q * r.r; }, 0), c = sub * cont / 100, v = (sub + c) * vat / 100;
      $("eTot").innerHTML = "<div><span>Subtotal</span><b>" + money(sub) + "</b></div><div><span>Contingency <input id='eC' type='number' value='" + cont + "' style='width:60px;padding:3px 6px'> %</span><b>" + money(c) + "</b></div><div><span>VAT <input id='eV' type='number' value='" + vat + "' style='width:60px;padding:3px 6px'> %</span><b>" + money(v) + "</b></div><div class='gt'><span>Total</span><b>" + money(sub + c + v) + "</b></div>";
      $("eRows").querySelectorAll("input").forEach(function (i) { i.onchange = function () { e[+i.dataset.i][i.dataset.f] = num(i.value); S.set("est", e); draw(); }; });
      $("eRows").querySelectorAll("[data-x]").forEach(function (b) { b.onclick = function () { e.splice(+b.dataset.x, 1); S.set("est", e); draw(); }; });
      $("eC").onchange = function () { cont = num(this.value); S.set("cont", cont); draw(); };
      $("eV").onchange = function () { vat = num(this.value); S.set("vat", vat); draw(); };
    }
    $("eRoot").innerHTML = pageHead("qs-estimator.html") +
      "<div class='card noprint'><h2>Add item</h2><div class='grid2'><div style='grid-column:span 2'><label>Description</label><input id='eD' list='eL' placeholder='Type or choose a common item'><datalist id='eL'>" + RATES.map(function (r) { return "<option value='" + esc(r[0]) + "'>"; }).join("") + "</datalist></div><div><label>Quantity</label><input id='eQ' type='number' step='any' inputmode='decimal'></div><div><label>Unit</label><input id='eU' placeholder='m2'></div><div><label>Rate</label><input id='eR' type='number' step='any' inputmode='decimal'></div></div>" +
      "<p class='muted'>Choosing a common item fills in a starter rate. These rates are indicative placeholders — replace them with your current market rates.</p><div class='acts'><button class='b' id='eAdd'>Add item</button><button class='b g' id='eMeas'>Pull from take-off</button><button class='b g' id='eBoq'>Send to BOQ</button><button class='b g' id='eCsv'>Export CSV</button></div></div>" +
      "<div class='card'><h2>Estimate</h2><div class='tw'><table><thead><tr><th>Description</th><th class='n'>Qty</th><th>Unit</th><th class='n'>Rate</th><th class='n'>Amount</th><th></th></tr></thead><tbody id='eRows'></tbody></table></div><div class='tot' id='eTot'></div></div>";
    $("eD").onchange = function () { var f = RATES.filter(function (r) { return r[0] === $("eD").value; })[0]; if (f) { $("eU").value = f[1]; $("eR").value = f[2]; } };
    $("eAdd").onclick = function () { if (!$("eD").value.trim() || !num($("eQ").value)) { alert("Add a description and a quantity."); return; } e.push({ d: $("eD").value.trim(), q: num($("eQ").value), u: $("eU").value.trim() || "item", r: num($("eR").value) }); S.set("est", e); ["eD", "eQ", "eU", "eR"].forEach(function (i) { $(i).value = ""; }); draw(); };
    $("eMeas").onclick = function () { var m = S.get("meas", []); if (!m.length) { alert("No measurements yet. Add them in Take-off first."); return; } m.forEach(function (r) { if (!e.some(function (x) { return x.d === r.d && x.q === r.q; })) e.push({ d: r.d, q: r.q, u: r.u, r: 0 }); }); S.set("est", e); draw(); };
    $("eBoq").onclick = function () { if (!e.length) { alert("Add items first."); return; } try { localStorage.setItem("gx_boq_import", JSON.stringify({ at: Date.now(), cur: cur(), name: S.get("pn", ""), items: e })); } catch (_) {} location.href = "boq.html"; };
    $("eCsv").onclick = function () { csv("estimate.csv", [["Description", "Qty", "Unit", "Rate", "Amount"]].concat(e.map(function (r) { return [r.d, r.q, r.u, r.r, r.q * r.r]; }))); };
    draw();
  }

  /* ---------------- tenders ---------------- */
  function tenders() {
    var t = S.get("tenders", []);
    function draw() {
      var e = S.get("est", []), est = e.reduce(function (s, r) { return s + r.q * r.r; }, 0) * (1 + S.get("cont", 5) / 100);
      var amts = t.map(function (x) { return x.a; }), low = amts.length ? Math.min.apply(null, amts) : 0, avg = amts.length ? amts.reduce(function (s, v) { return s + v; }, 0) / amts.length : 0;
      var sorted = t.map(function (x, i) { return { x: x, i: i }; }).sort(function (a, b) { return a.x.a - b.x.a; });
      $("tRows").innerHTML = sorted.map(function (o, k) {
        var x = o.x, vs = est ? (x.a - est) / est * 100 : null, flag = "";
        if (est && x.a < est * 0.8 || (!est && avg && x.a < avg * 0.8)) flag = "<span class='tag warn'>Abnormally low — check</span>";
        else if (k === 0) flag = "<span class='tag ok'>Lowest</span>";
        return "<tr><td>" + (k + 1) + "</td><td>" + esc(x.c) + "<div class='muted'>" + esc(x.ref || "") + "</div></td><td class='n'>" + Math.round(x.a).toLocaleString("en") + "</td><td class='n'>" + (k === 0 ? "–" : "+" + Math.round(x.a - low).toLocaleString("en")) + "</td><td class='n'>" + (vs == null ? "–" : (vs >= 0 ? "+" : "") + vs.toFixed(1) + "%") + "</td><td>" + flag + "</td><td><button class='x' data-x='" + o.i + "'>✕</button></td></tr>";
      }).join("") || "<tr><td colspan='7' class='muted'>No quotations yet.</td></tr>";
      $("tSum").innerHTML = "<div class='stat'><span>Your estimate</span><strong>" + (est ? money(est) : "none yet") + "</strong></div><div class='stat'><span>Lowest tender</span><strong>" + (t.length ? money(low) : "–") + "</strong></div><div class='stat'><span>Average tender</span><strong>" + (t.length ? money(avg) : "–") + "</strong></div>";
      $("tRows").querySelectorAll("[data-x]").forEach(function (b) { b.onclick = function () { t.splice(+b.dataset.x, 1); S.set("tenders", t); draw(); }; });
    }
    $("tRoot").innerHTML = pageHead("qs-tenders.html") +
      "<div class='card noprint'><h2>Add contractor quotation</h2><div class='grid2'><div><label>Contractor</label><input id='tC'></div><div><label>Reference</label><input id='tR'></div><div><label>Tender amount</label><input id='tA' type='number' step='any' inputmode='decimal'></div></div><div class='acts'><button class='b' id='tAdd'>Add quotation</button><button class='b g' id='tCsv'>Export CSV</button></div></div>" +
      "<div class='stats' id='tSum'></div><div class='card'><h2>Ranking</h2><p class='muted'>Compared with your estimate (with contingency) from the Estimate page. A quotation more than 20% under it is flagged, since very low tenders often miss items.</p><div class='tw'><table><thead><tr><th>#</th><th>Contractor</th><th class='n'>Amount</th><th class='n'>Above lowest</th><th class='n'>vs estimate</th><th></th><th></th></tr></thead><tbody id='tRows'></tbody></table></div></div>";
    $("tAdd").onclick = function () { if (!$("tC").value.trim() || !num($("tA").value)) { alert("Add the contractor and the amount."); return; } t.push({ c: $("tC").value.trim(), ref: $("tR").value.trim(), a: num($("tA").value) }); S.set("tenders", t); ["tC", "tR", "tA"].forEach(function (i) { $(i).value = ""; }); draw(); };
    $("tCsv").onclick = function () { csv("tenders.csv", [["Contractor", "Reference", "Amount"]].concat(t.slice().sort(function (a, b) { return a.a - b.a; }).map(function (x) { return [x.c, x.ref, x.a]; }))); };
    draw();
  }

  /* ---------------- cost control + valuation ---------------- */
  function cost() {
    var c = S.get("cost", {});
    var F = [["budget", "Approved budget"], ["vars", "Approved variations"], ["cert", "Certified work to date"], ["etc", "Estimated cost to complete"], ["prev", "Previously paid"], ["ret", "Retention % (usually 5–10)"]];
    $("cRoot").innerHTML = pageHead("qs-cost-control.html") +
      "<div class='card noprint'><h2>Project figures</h2><div class='grid2'>" + F.map(function (f) { return "<div><label>" + f[1] + "</label><input data-k='" + f[0] + "' type='number' step='any' inputmode='decimal' value='" + (c[f[0]] == null ? "" : c[f[0]]) + "'></div>"; }).join("") + "</div><div class='acts'><button class='b g' id='cCsv'>Export report</button><button class='b g' id='cPr'>Print</button></div></div>" +
      "<div class='stats' id='cSt'></div><div class='card'><h2>Budget position</h2><div class='bar'><i id='cBar'></i></div><p class='muted' id='cTx'></p></div><div class='card'><h2>Interim payment certificate</h2><div class='tot' id='cPay' style='margin-left:0'></div></div>";
    function calc() {
      var b = num(c.budget), v = num(c.vars), ce = num(c.cert), et = num(c.etc), pr = num(c.prev), rt = c.ret == null || c.ret === "" ? 5 : num(c.ret);
      var rev = b + v, fc = ce + et, vr = rev - fc, used = rev ? ce / rev * 100 : 0, ret = ce * rt / 100, due = ce - ret - pr;
      $("cSt").innerHTML = [["Revised budget", money(rev)], ["Certified to date", money(ce)], ["Forecast final cost", money(fc)], ["Variance", (vr >= 0 ? "Under by " : "Over by ") + money(Math.abs(vr))]].map(function (s) { return "<div class='stat'><span>" + s[0] + "</span><strong>" + s[1] + "</strong></div>"; }).join("");
      $("cBar").style.width = Math.min(100, used) + "%"; $("cBar").style.background = used > 100 ? "#f87171" : used > 85 ? "#eab308" : "";
      $("cTx").innerHTML = rev ? Math.round(used) + "% of the revised budget is certified. " + (fc > rev ? "<span class='tag bad'>Forecast is over budget</span>" : fc > rev * 0.95 ? "<span class='tag warn'>Close to the limit</span>" : "<span class='tag ok'>On track</span>") : "Enter the approved budget to see the position.";
      $("cPay").innerHTML = "<div><span>Gross value of work done</span><b>" + money(ce) + "</b></div><div><span>Less retention (" + rt + "%)</span><b>−" + money(ret) + "</b></div><div><span>Less previous payments</span><b>−" + money(pr) + "</b></div><div class='gt'><span>Amount due this certificate</span><b>" + money(due) + "</b></div>";
      return [["Revised budget", rev], ["Certified", ce], ["Forecast final cost", fc], ["Variance (+ under / − over)", vr], ["Retention", ret], ["Previously paid", pr], ["Amount due", due]];
    }
    document.querySelectorAll("[data-k]").forEach(function (i) { i.oninput = function () { c[i.dataset.k] = i.value; S.set("cost", c); calc(); }; });
    $("cCsv").onclick = function () { csv("cost-report.csv", [["Item", "Amount (" + cur() + ")"]].concat(calc())); };
    $("cPr").onclick = function () { window.print(); };
    calc();
  }

  async function boot() {
    try {
      var t = 0; while (typeof supabaseClient === "undefined" && t++ < 40) await new Promise(function (r) { setTimeout(r, 100); });
      if (typeof supabaseClient !== "undefined") {
        var s = await supabaseClient.auth.getSession();
        if (!s.data.session) { location.href = "login.html"; return; }
        uid = s.data.session.user.id;
      }
    } catch (_) {}
    var p = document.body.dataset.qs;
    ({ hub: hub, measure: measure, estimate: estimate, tenders: tenders, cost: cost })[p]();
  }
  window.GX_QS = S;
  window.addEventListener("load", boot);
})();
