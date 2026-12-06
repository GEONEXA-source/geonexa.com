/* Dashboard command-centre layout: moves existing panels into two floating columns over the full-screen map. Desktop only. */
(function () {
  var mq = window.matchMedia("(min-width: 1200px)");
  if (!mq.matches) { mq.addEventListener && mq.addEventListener("change", function (e) { if (e.matches) location.reload(); }); mobile(); return; }
  /* Phones & tablets: same idea as the desktop command centre — the map fills the screen,
     the six numbers scroll along the top, everything else sits in a pull-up sheet above the bottom bar. */
  function mobile() {
    function go() {
      var main = document.querySelector(".main"); if (!main || document.body.classList.contains("twin-m")) return;
      var g2 = document.querySelectorAll(".grid-2 > .card"), g4 = document.querySelectorAll(".grid-4 > .card"), weather = document.getElementById("weatherCard");
      if (g2.length < 2 || g4.length < 4 || !weather) return;
      g2[0].classList.add("twin-map");
      var sheet = document.createElement("div"); sheet.id = "twinSheet";
      sheet.innerHTML = '<button type="button" class="ts-handle" aria-expanded="false" aria-label="Show dashboard panels"><i></i><span>Weather, quick actions &amp; insights</span><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 15 6-6 6 6"/></svg></button><div class="ts-body"></div>';
      var body = sheet.querySelector(".ts-body");
      [weather, g2[1], g4[0], g4[1], g4[2], g4[3]].forEach(function (e) { e.classList.add("twin-card"); body.appendChild(e); });
      main.appendChild(sheet);
      document.body.classList.add("twin-m");
      var h = sheet.querySelector(".ts-handle");
      function set(open) { sheet.classList.toggle("open", open); h.setAttribute("aria-expanded", open ? "true" : "false"); }
      h.addEventListener("click", function () { set(!sheet.classList.contains("open")); });
      var y0 = null;
      h.addEventListener("touchstart", function (e) { y0 = e.touches[0].clientY; }, { passive: true });
      h.addEventListener("touchend", function (e) {
        if (y0 == null) return; var dy = e.changedTouches[0].clientY - y0; y0 = null;
        if (dy < -30) { set(true); e.preventDefault(); } else if (dy > 30) { set(false); e.preventDefault(); }
      });
      // tapping the map folds the sheet away so the map is easy to use
      var map = document.getElementById("map"); if (map) map.addEventListener("pointerdown", function () { set(false); });
      [150, 600, 1500].forEach(function (t) { setTimeout(function () { window.dispatchEvent(new Event("resize")); }, t); });
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", go); else go();
  }
  function go() {
    var main = document.querySelector(".main"); if (!main || document.body.classList.contains("twin")) return;
    var g2 = document.querySelectorAll(".grid-2 > .card"), g4 = document.querySelectorAll(".grid-4 > .card"), weather = document.getElementById("weatherCard");
    if (g2.length < 2 || g4.length < 4 || !weather) return;
    var L = document.createElement("div"), R = document.createElement("div"); L.id = "twinLeft"; R.id = "twinRight";
    g2[0].classList.add("twin-map");
    [weather, g4[0], g4[1]].forEach(function (e) { e.classList.add("twin-card"); L.appendChild(e); });
    [g2[1], g4[2], g4[3]].forEach(function (e) { e.classList.add("twin-card"); R.appendChild(e); });
    main.appendChild(L); main.appendChild(R);
    document.body.classList.add("twin");
    mq.addEventListener && mq.addEventListener("change", function (e) { if (!e.matches) location.reload(); });
    [150, 600, 1500].forEach(function (t) { setTimeout(function () { window.dispatchEvent(new Event("resize")); }, t); });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", go); else go();
})();
