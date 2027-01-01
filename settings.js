var SAFE = (function(u){u=String(u||"");return /^https:\/\//i.test(u)?u.replace(/"/g,"%22").replace(/</g,"%3C").replace(/>/g,"%3E"):"";});
// GeoNEXA — Settings page logic
// Requires config.js to be loaded first (it defines `supabaseClient`)

let currentUserId = null;

document.addEventListener("DOMContentLoaded", async () => {
  if (window.showLoader) showLoader("Loading your settings…");
  const { data: { session }, error } = await supabaseClient.auth.getSession();
  if (error || !session) {
    if (window.hideLoader) hideLoader();
    window.location.href = "login.html";
    return;
  }

  currentUserId = session.user.id;

  wireTabs();
  wireSidebar();

  await loadProfile(session.user);
  await loadPreferences(session.user.id);
  await loadAppearance(session.user.id);
  await loadNotifications(session.user.id);
  if (window.hideLoader) hideLoader();

  const form = document.getElementById("accountForm");
  if (form) form.addEventListener("submit", handleSave);

  wirePreferences();
  wireAppearance();
  wireNotifications();
  wireSecurity();
  wireAvatarUpload();
});

// ---------- Tabs ----------
function wireTabs() {
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
      document.querySelectorAll(".tab-pane").forEach((p) => p.classList.remove("active"));
      btn.classList.add("active");
      document.getElementById("pane-" + btn.dataset.tab).classList.add("active");
    });
  });
}

function wireSidebar() {
  const hamburgerBtn = document.getElementById("hamburgerBtn");
  const sidebar = document.getElementById("sidebar");
  if (hamburgerBtn && sidebar) {
    hamburgerBtn.addEventListener("click", () => sidebar.classList.toggle("open"));
  }
}

// ---------- Load profile ----------
async function loadProfile(user) {
  document.getElementById("fldEmail").value = user.email;
  document.getElementById("avatarLgEmail").textContent = user.email;
  const notifyEmailAddr = document.getElementById("notifyEmailAddr");
  if (notifyEmailAddr) notifyEmailAddr.textContent = user.email;

  try {
    const { data: profile, error } = await supabaseClient
      .from("profiles")
      .select("full_name, role, phone_number, organization, country, is_subscribed, subscription_expires_at, avatar_url")
      .eq("id", user.id)
      .single();

    if (error) throw error;

    const name = profile.full_name || user.email;

    document.getElementById("fldFullName").value = profile.full_name || "";
    document.getElementById("fldOrganization").value = profile.organization || "";
    document.getElementById("fldPhone").value = profile.phone_number || "";
    document.getElementById("fldCountry").value = profile.country || "Rwanda";
    if (profile.role) document.getElementById("fldRole").value = profile.role;

    document.getElementById("profileName").textContent = name;
    document.getElementById("profileRole").textContent = profile.role || "User";
    document.getElementById("avatarLgName").textContent = name;
    setAvatarDisplay(name, profile.avatar_url);

    const notExpired = !profile.subscription_expires_at || new Date(profile.subscription_expires_at) > new Date();
    const isSubscribed = !!(profile.is_subscribed && notExpired);
    const pill = document.getElementById("tierPill");
    pill.textContent = isSubscribed ? ((profile.subscription_plan || "") === "trial" ? "✓ Free trial" : "✓ Subscribed") : "Free Tier";
    if (isSubscribed) pill.classList.add("subscribed");
  } catch (err) {
    console.error("Profile load failed:", err);
    document.getElementById("profileName").textContent = user.email;
    setAvatarDisplay(user.email, null);
    document.getElementById("tierPill").textContent = "Unable to load plan";
  }
}

// Renders either the uploaded photo (object-fit cover, fills the circle)
// or falls back to the first-letter initial exactly as before.
function setAvatarDisplay(name, avatarUrl) {
  const initial = (name || "?").charAt(0).toUpperCase();
  const targets = [
    document.getElementById("avatarInitial"),
    document.getElementById("avatarLg"),
  ];
  const rm = document.getElementById("avatarRemoveBtn");
  if (rm) rm.style.display = avatarUrl ? "" : "none";
  targets.forEach((el) => {
    if (!el) return;
    if (avatarUrl) {
      el.innerHTML = `<img src="${SAFE(avatarUrl)}" alt="Profile photo">`;
    } else {
      el.textContent = initial;
    }
  });
}

// ---------- Avatar upload ----------
function wireAvatarUpload() {
  const fileInput = document.getElementById("avatarFileInput");
  const pickBtn = document.getElementById("avatarPickBtn");
  const statusEl = document.getElementById("avatarUploadStatus");
  if (!fileInput || !pickBtn) return;

  pickBtn.addEventListener("click", () => fileInput.click());
  const avBig = document.getElementById("avatarLg");
  if (avBig) avBig.addEventListener("click", () => fileInput.click());
  const rmBtn = document.getElementById("avatarRemoveBtn");
  if (rmBtn) rmBtn.addEventListener("click", async () => {
    if (!confirm("Remove your profile photo?")) return;
    try {
      await supabaseClient.storage.from("avatars").remove([`${currentUserId}/avatar.jpg`]);
      const { error } = await supabaseClient.from("profiles").update({ avatar_url: null }).eq("id", currentUserId);
      if (error) throw error;
      setAvatarDisplay(document.getElementById("fldFullName").value || document.getElementById("fldEmail").value, null);
      if (statusEl) { statusEl.style.color = "var(--green)"; statusEl.textContent = "Photo removed."; }
    } catch (err) { if (statusEl) { statusEl.style.color = "var(--red)"; statusEl.textContent = "Couldn't remove: " + (err.message || err); } }
  });

  fileInput.addEventListener("change", async () => {
    const file = fileInput.files[0];
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      if (statusEl) { statusEl.style.color = "var(--red)"; statusEl.textContent = "Please choose an image file."; }
      return;
    }

    if (statusEl) { statusEl.style.color = "var(--muted)"; statusEl.textContent = "Preparing photo…"; }
    if (window.showLoader) showLoader("Uploading photo…");

    try {
      const resizedBlob = await resizeImage(file, 400, 0.85);
      const path = `${currentUserId}/avatar.jpg`;

      const { error: uploadError } = await supabaseClient.storage
        .from("avatars")
        .upload(path, resizedBlob, { upsert: true, contentType: "image/jpeg" });
      if (uploadError) throw uploadError;

      const { data: publicUrlData } = supabaseClient.storage.from("avatars").getPublicUrl(path);
      // Cache-bust so the new photo shows immediately instead of a stale cached version.
      const avatarUrl = `${publicUrlData.publicUrl}?t=${Date.now()}`;

      const { error: updateError } = await supabaseClient
        .from("profiles")
        .update({ avatar_url: avatarUrl })
        .eq("id", currentUserId);
      if (updateError) throw updateError;

      const name = document.getElementById("fldFullName").value || document.getElementById("fldEmail").value;
      setAvatarDisplay(name, avatarUrl);

      if (statusEl) { statusEl.style.color = "var(--green)"; statusEl.textContent = "Photo updated."; }
    } catch (err) {
      console.error("Avatar upload failed:", err);
      if (statusEl) { statusEl.style.color = "var(--red)"; statusEl.textContent = "Couldn't upload: " + (err.message || err); }
    } finally {
      if (window.hideLoader) hideLoader();
      fileInput.value = "";
    }
  });
}

// Downscales an image client-side before upload — keeps avatars small and
// fast to load/send on mobile data, since nothing here needs full resolution.
function resizeImage(file, maxDimension, quality) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const reader = new FileReader();
    reader.onload = () => { img.src = reader.result; };
    reader.onerror = reject;
    img.onload = () => {
      const side = Math.min(img.width, img.height), out = Math.min(maxDimension, side);
      const sx = (img.width - side) / 2, sy = (img.height - side) / 2;
      const canvas = document.createElement("canvas");
      canvas.width = out; canvas.height = out;
      canvas.getContext("2d").drawImage(img, sx, sy, side, side, 0, 0, out, out);
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Could not process image"))), "image/jpeg", quality);
    };
    img.onerror = reject;
    reader.readAsDataURL(file);
  });
}

// ---------- Preferences ----------
const DEFAULT_PREFS = {
  units: "metric",
  currency: "RWF",
  language: "en",
  default_map_layer: "all",
  default_zoom: 8,
  grounded_ai: true,
  show_online: true,
};

async function loadPreferences(userId) {
  let prefs = DEFAULT_PREFS;

  try {
    const { data, error } = await supabaseClient
      .from("profiles")
      .select("preferences")
      .eq("id", userId)
      .single();

    if (error) throw error;
    prefs = { ...DEFAULT_PREFS, ...(data.preferences || {}) };
  } catch (err) {
    console.error("Preferences load failed, using defaults:", err);
  }

  setSegmentedValue("unitsSegmented", prefs.units);
  document.getElementById("fldCurrency").value = prefs.currency;
  document.getElementById("fldLanguage").value = prefs.language;
  try { if (window.GX_I18N) window.GX_I18N.set(prefs.language, { silent: true }); } catch (_) {}
  document.getElementById("fldDefaultLayer").value = prefs.default_map_layer;
  document.getElementById("fldZoom").value = prefs.default_zoom;
  document.getElementById("zoomValue").textContent = prefs.default_zoom;
  document.getElementById("fldGroundedAI").checked = !!prefs.grounded_ai;
  document.getElementById("fldShowOnline").checked = prefs.show_online !== false;
}

function setSegmentedValue(containerId, value) {
  const container = document.getElementById(containerId);
  if (!container) return;
  container.querySelectorAll("button").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.value === value);
  });
}

function getSegmentedValue(containerId) {
  const container = document.getElementById(containerId);
  const active = container?.querySelector("button.active");
  return active ? active.dataset.value : null;
}

function wirePreferences() {
  document.querySelectorAll(".segmented").forEach((seg) => {
    seg.querySelectorAll("button").forEach((btn) => {
      btn.addEventListener("click", () => setSegmentedValue(seg.id, btn.dataset.value));
    });
  });

  const zoomSlider = document.getElementById("fldZoom");
  if (zoomSlider) {
    zoomSlider.addEventListener("input", () => {
      document.getElementById("zoomValue").textContent = zoomSlider.value;
    });
  }

  const saveBtn = document.getElementById("savePrefsBtn");
  if (saveBtn) saveBtn.addEventListener("click", handleSavePreferences);
}

async function handleSavePreferences() {
  const saveBtn = document.getElementById("savePrefsBtn");
  const statusEl = document.getElementById("prefsSaveStatus");

  saveBtn.disabled = true;
  statusEl.style.color = "var(--muted)";
  statusEl.textContent = "Saving…";
  if (window.showLoader) showLoader("Saving preferences…");

  const { data: curP } = await supabaseClient.from("profiles").select("preferences").eq("id", currentUserId).single();
  const preferences = {
    ...((curP && curP.preferences) || {}),
    units: getSegmentedValue("unitsSegmented") || "metric",
    currency: document.getElementById("fldCurrency").value,
    language: document.getElementById("fldLanguage").value,
    default_map_layer: document.getElementById("fldDefaultLayer").value,
    default_zoom: Number(document.getElementById("fldZoom").value),
    grounded_ai: document.getElementById("fldGroundedAI").checked,
    show_online: document.getElementById("fldShowOnline").checked,
  };

  try {
    const { error } = await supabaseClient
      .from("profiles")
      .update({ preferences })
      .eq("id", currentUserId);

    if (error) throw error;
    try { localStorage.setItem("gx_prefs", JSON.stringify(preferences)); } catch (_) {}
    if (window.GX_PRESENCE) GX_PRESENCE.setEnabled(preferences.show_online !== false);

    try { if (window.GX_I18N) window.GX_I18N.set(preferences.language, { silent: true }); } catch (_) {}
    // Make it the site-wide look: cache it so every page (and other open tabs) updates.
    if (window.GeoTheme) GeoTheme.apply(readAppearanceFromForm(), { persist: true });

    statusEl.style.color = "var(--green)";
    statusEl.textContent = "Saved — applied across the whole site.";
    setTimeout(() => { statusEl.textContent = ""; }, 2500);
  } catch (err) {
    console.error("Preferences save failed:", err);
    statusEl.style.color = "var(--red)";
    statusEl.textContent = "Couldn't save: " + (err.message || err);
  } finally {
    saveBtn.disabled = false;
    if (window.hideLoader) hideLoader();
  }
}
async function handleSave(e) {
  e.preventDefault();
  const saveBtn = document.getElementById("saveBtn");
  const statusEl = document.getElementById("saveStatus");

  saveBtn.disabled = true;
  statusEl.style.color = "var(--muted)";
  statusEl.textContent = "Saving…";
  if (window.showLoader) showLoader("Saving your details…");

  const updates = {
    full_name: document.getElementById("fldFullName").value.trim(),
    organization: document.getElementById("fldOrganization").value.trim(),
    phone_number: document.getElementById("fldPhone").value.trim(),
    role: document.getElementById("fldRole").value,
    country: document.getElementById("fldCountry").value.trim(),
  };

  try {
    const { error } = await supabaseClient
      .from("profiles")
      .update(updates)
      .eq("id", currentUserId);

    if (error) throw error;

    // Make it the site-wide look: cache it so every page (and other open tabs) updates.
    if (window.GeoTheme) GeoTheme.apply(readAppearanceFromForm(), { persist: true });

    statusEl.style.color = "var(--green)";
    statusEl.textContent = "Saved — applied across the whole site.";

    // Reflect the new name immediately in the top bar without a reload
    const name = updates.full_name || document.getElementById("fldEmail").value;
    document.getElementById("profileName").textContent = name;
    document.getElementById("avatarLgName").textContent = name;
    document.getElementById("profileRole").textContent = updates.role || "User";
    const currentImg = document.getElementById("avatarLg").querySelector("img");
    setAvatarDisplay(name, currentImg ? currentImg.src : null);

    setTimeout(() => { statusEl.textContent = ""; }, 2500);
  } catch (err) {
    console.error("Save failed:", err);
    statusEl.style.color = "var(--red)";
    statusEl.textContent = "Couldn't save: " + (err.message || err);
  } finally {
    saveBtn.disabled = false;
    if (window.hideLoader) hideLoader();
  }
}

// ---------- Appearance ----------
const DEFAULT_APPEARANCE = { theme: "dark", density: "comfortable", accent: "teal", textSize: "1", bold: false, contrast: false, reduceMotion: false, glass: false };

async function loadAppearance(userId) {
  let appearance = DEFAULT_APPEARANCE;
  try {
    const { data, error } = await supabaseClient
      .from("profiles")
      .select("preferences")
      .eq("id", userId)
      .single();
    if (error) throw error;
    appearance = { ...DEFAULT_APPEARANCE, ...(data.preferences?.appearance || {}) };
  } catch (err) {
    console.error("Appearance load failed, using defaults:", err);
  }
  applyAppearance(appearance);
}

function applyAppearance(appearance) {
  setSegmentedValue("themeSegmented", appearance.theme);
  setSegmentedValue("densitySegmented", appearance.density);
  setSegmentedValue("textSizeSegmented", String(appearance.textSize || "1"));
  const fb = document.getElementById("fldBoldText"); if (fb) fb.checked = !!appearance.bold;
  const fc = document.getElementById("fldHighContrast"); if (fc) fc.checked = !!appearance.contrast;
  const fm = document.getElementById("fldReduceMotion"); if (fm) fm.checked = !!appearance.reduceMotion;
  const fg = document.getElementById("fldGlass"); if (fg) fg.checked = !!appearance.glass;
  document.querySelectorAll("#accentSwatches .swatch").forEach((sw) => {
    sw.classList.toggle("active", sw.dataset.value === appearance.accent);
  });

  // Apply everywhere on this page (and, once saved, on every page).
  if (window.GeoTheme) GeoTheme.apply(appearance);
}

function wireAppearance() {
  document.querySelectorAll("#themeSegmented button, #densitySegmented button, #textSizeSegmented button").forEach((btn) => {
    btn.addEventListener("click", () => {
      setSegmentedValue(btn.closest(".segmented").id, btn.dataset.value);
      previewAppearance();
    });
  });

  ["fldBoldText", "fldHighContrast", "fldReduceMotion", "fldGlass"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.addEventListener("change", previewAppearance);
  });

  document.querySelectorAll("#accentSwatches .swatch").forEach((sw) => {
    sw.addEventListener("click", () => {
      document.querySelectorAll("#accentSwatches .swatch").forEach((s) => s.classList.remove("active"));
      sw.classList.add("active");
      previewAppearance();
    });
  });

  const saveBtn = document.getElementById("saveAppearanceBtn");
  if (saveBtn) saveBtn.addEventListener("click", handleSaveAppearance);
}

function previewAppearance() {
  applyAppearance(readAppearanceFromForm());
}

function readAppearanceFromForm() {
  const activeSwatch = document.querySelector("#accentSwatches .swatch.active");
  return {
    theme: getSegmentedValue("themeSegmented") || "dark",
    density: getSegmentedValue("densitySegmented") || "comfortable",
    accent: activeSwatch ? activeSwatch.dataset.value : "teal",
    textSize: getSegmentedValue("textSizeSegmented") || "1",
    bold: !!document.getElementById("fldBoldText")?.checked,
    contrast: !!document.getElementById("fldHighContrast")?.checked,
    reduceMotion: !!document.getElementById("fldReduceMotion")?.checked,
    glass: !!document.getElementById("fldGlass")?.checked,
  };
}

async function handleSaveAppearance() {
  const saveBtn = document.getElementById("saveAppearanceBtn");
  const statusEl = document.getElementById("appearanceSaveStatus");
  saveBtn.disabled = true;
  statusEl.style.color = "var(--muted)";
  statusEl.textContent = "Saving…";
  if (window.showLoader) showLoader("Saving appearance…");

  try {
    const { data: current, error: readError } = await supabaseClient
      .from("profiles").select("preferences").eq("id", currentUserId).single();
    if (readError) throw readError;

    const preferences = { ...(current.preferences || {}), appearance: readAppearanceFromForm() };
    const { error } = await supabaseClient.from("profiles").update({ preferences }).eq("id", currentUserId);
    if (error) throw error;

    // Make it the site-wide look: cache it so every page (and other open tabs) updates.
    if (window.GeoTheme) GeoTheme.apply(readAppearanceFromForm(), { persist: true });

    statusEl.style.color = "var(--green)";
    statusEl.textContent = "Saved — applied across the whole site.";
    setTimeout(() => { statusEl.textContent = ""; }, 2500);
  } catch (err) {
    console.error("Appearance save failed:", err);
    statusEl.style.color = "var(--red)";
    statusEl.textContent = "Couldn't save: " + (err.message || err);
  } finally {
    saveBtn.disabled = false;
    if (window.hideLoader) hideLoader();
  }
}

// ---------- Notifications ----------
const DEFAULT_NOTIFICATIONS = {
  email: true, sms: false, in_app: true,
  disputes: true, risk: true, reports: true, billing: true, weather: true,
};

async function loadNotifications(userId) {
  let n = DEFAULT_NOTIFICATIONS;
  try {
    const { data, error } = await supabaseClient
      .from("profiles").select("preferences").eq("id", userId).single();
    if (error) throw error;
    n = { ...DEFAULT_NOTIFICATIONS, ...(data.preferences?.notifications || {}) };
  } catch (err) {
    console.error("Notifications load failed, using defaults:", err);
  }

  document.getElementById("notifyEmail").checked = n.email;
  document.getElementById("notifySms").checked = n.sms;
  document.getElementById("notifyInApp").checked = n.in_app;
  document.getElementById("notifyDisputes").checked = n.disputes;
  document.getElementById("notifyRisk").checked = n.risk;
  document.getElementById("notifyReports").checked = n.reports;
  document.getElementById("notifyBilling").checked = n.billing;
  document.getElementById("notifyWeather").checked = n.weather;
}

function wireNotifications() {
  const saveBtn = document.getElementById("saveNotificationsBtn");
  if (saveBtn) saveBtn.addEventListener("click", handleSaveNotifications);
}

async function handleSaveNotifications() {
  const saveBtn = document.getElementById("saveNotificationsBtn");
  const statusEl = document.getElementById("notificationsSaveStatus");
  saveBtn.disabled = true;
  statusEl.style.color = "var(--muted)";
  statusEl.textContent = "Saving…";
  if (window.showLoader) showLoader("Saving notification preferences…");

  const notifications = {
    email: document.getElementById("notifyEmail").checked,
    sms: document.getElementById("notifySms").checked,
    in_app: document.getElementById("notifyInApp").checked,
    disputes: document.getElementById("notifyDisputes").checked,
    risk: document.getElementById("notifyRisk").checked,
    reports: document.getElementById("notifyReports").checked,
    billing: document.getElementById("notifyBilling").checked,
    weather: document.getElementById("notifyWeather").checked,
  };

  try {
    const { data: current, error: readError } = await supabaseClient
      .from("profiles").select("preferences").eq("id", currentUserId).single();
    if (readError) throw readError;

    const preferences = { ...(current.preferences || {}), notifications };
    const { error } = await supabaseClient.from("profiles").update({ preferences }).eq("id", currentUserId);
    if (error) throw error;

    // Make it the site-wide look: cache it so every page (and other open tabs) updates.
    if (window.GeoTheme) GeoTheme.apply(readAppearanceFromForm(), { persist: true });

    statusEl.style.color = "var(--green)";
    statusEl.textContent = "Saved — applied across the whole site.";
    setTimeout(() => { statusEl.textContent = ""; }, 2500);
  } catch (err) {
    console.error("Notifications save failed:", err);
    statusEl.style.color = "var(--red)";
    statusEl.textContent = "Couldn't save: " + (err.message || err);
  } finally {
    saveBtn.disabled = false;
    if (window.hideLoader) hideLoader();
  }
}

// ---------- Security ----------
function wireSecurity() {
  const pwForm = document.getElementById("passwordForm");
  if (pwForm) pwForm.addEventListener("submit", handlePasswordChange);

  const newPwInput = document.getElementById("fldNewPassword");
  if (newPwInput) newPwInput.addEventListener("input", updateStrengthBar);

  const signOutAllBtn = document.getElementById("signOutAllBtn");
  if (signOutAllBtn) signOutAllBtn.addEventListener("click", handleSignOutAll);
}

function updateStrengthBar() {
  const value = document.getElementById("fldNewPassword").value;
  const fill = document.getElementById("strengthBarFill");
  let score = 0;
  if (value.length >= 8) score++;
  if (value.length >= 12) score++;
  if (/[A-Z]/.test(value) && /[a-z]/.test(value)) score++;
  if (/[0-9]/.test(value) && /[^A-Za-z0-9]/.test(value)) score++;

  const widths = ["8%", "35%", "65%", "100%"];
  const colors = ["var(--red)", "var(--red)", "#eab308", "var(--green)"];
  fill.style.width = value ? widths[Math.min(score, 3)] : "0%";
  fill.style.background = colors[Math.min(score, 3)];
}

async function handlePasswordChange(e) {
  e.preventDefault();
  const newPw = document.getElementById("fldNewPassword").value;
  const confirmPw = document.getElementById("fldConfirmPassword").value;
  const statusEl = document.getElementById("passwordSaveStatus");
  const btn = document.getElementById("savePasswordBtn");

  if (newPw.length < 8) {
    statusEl.style.color = "var(--red)";
    statusEl.textContent = "Password must be at least 8 characters.";
    return;
  }
  if (newPw !== confirmPw) {
    statusEl.style.color = "var(--red)";
    statusEl.textContent = "Passwords don't match.";
    return;
  }

  btn.disabled = true;
  statusEl.style.color = "var(--muted)";
  statusEl.textContent = "Updating…";
  if (window.showLoader) showLoader("Updating password…");

  try {
    const { error } = await supabaseClient.auth.updateUser({ password: newPw });
    if (error) throw error;

    statusEl.style.color = "var(--green)";
    statusEl.textContent = "Password updated.";
    document.getElementById("fldNewPassword").value = "";
    document.getElementById("fldConfirmPassword").value = "";
    document.getElementById("strengthBarFill").style.width = "0%";
  } catch (err) {
    console.error("Password change failed:", err);
    statusEl.style.color = "var(--red)";
    statusEl.textContent = "Couldn't update password: " + (err.message || err);
  } finally {
    btn.disabled = false;
    if (window.hideLoader) hideLoader();
  }
}

async function handleSignOutAll() {
  const btn = document.getElementById("signOutAllBtn");
  const statusEl = document.getElementById("signOutAllStatus");
  btn.disabled = true;
  statusEl.style.color = "var(--muted)";
  statusEl.textContent = "Signing out of all devices…";
  if (window.showLoader) showLoader("Signing out of all devices…");

  try {
    const { error } = await supabaseClient.auth.signOut({ scope: "global" });
    if (error) throw error;
    window.location.href = "login.html";
  } catch (err) {
    console.error("Global sign-out failed:", err);
    statusEl.style.color = "var(--red)";
    statusEl.textContent = "Couldn't sign out everywhere: " + (err.message || err);
    btn.disabled = false;
    if (window.hideLoader) hideLoader();
  }
}


/* ---------- My menu buttons (personal show/hide) ---------- */
const MENU_ITEMS = [
  ["map", "🗺️ Map Explorer"], ["ai", "🤖 AI Assistant"], ["property_analysis", "📊 Property Analysis"], ["reports", "📄 Reports"],
  ["saved", "❤ Saved Properties"], ["marketplace", "🏘️ Marketplace"], ["notaires", "⚖️ Notaires"], ["engineers", "👷 Find an Engineer"],
  ["community", "👥 Community"], ["messages", "💬 Chat"], ["alerts", "🔔 Alerts"],
];
function buildMenuToggles() {
  const box = document.getElementById("menuToggles"); if (!box) return;
  let hidden = []; try { hidden = JSON.parse(localStorage.getItem("gx_menu_hidden") || "[]"); } catch (_) {}
  box.innerHTML = MENU_ITEMS.map(([k, label]) => `<div class="pref-row"><div><div class="pref-row-label">${label}</div></div>
    <label class="toggle-switch"><input type="checkbox" data-menu="${k}" ${hidden.includes(k) ? "" : "checked"}><span class="toggle-slider"></span></label></div>`).join("");
  box.addEventListener("change", async () => {
    const off = Array.from(box.querySelectorAll("input[data-menu]")).filter((i) => !i.checked).map((i) => i.dataset.menu);
    try { localStorage.setItem("gx_menu_hidden", JSON.stringify(off)); } catch (_) {}
    const st = document.getElementById("menuSaveStatus"); st.style.color = "var(--green)"; st.textContent = "Saved ✓";
    try {
      const { data: cur } = await supabaseClient.from("profiles").select("preferences").eq("id", currentUserId).single();
      await supabaseClient.from("profiles").update({ preferences: { ...((cur && cur.preferences) || {}), menu_hidden: off } }).eq("id", currentUserId);
    } catch (_) {}
    setTimeout(() => { st.textContent = ""; }, 2000);
  });
}
document.addEventListener("DOMContentLoaded", () => setTimeout(buildMenuToggles, 300));

// ---- Two-factor sign-in (authenticator app, Supabase TOTP) ----
(function () {
  var tg, sub, sb;
  async function sync() {
    var f = await sb.auth.mfa.listFactors();
    var on = !!(f.data && (f.data.totp || []).some(function (x) { return x.status === "verified"; }));
    tg.checked = on; sub.textContent = on ? "On — you enter a 6-digit code from your authenticator app each time you sign in." : "Use an authenticator app (Google Authenticator, Microsoft Authenticator…) for a 6-digit code at sign-in.";
    return f;
  }
  window.addEventListener("load", async function () {
    tg = document.getElementById("tfaToggle"); sub = document.getElementById("tfaSub"); if (!tg) return;
    var n = 0; while (!window.supabaseClient && n++ < 60) await new Promise(function (r) { setTimeout(r, 100); });
    sb = window.supabaseClient; if (!sb || !sb.auth.mfa) { tg.disabled = true; return; }
    try { await sync(); } catch (_) {}
    tg.addEventListener("change", async function () {
      if (tg.checked) { location.href = "admin-mfa.html?next=settings.html"; return; }
      if (!confirm("Turn off the authenticator code? Your account will be protected by your password only.")) { tg.checked = true; return; }
      var a = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
      if (a.data && a.data.currentLevel !== "aal2") { location.href = "admin-mfa.html?next=settings.html"; return; }
      var f = await sb.auth.mfa.listFactors(), list = (f.data && f.data.totp) || [];
      for (var i = 0; i < list.length; i++) { var u = await sb.auth.mfa.unenroll({ factorId: list[i].id }); if (u.error) { alert(u.error.message); break; } }
      await sync();
    });
  });
})();
