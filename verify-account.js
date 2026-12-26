let session = null;
let profession = "engineer"; // default; overridden below from the account's chosen role

document.addEventListener("DOMContentLoaded", init);

async function init() {
  const { data } = await supabaseClient.auth.getSession();
  if (!data.session) { location.href = "login.html"; return; }
  session = data.session;

  const { data: profile } = await supabaseClient
    .from("profiles")
    .select("role, user_type")
    .eq("id", session.user.id)
    .single();

  const role = (profile?.role || profile?.user_type || "").toLowerCase();
  profession = role === "notary" ? "notary" : "engineer";
  document.getElementById("professionLabel").textContent = profession === "notary" ? "notary" : "engineer";

  document.getElementById("submitBtn").addEventListener("click", submitVerification);
  const go = () => { location.href = "dashboard.html"; };
  document.getElementById("skipBtn").addEventListener("click", go);
  const s2 = document.getElementById("skipBtn2"); if (s2) s2.addEventListener("click", go);
  document.getElementById("fDoc").addEventListener("change", (e) => {
    const f = e.target.files[0];
    document.getElementById("dropTitle").textContent = f ? f.name : "Tap to choose a file";
    document.getElementById("dropSub").textContent = f ? (f.size / 1048576).toFixed(1) + " MB · tap to change" : "PDF, JPG or PNG · max 10 MB";
    document.getElementById("dropBox").classList.toggle("has", !!f);
  });
  checkExistingStatus();
}

async function checkExistingStatus() {
  const { data } = await supabaseClient
    .from("professional_verifications")
    .select("status, created_at, rejection_reason")
    .eq("user_id", session.user.id)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!data) return; // no submission yet — show the upload form

  if (data.status === "approved") {
    showPending("✓", "Your account is verified! Taking you to set up your public profile…", "#22e0ab");
    setTimeout(() => { window.location.href = "professional-profile-setup.html"; }, 1800);
  } else if (data.status === "rejected") {
    document.getElementById("uploadSection").style.display = "block";
    document.getElementById("statusMsg").textContent = "Your last submission was rejected" + (data.rejection_reason ? `: ${data.rejection_reason}` : "") + ". You can submit again below.";
    document.getElementById("statusMsg").style.color = "#ff6b6b";
  } else {
    showPending("⏳", "Your document is under review. This typically takes 24–48 hours — check back here anytime.", "#8b99a6");
  }
}

function showPending(icon, text, color) {
  document.getElementById("uploadSection").style.display = "none";
  document.getElementById("pendingSection").style.display = "block";
  document.getElementById("pendingIcon").textContent = icon;
  document.getElementById("pendingText").textContent = text;
  document.getElementById("pendingText").style.color = color;
}

async function submitVerification() {
  const fileInput = document.getElementById("fDoc");
  const statusEl = document.getElementById("statusMsg");
  const btn = document.getElementById("submitBtn");
  const file = fileInput.files[0];

  if (!file) {
    statusEl.textContent = "Please choose a file first.";
    statusEl.style.color = "#ff6b6b";
    return;
  }

  const okType = /\.(pdf|jpe?g|png|webp)$/i.test(file.name);
  if (!okType) { statusEl.textContent = "Please choose a PDF, JPG or PNG file."; statusEl.style.color = "#ff6b6b"; return; }
  if (file.size > 10 * 1048576) { statusEl.textContent = "That file is over 10 MB. Please choose a smaller one."; statusEl.style.color = "#ff6b6b"; return; }

  btn.disabled = true;
  btn.textContent = "Uploading…";
  statusEl.textContent = "";

  try {
    const ext = (file.name.split(".").pop() || "pdf").toLowerCase().replace(/[^a-z0-9]/g, "");
    const path = `${session.user.id}/${profession}-${Date.now()}.${ext}`;

    const { error: uploadErr } = await supabaseClient.storage
      .from("verification-docs")
      .upload(path, file, { contentType: file.type || undefined, upsert: false });
    if (uploadErr) throw uploadErr;

    const { error: insertErr } = await supabaseClient
      .from("professional_verifications")
      .insert({ user_id: session.user.id, profession, document_url: path });
    if (insertErr) throw insertErr;

    showPending("⏳", "Submitted! Your document is under review — this typically takes 24–48 hours.", "#8b99a6");
  } catch (err) {
    const m = String(err && err.message || err);
    statusEl.textContent = /bucket not found/i.test(m) ? "Upload is not set up yet. Ask the admin to run verification.sql in Supabase, then try again."
      : /row-level security|violates|not authorized|permission/i.test(m) ? "You are not allowed to submit this (" + m + "). If you already have a pending request, wait for its review."
      : /duplicate|already/i.test(m) ? "You already have a document waiting for review."
      : "Failed: " + m;
    statusEl.style.color = "#ff6b6b";
    btn.disabled = false;
    btn.textContent = "Upload & Submit for Review";
  }
}
