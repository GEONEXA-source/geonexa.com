// GeoNEXA AI — gives a person a key to the live room, only if they paid (or host the class).
// Deploy: supabase functions deploy class-token
// Secrets: supabase secrets set LIVEKIT_URL=wss://YOUR-PROJECT.livekit.cloud LIVEKIT_API_KEY=... LIVEKIT_API_SECRET=...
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
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const enc = (o: unknown) => b64(new TextEncoder().encode(JSON.stringify(o)));
async function mint(key: string, secret: string, claims: Record<string, unknown>) {
  const head = enc({ alg: "HS256", typ: "JWT" }), body = enc(claims);
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(`${head}.${body}`)));
  return `${head}.${body}.${b64(sig)}`;
}
Deno.serve(async (req) => {
  ORIGIN = ALLOWED.includes(req.headers.get("origin") || "") ? req.headers.get("origin")! : ALLOWED[0];
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors() });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);
  try {
    const me = await whoami(req); if (!me) return json({ error: "Please sign in again." }, 401);
    if (!(await allowed(me.user.id, "class-token", 120))) return json({ error: "Too many tries. Wait a moment." }, 429);
    const lk = { url: Deno.env.get("LIVEKIT_URL"), key: Deno.env.get("LIVEKIT_API_KEY"), secret: Deno.env.get("LIVEKIT_API_SECRET") };
    if (!lk.url || !lk.key || !lk.secret) return json({ error: "The live room is not set up yet." }, 500);
    const { class_id } = await req.json().catch(() => ({}));
    if (typeof class_id !== "string" || !UUID.test(class_id)) return json({ error: "Unknown class." }, 400);
    const c = await getClass(class_id);
    if (!c || c.status === "cancelled") return json({ error: "This class is not available." }, 404);
    // ask the database who this person is for this class (uses THEIR login, so the rules are the database's)
    const a = await fetch(`${URL_()}/rest/v1/rpc/class_access`, { method: "POST", headers: { apikey: ANON(), Authorization: `Bearer ${me.token}`, "Content-Type": "application/json" }, body: JSON.stringify({ p_class: class_id }) });
    const role = a.ok ? await a.json() : "none";
    if (role !== "host" && role !== "student") return json({ error: "Pay for this class to join it." }, 403);
    const start = new Date(c.starts_at).getTime(), end = start + c.duration_min * 60000, now = Date.now();
    if (role === "student") {
      if (c.status === "ended" || now > end + 30 * 60000) return json({ error: "This class has ended." }, 403);
      if (now < start - 15 * 60000 && c.status !== "live") return json({ error: "The room opens 15 minutes before the class starts.", opens_at: new Date(start - 15 * 60000).toISOString() }, 403);
    }
    const p = await fetch(`${URL_()}/rest/v1/profiles?id=eq.${me.user.id}&select=full_name`, { headers: svcH() });
    const name = ((p.ok ? (await p.json())[0]?.full_name : "") || me.user.email?.split("@")[0] || "Member").slice(0, 60);
    const t = Math.floor(now / 1000);
    const token = await mint(lk.key, lk.secret, {
      iss: lk.key, sub: me.user.id, name, nbf: t - 5, exp: t + 6 * 3600,
      metadata: JSON.stringify({ role }),
      video: { room: `gx-${class_id}`, roomJoin: true, canPublish: true, canSubscribe: true, canPublishData: true, roomAdmin: role === "host" },
    });
    if (role === "host" && c.status === "scheduled") {
      await fetch(`${URL_()}/rest/v1/training_classes?id=eq.${class_id}`, { method: "PATCH", headers: svcH(), body: JSON.stringify({ status: "live" }) });
    }
    return json({ token, url: lk.url, role, name, title: c.title, ends_at: new Date(end).toISOString() });
  } catch (e) { console.error("class-token", e); return json({ error: "Something went wrong. Try again." }, 500); }
});
