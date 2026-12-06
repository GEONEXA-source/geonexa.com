// GeoNEXA AI — tap a profile photo to see it full size (tap anywhere or press Esc to close).
(function () {
  if (window.__gxPhoto) return; window.__gxPhoto = 1;
  var css = document.createElement("style");
  css.textContent = ".gx-pv{position:fixed;inset:0;z-index:100000;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:24px;background:rgba(5,9,14,.88);-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);opacity:0;transition:opacity .18s}" +
    ".gx-pv.show{opacity:1}.gx-pv img{max-width:min(92vw,560px);max-height:78vh;width:auto;height:auto;border-radius:20px;object-fit:contain;box-shadow:0 30px 80px rgba(0,0,0,.7);transform:scale(.94);transition:transform .2s}" +
    ".gx-pv.show img{transform:scale(1)}.gx-pv b{color:#f3f6f8;font:600 15px Inter,system-ui,sans-serif}" +
    ".gx-pv button{position:absolute;top:16px;right:16px;width:42px;height:42px;border-radius:50%;border:1px solid rgba(255,255,255,.2);background:rgba(255,255,255,.1);color:#fff;font-size:18px;cursor:pointer}" +
    ".avatar img,.avatar-lg img,#mHeadAv img,#mHeadAv .m-av img,.m-row .m-av img{cursor:zoom-in}";
  document.head.appendChild(css);
  var box = null;
  function close() { if (!box) return; var b = box; box = null; b.classList.remove("show"); setTimeout(function () { b.remove(); }, 180); }
  function open(src, name) {
    close();
    box = document.createElement("div"); box.className = "gx-pv"; box.setAttribute("role", "dialog"); box.setAttribute("aria-label", "Profile photo");
    var big = src.replace(/([?&])t=\d+/, "$1t=0");
    box.innerHTML = '<button type="button" aria-label="Close">✕</button><img alt=""><b></b>';
    box.querySelector("img").src = big; box.querySelector("b").textContent = name || "";
    box.addEventListener("click", close);
    document.body.appendChild(box); requestAnimationFrame(function () { box.classList.add("show"); });
  }
  document.addEventListener("click", function (e) {
    var img = e.target && e.target.closest && e.target.closest("img");
    if (!img || !img.closest(".avatar, .avatar-lg, #mHeadAv, .m-row .m-av")) return;
    if (img.closest(".m-conv")) return;                 // in the chat list a tap opens the chat
    if (!img.src || /logo\.png/.test(img.src)) return;
    e.preventDefault(); e.stopPropagation();
    var nm = (document.getElementById("avatarLgName") || document.getElementById("mTitle") || {}).textContent || img.alt || "";
    open(img.src, nm === "Profile photo" ? "" : nm);
  }, true);
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") close(); });
})();
