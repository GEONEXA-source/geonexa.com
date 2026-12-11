// GeoNEXA — Submit a Project: pay the fee, upload a PDF/DOCX, track approval. Admins review here too.
(function () {
  "use strict";
  var sb = null, st = null, isAdmin = false, filter = "pending", polling = null, MAX = 20 * 1024 * 1024;
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function money(n) { return Number(n || 0).toLocaleString("en-US") + " RWF"; }
  function when(iso) { try { return new Date(iso).toLocaleString([], { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }); } catch (_) { return iso || ""; } }
  function size(b) { return b > 1048576 ? (b / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(b / 1024)) + " KB"; }
  function msg(el, t, k) { el.textContent = t || ""; el.className = "msg" + (k ? " " + k : ""); }
  function open(m) { $(m).classList.add("open"); } function close(m) { $(m).classList.remove("open"); }
  var LABEL = { pending: "Waiting for approval", approved: "Approved", rejected: "Not approved" };
  function badge(s) { return "<span class='badge b-" + esc(s) + "'>" + esc(LABEL[s] || s) + "</span>"; }
  function setupNote(e) { return /function|does not exist|schema cache|relation/i.test(e || "") ? "Project submission is not set up yet — run project-submissions.sql in Supabase." : (e || "Something went wrong."); }

  // ---------- the person's side
  async function loadMine() {
    var r = await sb.rpc("project_my_state");
    if (r.error) { $("actionBox").innerHTML = ""; $("steps").innerHTML = ""; $("myList").innerHTML = "<div class='empty-state' style='color:#ff6b78'>" + esc(setupNote(r.error.message)) + "</div>"; return; }
    st = r.data || {}; drawSteps(); drawAction(); drawList();
  }
  function drawSteps() {
    var has = (st.credits || []).length > 0;
    $("steps").innerHTML =
      "<div class='" + (has ? "done" : "on") + "'><b>1. Pay " + esc(money(st.fee)) + "</b>Pay once for each project with MTN or Airtel.</div>" +
      "<div class='" + (has ? "on" : "") + "'><b>2. Send your project</b>Upload a PDF or Word (DOCX) file, up to 20 MB.</div>" +
      "<div><b>3. Wait for approval</b>The GeoNEXA team checks it. You get an email when it is approved.</div>";
  }
  function drawAction() {
    var box = $("actionBox");
    if (st.open === false) { box.innerHTML = "<div class='pbox'><h2>Not open yet</h2><p class='sub'>Project submission is not open yet. Please check back soon.</p></div>"; return; }
    if ((st.credits || []).length) {
      box.innerHTML = "<div class='pbox'><h2>Your fee is paid. Send your project.</h2><p class='sub'>Fill this in and upload your file. The team will review it.</p>" +
        "<div class='fld'><label for='fTitle'>Project title</label><input id='fTitle' maxlength='160'></div>" +
        "<div class='fld'><label for='fCat'>Type of project</label><select id='fCat'><option>Land survey</option><option>Mapping / GIS</option><option>Construction / QS</option><option>Land use and planning</option><option>Research</option><option>Other</option></select></div>" +
        "<div class='fld'><label for='fDesc'>Short description</label><textarea id='fDesc' maxlength='3000' placeholder='What is the project about?'></textarea></div>" +
        "<div class='fld'><label for='fFile'>File (PDF or DOCX, max 20 MB)</label><input id='fFile' type='file' accept='.pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document'></div>" +
        "<div class='msg' id='fMsg'></div><button class='btn-solid' id='fGo' type='button'>Send project</button></div>";
      $("fGo").onclick = submit;
    } else {
      box.innerHTML = "<div class='pbox'><h2>Submit a new project</h2><p class='sub'>The fee is " + esc(money(st.fee)) + " for each project. After you pay, you can upload your file straight away.</p>" +
        "<button class='btn-solid' id='payBtn' type='button'>Pay " + esc(money(st.fee)) + " to submit</button></div>";
      $("payBtn").onclick = function () { $("pSub").textContent = "You pay " + money(st.fee) + " once. Then you can upload your project."; msg($("pMsg"), ""); $("pGo").disabled = false; open("payM"); };
    }
  }
  function drawList() {
    var a = st.items || [];
    $("myList").innerHTML = a.length ? a.map(function (p) {
      return "<div class='pi'>" + badge(p.status) + "<h3>" + esc(p.title) + "</h3><div class='m'>" + esc(p.category || "") + (p.category ? " · " : "") + esc(p.file_name) + " · sent " + esc(when(p.created_at)) + "</div>" +
        (p.status === "approved" ? "<div class='note'>Approved. All approved projects will be announced soon.</div>" : "") +
        (p.status === "rejected" ? "<div class='note'>Not approved this time." + (p.note ? " Reason: " + esc(p.note) : "") + " You can improve it and submit again.</div>" : "") +
        (p.status === "pending" ? "<div class='note'>The GeoNEXA team is reviewing it. We will email you.</div>" : "") + "</div>";
    }).join("") : "<div class='empty-state'>You have not sent a project yet.</div>";
  }

  async function verifyLoop(tx, tries) {
    if (tries > 45) { msg($("pMsg"), "We did not get a confirmation yet. If money left your phone, wait a minute and press Pay now again. You will not be charged twice.", "err"); $("pGo").disabled = false; return; }
    var r = await sb.functions.invoke("project-pay-verify", { body: { tx_ref: tx } }), d = r.data || {};
    if (d.status === "paid") { msg($("pMsg"), "Payment received. You can send your project now.", "ok"); await loadMine(); setTimeout(function () { close("payM"); }, 1200); return; }
    if (d.status === "failed" || (r.error && !d.status && tries > 3)) { msg($("pMsg"), d.error || "The payment did not go through. Try again.", "err"); $("pGo").disabled = false; return; }
    msg($("pMsg"), "Waiting for you to approve on your phone… (" + (tries + 1) + ")");
    polling = setTimeout(function () { verifyLoop(tx, tries + 1); }, 4000);
  }
  async function pay() {
    var phone = $("pPhone").value.trim(), net = document.querySelector("input[name=net]:checked").value;
    if (!/^(\+?250|0)7[2389]\d{7}$/.test(phone.replace(/[\s-]/g, ""))) return msg($("pMsg"), "Enter a Rwanda number like 0788 123 456.", "err");
    $("pGo").disabled = true; msg($("pMsg"), "Sending the request to your phone…");
    var r = await sb.functions.invoke("project-pay", { body: { phone: phone, network: net } }), d = r.data || {};
    if (r.error && !d.tx_ref) {
      var t = ""; try { var b = await r.error.context.json(); t = b.error; } catch (_) {}
      msg($("pMsg"), t || "Project payments are not switched on yet. Nothing was charged. Please try again later.", "err"); $("pGo").disabled = false; return;
    }
    msg($("pMsg"), "Approve the payment on your phone (use the prompt that just appeared)…"); verifyLoop(d.tx_ref, 0);
  }
  async function submit() {
    var m = $("fMsg"), title = $("fTitle").value.trim(), f = $("fFile").files[0];
    if (title.length < 3) return msg(m, "Give the project a title.", "err");
    if (!f) return msg(m, "Choose your PDF or DOCX file.", "err");
    var ext = (f.name.match(/\.([A-Za-z0-9]+)$/) || [])[1]; ext = ext ? ext.toLowerCase() : "";
    if (ext !== "pdf" && ext !== "docx") return msg(m, "Only PDF or DOCX files are accepted.", "err");
    if (f.size > MAX) return msg(m, "The file is too big. The limit is 20 MB.", "err");
    $("fGo").disabled = true; msg(m, "Uploading… please wait.");
    var u = (await sb.auth.getUser()).data.user, path = u.id + "/" + (crypto.randomUUID ? crypto.randomUUID() : Date.now() + "-" + Math.random().toString(16).slice(2)) + "." + ext;
    var up = await sb.storage.from("project-files").upload(path, f, { contentType: ext === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.wordprocessingml.document", upsert: false });
    if (up.error) { $("fGo").disabled = false; return msg(m, "The file did not upload: " + up.error.message, "err"); }
    var r = await sb.rpc("project_submit", { p_tx: st.credits[0], p_title: title, p_category: $("fCat").value, p_description: $("fDesc").value.trim(), p_path: path, p_name: f.name, p_size: f.size });
    if (r.error) { $("fGo").disabled = false; return msg(m, r.error.message, "err"); }
    msg(m, "Sent. The team will review it and email you.", "ok"); await loadMine();
  }

  // ---------- the admin's side
  var FILTERS = [["pending", "Waiting"], ["approved", "Approved"], ["rejected", "Not approved"], ["", "All"]];
  function drawChips() {
    $("chips").innerHTML = FILTERS.map(function (f) { return "<button type='button' class='chip" + (filter === f[0] ? " on" : "") + "' data-f='" + f[0] + "'>" + f[1] + "</button>"; }).join("");
  }
  async function loadReview() {
    drawChips();
    var r = await sb.rpc("admin_project_list", { p_status: filter || null });
    if (r.error) { $("revList").innerHTML = "<div class='empty-state' style='color:#ff6b78'>" + esc(setupNote(r.error.message)) + "</div>"; return; }
    var a = r.data || [];
    $("revList").innerHTML = a.length ? a.map(function (p) {
      var emailLine = p.status === "pending" ? "" : p.email_sent_at ? "<div class='m'>Email sent " + esc(when(p.email_sent_at)) + "</div>" : "<div class='m' style='color:#ffc145'>Email not sent yet.</div>";
      return "<div class='pi' data-id='" + esc(p.id) + "'>" + badge(p.status) + "<h3>" + esc(p.title) + "</h3>" +
        "<div class='m'>" + esc(p.sender_name) + " · " + esc(p.sender_email) + "<br>" + esc(p.category || "") + (p.category ? " · " : "") + esc(p.file_name) + " (" + esc(size(p.file_size)) + ") · sent " + esc(when(p.created_at)) + "</div>" +
        (p.description ? "<div class='desc'>" + esc(p.description) + "</div>" : "") + (p.admin_note ? "<div class='note'>Note: " + esc(p.admin_note) + "</div>" : "") + emailLine +
        "<div class='acts'><button class='btn-ghost' data-file='" + esc(p.file_path) + "'>Open file</button>" +
        (p.status === "pending" ? "" : "<button class='btn-ghost' data-mail='" + esc(p.id) + "'>" + (p.email_sent_at ? "Send email again" : "Send email now") + "</button>") + "</div>" +
        (p.status === "pending" ? "<textarea placeholder='Note for the person (shown in the email; needed if you reject)' maxlength='500'></textarea><div class='acts'><button class='btn-ok' data-dec='approved'>Approve</button><button class='btn-danger' data-dec='rejected'>Reject</button></div>" : "") +
        "<div class='msg'></div></div>";
    }).join("") : "<div class='empty-state'>Nothing here.</div>";
    var c = await sb.rpc("admin_project_list", { p_status: "pending" });
    $("pendN").textContent = c.data && c.data.length ? "(" + c.data.length + ")" : "";
  }
  async function mail(id, box) {
    var m = box.querySelector(".msg"); msg(m, "Sending the email…");
    var r = await sb.functions.invoke("project-notify", { body: { id: id } }), d = r.data || {};
    if (r.error && !d.ok) { var t = ""; try { var b = await r.error.context.json(); t = b.error; } catch (_) {} msg(m, "Email not sent: " + (t || "the email service is not switched on yet.") + " Use “Send email now” to try again.", "err"); return false; }
    msg(m, "Email sent.", "ok"); return true;
  }
  async function decide(id, dec, box) {
    var note = (box.querySelector("textarea") || {}).value || "", m = box.querySelector(".msg");
    if (dec === "rejected" && note.trim().length < 3) return msg(m, "Write a short reason before rejecting.", "err");
    if (!confirm(dec === "approved" ? "Approve this project and email the person?" : "Reject this project and email the person?")) return;
    box.querySelectorAll("button").forEach(function (b) { b.disabled = true; });
    var r = await sb.rpc("admin_project_decide", { p_id: id, p_decision: dec, p_note: note.trim() });
    if (r.error) { msg(m, r.error.message, "err"); box.querySelectorAll("button").forEach(function (b) { b.disabled = false; }); return; }
    await mail(id, box); setTimeout(loadReview, 1800);
  }
  async function openFile(path, btn) {
    btn.disabled = true; var r = await sb.storage.from("project-files").createSignedUrl(path, 300); btn.disabled = false;
    if (r.error || !r.data) return alert("Could not open the file: " + ((r.error && r.error.message) || "")); window.open(r.data.signedUrl, "_blank", "noopener");
  }

  document.addEventListener("click", function (e) {
    var t = e.target.closest("button"); if (!t) return;
    if (t.dataset.tab) { document.querySelectorAll(".tab-btn").forEach(function (b) { b.classList.toggle("active", b === t); }); $("paneMine").style.display = t.dataset.tab === "mine" ? "" : "none"; $("paneReview").style.display = t.dataset.tab === "review" ? "" : "none"; if (t.dataset.tab === "review") loadReview(); }
    else if (t.dataset.f !== undefined && t.classList.contains("chip")) { filter = t.dataset.f; loadReview(); }
    else if (t.dataset.file) openFile(t.dataset.file, t);
    else if (t.dataset.dec) { var box = t.closest(".pi"); decide(box.dataset.id, t.dataset.dec, box); }
    else if (t.dataset.mail) { var b2 = t.closest(".pi"); t.disabled = true; mail(t.dataset.mail, b2).then(function (ok) { t.disabled = false; if (ok) setTimeout(loadReview, 1500); }); }
  });
  window.addEventListener("load", async function () {
    var n = 0; while (!window.supabaseClient && n++ < 60) await new Promise(function (r) { setTimeout(r, 100); });
    sb = window.supabaseClient; if (!sb) { $("myList").textContent = "Could not connect. Refresh the page."; return; }
    var s = await sb.auth.getSession(); if (!s.data.session) { location.href = "login.html"; return; }
    $("pGo").onclick = pay; $("pCancel").onclick = function () { clearTimeout(polling); close("payM"); };
    var a = await sb.rpc("gx_is_admin"); isAdmin = !!a.data; if (isAdmin) { $("tabs").style.display = ""; sb.rpc("admin_project_list", { p_status: "pending" }).then(function (c) { $("pendN").textContent = c.data && c.data.length ? "(" + c.data.length + ")" : ""; }); }
    loadMine();
  });
})();
