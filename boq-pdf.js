// GeoNEXA — professional Bill of Quantities report (A4 PDF): letterhead, project box, summary, checks, sectioned table, totals, notes, page numbers.
(function (g) {
  var TEAL = [13, 148, 136], DARK = [27, 39, 51], MUTED = [100, 116, 130], LIGHT = [243, 248, 247], LINE = [214, 226, 224];
  function san(s) {
    s = String(s == null ? "" : s).replace(/[\u2190\u2192\u2605\u2713\u2714\u2717\u2264\u2265\u2212\u00A0\u25CF\u2022\u2018\u2019\u201C\u201D\u2026\u00B2\u00B3]/g, function (c) { return { "\u2192": "->", "\u2190": "<-", "\u2713": "OK", "\u2714": "OK", "\u2264": "<=", "\u2265": ">=", "\u2212": "-", "\u00A0": " ", "\u25CF": "-", "\u2022": "-", "\u2018": "'", "\u2019": "'", "\u201C": '"', "\u201D": '"', "\u2026": "...", "\u00B2": "2", "\u00B3": "3", "\u2605": "*", "\u2717": "x" }[c] || c; });
    return s.replace(/[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}\uFE0F\u200D]/gu, "").replace(/[^\x09\x0A\x20-\x7E\u00A1-\u00FF\u2013\u2014]/g, "");
  }
  function money(n) { return (Number(n) || 0).toLocaleString("en-US", { maximumFractionDigits: 2 }); }
  function logoData() {
    return fetch("logo.png").then(function (r) { return r.blob(); }).then(function (b) { return new Promise(function (res) { var f = new FileReader(); f.onload = function () { res(f.result); }; f.readAsDataURL(b); }); }).catch(function () { return null; });
  }
  async function build(o) {
    var J = g.jspdf && g.jspdf.jsPDF; if (!J) throw new Error("PDF library not loaded");
    var doc = new J({ unit: "mm", format: "a4", compress: true }), PW = 210, PH = 297, M = 16, CW = PW - 2 * M, y = 0, page = 1;
    var logo = await logoData(), cur = san(o.currency || "RWF");
    function strip() { doc.setFillColor.apply(doc, TEAL); doc.rect(0, 0, PW, 3, "F"); }
    function setC(c) { doc.setTextColor(c[0], c[1], c[2]); }
    function font(s, z) { doc.setFont("helvetica", s); doc.setFontSize(z); }
    // table columns (mm from left margin): description | unit | qty | rate | amount
    var X = { d: 0, u: 82, q: 96, r: 138, a: CW }, DW = 80;
    function tableHead() {
      doc.setFillColor.apply(doc, TEAL); doc.rect(M, y, CW, 7, "F"); font("bold", 8.5); doc.setTextColor(255, 255, 255);
      doc.text("Description", M + 2, y + 4.8); doc.text("Unit", M + X.u, y + 4.8); doc.text("Qty", M + X.q + 14, y + 4.8, { align: "right" });
      doc.text("Rate (" + cur + ")", M + X.r + 2, y + 4.8, { align: "right" }); doc.text("Amount (" + cur + ")", M + X.a - 2, y + 4.8, { align: "right" }); y += 7;
    }
    function newPage() { doc.addPage(); page++; strip(); y = 16; }
    function need(h, head) { if (y + h > PH - 20) { newPage(); if (head) tableHead(); } }
    function heading(t) { need(14); y += 2; doc.setFillColor.apply(doc, TEAL); doc.rect(M, y - 4.2, 1.6, 6.2, "F"); font("bold", 10.5); setC(TEAL); doc.text(san(t).toUpperCase(), M + 4, y); y += 6; }
    function para(t, size, col) { font("normal", size || 9.5); setC(col || DARK); doc.splitTextToSize(san(t), CW).forEach(function (l) { need(5); doc.text(l, M, y); y += 4.8; }); y += 1; }

    strip();
    if (logo) { try { doc.addImage(logo, "PNG", M, 9, 20, 20); } catch (_) {} }
    font("bold", 18); setC(DARK); doc.text("GeoNEXA", M + 24, 18);
    font("normal", 8.5); setC(MUTED); doc.text("Connecting the World, Spatial Sense", M + 24, 23.5);
    font("normal", 8); doc.text("REPORT NO.", PW - M, 14, { align: "right" }); font("bold", 11); setC(DARK); doc.text(san(o.ref), PW - M, 20, { align: "right" });
    doc.setDrawColor.apply(doc, TEAL); doc.setLineWidth(0.8); doc.line(M, 33, PW - M, 33);
    y = 44; font("bold", 20); setC(DARK); doc.text("Bill of Quantities Report", M, y); y += 7;
    font("normal", 9); setC(MUTED); doc.text("Generated " + san(o.date), M, y); y += 9;

    var sub = 0; o.items.forEach(function (i) { sub += (Number(i.quantity) || 0) * (Number(i.rate) || 0); });
    var cAmt = sub * o.cont / 100, vAmt = (sub + cAmt) * o.vat / 100, grand = sub + cAmt + vAmt;
    var box = [["Project", o.project || "Untitled project"], ["Prepared for", o.preparedFor || ""], ["Line items", String(o.items.length)], ["Grand total", money(grand) + " " + cur]].filter(function (b) { return b[1]; });
    var bh = 8 + Math.ceil(box.length / 2) * 12, cw = CW / 2;
    doc.setFillColor.apply(doc, LIGHT); doc.setDrawColor.apply(doc, LINE); doc.setLineWidth(0.3); doc.roundedRect(M, y, CW, bh, 2.5, 2.5, "FD");
    box.forEach(function (b, i) { var cx = M + 5 + (i % 2) * cw, cy = y + 7 + Math.floor(i / 2) * 12; font("normal", 7.5); setC(MUTED); doc.text(b[0].toUpperCase(), cx, cy); font("bold", 10); setC(DARK); doc.text(doc.splitTextToSize(san(b[1]), cw - 8)[0] || "", cx, cy + 5); });
    y += bh + 6;

    if (o.summary) { heading("Summary"); para(o.summary + (o.scale ? " Scale: " + o.scale + "." : "")); }
    if (o.warnings && o.warnings.length) { heading("Please check"); o.warnings.forEach(function (w) { para("- " + w, 9, [150, 90, 0]); }); }

    heading("Bill of quantities");
    tableHead();
    var secs = [], n = 0; o.items.forEach(function (it) { var s = secs.filter(function (x) { return x.n === it.section; })[0]; if (!s) secs.push(s = { n: it.section || "General", r: [] }); s.r.push(it); });
    secs.forEach(function (s) {
      need(16, true); var st = 0; s.r.forEach(function (i) { st += (Number(i.quantity) || 0) * (Number(i.rate) || 0); });
      doc.setFillColor.apply(doc, LIGHT); doc.rect(M, y, CW, 6.5, "F"); font("bold", 9); setC(TEAL); doc.text(san(s.n), M + 2, y + 4.5); y += 6.5;
      s.r.forEach(function (i) {
        n++; var lines = doc.splitTextToSize(n + ". " + san(i.description), DW), h = Math.max(6.5, lines.length * 4.2 + 2.5); need(h, true);
        font("normal", 8.6); setC(DARK); doc.text(lines, M + 2, y + 4.3);
        doc.text(san(i.unit), M + X.u, y + 4.3); doc.text(money(i.quantity), M + X.q + 14, y + 4.3, { align: "right" });
        doc.text(money(i.rate), M + X.r + 2, y + 4.3, { align: "right" }); font("bold", 8.6); doc.text(money((Number(i.quantity) || 0) * (Number(i.rate) || 0)), M + X.a - 2, y + 4.3, { align: "right" });
        y += h; doc.setDrawColor.apply(doc, LINE); doc.setLineWidth(0.15); doc.line(M, y, M + CW, y);
      });
      need(7, true); font("bold", 8.8); setC(DARK); doc.text("Section total", M + X.r - 12, y + 4.6); doc.text(money(st), M + X.a - 2, y + 4.6, { align: "right" }); y += 8;
    });

    need(38); y += 2; var tx = M + CW - 86;
    function trow(l, v, bold) { font(bold ? "bold" : "normal", bold ? 11 : 9.5); setC(bold ? TEAL : DARK); doc.text(l, tx, y); doc.text(v, M + CW, y, { align: "right" }); y += bold ? 7 : 5.8; }
    trow("Subtotal", money(sub) + " " + cur); trow("Contingency (" + o.cont + "%)", money(cAmt)); trow("VAT (" + o.vat + "%)", money(vAmt));
    doc.setDrawColor.apply(doc, TEAL); doc.setLineWidth(0.5); doc.line(tx, y - 3.5, M + CW, y - 3.5); trow("GRAND TOTAL", money(grand) + " " + cur, true);
    if (o.notes) { heading("Notes"); para(o.notes, 9); }
    need(20); y += 4; para("Quantities are estimates drafted from the drawings supplied and must be checked by a qualified quantity surveyor before tender or procurement. Rates are as entered by the user.", 8, MUTED);

    var total = doc.getNumberOfPages();
    for (var p = 1; p <= total; p++) { doc.setPage(p); doc.setDrawColor.apply(doc, LINE); doc.setLineWidth(0.3); doc.line(M, PH - 14, PW - M, PH - 14); font("normal", 7.5); setC(MUTED); doc.text("GeoNEXA - Bill of Quantities - " + san(o.ref), M, PH - 9); doc.text("Page " + p + " of " + total, PW - M, PH - 9, { align: "right" }); }
    return doc;
  }
  g.GXBoqPdf = { build: build };
})(window);
