(async function () {
  var sb = window.supabaseClient, st = document.getElementById("st"), b = document.getElementById("off"), m = document.getElementById("m");
  try {
    var s = await sb.auth.getSession();
    if (!s.data.session) { location.href = "login.html"; return; }
    async function refresh() {
      var r = await sb.rpc("gx_emergency_status"), d = r.data || {};
      if (!d.can_off) { st.textContent = "This account has no emergency access."; st.style.color = "#f87171"; b.disabled = true; return; }
      st.textContent = d.site_off ? "Site is OFF" : "Site is ON"; st.style.color = d.site_off ? "#f87171" : "#14b8a6"; b.disabled = !!d.site_off;
    }
    await refresh();
    b.addEventListener("click", async function () {
      if (!confirm("Turn the whole site OFF now?")) return;
      b.disabled = true; var r = await sb.rpc("site_emergency_off", { p_message: null });
      m.textContent = r.error ? r.error.message : "Done. The site is OFF. Tell the owner to turn it back on."; await refresh();
    });
  } catch (e) { st.textContent = "Could not check access."; }
})();
