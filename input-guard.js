// GeoNEXA AI — basic form safety: every text box gets a sensible length limit (unless the page set one),
// and links that open a new tab can't control the page that opened them.
(function () {
  function fix(root) {
    (root || document).querySelectorAll("input,textarea").forEach(function (e) {
      if (e.hasAttribute("maxlength")) return;
      var t = (e.getAttribute("type") || "text").toLowerCase();
      if (t === "textarea" || e.tagName === "TEXTAREA") e.setAttribute("maxlength", "4000");
      else if (t === "password") e.setAttribute("maxlength", "128");
      else if (t === "email") e.setAttribute("maxlength", "254");
      else if (["text", "search", "tel", "url"].indexOf(t) >= 0) e.setAttribute("maxlength", "300");
    });
    (root || document).querySelectorAll("a[target=_blank]").forEach(function (a) {
      var r = (a.getAttribute("rel") || "").split(/\s+/);
      if (r.indexOf("noopener") < 0) r.push("noopener"); if (r.indexOf("noreferrer") < 0) r.push("noreferrer");
      a.setAttribute("rel", r.join(" ").trim());
    });
  }
  function start() { fix(); try { new MutationObserver(function () { fix(); }).observe(document.body, { childList: true, subtree: true }); } catch (_) {} }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
