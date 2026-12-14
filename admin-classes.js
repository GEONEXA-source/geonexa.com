// GeoNEXA — admin live class controls. Calls the class-control Edge Function (full admins only).
(function () {
  "use strict";
  var sb = null, timer = null;
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function note(t, bad) { var m = $("msg"); m.style.color = bad ? "#ff6b78" : "#22e0ab"; m.textContent = t || ""; }
  async function call(id, action, identity) {
    var r = await sb.functions.invoke("class-control", { body: { class_id: id, action: action, identity: identity } });
    if (r.error) { var m = "Class controls are not switched on yet (deploy class-control)."; try { var j = await r.error.context.json(); if (j && j.error) m = j.error; } catch (_) {} return { error: m }; }
    return r.data && r.data.error ? { error: r.data.error } : r;
  }
  async function load() {
    var c = await sb.from("training_classes").select("id,title,starts_at,status").eq("status", "live").order("starts_at", { ascending: false });
    if (c.error) { $("list").innerHTML = "<div class='pg-mut'>Could not load classes: " + esc(c.error.message) + "</div>"; return; }
    var classes = c.data || [];
    if (!classes.length) { $("list").innerHTML = "<div class='pg-mut'>No class is live right now. This page checks again every 15 seconds.</div>"; return; }
    var html = "";
    for (var i = 0; i < classes.length; i++) {
      var k = classes[i], r = await call(k.id, "list"), people = r.error ? null : (r.data.people || []);
      html += "<div class='pg-card'><div class='pg-top'><b>" + esc(k.title) + "</b><span class='pill'>Live</span>" +
        (people ? "<button class='pg-btn' data-a='mute_all' data-c='" + k.id + "'>Mute everyone</button><button class='pg-btn bad' data-a='end_class' data-c='" + k.id + "'>End class</button>" : "") + "</div>";
      if (!people) html += "<div class='pg-mut' style='margin-top:8px'>" + esc(r.error) + "</div>";
      else if (!people.length) html += "<div class='pg-mut' style='margin-top:8px'>Nobody is in the room.</div>";
      else html += people.map(function (p) {
        return "<div class='pg-row'><span class='n'>" + esc(p.name) + (p.teacher ? " <small>Teacher</small>" : "") + "<br><small>mic " + (p.mic ? "on" : "off") + " · camera " + (p.cam ? "on" : "off") + (p.sharing ? " · sharing screen" : "") + "</small></span>" +
          (p.teacher ? "" : "<span class='b'><button class='pg-btn' data-a='mute_mic' data-c='" + k.id + "' data-i='" + esc(p.identity) + "'>Mute</button><button class='pg-btn' data-a='stop_camera' data-c='" + k.id + "' data-i='" + esc(p.identity) + "'>Stop camera</button>" +
          (p.sharing ? "<button class='pg-btn' data-a='stop_share' data-c='" + k.id + "' data-i='" + esc(p.identity) + "'>Stop screen</button>" : "") + "<button class='pg-btn bad' data-a='remove' data-c='" + k.id + "' data-i='" + esc(p.identity) + "'>Remove</button></span>") + "</div>";
      }).join("");
      html += "</div>";
    }
    $("list").innerHTML = html;
  }
  document.addEventListener("click", async function (e) {
    var b = e.target.closest && e.target.closest("button[data-a]"); if (!b) return;
    var a = b.getAttribute("data-a");
    if (a === "end_class" && !confirm("End this class for everyone?")) return;
    if (a === "remove" && !confirm("Remove this person from the class?")) return;
    if (a === "mute_all" && !confirm("Mute everyone?")) return;
    b.disabled = true; note("");
    var r = await call(b.getAttribute("data-c"), a, b.getAttribute("data-i"));
    if (r.error) note(r.error, true); else note("Done."); b.disabled = false; load();
  });
  window.addEventListener("load", async function () {
    var n = 0; while (!window.supabaseClient && n++ < 60) await new Promise(function (r) { setTimeout(r, 100); });
    sb = window.supabaseClient; if (!sb) { $("list").textContent = "Could not connect. Refresh the page."; return; }
    load(); timer = setInterval(load, 15000);
  });
})();
