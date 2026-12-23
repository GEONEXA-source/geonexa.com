// GeoNEXA — dependency-free PDF generator for GitHub Pages
// Creates a simple text PDF in the browser, so the Download PDF button
// does not depend on a third-party CDN being reachable.
(function (global) {
  // Remove markdown marks (**bold**, *, #, `code`, "- " bullets) the AI leaves in its text
  function stripMd(value) {
    return String(value ?? "").replace(/\r\n?/g, "\n")
      .replace(/```[a-z]*\n?/gi, "").replace(/`([^`]*)`/g, "$1")
      .replace(/^\s{0,3}#{1,6}\s*/gm, "")
      .replace(/(\*\*|__)(.*?)\1/g, "$2").replace(/\*\*/g, "")
      .replace(/^\s*[\*\-+]\s+/gm, "\u2022 ")
      .replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,;:!?]|$)/g, "$1$2")
      .replace(/\*/g, "");
  }
  function cleanText(value) {
    return stripMd(value)
      .replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/[\u2013\u2014]/g, "-")
      .replace(/\u2022/g, "-").replace(/\u2265/g, ">=").replace(/\u2264/g, "<=").replace(/\u00B2/g, "2").replace(/\u00B3/g, "3").replace(/\u00B0/g, " deg")
      .replace(/\u2026/g, "...")
      .replace(/^/, "")
      .replace(/\r\n/g, "\n")
      .replace(/\r/g, "\n")
      .replace(/[^\x09\x0A\x0D\x20-\x7E]/g, "?");
  }
  function esc(s) {
    return s.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
  }
  function wrap(text, maxChars) {
    const out = [];
    for (const paragraph of cleanText(text).split("\n")) {
      if (!paragraph) { out.push(""); continue; }
      let line = "";
      for (const word of paragraph.split(/\s+/)) {
        if ((line + " " + word).trim().length > maxChars && line) {
          out.push(line); line = word;
        } else line = (line ? line + " " : "") + word;
      }
      if (line) out.push(line);
    }
    return out;
  }
  // Turn GeoJSON (Polygon / MultiPolygon, WGS84) into rings fitted inside a w x h box (y points up),
  // keeping true proportions. Also returns the real size in metres and a "nice" scale-bar length.
  function projectShape(geo, w, h, pad) {
    if (!geo) return null;
    var polys = geo.type === "Polygon" ? [geo.coordinates] : geo.type === "MultiPolygon" ? geo.coordinates : null;
    if (!polys) return null;
    var rings = []; polys.forEach(function (p) { p.forEach(function (r) { rings.push(r); }); });
    var minLo = 1e9, maxLo = -1e9, minLa = 1e9, maxLa = -1e9;
    rings.forEach(function (r) { r.forEach(function (c) { if (c[0] < minLo) minLo = c[0]; if (c[0] > maxLo) maxLo = c[0]; if (c[1] < minLa) minLa = c[1]; if (c[1] > maxLa) maxLa = c[1]; }); });
    if (!(maxLo > minLo || maxLa > minLa)) return null;
    var la0 = (minLa + maxLa) / 2, kx = 111320 * Math.cos(la0 * Math.PI / 180), ky = 110574;
    var dx = Math.max((maxLo - minLo) * kx, 0.5), dy = Math.max((maxLa - minLa) * ky, 0.5);
    var sc = Math.min((w - 2 * pad) / dx, (h - 2 * pad) / dy);
    var ox = (w - dx * sc) / 2, oy = (h - dy * sc) / 2;
    var out = rings.map(function (r) { return r.map(function (c) { return [ox + (c[0] - minLo) * kx * sc, oy + (c[1] - minLa) * ky * sc]; }); });
    var target = (w * 0.28) / sc, nice = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000], bar = nice[0];
    nice.forEach(function (n) { if (n <= target) bar = n; });
    return { rings: out, widthM: dx, heightM: dy, barM: bar, barPx: bar * sc };
  }

  function makePDF(title, metaLines, body, shape) {
    const lines = [];
    lines.push(cleanText(title));
    lines.push("");
    metaLines.forEach(x => lines.push(cleanText(x)));
    lines.push("");
    const headLines = lines.slice();
    lines.push(...wrap(body, 92));

    const pages = [];
    const perPage = 44;
    let shapePage = null;
    if (shape && shape.geo) {
      const BW = 492, BH = shape.jpeg ? Math.round(492 * shape.jh / shape.jw) : 330, proj = projectShape(shape.geo, BW, BH, 22);
      if (proj || shape.jpeg) {
        // page 1 = heading + parcel shape; the written analysis follows on the next pages
        shapePage = { proj: proj || { rings: [], barM: 0, barPx: 0 }, jpeg: shape.jpeg, jw: shape.jw, jh: shape.jh, notes: (shape.notes || []).map(cleanText), label: cleanText(shape.label || ""), caption: cleanText(shape.caption || ""), BW: BW, BH: BH, headCount: headLines.length };
        pages.push(headLines);
        const rest = wrap(body, 92);
        for (let i = 0; i < rest.length; i += perPage) pages.push(rest.slice(i, i + perPage));
      }
    }
    if (!shapePage) for (let i = 0; i < lines.length; i += perPage) pages.push(lines.slice(i, i + perPage));
    if (!pages.length) pages.push([cleanText(title)]);

    const objects = [];
    const add = s => { objects.push(s); return objects.length; };
    const catalog = add("<< /Type /Catalog /Pages 2 0 R >>");
    const pagesObjIndex = add(null);
    const font = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
    const pageRefs = [];
    let imgObj = 0;
    if (shapePage && shapePage.jpeg) {
      let bin = ""; for (let i = 0; i < shapePage.jpeg.length; i++) bin += String.fromCharCode(shapePage.jpeg[i]);
      imgObj = add(`<< /Type /XObject /Subtype /Image /Width ${shapePage.jw} /Height ${shapePage.jh} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${bin.length} >>\nstream\n${bin}\nendstream`);
    }

    pages.forEach((pageLines, pi) => {
      let stream = "BT\n/F1 11 Tf\n50 760 Td\n14 TL\n";
      pageLines.forEach((line, idx) => {
        const size = idx === 0 ? 16 : 11;
        if (idx === 0) stream += `/F1 ${size} Tf\n`;
        stream += `(${esc(line)}) Tj\n0 -14 Td\n`;
      });
      stream += "ET\n";
      if (shapePage && pi === 0) {
        const sp = shapePage, x0 = 60, top = 760 - 14 * sp.headCount - 18, y0 = top - sp.BH - 30;
        if (sp.jpeg) {
          stream += `q ${sp.BW} 0 0 ${sp.BH} ${x0} ${y0} cm /Im1 Do Q\n0.2 0.2 0.2 RG 0.8 w ${x0} ${y0} ${sp.BW} ${sp.BH} re S\n`;
          stream += "BT /F1 11 Tf 0 0 0 rg " + x0 + " " + (y0 - 16) + " Td (" + esc(sp.label) + ") Tj ET\n";
          sp.notes.forEach((ln, i) => { stream += "BT /F1 9.5 Tf 0.2 0.2 0.2 rg " + x0 + " " + (y0 - 32 - i * 12) + " Td (" + esc(ln) + ") Tj ET\n"; });
        } else {
        stream += "0.96 0.98 0.98 rg 0.75 0.82 0.82 RG 0.8 w\n" + x0 + " " + y0 + " " + sp.BW + " " + sp.BH + " re B\n";
        stream += "0.78 0.95 0.92 rg 0.04 0.55 0.5 RG 1.6 w 1 j 1 J\n";
        sp.proj.rings.forEach(r => {
          r.forEach((c, i) => { stream += (x0 + c[0]).toFixed(2) + " " + (y0 + c[1]).toFixed(2) + (i ? " l\n" : " m\n"); });
          stream += "h\n";
        });
        stream += "B*\n";
        // scale bar (bottom-left), north arrow (top-right), label (below the box)
        const bx = x0 + 14, by = y0 + 16;
        stream += "0.1 0.1 0.1 RG 1.2 w\n" + bx + " " + by + " m " + (bx + sp.proj.barPx).toFixed(1) + " " + by + " l S\n" + bx + " " + (by - 3) + " m " + bx + " " + (by + 3) + " l S\n" + (bx + sp.proj.barPx).toFixed(1) + " " + (by - 3) + " m " + (bx + sp.proj.barPx).toFixed(1) + " " + (by + 3) + " l S\n";
        const nx = x0 + sp.BW - 24, ny = y0 + sp.BH - 44;
        stream += "0.1 0.1 0.1 rg\n" + nx + " " + (ny + 26) + " m " + (nx - 6) + " " + ny + " l " + (nx + 6) + " " + ny + " l f\n";
        stream += "BT /F1 9 Tf 0.1 0.1 0.1 rg " + (bx) + " " + (by + 8) + " Td (" + esc(sp.proj.barM + " m") + ") Tj ET\n";
        stream += "BT /F1 10 Tf 0.1 0.1 0.1 rg " + (nx - 3) + " " + (ny - 11) + " Td (N) Tj ET\n";
        stream += "BT /F1 11 Tf 0 0 0 rg " + x0 + " " + (y0 - 16) + " Td (" + esc(sp.label) + ") Tj ET\n";
        stream += "BT /F1 9 Tf 0.35 0.35 0.35 rg " + x0 + " " + (y0 - 29) + " Td (" + esc(sp.caption) + ") Tj ET\n";
        }
      }
      const content = add(`<< /Length ${stream.length} >>\nstream\n${stream}endstream`);
      const page = add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${font} 0 R >>${imgObj ? ` /XObject << /Im1 ${imgObj} 0 R >>` : ""} >> /Contents ${content} 0 R >>`);
      pageRefs.push(page);
    });
    objects[pagesObjIndex - 1] = `<< /Type /Pages /Kids [${pageRefs.map((_, i) => `${pageRefs[i]} 0 R`).join(" ")}] /Count ${pageRefs.length} >>`;

    let pdf = "%PDF-1.4\n%GeoNEXA\n";
    const offsets = [0];
    objects.forEach((obj, i) => {
      offsets[i + 1] = pdf.length;
      pdf += `${i + 1} 0 obj\n${obj}\nendobj\n`;
    });
    const xref = pdf.length;
    pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    for (let i = 1; i <= objects.length; i++) pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
    pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF`;
    const u8 = new Uint8Array(pdf.length); for (let i = 0; i < pdf.length; i++) u8[i] = pdf.charCodeAt(i) & 255;
    return new Blob([u8], { type: "application/pdf" });
  }
  global.GeoNexaPDF = { makePDF, stripMd, projectShape };
})(window);
