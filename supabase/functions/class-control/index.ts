// GeoNEXA — live class controls: mute a person, stop their camera or screen, remove them, mute everyone, end the class, list who is in the room.
// Allowed for the class teacher (host) and for full admins. The checks use the caller's own login, so the database decides.
// Deploy: supabase functions deploy class-control      Secrets: LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET (same as class-token)
const ALLOWED = ["https://geonexa-source.github.io", "https://geonexa01network.vercel.app", "https://geonexa.org", "https://www.geonexa.org"];
let ORIGIN = ALLOWED[0];
const cors = () => ({ "Access-Control-Allow-Origin": ORIGIN, "Vary": "Origin", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" });
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors(), "Content-Type": "application/json" } });
const URL_ = () => Deno.env.get("SUPABASE_URL")!, SVC = () => Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, ANON = () => Deno.env.get("SUPABASE_ANON_KEY")!;
const svcH = () => ({ apikey: SVC(), Authorization: `Bearer ${SVC()}`, "Content-Type": "application/json" });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const enc = (o: unknown) => b64(new TextEncoder().encode(JSON.stringify(o)));
async function mint(key: string, secret: string, claims: Record<string, unknown>) {
  const head = enc({ alg: "HS256", typ: "JWT" }), body = enc(claims);
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(`${head}.${body}`)));
  return `${head}.${body}.${b64(sig)}`;
}
async function rpc(token: string, fn: string, args: unknown) {
  const r = await fetch(`${URL_()}/rest/v1/rpc/${fn}`, { method: "POST", headers: { apikey: ANON(), Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(args) });
  return r.ok ? await r.json() : null;
}
const ACTIONS = ["list", "mute_mic", "stop_camera", "stop_share", "remove", "mute_all", "end_class"];

Deno.serve(async (req) => {
  ORIGIN = ALLOWED.includes(req.headers.get("origin") || "") ? req.headers.get("origin")! : ALLOWED[0];
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors() });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);
  try {
    const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    if (!token) return json({ error: "Please sign in again." }, 401);
    const u = await fetch(`${URL_()}/auth/v1/user`, { headers: { Authorization: `Bearer ${token}`, apikey: ANON() } });
    if (!u.ok) return json({ error: "Please sign in again." }, 401);
    const { class_id, action, identity } = await req.json().catch(() => ({}));
    if (typeof class_id !== "string" || !UUID.test(class_id)) return json({ error: "Unknown class." }, 400);
    if (!ACTIONS.includes(action)) return json({ error: "Unknown action." }, 400);
    const role = await rpc(token, "class_access", { p_class: class_id });
    const isAdmin = (await rpc(token, "gx_is_admin", {})) === true;
    if (role !== "host" && !isAdmin) return json({ error: "Only the teacher or an admin can do this." }, 403);

    const lk = { url: Deno.env.get("LIVEKIT_URL"), key: Deno.env.get("LIVEKIT_API_KEY"), secret: Deno.env.get("LIVEKIT_API_SECRET") };
    if (!lk.url || !lk.key || !lk.secret) return json({ error: "The live room is not set up yet." }, 500);
    const room = `gx-${class_id}`, base = lk.url.replace(/^wss:/, "https:").replace(/^ws:/, "http:").replace(/\/+$/, "");
    const t = Math.floor(Date.now() / 1000);
    const jwt = await mint(lk.key, lk.secret, { iss: lk.key, sub: "class-control", nbf: t - 5, exp: t + 60, video: { room, roomAdmin: true, roomList: true } });
    const call = async (svc: string, method: string, body: unknown) => {
      const r = await fetch(`${base}/twirp/livekit.${svc}/${method}`, { method: "POST", headers: { Authorization: `Bearer ${jwt}`, "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (!r.ok) throw new Error(`${method} ${r.status}`);
      return await r.json().catch(() => ({}));
    };
    type P = { identity: string; name?: string; metadata?: string; tracks?: { sid: string; type?: string | number; source?: string | number; muted?: boolean }[] };
    const isTeacher = (p: P) => { try { return JSON.parse(p.metadata || "{}").role === "host"; } catch (_) { return false; } };
    const parts = async (): Promise<P[]> => ((await call("RoomService", "ListParticipants", { room })).participants || []) as P[];
    // LiveKit sends enum values as names or numbers depending on version; accept both
    const src = (s: unknown) => String(s).toUpperCase();
    const isMic = (x: { source?: unknown }) => ["MICROPHONE", "2"].includes(src(x.source));
    const isCam = (x: { source?: unknown }) => ["CAMERA", "1"].includes(src(x.source));
    const isScr = (x: { source?: unknown }) => ["SCREEN_SHARE", "3"].includes(src(x.source));

    if (action === "list") {
      const ps = await parts().catch(() => [] as P[]);
      return json({ people: ps.filter((p) => p.identity !== "class-control").map((p) => ({ identity: p.identity, name: p.name || "Member", teacher: isTeacher(p),
        mic: (p.tracks || []).some((x) => isMic(x) && !x.muted), cam: (p.tracks || []).some((x) => isCam(x) && !x.muted), sharing: (p.tracks || []).some((x) => isScr(x) && !x.muted) })) });
    }
    if (action === "end_class") {
      await fetch(`${URL_()}/rest/v1/training_classes?id=eq.${class_id}`, { method: "PATCH", headers: svcH(), body: JSON.stringify({ status: "ended" }) });
      await call("RoomService", "DeleteRoom", { room }).catch(() => ({}));
      return json({ ok: true });
    }
    const ps = await parts();
    const mute = async (p: P, pick: (x: { source?: unknown }) => boolean) => {
      let n = 0; for (const x of p.tracks || []) if (pick(x) && !x.muted) { await call("RoomService", "MutePublishedTrack", { room, identity: p.identity, track_sid: x.sid, muted: true }); n++; } return n;
    };
    if (action === "mute_all") {
      let n = 0; for (const p of ps) if (!isTeacher(p) && p.identity !== "class-control") n += await mute(p, isMic);
      return json({ ok: true, count: n });
    }
    if (typeof identity !== "string" || !identity || identity.length > 100) return json({ error: "Choose a person." }, 400);
    const target = ps.find((p) => p.identity === identity);
    if (!target) return json({ error: "That person is no longer in the room." }, 404);
    if (isTeacher(target)) return json({ error: "You cannot do this to the teacher." }, 403);
    if (action === "remove") { await call("RoomService", "RemoveParticipant", { room, identity }); return json({ ok: true }); }
    const n = await mute(target, action === "mute_mic" ? isMic : action === "stop_camera" ? isCam : isScr);
    return json({ ok: true, count: n });
  } catch (e) { console.error("class-control", e); return json({ error: "The control did not work. Try again." }, 500); }
});
