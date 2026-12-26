// GeoNEXA — professional PDF for the land report (A4): letterhead with logo, prepared-for box,
// location table, parcel map, score bars, sections, bullets, footer with page numbers.
(function (g) {
  var TEAL = [13, 148, 136], DARK = [27, 39, 51], MUTED = [100, 116, 130], LIGHT = [243, 248, 247], LINE = [214, 226, 224];
  var MAP = { "\u2192": "->", "\u2190": "<-", "\u2605": "*", "\u2713": "OK", "\u2714": "OK", "\u2717": "x", "\u2264": "<=", "\u2265": ">=", "\u2212": "-", "\u00A0": " ", "\u2192": "->", "\u25CF": "-", "\u2022": "-", "\u2018": "'", "\u2019": "'", "\u201C": '"', "\u201D": '"', "\u2026": "..." };
  function san(s) {
    s = String(s == null ? "" : s);
    s = s.replace(/[\u2190\u2192\u2605\u2713\u2714\u2717\u2264\u2265\u2212\u00A0\u25CF\u2022\u2018\u2019\u201C\u201D\u2026]/g, function (c) { return MAP[c] || c; });
    s = s.replace(/[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}\uFE0F\u200D]/gu, "");
    return s.replace(/[^\x09\x0A\x20-\x7E\u00A1-\u00FF\u2013\u2014]/g, "");
  }
  function mdClean(s) { return String(s || "").replace(/^#{1,6}\s*/gm, "").replace(/`/g, ""); }
  function toDataUrl(url) {
    return fetch(url).then(function (r) { return r.blob(); }).then(function (b) {
      return new Promise(function (res) { var fr = new FileReader(); fr.onload = function () { res(fr.result); }; fr.readAsDataURL(b); });
    }).catch(function () { return null; });
  }
  function scoreCol(n) { return n >= 75 ? [34, 163, 74] : n >= 60 ? [132, 204, 22] : n >= 45 ? [234, 179, 8] : n >= 30 ? [249, 115, 22] : [239, 68, 68]; }

  async function build(o) {
    var J = g.jspdf && g.jspdf.jsPDF; if (!J) throw new Error("PDF library not loaded");
    var doc = new J({ unit: "mm", format: "a4", compress: true });
    var PW = 210, PH = 297, M = 16, CW = PW - 2 * M, y = 0, page = 1;
    var logo = await toDataUrl("logo.png");

    function topStrip() { doc.setFillColor.apply(doc, TEAL); doc.rect(0, 0, PW, 3, "F"); }
    function newPage() { doc.addPage(); page++; topStrip(); y = 16; }
    function need(h) { if (y + h > PH - 20) newPage(); }
    function setC(c) { doc.setTextColor(c[0], c[1], c[2]); }
    function font(style, size) { doc.setFont("helvetica", style); doc.setFontSize(size); }

    // ---- letterhead ----
    topStrip();
    if (logo) { try { doc.addImage(logo, "PNG", M, 9, 20, 20); } catch (_) {} }
    font("bold", 18); setC(DARK); doc.text("GeoNEXA", M + 24, 18);
    font("normal", 8.5); setC(MUTED); doc.text("Connecting the World, Spatial Sense", M + 24, 23.5);
    font("normal", 8); doc.text("REPORT NO.", PW - M, 14, { align: "right" });
    font("bold", 11); setC(DARK); doc.text(san(o.ref), PW - M, 20, { align: "right" });
    doc.setDrawColor.apply(doc, TEAL); doc.setLineWidth(0.8); doc.line(M, 33, PW - M, 33);
    y = 44;
    font("bold", 20); setC(DARK); doc.text("Land & Spatial Analysis Report", M, y); y += 7;
    font("normal", 9); setC(MUTED); doc.text("Generated " + san(o.date), M, y); y += 9;

    // ---- prepared for ----
    if (o.preparedFor) {
      var items = [["Prepared for", o.preparedFor.name], ["Role", o.preparedFor.role], ["Email", o.preparedFor.email], ["Phone", o.preparedFor.phone]].filter(function (i) { return i[1]; });
      var colW = CW / 2, rows = Math.ceil(items.length / 2), bh = 8 + rows * 12;
      doc.setFillColor.apply(doc, LIGHT); doc.setDrawColor.apply(doc, LINE); doc.setLineWidth(0.3); doc.roundedRect(M, y, CW, bh, 2.5, 2.5, "FD");
      items.forEach(function (it, i) {
        var cx = M + 5 + (i % 2) * colW, cy = y + 7 + Math.floor(i / 2) * 12;
        font("normal", 7.5); setC(MUTED); doc.text(san(it[0]).toUpperCase(), cx, cy);
        font("bold", 10); setC(DARK); doc.text(doc.splitTextToSize(san(it[1]), colW - 8)[0] || "", cx, cy + 5);
      });
      y += bh + 8;
    }

    function section(title) {
      need(16); y += 2;
      doc.setFillColor.apply(doc, TEAL); doc.rect(M, y - 4.2, 1.6, 6.2, "F");
      font("bold", 10.5); setC(TEAL); doc.text(san(title).toUpperCase(), M + 4, y);
      y += 6;
    }
    // rich text with **bold** and word wrap
    function rich(text, x, w, size, color, lead) {
      var toks = [], bold = false;
      san(text).split(/(\*\*)/).forEach(function (p) { if (p === "**") bold = !bold; else if (p) p.split(/(\s+)/).forEach(function (t) { if (t) toks.push({ t: t, b: bold }); }); });
      var lh = lead || size * 0.47, cx = x, first = true;
      font("normal", size); setC(color);
      toks.forEach(function (k) {
        font(k.b ? "bold" : "normal", size);
        var tw = doc.getTextWidth(k.t);
        if (/^\s+$/.test(k.t)) { if (cx > x) cx += tw; return; }
        if (cx + tw > x + w && cx > x) { y += lh; cx = x; need(lh + 2); }
        if (first) { need(lh + 2); first = false; }
        doc.text(k.t, cx, y); cx += tw;
      });
      y += lh;
    }
    function para(text, size, color) { String(text).split(/\n/).forEach(function (ln) { if (!ln.trim()) { y += 2; return; } rich(ln.trim(), M, CW, size || 10, color || DARK, 5); }); y += 2; }

    // ---- location table ----
    if (o.location && o.location.length) {
      section("Location & parcel details");
      o.location.forEach(function (r, i) {
        need(8);
        if (i % 2 === 0) { doc.setFillColor.apply(doc, LIGHT); doc.rect(M, y - 4.6, CW, 7.2, "F"); }
        font("normal", 9); setC(MUTED); doc.text(san(r[0]), M + 3, y);
        font("bold", 9.5); setC(DARK); doc.text(doc.splitTextToSize(san(r[1]), CW - 48)[0] || "", M + 44, y);
        y += 7.2;
      });
      y += 4;
    }

    // ---- parcel map ----
    if (o.shape && o.shape.dataUrl) {
      var ih = CW * o.shape.h / o.shape.w; need(ih + 34);
      section("Parcel shape & neighbours" + (o.shape.upi ? " - UPI " + o.shape.upi : ""));
      try { doc.addImage(o.shape.dataUrl, "JPEG", M, y, CW, ih); doc.setDrawColor.apply(doc, LINE); doc.setLineWidth(0.3); doc.rect(M, y, CW, ih); } catch (_) {}
      y += ih + 5;
      if (o.shape.text) para(o.shape.text, 9.5, DARK);
      font("italic", 8); setC(MUTED);
      doc.splitTextToSize(san((o.shape.basemap ? "Satellite image (c) Esri, Maxar, Earthstar Geographics. " : "") + "Boundaries are drawn from the cadastral record. Indicative only, not a survey."), CW).forEach(function (l) { need(5); doc.text(l, M, y); y += 4; });
      y += 4;
    }

    // ---- question ----
    if (o.question) {
      section("Question submitted");
      var ql = doc.splitTextToSize(san(o.question), CW - 10), qh = ql.length * 5 + 6; need(qh);
      doc.setFillColor.apply(doc, LIGHT); doc.roundedRect(M, y - 3, CW, qh, 2, 2, "F");
      font("normal", 10); setC(DARK); ql.forEach(function (l, i) { doc.text(l, M + 5, y + 2 + i * 5); });
      y += qh + 3;
    }

    // ---- analysis ----
    section("Analysis");
    var lines = mdClean(o.analysis).split(/\r?\n/), inScores = false;
    lines.forEach(function (raw) {
      var ln = raw.replace(/\s+$/, "");
      if (!ln.trim()) { y += 2.5; return; }
      var t = ln.trim(), plain = t.replace(/\*\*/g, "");
      var isHead = /^[A-Z][A-Z0-9 ()\/&:,'.\-]{3,}$/.test(plain.replace(/[·]/g, "")) || (/^\*\*[^*]+\*\*:?$/.test(t) && plain.length < 70);
      if (isHead) {
        inScores = /^SCORES/.test(plain);
        need(14); y += 2.5;
        font("bold", 10.5); setC(TEAL); doc.text(san(plain.replace(/:$/, "")), M, y);
        doc.setDrawColor.apply(doc, LINE); doc.setLineWidth(0.25); doc.line(M, y + 1.6, PW - M, y + 1.6);
        y += 6.5; return;
      }
      var sm = inScores && t.match(/^[-*]\s+(.+?):\s*(\d{1,3})\s*\((.+?)\)(.*)$/);
      if (sm) {
        need(10); var n = Math.min(100, +sm[2]), best = /best use/i.test(sm[4]);
        font(best ? "bold" : "normal", 9.5); setC(DARK); doc.text(san(sm[1]) + (best ? "  (best use)" : ""), M + 2, y);
        var bx = M + 62, bw = CW - 62 - 30;
        doc.setFillColor(232, 238, 237); doc.roundedRect(bx, y - 3.4, bw, 4.4, 1.2, 1.2, "F");
        var c = scoreCol(n); doc.setFillColor(c[0], c[1], c[2]); doc.roundedRect(bx, y - 3.4, Math.max(2, bw * n / 100), 4.4, 1.2, 1.2, "F");
        font("bold", 9.5); setC(DARK); doc.text(n + " " + san(sm[3]), bx + bw + 3, y);
        y += 7.5; return;
      }
      var bm = t.match(/^[-*\u2022]\s+(.*)$/);
      if (bm) {
        need(8); var body = bm[1];
        doc.setFillColor.apply(doc, TEAL); doc.circle(M + 3, y - 1.2, 0.75, "F");
        rich(body, M + 7, CW - 7, 10, DARK, 5); y += 0.8; return;
      }
      var nm = t.match(/^(\d+)[.)]\s+(.*)$/);
      if (nm) { need(8); font("bold", 10); setC(TEAL); doc.text(nm[1] + ".", M + 1, y); rich(nm[2], M + 7, CW - 7, 10, DARK, 5); y += 0.8; return; }
      rich(t, M, CW, 10, DARK, 5); y += 1;
    });

    // ---- disclaimer ----
    y += 4;
    var disc = san(o.disclaimer || ""), dl = doc.splitTextToSize(disc, CW - 8), dh = dl.length * 4 + 8;
    need(dh + 4);
    doc.setFillColor(250, 250, 246); doc.setDrawColor.apply(doc, LINE); doc.roundedRect(M, y, CW, dh, 2, 2, "FD");
    font("normal", 8); setC(MUTED); dl.forEach(function (l, i) { doc.text(l, M + 4, y + 6 + i * 4); });

    // ---- footer on every page ----
    var total = doc.getNumberOfPages();
    for (var p = 1; p <= total; p++) {
      doc.setPage(p);
      doc.setDrawColor.apply(doc, LINE); doc.setLineWidth(0.3); doc.line(M, PH - 14, PW - M, PH - 14);
      font("normal", 8); setC(MUTED);
      doc.text("GeoNEXA  |  geonexa.com  |  Report " + san(o.ref), M, PH - 9);
      doc.text("Page " + p + " of " + total, PW - M, PH - 9, { align: "right" });
    }
    return doc.output("blob");
  }
  g.GeoNexaReportPDF = { build: build };
})(window);
