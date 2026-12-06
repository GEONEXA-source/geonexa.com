// GeoNEXA AI — who is online. Uses Supabase Realtime presence (live) + profiles.last_seen_at (for "last seen").
// Respects Settings → "Show when I'm online" (off = you don't appear and can't see others' last seen).
(function () {
  if (window.GX_PRESENCE) return;
  var online = {}, subs = [], me = null, chan = null, timer = null;
  function enabled() { try { return JSON.parse(localStorage.getItem("gx_prefs") || "{}").show_online !== false; } catch (_) { return true; } }
  function notify() { subs.forEach(function (f) { try { f(); } catch (_) {} }); }
  function touch() { if (enabled() && window.supabaseClient !== undefined) try { supabaseClient.rpc("touch_last_seen").then(function () {}, function () {}); } catch (_) {} }

  async function start() {
    if (typeof supabaseClient === "undefined" || !supabaseClient.channel) return setTimeout(start, 300);
    var s = await supabaseClient.auth.getSession(); var sess = s && s.data && s.data.session; if (!sess) return;
    me = sess.user.id;
    chan = supabaseClient.channel("gx-online", { config: { presence: { key: me } } });
    chan.on("presence", { event: "sync" }, function () {
      var st = chan.presenceState(); online = {}; Object.keys(st).forEach(function (k) { online[k] = 1; }); notify();
    }).subscribe(function (status) { if (status === "SUBSCRIBED" && enabled()) chan.track({ at: Date.now() }); });
    touch(); timer = setInterval(touch, 60000);
    document.addEventListener("visibilitychange", function () { if (document.visibilityState === "hidden") touch(); });
    window.addEventListener("pagehide", touch);
  }

  /* "last seen today at 09:20", WhatsApp style */
  function label(iso) {
    if (!iso) return "";
    var d = new Date(iso), t = new Date(), y = new Date(Date.now() - 864e5);
    var tm = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    if (d.toDateString() === t.toDateString()) return "last seen today at " + tm;
    if (d.toDateString() === y.toDateString()) return "last seen yesterday at " + tm;
    return "last seen " + d.toLocaleDateString([], { day: "numeric", month: "short" }) + " at " + tm;
  }
  async function lastSeen(ids) {
    var out = {}; if (!ids || !ids.length) return out;
    try {
      var r = await supabaseClient.rpc("chat_last_seen", { p_ids: ids });
      (r.data || []).forEach(function (x) { out[x.id] = x.last_seen_at; });
    } catch (_) {}
    return out;
  }
  window.GX_PRESENCE = {
    isOnline: function (id) { return !!online[id] && enabled(); },
    onChange: function (f) { subs.push(f); },
    lastSeen: lastSeen, label: label,
    setEnabled: function (on) { if (!chan) return; if (on) { chan.track({ at: Date.now() }); touch(); } else chan.untrack(); }
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
