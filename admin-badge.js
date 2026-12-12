// GeoNEXA — shows how many approvals are waiting on the "Approvals" link in the admin sidebar.
(function () {
  "use strict";
  async function tick() {
    var el = document.querySelector("[data-gx-badge]"); if (!el || !window.supabaseClient) return;
    try {
      var r = await window.supabaseClient.rpc("admin_approvals_counts");
      var n = r && r.data && Number(r.data.total) || 0;
      el.textContent = n > 99 ? "99+" : String(n); el.classList.toggle("on", n > 0);
      window.dispatchEvent(new CustomEvent("gx-approvals", { detail: r && r.data }));
    } catch (_) {}
  }
  window.gxApprovalsRefresh = tick;
  window.addEventListener("load", async function () {
    var n = 0; while (!window.supabaseClient && n++ < 60) await new Promise(function (r) { setTimeout(r, 100); });
    tick(); setInterval(tick, 60000);
  });
})();
