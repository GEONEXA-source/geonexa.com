// GeoNEXA AI — check a class payment with the provider, then give the seat.
// Deploy: supabase functions deploy class-pay-verify      Uses the same FLW_SECRET_KEY secret.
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
async function getClass(id: string) {
  const r = await fetch(`${URL_()}/rest/v1/training_classes?id=eq.${encodeURIComponent(id)}&select=*`, { headers: svcH() });
  const a = r.ok ? await r.json() : []; return a[0] || null;
}
Deno.serve(async (req) => {
  ORIGIN = ALLOWED.includes(req.headers.get("origin") || "") ? req.headers.get("origin")! : ALLOWED[0];
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors() });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);
  try {
    const me = await whoami(req); if (!me) return json({ error: "Please sign in again." }, 401);
    if (!(await allowed(me.user.id, "class-pay-verify", 200))) return json({ error: "Too many checks. Wait a moment." }, 429);
    const key = Deno.env.get("FLW_SECRET_KEY"); if (!key) return json({ error: "Payments are not set up yet." }, 500);
    const { tx_ref } = await req.json().catch(() => ({}));
    if (typeof tx_ref !== "string" || !/^CLS-[0-9a-f]{8}-\d{10,}$/.test(tx_ref)) return json({ error: "Unknown payment." }, 400);
    const r = await fetch(`${URL_()}/rest/v1/class_payments?tx_ref=eq.${tx_ref}&user_id=eq.${me.user.id}&select=status`, { headers: svcH() });
    const row = r.ok ? (await r.json())[0] : null; if (!row) return json({ error: "Unknown payment." }, 404);
    if (row.status === "successful") return json({ status: "paid" });
    const f = await fetch(`https://api.flutterwave.com/v3/transactions/verify_by_reference?tx_ref=${encodeURIComponent(tx_ref)}`, { headers: { Authorization: `Bearer ${key}` } });
    const d = await f.json().catch(() => ({}));
    const t = d?.data;
    if (d.status === "success" && t?.status === "successful" && t?.currency === "RWF" && t?.tx_ref === tx_ref) {
      const g = await fetch(`${URL_()}/rest/v1/rpc/class_grant_payment`, { method: "POST", headers: svcH(), body: JSON.stringify({ p_tx: tx_ref, p_flw_id: String(t.id ?? ""), p_paid: Math.floor(Number(t.amount) || 0) }) });
      const res = g.ok ? await g.json() : "error";
      if (res === "ok" || res === "already") return json({ status: "paid" });
      return json({ status: "failed", error: "The amount paid was less than the class price." });
    }
    if (t?.status === "failed") {
      await fetch(`${URL_()}/rest/v1/class_payments?tx_ref=eq.${tx_ref}&status=eq.pending`, { method: "PATCH", headers: svcH(), body: JSON.stringify({ status: "failed" }) });
      return json({ status: "failed", error: "The payment was declined or cancelled." });
    }
    return json({ status: "pending" });
  } catch (e) { console.error("class-pay-verify", e); return json({ error: "Something went wrong. Try again." }, 500); }
});
