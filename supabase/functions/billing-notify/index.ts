// GeoNEXA — emails payment receipts and subscription expiry reminders. Runs every 10 minutes (see billing-notify.sql).
// Deploy with "Verify JWT" OFF (protected by CRON_SECRET):  supabase functions deploy billing-notify --no-verify-jwt
// Secrets: CRON_SECRET, GMAIL_USER, GMAIL_APP_PASSWORD. Test: POST {"test":"you@example.com"} with header x-cron-secret sends a sample receipt there.
import { SMTPClient } from "https://deno.land/x/denomailer@1.6.0/mod.ts";

const URL_ = () => Deno.env.get("SUPABASE_URL")!, SVC = () => Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const svcH = () => ({ apikey: SVC(), Authorization: `Bearer ${SVC()}`, "Content-Type": "application/json" });
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));
const money = (n: number, c: string) => `${Math.round(Number(n) || 0).toLocaleString("en-US")} ${c || "RWF"}`;
const date = (d: string) => new Date(d).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "Africa/Kigali" });
const COMPANY = "GEONEXA GEO-SPATIAL & FIELD SOLUTIONS LTD";

function shell(title: string, body: string) {
  return `<div style="font-family:Arial,sans-serif;background:#f4f6f8;padding:20px"><div style="max-width:520px;margin:auto;background:#fff;border-radius:12px;padding:24px;color:#1b2430">
  <div style="font-weight:700;font-size:18px;color:#0f766e">GeoNEXA</div><h2 style="margin:14px 0 10px;font-size:20px">${esc(title)}</h2>${body}
  <p style="color:#7a8794;font-size:12px;margin-top:22px">${esc(COMPANY)}, Rwanda. Keep this email as your proof of payment. You can also open it any time in the app under Receipts.</p></div></div>`;
}
function receiptMail(r: any) {
  const row = (a: string, b: string) => `<tr><td style="padding:7px 0;color:#667;width:42%">${esc(a)}</td><td style="padding:7px 0;font-weight:600">${esc(b)}</td></tr>`;
  const html = shell("Payment received", `<p>Hello${r.name ? " " + esc(r.name) : ""}, thank you. We received your payment.</p>
    <table style="width:100%;border-collapse:collapse;border-top:1px solid #e5e9ee;border-bottom:1px solid #e5e9ee">${row("Receipt number", r.receipt_no)}${row("For", r.label)}${row("Amount", money(r.amount, r.currency))}${row("Date", date(r.paid_at))}${r.via ? row("Paid with", r.via) : ""}${row("Reference", r.ref)}</table>`);
  const text = `Payment received\nReceipt ${r.receipt_no}\nFor: ${r.label}\nAmount: ${money(r.amount, r.currency)}\nDate: ${date(r.paid_at)}\nReference: ${r.ref}\n\n${COMPANY}`;
  return { subject: `Receipt ${r.receipt_no} — ${money(r.amount, r.currency)}`, html, text };
}
function reminderMail(r: any) {
  const when = date(r.expires_at), one = r.stage === 1;
  const html = shell(one ? "Your subscription ends tomorrow" : "Your subscription ends soon", `<p>Hello${r.name ? " " + esc(r.name) : ""},</p><p>Your GeoNEXA subscription ends on <b>${esc(when)}</b>. Renew from <b>Subscription</b> in the app to keep your access without a break.</p>`);
  return { subject: one ? "Your GeoNEXA subscription ends tomorrow" : `Your GeoNEXA subscription ends on ${when}`, html, text: `Your GeoNEXA subscription ends on ${when}. Renew from Subscription in the app to keep your access.\n\n${COMPANY}` };
}

Deno.serve(async (req) => {
  const secret = Deno.env.get("CRON_SECRET");
  if (!secret || req.headers.get("x-cron-secret") !== secret) return json({ error: "Not allowed." }, 401);
  const user = Deno.env.get("GMAIL_USER"), pass = Deno.env.get("GMAIL_APP_PASSWORD");
  if (!user || !pass) return json({ error: "GMAIL_USER / GMAIL_APP_PASSWORD not set." }, 500);
  const client = new SMTPClient({ connection: { hostname: "smtp.gmail.com", port: 465, tls: true, auth: { username: user, password: pass } } });
  try {
    const body = await req.json().catch(() => ({}));
    const send = (to: string, m: { subject: string; html: string; text: string }) => client.send({ from: `GeoNEXA <${user}>`, to, subject: m.subject, content: m.text, html: m.html });
    if (typeof body?.test === "string" && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(body.test)) {
      await send(body.test, receiptMail({ name: "Test", receipt_no: "GX-0000-000000", label: "Sample payment", amount: 5000, currency: "RWF", paid_at: new Date().toISOString(), via: "MTN", ref: "TEST" }));
      return json({ ok: true, test: true });
    }
    const r = await fetch(`${URL_()}/rest/v1/rpc/gx_billing_pending`, { method: "POST", headers: svcH(), body: "{}" });
    if (!r.ok) return json({ error: "Could not read pending emails. Run receipts.sql first." }, 500);
    const pending = await r.json();
    const okReceipts: string[] = [], okReminders: unknown[] = []; let failed = 0;
    for (const x of pending.receipts || []) { try { await send(x.email, receiptMail(x)); okReceipts.push(x.id); } catch (e) { failed++; console.error("receipt mail", x.receipt_no, e); } }
    for (const x of pending.reminders || []) { try { await send(x.email, reminderMail(x)); okReminders.push({ user_id: x.user_id, expires_at: x.expires_at, stage: x.stage }); } catch (e) { failed++; console.error("reminder mail", e); } }
    await fetch(`${URL_()}/rest/v1/rpc/gx_billing_mark`, { method: "POST", headers: svcH(), body: JSON.stringify({ p_receipts: okReceipts, p_reminders: okReminders }) });
    return json({ ok: true, receipts: okReceipts.length, reminders: okReminders.length, failed });
  } catch (e) { console.error("billing-notify", e); return json({ error: "Billing notify failed." }, 500); }
  finally { try { await client.close(); } catch (_) { /* ignore */ } }
});
