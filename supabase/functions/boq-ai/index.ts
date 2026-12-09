// GeoNEXA AI — reads building drawings and drafts a Bill of Quantities (quantities only, no prices).
// Deploy:  supabase functions deploy boq-ai
// Secret:  supabase secrets set GEMINI_API_KEY=your_key      (optional: GEMINI_MODEL, default gemini-flash-latest)
// Only our own sites may call this function from a browser.
const ALLOWED = ["https://geonexa-source.github.io", "https://geonexa01network.vercel.app", "https://geonexa.org", "https://www.geonexa.org"];
let ORIGIN = ALLOWED[0];
const corsFor = () => ({
  "Access-Control-Allow-Origin": ORIGIN,
  "Vary": "Origin",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
});
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...corsFor(), "Content-Type": "application/json" } });
const DAILY_LIMIT = 15;             // drawings analyses per person per day
const MAX_BYTES = 12 * 1024 * 1024; // total size of all uploaded drawings (base64 text)

const PROMPT = `You are an experienced Quantity Surveyor preparing a DRAFT Bill of Quantities from construction drawings.
Rules:
- Take quantities ONLY from dimensions, scales, schedules and notes you can actually read on the drawings or in the user's notes. Never invent dimensions.
- If a quantity needs a scale or dimension that is not shown, still list the item with quantity 0 and explain in "basis" what is missing.
- Group items in trade sections in this order where relevant: Preliminaries, Substructure, Superstructure (concrete, blockwork), Roofing, Doors and Windows, Finishes (floor, wall, ceiling, paint), Plumbing and Drainage, Electrical, External Works.
- Units: m, m2, m3, nr, kg, item. Use the metric system.
- "basis" = short working, for example "12.0 x 8.0 floor area" so the surveyor can check it.
- Do NOT give prices.
- "warnings" = anything unclear, assumed, blurry or missing that the surveyor must verify.
Return JSON only.`;

const SCHEMA = {
  type: "OBJECT",
  properties: {
    summary: { type: "STRING" },
    scale_detected: { type: "STRING" },
    items: { type: "ARRAY", items: { type: "OBJECT", properties: {
      section: { type: "STRING" }, description: { type: "STRING" }, unit: { type: "STRING" },
      quantity: { type: "NUMBER" }, basis: { type: "STRING" } },
      required: ["section", "description", "unit", "quantity", "basis"] } },
    warnings: { type: "ARRAY", items: { type: "STRING" } },
  },
  required: ["summary", "items", "warnings"],
};

Deno.serve(async (req) => {
  const o = req.headers.get("origin") || "";
  ORIGIN = ALLOWED.includes(o) ? o : ALLOWED[0];
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsFor() });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);
  try {
    // 1) the caller must be a signed-in person (the public anon key alone is not enough)
    const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    const url = Deno.env.get("SUPABASE_URL"), svc = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"), anon = Deno.env.get("SUPABASE_ANON_KEY");
    if (!token || !url || !svc || !anon) return json({ error: "Please sign in again." }, 401);
    const who = await fetch(`${url}/auth/v1/user`, { headers: { Authorization: `Bearer ${token}`, apikey: anon } });
    if (!who.ok) return json({ error: "Please sign in again." }, 401);
    const user = await who.json();
    if (!user?.id) return json({ error: "Please sign in again." }, 401);
    // 2) daily limit per person
    const hit = await fetch(`${url}/rest/v1/rpc/gx_fn_hit`, { method: "POST", headers: { apikey: svc, Authorization: `Bearer ${svc}`, "Content-Type": "application/json" }, body: JSON.stringify({ p_user: user.id, p_fn: "boq-ai", p_limit: DAILY_LIMIT }) });
    if (hit.ok && (await hit.json()) === false) return json({ error: `Daily limit reached (${DAILY_LIMIT} analyses). Try again tomorrow.` }, 429);
    const key = Deno.env.get("GEMINI_API_KEY");
    if (!key) return json({ error: "GEMINI_API_KEY is not set for this function." }, 500);
    const { files = [], notes = "", project = "", currency = "RWF" } = await req.json();
    if (!Array.isArray(files) || !files.length) return json({ error: "Upload at least one drawing." }, 400);
    if (files.length > 4) return json({ error: "Maximum 4 drawings per request." }, 400);
    if (files.reduce((n: number, f: { data?: string }) => n + String(f?.data || "").length, 0) > MAX_BYTES) return json({ error: "Files are too large. Use smaller or fewer drawings." }, 413);
    const parts: unknown[] = [{ text: PROMPT + `\nProject: ${project || "n/a"}\nUser notes (scale, materials, thicknesses, extra info): ${String(notes).slice(0, 2000) || "none"}` }];
    for (const f of files) {
      if (!f?.data || !/^(image\/(png|jpeg|webp)|application\/pdf)$/.test(f.mime)) return json({ error: "Only PNG, JPG, WEBP or PDF files." }, 400);
      parts.push({ inline_data: { mime_type: f.mime, data: f.data } });
    }
    const model = Deno.env.get("GEMINI_MODEL") || "gemini-flash-latest";
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({ contents: [{ role: "user", parts }], generationConfig: { temperature: 0.1, responseMimeType: "application/json", responseSchema: SCHEMA } }),
    });
    const data = await r.json();
    if (!r.ok) return json({ error: data?.error?.message || "AI request failed." }, 502);
    const text = data?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text || "").join("") || "";
    let out; try { out = JSON.parse(text); } catch { return json({ error: "The AI answer could not be read. Try a clearer drawing." }, 502); }
    out.items = (out.items || []).filter((i: { description?: string }) => i && i.description);
    return json({ ...out, currency });
  } catch (_e) { return json({ error: "Something went wrong. Please try again." }, 500); }
});
