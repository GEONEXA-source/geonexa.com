// GeoNEXA — shows how many approvals are waiting on the "Approvals" link in the admin sidebar.
(function () {
  "use strict";
  async function tick() {
    var el = document.querySelector("[data-gx-badge]"); if (!window.supabaseClient || (!el && !document.querySelector("[data-gx-badge-reports]"))) return;
    if (!el) el = document.createElement("span");
    try {
      var r = await window.supabaseClient.rpc("admin_approvals_counts");
      var n = r && r.data && Number(r.data.total) || 0;
      el.textContent = n > 99 ? "99+" : String(n); el.classList.toggle("on", n > 0);
      window.dispatchEvent(new CustomEvent("gx-approvals", { detail: r && r.data }));
    } catch (_) {}
    var rb = document.querySelector("[data-gx-badge-reports]");
    try {
      if (!rb) return;
      var q = await window.supabaseClient.rpc("admin_reports_open_count"), c = q && !q.error && Number(q.data) || 0;
      rb.textContent = c > 99 ? "99+" : String(c); rb.classList.toggle("on", c > 0);
    } catch (_) {}
  }
  window.gxApprovalsRefresh = tick;
  window.addEventListener("load", async function () {
    var n = 0; while (!window.supabaseClient && n++ < 60) await new Promise(function (r) { setTimeout(r, 100); });
    tick(); setInterval(tick, 60000);
  });
})();
