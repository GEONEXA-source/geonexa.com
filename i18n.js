/* GeoNEXA AI — site-wide language switcher (English / Kinyarwanda / Français).
   Translates by matching visible English text against GX_DICT (i18n-dict.js), so no per-page markup is needed.
   Works on text nodes, placeholders, titles and aria-labels, and keeps up with content the pages add later. */
(function () {
  "use strict";
  var LANGS = { en: "English", rw: "Kinyarwanda", fr: "Français" };
  var IDX = { rw: 0, fr: 1 };
  var SKIP = { SCRIPT: 1, STYLE: 1, NOSCRIPT: 1, TEXTAREA: 1, CODE: 1, PRE: 1 };
  var ATTRS = ["placeholder", "title", "aria-label"];
  var lang = "en";
  var nodeMap = new WeakMap();   // text node -> {orig, out}
  var attrMap = new WeakMap();   // element -> {attr: {orig,out}}
  var busy = false;

  function readLang() {
    try {
      var l = localStorage.getItem("gx_lang") || localStorage.getItem("geonexa_lang");
      if (!l) { var p = JSON.parse(localStorage.getItem("gx_prefs") || "{}"); l = p.language; }
      if (l && LANGS[l]) return l;
    } catch (_) {}
    return "en";
  }

  /* translate one trimmed string; returns translation or null */
  function tr(s) {
    var D = window.GX_DICT || {}, i = IDX[lang];
    if (i === undefined) return null;
    var m = s.match(/^([^\p{L}\p{N}]*)([\s\S]*?)([\s→➤]*)$/u);
    var pre = m[1], core = m[2], suf = m[3];
    var hit = D[s]; if (hit) return hit[i];
    hit = D[core]; if (hit) return pre + hit[i] + suf;
    var R = window.GX_RULES || [];
    for (var r = 0; r < R.length; r++) if (R[r][0].test(core)) return pre + core.replace(R[r][0], R[r][1 + i]) + suf;
    var seps = [" — ", " · ", " | "];
    for (var k = 0; k < seps.length; k++) {
      if (core.indexOf(seps[k]) > 0) {
        var parts = core.split(seps[k]), any = false;
        var out = parts.map(function (p) { var t = tr(p.trim()); if (t) { any = true; return t; } return p; });
        if (any) return pre + out.join(seps[k]) + suf;
      }
    }
    return null;
  }

  function convert(orig) {
    if (lang === "en") return orig;
    var lead = orig.match(/^\s*/)[0], trail = orig.match(/\s*$/)[0];
    var core = orig.trim().replace(/\s+/g, " ");
    if (!core) return orig;
    var t = tr(core);
    return t ? lead + t + trail : orig;
  }

  function doText(n) {
    var rec = nodeMap.get(n), cur = n.nodeValue;
    if (!rec) { rec = { orig: cur, out: cur }; nodeMap.set(n, rec); }
    else if (cur !== rec.out) { rec.orig = cur; }          // page changed it: new original
    var out = convert(rec.orig);
    rec.out = out;
    if (n.nodeValue !== out) n.nodeValue = out;
  }

  function doAttrs(el) {
    var rec = attrMap.get(el); if (!rec) { rec = {}; attrMap.set(el, rec); }
    for (var i = 0; i < ATTRS.length; i++) {
      var a = ATTRS[i]; if (!el.hasAttribute(a)) continue;
      var cur = el.getAttribute(a), r = rec[a];
      if (!r) r = rec[a] = { orig: cur, out: cur };
      else if (cur !== r.out) r.orig = cur;
      var out = convert(r.orig); r.out = out;
      if (cur !== out) el.setAttribute(a, out);
    }
  }

  function walk(root) {
    if (!root) return;
    if (root.nodeType === 3) { if (root.parentNode && !SKIP[root.parentNode.nodeName]) doText(root); return; }
    if (root.nodeType !== 1 || SKIP[root.nodeName] || root.hasAttribute("data-no-i18n")) return;
    doAttrs(root);
    var c = root.firstChild;
    while (c) { walk(c); c = c.nextSibling; }
  }

  function doTitle() {
    if (!document.title) return;
    var rec = doTitle.rec; if (!rec) rec = doTitle.rec = { orig: document.title, out: document.title };
    else if (document.title !== rec.out) rec.orig = document.title;
    rec.out = convert(rec.orig);
    if (document.title !== rec.out) document.title = rec.out;
  }

  function run(root) { busy = true; try { walk(root || document.body); doTitle(); } finally { busy = false; } }

  var obs;
  function observe() {
    if (obs || !window.MutationObserver) return;
    var pending = false, queue = [];
    obs = new MutationObserver(function (muts) {
      if (busy || lang === "en") return;
      for (var i = 0; i < muts.length; i++) {
        var m = muts[i];
        if (m.type === "characterData") queue.push(m.target);
        else if (m.type === "attributes") queue.push(m.target);
        else for (var j = 0; j < m.addedNodes.length; j++) queue.push(m.addedNodes[j]);
      }
      if (pending) return; pending = true;
      (window.requestAnimationFrame || setTimeout)(function () {
        pending = false; var q = queue; queue = [];
        busy = true;
        try { q.forEach(function (n) { if (n.nodeType === 3) { if (n.parentNode) walk(n); } else if (n.nodeType === 1) { if (n.isConnected) walk(n); } }); doTitle(); }
        finally { busy = false; }
      });
    });
    obs.observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  }

  function syncSwitchers() {
    var s = document.querySelectorAll("#languageSwitcher, #fldLanguage, .gx-lang-select");
    for (var i = 0; i < s.length; i++) if (s[i].value !== lang) s[i].value = lang;
  }

  function set(l, opts) {
    if (!LANGS[l]) l = "en";
    lang = l;
    try { localStorage.setItem("gx_lang", l); localStorage.setItem("geonexa_lang", l); } catch (_) {}
    try { var p = JSON.parse(localStorage.getItem("gx_prefs") || "{}"); p.language = l; localStorage.setItem("gx_prefs", JSON.stringify(p)); } catch (_) {}
    document.documentElement.setAttribute("lang", l);
    run(document.body);
    syncSwitchers();
    if (!(opts && opts.silent)) {
      // save to the signed-in user's profile (best effort)
      try {
        var sb = window.supabaseClient;
        if (sb && sb.auth) sb.auth.getSession().then(function (r) {
          var u = r && r.data && r.data.session && r.data.session.user; if (!u) return;
          return sb.from("profiles").select("preferences").eq("id", u.id).single().then(function (q) {
            var prefs = Object.assign({}, (q.data && q.data.preferences) || {}, { language: l });
            return sb.from("profiles").update({ preferences: prefs }).eq("id", u.id);
          });
        }).catch(function () {});
      } catch (_) {}
    }
    try { window.dispatchEvent(new CustomEvent("gx-lang", { detail: l })); } catch (_) {}
  }

  /* little language pill on public pages that have no settings page */
  function addPill() {
    var f = (location.pathname.split("/").pop() || "index.html").replace(".html", "");
    if (["index", "", "login", "signup", "about", "verify-otp", "reset-password", "privacy", "terms", "refund"].indexOf(f) < 0) return;
    if (document.querySelector(".gx-lang-pill")) return;
    var w = document.createElement("label");
    w.className = "gx-lang-pill"; w.setAttribute("data-no-i18n", "");
    w.innerHTML = '<span aria-hidden="true">🌐</span><select class="gx-lang-select" aria-label="Language"></select>';
    var sel = w.querySelector("select");
    Object.keys(LANGS).forEach(function (k) { var o = document.createElement("option"); o.value = k; o.textContent = LANGS[k]; sel.appendChild(o); });
    sel.value = lang;
    sel.addEventListener("change", function () { set(sel.value); });
    document.body.appendChild(w);
  }

  function init() {
    lang = readLang();
    document.documentElement.setAttribute("lang", lang);
    addPill();
    var sw = document.getElementById("languageSwitcher");
    if (sw) sw.addEventListener("change", function () { set(sw.value); });
    var fld = document.getElementById("fldLanguage");
    if (fld) fld.addEventListener("change", function () { set(fld.value); });
    if (lang !== "en") run(document.body);
    syncSwitchers();
    observe();
  }

  window.GX_I18N = { set: set, get: function () { return lang; }, languages: LANGS, refresh: function () { run(document.body); } };
  window.geonexaSetLanguage = set;

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
