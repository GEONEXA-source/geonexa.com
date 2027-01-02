// GeoNEXA — sends a phone push notification for a row in public.notifications (called by the database trigger, see push.sql).
// Deploy with "Verify JWT" OFF (protected by CRON_SECRET):  supabase functions deploy send-push --no-verify-jwt
// Secrets (Supabase → Edge Functions → Secrets, typed only there): VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (mailto:you@example.com), CRON_SECRET
import webpush from "npm:web-push@3.6.7";

const URL_ = () => Deno.env.get("SUPABASE_URL")!, SVC = () => Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const H = () => ({ apikey: SVC(), Authorization: `Bearer ${SVC()}`, "Content-Type": "application/json" });
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  const secret = Deno.env.get("CRON_SECRET");
  if (!secret || req.headers.get("x-cron-secret") !== secret) return json({ error: "Not allowed." }, 401);
  const pub = Deno.env.get("VAPID_PUBLIC_KEY"), priv = Deno.env.get("VAPID_PRIVATE_KEY");
  if (!pub || !priv) return json({ error: "VAPID keys not set." }, 500);
  webpush.setVapidDetails(Deno.env.get("VAPID_SUBJECT") || "mailto:info@geonexa.org", pub, priv);
  const { id } = await req.json().catch(() => ({}));
  if (!id) return json({ error: "id required" }, 400);
  const nr = await fetch(`${URL_()}/rest/v1/notifications?id=eq.${encodeURIComponent(id)}&select=title,body,audience,target_user_ids`, { headers: H() });
  const n = (await nr.json())?.[0]; if (!n) return json({ sent: 0 });
  let q = `${URL_()}/rest/v1/push_subscriptions?select=id,endpoint,p256dh,auth&limit=500`;
  if (n.audience === "specific") { const ids = (n.target_user_ids || []).filter(Boolean); if (!ids.length) return json({ sent: 0 }); q += `&user_id=in.(${ids.join(",")})`; }
  else if (n.audience !== "all") return json({ sent: 0, note: "role broadcasts are not pushed" });
  const subs = (await (await fetch(q, { headers: H() })).json()) || [];
  const payload = JSON.stringify({ title: String(n.title || "GeoNEXA").slice(0, 80), body: String(n.body || "").slice(0, 160), url: "alerts.html" });
  let sent = 0; const dead: string[] = [];
  await Promise.all(subs.map(async (s: any) => {
    try { await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 86400 }); sent++; }
    catch (e: any) { if (e?.statusCode === 404 || e?.statusCode === 410) dead.push(s.id); }
  }));
  if (dead.length) await fetch(`${URL_()}/rest/v1/push_subscriptions?id=in.(${dead.join(",")})`, { method: "DELETE", headers: H() });
  return json({ sent, removed: dead.length });
});
