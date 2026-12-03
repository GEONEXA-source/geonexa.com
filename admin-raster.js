// Admin: add / switch on / remove raster layers (needs supabase/raster-layers.sql, re-run for admin policies)
(function () {
  const list = document.getElementById("rlList"); if (!list) return;
  const $ = (id) => document.getElementById(id), st = $("rlStatus");
  const esc = (s) => { const d = document.createElement("div"); d.textContent = String(s ?? ""); return d.innerHTML; };
  const num = (v) => (String(v).trim() === "" || isNaN(Number(v)) ? null : Number(v));
  async function load() {
    const { data, error } = await supabaseClient.from("raster_layers").select("id,name,description,url,is_active,created_at").order("created_at", { ascending: false });
    if (error) { list.innerHTML = `<div class="t2">Couldn't load layers: ${esc(error.message)}. Run supabase/raster-layers.sql in the Supabase SQL Editor.</div>`; return; }
    list.innerHTML = (data || []).map((r) => `<div style="padding:11px 12px;border-radius:12px;background:var(--panel2,#121a22)">
      <div style="display:flex;justify-content:space-between;gap:10px;align-items:center"><b style="font-size:13.5px">${esc(r.name)}</b>
        <label style="display:flex;gap:6px;align-items:center;font-size:12px;font-weight:700;color:${r.is_active ? "#22c55e" : "#f87171"}">${r.is_active ? "ON" : "OFF"}<input type="checkbox" data-a="on" data-id="${esc(r.id)}" ${r.is_active ? "checked" : ""} style="width:20px;height:20px;accent-color:#14b8a6"></label></div>
      <div class="t2" style="word-break:break-all;margin-top:4px">${esc(r.url)}</div>
      <button type="button" data-a="del" data-id="${esc(r.id)}" style="margin-top:8px;border:0;background:transparent;color:#f87171;font-weight:700;cursor:pointer;padding:0">🗑️ Remove</button></div>`).join("") || `<div class="t2">No layers yet.</div>`;
  }
  $("rlAdd").addEventListener("click", async () => {
    const name = $("rlName").value.trim(), url = $("rlUrl").value.trim();
    if (!name) return $("rlName").focus();
    if (!/^https:\/\/.+\.tiff?(\?.*)?$/i.test(url)) { st.textContent = "The link must start with https:// and end with .tif"; return; }
    $("rlAdd").disabled = true; st.textContent = "Saving…";
    const { error } = await supabaseClient.from("raster_layers").insert({ name, description: $("rlDesc").value.trim() || null, url, vmin: num($("rlMin").value), vmax: num($("rlMax").value), is_active: true });
    $("rlAdd").disabled = false;
    if (error) { st.textContent = "Failed: " + error.message; return; }
    ["rlName", "rlDesc", "rlUrl", "rlMin", "rlMax"].forEach((i) => ($(i).value = ""));
    st.textContent = "Layer added and ON — open Map Explorer → 🗺️ Layers to see it."; load();
  });
  list.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-a=del]"); if (!b) return;
    if (!confirm("Remove this layer from Map Explorer? (The file on R2 is not deleted.)")) return;
    const { error } = await supabaseClient.from("raster_layers").delete().eq("id", b.dataset.id);
    st.textContent = error ? "Failed: " + error.message : "Removed."; load();
  });
  list.addEventListener("change", async (e) => {
    const c = e.target.closest("[data-a=on]"); if (!c) return;
    const { error } = await supabaseClient.from("raster_layers").update({ is_active: c.checked }).eq("id", c.dataset.id);
    st.textContent = error ? "Failed: " + error.message : c.checked ? "Layer ON" : "Layer OFF"; load();
  });
  /* ---------- upload from device straight to R2 (via signed link from Edge Function "smooth-action") ---------- */
  const R2_PUBLIC = "https://pub-a4ca744d9c1a4946ae2d0db1be99a031.r2.dev";
  const fileIn = $("rasterFile"), upBtn = $("uploadRasterBtn"), upSt = $("uploadStatus"), bar = $("rlBar"), barIn = $("rlBarIn");
  const sz = (b) => (b > 1e9 ? (b / 1e9).toFixed(2) + " GB" : (b / 1e6).toFixed(1) + " MB");
  $("rlPick").onclick = () => fileIn.click();
  fileIn.onchange = () => {
    const f = fileIn.files[0]; upSt.textContent = ""; bar.style.display = "none"; barIn.style.width = "0";
    if (!f) { upBtn.style.display = "none"; $("rlPickTxt").textContent = "Upload a GeoTIFF from your device"; return; }
    if (!/\.(tif|tiff)$/i.test(f.name)) { upSt.textContent = "Only GeoTIFF files (.tif / .tiff)."; fileIn.value = ""; upBtn.style.display = "none"; return; }
    $("rlPickTxt").textContent = f.name + " · " + sz(f.size); upBtn.style.display = "block";
    if (!$("rlName").value.trim()) $("rlName").value = f.name.replace(/\.(tif|tiff)$/i, "").replace(/[_-]+/g, " ");
  };
  function putWithProgress(url, file, type) {
    return new Promise((res, rej) => {
      const x = new XMLHttpRequest(); x.open("PUT", url); x.setRequestHeader("Content-Type", type);
      x.upload.onprogress = (e) => { if (e.lengthComputable) { const p = Math.round((e.loaded / e.total) * 100); barIn.style.width = p + "%"; upSt.textContent = "Uploading… " + p + "% (" + sz(e.loaded) + " of " + sz(e.total) + ")"; } };
      x.onload = () => (x.status >= 200 && x.status < 300 ? res() : rej(new Error("R2 upload failed (" + x.status + ")")));
      x.onerror = () => rej(new Error("Upload blocked — check the R2 bucket CORS allows PUT from this site."));
      x.send(file);
    });
  }
  upBtn.addEventListener("click", async () => {
    const file = fileIn.files[0]; if (!file) return;
    upBtn.disabled = true; bar.style.display = "block"; barIn.style.width = "0"; upSt.textContent = "Preparing upload…";
    try {
      const { data: { session } } = await supabaseClient.auth.getSession();
      if (!session) throw new Error("Please log in again.");
      const type = file.type || "image/tiff";
      const { data, error } = await supabaseClient.functions.invoke("smooth-action", { body: { fileName: file.name, contentType: type }, headers: { Authorization: "Bearer " + session.access_token } });
      if (error) throw error;
      if (!data || !data.success || !data.uploadUrl) throw new Error((data && data.error) || "Could not get an upload link.");
      await putWithProgress(data.uploadUrl, file, type);
      const url = data.publicUrl || (R2_PUBLIC + "/" + String(data.objectKey).split("/").map(encodeURIComponent).join("/"));
      upSt.textContent = "Uploaded ✓ Publishing the layer…";
      const { error: e2 } = await supabaseClient.from("raster_layers").insert({ name: $("rlName").value.trim() || file.name, description: $("rlDesc").value.trim() || null, url, vmin: num($("rlMin").value), vmax: num($("rlMax").value), is_active: true });
      if (e2) throw new Error("Uploaded, but could not register the layer: " + e2.message + " — link: " + url);
      upSt.textContent = "✅ Done — the layer is ON. Open Map Explorer → 🗺️ Layers.";
      ["rlName", "rlDesc", "rlMin", "rlMax"].forEach((i) => ($(i).value = "")); fileIn.value = ""; upBtn.style.display = "none"; $("rlPickTxt").textContent = "Upload another GeoTIFF"; load();
    } catch (e) { upSt.textContent = "❌ " + (e.message || e); }
    upBtn.disabled = false;
  });
  const t = setInterval(() => { if (window.supabaseClient) { clearInterval(t); load(); } }, 200);
})();
