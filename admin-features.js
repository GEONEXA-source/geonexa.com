// Admin feature switches (needs supabase/community-and-features.sql)
(function () {
  const list = document.getElementById("featList"), st = document.getElementById("featStatus");
  if (!list) return;
  const esc = (s) => { const d = document.createElement("div"); d.textContent = String(s ?? ""); return d.innerHTML; };
  async function load() {
    const { data, error } = await supabaseClient.from("feature_flags").select("key,label,enabled").order("label");
    if (error) { list.innerHTML = `<div class="t2">Switches aren't on yet. Run supabase/community-and-features.sql in the Supabase SQL Editor.</div>`; return; }
    list.innerHTML = (data || []).map((f) => `<label style="display:flex;justify-content:space-between;align-items:center;gap:10px;padding:11px 12px;border-radius:12px;background:var(--panel2,#121a22);cursor:pointer">
      <span style="font-weight:600;font-size:13.5px">${esc(f.label)}</span>
      <span style="display:flex;align-items:center;gap:8px;font-size:12px;font-weight:700;color:${f.enabled ? "#22c55e" : "#f87171"}">${f.enabled ? "ON" : (/coming soon/i.test(f.label) ? "SOON" : "OFF")}
        <input type="checkbox" data-k="${esc(f.key)}" ${f.enabled ? "checked" : ""} style="width:20px;height:20px;accent-color:#14b8a6"></span></label>`).join("");
  }
  list.addEventListener("change", async (e) => {
    const c = e.target.closest("[data-k]"); if (!c) return;
    c.disabled = true; st.textContent = "Saving…";
    const { error } = await supabaseClient.rpc("admin_set_feature", { p_key: c.dataset.k, p_enabled: c.checked });
    try { sessionStorage.removeItem("gx_flags"); } catch (_) {}
    if (error && /admins only/i.test(error.message)) { const w = await supabaseClient.rpc("gx_whoami"); st.textContent = "Admins only — the database sees your account as: " + JSON.stringify(w.data || "unknown (run supabase/fix-admin-check.sql)"); await load(); return; }
    st.textContent = error ? "Failed: " + error.message : (c.checked ? "Switched ON" : "Switched OFF — users see a friendly notice, the rest of the site keeps working");
    await load();
  });
  const t = setInterval(() => { if (window.supabaseClient) { clearInterval(t); load(); } }, 200);
})();
