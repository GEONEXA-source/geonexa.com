// GeoNEXA — Reports page logic
// Requires config.js to be loaded first (it defines `supabaseClient`)

const FREE_PREVIEW_RATIO = 0.4; // non-subscribers see this fraction of each report list

let isSubscribed = false;

document.addEventListener("DOMContentLoaded", async () => {
  if (window.showLoader) showLoader("Loading reports…");
  const { data: { session }, error } = await supabaseClient.auth.getSession();
  if (error || !session) {
    if (window.hideLoader) hideLoader();
    window.location.href = "login.html";
    return;
  }

  const user = session.user;
  document.getElementById("avatarInitial").textContent = user.email.charAt(0).toUpperCase();

  const hamburgerBtn = document.getElementById("hamburgerBtn");
  const sidebar = document.getElementById("sidebar");
  if (hamburgerBtn && sidebar) {
    hamburgerBtn.addEventListener("click", () => sidebar.classList.toggle("open"));
  }

  await checkSubscription(user.id);
  await loadReports();
  await loadTransactions();
  wirePaywallModal();
  if (window.hideLoader) hideLoader();
});

// ---------- Subscription status ----------
async function checkSubscription(userId) {
  const REPORTS_INCLUDED_PLANS = ["trial", "monthly", "annual", "institution"];
  let data = null;
  try {
    const result = await supabaseClient
      .from("profiles")
      .select("is_subscribed, subscription_expires_at, subscription_plan")
      .eq("id", userId)
      .single();

    if (result.error) throw result.error;
    data = result.data;

    const notExpired = !data.subscription_expires_at || new Date(data.subscription_expires_at) > new Date();
    const planIncludesReports = REPORTS_INCLUDED_PLANS.includes(String(data.subscription_plan || "").toLowerCase());
    isSubscribed = !!(data.is_subscribed && notExpired && planIncludesReports);
  } catch (err) {
    console.error("Subscription check failed:", err);
    isSubscribed = false; // fail safe — treat as free tier rather than block the page
  }

  const badge = document.getElementById("subStatusBadge");
  if (badge) {
    const onWeeklyOnly = !isSubscribed && String(data?.subscription_plan || "").toLowerCase() === "weekly" && !!data?.is_subscribed;
    badge.textContent = isSubscribed
      ? "✓ Subscribed — full access"
      : onWeeklyOnly
        ? "Weekly plan — upgrade to Monthly for full reports"
        : "Free plan — 40% preview";
    badge.style.color = isSubscribed ? "var(--accent)" : "var(--muted)";
  }

  const subCardTitle = document.getElementById("subCardTitle");
  const subCardStatus = document.getElementById("subCardStatus");
  const standaloneBtn = document.getElementById("standaloneSubscribeBtn");
  const planIncludedNote = document.getElementById("planIncludedNote");
  const currentPlan = String(data?.subscription_plan || "").toLowerCase();

  if (subCardStatus && standaloneBtn) {
    if (isSubscribed) {
      subCardTitle.textContent = `${currentPlan.charAt(0).toUpperCase()}${currentPlan.slice(1)} plan — active`;
      subCardStatus.textContent = data?.subscription_expires_at
        ? `Full report access until ${new Date(data.subscription_expires_at).toLocaleDateString()}.`
        : "Full access to every report.";
      standaloneBtn.style.display = "none";
      planIncludedNote.textContent = "";
    } else if (currentPlan === "weekly") {
      subCardTitle.textContent = "Weekly plan — active";
      subCardStatus.textContent = "Your Weekly plan doesn't include full Reports access.";
      standaloneBtn.textContent = "Upgrade to Monthly →";
      standaloneBtn.style.display = "";
      planIncludedNote.innerHTML = "Reports are included in <b>Monthly</b>, <b>Annual</b>, and <b>Institution</b> plans.";
    } else {
      subCardTitle.textContent = "Your Subscription";
      subCardStatus.textContent = "You're on the free tier — unlock every report with a paid plan.";
      standaloneBtn.textContent = "View plans →";
      standaloneBtn.style.display = "";
      planIncludedNote.innerHTML = "Reports are included in <b>Monthly</b>, <b>Annual</b>, and <b>Institution</b> plans.";
    }
  }
}

// ---------- Reports (gated) ----------
async function loadReports() {
  const listEl = document.getElementById("reportsList");
  const subtitleEl = document.getElementById("reportsSubtitle");

  try {
    // Preferred: a database function (works without exposing the cadastral schema).
    let data = null, count = 0, error = null;
    const rpc = await supabaseClient.rpc("list_report_parcels", { result_limit: 20 });
    if (!rpc.error && rpc.data) {
      data = rpc.data.rows || []; count = Number(rpc.data.count) || data.length;
    } else {
      window.__gxRptErr = rpc.error && rpc.error.message;
      // Fallback for projects that did expose the schema.
      const r = await supabaseClient.schema("cadastral").from("parcels")
        .select("*", { count: "exact" }).order("data_date", { ascending: false }).limit(20);
      data = r.data; count = r.count; error = r.error;
    }

    if (error) throw error;

    subtitleEl.textContent = `${count || 0} parcel${count === 1 ? "" : "s"} analyzed`;

    if (!data || data.length === 0) {
      listEl.innerHTML = emptyState(
        "📄",
        "No reports yet. Reports will appear here automatically once parcel data is ingested into the cadastral.parcels table."
      );
      return;
    }

    renderGatedList(listEl, data, rowToReportHTML);
  } catch (err) {
    console.error("Reports load error:", err);
    subtitleEl.textContent = "Unable to load reports";
    listEl.innerHTML = emptyState(
      "⚠️",
      "Reports couldn't be loaded. Run run-reports-list.sql once in the Supabase SQL Editor, then reload this page." + (window.__gxRptErr ? " (Reason: " + window.__gxRptErr + ")" : "")
    );
  }
}

async function loadTransactions() {
  const listEl = document.getElementById("transactionsList");

  try {
    const { data, error } = await supabaseClient
      .from("land_transactions")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(20);

    if (error) throw error;

    if (!data || data.length === 0) {
      listEl.innerHTML = emptyState("💰", "No transactions recorded yet.");
      return;
    }

    renderGatedList(listEl, data, rowToTransactionHTML);
  } catch (err) {
    console.error("Transactions load error:", err);
    listEl.innerHTML = emptyState(
      "⚠️",
      "Transactions couldn't be loaded. Make sure the land_transactions table is exposed via PostgREST."
    );
  }
}

// Renders the first 40% of rows normally; if not subscribed, the rest render
// blurred with a single paywall card overlaid on top of them.
function renderGatedList(listEl, rows, rowRenderer) {
  if (isSubscribed) {
    listEl.innerHTML = rows.map(rowRenderer).join("");
    return;
  }

  const visibleCount = Math.max(1, Math.ceil(rows.length * FREE_PREVIEW_RATIO));
  const visibleRows = rows.slice(0, visibleCount);
  const lockedRows = rows.slice(visibleCount);

  let html = visibleRows.map(rowRenderer).join("");

  if (lockedRows.length > 0) {
    html += `
      <div class="locked-wrap">
        <div class="locked-rows">${lockedRows.map(rowRenderer).join("")}</div>
        <div class="paywall-overlay">
          <div class="paywall-card">
            <div style="font-size:22px;margin-bottom:6px;">🔒</div>
            <p><b>${lockedRows.length} more result${lockedRows.length === 1 ? "" : "s"}</b> hidden</p>
            <p class="fine">Included in Monthly, Annual, and Institution plans</p>
            <button class="btn-solid subscribe-btn">View plans →</button>
          </div>
        </div>
      </div>`;
  }

  listEl.innerHTML = html;
}

function rowToReportHTML(row) {
  const title = row.upi || `Parcel ${row.gid ?? ""}`;
  const location = [row.cell, row.sector, row.district].filter(Boolean).join(", ") || "Unknown location";
  const date = row.data_date ? new Date(row.data_date).toLocaleDateString() : "";
  const landUse = row.land_use || null;

  return `
    <div class="report-row">
      <div>
        <div class="report-title">${escapeHTML(title)}</div>
        <div class="report-sub">${escapeHTML(location)}${date ? " · " + date : ""}</div>
      </div>
      <div style="display:flex;align-items:center;gap:8px;">
        ${landUse ? `<span class="score-pill" style="background:rgba(34,224,171,.15);color:var(--accent);">${escapeHTML(landUse)}</span>` : ""}
        <button class="save-report-btn" data-gid="${row.gid ?? ""}" data-upi="${escapeHTML(row.upi || "")}" data-district="${escapeHTML(row.district || "")}" data-sector="${escapeHTML(row.sector || "")}" data-cell="${escapeHTML(row.cell || "")}" data-landuse="${escapeHTML(row.land_use || "")}" style="background:transparent;border:1px solid var(--border);color:var(--muted);border-radius:8px;padding:5px 9px;font-size:11px;cursor:pointer;">❤ Save</button>
      </div>
    </div>`;
}

function rowToTransactionHTML(row) {
  const title = row.parcel_id || row.upi || `Transaction ${row.id ?? ""}`;
  const amount = row.amount ? formatRWF(row.amount) : "—";
  const date = row.created_at ? new Date(row.created_at).toLocaleDateString() : "";

  return `
    <div class="report-row">
      <div>
        <div class="report-title">${escapeHTML(title)}</div>
        <div class="report-sub">${date}</div>
      </div>
      <div class="report-title">${amount}</div>
    </div>`;
}

function scorePill(score) {
  let color = "var(--danger)", bg = "rgba(239,68,68,.15)";
  if (score >= 70) { color = "var(--accent)"; bg = "rgba(34,224,171,.15)"; }
  else if (score >= 50) { color = "var(--yellow)"; bg = "rgba(234,179,8,.15)"; }
  return `<span class="score-pill" style="background:${bg};color:${color};">${score}</span>`;
}

function formatRWF(amount) {
  return new Intl.NumberFormat("en-RW", { style: "currency", currency: "RWF", maximumFractionDigits: 0 }).format(amount);
}

function emptyState(icon, message) {
  return `<div class="empty-state"><div class="icon">${icon}</div><p>${message}</p></div>`;
}

function escapeHTML(str) {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}

// ---------- Subscribe buttons → dedicated Subscription page ----------
function wirePaywallModal() {
  // Delegate clicks since "Subscribe" buttons are created dynamically inside gated lists
  document.addEventListener("click", (e) => {
    if (e.target.classList.contains("subscribe-btn")) {
      window.location.href = "subscription.html";
    }
    if (e.target.classList.contains("save-report-btn")) {
      saveReportAsProperty(e.target);
    }
  });
}

async function saveReportAsProperty(btn) {
  const gid = btn.dataset.gid ? Number(btn.dataset.gid) : null;
  const upi = btn.dataset.upi || null;
  btn.disabled = true;
  btn.textContent = "Saving…";
  try {
    const { data: { session } } = await supabaseClient.auth.getSession();
    if (!session) throw new Error("Not signed in");

    const { data: existing } = await supabaseClient
      .from("saved_properties")
      .select("id")
      .eq("user_id", session.user.id)
      .eq("parcel_gid", gid)
      .maybeSingle();

    if (existing) {
      btn.textContent = "✓ Saved";
      return;
    }

    const { error } = await supabaseClient.from("saved_properties").insert({
      user_id: session.user.id,
      parcel_gid: gid,
      upi,
      district: btn.dataset.district || null,
      sector: btn.dataset.sector || null,
      cell: btn.dataset.cell || null,
      land_use: btn.dataset.landuse || null,
    });
    if (error) throw error;
    btn.textContent = "✓ Saved";
  } catch (err) {
    console.error("Save report failed:", err);
    btn.disabled = false;
    btn.textContent = "❤ Save";
    alert("Couldn't save: " + (err.message || err));
  }
}
