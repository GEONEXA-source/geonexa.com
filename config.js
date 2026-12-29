// GeoNEXA — Supabase config
// Replace these with your actual project values.
// Find them in Supabase Dashboard → Project Settings → API

const SUPABASE_URL = "https://ogwckglzluhjwmucrodb.supabase.co";
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im9nd2NrZ2x6bHVoandtdWNyb2RiIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODY0NDgyNjQsImV4cCI6MjEwMjAyNDI2NH0.kbRoGMj9qjbFKkIzoO3iaz4baRCJX1w04lexpV7-DIc";

// Some mobile networks block *.supabase.co. Requests go through two routes:
//  - direct  : https://<ref>.supabase.co/...
//  - proxy   : <this site>/sb/...  (Vercel rewrite, same origin as the page)
// The route that last worked is remembered; if it fails with a network error
// the other one is tried automatically. Realtime websockets stay direct.
const gxFetch = (function () {
  const KEY = "gx_route";
  const canProxy = /\.vercel\.app$/.test(location.hostname) || location.hostname === "geonexa.org" || location.hostname === "www.geonexa.org";
  const get = () => { try { return sessionStorage.getItem(KEY) || localStorage.getItem(KEY); } catch (e) { return null; } };
  const set = (v) => { try { sessionStorage.setItem(KEY, v); localStorage.setItem(KEY, v); } catch (e) {} };
  const toProxy = (u) => location.origin + "/sb" + u.slice(SUPABASE_URL.length);
  return async function (input, init) {
    const isReq = typeof Request !== "undefined" && input instanceof Request;
    const url = isReq ? input.url : String(input);
    if (!canProxy || url.indexOf(SUPABASE_URL) !== 0) return fetch(input, init);
    // big uploads: keep direct first (proxy body limits)
    const big = /\/storage\/v1\/object\//.test(url) && ((init && init.method) || (isReq && input.method) || "GET") !== "GET";
    const order = (big || get() === "direct") ? ["direct", "proxy"] : ["proxy", "direct"];
    let lastErr;
    for (const route of order) {
      try {
        const target = route === "proxy" ? toProxy(url) : url;
        const req = isReq ? new Request(target, input.clone()) : target;
        const res = await fetch(req, isReq ? undefined : init);
        // proxy missing (404 from static host) -> try the other route
        if (route === "proxy" && res.status === 404 && !/json/.test(res.headers.get("content-type") || "")) { lastErr = new Error("proxy 404"); continue; }
        set(route);
        return res;
      } catch (e) { lastErr = e; if (init && init.signal && init.signal.aborted) throw e; }
    }
    throw lastErr;
  };
})();
window.gxFetch = gxFetch;
window.GX_FN_URL = SUPABASE_URL + "/functions/v1/";

const supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { global: { fetch: gxFetch } });

// Make the client reachable as window.supabaseClient (const alone is not a window property)
window.supabaseClient = supabaseClient;
