// GeoNEXA — Report and Block tools shared by the community, marketplace, engineers, messages and settings pages. Needs supabase/reports.sql.
(function () {
  "use strict";
  var REASONS = [["spam", "Spam or advertising"], ["scam", "Scam or fraud"], ["inappropriate", "Inappropriate or offensive"], ["wrong_info", "False or misleading information"], ["harassment", "Harassment or abuse"], ["other", "Something else"]];
  var cache = null;
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function sb() { return window.supabaseClient; }
  function css() {
    if (document.getElementById("gxRepCss")) return;
    var s = document.createElement("style"); s.id = "gxRepCss";
    s.textContent = ".gxr-bg{position:fixed;inset:0;background:rgba(0,0,0,.65);z-index:100000;display:flex;align-items:flex-end;justify-content:center;padding:0}.gxr-box{width:min(460px,100%);max-height:92vh;overflow:auto;background:#111923;color:#e8eef3;border:1px solid #1e2a37;border-radius:18px 18px 0 0;padding:18px;font:14px/1.5 -apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif}@media(min-width:600px){.gxr-bg{align-items:center}.gxr-box{border-radius:18px}}.gxr-box h3{margin:0 0 4px;font-size:17px}.gxr-box p{margin:0 0 12px;color:#8391a0;font-size:12.5px}.gxr-opt{display:flex;gap:10px;align-items:center;padding:10px 12px;border:1px solid #1e2a37;border-radius:10px;margin-bottom:6px;cursor:pointer}.gxr-opt input{accent-color:#14b8a6}.gxr-opt.on{border-color:#14b8a6;background:rgba(20,184,166,.1)}.gxr-box textarea{width:100%;box-sizing:border-box;margin-top:8px;padding:10px 12px;border-radius:10px;border:1px solid #1e2a37;background:#0d151f;color:inherit;font:inherit;resize:vertical;min-height:70px}.gxr-row{display:flex;gap:8px;margin-top:12px}.gxr-row button{flex:1;padding:12px;border-radius:10px;border:1px solid #1e2a37;background:#0d151f;color:inherit;font:inherit;font-weight:700;cursor:pointer}.gxr-row .go{background:#14b8a6;border-color:#14b8a6;color:#04231d}.gxr-row button:disabled{opacity:.6}.gxr-msg{font-size:12.5px;margin-top:8px;min-height:18px}.gxr-toast{position:fixed;left:50%;bottom:90px;transform:translateX(-50%);background:#0d151f;color:#e8eef3;border:1px solid #14b8a6;padding:11px 16px;border-radius:12px;z-index:100001;font:13.5px/1.4 -apple-system,sans-serif;max-width:90vw}.gxr-row{display:flex;gap:8px;margin-top:12px;padding-top:12px;border-top:1px solid rgba(255,255,255,.07)}.gxr-link{display:inline-flex;align-items:center;gap:6px;background:rgba(255,255,255,.04) !important;border:1px solid rgba(255,255,255,.12) !important;color:#aab7c4 !important;font:inherit;font-size:12.5px !important;font-weight:600;cursor:pointer;padding:7px 13px !important;border-radius:999px !important;text-decoration:none !important;line-height:1;transition:background .2s,border-color .2s,color .2s,transform .15s}.gxr-link svg{width:14px;height:14px;flex:none}.gxr-link:hover{background:rgba(255,193,69,.12) !important;border-color:rgba(255,193,69,.5) !important;color:#ffd27a !important}.gxr-link.gxr-block:hover{background:rgba(255,107,107,.12) !important;border-color:rgba(255,107,107,.55) !important;color:#ff8f8f !important}.gxr-link:active{transform:scale(.96)}";
    document.head.appendChild(s);
  }
  if (document.head) css(); else document.addEventListener("DOMContentLoaded", css);
  function toast(t) { css(); var d = document.createElement("div"); d.className = "gxr-toast"; d.textContent = t; document.body.appendChild(d); setTimeout(function () { d.remove(); }, 3200); }
  function friendly(e) { var m = (e && e.message) || "Something went wrong."; return /function|exist|schema/i.test(m) && /report_content|block_user|my_blocks/.test(m) ? "Reporting is not switched on yet. Please try again later." : m; }

  function open(o) {
    css();
    var bg = document.createElement("div"); bg.className = "gxr-bg";
    bg.innerHTML = "<div class='gxr-box' role='dialog' aria-modal='true'><h3>Report " + esc(o.label || "this") + "</h3><p>Tell us what is wrong. The GeoNEXA team reviews every report. The person is not told who reported.</p>" +
      REASONS.map(function (r, i) { return "<label class='gxr-opt'><input type='radio' name='gxrReason' value='" + r[0] + "'" + (i === 0 ? " checked" : "") + "> " + r[1] + "</label>"; }).join("") +
      "<textarea maxlength='500' placeholder='Add a note (optional)'></textarea><div class='gxr-msg' id='gxrMsg'></div><div class='gxr-row'><button type='button' data-x='cancel'>Cancel</button><button type='button' class='go' data-x='send'>Send report</button></div></div>";
    document.body.appendChild(bg);
    function sync() { bg.querySelectorAll(".gxr-opt").forEach(function (l) { l.classList.toggle("on", l.querySelector("input").checked); }); }
    sync(); bg.addEventListener("change", sync);
    bg.addEventListener("click", async function (e) {
      if (e.target === bg || (e.target.dataset && e.target.dataset.x === "cancel")) { bg.remove(); return; }
      if (!(e.target.dataset && e.target.dataset.x === "send")) return;
      var btn = e.target, msg = bg.querySelector("#gxrMsg"); btn.disabled = true; btn.textContent = "Sending…";
      var r = await sb().rpc("report_content", { p_type: o.type, p_id: String(o.id), p_reason: bg.querySelector("input[name=gxrReason]:checked").value, p_details: bg.querySelector("textarea").value.trim() || null });
      if (r.error) { msg.style.color = "#ff6b78"; msg.textContent = friendly(r.error); btn.disabled = false; btn.textContent = "Send report"; return; }
      bg.remove(); toast("Thank you. We will review your report.");
    });
  }

  async function blockedIds(force) {
    if (cache && !force) return cache;
    cache = new Set();
    try { var r = await sb().rpc("my_blocks"); (r.data || []).forEach(function (b) { cache.add(b.user_id); }); } catch (_) {}
    return cache;
  }
  async function block(userId, name, done) {
    if (!confirm("Block " + (name || "this person") + "? You will no longer see their community posts, and they cannot message you. You can unblock them in Settings.")) return;
    var r = await sb().rpc("block_user", { p_user: userId });
    if (r.error) { toast(friendly(r.error)); return; }
    cache = null; toast((name || "Person") + " is blocked."); if (done) done();
  }

  // Settings page: list of blocked people with Unblock
  async function renderBlockedList() {
    var box = document.getElementById("blockedList"); if (!box) return;
    var n = 0; while (!sb() && n++ < 60) await new Promise(function (r) { setTimeout(r, 100); });
    if (!sb()) return;
    var r = await sb().rpc("my_blocks"); if (r.error) { box.textContent = friendly(r.error); return; }
    var a = r.data || [];
    box.innerHTML = a.length ? a.map(function (b) { return "<div style='display:flex;justify-content:space-between;align-items:center;gap:10px;padding:10px 0;border-bottom:1px solid rgba(127,127,127,.2)'><span>" + esc(b.name) + "</span><button type='button' class='gxr-link' data-unblock='" + esc(b.user_id) + "'>Unblock</button></div>"; }).join("") : "<span style='opacity:.7'>You have not blocked anyone.</span>";
  }
  document.addEventListener("click", async function (e) {
    var t = e.target; if (!t || !t.dataset || !t.dataset.unblock) return;
    t.disabled = true; var r = await sb().rpc("unblock_user", { p_user: t.dataset.unblock }); cache = null;
    if (r.error) { toast(friendly(r.error)); t.disabled = false; return; } renderBlockedList();
  });
  window.addEventListener("load", renderBlockedList);

  window.GXReport = { open: open, block: block, blockedIds: blockedIds, toast: toast };
})();
