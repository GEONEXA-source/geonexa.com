// GeoNEXA — shows each person only the menu links they may use. (The real protection is in the database; this just keeps menus tidy.)
(function () {
  "use strict";
  // the Staff area link is only for staff: hidden by default, shown only once the database confirms it
  function hideStaffOnly() { document.querySelectorAll('[data-perm="staffonly"]').forEach(function (el) { el.style.display = "none"; }); }
  hideStaffOnly();
  async function run() {
    var n = 0; while (!window.supabaseClient && n++ < 60) await new Promise(function (r) { setTimeout(r, 100); });
    var sb = window.supabaseClient; if (!sb) return;
    var r = await sb.rpc("gx_my_access"); var a = (r && r.data) || null; if (!a) { hideStaffOnly(); return; }
    window.GX_ACCESS = a;
    var perms = a.perms || [];
    document.querySelectorAll("[data-perm]").forEach(function (el) {
      var p = el.getAttribute("data-perm"), ok = a.full ? p !== "staffonly" : p === "staffonly" ? perms.length > 0 : perms.indexOf(p) >= 0;
      if (!ok) el.style.display = "none";
    });
    var s = document.getElementById("navStaff"); if (s && !a.full && perms.length) s.style.display = "";
    window.dispatchEvent(new CustomEvent("gx-access", { detail: a }));
  }
  window.addEventListener("load", run);
})();
