// GeoNEXA — live health checks for the admin System health page (admins only).
// Deploy: supabase functions deploy admin-health
// Checks (never returns a secret, only whether it is set and whether the provider answered):
//   Flutterwave (payments) · LiveKit (video classes) · Gmail SMTP (email) · Supabase Storage (buckets)
// ---- checks (inlined so this file can be pasted into the dashboard) ----
// GeoNEXA — shared live checks used by admin-health (System health page) and health-alert (hourly email).
// Never returns a secret, only whether it is set and whether the provider answered.
const URL_ = () => Deno.env.get("SUPABASE_URL")!, SVC = () => Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

type Result = { status: "ok" | "warn" | "down" | "unset"; ms: number; note: string };
const res = (status: Result["status"], t0: number, note: string): Result => ({ status, ms: Date.now() - t0, note });

// give every check at most 6 seconds so one slow provider cannot hold the page up
async function guarded(fn: () => Promise<Result>): Promise<Result> {
  const t0 = Date.now();
  try {
    return await Promise.race([fn(), new Promise<Result>((r) => setTimeout(() => r(res("down", t0, "No answer within 6 seconds.")), 6000))]);
  } catch (e) { return res("down", t0, "Could not connect: " + String((e as Error)?.message || e).slice(0, 120)); }
}

async function flutterwave(): Promise<Result> {
  const t0 = Date.now(), key = Deno.env.get("FLW_SECRET_KEY");
  if (!key) return res("unset", t0, "Payment key (FLW_SECRET_KEY) is not set.");
  const r = await fetch("https://api.flutterwave.com/v3/banks/RW", { headers: { Authorization: `Bearer ${key}` } });
  if (r.status === 401 || r.status === 403) return res("down", t0, "Flutterwave rejected the payment key. Check FLW_SECRET_KEY.");
  if (!r.ok) return res("warn", t0, `Flutterwave answered with an error (${r.status}).`);
  return res("ok", t0, "Flutterwave answered and accepted the key.");
}

const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const enc = (o: unknown) => b64(new TextEncoder().encode(JSON.stringify(o)));
async function mint(key: string, secret: string, claims: Record<string, unknown>) {
  const head = enc({ alg: "HS256", typ: "JWT" }), body = enc(claims);
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(`${head}.${body}`)));
  return `${head}.${body}.${b64(sig)}`;
}
async function livekit(): Promise<Result> {
  const t0 = Date.now(), url = Deno.env.get("LIVEKIT_URL"), key = Deno.env.get("LIVEKIT_API_KEY"), secret = Deno.env.get("LIVEKIT_API_SECRET");
  const missing = [!url && "LIVEKIT_URL", !key && "LIVEKIT_API_KEY", !secret && "LIVEKIT_API_SECRET"].filter(Boolean);
  if (missing.length) return res("unset", t0, "Not set: " + missing.join(", ") + ".");
  const t = Math.floor(Date.now() / 1000);
  const token = await mint(key!, secret!, { iss: key, sub: "health", nbf: t - 5, exp: t + 60, video: { roomList: true } });
  const base = url!.replace(/^wss:/, "https:").replace(/^ws:/, "http:").replace(/\/+$/, "");
  const r = await fetch(`${base}/twirp/livekit.RoomService/ListRooms`, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: "{}" });
  if (r.status === 401 || r.status === 403) return res("down", t0, "LiveKit rejected the key or secret.");
  if (!r.ok) return res("warn", t0, `LiveKit answered with an error (${r.status}).`);
  return res("ok", t0, "LiveKit answered and accepted the key.");
}

async function smtp(): Promise<Result> {
  const t0 = Date.now(), u = Deno.env.get("GMAIL_USER"), p = Deno.env.get("GMAIL_APP_PASSWORD");
  const missing = [!u && "GMAIL_USER", !p && "GMAIL_APP_PASSWORD"].filter(Boolean);
  if (missing.length) return res("unset", t0, "Not set: " + missing.join(", ") + ".");
  // connect and read the greeting only; nothing is sent and nobody is logged in
  const conn = await Deno.connectTls({ hostname: "smtp.gmail.com", port: 465 });
  try {
    const buf = new Uint8Array(256), n = await conn.read(buf);
    const hello = new TextDecoder().decode(buf.subarray(0, n || 0));
    if (!hello.startsWith("220")) return res("warn", t0, "Gmail answered, but not with the usual greeting.");
    return res("ok", t0, "Gmail mail server answered. (The app password itself is only tested when an email is sent.)");
  } finally { try { conn.close(); } catch (_) { /* already closed */ } }
}

async function storage(): Promise<Result> {
  const t0 = Date.now();
  const r = await fetch(`${URL_()}/storage/v1/bucket`, { headers: { apikey: SVC(), Authorization: `Bearer ${SVC()}` } });
  if (!r.ok) return res("down", t0, `Storage did not answer (${r.status}).`);
  const names = ((await r.json()) as { name: string }[]).map((b) => b.name);
  const need = ["project-files", "verification-docs"].filter((n) => !names.includes(n));
  if (need.length) return res("warn", t0, "Missing bucket: " + need.join(", ") + ".");
  return res("ok", t0, "Storage answered and both file buckets exist.");
}


async function runLiveChecks() {
  const [payments, video, email, files] = await Promise.all([guarded(flutterwave), guarded(livekit), guarded(smtp), guarded(storage)]);
  return { at: new Date().toISOString(), payments, video, email, storage: files };
}

// ---- server ----
const ALLOWED = ["https://geonexa-source.github.io", "https://geonexa01network.vercel.app", "https://geonexa.org", "https://www.geonexa.org"];
let ORIGIN = ALLOWED[0];
const cors = () => ({ "Access-Control-Allow-Origin": ORIGIN, "Vary": "Origin", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" });
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors(), "Content-Type": "application/json" } });
const ANON = () => Deno.env.get("SUPABASE_ANON_KEY")!;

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
