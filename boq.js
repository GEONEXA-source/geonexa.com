// GeoNEXA — drawing analysis + Bill of Quantities (needs edge function boq-ai and supabase/boq.sql)
(function () {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => { const d = document.createElement("div"); d.textContent = String(s ?? ""); return d.innerHTML; };
  const money = (n) => (Number(n) || 0).toLocaleString(undefined, { maximumFractionDigits: 2 });
  const UNITS = ["m", "m2", "m3", "nr", "kg", "item"];
  let files = [], items = [], vat = 18, cont = 5, boqId = null, sb = null;

  /* ---------- mode: analyse drawings (AI) or create BOQ by hand ---------- */
  const STARTER = ["Preliminaries", "Substructure", "Superstructure", "Roofing", "Doors and Windows", "Finishes", "Plumbing and Drainage", "Electrical", "External Works"];
  function setMode(m) {
    document.querySelectorAll("#mode button").forEach((b) => b.classList.toggle("on", b.dataset.m === m));
    const ai = m === "ai";
    $("aiOnly").style.display = ai ? "" : "none"; $("aiOnly2").style.display = ai ? "" : "none"; $("startManual").style.display = ai ? "none" : "block";
    $("err").textContent = "";
  }
  document.querySelectorAll("#mode button").forEach((b) => (b.onclick = () => setMode(b.dataset.m)));
  $("startManual").onclick = () => {
    if (!items.length) items = STARTER.map((s) => ({ section: s, description: "", unit: "m2", quantity: 0, rate: 0, basis: "" }));
    boqId = null; $("sum").textContent = "Fill in each line: description, unit, quantity and rate. Remove the sections you don't need.";
    $("sc").textContent = ""; $("warn").style.display = "none"; $("result").style.display = "block"; render(); $("result").scrollIntoView({ behavior: "smooth" });
  };


  /* ---------- items sent from the QS Estimator ---------- */
  (function () {
    let raw = null; try { raw = JSON.parse(localStorage.getItem("gx_boq_import") || "null"); } catch (_) {}
    if (!raw || !raw.items || !raw.items.length || Date.now() - raw.at > 6 * 3600 * 1000) return;
    const U = { m2: "m2", "m²": "m2", m3: "m3", "m³": "m3", m: "m", nr: "nr", no: "nr", kg: "kg", item: "item" };
    window.addEventListener("load", () => {
      items = raw.items.map((r) => ({ section: "From estimate", description: r.d, unit: U[String(r.u).toLowerCase()] || r.u || "item", quantity: r.q, rate: r.r, basis: "Imported from QS Estimator" }));
      if (raw.name && !$("pname").value) $("pname").value = raw.name; if (raw.cur) $("cur").value = raw.cur;
      setMode("manual"); boqId = null; $("sum").textContent = "Imported " + items.length + " lines from your estimate. Check units and rates, then save.";
      $("sc").textContent = ""; $("warn").style.display = "none"; $("result").style.display = "block"; render();
      try { localStorage.removeItem("gx_boq_import"); } catch (_) {}
    });
  })();

  /* ---------- file picking ---------- */
  $("drop").onclick = () => $("file").click();
  $("file").onchange = async (e) => {
    $("err").textContent = "";
    for (const f of Array.from(e.target.files)) {
      if (files.length >= 4) { $("err").textContent = "Maximum 4 drawings."; break; }
      try { files.push(await prep(f)); } catch (x) { $("err").textContent = x.message; }
    }
    e.target.value = ""; showFiles();
  };
  function showFiles() {
    $("files").innerHTML = files.map((f, i) => `<span>${esc(f.name)} <a href="#" data-i="${i}" style="color:#f87171;text-decoration:none">✕</a></span>`).join("");
    $("files").querySelectorAll("a").forEach((a) => (a.onclick = (e) => { e.preventDefault(); files.splice(+a.dataset.i, 1); showFiles(); }));
  }
  async function prep(f) {
    if (f.type === "application/pdf") {
      if (f.size > 6 * 1024 * 1024) throw new Error("PDF is bigger than 6 MB — export a smaller one or use a screenshot.");
      return { name: f.name, mime: f.type, data: await b64(f) };
    }
    if (!/^image\//.test(f.type)) throw new Error("Only PNG, JPG, WEBP or PDF.");
    const bmp = await createImageBitmap(f), k = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas"); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    return { name: f.name, mime: "image/jpeg", data: c.toDataURL("image/jpeg", 0.85).split(",")[1] };
  }
  const b64 = (f) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(",")[1]); r.onerror = rej; r.readAsDataURL(f); });

  /* ---------- AI ---------- */
  $("go").onclick = async () => {
    $("err").textContent = "";
    if (!files.length) { $("err").textContent = "Choose at least one drawing first."; return; }
    $("go").disabled = true; $("go").textContent = "Analysing… this can take up to a minute";
    try {
      const { data, error } = await sb.functions.invoke("boq-ai", { body: { files: files.map((f) => ({ mime: f.mime, data: f.data })), notes: $("notes").value, project: $("pname").value, currency: $("cur").value.trim() || "RWF" } });
      if (error) { let m = error.message; try { const j = await error.context.json(); m = j.error || m; } catch (_) {} throw new Error(/not found|404/i.test(m) ? "The AI function isn't deployed yet (boq-ai)." : m); }
      if (data && data.error) throw new Error(data.error);
      items = (data.items || []).map((i) => ({ section: i.section || "General", description: i.description, unit: UNITS.includes(i.unit) ? i.unit : i.unit || "item", quantity: Number(i.quantity) || 0, rate: 0, basis: i.basis || "" }));
      boqId = null; $("sum").textContent = data.summary || ""; $("sc").textContent = data.scale_detected ? "· scale: " + data.scale_detected : "";
      const w = data.warnings || []; $("warn").style.display = w.length ? "block" : "none";
      $("warn").innerHTML = w.length ? "<b>⚠️ Check these:</b><ul style='margin:6px 0 0 18px;padding:0'>" + w.map((x) => `<li>${esc(x)}</li>`).join("") + "</ul>" : "";
      $("result").style.display = "block"; render(); $("result").scrollIntoView({ behavior: "smooth" });
    } catch (e) { $("err").textContent = e.message || String(e); }
    $("go").disabled = false; $("go").textContent = "🤖 Analyse drawings & draft BOQ";
  };

  /* ---------- BOQ table ---------- */
  function render() {
    const secs = []; items.forEach((it, i) => { let s = secs.find((x) => x.n === it.section); if (!s) secs.push((s = { n: it.section, r: [] })); s.r.push(i); });
    $("rows").innerHTML = secs.map((s) => `<div class="bq-sec">${esc(s.n)}</div>` + s.r.map((i) => { const it = items[i]; return `<div class="bq-row" data-i="${i}">
      <input data-f="description" value="${esc(it.description)}" aria-label="Description">
      ${it.basis ? `<small>Basis: ${esc(it.basis)}</small>` : ""}
      <div class="r3"><input data-f="unit" value="${esc(it.unit)}" aria-label="Unit"><input data-f="quantity" type="number" step="any" value="${it.quantity}" aria-label="Quantity"><input data-f="rate" type="number" step="any" value="${it.rate || ""}" placeholder="Rate" aria-label="Rate"></div>
      <div style="display:flex;justify-content:space-between;align-items:center"><button class="bq-x noprint" data-x="${i}" type="button">🗑️ Remove</button><span class="amt">${money(it.quantity * it.rate)} ${esc($("cur").value)}</span></div></div>`; }).join("")).join("");
    totals();
  }
  function totals() {
    const cur = esc($("cur").value), sub = items.reduce((a, i) => a + i.quantity * i.rate, 0), c = sub * cont / 100, v = (sub + c) * vat / 100;
    $("tot").innerHTML = `<div><span>Subtotal</span><b>${money(sub)} ${cur}</b></div>
      <div><span>Contingency <input id="cont" type="number" step="any" value="${cont}"> %</span><b>${money(c)}</b></div>
      <div><span>VAT <input id="vat" type="number" step="any" value="${vat}"> %</span><b>${money(v)}</b></div>
      <div class="g"><span>Grand total</span><span>${money(sub + c + v)} ${cur}</span></div>`;
    $("cont").oninput = (e) => { cont = +e.target.value || 0; totals(); }; $("vat").oninput = (e) => { vat = +e.target.value || 0; totals(); };
  }
  $("rows").addEventListener("input", (e) => {
    const f = e.target.dataset.f; if (!f) return; const i = +e.target.closest(".bq-row").dataset.i;
    items[i][f] = f === "quantity" || f === "rate" ? +e.target.value || 0 : e.target.value;
    e.target.closest(".bq-row").querySelector(".amt").textContent = money(items[i].quantity * items[i].rate) + " " + $("cur").value; totals();
  });
  $("rows").addEventListener("click", (e) => { const x = e.target.closest("[data-x]"); if (x) { items.splice(+x.dataset.x, 1); render(); } });
  $("add").onclick = () => { items.push({ section: $("newSec").value.trim() || "General", description: "New item", unit: "item", quantity: 1, rate: 0, basis: "" }); $("result").style.display = "block"; render(); };

  /* ---------- export / save ---------- */
  $("csv").onclick = () => {
    const q = (s) => '"' + String(s ?? "").replace(/"/g, '""') + '"', cur = $("cur").value, sub = items.reduce((a, i) => a + i.quantity * i.rate, 0), c = sub * cont / 100, v = (sub + c) * vat / 100;
    const lines = [["Section", "Description", "Unit", "Quantity", "Rate (" + cur + ")", "Amount (" + cur + ")", "Basis"].map(q).join(",")]
      .concat(items.map((i) => [i.section, i.description, i.unit, i.quantity, i.rate, i.quantity * i.rate, i.basis].map(q).join(",")),
        ["", "Subtotal", "", "", "", sub].map(q).join(","), ["", "Contingency " + cont + "%", "", "", "", c].map(q).join(","), ["", "VAT " + vat + "%", "", "", "", v].map(q).join(","), ["", "GRAND TOTAL", "", "", "", sub + c + v].map(q).join(","));
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["﻿" + lines.join("\n")], { type: "text/csv" })); a.download = ($("pname").value.trim() || "BOQ") + ".csv"; a.click();
  };
  $("print").onclick = () => window.print();
  $("pdf").onclick = async () => {
    if (!items.length) { $("err2").textContent = "Add or analyse some items first."; return; }
    $("pdf").disabled = true; $("err2").textContent = "";
    try {
      let who = ""; try { const u = (await sb.auth.getSession()).data.session.user; const p = await sb.from("profiles").select("full_name").eq("id", u.id).single(); who = (p.data && p.data.full_name) || u.email || ""; } catch (_) {}
      const d = new Date(), ref = "BOQ-" + d.getFullYear() + String(d.getMonth() + 1).padStart(2, "0") + String(d.getDate()).padStart(2, "0") + "-" + Math.random().toString(36).slice(2, 6).toUpperCase();
      const doc = await window.GXBoqPdf.build({ ref, date: d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }), project: $("pname").value.trim(), preparedFor: who, currency: $("cur").value.trim() || "RWF", items, cont, vat,
        summary: $("sum").textContent, scale: ($("sc").textContent || "").replace(/^·\s*scale:\s*/, ""), warnings: [...document.querySelectorAll("#warn li")].map((l) => l.textContent), notes: $("notes").value });
      doc.save(((($("pname").value.trim()) || "BOQ").replace(/[^A-Za-z0-9 _.-]/g, "")) + " - BOQ report.pdf");
    } catch (e) { $("err2").textContent = "Could not make the PDF: " + (e.message || e); }
    $("pdf").disabled = false;
  };
  $("save").onclick = async () => {
    $("err2").textContent = ""; $("save").disabled = true;
    const row = { name: $("pname").value.trim() || "Untitled BOQ", currency: $("cur").value.trim() || "RWF", items, settings: { vat, cont, notes: $("notes").value }, updated_at: new Date().toISOString() };
    const r = boqId ? await sb.from("qs_boqs").update(row).eq("id", boqId).select().single() : await sb.from("qs_boqs").insert(row).select().single();
    $("save").disabled = false;
    if (r.error) { $("err2").textContent = /qs_boqs|schema cache|relation/i.test(r.error.message) ? "Saving isn't switched on yet. Run supabase/boq.sql in the Supabase SQL Editor." : r.error.message; return; }
    boqId = r.data.id; $("err2").textContent = ""; loadSaved(); alert("Saved ✓");
  };
  async function loadSaved() {
    const r = await sb.from("qs_boqs").select("id,name,currency,created_at,items").order("updated_at", { ascending: false }).limit(30);
    if (r.error) { $("saved").textContent = "Saved BOQs will appear here after supabase/boq.sql is run."; return; }
    const d = r.data || [];
    $("saved").innerHTML = d.length ? d.map((b) => `<div style="display:flex;justify-content:space-between;gap:8px;padding:8px 0;border-top:1px solid rgba(127,127,127,.25)"><span><b>${esc(b.name)}</b><br>${(b.items || []).length} items · ${new Date(b.created_at).toLocaleDateString()}</span><span><button class="bq-btn ghost" data-o="${esc(b.id)}" style="padding:7px 12px">Open</button> <button class="bq-btn ghost" data-d="${esc(b.id)}" style="padding:7px 12px;color:#f87171">🗑️</button></span></div>`).join("") : "No saved BOQs yet.";
    $("saved").onclick = async (e) => {
      const o = e.target.closest("[data-o]"), x = e.target.closest("[data-d]");
      if (o) { const b = d.find((y) => y.id === o.dataset.o); items = b.items || []; boqId = b.id; $("pname").value = b.name; $("cur").value = b.currency; const s = (await sb.from("qs_boqs").select("settings").eq("id", b.id).single()).data; vat = s?.settings?.vat ?? 18; cont = s?.settings?.cont ?? 5; $("notes").value = s?.settings?.notes || ""; $("sum").textContent = ""; $("warn").style.display = "none"; $("result").style.display = "block"; render(); $("result").scrollIntoView({ behavior: "smooth" }); }
      if (x && confirm("Delete this saved BOQ?")) { await sb.from("qs_boqs").delete().eq("id", x.dataset.d); loadSaved(); }
    };
  }
  $("cur").addEventListener("input", () => items.length && render());
  window.addEventListener("load", async () => {
    let t = 0; while (!window.supabaseClient && t++ < 50) await new Promise((r) => setTimeout(r, 100));
    sb = window.supabaseClient; const s = await sb.auth.getSession();
    if (!s.data.session) { location.href = "login.html"; return; }
    loadSaved();
  });
})();
