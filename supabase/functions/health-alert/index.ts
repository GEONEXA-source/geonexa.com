// GeoNEXA — hourly health alert. Emails you when System health turns red, again every 6 hours while it stays red, and once when it recovers.
// Deploy with "Verify JWT" OFF (requests are protected by CRON_SECRET):  supabase functions deploy health-alert --no-verify-jwt
// Secrets used: CRON_SECRET (same value as in health-alert.sql), GMAIL_USER, GMAIL_APP_PASSWORD, optional ALERT_EMAIL (defaults to GMAIL_USER).
// Test it:  POST {"test":true} with header x-cron-secret  → sends a test email and changes nothing.
import { SMTPClient } from "https://deno.land/x/denomailer@1.6.0/mod.ts";
import { runLiveChecks } from "../_shared/health-checks.ts";

const URL_ = () => Deno.env.get("SUPABASE_URL")!, SVC = () => Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const svcH = () => ({ apikey: SVC(), Authorization: `Bearer ${SVC()}`, "Content-Type": "application/json" });
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));
const REMIND_MS = 6 * 3600 * 1000;

// what counts as red: a service that is down, or a payment/email/class problem in the database
export function findProblems(live: Record<string, any>, db: Record<string, any> | null): string[] {
  const p: string[] = [];
  const names: Record<string, string> = { payments: "Payments (Flutterwave)", video: "Video classes (LiveKit)", email: "Email (Gmail)", storage: "File storage" };
  for (const k of Object.keys(names)) if (live[k]?.status === "down") p.push(`${names[k]}: ${live[k].note}`);
  if (!db) { p.push("Database: the health check could not read the database."); return p; }
  const pay = db.payments || {};
  if ((pay.stuck || 0) > 0) p.push(`${pay.stuck} payment(s) waiting more than 15 minutes.`);
  if ((pay.failed_24h || 0) >= 3) p.push(`${pay.failed_24h} failed payments in the last 24 hours.`);
  if ((db.email?.unsent || 0) > 0) p.push(`${db.email.unsent} decision email(s) were never sent.`);
  if ((db.classes?.stale_live || 0) > 0) p.push(`${db.classes.stale_live} class(es) still marked live long after they should have ended.`);
  return p;
}

async function mail(subject: string, lines: string[]) {
  const user = Deno.env.get("GMAIL_USER"), pass = Deno.env.get("GMAIL_APP_PASSWORD"), to = Deno.env.get("ALERT_EMAIL") || user;
  if (!user || !pass || !to) throw new Error("GMAIL_USER / GMAIL_APP_PASSWORD not set");
  const text = lines.join("\n") + "\n\nOpen Admin → System health to see details.";
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5"><h3 style="margin:0 0 8px">${esc(subject)}</h3><ul>${lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ul><p style="color:#667">Open Admin → System health to see details.</p></div>`;
  const client = new SMTPClient({ connection: { hostname: "smtp.gmail.com", port: 465, tls: true, auth: { username: user, password: pass } } });
  try { await client.send({ from: `GeoNEXA Alerts <${user}>`, to, subject, content: text, html }); }
  finally { try { await client.close(); } catch (_) { /* ignore */ } }
}

Deno.serve(async (req) => {
  const secret = Deno.env.get("CRON_SECRET");
  if (!secret || req.headers.get("x-cron-secret") !== secret) return json({ error: "Not allowed." }, 401);
  try {
    const body = await req.json().catch(() => ({}));
    if (body?.test) { await mail("GeoNEXA health alert: test", ["This is a test. If you can read it, hourly alerts will reach you."]); return json({ ok: true, test: true }); }

    const live = await runLiveChecks();
    const r = await fetch(`${URL_()}/rest/v1/rpc/admin_health_db`, { method: "POST", headers: svcH(), body: "{}" });
    const db = r.ok ? await r.json() : null;
    const problems = findProblems(live as Record<string, any>, db);
    const red = problems.length > 0;

    const sr = await fetch(`${URL_()}/rest/v1/health_alert_state?id=eq.true&select=status,last_alert_at`, { headers: svcH() });
    const st = (sr.ok ? await sr.json() : [])[0] || { status: "ok", last_alert_at: null };
    const last = st.last_alert_at ? new Date(st.last_alert_at).getTime() : 0;
    let sent = "none";
    if (red && (st.status !== "red" || Date.now() - last >= REMIND_MS)) {
      await mail(st.status === "red" ? "GeoNEXA is still having problems" : "GeoNEXA needs attention", problems); sent = "alert";
    } else if (!red && st.status === "red") { await mail("GeoNEXA is working again", ["All checks passed on the latest run."]); sent = "recovered"; }

    await fetch(`${URL_()}/rest/v1/health_alert_state?on_conflict=id`, {
      method: "POST", headers: { ...svcH(), Prefer: "resolution=merge-duplicates" },
      body: JSON.stringify({ id: true, status: red ? "red" : "ok", problems: problems.join("\n"), updated_at: new Date().toISOString(), ...(sent === "alert" ? { last_alert_at: new Date().toISOString() } : {}) }),
    });
    return json({ ok: true, red, sent, problems });
  } catch (e) { console.error("health-alert", e); return json({ error: "Health alert failed." }, 500); }
});
