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
  function makePDF(title, metaLines, body) {
    const lines = [];
    lines.push(cleanText(title));
    lines.push("");
    metaLines.forEach(x => lines.push(cleanText(x)));
    lines.push("");
    lines.push(...wrap(body, 92));

    const pages = [];
    const perPage = 44;
    for (let i = 0; i < lines.length; i += perPage) pages.push(lines.slice(i, i + perPage));
    if (!pages.length) pages.push([cleanText(title)]);

    const objects = [];
    const add = s => { objects.push(s); return objects.length; };
    const catalog = add("<< /Type /Catalog /Pages 2 0 R >>");
    const pagesObjIndex = add(null);
    const font = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
    const pageRefs = [];

    pages.forEach(pageLines => {
      let stream = "BT\n/F1 11 Tf\n50 760 Td\n14 TL\n";
      pageLines.forEach((line, idx) => {
        const size = idx === 0 ? 16 : 11;
        if (idx === 0) stream += `/F1 ${size} Tf\n`;
        stream += `(${esc(line)}) Tj\n0 -14 Td\n`;
      });
      stream += "ET\n";
      const content = add(`<< /Length ${stream.length} >>\nstream\n${stream}endstream`);
      const page = add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${content} 0 R >>`);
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
    return new Blob([pdf], { type: "application/pdf" });
  }
  global.GeoNexaPDF = { makePDF, stripMd };
})(window);
