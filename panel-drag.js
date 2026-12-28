// GeoNEXA — lets the Map Explorer location panel be dragged anywhere on screen (mouse or finger).
(function () {
  var p = document.getElementById("locationPanel"); if (!p) return;
  var css = document.createElement("style");
  css.textContent =
    "#locationPanel .gx-grip{position:sticky;top:-16px;margin:-16px -16px 8px;padding:9px 0 7px;display:flex;justify-content:center;cursor:grab;touch-action:none;user-select:none;-webkit-user-select:none;background:inherit;border-radius:14px 14px 0 0;z-index:2}" +
    "#locationPanel .gx-grip i{width:44px;height:5px;border-radius:3px;background:rgba(255,255,255,.35)}" +
    "html[data-theme=light] #locationPanel .gx-grip i{background:rgba(0,0,0,.3)}" +
    "#locationPanel.gx-dragging .gx-grip{cursor:grabbing}#locationPanel.gx-dragging{transition:none!important}";
  document.head.appendChild(css);
  var g = document.createElement("div"); g.className = "gx-grip"; g.title = "Drag to move"; g.innerHTML = "<i></i>";
  p.insertBefore(g, p.firstChild);

  var sx, sy, ox, oy, drag = false;
  function start(e) {
    if (e.button != null && e.button !== 0) return;
    var par = p.offsetParent || document.body, pr = par.getBoundingClientRect(), r = p.getBoundingClientRect();
    p.style.transform = "none"; p.style.left = (r.left - pr.left) + "px"; p.style.top = (r.top - pr.top) + "px";
    ox = r.left - pr.left; oy = r.top - pr.top; sx = e.clientX; sy = e.clientY; drag = true;
    p.classList.add("gx-dragging");
    try { g.setPointerCapture(e.pointerId); } catch (_) {}
    e.preventDefault();
  }
  function move(e) {
    if (!drag) return;
    var par = p.offsetParent || document.body, pr = par.getBoundingClientRect();
    var x = ox + e.clientX - sx, y = oy + e.clientY - sy;
    var maxX = pr.width - 60, maxY = pr.height - 40;           // keep part of the panel on screen
    x = Math.min(Math.max(x, 60 - p.offsetWidth), maxX); y = Math.min(Math.max(y, 0), maxY);
    p.style.left = x + "px"; p.style.top = y + "px";
  }
  function end() { drag = false; p.classList.remove("gx-dragging"); }
  g.addEventListener("pointerdown", start); g.addEventListener("pointermove", move);
  g.addEventListener("pointerup", end); g.addEventListener("pointercancel", end);

  // closing the panel puts it back in the centre for next time
  new MutationObserver(function () {
    if (!p.classList.contains("open")) { p.style.left = ""; p.style.top = ""; p.style.transform = ""; }
  }).observe(p, { attributes: true, attributeFilter: ["class"] });
})();
