// GeoNEXA — live class room (video, screen share, chat, raised hands). Video runs on LiveKit.
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var LK = null, sb = null, room = null, info = null, classId = null;
  var micOn = true, camOn = true, handUp = false, prevStream = null, unread = 0, lastChat = 0, tiles = {}, hands = {}, sidePane = "chat", auds = {}, master = 1, pvol = {};
  var ic = function (n) { return '<svg class="ico"><use href="#i-' + n + '"/></svg>'; };
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function toast(t) { var e = $("toast"); e.textContent = t; e.style.display = "block"; clearTimeout(toast.t); toast.t = setTimeout(function () { e.style.display = "none"; }, 3500); }
  function setBtn(btn, on, iconOn, iconOff, redWhenOff) { btn.innerHTML = ic(on ? iconOn : iconOff); btn.classList.toggle("off", !on && redWhenOff); }
  function initial(n) { return (String(n || "?").trim()[0] || "?"); }
  function amHost() { return !!info && info.role === "host"; }
  function visible(p) { return amHost() || p === room.localParticipant || isHost(p); } // learners never see other learners
  function hostIds() { return everyone().filter(isHost).map(function (p) { return p.identity; }); }
  function isHost(p) { try { return JSON.parse(p.metadata || "{}").role === "host"; } catch (_) { return false; } }

  // ---------------- lobby ----------------
  async function startPreview() {
    try { prevStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true }); }
    catch (_) { try { prevStream = await navigator.mediaDevices.getUserMedia({ audio: true }); camOn = false; } catch (__) { micOn = false; camOn = false; $("preMsg").textContent = "Allow the camera and microphone in your browser to be seen and heard. You can still join and listen."; } }
    if (prevStream) $("pvVid").srcObject = prevStream;
    paintPre();
  }
  function paintPre() {
    setBtn($("pMic"), micOn, "mic", "micoff", true); setBtn($("pCam"), camOn, "cam", "camoff", true);
    $("pvOff").style.display = camOn && prevStream && prevStream.getVideoTracks().length ? "none" : "flex";
    if (prevStream) { prevStream.getVideoTracks().forEach(function (t) { t.enabled = camOn; }); prevStream.getAudioTracks().forEach(function (t) { t.enabled = micOn; }); }
  }
  async function getAccess() {
    var r = await sb.functions.invoke("class-token", { body: { class_id: classId } });
    if (r.error || !r.data || !r.data.token) {
      var m = "You can't join this class right now.", e = r.error || {}, st = e.context && e.context.status;
      try { var b = await e.context.json(); m = b.error || m; if (b.opens_at) m += " Opens " + new Date(b.opens_at).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" }) + "."; }
      catch (_) {
        if (st === 404 || e.name === "FunctionsFetchError" || e.name === "FunctionsRelayError")
          m = "The live class service is not switched on yet. The GeoNEXA team must deploy the class-token function and add the LiveKit keys. Nothing is wrong with your seat or payment.";
      }
      return { error: m };
    }
    return r.data;
  }

  // ---------------- tiles ----------------
  function tileFor(key, name, opts) {
    if (tiles[key]) return tiles[key];
    var el = document.createElement("div"); el.className = "tile" + (opts.me ? " me" : "") + (opts.scr ? " scr" : "") + (opts.host ? " host" : "");
    el.innerHTML = "<div class='av'><i></i></div><video autoplay playsinline" + (opts.me || opts.scr ? " muted" : "") + " class='" + (opts.scr ? "" : "cam") + "' style='display:none'></video>" +
      "<span class='tag'>Teacher</span><div class='st'><span class='hand'>✋</span><span class='mic'>" + ic("micoff").replace("class=\"ico\"", "class=\"ico\" style=\"width:16px;height:16px\"") + "</span></div><div class='nm'></div>";
    el.querySelector(".av i").textContent = initial(name); el.querySelector(".nm").textContent = opts.scr ? name + " is presenting" : (opts.me ? "You" : name);
    $("grid").appendChild(el); tiles[key] = { el: el, video: el.querySelector("video"), scr: !!opts.scr }; layout(); return tiles[key];
  }
  function dropTile(key) { if (tiles[key]) { tiles[key].el.remove(); delete tiles[key]; layout(); } }
  function layout() {
    var g = $("grid"), keys = Object.keys(tiles), n = keys.length, scr = keys.filter(function (k) { return tiles[k].scr; })[0];
    g.classList.toggle("present", !!scr); keys.forEach(function (k) { tiles[k].el.classList.toggle("big", k === scr); });
    if (scr) { g.style.gridTemplateColumns = ""; return; }
    var w = window.innerWidth, cols = w < 760 ? (n <= 2 ? 1 : 2) : n <= 1 ? 1 : n <= 4 ? 2 : n <= 9 ? 3 : 4;
    g.style.gridTemplateColumns = "repeat(" + cols + ",minmax(0," + (n === 1 ? "min(100%,980px)" : "1fr") + "))";
  }
  function pubOf(p, src) { try { return p.getTrackPublication(src); } catch (_) { return null; } }
  function refresh(p) {
    if (!visible(p)) return;
    var me = p === room.localParticipant, T = LK.Track.Source;
    var t = tileFor(p.identity, p.name || "Member", { me: me, host: isHost(p) });
    var cam = pubOf(p, T.Camera), has = cam && cam.track && !cam.isMuted;
    if (has) { cam.track.attach(t.video); t.video.style.display = "block"; } else { t.video.style.display = "none"; }
    t.el.querySelector(".av").style.display = has ? "none" : "flex";
    t.el.querySelector(".mic").classList.toggle("off", !p.isMicrophoneEnabled);
    t.el.querySelector(".hand").classList.toggle("on", !!hands[p.identity]);
    var sc = pubOf(p, T.ScreenShare), key = p.identity + ":s";
    if (sc && sc.track && !sc.isMuted) { var st = tileFor(key, p.name || "Member", { scr: true }); sc.track.attach(st.video); st.video.style.display = "block"; st.el.querySelector(".av").style.display = "none"; }
    else dropTile(key);
    peoplePane();
  }
  function subscribeHost(p) { if (p !== room.localParticipant && isHost(p)) { try { p.trackPublications.forEach(function (pub) { pub.setSubscribed(true); }); } catch (_) {} } }
  function everyone() { return [room.localParticipant].concat(Array.from(room.remoteParticipants.values())); }
  function applyVol() { Object.keys(auds).forEach(function (id) { var v = Math.max(0, Math.min(1, master * (pvol[id] == null ? 1 : pvol[id]))); auds[id].forEach(function (a) { a.volume = v; }); }); }
  function pctOf(v) { return Math.round(v * 100); }
  function peoplePane() {
    var all = everyone().filter(visible); $("pplBd").textContent = all.length; $("pplBd").style.display = amHost() ? "flex" : "none";
    var ae = document.activeElement; if (ae && ae.type === "range" && $("people").contains(ae)) return;   // do not rebuild while a slider is being dragged
    var h = "<div class='vol'><span>Volume</span><input type='range' min='0' max='100' value='" + pctOf(master) + "' data-vol='master' aria-label='Master volume'></div>";
    h += all.map(function (p) {
      var me = p === room.localParticipant, host = isHost(p), id = esc(p.identity), x = "";
      if (!me && !host) x += "<input type='range' min='0' max='100' value='" + pctOf(pvol[p.identity] == null ? 1 : pvol[p.identity]) + "' data-vol='" + id + "' aria-label='Volume of " + esc(p.name || "Member") + "'>";
      if (amHost() && !me && !host) x += "<div class='ctl'><button type='button' data-act='mute_mic' data-id='" + id + "'>Mute</button><button type='button' data-act='stop_camera' data-id='" + id + "'>Stop camera</button><button type='button' class='bad' data-act='remove' data-id='" + id + "'>Remove</button></div>";
      return "<div class='pr'><i>" + esc(initial(p.name)) + "</i><span>" + esc(p.name || "Member") + (me ? " (You)" : "") + "</span><em>" + (host ? "Teacher" : hands[p.identity] ? "✋" : "") + "</em>" + (x ? "<div class='px'>" + x + "</div>" : "") + "</div>";
    }).join("");
    $("people").innerHTML = h;
  }
  async function control(action, identity) {
    var r = await sb.functions.invoke("class-control", { body: { class_id: classId, action: action, identity: identity } });
    var msg = r.error ? "The control did not work." : (r.data && r.data.error) || null;
    if (r.error && r.error.context && r.error.context.json) { try { var j = await r.error.context.json(); if (j && j.error) msg = j.error; } catch (_) {} }
    if (msg) { toast(/not set up|404|not found|Failed to send/i.test(msg) ? "Class controls are not switched on yet (deploy class-control)." : msg); return false; }
    return true;
  }

  // ---------------- chat / data ----------------
  // learners' chat and raised hands go to the teacher only; the teacher's messages go to everyone
  function send(obj) {
    try {
      var o = { reliable: true };
      if (!amHost()) { var h = hostIds(); if (!h.length) { toast("The teacher is not in the room yet."); return false; } o.destinationIdentities = h; }
      room.localParticipant.publishData(new TextEncoder().encode(JSON.stringify(obj)), o); return true;
    } catch (_) { return false; }
  }
  function addMsg(name, text, mine) {
    var d = document.createElement("div"); d.className = "m"; var b = document.createElement("b"); b.textContent = mine ? "You" : name;
    var s = document.createElement("small"); s.textContent = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    var p = document.createElement("p"); p.textContent = text; d.append(b, s, p); $("msgs").appendChild(d); $("msgs").scrollTop = 1e9;
    if (!mine && !(document.getElementById("room").classList.contains("side") && sidePane === "chat")) { unread++; var bd = $("chatBd"); bd.textContent = unread; bd.style.display = "flex"; }
  }
  function onData(payload, p) {
    var m; try { m = JSON.parse(new TextDecoder().decode(payload)); } catch (_) { return; } if (!m || typeof m.t !== "string") return;
    if (!amHost() && !(p && isHost(p))) return;
    var name = p ? (p.name || "Member") : "Someone";
    if (m.t === "chat" && typeof m.m === "string") addMsg(name, m.m.slice(0, 500), false);
    else if (m.t === "hand" && p) { hands[p.identity] = !!m.on; refresh(p); if (m.on) toast(name + " raised a hand"); }
    else if (m.t === "muteall" && p && isHost(p)) { if (!isHost(room.localParticipant)) { room.localParticipant.setMicrophoneEnabled(false); micOn = false; paintBar(); toast("The teacher muted everyone"); } }
    else if (m.t === "end" && p && isHost(p)) { toast("The teacher ended the class"); setTimeout(leave, 1500); }
  }

  // ---------------- controls ----------------
  function paintBar() {
    var lp = room && room.localParticipant;
    setBtn($("bMic"), lp ? lp.isMicrophoneEnabled : micOn, "mic", "micoff", true);
    setBtn($("bCam"), lp ? lp.isCameraEnabled : camOn, "cam", "camoff", true);
    $("bHand").classList.toggle("on", handUp); $("bShare").classList.toggle("on", !!(lp && lp.isScreenShareEnabled));
  }
  async function toggle(kind) {
    var lp = room.localParticipant;
    try {
      if (kind === "mic") await lp.setMicrophoneEnabled(!lp.isMicrophoneEnabled);
      else if (kind === "cam") await lp.setCameraEnabled(!lp.isCameraEnabled);
      else if (kind === "share") await lp.setScreenShareEnabled(!lp.isScreenShareEnabled);
    } catch (e) { toast(kind === "share" ? "Screen sharing was not started." : "Could not use the " + (kind === "mic" ? "microphone" : "camera") + ". Check browser permission."); }
    paintBar(); refresh(lp);
  }
  function side(on, pane) {
    var r = $("room"); sidePane = pane || sidePane;
    r.classList.toggle("side", on); if (!on) return;
    $("tabC").classList.toggle("on", sidePane === "chat"); $("tabP").classList.toggle("on", sidePane === "people");
    $("msgs").style.display = sidePane === "chat" ? "flex" : "none"; $("chatForm").style.display = sidePane === "chat" ? "flex" : "none"; $("people").style.display = sidePane === "people" ? "block" : "none";
    $("sTitle").textContent = sidePane === "chat" ? (amHost() ? "In-call messages" : "Message the teacher") : "People";
    if (sidePane === "chat") { unread = 0; $("chatBd").style.display = "none"; setTimeout(function () { $("chatIn").focus(); }, 50); } else peoplePane();
    setTimeout(layout, 220);
  }
  async function leave() {
    window.GX_IN_CALL = false; try { if (room) await room.disconnect(); } catch (_) {}
    location.replace("online-classes.html");
  }

  // ---------------- join ----------------
  async function join() {
    $("joinBtn").disabled = true; $("preMsg").className = ""; $("preMsg").textContent = "Joining…";
    if (prevStream) { prevStream.getTracks().forEach(function (t) { t.stop(); }); prevStream = null; }
    try {
      LK = window.LivekitClient;
      room = new LK.Room({ adaptiveStream: true, dynacast: true, videoCaptureDefaults: { resolution: LK.VideoPresets.h360 } });
      var E = LK.RoomEvent;
      room.on(E.ParticipantConnected, function (p) { subscribeHost(p); refresh(p); if (amHost()) toast((p.name || "Someone") + " joined"); });
      room.on(E.ParticipantDisconnected, function (p) { dropTile(p.identity); dropTile(p.identity + ":s"); delete hands[p.identity]; peoplePane(); });
      room.on(E.TrackSubscribed, function (track, pub, p) { if (track.kind === "audio") { var a = track.attach(); a.style.display = "none"; $("aud").parentNode.appendChild(a); (auds[p.identity] = auds[p.identity] || []).push(a); applyVol(); } refresh(p); });
      room.on(E.TrackUnsubscribed, function (track, pub, p) { track.detach().forEach(function (e) { if (e.tagName === "AUDIO") { e.remove(); if (auds[p.identity]) auds[p.identity] = auds[p.identity].filter(function (x) { return x !== e; }); } }); refresh(p); });
      [E.TrackMuted, E.TrackUnmuted].forEach(function (ev) { room.on(ev, function (pub, p) { refresh(p); if (p === room.localParticipant) paintBar(); }); });
      room.on(E.LocalTrackPublished, function () { paintBar(); refresh(room.localParticipant); });
      room.on(E.LocalTrackUnpublished, function () { paintBar(); refresh(room.localParticipant); });
      room.on(E.ActiveSpeakersChanged, function (sp) { var ids = sp.map(function (s) { return s.identity; }); Object.keys(tiles).forEach(function (k) { tiles[k].el.classList.toggle("sp", ids.indexOf(k) >= 0); }); });
      room.on(E.DataReceived, onData);
      room.on(E.TrackPublished, function (pub, p) { if (isHost(p)) pub.setSubscribed(true); });
      room.on(E.Reconnecting, function () { toast("Connection lost — trying to reconnect…"); });
      room.on(E.Reconnected, function () { toast("Back online"); });
      room.on(E.Disconnected, function () { if (window.GX_IN_CALL) { window.GX_IN_CALL = false; toast("You left the class"); setTimeout(function () { location.replace("online-classes.html"); }, 1200); } });
      await room.connect(info.url, info.token, { autoSubscribe: info.role === "host" });
      window.GX_IN_CALL = true;
      $("pre").style.display = "none"; $("room").style.display = "block";
      $("rTitle").textContent = info.title; $("bMute").hidden = info.role !== "host";
      if (info.role === "host") $("bShare").classList.remove("hide-m");
      if (!(navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia)) $("bShare").style.display = "none";
      refresh(room.localParticipant); room.remoteParticipants.forEach(function (p) { subscribeHost(p); refresh(p); });
      if (!amHost()) { $("sTitle").textContent = "Message the teacher"; $("chatIn").placeholder = "Message the teacher"; $("bMute").hidden = true; }
      try { await room.localParticipant.setMicrophoneEnabled(micOn); } catch (_) {}
      try { await room.localParticipant.setCameraEnabled(camOn); } catch (_) {}
      paintBar(); refresh(room.localParticipant); peoplePane();
      clock();
    } catch (e) {
      $("joinBtn").disabled = false; $("preMsg").className = "err"; $("preMsg").textContent = "Could not connect to the class room. Check your internet and try again.";
      if (!prevStream) startPreview();
    }
  }
  function clock() {
    setInterval(function () {
      var n = new Date(); $("rClock").textContent = n.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      var left = Math.round((new Date(info.ends_at) - n) / 60000), el = $("rLeft");
      el.textContent = left > 0 ? "Ends in " + left + " min" : "Scheduled time is over"; el.style.color = left <= 5 ? "#fbbc04" : "";
    }, 1000);
  }

  window.addEventListener("load", async function () {
    classId = new URLSearchParams(location.search).get("c");
    var t = 0; while ((!window.supabaseClient || !window.LivekitClient) && t++ < 80) await new Promise(function (r) { setTimeout(r, 100); });
    sb = window.supabaseClient;
    if (!classId || !sb) { $("pSub").textContent = "This link is not valid."; return; }
    var s = await sb.auth.getSession(); if (!s.data.session) { location.replace("login.html?reason=signedout"); return; }
    if (!window.LivekitClient) { $("pSub").textContent = "The video tools did not load. Check your internet and refresh."; return; }
    info = await getAccess();
    if (info.error) { $("pTitle").textContent = "You can't join yet"; $("pSub").textContent = info.error; $("pName").textContent = (s.data.session.user.email || "").split("@")[0]; $("pv").style.opacity = ".35"; return; }
    $("pTitle").textContent = info.title; $("pSub").textContent = info.role === "host" ? "You are the teacher. Learners join when you are in the room." : "Check your camera and microphone, then join.";
    $("pName").textContent = info.name; $("joinBtn").disabled = false; startPreview();
    $("pMic").onclick = function () { micOn = !micOn; paintPre(); }; $("pCam").onclick = function () { camOn = !camOn; paintPre(); };
    $("joinBtn").onclick = join;
    $("bMic").onclick = function () { toggle("mic"); }; $("bCam").onclick = function () { toggle("cam"); }; $("bShare").onclick = function () { toggle("share"); };
    $("bHand").onclick = function () { handUp = !handUp; hands[room.localParticipant.identity] = handUp; if (!amHost() && !send({ t: "hand", on: handUp })) { handUp = false; hands[room.localParticipant.identity] = false; } else if (amHost()) send({ t: "hand", on: handUp }); paintBar(); refresh(room.localParticipant); };
    $("bChat").onclick = function () { var open = $("room").classList.contains("side") && sidePane === "chat"; side(!open, "chat"); };
    $("bPpl").onclick = function () { var open = $("room").classList.contains("side") && sidePane === "people"; side(!open, "people"); };
    $("tabC").onclick = function () { side(true, "chat"); }; $("tabP").onclick = function () { side(true, "people"); }; $("sClose").onclick = function () { side(false); };
    $("bMute").onclick = async function () { if (!confirm("Mute everyone?")) return; send({ t: "muteall" }); var ok = await control("mute_all"); toast(ok ? "Everyone was muted" : "Everyone was asked to mute"); };
    $("people").addEventListener("input", function (e) { var v = e.target && e.target.getAttribute && e.target.getAttribute("data-vol"); if (!v) return; var n = e.target.value / 100; if (v === "master") master = n; else pvol[v] = n; applyVol(); });
    $("people").addEventListener("click", async function (e) {
      var b = e.target.closest && e.target.closest("button[data-act]"); if (!b) return; var act = b.getAttribute("data-act"), id = b.getAttribute("data-id");
      if (act === "remove" && !confirm("Remove this person from the class?")) return;
      b.disabled = true; var ok = await control(act, id); b.disabled = false;
      if (ok) toast(act === "remove" ? "Removed from the class" : act === "mute_mic" ? "Microphone muted" : "Camera stopped");
    });
    $("bLeave").onclick = async function () {
      if (info.role === "host" && confirm("End the class for everyone? (Cancel = just leave and keep it running)")) {
        send({ t: "end" }); await sb.from("training_classes").update({ status: "ended" }).eq("id", classId); await control("end_class");
      }
      leave();
    };
    $("chatForm").onsubmit = function (e) { e.preventDefault(); var v = $("chatIn").value.trim(); if (!v || Date.now() - lastChat < 700) return; lastChat = Date.now(); if (send({ t: "chat", m: v.slice(0, 500) })) addMsg("", v, true); $("chatIn").value = ""; };
    window.addEventListener("resize", layout);
    window.addEventListener("beforeunload", function (e) { if (window.GX_IN_CALL) { e.preventDefault(); e.returnValue = ""; } });
  });
})();
