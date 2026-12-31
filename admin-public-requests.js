// GeoNEXA — admin list of home-page help requests. Needs supabase/public-requests.sql.
(function () {
  "use strict";
  var sb, $ = function (id) { return document.getElementById(id); };
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  var ST = { new: "New", in_progress: "In progress", done: "Done", declined: "Declined" };
  function paint(rows) {
    if (!rows.length) { $("prList").innerHTML = "<div class='au-m'>No requests yet.</div>"; return; }
    $("prList").innerHTML = rows.map(function (r) {
      var tel = String(r.phone).replace(/[^0-9+]/g, ""), wa = tel.replace(/^\+/, "").replace(/^0/, "250");
      return "<div class='au-row'><b>" + esc(r.full_name) + " — " + esc(r.service) + "</b>" +
        "<div class='au-m'>" + esc(r.district || "") + " · " + new Date(r.created_at).toLocaleString() + "</div>" +
        "<div>" + esc(r.message) + "</div>" +
        "<div class='au-m'><a href='tel:" + esc(tel) + "'>Call " + esc(r.phone) + "</a> · <a href='https://wa.me/" + esc(wa) + "' target='_blank' rel='noopener'>WhatsApp</a>" + (r.lat != null ? " · <a href='https://www.google.com/maps?q=" + r.lat + "," + r.lng + "' target='_blank' rel='noopener'>📍 Map</a>" : "") + "</div>" +
        "<div><select data-id='" + r.id + "'>" + Object.keys(ST).map(function (k) { return "<option value='" + k + "'" + (k === r.status ? " selected" : "") + ">" + ST[k] + "</option>"; }).join("") + "</select></div></div>";
    }).join("");
  }
  async function load() {
    var r = await sb.rpc("admin_public_requests", { p_limit: 200 });
    if (r.error) { $("prList").innerHTML = "<div class='au-m' style='color:#ff6b78'>" + esc(/function|exist|schema/i.test(r.error.message) ? "Not set up yet. Run supabase/public-requests.sql in Supabase." : r.error.message) + "</div>"; return; }
    paint(r.data || []);
  }
  document.addEventListener("change", async function (e) {
    var t = e.target; if (!t.dataset || !t.dataset.id) return;
    var r = await sb.rpc("admin_set_public_request_status", { p_id: Number(t.dataset.id), p_status: t.value });
    if (r.error) alert(r.error.message);
  });
  window.addEventListener("load", async function () {
    var n = 0; while (!window.supabaseClient && n++ < 60) await new Promise(function (r) { setTimeout(r, 100); });
    sb = window.supabaseClient; if (!sb) { $("prList").textContent = "Could not connect. Refresh."; return; }
    var s = await sb.auth.getSession(); if (!s.data.session) { location.href = "login.html"; return; }
    var h = $("hamb"); if (h) h.onclick = function () { $("sidebar").classList.toggle("open"); };
    load();
  });
})();
