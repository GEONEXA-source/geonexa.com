// Admin-only moderation of the Engineers Group (needs supabase/chat-moderation.sql)
(function () {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => { const d = document.createElement("div"); d.textContent = String(s ?? ""); return d.innerHTML; };
  let rows = [], timer = null;
  const fmt = (i) => new Date(i).toLocaleString([], { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

  async function load() {
    const { data, error } = await supabaseClient.rpc("admin_list_group_messages", { p_limit: 300 });
    if (error) { $("list").innerHTML = `<div class="empty">${/admin_list_group_messages|schema cache/i.test(error.message) ? "Moderation isn't switched on yet. Run supabase/chat-moderation.sql in the Supabase SQL Editor." : esc(error.message)}</div>`; return; }
    rows = data || []; render();
  }
  function render() {
    const q = $("q").value.trim().toLowerCase();
    const r = rows.filter((m) => !q || (String(m.message) + " " + String(m.sender_name)).toLowerCase().includes(q));
    $("list").innerHTML = r.length ? r.map((m) => `<div class="msg ${m.is_announcement ? "ann" : ""}" data-id="${esc(m.id)}">
      <div><b>${m.is_announcement ? "📢 " : ""}${esc(m.sender_name || "Engineer")}</b><small>${esc(fmt(m.created_at))}</small><div class="txt">${esc(m.message)}</div></div>
      <div class="acts"><button class="btn" data-a="pin">${m.is_announcement ? "Unpin" : "📢 Pin"}</button><button class="btn bad" data-a="del">🗑️</button></div></div>`).join("") : `<div class="empty">No messages.</div>`;
  }
  $("list").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-a]"); if (!b) return;
    const id = b.closest(".msg").dataset.id, m = rows.find((x) => String(x.id) === id);
    b.disabled = true;
    try {
      if (b.dataset.a === "del") { if (!confirm("Delete this message for everyone?")) { b.disabled = false; return; } const { error } = await supabaseClient.rpc("admin_delete_group_message", { p_id: id }); if (error) throw error; }
      else { const { error } = await supabaseClient.rpc("admin_set_group_announcement", { p_id: id, p_on: !m.is_announcement }); if (error) throw error; }
      await load();
    } catch (err) { alert(err.message || err); b.disabled = false; }
  });
  $("annBtn").addEventListener("click", async () => {
    const t = $("annText").value.trim(); if (t.length < 2) return $("annText").focus();
    $("annBtn").disabled = true;
    const { error } = await supabaseClient.rpc("admin_post_group_announcement", { p_text: t });
    $("annBtn").disabled = false;
    if (error) return alert(error.message);
    $("annText").value = ""; load();
  });
  $("q").addEventListener("input", render);
  (async function init() {
    const { data } = await supabaseClient.auth.getSession();
    if (!data.session) { location.href = "login.html"; return; }
    const { data: p } = await supabaseClient.from("profiles").select("role, user_type").eq("id", data.session.user.id).single();
    const role = String((p && (p.role || p.user_type)) || "").toLowerCase();
    if (role !== "admin") { $("blocked").style.display = "block"; setTimeout(() => (location.href = "dashboard.html"), 1500); return; }
    $("main").style.display = "block"; load(); timer = setInterval(load, 10000);
  })();
})();
