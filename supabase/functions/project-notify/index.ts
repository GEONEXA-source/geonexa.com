// GeoNEXA — email the person when the team approves (or rejects) their project. Only an admin can call it.
// Deploy: supabase functions deploy project-notify
// Secrets it uses (the same two as the daily weather email): GMAIL_USER, GMAIL_APP_PASSWORD
import { SMTPClient } from "https://deno.land/x/denomailer@1.6.0/mod.ts";
const ALLOWED = ["https://geonexa-source.github.io", "https://geonexa01network.vercel.app", "https://geonexa.org", "https://www.geonexa.org"];
let ORIGIN = ALLOWED[0];
const cors = () => ({ "Access-Control-Allow-Origin": ORIGIN, "Vary": "Origin", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" });
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors(), "Content-Type": "application/json" } });
const URL_ = () => Deno.env.get("SUPABASE_URL")!, SVC = () => Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, ANON = () => Deno.env.get("SUPABASE_ANON_KEY")!;
const svcH = () => ({ apikey: SVC(), Authorization: `Bearer ${SVC()}`, "Content-Type": "application/json" });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));

Deno.serve(async (req) => {
  ORIGIN = ALLOWED.includes(req.headers.get("origin") || "") ? req.headers.get("origin")! : ALLOWED[0];
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors() });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);
  try {
    const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    if (!token) return json({ error: "Please sign in again." }, 401);
    // only a GeoNEXA admin may send these emails
    const adm = await fetch(`${URL_()}/rest/v1/rpc/gx_is_admin`, { method: "POST", headers: { apikey: ANON(), Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: "{}" });
    if (!adm.ok || (await adm.json()) !== true) return json({ error: "Admins only." }, 403);
    const { id } = await req.json().catch(() => ({}));
    if (typeof id !== "string" || !UUID.test(id)) return json({ error: "Unknown project." }, 400);

    const sr = await fetch(`${URL_()}/rest/v1/project_submissions?id=eq.${id}&select=id,user_id,title,status,admin_note`, { headers: svcH() });
    const s = sr.ok ? (await sr.json())[0] : null;
    if (!s) return json({ error: "Project not found." }, 404);
    if (s.status !== "approved" && s.status !== "rejected") return json({ error: "Decide on the project first." }, 400);
    const ur = await fetch(`${URL_()}/auth/v1/admin/users/${s.user_id}`, { headers: svcH() });
    const u = ur.ok ? await ur.json() : null; const to = u?.email;
    if (!to) return json({ error: "This person has no email address." }, 422);
    const name = String(u?.user_metadata?.full_name || u?.user_metadata?.name || "").trim().split(/\s+/)[0] || "there";

    const ok = s.status === "approved";
    const subject = ok ? "Your project was approved by GeoNEXA" : "Update on your GeoNEXA project";
    const note = s.admin_note ? String(s.admin_note) : "";
    const text = ok
      ? `Hello ${name},\n\nGood news: your project "${s.title}" has been approved by the GeoNEXA team.\n${note ? `\nNote from the team: ${note}\n` : ""}\nAll approved projects will be announced soon. We will let you know when yours goes up.\n\nThank you,\nGEONEXA GEO-SPATIAL & FIELD SOLUTIONS LTD`
      : `Hello ${name},\n\nThe GeoNEXA team reviewed your project "${s.title}" and could not approve it this time.\n${note ? `\nReason: ${note}\n` : ""}\nYou are welcome to improve it and submit again.\n\nThank you,\nGEONEXA GEO-SPATIAL & FIELD SOLUTIONS LTD`;
    const html = `<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;color:#10202a">
      <h2 style="color:${ok ? "#0f9488" : "#b42318"};margin:0 0 12px">${ok ? "Your project was approved" : "Your project was not approved"}</h2>
      <p>Hello ${esc(name)},</p>
      <p>${ok ? `Good news: your project <b>${esc(s.title)}</b> has been approved by the GeoNEXA team.` : `The GeoNEXA team reviewed your project <b>${esc(s.title)}</b> and could not approve it this time.`}</p>
      ${note ? `<p style="background:#f2f6f8;border-radius:8px;padding:10px 12px"><b>${ok ? "Note from the team" : "Reason"}:</b> ${esc(note)}</p>` : ""}
      <p>${ok ? "All approved projects will be announced soon. We will let you know when yours goes up." : "You are welcome to improve it and submit again."}</p>
      <p style="color:#5b6b75;font-size:12px;margin-top:24px">GEONEXA GEO-SPATIAL &amp; FIELD SOLUTIONS LTD</p></div>`;

    const user = Deno.env.get("GMAIL_USER"), pass = Deno.env.get("GMAIL_APP_PASSWORD");
    if (!user || !pass) return json({ error: "Email is not set up yet (GMAIL_USER and GMAIL_APP_PASSWORD)." }, 500);
    const client = new SMTPClient({ connection: { hostname: "smtp.gmail.com", port: 465, tls: true, auth: { username: user, password: pass } } });
    try { await client.send({ from: `GeoNEXA <${user}>`, to, subject, content: text, html }); }
    catch (e) { console.error("project-notify send", e); return json({ error: "The email could not be sent. Try again." }, 502); }
    finally { try { await client.close(); } catch (_) { /* ignore */ } }
    await fetch(`${URL_()}/rest/v1/project_submissions?id=eq.${id}`, { method: "PATCH", headers: svcH(), body: JSON.stringify({ email_sent_at: new Date().toISOString() }) });
    return json({ ok: true });
  } catch (e) { console.error("project-notify", e); return json({ error: "Something went wrong. Try again." }, 500); }
});
