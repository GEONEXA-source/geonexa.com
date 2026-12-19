document.addEventListener("DOMContentLoaded", init);
let isOwner = false;

async function init(){
  if(window.showLoader) showLoader("Checking access…");
  const { data, error } = await supabaseClient.auth.getSession();
  if(error || !data.session){ location.href = "owner-login.html"; return; }

  const { data: prof, error: profErr } = await supabaseClient
    .from("profiles").select("is_owner").eq("id", data.session.user.id).single();
  let ownerLock = false;
  try { const os = await supabaseClient.rpc("gx_owner_status"); ownerLock = !!(os.data && os.data.me_owner); } catch (_) {}

  if(!ownerLock && (profErr || !prof?.is_owner)){
    if(window.hideLoader) hideLoader();
    await supabaseClient.auth.signOut();
    location.href = "owner-login.html";
    return;
  }
  isOwner = true;

  await refreshStatus();
  document.getElementById("activateBtn").addEventListener("click", () => setMode(false));
  document.getElementById("deactivateBtn").addEventListener("click", () => setMode(true));
  if(window.hideLoader) hideLoader();
}

async function refreshStatus(){
  const { data, error } = await supabaseClient.rpc("get_site_status");
  if(error) return;
  const row = Array.isArray(data) ? data[0] : data;
  const live = !row?.maintenance_mode;
  const statusEl = document.getElementById("statusText");
  statusEl.textContent = live ? "● Site is LIVE" : "● Site is in MAINTENANCE MODE";
  statusEl.style.color = live ? "#14b8a6" : "#f87171";
  document.getElementById("msgInput").value = row?.maintenance_message || "";
}

async function setMode(deactivate){
  if(!isOwner) return;
  const msg = document.getElementById("msgInput").value.trim();
  if(window.showLoader) showLoader(deactivate ? "Deactivating site…" : "Reactivating site…");

  // Force a fresh session before calling the RPC — a tab left open a
  // while can hold a stale token that getSession() alone won't catch,
  // and that's what causes "Not authenticated" here.
  const { data: refreshed, error: refreshErr } = await supabaseClient.auth.refreshSession();
  if(refreshErr || !refreshed?.session){
    if(window.hideLoader) hideLoader();
    alert("Your session expired. Please log in again.");
    location.href = "owner-login.html";
    return;
  }

  const { error } = await supabaseClient.rpc("owner_set_maintenance_mode", {
    p_active: deactivate,
    p_message: msg || null
  });

  if(window.hideLoader) hideLoader();

  if(error){
    if(String(error.message || "").toLowerCase().includes("not authenticated") ||
       String(error.message || "").toLowerCase().includes("not authorized")){
      alert("Your session expired. Please log in again.");
      location.href = "owner-login.html";
      return;
    }
    alert("Error: " + error.message);
    return;
  }
  await refreshStatus();
}

document.addEventListener("DOMContentLoaded", function () {
  var list = document.getElementById("emList"), email = document.getElementById("emEmail"), add = document.getElementById("emAdd");
  if (!list) return;
  function esc(s) { var d = document.createElement("div"); d.textContent = String(s == null ? "" : s); return d.innerHTML; }
  async function load() {
    var r = await supabaseClient.rpc("owner_emergency_list");
    if (r.error) { list.textContent = "Run run-emergency-off.sql first."; return; }
    var rows = r.data || [];
    list.innerHTML = rows.length ? rows.map(function (x) { return '<div style="display:flex;justify-content:space-between;gap:8px;padding:8px 0;border-top:1px solid #1d2a38"><span>' + esc(x.email) + '</span><a href="#" data-e="' + esc(x.email) + '" style="color:#f87171">Remove</a></div>'; }).join("") : "<span style='color:#6b7c8d'>None yet.</span>";
  }
  add.addEventListener("click", async function () {
    var v = email.value.trim(); if (!v) return;
    var r = await supabaseClient.rpc("owner_emergency_set", { p_email: v, p_on: true });
    if (r.error) alert(r.error.message); else { email.value = ""; load(); }
  });
  list.addEventListener("click", async function (e) {
    var a = e.target.closest("a[data-e]"); if (!a) return; e.preventDefault();
    var r = await supabaseClient.rpc("owner_emergency_set", { p_email: a.dataset.e, p_on: false });
    if (r.error) alert(r.error.message); else load();
  });
  setTimeout(load, 1200);
});
