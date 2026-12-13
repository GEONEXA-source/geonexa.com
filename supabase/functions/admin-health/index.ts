// GeoNEXA — live health checks for the admin System health page (admins only).
// Deploy: supabase functions deploy admin-health
// Checks (never returns a secret, only whether it is set and whether the provider answered):
//   Flutterwave (payments) · LiveKit (video classes) · Gmail SMTP (email) · Supabase Storage (buckets)
import { runLiveChecks } from "../_shared/health-checks.ts";
const ALLOWED = ["https://geonexa-source.github.io", "https://geonexa01network.vercel.app", "https://geonexa.org", "https://www.geonexa.org"];
let ORIGIN = ALLOWED[0];
const cors = () => ({ "Access-Control-Allow-Origin": ORIGIN, "Vary": "Origin", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" });
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors(), "Content-Type": "application/json" } });
const URL_ = () => Deno.env.get("SUPABASE_URL")!, ANON = () => Deno.env.get("SUPABASE_ANON_KEY")!;

Deno.serve(async (req) => {
  ORIGIN = ALLOWED.includes(req.headers.get("origin") || "") ? req.headers.get("origin")! : ALLOWED[0];
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors() });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);
  try {
    const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    if (!token) return json({ error: "Please sign in again." }, 401);
    // only a full admin may run the checks (asked of the database with THEIR login)
    const a = await fetch(`${URL_()}/rest/v1/rpc/gx_is_admin`, { method: "POST", headers: { apikey: ANON(), Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: "{}" });
    if (!a.ok || (await a.json()) !== true) return json({ error: "Admins only." }, 403);
    return json(await runLiveChecks());
  } catch (_e) { return json({ error: "Health check failed." }, 500); }
});
