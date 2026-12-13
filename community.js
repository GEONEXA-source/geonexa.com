// GeoNEXA — public Community chat (needs supabase/community-and-features.sql)
(function () {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => { const d = document.createElement("div"); d.textContent = String(s ?? ""); return d.innerHTML; };
  const colors = ["#fca5a5", "#fcd34d", "#86efac", "#7dd3fc", "#c4b5fd", "#f9a8d4", "#fdba74"];
  const colorOf = (k) => { let h = 0; String(k).split("").forEach((c) => (h = (h * 31 + c.charCodeAt(0)) | 0)); return colors[Math.abs(h) % colors.length]; };
  const fmtTime = (i) => new Date(i).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  function fmtDay(iso) { const d = new Date(iso), t = new Date(), y = new Date(Date.now() - 864e5);
    return d.toDateString() === t.toDateString() ? "Today" : d.toDateString() === y.toDateString() ? "Yesterday" : d.toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" }); }
  let me = null, isAdmin = false, msgs = [];

  function bubble(m) {
    const mine = m.sender_id === me, nm = m.sender_name || "Member";
    const av = mine ? "" : `<span class="m-av" style="background:${colorOf(nm)}">${esc((nm.trim()[0] || "?").toUpperCase())}</span>`;
    const tools = !isAdmin && !mine ? `<span class="m-opt-c"><button data-a="rep" data-id="${esc(m.id)}">⚑ Report</button><button data-a="blk" data-id="${esc(m.id)}">🚫 Block</button></span>` : isAdmin ? `<span class="m-opt-c"><button data-a="pin" data-id="${esc(m.id)}">${m.is_announcement ? "Unpin" : "📢"}</button><button data-a="del" data-id="${esc(m.id)}">🗑️</button></span>` : "";
    return `<div class="m-row ${mine ? "me" : "them"} ${m.is_announcement ? "m-announce" : ""}">${av}<div class="m-bubble">${mine ? "" : `<div class="m-from">${esc(nm)}<span class="m-role">${esc(m.sender_role || "")}</span></div>`}${m.is_announcement ? "📢 " : ""}${esc(m.message)}<div class="m-ts">${fmtTime(m.created_at)}</div>${tools}</div></div>`;
  }
  function render() {
    const box = $("cMsgs"), stick = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
    if (!msgs.length) { box.innerHTML = `<div class="m-blank"><span class="big">👋</span>No messages yet.<br>Say hello to the community!</div>`; return; }
    let html = "", last = "";
    msgs.forEach((m) => { const d = fmtDay(m.created_at); if (d !== last) { html += `<div class="m-day">${esc(d)}</div>`; last = d; } html += bubble(m); });
    box.innerHTML = html; if (stick) box.scrollTop = box.scrollHeight;
  }
  async function load() {
    const { data, error } = await supabaseClient.from("community_messages").select("*").order("created_at", { ascending: false }).limit(200);
    if (error) { $("cMsgs").innerHTML = `<div class="m-blank"><span class="big">⚠️</span>${/community_messages|schema cache|relation/i.test(error.message) ? "Community isn't switched on yet.<br><small>Run supabase/community-and-features.sql in the Supabase SQL Editor.</small>" : esc(error.message)}</div>`; return false; }
    msgs = (data || []).reverse(); render(); return true;
  }
  $("cForm").addEventListener("submit", async (e) => {
    e.preventDefault(); const t = $("cInput").value.trim(); if (!t) return;
    const btn = e.target.querySelector("button"); btn.disabled = true; $("cInput").value = "";
    const { error } = await supabaseClient.from("community_messages").insert({ sender_id: me, message: t });
    btn.disabled = false; $("cInput").focus();
    if (error) { $("cInput").value = t; alert("Couldn't send: " + (/policy|permission/i.test(error.message) ? "chat is switched off right now." : error.message)); return; }
    load();
  });
  $("cInput").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $("cForm").requestSubmit(); } });
  $("cMsgs").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-a]"); if (!b) return; const m = msgs.find((x) => String(x.id) === b.dataset.id); if (!m) return;
    if (b.dataset.a === "rep") return window.GXReport && GXReport.open({ type: "post", id: m.id, label: "this post" });
    if (b.dataset.a === "blk") return window.GXReport && GXReport.block(m.sender_id, m.sender_name, load);
    if (b.dataset.a === "del") { if (!confirm("Delete this message for everyone?")) return; const { error } = await supabaseClient.from("community_messages").delete().eq("id", m.id); if (error) return alert(error.message); }
    else { const { error } = await supabaseClient.from("community_messages").update({ is_announcement: !m.is_announcement }).eq("id", m.id); if (error) return alert(error.message); }
    load();
  });
  (async function init() {
    const { data } = await supabaseClient.auth.getSession();
    if (!data.session) { location.href = "login.html"; return; }
    me = data.session.user.id;
    const { data: p } = await supabaseClient.from("profiles").select("role, user_type").eq("id", me).single();
    isAdmin = String((p && (p.role || p.user_type)) || "").toLowerCase() === "admin";
    if (isAdmin) $("cSub").textContent = "You are an admin — 📢 pins a gold announcement, 🗑️ deletes";
    if (!(await load())) return;
    supabaseClient.channel("community-room").on("postgres_changes", { event: "*", schema: "public", table: "community_messages" }, load).subscribe();
  })();
})();
