// Admin: every function of the site in one list. ON = everyone sees it. OFF = hidden from users;
// admins and the test accounts you pick can still open it to check that it works.
// Needs supabase/community-and-features.sql and supabase/feature-control.sql. The list comes from features.js (GX_REGISTRY).
(function () {
  const list = document.getElementById("featList"), st = document.getElementById("featStatus");
  if (!list) return;
  const esc = (s) => { const d = document.createElement("div"); d.textContent = String(s ?? ""); return d.innerHTML; };
  const REG = window.GX_REGISTRY || [];
  let rows = [], testers = {}, open = null, q = "", timer = null, synced = false;
  const sb = () => window.supabaseClient;
  const say = (t, bad) => { st.textContent = t; st.style.color = bad ? "#f87171" : ""; };

  async function sync(dbRows) {
    const have = new Set(dbRows.map((r) => r.key));
    const missing = REG.filter((f) => !have.has(f.key)).map((f) => ({ key: f.key, label: f.label, group: f.group, on: !!f.on }));
    if (!missing.length) return false;
    const r = await sb().rpc("admin_register_features", { p: missing });
    return !r.error;
  }
  async function load() {
    let r = await sb().from("feature_flags").select("key,label,enabled,description,group_name,updated_at").order("label");
    if (r.error && /group_name|description/.test(r.error.message)) r = await sb().from("feature_flags").select("key,label,enabled").order("label");
    if (r.error) { list.innerHTML = `<div class="t2">Switches aren't on yet. Run supabase/community-and-features.sql in the Supabase SQL Editor.</div>`; return; }
    if (!synced) { synced = true; if (await sync(r.data || [])) return load(); }
    rows = r.data || [];
    const t = await sb().from("feature_testers").select("feature_key");
    testers = {}; (t.data || []).forEach((x) => { testers[x.feature_key] = (testers[x.feature_key] || 0) + 1; });
    if (t.error) say("Test accounts need supabase/feature-control.sql — run it in the SQL Editor.", true);
    draw();
  }
  const regOf = (k) => REG.find((f) => f.key === k);
  function draw() {
    const vis = rows.filter((r) => !/_hidden$/.test(r.key)), on = vis.filter((r) => r.enabled).length, off = vis.length - on;
    const m = q.trim().toLowerCase();
    const shown = rows.filter((r) => !/_hidden$/.test(r.key)).filter((r) => !m || (r.label + " " + (r.group_name || (regOf(r.key) || {}).group || "")).toLowerCase().includes(m));
    const groups = {};
    shown.forEach((r) => { const g = r.group_name || (regOf(r.key) || {}).group || "Other"; (groups[g] = groups[g] || []).push(r); });
    let h = `<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:4px">
      <span style="font-size:12.5px;font-weight:700;color:#22c55e">${on} ON for everyone</span>
      <span style="font-size:12.5px;font-weight:700;color:#f59e0b">${off} hidden from users</span>
      <input id="featQ" type="search" placeholder="Find a function…" value="${esc(q)}" style="margin-left:auto;min-width:160px;padding:8px 12px;border-radius:10px;border:1px solid #1d2a38;background:#0b121a;color:inherit;font:inherit;font-size:13px"></div>
      <div class="t2" style="margin-bottom:6px">OFF = users can't see it. You always can, and so can the test accounts you choose. New functions start OFF.</div>`;
    Object.keys(groups).sort().forEach((g) => {
      h += `<div style="font-size:11.5px;font-weight:800;color:#8b99a6;margin:10px 2px 2px;letter-spacing:.3px">${esc(g)}</div>`;
      groups[g].forEach((f) => {
        const reg = regOf(f.key), page = reg && reg.pages && reg.pages[0], n = testers[f.key] || 0, soon = /coming soon/i.test(f.label);
        const three = f.key === "qs" || f.key === "boq", hide = three && (rows.find((x) => x.key === f.key + "_hidden") || {}).enabled;
        const chip = f.enabled ? `<span style="color:#22c55e">ON</span>` : `<span style="color:#f59e0b">${three ? (hide ? "HIDDEN" : "COMING SOON (locked in menu)") : "HIDDEN"}${n ? " · " + n + " testing" : ""}</span>`;
        h += `<div style="border-radius:12px;background:var(--panel2,#121a22);padding:10px 12px">
          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
            <div style="flex:1;min-width:150px"><div style="font-weight:700;font-size:13.5px">${esc(f.label)}</div><div style="font-size:11.5px;font-weight:700;margin-top:2px">${chip}</div></div>
            ${page ? `<a href="${esc(page)}" target="_blank" rel="noopener" style="font-size:12px;font-weight:700;color:#14b8a6">Open ↗</a>` : ""}
            ${f.key === "qs" || f.key === "boq" ? "" : `<button type="button" data-t="${esc(f.key)}" style="border:1px solid #1d2a38;background:#0b121a;color:inherit;border-radius:9px;padding:6px 10px;font:inherit;font-size:12px;font-weight:700;cursor:pointer">Test accounts${n ? " (" + n + ")" : ""}</button>`}
            ${three ? `<select data-mode="${esc(f.key)}" style="border:1px solid #1d2a38;background:#0b121a;color:inherit;border-radius:9px;padding:7px 8px;font:inherit;font-size:12.5px;font-weight:700"><option value="on"${f.enabled ? " selected" : ""}>ON for everyone</option><option value="soon"${!f.enabled && !hide ? " selected" : ""}>Coming soon (locked)</option><option value="hide"${!f.enabled && hide ? " selected" : ""}>Hidden</option></select>` : `<label style="display:flex;align-items:center;gap:6px;cursor:pointer"><input type="checkbox" data-k="${esc(f.key)}" ${f.enabled ? "checked" : ""} style="width:22px;height:22px;accent-color:#14b8a6"></label>`}
          </div>
          ${open === f.key ? `<div data-pane="${esc(f.key)}" style="margin-top:10px;border-top:1px solid #1d2a38;padding-top:10px">
            <div class="t2" style="margin-bottom:6px">${f.enabled ? "This function is ON for everyone. Test accounts matter only while it is hidden." : "Only these accounts (and admins) can open it while it is hidden."}</div>
            <div data-cur="${esc(f.key)}" class="t2">Loading…</div>
            <input data-find="${esc(f.key)}" type="search" placeholder="Find an account by name or email…" style="width:100%;margin-top:8px;padding:9px 12px;border-radius:10px;border:1px solid #1d2a38;background:#0b121a;color:inherit;font:inherit;font-size:13px">
            <div data-res="${esc(f.key)}" style="display:grid;gap:6px;margin-top:6px"></div></div>` : ""}
        </div>`;
      });
    });
    list.innerHTML = h || `<div class="t2">No functions found.</div>`;
    if (open) loadTesters(open);
    const qi = document.getElementById("featQ"); if (qi && document.activeElement !== qi && q) { qi.focus(); qi.setSelectionRange(q.length, q.length); }
  }
  async function loadTesters(key) {
    const box = list.querySelector(`[data-cur="${CSS.escape(key)}"]`); if (!box) return;
    const r = await sb().rpc("admin_feature_testers", { p_key: key });
    if (r.error) { box.textContent = "Run supabase/feature-control.sql first."; return; }
    const a = r.data || [];
    box.innerHTML = a.length ? a.map((u) => `<div style="display:flex;align-items:center;gap:8px;padding:6px 0"><span style="flex:1;font-size:13px"><b>${esc(u.name)}</b> <span style="opacity:.6">${esc(u.email || "")}</span></span><button type="button" data-rm="${esc(key)}" data-u="${esc(u.id)}" style="border:0;background:#3b1414;color:#f87171;border-radius:8px;padding:4px 10px;font-weight:700;cursor:pointer">Remove</button></div>`).join("") : "No test accounts yet.";
  }

  list.addEventListener("input", (e) => {
    if (e.target.id === "featQ") { q = e.target.value; clearTimeout(timer); timer = setTimeout(draw, 150); return; }
    const k = e.target.dataset && e.target.dataset.find; if (!k) return;
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const res = list.querySelector(`[data-res="${CSS.escape(k)}"]`); if (!res) return;
      const v = e.target.value.trim(); if (v.length < 2) { res.innerHTML = ""; return; }
      const r = await sb().rpc("admin_find_users", { p_q: v });
      const a = r.data || [];
      res.innerHTML = r.error ? `<div class="t2">${esc(r.error.message)}</div>` : a.length ? a.map((u) => `<button type="button" data-add="${esc(k)}" data-u="${esc(u.id)}" style="text-align:left;border:1px solid #1d2a38;background:#0b121a;color:inherit;border-radius:9px;padding:8px 10px;font:inherit;font-size:13px;cursor:pointer">+ <b>${esc(u.name)}</b> <span style="opacity:.6">${esc(u.email || "")}</span></button>`).join("") : `<div class="t2">Nobody found.</div>`;
    }, 300);
  });
  list.addEventListener("click", async (e) => {
    const t = e.target.closest("[data-t]"), add = e.target.closest("[data-add]"), rm = e.target.closest("[data-rm]");
    if (t) { open = open === t.dataset.t ? null : t.dataset.t; draw(); return; }
    if (add || rm) {
      const b = add || rm, key = b.dataset.add || b.dataset.rm; b.disabled = true;
      const r = await sb().rpc("admin_set_tester", { p_key: key, p_user: b.dataset.u, p_on: !!add });
      say(r.error ? "Failed: " + r.error.message : add ? "Account added — it can now open this function while it is hidden" : "Account removed", !!r.error);
      await load(); return;
    }
  });
  list.addEventListener("change", async (e) => {
    const md = e.target.closest("[data-mode]");
    if (md) { // QS Tracker / BOQ: ON, coming soon (locked in the menu) or hidden completely
      const k = md.dataset.mode, v = md.value; md.disabled = true; say("Saving…");
      const r1 = await sb().rpc("admin_set_feature", { p_key: k, p_enabled: v === "on" });
      const r2 = await sb().rpc("admin_set_feature", { p_key: k + "_hidden", p_enabled: v === "hide" });
      try { sessionStorage.removeItem("gx_flags"); } catch (_) {}
      const err = r1.error || r2.error;
      say(err ? "Failed: " + err.message : v === "on" ? "Switched ON — everyone can see it" : v === "soon" ? "Coming soon — users see it locked in the menu" : "Hidden — users do not see it at all. You still can", !!err);
      await load(); return;
    }
    const c = e.target.closest("[data-k]"); if (!c) return;
    c.disabled = true; say("Saving…");
    const { error } = await sb().rpc("admin_set_feature", { p_key: c.dataset.k, p_enabled: c.checked });
    try { sessionStorage.removeItem("gx_flags"); } catch (_) {}
    if (error && /admins only/i.test(error.message)) { const w = await sb().rpc("gx_whoami"); say("Admins only — the database sees your account as: " + JSON.stringify(w.data || "unknown"), true); }
    else say(error ? "Failed: " + error.message : (c.checked ? "Switched ON — everyone can see it" : "Switched OFF — hidden from users. You and your test accounts can still open it"), !!error);
    await load();
  });
  const t0 = setInterval(() => { if (window.supabaseClient) { clearInterval(t0); load(); } }, 200);
})();
