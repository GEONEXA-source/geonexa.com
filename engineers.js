function esc(s) { const d = document.createElement("div"); d.textContent = s ?? ""; return d.innerHTML; }
let currentUserId = null;

document.addEventListener("DOMContentLoaded", async () => {
  const { data } = await supabaseClient.auth.getSession();
  if (!data.session) { location.href = "login.html"; return; }
  currentUserId = data.session.user.id;

  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
      document.querySelectorAll(".tab-pane").forEach((p) => p.classList.remove("active"));
      btn.classList.add("active");
      document.getElementById("pane-" + btn.dataset.tab).classList.add("active");
    });
  });

  document.getElementById("vDoc").addEventListener("change", (e) => {
    const f = e.target.files[0];
    document.getElementById("vDropTitle").textContent = f ? f.name : "Tap to choose your document";
    document.getElementById("vDropSub").textContent = f ? (f.size / 1048576).toFixed(1) + " MB · tap to change" : "PDF, JPG or PNG · max 10 MB";
  });
  document.getElementById("goVerifyBtn").addEventListener("click", submitVerificationHere);

  loadEngineers();
  loadMyVerificationStatus();
});

async function loadEngineers() {
  const grid = document.getElementById("engineerGrid");
  const { data, error } = await supabaseClient.rpc("get_verified_engineers");

  if (error) { grid.innerHTML = `<div class="empty-state"><p>Couldn't load engineers.</p></div>`; return; }

  if (!data || data.length === 0) {
    grid.innerHTML = `<div class="empty-state"><p>No verified engineers listed yet.</p></div>`;
    return;
  }

  grid.innerHTML = data.map((e) => `
    <div class="card">
      <div class="e-name">👷 ${esc(e.full_name || "Engineer")}</div>
      ${(e.district || e.sector || e.province) ? `<div class="e-row">📍 ${esc([e.sector, e.district || e.province].filter(Boolean).join(", "))}</div>` : ""}
      ${e.phone ? `<div class="e-row">📞 ${esc(e.phone)}</div>` : ""}
      ${e.email ? `<div class="e-row">✉️ ${esc(e.email)}</div>` : ""}
      ${e.bio ? `<div class="e-row" style="margin-top:6px;color:var(--text);">${esc(e.bio)}</div>` : ""}
      <a class="btn-msg" href="messages.html${e.id ? "?to=" + encodeURIComponent(e.id) : ""}" style="display:inline-block;margin-top:10px;padding:8px 14px;border-radius:9px;background:rgba(34,224,171,.14);color:var(--accent);font-weight:700;font-size:12.5px;">💬 Message</a>
      <div class="gxr-row"><button type="button" class="gxr-link" data-rep="${esc(e.id)}" data-nm="${esc(e.full_name || "this account")}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 22V4"/><path d="M4 4h13l-2 4 2 4H4"/></svg>Report</button><button type="button" class="gxr-link gxr-block" data-blk="${esc(e.id)}" data-nm="${esc(e.full_name || "this person")}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/></svg>Block</button></div>
    </div>
  `).join("");
}

// This reads the real professional_verifications table (not the old,
// now-renamed engineer_verifications table) so it reflects the actual
// admin review status instead of silently failing against a table that
// no longer exists.
async function loadMyVerificationStatus() {
  const el = document.getElementById("verificationStatusDisplay");
  const { data, error } = await supabaseClient
    .from("professional_verifications")
    .select("status, created_at, rejection_reason, profession")
    .eq("user_id", currentUserId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error || !data) { el.textContent = ""; return; }

  const labels = { pending: "⏳ Pending review", approved: "✓ Approved", rejected: "✕ Rejected" };
  el.textContent = `Latest submission (${data.profession}): ${labels[data.status] || data.status}` + (data.rejection_reason ? ` — ${data.rejection_reason}` : "");
  const b = document.getElementById("goVerifyBtn");
  const drop = document.getElementById("vDrop");
  if (b && data.status === "pending") { b.disabled = true; b.textContent = "⏳ Your document is under review"; if (drop) drop.style.display = "none"; }
  else if (b && data.status === "approved") { b.dataset.mode = "profile"; b.disabled = false; b.textContent = "✓ Verified — edit my public profile"; if (drop) drop.style.display = "none"; }
  else if (b && data.status === "rejected") { b.disabled = false; b.textContent = "Upload a new document"; if (drop) drop.style.display = "block"; }
}

document.addEventListener("click", (ev) => {
  const t = ev.target; if (!t || !t.dataset || !window.GXReport) return;
  if (t.dataset.rep) GXReport.open({ type: "account", id: t.dataset.rep, label: t.dataset.nm });
  else if (t.dataset.blk) GXReport.block(t.dataset.blk, t.dataset.nm, () => location.reload());
});


// Upload the verification document right here, in the Get Verified tab.
async function submitVerificationHere() {
  const btn = document.getElementById("goVerifyBtn"), msg = document.getElementById("vMsg");
  const say = (t, bad) => { msg.textContent = t; msg.style.color = bad ? "#ff6b6b" : "#22e0ab"; };
  if (btn.dataset.mode === "profile") { location.href = "professional-profile-setup.html"; return; }
  const file = document.getElementById("vDoc").files[0];
  if (!file) return say("Please choose a file first.", true);
  if (!/\.(pdf|jpe?g|png|webp)$/i.test(file.name)) return say("Please choose a PDF, JPG or PNG file.", true);
  if (file.size > 10 * 1048576) return say("That file is over 10 MB. Please choose a smaller one.", true);
  btn.disabled = true; const label = btn.textContent; btn.textContent = "Uploading…"; say("");
  try {
    const { data: prof } = await supabaseClient.from("profiles").select("role, user_type").eq("id", currentUserId).single();
    const r = String(prof?.role || prof?.user_type || "").toLowerCase();
    const profession = r === "notary" ? "notary" : "engineer";
    const ext = (file.name.split(".").pop() || "pdf").toLowerCase().replace(/[^a-z0-9]/g, "");
    const path = `${currentUserId}/${profession}-${Date.now()}.${ext}`;
    const up = await supabaseClient.storage.from("verification-docs").upload(path, file, { contentType: file.type || undefined, upsert: false });
    if (up.error) throw up.error;
    const ins = await supabaseClient.from("professional_verifications").insert({ user_id: currentUserId, profession, document_url: path });
    if (ins.error) throw ins.error;
    say("Submitted! Your document is under review — usually 24–48 hours.");
    document.getElementById("vDrop").style.display = "none";
    btn.textContent = "⏳ Your document is under review";
    loadMyVerificationStatus();
  } catch (err) {
    const m = String((err && err.message) || err);
    say(/bucket not found/i.test(m) ? "Upload is not set up yet. Ask the admin to run verification.sql in Supabase, then try again."
      : /already have a document|duplicate/i.test(m) ? "You already have a document waiting for review."
      : /row-level security|not authorized|permission/i.test(m) ? "You are not allowed to submit this (" + m + ")."
      : "Upload failed: " + m, true);
    btn.disabled = false; btn.textContent = label;
  }
}
