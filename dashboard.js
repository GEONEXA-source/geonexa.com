var SAFE = (function(u){u=String(u||"");return /^https:\/\//i.test(u)?u.replace(/"/g,"%22").replace(/</g,"%3C").replace(/>/g,"%3E"):"";});
// GeoNEXA — Dashboard logic
// Requires config.js to be loaded first (it defines `supabaseClient`)

// ⚠️ Update this to your own Supabase project's Edge Function URL once deployed.
// It should look like: https://<your-project-ref>.functions.supabase.co/ai-assistant
const AI_ASSISTANT_ENDPOINT = "https://ogwckglzluhjwmucrodb.supabase.co/functions/v1/ai-assistant";

let currentUser = null;
let currentProfile = null;
let dashMap = null;
let dashMarker = null;
let selectedLocation = null; // { lat, lng, label }


// ---------- Auth guard + profile load ----------
// Wrapped so any query failure (network hiccup, RLS issue, slow response)
// can never block the rest of the page — it falls back to the email and
// prints the real error into the #pageStatus line so it's visible on
// screen (no console needed) instead of hanging on "Loading…" forever.
async function guardAndLoadUser() {
  // If we already loaded this profile earlier in this session, show it
  // immediately — no "Loading…" flash, no placeholder swap. This is what
  // makes the dashboard feel fixed (like Instagram/Facebook) instead of
  // re-loading every time the app is reopened from the task bar.
  let cachedApplied = false;
  try {
    const cachedRaw = sessionStorage.getItem("geonexa_cached_profile");
    if (cachedRaw) {
      const cached = JSON.parse(cachedRaw);
      currentUser = cached.user;
      currentProfile = cached.profile;
      applyProfileDisplay(cached.user.email, cached.profile);
      cachedApplied = true;
    }
  } catch (_) {}

  // Only show the loading overlay on a genuine fresh load — if the cached
  // profile already applied instantly above, the page is already ready,
  // so no loader appears at all.
  if (!cachedApplied) {
    setPageStatus("Checking session…");
    if (window.showLoader) showLoader("Loading your dashboard…");
  }

  let session;
  try {
    // getSession() can hang indefinitely in some browsers/webviews (stuck
    // IndexedDB read, slow network to the auth endpoint) — that used to
    // leave the whole dashboard stuck on "Loading…" forever with no error
    // and no way out. Race it against a timeout so it always resolves.
    const sessionTimeout = new Promise((resolve) => setTimeout(() => resolve({ timedOut: true }), 8000));
    const sessionResult = await Promise.race([supabaseClient.auth.getSession(), sessionTimeout]);

    if (sessionResult.timedOut) {
      if (!cachedApplied) {
        setPageStatus("Taking longer than usual to check your session — retrying…", true);
        if (window.hideLoader) hideLoader();
      }
      // One retry without the timeout race, in case it was just a slow
      // first call (cold connection) rather than a genuine hang.
      try {
        const { data, error } = await supabaseClient.auth.getSession();
        if (error || !data.session) { window.location.href = "login.html"; return; }
        session = data.session;
      } catch (_) {
        if (!cachedApplied) setPageStatus("Couldn't verify your session. Check your connection and refresh.", true);
        return;
      }
    } else {
      const { data, error } = sessionResult;
      if (error || !data.session) {
        setPageStatus("No active session — redirecting to login…");
        window.location.href = "login.html"; // loader stays up through the redirect, not hidden early
        return;
      }
      session = data.session;
    }
  } catch (err) {
    if (!cachedApplied) { setPageStatus("Session check error: " + (err.message || err), true); if (window.hideLoader) hideLoader(); }
    return;
  }

  currentUser = session.user;
  // Only show the placeholder/"loading profile" state on a genuinely first
  // load. If we already applied cached data above, stay silent — no visible
  // change while this background refresh runs.
  if (!cachedApplied) {
    applyProfileDisplay(currentUser.email, null);
    setPageStatus("Signed in as " + currentUser.email + " — loading profile…");
  }

  try {
    const profilePromise = supabaseClient
      .from("profiles")
      .select("full_name, role, user_type, avatar_url")
      .eq("id", currentUser.id)
      .single();

    // Don't let a hung request freeze the greeting forever.
    const timeout = new Promise((resolve) => setTimeout(() => resolve({ timedOut: true }), 6000));
    const result = await Promise.race([profilePromise, timeout]);

    if (result.timedOut) {
      if (!cachedApplied) setPageStatus("Profile lookup timed out after 6s — check config.js credentials and the profiles RLS policy.", true);
      return;
    }

    const { data: profile, error: profileError } = result;
    if (profileError) throw profileError;

    currentProfile = profile || null;
    applyProfileDisplay(currentUser.email, currentProfile);

    // Cache for the rest of this session so a resumed/reopened dashboard
    // shows the profile instantly instead of reloading it visibly.
    try {
      sessionStorage.setItem("geonexa_cached_profile", JSON.stringify({
        user: { email: currentUser.email, id: currentUser.id },
        profile: currentProfile,
      }));
    } catch (_) {}

    // Welcome toast only once per session — not every time the app is
    // reopened from the task bar to an already-loaded dashboard.
    if (!sessionStorage.getItem("geonexa_welcomed")) {
      showWelcomeToast(profile && profile.full_name ? profile.full_name.split(" ")[0] : currentUser.email);
      sessionStorage.setItem("geonexa_welcomed", "1");
    }

    setPageStatus(""); // clear — everything worked
  } catch (err) {
    if (!cachedApplied) setPageStatus("Profile load failed: " + (err.message || JSON.stringify(err)) + " — showing email instead.", true);
  } finally {
    // Hides the instant the real data is ready (or fails) — no fixed
    // delay. Runs on the timeout-early-return path too.
    if (!cachedApplied && window.hideLoader) hideLoader();
  }
}

function setPageStatus(message, isError) {
  const el = document.getElementById("pageStatus");
  if (!el) return;
  el.textContent = message;
  el.style.color = isError ? "var(--red)" : "var(--muted)";
}

function applyProfileDisplay(email, profile) {
  const nameToShow = (profile && profile.full_name) ? profile.full_name : email;

  const nameEl = document.getElementById("profileName");
  const roleEl = document.getElementById("profileRole");
  const avatarEl = document.getElementById("avatarInitial");

  if (nameEl) nameEl.textContent = nameToShow;
  if (roleEl) roleEl.textContent = (profile && (profile.role || profile.user_type)) || "User";
  if (avatarEl) {
    if (profile && profile.avatar_url) {
      avatarEl.innerHTML = `<img src="${SAFE(profile.avatar_url)}" alt="Profile photo">`;
    } else {
      avatarEl.textContent = nameToShow.charAt(0).toUpperCase();
    }
  }

  const usersLink = document.getElementById("navUsersAccess");
  if (usersLink) usersLink.style.display = (profile && profile.role === "admin") ? "" : "none";
  const engineerLink = document.getElementById("navEngineerPanel");
  if (engineerLink) {
    const role = String((profile && (profile.role || profile.user_type)) || "").toLowerCase();
    engineerLink.style.display = ["engineer", "surveyor"].includes(role) ? "" : "none";
  }
}

function showWelcomeToast(firstName) {
  const toast = document.createElement("div");
  toast.textContent = `👋 Welcome to GeoNEXA, ${firstName}!`;
  toast.style.cssText = `
    position:fixed;top:16px;left:50%;transform:translateX(-50%);
    background:#111722;border:1px solid #14b8a6;color:#e8edf2;
    padding:11px 20px;border-radius:10px;font-size:13px;font-weight:600;
    z-index:500;box-shadow:0 8px 24px rgba(0,0,0,.4);
    opacity:0;transition:opacity .3s ease;
  `;
  document.body.appendChild(toast);
  requestAnimationFrame(() => { toast.style.opacity = "1"; });
  setTimeout(() => {
    toast.style.opacity = "0";
    setTimeout(() => toast.remove(), 350);
  }, 3200);
}

// ---------- Weather forecast (Open-Meteo, no API key required) ----------
// One representative town per province, so the whole country is covered,
// not just Kigali. The dropdown in the forecast card switches between them.
const KIGALI_LAT = -1.9441, KIGALI_LNG = 30.0619;
const RWANDA_WEATHER_LOCATIONS = {
  kigali:   { lat: -1.9441, lng: 30.0619, label: "Kigali City" },
  huye:     { lat: -2.6039, lng: 29.7389, label: "Huye (Southern Province)" },
  musanze:  { lat: -1.4998, lng: 29.6333, label: "Musanze (Northern Province)" },
  rubavu:   { lat: -1.7025, lng: 29.2564, label: "Rubavu (Western Province)" },
  nyagatare:{ lat: -1.2941, lng: 30.3250, label: "Nyagatare (Eastern Province)" },
};

const WEATHER_CODES = {
  0: ["☀️", "Clear sky"], 1: ["🌤️", "Mostly clear"], 2: ["⛅", "Partly cloudy"], 3: ["☁️", "Overcast"],
  45: ["🌫️", "Fog"], 48: ["🌫️", "Fog"],
  51: ["🌦️", "Light drizzle"], 53: ["🌦️", "Drizzle"], 55: ["🌦️", "Dense drizzle"],
  61: ["🌧️", "Light rain"], 63: ["🌧️", "Rain"], 65: ["🌧️", "Heavy rain"],
  80: ["🌦️", "Rain showers"], 81: ["🌦️", "Rain showers"], 82: ["⛈️", "Violent showers"],
  95: ["⛈️", "Thunderstorm"], 96: ["⛈️", "Thunderstorm, hail"], 99: ["⛈️", "Thunderstorm, hail"],
};
function weatherInfo(code) { return WEATHER_CODES[code] || ["🌡️", "—"]; }

async function loadWeather(lat = KIGALI_LAT, lng = KIGALI_LNG, label = "Kigali") {
  const bodyEl = document.getElementById("weatherBody");
  const labelEl = document.getElementById("weatherLocationLabel");
  const statIcon = document.getElementById("weatherStatIcon");
  const statLabel = document.getElementById("weatherStatLabel");
  const statValue = document.getElementById("weatherStatValue");
  const statSub = document.getElementById("weatherStatSub");
  if (!bodyEl) return; // page doesn't have the weather widgets
  if (labelEl) labelEl.textContent = label;
  if (statLabel) statLabel.innerHTML = `Weather<br>${label}`;

  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}` +
      `&current=temperature_2m,weather_code,relative_humidity_2m,wind_speed_10m` +
      `&daily=weather_code,temperature_2m_max,temperature_2m_min` +
      `&timezone=auto&forecast_days=7`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Weather request failed (${res.status})`);
    const data = await res.json();

    const cur = data.current;
    const [curIcon, curDesc] = weatherInfo(cur.weather_code);

    // Top stat row — matches the other stat-cards exactly (icon chip,
    // label, big value, muted sub-line).
    if (statIcon) statIcon.textContent = curIcon;
    if (statValue) statValue.textContent = `${Math.round(cur.temperature_2m)}°C`;
    if (statSub) statSub.textContent = `${curDesc} · 💧 ${cur.relative_humidity_2m}%`;

    // 7-day strip — same chip/label/value/sub rhythm as a stat-card,
    // just scaled down to fit five in a row.
    const days = data.daily.time.map((dateStr, i) => {
      const [icon, desc] = weatherInfo(data.daily.weather_code[i]);
      const dayName = new Date(dateStr + "T00:00:00").toLocaleDateString(undefined, { weekday: "short" });
      return `
        <div style="flex:1;min-width:92px;background:var(--panel-alt,var(--panel2));border:1px solid var(--border);border-radius:14px;padding:14px 10px;text-align:center;">
          <div style="font-size:12px;color:var(--muted);font-weight:700;margin-bottom:10px;">${i === 0 ? "Today" : dayName}</div>
          <div style="width:36px;height:36px;border-radius:10px;background:rgba(20,184,166,.15);display:flex;align-items:center;justify-content:center;font-size:18px;margin:0 auto 10px;" title="${desc}">${icon}</div>
          <div style="font-size:15px;font-weight:700;margin-bottom:2px;">${Math.round(data.daily.temperature_2m_max[i])}°</div>
          <div style="font-size:11.5px;color:var(--muted);">${Math.round(data.daily.temperature_2m_min[i])}°</div>
        </div>`;
    }).join("");

    bodyEl.innerHTML = days;
  } catch (err) {
    console.warn("Weather load failed:", err);
    if (statValue) statValue.textContent = "—";
    if (statSub) statSub.textContent = "Unavailable";
    bodyEl.innerHTML = `<div style="padding:14px 0;color:var(--muted);font-size:12.5px;">Couldn't load the forecast right now.</div>`;
  }
}

// ---------- Notification bell — real unread count ----------
// Counts unread rows from your existing `alerts` table PLUS any admin
// announcements (public.notifications) newer than this user's
// notifications_last_seen_at. Tapping the bell goes to alerts.html,
// which already shows both types merged together.
async function updateAlertBadge() {
  const bellBtn = document.getElementById("notifBellBtn");
  const countEl = document.getElementById("alertCount");
  if (!bellBtn || !countEl) return;

  bellBtn.addEventListener("click", () => { window.location.href = "alerts.html"; });

  try {
    const { data: { session } } = await supabaseClient.auth.getSession();
    if (!session) return;

    const [{ count: unreadAlerts }, { data: profile }] = await Promise.all([
      supabaseClient.from("alerts").select("id", { count: "exact", head: true }).eq("is_read", false),
      supabaseClient.from("profiles").select("notifications_last_seen_at").eq("id", session.user.id).single(),
    ]);

    const lastSeen = profile?.notifications_last_seen_at || "1970-01-01";
    const { count: unreadAnnouncements } = await supabaseClient
      .from("notifications")
      .select("id", { count: "exact", head: true })
      .gt("created_at", lastSeen)
      .or(`expires_at.is.null,expires_at.gt.${new Date().toISOString()}`);

    const total = (unreadAlerts || 0) + (unreadAnnouncements || 0);
    if (total > 0) {
      countEl.textContent = total > 9 ? "9+" : total;
      countEl.style.display = "flex";
    } else {
      countEl.style.display = "none";
    }
  } catch (err) {
    console.warn("Could not load alert badge count:", err);
  }
}


// Note: guardAndLoadUser() is intentionally NOT awaited here — the map,
// buttons, and chart must work even if the profile lookup is slow or fails.
document.addEventListener("DOMContentLoaded", () => {
  guardAndLoadUser();
  initMap();
  renderRiskDonut();
  wireMapSearch();

  // Mobile sidebar toggle
  const hamburgerBtn = document.getElementById("hamburgerBtn");
  const sidebar = document.getElementById("sidebar");
  if (hamburgerBtn && sidebar) {
    hamburgerBtn.addEventListener("click", () => sidebar.classList.toggle("open"));

    // Swipe left anywhere on the open sidebar to close it — feels
    // natural on mobile instead of only having the hamburger button.
    // Uses the sidebar's existing CSS transition, so it stays smooth.
    let swipeStartX = null;
    sidebar.addEventListener("touchstart", (e) => {
      swipeStartX = e.touches[0].clientX;
    }, { passive: true });
    sidebar.addEventListener("touchmove", (e) => {
      if (swipeStartX === null) return;
      const dx = e.touches[0].clientX - swipeStartX;
      if (dx < -40) { // swiped left far enough
        sidebar.classList.remove("open");
        swipeStartX = null;
      }
    }, { passive: true });
    sidebar.addEventListener("touchend", () => { swipeStartX = null; });

    // Auto-close on tapping a nav link — the whole point of tapping one
    // is to leave, so the sidebar shouldn't still be sitting open on
    // the next page.
    sidebar.querySelectorAll(".navlink").forEach((link) => {
      link.addEventListener("click", () => sidebar.classList.remove("open"));
    });

    // Auto-close on tapping anywhere outside the sidebar too — the
    // standard mobile-drawer behavior people expect.
    document.addEventListener("click", (e) => {
      if (sidebar.classList.contains("open") && !sidebar.contains(e.target) && e.target !== hamburgerBtn && !(e.target.closest && e.target.closest(".gx-dock"))) {
        sidebar.classList.remove("open");
      }
    });
  }

  // Profile dropdown
  const profileToggle = document.getElementById("profileToggle");
  const profileMenu = document.getElementById("profileMenu");
  if (profileToggle && profileMenu) {
    profileToggle.addEventListener("click", (e) => {
      e.stopPropagation();
      profileMenu.classList.toggle("open");
    });
    document.addEventListener("click", () => profileMenu.classList.remove("open"));
  }

  // Sign out — always redirects, even if the signOut() call itself errors,
  // so a network hiccup can't leave you stuck with no way back to login.
  const signOutBtn = document.getElementById("signOutBtn");
  if (signOutBtn) {
    signOutBtn.addEventListener("click", async () => {
      setPageStatus("Signing out…");
      if (window.showLoader) showLoader("Signing out…");
      try {
        const { error } = await supabaseClient.auth.signOut();
        if (error) throw error;
      } catch (err) {
        console.error("Sign out error:", err);
        setPageStatus("Sign out error: " + (err.message || err) + " — redirecting anyway…", true);
        await new Promise((r) => setTimeout(r, 1500)); // let the error be visible briefly
      }
      try { sessionStorage.removeItem("geonexa_cached_profile"); sessionStorage.removeItem("geonexa_welcomed"); } catch (_) {}
      window.location.href = "login.html";
    });
  }

  // Settings (profile dropdown)
  const settingsMenuBtn = document.getElementById("settingsMenuBtn");
  if (settingsMenuBtn) {
    settingsMenuBtn.addEventListener("click", () => {
      window.location.href = "settings.html";
    });
  }

  // AI Assistant — nav link + quick action button both open it
  const aiNavLink = document.getElementById("navAIAssistant");
  if (aiNavLink) aiNavLink.addEventListener("click", (e) => { e.preventDefault(); openAIAssistant(); });

  const qaAskAI = document.getElementById("qaAskAI");
  if (qaAskAI) qaAskAI.addEventListener("click", () => { window.location.href = "ai-assistant.html"; });

  const qaNewReport = document.getElementById("qaNewReport");
  if (qaNewReport) qaNewReport.addEventListener("click", () => { window.location.href = "reports.html"; });

  const qaOpenMap = document.getElementById("qaOpenMap");
  if (qaOpenMap) qaOpenMap.addEventListener("click", () => { window.location.href = "map-explorer.html"; });

  const aiCloseBtn = document.getElementById("aiCloseBtn");
  if (aiCloseBtn) aiCloseBtn.addEventListener("click", closeAIAssistant);

  const aiOverlay = document.getElementById("aiOverlay");
  if (aiOverlay) {
    aiOverlay.addEventListener("click", (e) => {
      if (e.target === aiOverlay) closeAIAssistant();
    });
  }

  const aiForm = document.getElementById("aiChatForm");
  if (aiForm) aiForm.addEventListener("submit", handleAISubmit);

  document.querySelectorAll(".ai-quick-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      openAIAssistant();
      document.getElementById("aiChatInput").value = btn.dataset.q;
      aiForm.requestSubmit();
    });
  });

  // "Analyze with AI" button next to the selected-location bar
  const analyzeBtn = document.getElementById("analyzeSelectedBtn");
  if (analyzeBtn) {
    analyzeBtn.addEventListener("click", () => triggerLocationAnalysis());
  }

  // Pick up a location handed off from map-explorer.html ("Analyze with AI" there)
  consumePendingLocation();
  updateAlertBadge();
  loadWeather();

  const weatherSelect = document.getElementById("weatherLocationSelect");
  if (weatherSelect) {
    weatherSelect.addEventListener("change", () => {
      const loc = RWANDA_WEATHER_LOCATIONS[weatherSelect.value];
      if (loc) loadWeather(loc.lat, loc.lng, loc.label);
    });
  }
});

// ---------- Location selection (shared by map click + search + handoff) ----------
function setSelectedLocation(lat, lng, label) {
  selectedLocation = { lat, lng, label: label || `${lat.toFixed(5)}, ${lng.toFixed(5)}` };

  if (dashMap) {
    if (dashMarker) dashMap.removeLayer(dashMarker);
    dashMarker = L.marker([lat, lng]).addTo(dashMap);
    dashMap.setView([lat, lng], 13);
  }

  const bar = document.getElementById("selectedLocationBar");
  const text = document.getElementById("selectedLocationText");
  if (bar && text) {
    text.textContent = `📍 ${selectedLocation.label}`;
    bar.style.display = "flex";
  }
}

function triggerLocationAnalysis() {
  if (!selectedLocation) return;
  sessionStorage.setItem("geonexa_pending_location", JSON.stringify(selectedLocation));
  window.location.href = "ai-assistant.html";
}

function consumePendingLocation() {
  // Only ever drops a pin on the dashboard's own map from a leftover
  // handoff — it must NEVER auto-navigate away on its own. Every current
  // producer of this key (Map Explorer, Property Analysis, Saved
  // Properties) redirects straight to ai-assistant.html already; this is
  // just cheap insurance so a stray/stale key here can't silently bounce
  // someone off the dashboard the moment they land on it — which is
  // exactly what used to trap users who couldn't leave the AI Assistant.
  try {
    const raw = sessionStorage.getItem("geonexa_pending_location");
    if (!raw) return;
    sessionStorage.removeItem("geonexa_pending_location");
    const loc = JSON.parse(raw);
    if (typeof loc.lat === "number" && typeof loc.lng === "number") {
      setSelectedLocation(loc.lat, loc.lng, loc.label);
    }
  } catch (err) {
    console.error("Could not read pending location:", err);
  }
}

// ---------- Location search (Nominatim, restricted to Rwanda) ----------
function wireMapSearch() {
  const input = document.getElementById("mapSearchInput");
  const btn = document.getElementById("mapSearchBtn");
  const resultsEl = document.getElementById("mapSearchResults");
  if (!input || !resultsEl) return;

  // Search only runs on click or Enter — not on every keystroke.
  input.addEventListener("input", () => {
    if (input.value.trim().length === 0) {
      resultsEl.classList.remove("open");
      resultsEl.innerHTML = "";
    }
  });

  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      const query = input.value.trim();
      if (query.length >= 2) runLocationSearch(query, resultsEl);
    }
  });

  if (btn) {
    btn.addEventListener("click", () => {
      const query = input.value.trim();
      if (query.length >= 2) runLocationSearch(query, resultsEl);
    });
  }

  document.addEventListener("click", (e) => {
    if (!resultsEl.contains(e.target) && e.target !== input && e.target !== btn) {
      resultsEl.classList.remove("open");
    }
  });
}

async function runLocationSearch(query, resultsEl) {
  resultsEl.innerHTML = `<div class="search-loading">Searching parcels and places…</div>`;
  resultsEl.classList.add("open");

  const clean = query.replace(/[%_]/g, "").trim();
  let parcelResults = [];
  let placeResults = [];

  // Use the same PostGIS RPC as Map Explorer so dashboard searches can find
  // UPI, district, sector, cell and land-use records from the real schema.
  try {
    const { data, error } = await supabaseClient.rpc("search_cadastral_parcels", {
      search_text: clean,
      result_limit: 6
    });
    if (error) throw error;
    parcelResults = Array.isArray(data) ? data : [];
  } catch (err) {
    console.warn("Cadastral RPC search unavailable:", err);
  }

  // Also allow normal place/location text searches through Nominatim.
  if (parcelResults.length < 6) {
    try {
      const url = `https://nominatim.openstreetmap.org/search?format=json&countrycodes=rw&limit=${Math.max(3, 6 - parcelResults.length)}&q=${encodeURIComponent(query)}`;
      const res = await fetch(url, { headers: { "Accept-Language": "en" } });
      if (res.ok) placeResults = await res.json();
    } catch (err) {
      console.warn("Location search failed:", err);
    }
  }

  if (!parcelResults.length && !placeResults.length) {
    resultsEl.innerHTML = `<div class="search-empty">No UPI, parcel, or place found for "${escapeHTML(query)}".</div>`;
    return;
  }

  resultsEl.innerHTML = [
    ...parcelResults.map((p, i) => {
      const label = p.upi || `Parcel ${p.gid}`;
      const loc = [p.cell, p.sector, p.district].filter(Boolean).join(", ");
      return `<div class="search-result" data-type="parcel" data-idx="${i}">
        <span class="sr-icon" style="background:rgba(20,184,166,.15);color:var(--teal);">🧾</span>
        <div><div class="sr-title">${escapeHTML(label)}</div><div class="sr-sub">${escapeHTML(loc || p.land_use || "Cadastral parcel")}</div></div>
      </div>`;
    }),
    ...placeResults.map((p, i) => `<div class="search-result" data-type="place" data-idx="${i}"><span class="sr-icon">📍</span><div><div class="sr-title">${escapeHTML(shortLabel(p.display_name))}</div><div class="sr-sub">${escapeHTML(p.type || "place")}</div></div></div>`)
  ].join("");

  resultsEl.querySelectorAll(".search-result").forEach((row) => {
    row.addEventListener("click", () => {
      const idx = Number(row.dataset.idx);
      if (row.dataset.type === "parcel") {
        const p = parcelResults[idx];
        const lat = Number(p.centroid_lat);
        const lng = Number(p.centroid_lng);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
          resultsEl.innerHTML = `<div class="search-empty">Parcel found, but its geometry centroid is unavailable.</div>`;
          return;
        }
        const label = p.upi || `Parcel ${p.gid}`;
        setSelectedLocation(lat, lng, label);
        selectedLocation.parcel = {
          gid: p.gid, upi: p.upi, district: p.district, sector: p.sector,
          cell: p.cell, land_use: p.land_use, area_sqm: p.area_sqm,
          source: p.source, data_date: p.data_date
        };
        if (dashMap) dashMap.setView([lat, lng], 15);
        document.getElementById("mapSearchInput").value = label;
      } else {
        const p = placeResults[idx];
        setSelectedLocation(parseFloat(p.lat), parseFloat(p.lon), shortLabel(p.display_name));
        document.getElementById("mapSearchInput").value = shortLabel(p.display_name);
      }
      resultsEl.classList.remove("open");
    });
  });
}

function shortLabel(displayName) {
  return displayName.split(",").slice(0, 3).join(",");
}

function escapeHTML(str) {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}

// ---------- AI Assistant modal ----------
function openAIAssistant() {
  window.location.href = "ai-assistant.html";
}
function closeAIAssistant() {
  document.getElementById("aiOverlay").classList.remove("open");
}

async function handleAISubmit(e) {
  // This used to call the AI directly from inside the dashboard, with
  // no subscription check at all. Every real entry point (nav link,
  // quick action, "Analyze with AI") already redirects to
  // ai-assistant.html, which enforces the Monthly/Annual/Institution
  // paywall — so this just redirects too, closing off any bypass.
  e.preventDefault();
  window.location.href = "ai-assistant.html";
}

function appendAIMessage(role, text, returnEl) {
  const log = document.getElementById("aiChatLog");
  const row = document.createElement("div");
  row.className = "ai-msg ai-msg-" + role;
  row.textContent = text;
  log.appendChild(row);
  log.scrollTop = log.scrollHeight;
  return returnEl ? row : null;
}

// ---------- Risk breakdown donut ----------
function renderRiskDonut() {
  const canvas = document.getElementById("riskDonut");
  if (!canvas || typeof Chart === "undefined") return;

  new Chart(canvas, {
    type: "doughnut",
    data: {
      labels: ["Suitable", "Moderate", "High Risk"],
      datasets: [{
        data: [67.6, 16.5, 15.9],
        backgroundColor: ["#22c55e", "#eab308", "#ef4444"],
        borderWidth: 0,
      }],
    },
    options: {
      cutout: "72%",
      plugins: { legend: { display: false } },
    },
  });
}

// ---------- Map (click anywhere to select a location) ----------
function initMap() {
  const mapEl = document.getElementById("map");
  if (!mapEl || typeof L === "undefined") return;

  dashMap = L.map("map").setView([-1.9403, 29.8739], (function(){try{var z=Number((JSON.parse(localStorage.getItem("gx_prefs")||"{}")).default_zoom);return z>=1&&z<=18?z:8;}catch(_){return 8;}})()); // Rwanda center
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    attribution: "&copy; OpenStreetMap contributors",
    maxZoom: 18,
    keepBuffer: 8,            // keep extra tiles around the view
    updateWhenZooming: false, // keep showing the old tiles (scaled) until the new ones are ready
    updateWhenIdle: true,
  }).addTo(dashMap);

  dashMap.on("click", (e) => {
    setSelectedLocation(e.latlng.lat, e.latlng.lng);
  });
}
