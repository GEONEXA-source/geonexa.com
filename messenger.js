// GeoNEXA AI — Messenger (shared by engineer-panel.html and messages.html)
// Needs config.js first (supabaseClient). Mount into <div id="messengerRoot">.
//  • Engineers: an "Engineers Group" room (cadastral.engineer_messages) + private chats + client chats
//  • Clients:   private chats with engineers (public.direct_messages)
(function () {
  const root = document.getElementById("messengerRoot");
  if (!root) return;

  const GROUP = "group";
  let me = null, mode = "client", convs = [], active = null, msgs = [];
  const seen = new Set(); let groupChan = null, dmChan = null, engineersCache = null;

  const esc = (s) => { const d = document.createElement("div"); d.textContent = String(s ?? ""); return d.innerHTML; };
  const $ = (id) => document.getElementById(id);
  const colors = ["#fca5a5", "#fcd34d", "#86efac", "#7dd3fc", "#c4b5fd", "#f9a8d4", "#fdba74"];
  const colorOf = (k) => { let h = 0; String(k).split("").forEach((c) => (h = (h * 31 + c.charCodeAt(0)) | 0)); return colors[Math.abs(h) % colors.length]; };
  function avatar(name, url, cls) {
    const i = (String(name || "?").trim()[0] || "?").toUpperCase();
    return `<span class="m-av ${cls || ""}" style="${url ? "" : "background:" + colorOf(name)}">${url ? `<img src="${esc(url)}" alt="">` : esc(i)}</span>`;
  }
  const fmtTime = (iso) => new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  function fmtDay(iso) {
    const d = new Date(iso), t = new Date(), y = new Date(Date.now() - 864e5);
    if (d.toDateString() === t.toDateString()) return "Today";
    if (d.toDateString() === y.toDateString()) return "Yesterday";
    return d.toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" });
  }
  const roleLabel = (g) => ({ engineer: "Engineer", notary: "Notary", admin: "Admin" }[g] || "Client");

  /* ---------- layout ---------- */
  root.innerHTML = `
    <div class="m-app" id="mApp">
      <aside class="m-list">
        <div class="m-search"><input id="mSearch" type="search" placeholder="Search chats…" autocomplete="off"><button class="m-new" id="mNew" type="button" title="New chat" aria-label="New chat">＋</button></div>
        <div class="m-convs" id="mConvs"><div class="m-empty-list">Loading…</div></div>
      </aside>
      <section class="m-chat">
        <header class="m-head" id="mHead" hidden><button class="m-back" id="mBack" type="button" aria-label="Back">←</button><span id="mHeadAv"></span><div><b id="mTitle"></b><small id="mSub"></small></div></header>
        <div class="m-msgs" id="mMsgs"><div class="m-blank"><span class="big">💬</span>Select a chat to start messaging.</div></div>
        <form class="m-form" id="mForm" hidden><textarea id="mInput" rows="1" placeholder="Type your message…" aria-label="Message"></textarea><button class="m-send" id="mSend" type="submit" aria-label="Send">➤</button></form>
      </section>
      <div class="m-modal" id="mModal"><div class="m-dialog"><h4><span id="mModalTitle">Start a chat</span><button type="button" id="mModalClose" aria-label="Close">✕</button></h4><input id="mPeopleSearch" type="search" placeholder="Search by name…" autocomplete="off"><div class="m-people" id="mPeople"></div></div></div>
    </div>`;

  /* ---------- data ---------- */
  async function loadConversations() {
    const { data, error } = await supabaseClient.rpc("my_conversations");
    if (error) {
      console.warn("my_conversations:", error.message);
      convs = [];
      if (/my_conversations|schema cache|could not find/i.test(error.message || "")) {
        $("mConvs").dataset.setup = "1";
      }
    } else convs = data || [];
    renderList();
  }

  function renderList() {
    const q = $("mSearch").value.trim().toLowerCase();
    const el = $("mConvs");
    const rows = convs.filter((c) => !q || String(c.full_name || "").toLowerCase().includes(q));
    let html = "";
    if (mode === "engineer" && (!q || "engineers group".includes(q))) {
      html += `<div class="m-sec">Group</div>
        <button class="m-conv ${active === GROUP ? "active" : ""}" data-k="${GROUP}" type="button">${avatar("G", null, "group").replace(">G<", ">👷<")}<div class="m-meta"><div class="m-name">Engineers Group</div><div class="m-prev">Everyone on the engineer team</div></div></button>`;
    }
    const eng = rows.filter((c) => c.role_group === "engineer" || c.role_group === "admin");
    const cli = rows.filter((c) => !(c.role_group === "engineer" || c.role_group === "admin"));
    const item = (c) => `<button class="m-conv ${active === c.user_id ? "active" : ""}" data-k="${esc(c.user_id)}" type="button">${avatar(c.full_name, c.avatar_url)}<div class="m-meta"><div class="m-name">${esc(c.full_name || "User")}</div><div class="m-prev">${c.last_from_me ? "You: " : ""}${esc(c.last_message || "")}</div></div><div class="m-side"><span class="m-time">${c.last_at ? fmtTime(c.last_at) : ""}</span>${c.unread > 0 ? `<span class="m-badge">${c.unread}</span>` : ""}</div></button>`;
    if (mode === "engineer") {
      if (eng.length) html += `<div class="m-sec">Engineers</div>` + eng.map(item).join("");
      if (cli.length) html += `<div class="m-sec">Clients</div>` + cli.map(item).join("");
    } else if (rows.length) html += `<div class="m-sec">Engineers</div>` + rows.map(item).join("");
    if (!html || (mode === "engineer" && !eng.length && !cli.length && !q)) {
      const hint = el.dataset.setup ? "Messaging isn't switched on yet. Run supabase/direct-messages.sql in the Supabase SQL Editor." :
        mode === "engineer" ? "No private chats yet. Tap ＋ to message another engineer — clients appear here when they write to you." :
        "No chats yet. Tap ＋ to message an engineer.";
      html += `<div class="m-empty-list">${esc(hint)}</div>`;
    }
    el.innerHTML = html;
    el.querySelectorAll(".m-conv").forEach((b) => b.addEventListener("click", () => openChat(b.dataset.k)));
  }

  async function openChat(key, extra) {
    active = key; msgs = []; seen.clear();
    $("mApp").classList.add("chat-open");
    let title, sub, av;
    if (key === GROUP) { title = "Engineers Group"; sub = "All verified engineers"; av = avatar("G", null, "group").replace(">G<", ">👷<"); }
    else {
      const c = convs.find((x) => x.user_id === key) || extra || {};
      title = c.full_name || "User"; sub = roleLabel(c.role_group || (extra && "engineer")); av = avatar(title, c.avatar_url);
      active = key; if (!convs.find((x) => x.user_id === key) && extra) convs.unshift({ user_id: key, full_name: title, avatar_url: extra.avatar_url, role_group: "engineer", last_message: "", unread: 0 });
    }
    $("mHead").hidden = false; $("mForm").hidden = false;
    $("mTitle").textContent = title; $("mSub").textContent = sub; $("mHeadAv").innerHTML = av;
    $("mMsgs").innerHTML = `<div class="m-blank">Loading…</div>`;
    renderList();

    try {
      if (key === GROUP) {
        const { data, error } = await supabaseClient.schema("cadastral").from("engineer_messages").select("*").is("recipient_id", null).order("created_at", { ascending: true }).limit(200);
        if (error) throw error;
        msgs = (data || []).map((m) => ({ id: m.id, mine: m.sender_id === me.id, name: m.sender_name, avatar: m.sender_avatar_url, text: m.message, at: m.created_at, announce: m.is_announcement }));
      } else {
        const { data, error } = await supabaseClient.from("direct_messages").select("*")
          .or(`and(sender_id.eq.${me.id},recipient_id.eq.${key}),and(sender_id.eq.${key},recipient_id.eq.${me.id})`)
          .order("created_at", { ascending: true }).limit(300);
        if (error) throw error;
        msgs = (data || []).map((m) => ({ id: m.id, mine: m.sender_id === me.id, text: m.message, at: m.created_at }));
        supabaseClient.rpc("mark_conversation_read", { p_other: key }).then(() => { const c = convs.find((x) => x.user_id === key); if (c) { c.unread = 0; renderList(); } });
      }
    } catch (err) {
      console.error(err);
      $("mMsgs").innerHTML = `<div class="m-blank"><span class="big">⚠️</span>Couldn't load this chat.<br><small>${esc(err.message || "")}</small></div>`;
      return;
    }
    renderMessages();
    $("mInput").focus({ preventScroll: true });
  }

  function renderMessages() {
    const box = $("mMsgs");
    if (!msgs.length) { box.innerHTML = `<div class="m-blank"><span class="big">👋</span>No messages yet.<br>Say hello!</div>`; return; }
    let html = "", lastDay = "";
    msgs.forEach((m) => { seen.add(m.id); const d = fmtDay(m.at); if (d !== lastDay) { html += `<div class="m-day">${esc(d)}</div>`; lastDay = d; } html += bubble(m); });
    box.innerHTML = html; box.scrollTop = box.scrollHeight;
  }
  function bubble(m) {
    const group = active === GROUP;
    return `<div class="m-row ${m.mine ? "me" : "them"} ${m.announce ? "m-announce" : ""}" data-id="${esc(m.id)}">${!m.mine && group ? avatar(m.name, m.avatar) : ""}<div class="m-bubble">${!m.mine && group ? `<div class="m-from">${esc(m.name || "Engineer")}</div>` : ""}${m.announce ? "📢 " : ""}${esc(m.text)}<div class="m-ts">${fmtTime(m.at)}</div></div></div>`;
  }
  function appendMessage(m) {
    if (seen.has(m.id)) return; seen.add(m.id); msgs.push(m);
    const box = $("mMsgs"); if (box.querySelector(".m-blank")) box.innerHTML = "";
    const d = fmtDay(m.at); const days = box.querySelectorAll(".m-day"); if (!days.length || days[days.length - 1].textContent !== d) box.insertAdjacentHTML("beforeend", `<div class="m-day">${esc(d)}</div>`);
    box.insertAdjacentHTML("beforeend", bubble(m)); box.scrollTop = box.scrollHeight;
  }

  /* ---------- sending ---------- */
  $("mForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const input = $("mInput"), text = input.value.trim(); if (!text || !active) return;
    const btn = $("mSend"); btn.disabled = true; input.value = ""; input.style.height = "";
    try {
      if (active === GROUP) {
        const { data, error } = await supabaseClient.schema("cadastral").from("engineer_messages").insert({
          sender_id: me.id, sender_name: me.name, sender_avatar_url: me.avatar, recipient_id: null, message: text, is_announcement: false,
        }).select().single();
        if (error) throw error;
        appendMessage({ id: data.id, mine: true, name: me.name, avatar: me.avatar, text, at: data.created_at });
      } else {
        const { data, error } = await supabaseClient.from("direct_messages").insert({ sender_id: me.id, recipient_id: active, message: text }).select().single();
        if (error) throw error;
        appendMessage({ id: data.id, mine: true, text, at: data.created_at });
        const c = convs.find((x) => x.user_id === active); if (c) { c.last_message = text; c.last_from_me = true; c.last_at = data.created_at; convs.sort((a, b) => new Date(b.last_at || 0) - new Date(a.last_at || 0)); renderList(); }
      }
    } catch (err) {
      console.error("Send failed:", err); input.value = text;
      alert("Couldn't send: " + (err.message || err));
    } finally { btn.disabled = false; input.focus(); }
  });
  $("mInput").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $("mForm").requestSubmit(); } });
  $("mInput").addEventListener("input", (e) => { e.target.style.height = "auto"; e.target.style.height = Math.min(e.target.scrollHeight, 130) + "px"; });
  $("mSearch").addEventListener("input", renderList);
  $("mBack").addEventListener("click", () => { $("mApp").classList.remove("chat-open"); active = null; renderList(); });

  /* ---------- new chat ---------- */
  async function loadEngineers() {
    if (engineersCache) return engineersCache;
    const { data, error } = await supabaseClient.rpc("get_chat_engineers");
    if (error) { console.warn(error.message); return (engineersCache = []); }
    return (engineersCache = data || []);
  }
  async function showPeople() {
    const list = await loadEngineers(); const q = $("mPeopleSearch").value.trim().toLowerCase();
    const rows = list.filter((p) => !q || String(p.full_name || "").toLowerCase().includes(q));
    $("mPeople").innerHTML = rows.length ? rows.map((p) => `<button class="m-conv" data-id="${esc(p.id)}" type="button">${avatar(p.full_name, p.avatar_url)}<div class="m-meta"><div class="m-name">${esc(p.full_name || "Engineer")}</div><div class="m-prev">${esc([p.sector, p.district].filter(Boolean).join(", ") || "Engineer")}</div></div></button>`).join("") : `<div class="m-empty-list">${list.length ? "No match." : "No engineers available yet."}</div>`;
    $("mPeople").querySelectorAll(".m-conv").forEach((b) => b.addEventListener("click", () => { const p = list.find((x) => x.id === b.dataset.id); $("mModal").classList.remove("show"); openChat(p.id, p); }));
  }
  $("mNew").addEventListener("click", () => { $("mModalTitle").textContent = mode === "engineer" ? "Message an engineer" : "Message an engineer"; $("mPeopleSearch").value = ""; $("mModal").classList.add("show"); showPeople(); $("mPeopleSearch").focus(); });
  $("mModalClose").addEventListener("click", () => $("mModal").classList.remove("show"));
  $("mModal").addEventListener("click", (e) => { if (e.target.id === "mModal") $("mModal").classList.remove("show"); });
  $("mPeopleSearch").addEventListener("input", showPeople);

  /* ---------- live updates ---------- */
  function subscribe() {
    dmChan = supabaseClient.channel("dm-" + me.id).on("postgres_changes",
      { event: "INSERT", schema: "public", table: "direct_messages", filter: "recipient_id=eq." + me.id },
      async (p) => {
        const m = p.new;
        if (active === m.sender_id) { appendMessage({ id: m.id, mine: false, text: m.message, at: m.created_at }); supabaseClient.rpc("mark_conversation_read", { p_other: m.sender_id }); }
        await loadConversations();
      }).subscribe();
    if (mode === "engineer") {
      groupChan = supabaseClient.channel("engineer-room-messenger").on("postgres_changes",
        { event: "INSERT", schema: "cadastral", table: "engineer_messages" },
        (p) => { const m = p.new; if (m.recipient_id !== null || active !== GROUP) return;
          appendMessage({ id: m.id, mine: m.sender_id === me.id, name: m.sender_name, avatar: m.sender_avatar_url, text: m.message, at: m.created_at, announce: m.is_announcement }); }).subscribe();
    }
  }
  window.addEventListener("beforeunload", () => { [dmChan, groupChan].forEach((c) => c && supabaseClient.removeChannel(c)); });

  /* ---------- start ---------- */
  function addFs(){
    const app=root.querySelector(".m-app"); if(!app||app.querySelector(".m-fs"))return;
    const b=document.createElement("button"); b.className="m-fs"; b.type="button"; b.textContent="⛶"; b.title="Full screen";
    b.onclick=()=>{document.body.classList.toggle("m-full"); b.textContent=document.body.classList.contains("m-full")?"✕":"⛶";};
    app.appendChild(b);
  }
  async function init() {
    const { data } = await supabaseClient.auth.getSession();
    if (!data.session) { location.href = "login.html"; return; }
    const uid = data.session.user.id;
    const { data: p } = await supabaseClient.from("profiles").select("full_name, role, user_type, is_subscribed, subscription_expires_at, avatar_url").eq("id", uid).single();
    const role = String((p && (p.role || p.user_type)) || "").toLowerCase();
    const isEng = ["engineer", "surveyor"].includes(role), isAdmin = role === "admin";
    me = { id: uid, name: (p && p.full_name) || data.session.user.email || "User", avatar: (p && p.avatar_url) || null };
    mode = isEng || isAdmin ? "engineer" : "client";
    if (root.dataset.mode === "client" && isEng) { location.href = "engineer-panel.html#messages"; return; }
    const sub = !!(p && p.is_subscribed && (!p.subscription_expires_at || new Date(p.subscription_expires_at) > new Date()));
    if (isEng && !sub) { root.innerHTML = `<div class="m-app"><div class="m-chat" style="grid-column:1/-1"><div class="m-lock">🔒 Messaging is for subscribed engineers.<br><a class="btn-solid" style="margin-top:14px" href="subscription.html">View plans →</a></div></div></div>`; return; }
    subscribe();
    await loadConversations();
    addFs();
    const to = new URLSearchParams(location.search).get("to");
    if (to && to !== uid) { const list = await loadEngineers(); const person = list.find((x) => x.id === to); openChat(to, person || { full_name: "Engineer", role_group: "engineer" }); }
    else if (mode === "engineer") openChat(GROUP);
  }
  window.addEventListener("DOMContentLoaded", () => {}); init().catch((e) => { console.error(e); $("mConvs").innerHTML = `<div class="m-empty-list">Couldn't start messaging.</div>`; });
})();
