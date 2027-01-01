// GeoNEXA — Watchlist: parcels the person follows (needs supabase/parcel-watch.sql).
document.addEventListener("DOMContentLoaded", async () => {
  const $ = (id) => document.getElementById(id), esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const hb = $("hamburgerBtn"), sb = $("sidebar"); if (hb && sb) hb.addEventListener("click", () => sb.classList.toggle("open"));
  const s = await supabaseClient.auth.getSession(); if (!s.data.session) { location.href = "login.html"; return; }
  const av = $("avatarInitial"); if (av) av.textContent = (s.data.session.user.email || "?").charAt(0).toUpperCase();
  async function load() {
    const r = await supabaseClient.rpc("my_watches"), list = $("savedList");
    if (r.error) { $("subtitle").textContent = "Unable to load"; list.innerHTML = `<div class="empty-state"><div class="icon">⚠️</div><p>${/my_watches|function|schema/i.test(r.error.message) ? "Parcel watch is not switched on yet. Ask the admin to run supabase/parcel-watch.sql." : esc(r.error.message)}</p></div>`; return; }
    const d = r.data || [];
    if (!d.length) { $("subtitle").textContent = "Nothing watched yet"; list.innerHTML = `<div class="empty-state"><div class="icon">🔔</div><p>Open a parcel on the map and tap "Watch this parcel". We'll tell you when it changes or is listed for sale.</p><a href="map-explorer.html" class="btn-solid-sm" style="text-decoration:none;">Open the map →</a></div>`; return; }
    $("subtitle").textContent = d.length + " parcel" + (d.length === 1 ? "" : "s") + " watched · checked every few hours";
    list.innerHTML = d.map((w) => {
      const sn = w.snap || {}, listed = sn.listings > 0;
      return `<div class="parcel-card"><div><div class="parcel-title">${esc(w.upi)}</div><div class="parcel-sub">${esc(w.label || "")}</div>
        <div class="parcel-saved-date">Watching since ${new Date(w.created_at).toLocaleDateString()}${w.last_change ? " · last change " + new Date(w.last_change).toLocaleDateString() : " · no changes yet"}</div></div>
        ${listed ? `<span class="land-use-pill">For sale${sn.price ? " · " + esc(sn.price) : ""}</span>` : sn.land_use ? `<span class="land-use-pill">${esc(sn.land_use)}</span>` : ""}
        <div class="parcel-actions"><a class="btn-solid-sm" style="text-decoration:none" href="map-explorer.html?q=${encodeURIComponent(w.upi)}">Show on map →</a><button class="btn-danger" data-u="${esc(w.upi)}">Stop watching</button></div></div>`;
    }).join("");
    list.querySelectorAll("[data-u]").forEach((b) => b.onclick = async () => { b.disabled = true; await supabaseClient.rpc("unwatch_parcel", { p_upi: b.dataset.u }); load(); });
  }
  load();
});
