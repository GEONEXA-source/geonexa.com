// GeoNEXA AI — site-wide appearance (theme, density, accent).
// Loaded synchronously in <head> on every page so the saved look is applied before first paint.
// Source of truth: profiles.preferences.appearance (Settings → Appearance). A copy is cached in
// localStorage so every page shows it instantly, and other open tabs update live.
(function () {
  if (window.GeoTheme) return;

  var KEY = "geonexa_appearance";
  var DEFAULTS = { theme: "dark", density: "comfortable", accent: "teal", textSize: "1", bold: false, contrast: false, reduceMotion: false, glass: false };
  var ACCENT = { teal: "#14b8a6", blue: "#3b82f6", purple: "#a855f7", green: "#22c55e" };
  var LIGHT = {
    "--bg": "#f4f6f8", "--sidebar": "#ffffff", "--panel": "#ffffff", "--panel-alt": "#eef1f4",
    "--side": "#ffffff", "--panel2": "#f1f4f7", "--surface": "#ffffff", "--gold": "#a16207",
    "--border": "#c3ccd5", "--text": "#0b1117", "--muted": "#46515d"
  };
  var HC_LIGHT = { "--text": "#000000", "--muted": "#222b33", "--border": "#4a5560" };
  var HC_DARK  = { "--text": "#ffffff", "--muted": "#d6dee6", "--border": "#6b7c8d" };
  var root = document.documentElement;
  var current = null;

  function read() {
    try {
      var raw = localStorage.getItem(KEY);
      if (raw) return Object.assign({}, DEFAULTS, JSON.parse(raw));
      var old = localStorage.getItem("geonexa_accent"); // from the earlier accent-only version
      if (old) return Object.assign({}, DEFAULTS, { accent: old });
    } catch (_) {}
    return Object.assign({}, DEFAULTS);
  }

  function resolve(theme) {
    if (theme === "system") {
      return window.matchMedia && matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
    }
    return theme === "light" ? "light" : "dark";
  }

  function apply(a, opts) {
    a = Object.assign({}, DEFAULTS, a || {});
    current = a;
    var theme = resolve(a.theme);
    root.setAttribute("data-theme", theme);
    root.setAttribute("data-density", a.density);
    root.style.colorScheme = theme;
    // Page background behind transitions & first paint: light stays light (no black flash)
    root.style.backgroundColor = theme === "light" ? "#f4f6f8" : "#0a0e14";

    // Phone status bar / browser toolbar colour follows the theme (white in light mode)
    try {
      var tc = document.querySelector('meta[name="theme-color"]');
      if (!tc) { tc = document.createElement("meta"); tc.name = "theme-color"; document.head.appendChild(tc); }
      tc.setAttribute("content", theme === "light" ? "#ffffff" : "#0a0e14");
    } catch (_) {}

    Object.keys(LIGHT).forEach(function (k) {
      if (theme === "light") root.style.setProperty(k, LIGHT[k]);
      else root.style.removeProperty(k); // dark = each page's own colours
    });
    if (a.contrast) {
      var hc = theme === "light" ? HC_LIGHT : HC_DARK;
      Object.keys(hc).forEach(function (k) { root.style.setProperty(k, hc[k]); });
    }
    root.setAttribute("data-glass", a.glass ? "1" : "0");
    root.setAttribute("data-bold", a.bold ? "1" : "0");
    root.setAttribute("data-contrast", a.contrast ? "1" : "0");
    root.setAttribute("data-motion", a.reduceMotion ? "reduce" : "normal");
    var z = parseFloat(a.textSize) || 1;
    root.style.zoom = z === 1 ? "" : String(z);
    root.setAttribute("data-zoom", z > 1 ? "1" : "0");
    root.setAttribute("data-zoomlevel", String(z));

    var hex = ACCENT[a.accent] || ACCENT.teal;
    var r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16);
    var dim = "rgba(" + r + "," + g + "," + b + ",0.14)";
    root.style.setProperty("--teal", hex);
    root.style.setProperty("--accent", hex);
    root.style.setProperty("--teal-dim", dim);
    root.style.setProperty("--accent-dim", dim);

    if (opts && opts.persist) {
      try {
        localStorage.setItem(KEY, JSON.stringify(a));
        localStorage.setItem("geonexa_accent", a.accent);
      } catch (_) {}
    }
  }

  // Open connections to Supabase and the CDNs early, in parallel with page parsing
  ["https://ogwckglzluhjwmucrodb.supabase.co", "https://unpkg.com", "https://cdn.jsdelivr.net"].forEach(function (h) {
    try { var l = document.createElement("link"); l.rel = "preconnect"; l.href = h; l.crossOrigin = ""; document.head.appendChild(l); } catch (_) {}
  });

  window.GeoTheme = { apply: apply, read: read, defaults: DEFAULTS };

  // 1. Instantly from cache (no flash)
  apply(read());

  // 2. Follow the device when theme = "system"
  if (window.matchMedia) {
    var mq = matchMedia("(prefers-color-scheme: light)");
    var onChange = function () { if (current && current.theme === "system") apply(current); };
    if (mq.addEventListener) mq.addEventListener("change", onChange);
    else if (mq.addListener) mq.addListener(onChange);
  }

  // 3. Another tab/page saved new settings → update this one live
  window.addEventListener("storage", function (e) {
    if (e.key === KEY) apply(read());
  });

  // 4. Refresh from the database (covers changes made on another device)
  function syncFromServer() {
    try {
      if (!window.supabaseClient) return;
      supabaseClient.auth.getSession().then(function (res) {
        var session = res && res.data && res.data.session;
        if (!session) return;
        return supabaseClient.from("profiles").select("preferences").eq("id", session.user.id).single()
          .then(function (r) {
            if (r.error || !r.data) return;
            var a = r.data.preferences && r.data.preferences.appearance;
            if (a) apply(a, { persist: true });
          });
      }).catch(function () {});
    } catch (_) {}
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", syncFromServer);
  else syncFromServer();
})();

// Display font for headings (one request, swaps in when ready)
(function () {
  try {
    var l = document.createElement("link"); l.rel = "stylesheet";
    l.href = "https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,600;12..96,700&display=swap";
    document.head.appendChild(l);
  } catch (_) {}
})();
