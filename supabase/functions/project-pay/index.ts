// GeoNEXA — pay the project submission fee (3,000 RWF, read from the database).
// Deploy: supabase functions deploy project-pay      Uses the same FLW_SECRET_KEY secret as class-pay.
const ALLOWED = ["https://geonexa-source.github.io", "https://geonexa01network.vercel.app", "https://geonexa.org", "https://www.geonexa.org"];
let ORIGIN = ALLOWED[0];
const cors = () => ({ "Access-Control-Allow-Origin": ORIGIN, "Vary": "Origin", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" });
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors(), "Content-Type": "application/json" } });
const URL_ = () => Deno.env.get("SUPABASE_URL")!, SVC = () => Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, ANON = () => Deno.env.get("SUPABASE_ANON_KEY")!;
const svcH = () => ({ apikey: SVC(), Authorization: `Bearer ${SVC()}`, "Content-Type": "application/json" });
async function whoami(req: Request) {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const r = await fetch(`${URL_()}/auth/v1/user`, { headers: { Authorization: `Bearer ${token}`, apikey: ANON() } });
  if (!r.ok) return null; const u = await r.json(); return u?.id ? { user: u, token } : null;
}
async function allowed(uid: string, fn: string, limit: number) {
  const r = await fetch(`${URL_()}/rest/v1/rpc/gx_fn_hit`, { method: "POST", headers: svcH(), body: JSON.stringify({ p_user: uid, p_fn: fn, p_limit: limit }) });
  return !(r.ok && (await r.json()) === false);
}
async function fee(): Promise<number> {
  const r = await fetch(`${URL_()}/rest/v1/rpc/project_fee`, { method: "POST", headers: svcH(), body: "{}" });
  const n = r.ok ? Number(await r.json()) : 3000; return Number.isFinite(n) && n > 0 ? Math.floor(n) : 3000;
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
Deno.serve(async (req) => {
  ORIGIN = ALLOWED.includes(req.headers.get("origin") || "") ? req.headers.get("origin")! : ALLOWED[0];
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors() });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);
  try {
    const me = await whoami(req); if (!me) return json({ error: "Please sign in again." }, 401);
    // the admin can switch Submit a Project off (or only open it to test accounts): then nobody else may pay
    const ok = await fetch(`${URL_()}/rest/v1/rpc/gx_feature_ok`, { method: "POST", headers: { apikey: ANON(), Authorization: `Bearer ${me.token}`, "Content-Type": "application/json" }, body: JSON.stringify({ k: "projects" }) });
    if (ok.ok && (await ok.json()) === false) return json({ error: "Project submission is not open yet." }, 403);
    if (!(await allowed(me.user.id, "project-pay", 12))) return json({ error: "Too many payment attempts today. Try again tomorrow." }, 429);
    const key = Deno.env.get("FLW_SECRET_KEY"); if (!key) return json({ error: "Payments are not set up yet (FLW_SECRET_KEY)." }, 500);
    const b = await req.json().catch(() => ({}));
    const network = String(b.network || "").toUpperCase(), phone = String(b.phone || "").replace(/[\s-]/g, "");
    if (!["MTN", "AIRTEL"].includes(network)) return json({ error: "Choose MTN or Airtel." }, 400);
    if (!/^(\+?250|0)7[2389]\d{7}$/.test(phone)) return json({ error: "Enter a Rwanda phone number like 0788123456." }, 400);
    // one unused paid fee at a time is enough: do not charge twice for nothing
    const unused = await fetch(`${URL_()}/rest/v1/rpc/project_my_state`, { method: "POST", headers: { apikey: ANON(), Authorization: `Bearer ${me.token}`, "Content-Type": "application/json" }, body: "{}" });
    if (unused.ok) { const st = await unused.json(); if (Array.isArray(st?.credits) && st.credits.length >= 1) return json({ error: "You already paid. Send your project now." }, 409); }
    const amount = await fee();
    const tx = `PRJ-${me.user.id.slice(0, 8)}-${Date.now()}`;
    const ins = await fetch(`${URL_()}/rest/v1/project_payments`, { method: "POST", headers: { ...svcH(), Prefer: "return=minimal" },
      body: JSON.stringify({ tx_ref: tx, user_id: me.user.id, amount, network, phone }) });
    if (!ins.ok) return json({ error: "Could not start the payment." }, 500);
    const f = await fetch("https://api.flutterwave.com/v3/charges?type=mobile_money_rwanda", {
      method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ phone_number: phone, amount, currency: "RWF", email: me.user.email, tx_ref: tx, network, fullname: me.user.email }) });
    const d = await f.json().catch(() => ({}));
    if (d.status !== "success") {
      await fetch(`${URL_()}/rest/v1/project_payments?tx_ref=eq.${tx}`, { method: "PATCH", headers: svcH(), body: JSON.stringify({ status: "failed" }) });
      console.error("project-pay: provider refused", d?.message);
      return json({ error: "The payment provider did not accept this. Check the number and try again." }, 502);
    }
    return json({ ok: true, tx_ref: tx, amount, message: "Approve the payment on your phone." });
  } catch (e) { console.error("project-pay", e); return json({ error: "Something went wrong. Try again." }, 500); }
});
