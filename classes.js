// GeoNEXA AI — Online Classes: list, pay per class, create (admin).
(function () {
  "use strict";
  var sb = null, list = [], payFor = null, polling = null;
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function money(n) { return Number(n || 0).toLocaleString("en-US") + " RWF"; }
  function when(iso) { try { return new Date(iso).toLocaleString([], { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }); } catch (_) { return iso; } }
  function msg(el, t, k) { el.textContent = t || ""; el.className = "msg" + (k ? " " + k : ""); }
  function open(m) { $(m).classList.add("open"); } function close(m) { $(m).classList.remove("open"); }
  function windowState(c) {
    var s = new Date(c.starts_at).getTime(), e = s + c.duration_min * 60000, n = Date.now();
    if (c.status === "ended" || n > e + 30 * 60000) return "ended";
    if (c.status === "cancelled") return "cancelled";
    if (c.status === "live" || n >= s - 15 * 60000) return "open";
    return "later";
  }

  function card(c) {
    var st = windowState(c), left = Math.max(0, c.capacity - c.taken), pct = Math.min(100, c.taken / c.capacity * 100);
    var badge = st === "open" && c.status === "live" ? "<span class='badge live'>Live now</span>" : st === "open" ? "<span class='badge soon'>Room open</span>" : st === "later" ? "<span class='badge soon'>Upcoming</span>" : st === "cancelled" ? "<span class='badge'>Cancelled</span>" : "<span class='badge'>Ended</span>";
    if (c.enrolled) badge += " <span class='badge mine'>You have a seat</span>";
    var price = c.price_rwf > 0 ? "<div class='price'>" + esc(money(c.price_rwf).replace(" RWF", "")) + " <small>RWF</small></div>" : "<div class='price'>Free</div>";
    var act = "";
    if (st === "ended" || st === "cancelled") act = "<button class='btn-ghost' disabled>" + (st === "ended" ? "Class ended" : "Cancelled") + "</button>";
    else if (c.can_manage) act = "<a class='btn-solid' style='text-decoration:none' href='class-room.html?c=" + encodeURIComponent(c.id) + "'>Start / enter room</a>";
    else if (c.enrolled) act = st === "open" ? "<a class='btn-solid' style='text-decoration:none' href='class-room.html?c=" + encodeURIComponent(c.id) + "'>Join room</a>" : "<button class='btn-ghost' disabled>Room opens 15 min before</button>";
    else if (left <= 0) act = "<button class='btn-ghost' disabled>Class is full</button>";
    else if (c.price_rwf > 0) act = "<button class='btn-solid' data-pay='" + esc(c.id) + "'>Pay " + esc(money(c.price_rwf)) + " to join</button>";
    else act = "<button class='btn-solid' data-free='" + esc(c.id) + "'>Join for free</button>";
    var adm = c.can_manage ? "<button class='btn-ghost' data-ros='" + esc(c.id) + "'>Who joined</button>" +
      (st !== "ended" && st !== "cancelled" ? "<button class='btn-danger' data-cancel='" + esc(c.id) + "'>Cancel</button>" : "") +
      (c.status === "live" ? "<button class='btn-danger' data-end='" + esc(c.id) + "'>End</button>" : "") : "";
    return "<div class='cl'>" + "<div>" + badge + "</div><h3>" + esc(c.title) + "</h3>" + (c.description ? "<p>" + esc(c.description) + "</p>" : "") +
      "<div class='meta'><span>🗓 <b>" + esc(when(c.starts_at)) + "</b> · " + esc(c.duration_min) + " min</span><span>🎓 " + esc(c.host_name) + "</span></div>" +
      "<div class='seats'><i style='width:" + pct + "%'></i></div><div class='meta'><span>" + esc(left) + " of " + esc(c.capacity) + " seats left</span></div>" +
      price + "<div class='row'>" + act + adm + "</div></div>";
  }
  function draw() {
    var root = $("clRoot");
    if (!list.length) { root.innerHTML = "<div class='empty-state'>No classes yet. When one is published it will appear here.</div>"; return; }
    var by = { open: 0, later: 1, ended: 2, cancelled: 3 };
    var sorted = list.slice().sort(function (a, b) { return by[windowState(a)] - by[windowState(b)] || new Date(a.starts_at) - new Date(b.starts_at); });
    root.innerHTML = sorted.map(card).join("");
  }
  async function load() {
    var r = await sb.rpc("class_catalog");
    if (r.error) { $("clRoot").innerHTML = "<div class='empty-state' style='color:#ff6b78'>Classes are not set up yet" + (/function|does not exist/i.test(r.error.message) ? " — run online-classes.sql in Supabase." : ": " + esc(r.error.message)) + "</div>"; return; }
    list = r.data || []; draw();
    $("newBtn").style.display = list.length && list[0].can_manage ? "" : $("newBtn").style.display;
  }

  // ---- paying
  function openPay(id) {
    var c = list.find(function (x) { return x.id === id; }); if (!c) return; payFor = c;
    $("pTitle").textContent = c.title; $("pSub").textContent = "You pay " + money(c.price_rwf) + " once for this class. Your subscription is not changed.";
    msg($("pMsg"), ""); $("pGo").disabled = false; $("pGo").textContent = "Pay now"; open("payM");
  }
  async function verifyLoop(tx, tries) {
    if (tries > 45) { msg($("pMsg"), "We did not get a confirmation yet. If money left your phone, wait a minute and press Pay now again — you will not be charged twice.", "err"); $("pGo").disabled = false; return; }
    var r = await sb.functions.invoke("class-pay-verify", { body: { tx_ref: tx } });
    var d = r.data || {};
    if (d.status === "paid") { msg($("pMsg"), "Payment received. Your seat is ready.", "ok"); await load(); setTimeout(function () { close("payM"); }, 1200); return; }
    if (d.status === "failed" || (r.error && !d.status && tries > 3)) { msg($("pMsg"), d.error || "The payment did not go through. Try again.", "err"); $("pGo").disabled = false; return; }
    msg($("pMsg"), "Waiting for you to approve on your phone… (" + (tries + 1) + ")");
    polling = setTimeout(function () { verifyLoop(tx, tries + 1); }, 4000);
  }
  async function pay() {
    if (!payFor) return;
    var phone = $("pPhone").value.trim(), net = document.querySelector("input[name=net]:checked").value;
    if (!/^(\+?250|0)7[2389]\d{7}$/.test(phone.replace(/[\s-]/g, ""))) return msg($("pMsg"), "Enter a Rwanda number like 0788 123 456.", "err");
    $("pGo").disabled = true; msg($("pMsg"), "Sending the request to your phone…");
    var r = await sb.functions.invoke("class-pay", { body: { class_id: payFor.id, phone: phone, network: net } });
    var d = r.data || {};
    if (r.error && !d.tx_ref) {
      var t = "";
      try { var b = await r.error.context.json(); t = b.error; } catch (_) {}
      msg($("pMsg"), t || "Class payments are not switched on yet. Nothing was charged. Please try again later.", "err"); $("pGo").disabled = false; return;
    }
    msg($("pMsg"), "Approve the payment on your phone (dial the prompt that just appeared)…"); verifyLoop(d.tx_ref, 0);
  }

  // ---- admin
  async function create() {
    var t = $("nTitle").value.trim(), w = $("nWhen").value, m = $("nMsg");
    if (t.length < 3) return msg(m, "Give the class a title.", "err");
    if (!w) return msg(m, "Choose the start time.", "err");
    var row = { title: t, description: $("nDesc").value.trim() || null, host_name: $("nHost").value.trim() || "GeoNEXA AI", starts_at: new Date(w).toISOString(),
      duration_min: parseInt($("nDur").value, 10) || 90, capacity: parseInt($("nSeats").value, 10) || 50, price_rwf: Math.max(0, parseInt($("nPrice").value, 10) || 0) };
    var me = await sb.auth.getUser(); row.host_id = me.data && me.data.user ? me.data.user.id : null;
    $("nGo").disabled = true; var r = await sb.from("training_classes").insert(row); $("nGo").disabled = false;
    if (r.error) return msg(m, "Could not publish: " + r.error.message, "err");
    close("newM"); ["nTitle", "nDesc"].forEach(function (i) { $(i).value = ""; }); await load();
  }
  async function setStatus(id, status, ask) {
    if (!confirm(ask)) return;
    var r = await sb.from("training_classes").update({ status: status }).eq("id", id);
    if (r.error) alert("Could not change it: " + r.error.message); else load();
  }
  async function roster(id) {
    var c = list.find(function (x) { return x.id === id; }); $("rTitle").textContent = c ? c.title : "Who joined"; $("rBody").innerHTML = "Loading…"; $("rSub").textContent = ""; open("rosM");
    var r = await sb.rpc("admin_class_roster", { p_class: id });
    if (r.error) { $("rBody").textContent = r.error.message; return; }
    var rows = r.data || [], tot = rows.reduce(function (s, x) { return s + (x.amount || 0); }, 0);
    $("rSub").textContent = rows.length + " joined · " + money(tot) + " collected";
    $("rBody").innerHTML = rows.length ? "<table class='ro'><tr><th>Name</th><th>Paid</th><th>When</th></tr>" + rows.map(function (x) { return "<tr><td>" + esc(x.name) + "</td><td>" + esc(money(x.amount)) + "</td><td>" + esc(when(x.paid_at)) + "</td></tr>"; }).join("") + "</table>" : "<div class='empty-state'>Nobody yet.</div>";
  }

  document.addEventListener("click", async function (e) {
    var b = e.target.closest("button"); if (!b) return;
    if (b.dataset.pay) openPay(b.dataset.pay);
    else if (b.dataset.free) { b.disabled = true; var r = await sb.rpc("class_enroll_free", { p_class: b.dataset.free }); if (r.error) { alert(r.error.message); b.disabled = false; } else load(); }
    else if (b.dataset.cancel) setStatus(b.dataset.cancel, "cancelled", "Cancel this class? Learners will no longer see it. Refund any payments yourself.");
    else if (b.dataset.end) setStatus(b.dataset.end, "ended", "End this class now?");
    else if (b.dataset.ros) roster(b.dataset.ros);
  });
  window.addEventListener("load", async function () {
    var t = 0; while (!window.supabaseClient && t++ < 60) await new Promise(function (r) { setTimeout(r, 100); });
    sb = window.supabaseClient; if (!sb) { $("clRoot").textContent = "Could not connect. Refresh the page."; return; }
    var s = await sb.auth.getSession(); if (!s.data.session) { location.href = "login.html"; return; }
    $("pGo").onclick = pay; $("pCancel").onclick = function () { clearTimeout(polling); close("payM"); };
    $("nGo").onclick = create; $("nCancel").onclick = function () { close("newM"); }; $("rClose").onclick = function () { close("rosM"); };
    $("newBtn").onclick = function () { var d = new Date(Date.now() + 864e5); d.setMinutes(0, 0, 0); $("nWhen").value = new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16); msg($("nMsg"), ""); open("newM"); };
    var a = await sb.rpc("gx_is_admin"); if (a.data) $("newBtn").style.display = "";
    load(); setInterval(function () { if (!document.hidden && !document.querySelector(".mdl.open")) load(); }, 30000);
  });
})();
