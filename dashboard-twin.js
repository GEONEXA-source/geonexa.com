/* Dashboard command-centre layout: moves existing panels into two floating columns over the full-screen map. Desktop only. */
(function () {
  var mq = window.matchMedia("(min-width: 1200px)");
  if (!mq.matches) { mq.addEventListener && mq.addEventListener("change", function (e) { if (e.matches) location.reload(); }); return; }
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
