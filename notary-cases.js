// GeoNEXA AI — Notary case review (needs supabase/notary-cases.sql). Loaded after notary-panel.js.
(function () {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => { const d = document.createElement("div"); d.textContent = String(s ?? ""); return d.innerHTML; };
  const LABEL = { correction_requested: "Correction requested", rejected: "Rejected", escalated: "Escalated", approved: "Approved", new: "Awaiting review" };
  let cases = [];
  const key = (c) => c.review_status || "new";
  const fmt = (iso) => iso ? new Date(iso).toLocaleString([], { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "";

  async function load() {
    const { data, error } = await supabaseClient.rpc("notary_list_transactions");
    if (error) { $("caseList").innerHTML = `<p class="msg">${/notary_list_transactions|schema cache/i.test(error.message) ? "Case review isn't switched on yet. Run supabase/notary-cases.sql in the Supabase SQL Editor." : esc(error.message)}</p>`; return; }
    cases = data || []; render();
  }
  function render() {
    const q = $("caseSearch").value.trim().toLowerCase(), f = $("caseFilter").value;
    const rows = cases.filter((c) => (f === "all" || key(c) === f) && (!q || [c.title, c.upi, c.buyer, c.seller, c.location].join(" ").toLowerCase().includes(q)));
    $("caseList").innerHTML = rows.length ? rows.map((c) => `<div class="case" data-id="${esc(c.id)}"><div><b>${esc(c.title || "Property sale")}</b><small>${esc(c.upi ? "UPI " + c.upi + " · " : "")}${esc(c.buyer)} ← ${esc(c.seller)} · ${esc(fmt(c.created_at))}</small></div><span class="pill ${key(c)}">${LABEL[key(c)]}</span></div>`).join("") : `<p class="msg">No cases found.</p>`;
    $("caseList").querySelectorAll(".case").forEach((el) => el.addEventListener("click", () => open(el.dataset.id)));
  }
  async function open(id) {
    const c = cases.find((x) => String(x.id) === String(id)); if (!c) return;
    $("caseBox").innerHTML = `<p class="msg">Loading…</p>`; $("caseModal").classList.add("show");
    const { data: hist } = await supabaseClient.rpc("notary_transaction_history", { p_id: c.id });
    $("caseBox").innerHTML = `<h3>${esc(c.title || "Property sale")}</h3>
      <p class="sub" style="margin:0 0 10px">${esc(c.location || "")}${c.upi ? " · UPI " + esc(c.upi) : ""}</p>
      <div class="row"><span class="k">Buyer</span><span class="v">${esc(c.buyer)}</span></div>
      <div class="row"><span class="k">Seller</span><span class="v">${esc(c.seller)}</span></div>
      <div class="row"><span class="k">Price</span><span class="v">${esc(c.price || "—")}</span></div>
      <div class="row"><span class="k">Sale status</span><span class="v">${esc(c.status || "—")}</span></div>
      <div class="row"><span class="k">Payment</span><span class="v">${c.payment_reference ? esc([c.payment_method, c.payment_reference, c.payment_amount].filter(Boolean).join(" · ")) : "Not recorded"}</span></div>
      <div class="note-box">Your decision is saved in the case history with your name and time. It is not an official legal decision or ownership transfer.</div>
      <label class="k" style="font-size:12px">Professional note (required)</label><textarea id="caseNote" placeholder="Reason or review note…"></textarea>
      <div class="cact"><button data-s="correction_requested">Request correction</button><button data-s="escalated">Escalate</button><button data-s="rejected" class="bad">Reject</button><button data-s="approved" class="ok">Approve review</button></div>
      <h3 style="font-size:14px;margin-top:18px">Case history</h3>
      <div class="hist">${(hist || []).length ? hist.map((h) => `<div><b>${esc(LABEL[h.status] || h.status)}</b> · ${esc(h.by)} · ${esc(fmt(h.created_at))}<br>${esc(h.note)}</div>`).join("") : "<div>No actions yet.</div>"}</div>
      <button class="close" id="caseClose" type="button" style="width:100%;margin-top:6px">Close</button>`;
    $("caseClose").onclick = () => $("caseModal").classList.remove("show");
    $("caseBox").querySelectorAll(".cact button").forEach((b) => b.addEventListener("click", async () => {
      const note = $("caseNote").value.trim();
      if (note.length < 3) { $("caseNote").focus(); $("caseNote").style.borderColor = "#f87171"; return; }
      b.disabled = true;
      const { error } = await supabaseClient.rpc("notary_review_transaction", { p_id: c.id, p_status: b.dataset.s, p_note: note });
      if (error) { alert("Couldn't save: " + error.message); b.disabled = false; return; }
      $("caseModal").classList.remove("show"); await load();
    }));
  }
  document.addEventListener("click", (e) => { if (e.target.id === "caseModal") $("caseModal").classList.remove("show"); });
  $("caseSearch").addEventListener("input", render); $("caseFilter").addEventListener("change", render);
  // wait until notary-panel.js has verified the role and revealed the page
  const t = setInterval(() => { if ($("content") && $("content").style.display === "block") { clearInterval(t); load(); } }, 300);
})();
