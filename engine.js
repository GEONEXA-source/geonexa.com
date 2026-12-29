/* GeoNEXA Engine — our own rules-and-data engine.
   It reads the plot (UPI, size, land use), the raster layers (slope, flood/risk, vegetation, water, EcoMapper…)
   and nearby activity, then produces scores, risks, a design brief and an indicative cost with the reasons shown.
   Same inputs → same answer. Gemini is only used afterwards to put the result into friendly words.

   Tune the numbers in RULES / RATES below; everything else follows. */
(function () {
  "use strict";

  /* ---------- tunable numbers ---------- */
  var RATES = { // indicative construction cost, RWF per m² built. Planning figures only — calibrate with your QS.
    basic: 350000, standard: 500000, premium: 750000
  };
  var COVERAGE = 0.4, FLOORS_DEFAULT = 1; // share of the plot built on, and storeys, when the user doesn't say
  var RATING = [[75, "Excellent"], [60, "Good"], [45, "Fair"], [30, "Poor"], [0, "Not recommended"]];

  function clamp(n) { return Math.max(0, Math.min(100, Math.round(n))); }
  function rating(n) { for (var i = 0; i < RATING.length; i++) if (n >= RATING[i][0]) return RATING[i][1]; return "Not recommended"; }
  function fmtNum(n) { return Math.round(n).toLocaleString("en"); }
  function money(n) { n = Math.round(n / 1000) * 1000; return n >= 1e6 ? "RWF " + (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + " million" : "RWF " + fmtNum(n); }

  /* ---------- reading the inputs ---------- */
  function landClass(s) {
    var raw = String(s || ""), cm = raw.match(/\b([A-Z]{1,3}\d?[A-C]?)\s*-/);   // zone symbol from the master plans, e.g. R1B, W1A, PF2
    if (cm) {
      var z = cm[1];
      if (/^(A1|A2|F1|F5)$/.test(z)) return "agriculture";
      if (/^(F2|F4|P1|P2|P3B|P3C|ET|B[1-4])$/.test(z)) return "protected";
      if (/^(W\d[AB]?|WB)$/.test(z)) return "wetland";
      if (/^R\d?[AB]?$/.test(z)) return "residential";
      if (z === "C1") return "mixed";
      if (/^C\d$/.test(z)) return "commercial";
      if (/^I\d$/.test(z)) return "industrial";
      if (/^(PF\d|PA|U|T\d)$/.test(z)) return "public";
    }
    s = raw.toLowerCase();
    if (!s.trim()) return "unknown";
    if (/wetland|marsh|swamp|lake|river|water/.test(s)) return "wetland";
    if (/forest|protected|reserve|park|buffer|conserv/.test(s)) return "protected";
    if (/agric|farm|crop|plantation|rural|pasture/.test(s)) return "agriculture";
    if (/industr|factory|warehouse/.test(s)) return "industrial";
    if (/commerc|business|market|office|trade/.test(s)) return "commercial";
    if (/mix/.test(s)) return "mixed";
    if (/resid|house|dwelling|urban|settle/.test(s)) return "residential";
    return "unknown";
  }
  function pick(rasters, kind) { return (rasters || []).filter(function (r) { return r.covered && r.kind === kind && !r.categorical; })[0] || null; }
  function pickAll(rasters, kind) { return (rasters || []).filter(function (r) { return r.covered && r.kind === kind && !r.categorical; }); }

  /* ---------- scoring ---------- */
  function Score(base) { this.v = base; this.why = []; }
  Score.prototype.add = function (pts, note) { this.v += pts; if (pts) this.why.push({ pts: pts, note: note }); return this; };

  function slopeBand(r) { // returns 0..4 (flat → very steep) from degrees when we have them, else from the layer's own level
    if (!r) return null;
    if (r.unit === "°") { var d = r.value; return d < 5 ? 0 : d < 10 ? 1 : d < 15 ? 2 : d < 25 ? 3 : 4; }
    return r.level;
  }
  var SLOPE_WORD = ["flat", "gently sloping", "moderately sloping", "steep", "very steep"];

  var BUILD_LU = { public: [-6, "Public-use zone: private building is limited"], residential: [10, "Residential zoning fits housing"], mixed: [10, "Mixed-use zoning allows housing and business"], commercial: [8, "Commercial zoning allows buildings"], industrial: [-2, "Industrial zoning limits housing"], agriculture: [-15, "Agricultural zoning: building needs a change of land use"], protected: [-45, "Protected or forest land: building is normally not allowed"], wetland: [-50, "Wetland or water area: building is normally not allowed"], unknown: [-10, "Zoning not confirmed"] };
  var FARM_LU = { public: [-12, "Public-use zone: not meant for farming"], agriculture: [26, "Agricultural zoning"], protected: [-25, "Protected land"], wetland: [-20, "Wetland: farming is restricted"], residential: [-18, "Residential zoning"], commercial: [-25, "Commercial zoning"], mixed: [-15, "Mixed-use zoning"], industrial: [-30, "Industrial zoning"] };
  var INV_LU = { public: [-8, "Public-use zone: not for private investment"], commercial: [15, "Commercial zoning"], residential: [10, "Residential zoning"], mixed: [13, "Mixed-use zoning"], industrial: [6, "Industrial zoning"], agriculture: [-4, "Agricultural zoning limits resale uses"], protected: [-40, "Protected land"], wetland: [-40, "Wetland"], unknown: [-6, "Zoning not confirmed"] };

  function share(R, re) { // % of the parcel covered by land-cover classes matching re
    var lc = (R || []).filter(function (r) { return r.covered && r.categorical && r.classes; })[0]; if (!lc) return null;
    return lc.classes.reduce(function (a, c) { return a + (re.test(c.label) ? c.pct : 0); }, 0);
  }
  function assess(input) {
    var p = input.parcel || {}, R = input.rasters || [], area = +p.area_sqm || 0, lc = landClass(p.land_use);
    var slope = pick(R, "slope"), sb = slopeBand(slope), risks = pickAll(R, "risk"), veg = pick(R, "veg"), water = pick(R, "water"), elev = pick(R, "elev");
    var worstRisk = risks.reduce(function (m, r) { return r.level > m ? r.level : m; }, -1);
    var near = input.nearbyCount == null ? null : input.nearbyCount;

    /* build */
    var b = new Score(68);
    var m1 = BUILD_LU[lc]; if (m1) b.add(m1[0], m1[1]);
    if (sb != null) b.add([8, 4, -8, -22, -35][sb], "Ground is " + SLOPE_WORD[sb]);
    if (worstRisk >= 0) b.add([6, 2, -8, -22, -35][worstRisk], "Hazard layers rate this spot " + ["very low", "low", "moderate", "high", "very high"][worstRisk]);
    if (water && water.level >= 3) b.add(-10, "Very close to water or very wet ground");
    if (area) { if (area < 100) b.add(-15, "Very small plot (" + fmtNum(area) + " m²)"); else if (area < 200) b.add(-5, "Small plot (" + fmtNum(area) + " m²)"); else if (area >= 300) b.add(3, "Comfortable plot size (" + fmtNum(area) + " m²)"); }

    var tree = share(R, /tree|forest|mangrove/i), crop = share(R, /crop/i), built = share(R, /built/i), wat = share(R, /water|wetland/i);
    if (tree != null && tree >= 50) b.add(-10, tree + "% of the parcel is tree cover");
    if (wat != null && wat >= 20) b.add(-20, wat + "% of the parcel is water or wetland");

    /* farm */
    var f = new Score(52);
    var m2 = FARM_LU[lc]; if (m2 && m2[0]) f.add(m2[0], m2[1]);
    if (sb != null) f.add([10, 4, -6, -20, -30][sb], "Ground is " + SLOPE_WORD[sb] + (sb >= 3 ? " (soil erosion risk)" : ""));
    if (veg) f.add([-8, -3, 3, 8, 10][veg.level], "Vegetation cover is " + veg.label.toLowerCase());
    if (water) f.add([-6, 0, 5, 5, -6][water.level], water.level >= 4 ? "Waterlogging risk" : water.level <= 0 ? "Very dry ground" : "Moisture is suitable");
    if (worstRisk >= 3) f.add(-12, "High erosion/flood hazard");
    if (area) { if (area >= 2000) f.add(8, "Large enough for real production"); else if (area < 500) f.add(-8, "Small for commercial farming"); }

    if (crop != null && crop >= 50) f.add(10, crop + "% of the parcel is already cropland");
    if (tree != null && tree >= 50) f.add(-8, "Mostly tree cover: clearing may need approval");
    if (wat != null && wat >= 20) f.add(-10, wat + "% is water or wetland");

    /* invest */
    var v = new Score(52);
    var m3 = INV_LU[lc]; if (m3) v.add(m3[0], m3[1]);
    v.add((b.v - 60) * 0.35, "Site is " + (b.v >= 60 ? "easy" : "hard") + " to build on");
    if (worstRisk >= 3) v.add(-15, "High hazard lowers resale value and insurance options");
    if (area >= 300 && area <= 2000) v.add(5, "Plot size is easy to sell");
    if (near != null) { if (near >= 5) v.add(6, near + " registered plots nearby: active area"); else if (near <= 1) v.add(-4, "Few registered plots nearby"); }

    if (built != null && built >= 40) v.add(6, built + "% already built-up: established area");
    var scores = { build: clamp(b.v), farm: clamp(f.v), invest: clamp(v.v) };
    var best = Object.keys(scores).sort(function (a, c) { return scores[c] - scores[a]; })[0];
    var known = (lc !== "unknown") + (area > 0) + Math.min(3, R.filter(function (r) { return r.covered; }).length);
    var conf = known >= 4 ? "High" : known >= 2 ? "Medium" : "Low";

    /* risks */
    var rl = [];
    if (lc === "protected" || lc === "wetland") rl.push({ sev: 3, t: "Land is " + (lc === "wetland" ? "wetland/water" : "protected") + ". Building is normally not allowed.", fix: "Do not buy for construction. Ask the district land office what uses are permitted." });
    if (lc === "unknown") rl.push(p.land_use ? { sev: 1, t: "Zoning is recorded as \u201c" + String(p.land_use).slice(0, 80) + "\u201d, which the score does not use yet.", fix: "Confirm what is allowed on this plot with the district one-stop centre." } : { sev: 1, t: "Zoning is not in our records.", fix: "Confirm zoning with the district one-stop centre before paying anything." });
    if (lc === "public") rl.push({ sev: 2, t: "This plot is zoned for public use (facility, road, utility or administration).", fix: "Private building or sale may be restricted. Confirm with the district one-stop centre." });
    if (lc === "agriculture") rl.push({ sev: 1, t: "Agricultural land: houses need a change of land use.", fix: "Apply for change of use first, or plan for farming." });
    risks.forEach(function (r) { if (r.level >= 3) rl.push({ sev: r.level >= 4 ? 3 : 2, t: r.name + " is rated " + r.label.toLowerCase() + " here.", fix: "Get a site survey, plan drainage and keep clear of the affected area." }); });
    if (sb >= 3) rl.push({ sev: sb >= 4 ? 3 : 2, t: "The ground is " + SLOPE_WORD[sb] + (slope && slope.unit === "°" ? " (about " + slope.value.toFixed(0) + "°)" : "") + ".", fix: "Use terracing, retaining walls and a geotechnical survey. Expect higher foundation cost." });
    if (water && water.level >= 4) rl.push({ sev: 2, t: "Ground is very wet or near water.", fix: "Raise floor levels, plan drainage, test the soil for bearing." });
    if (area && area < 150) rl.push({ sev: 1, t: "Plot is small (" + fmtNum(area) + " m²).", fix: "Keep the design compact and check set-backs from the boundaries." });
    rl.sort(function (a, c) { return c.sev - a.sev; });

    /* design brief */
    var d = { use: best === "farm" ? "Farming" : best === "invest" ? "Investment (resale or rent)" : "Building", lines: [] };
    var floors = FLOORS_DEFAULT, builtM2 = 0;
    if (scores[best] < 45) {
      d.use = "No use recommended yet";
      d.lines.push("None of the three uses scores well on this plot. Read the risks above and ask the district land office what the plot can legally be used for.");
    } else if (best === "farm") {
      d.lines.push("Best use: " + (lc === "agriculture" ? "farming, in line with the zoning." : "farming, but check that the zoning allows it."));
      if (sb >= 2) d.lines.push("Plant along the contours and use terraces or grass strips to stop soil washing away.");
      if (water && water.level <= 1) d.lines.push("Ground is dry: plan irrigation or rainwater harvesting and choose drought-tolerant crops.");
      if (water && water.level >= 4) d.lines.push("Ground is very wet: use raised beds and drainage channels.");
      if (area >= 2000) d.lines.push("Split the plot into blocks with an access track, a storage shed and a water point.");
    } else {
      var where = scores.build >= 45;
      if (!where) d.lines.push("Building is not advised on this plot as it stands. See the risks above before spending money.");
      else {
        if (area && area < 200) { floors = 2; d.lines.push("Compact home: a narrow two-storey house, about 3 rooms, on a small footprint."); }
        else if (area && area < 600) { floors = 2; d.lines.push("Family home: a ground floor plus one upper floor (G+1), with a yard for parking and planting."); }
        else if (area && area < 2000) { floors = 3; d.lines.push("Multi-unit or small commercial building (G+2) with shared parking and a service access."); }
        else if (area) { floors = 2; d.lines.push("Large plot: build in phases. Start with the main building and a service road, and keep the rest of the land for later."); }
        else d.lines.push("Plot size is not known. Confirm the area before designing.");
        d.lines.push("Keep roughly " + Math.round(COVERAGE * 100) + "% of the plot built on and leave the rest for access, drainage and planting. Check the local set-backs.");
        if (sb >= 2) d.lines.push("Cut the building into the slope with a stepped (split-level) floor plan and retaining walls on the uphill side.");
        if (worstRisk >= 3 || (water && water.level >= 3)) d.lines.push("Raise the floor level above the ground and build a drain around the building that carries water away from it.");
        if (elev && elev.value > 2200) d.lines.push("High ground: plan for cool nights, wind and a strong roof.");
        d.lines.push("Use rainwater harvesting and soak-aways, since this also reduces runoff and erosion.");
        builtM2 = area ? Math.round(area * COVERAGE * floors) : 0;
      }
    }
    d.lines.push("Before you pay or build: check the UPI and ownership in LAIS, confirm zoning with the district, and get a geotechnical survey. Apply for the building permit through the district.");

    /* indicative cost */
    var cost = null;
    if (builtM2 > 0) {
      var up = 1 + (sb >= 4 ? 0.3 : sb === 3 ? 0.2 : sb === 2 ? 0.08 : 0) + (worstRisk >= 3 ? 0.1 : 0);
      cost = { builtM2: builtM2, floors: floors, uplift: up, tiers: {} };
      Object.keys(RATES).forEach(function (k) { cost.tiers[k] = builtM2 * RATES[k] * up; });
    }

    return { when: new Date().toISOString(), input: { parcel: p, landClass: lc, area: area, nearbyCount: near }, rasters: R, scores: scores, ratings: { build: rating(scores.build), farm: rating(scores.farm), invest: rating(scores.invest) },
      best: best, confidence: conf, why: { build: b.why, farm: f.why, invest: v.why }, risks: rl, design: d, cost: cost };
  }

  /* ---------- gather the data for a point ---------- */
  async function analyzeAt(loc, opts) {
    var p = Object.assign({}, loc.parcel || {}), near = null, rasters = [];
    var jobs = [];
    var sb = (typeof supabaseClient !== "undefined" && supabaseClient) || window.supabaseClient;
    if (sb && loc.lat != null) {
      jobs.push(sb.rpc("get_nearby_parcels", { search_lat: +loc.lat, search_lng: +loc.lng, radius_m: 500 }).then(function (r) {
        if (r && r.data) { near = r.data.length; if (!p.land_use && r.data[0] && r.data[0].land_use && r.data[0].distance_m < 30) { p.land_use = r.data[0].land_use; p.area_sqm = p.area_sqm || r.data[0].area_sqm; p.upi = p.upi || r.data[0].upi; } }
      }).catch(function () {}));
      if (loc.rasters && loc.rasters.length) rasters = loc.rasters;
      else if (window.GX_RASTER) jobs.push(window.GX_RASTER.readAll(+loc.lat, +loc.lng).then(function (x) { rasters = x; }).catch(function () {}));
    }
    await Promise.all(jobs);
    var out = assess({ parcel: p, rasters: rasters, nearbyCount: near });
    out.location = { label: loc.label, lat: loc.lat, lng: loc.lng };
    return out;
  }

  /* ---------- turning the result into text ---------- */
  var PURPOSE = { build: "Building", farm: "Farming", invest: "Investment" };
  function toText(r) {
    var L = [], loc = r.location || {};
    L.push("GEONEXA ENGINE ASSESSMENT");
    L.push("Plot: " + (r.input.parcel.upi ? "UPI " + r.input.parcel.upi : (loc.label || "Selected location")) + (r.input.area ? " · " + fmtNum(r.input.area) + " m²" : "") + (r.input.parcel.land_use ? " · " + r.input.parcel.land_use : ""));
    L.push("");
    L.push("SCORES (0-100, higher is better)");
    ["build", "farm", "invest"].forEach(function (k) { L.push("- " + PURPOSE[k] + ": " + r.scores[k] + " (" + r.ratings[k] + ")" + (k === r.best ? "  <- best use" : "")); });
    L.push("Confidence: " + r.confidence + " (based on the data available for this spot)");
    L.push("");
    L.push("WHY (" + PURPOSE[r.best] + ")");
    (r.why[r.best] || []).forEach(function (w) { L.push("- " + (w.pts > 0 ? "+" : "") + Math.round(w.pts) + "  " + w.note); });
    var lay = r.rasters.filter(function (x) { return x.covered; });
    if (lay.length) { L.push(""); L.push("DATA LAYERS AT THIS SPOT"); lay.forEach(function (x) { L.push("- " + x.name + ": " + (x.categorical ? x.label : (Math.round(x.value * 100) / 100) + (x.unit ? " " + x.unit : "") + " (" + x.label + ")")); }); }
    L.push(""); L.push("RISKS");
    if (!r.risks.length) L.push("- No major risk found in the data we have."); r.risks.forEach(function (k) { L.push("- " + k.t + " What to do: " + k.fix); });
    L.push(""); L.push("DESIGN BRIEF: " + r.design.use);
    r.design.lines.forEach(function (l) { L.push("- " + l); });
    if (r.cost) {
      L.push(""); L.push("INDICATIVE COST (planning figure, not a quotation)");
      L.push("- Built area about " + fmtNum(r.cost.builtM2) + " m² over " + r.cost.floors + " floor(s).");
      L.push("- Basic finish: " + money(r.cost.tiers.basic) + " · Standard: " + money(r.cost.tiers.standard) + " · Premium: " + money(r.cost.tiers.premium));
      if (r.cost.uplift > 1.005) L.push("- Site conditions add about " + Math.round((r.cost.uplift - 1) * 100) + "% to the base rate.");
      L.push("- Ask a quantity surveyor for a real BOQ before you commit.");
    }
    return L.join("\n");
  }
  function esc(s) { var d = document.createElement("div"); d.textContent = String(s == null ? "" : s); return d.innerHTML; }
  function toHtml(r) {
    var col = function (n) { return n >= 75 ? "#22c55e" : n >= 60 ? "#84cc16" : n >= 45 ? "#eab308" : n >= 30 ? "#f97316" : "#ef4444"; };
    var bars = ["build", "farm", "invest"].map(function (k) {
      return "<div class='ge-row'><span>" + PURPOSE[k] + (k === r.best ? " ★" : "") + "</span><div class='ge-bar'><i style='width:" + r.scores[k] + "%;background:" + col(r.scores[k]) + "'></i></div><b>" + r.scores[k] + "</b></div>";
    }).join("");
    var why = (r.why[r.best] || []).map(function (w) { return "<li class='" + (w.pts > 0 ? "up" : "dn") + "'><b>" + (w.pts > 0 ? "+" : "") + Math.round(w.pts) + "</b> " + esc(w.note) + "</li>"; }).join("");
    var risks = r.risks.length ? r.risks.map(function (k) { return "<li class='s" + k.sev + "'>" + esc(k.t) + " <em>" + esc(k.fix) + "</em></li>"; }).join("") : "<li>No major risk found in the data we have.</li>";
    var design = r.design.lines.map(function (l) { return "<li>" + esc(l) + "</li>"; }).join("");
    var cost = r.cost ? "<h5>Indicative cost</h5><p>About " + fmtNum(r.cost.builtM2) + " m² built: <b>" + money(r.cost.tiers.basic) + "</b> basic · <b>" + money(r.cost.tiers.standard) + "</b> standard · <b>" + money(r.cost.tiers.premium) + "</b> premium. Planning figure only.</p>" : "";
    return "<div class='ge-card'><div class='ge-head'><b>GeoNEXA Engine</b><span>" + (r.scores[r.best] < 45 ? "No use recommended" : esc(r.ratings[r.best]) + " for " + PURPOSE[r.best].toLowerCase()) + " · confidence " + esc(r.confidence) + "</span></div>" + bars +
      "<h5>Why</h5><ul class='ge-why'>" + why + "</ul><h5>Risks</h5><ul class='ge-risk'>" + risks + "</ul><h5>Design brief: " + esc(r.design.use) + "</h5><ul>" + design + "</ul>" + cost + "</div>";
  }
  function toMini(r) {
    var col = function (n) { return n >= 75 ? "#22c55e" : n >= 60 ? "#84cc16" : n >= 45 ? "#eab308" : n >= 30 ? "#f97316" : "#ef4444"; };
    return ["build", "farm", "invest"].map(function (k) {
      return "<div class='ge-row'><span>" + PURPOSE[k] + (k === r.best ? " ★" : "") + "</span><div class='ge-bar'><i style='width:" + r.scores[k] + "%;background:" + col(r.scores[k]) + "'></i></div><b>" + r.scores[k] + "</b></div>";
    }).join("") + (r.risks[0] ? "<div class='ge-risk'><ul><li class='s" + r.risks[0].sev + "'>" + esc(r.risks[0].t) + "</li></ul></div>" : "");
  }
  var css = document.createElement("style");
  css.textContent = ".ge-card{margin:6px 0;padding:14px;border-radius:14px;background:rgba(20,184,166,.08);border:1px solid rgba(20,184,166,.32);font-size:13px;line-height:1.5;color:var(--text,#e8eef2)}" +
    ".ge-head{display:flex;flex-direction:column;gap:2px;margin-bottom:10px}.ge-head b{font-size:14px;color:var(--teal,#2dd4bf)}.ge-head span{color:var(--muted,#8b99a6);font-size:12px}" +
    ".ge-row{display:grid;grid-template-columns:78px 1fr 28px;gap:8px;align-items:center;margin:5px 0}.ge-bar{height:8px;border-radius:5px;background:rgba(255,255,255,.1);overflow:hidden}.ge-bar i{display:block;height:100%;border-radius:5px}" +
    ".ge-card h5{margin:12px 0 4px;font-size:12.5px}.ge-card ul{margin:0;padding-left:18px}.ge-card li{margin:3px 0}.ge-why{list-style:none;padding:0!important}.ge-why li{padding-left:0}.ge-why .up b{color:#22c55e}.ge-why .dn b{color:#f87171}" +
    ".ge-risk li em{display:block;font-style:normal;color:var(--muted,#8b99a6);font-size:12px}.ge-risk .s3{color:#fca5a5}.ge-card p{margin:0}";
  document.head.appendChild(css);

  /* ---------- app help: answers about GeoNEXA itself, no AI call needed ---------- */
  var KB = [
    { k: /plan|subscri|price|pay|upgrade|monthly|annual|weekly|institution/, a: "Open Subscription from the menu to compare plans. Monthly, Annual and Institution plans include GeoNEXA and full PDF reports. Weekly and Free do not include GeoNEXA.", link: ["subscription.html", "View plans"] },
    { k: /profile (photo|picture|pic)|avatar|my photo|upload (a )?photo|change (my )?photo/, a: "Go to Settings → Account and tap Upload photo (or tap your picture). Your photo is cropped to a circle. Use Remove to go back to your initial.", link: ["settings.html", "Open Settings"] },
    { k: /language|kinyarwanda|french|fran[cç]ais|translate/, a: "Settings → Appearance → Language. Choose English, Kinyarwanda or Français, then press Save preferences. The whole site changes after you save.", link: ["settings.html", "Open Settings"] },
    { k: /glass|theme|dark mode|light mode|appearance|colou?r|density/, a: "Settings → Appearance lets you pick the theme, density and Glass mode. Press Save appearance to apply it across the whole site.", link: ["settings.html", "Open Settings"] },
    { k: /raster|layer|ecomapper|legend|slope map|flood map/, a: "In Map Explorer tap the Layers button (top right of the map). Switch a layer on, pick colours or 5 classes, and tap the map to read its value in plain words. Admins add layers in the Admin panel → Raster layers.", link: ["map-explorer.html", "Open Map Explorer"] },
    { k: /measure|distance|area of|satellite|basemap|map style/, a: "In Map Explorer use the right-hand toolbar: Map style (Street, Satellite, Terrain, Dark), My location, Measure (tap points for distance and area) and Back to Rwanda.", link: ["map-explorer.html", "Open Map Explorer"] },
    { k: /map|search (a )?(place|upi)|find (a )?(plot|parcel|upi)|upi/, a: "Open Map Explorer, search a UPI, sector or place, or tap the map. Then choose Analyze with GeoNEXA to get the plot score, risks and design brief.", link: ["map-explorer.html", "Open Map Explorer"] },
    { k: /report|pdf|download/, a: "After GeoNEXA analyses a plot, press Generate PDF Report. Paid plans get the full report and download. Free accounts see a 40% preview.", link: ["reports.html", "My reports"] },
    { k: /save(d)? (a )?(property|plot|parcel)|bookmark|favou?rite/, a: "Saved Properties keeps the plots you picked. Open it from the menu to review or analyse them again.", link: ["saved-properties.html", "Saved properties"] },
    { k: /notaire|notary|land sale|sell (my )?land|buy land|marketplace/, a: "Marketplace lists plots for sale, and Notaires connects you with verified notaires who handle the transaction.", link: ["marketplace.html", "Open Marketplace"] },
    { k: /engineer|surveyor|hire|professional/, a: "Engineers lists verified engineers and surveyors you can contact. Professionals set up their profile in Professional profile setup.", link: ["engineers.html", "Find engineers"] },
    { k: /boq|bill of quantit|quantity|qs |tracker|budget|variance/, a: "BOQ builds a bill of quantities, and the QS tracker follows a project week by week with budget, variance alerts and a cost forecast.", link: ["boq.html", "Open BOQ"] },
    { k: /message|chat|community|dm\b|inbox/, a: "Chat is for direct messages, Community is the open discussion space. Both are in the menu and the bottom bar.", link: ["messages.html", "Open messages"] },
    { k: /alert|notification/, a: "Alerts shows warnings and updates. The bell icon in the top bar also counts unread ones.", link: ["alerts.html", "Open alerts"] },
    { k: /password|forgot|reset|can'?t log|cannot log|login|sign in/, a: "On the login page choose Forgot password. A code is sent to your email, then you set a new password.", link: ["login.html", "Login page"] },
    { k: /sign ?up|register|create (an )?account|verify|otp|code/, a: "Create an account on the Sign up page. We email a 6-digit code to verify it. Check spam if it doesn't arrive.", link: ["signup.html", "Sign up"] },
    { k: /contact|support|help|whatsapp|email us|facebook|instagram/, a: "Reach us from the About page: email, Facebook, Instagram and X.", link: ["about.html", "About GeoNEXA"] },
    { k: /what is geonexa|about geonexa|who (made|built|founded)|co-?founder|team/, a: "GeoNEXA is a Rwandan land-intelligence platform built by University of Rwanda students in Surveying and Geomatics. See the About page for the co-founders.", link: ["about.html", "About GeoNEXA"] },
    { k: /how (do|does|can).*(score|rate|rating|engine|work)|your (score|engine)/, a: "The GeoNEXA Engine scores a plot for building, farming and investment using its zoning, size, and the data layers (slope, hazards, vegetation, water). Every point added or removed is shown in the Why list, so you can check it." }
  ];
  function answerApp(q) {
    q = String(q || "").toLowerCase();
    var asksPlot = /\b(analy[sz]e|score|suitab|should i (buy|build)|is (this|it) (good|safe)|risk|design|cost|estimate|invest)/.test(q);
    var hits = KB.filter(function (e) { return e.k.test(q); });
    if (!hits.length) return null;
    if (asksPlot && !/how (do|does|can)|where|what is/.test(q)) return null;
    return hits[0];
  }
  function wantsAssessment(q) { return /\b(analy[sz]e|assess|score|suitab|suit|build|farm|invest|risk|design|cost|estimate|buy|plot|parcel|safe|flood|slope|report)\b/i.test(String(q || "")); }


  /* what the engine says on its own when Gemini is out of allowance (or unreachable) */
  function fallbackReply(q, hasLocation, hasAssessment, why) {
    var note = why === "limit" || why === "quota" ? "The written AI summary has reached today's limit and returns tomorrow. The GeoNEXA Engine is answering on its own, so nothing is lost.\n\n" : "The written AI summary isn't reachable right now. The GeoNEXA Engine is answering on its own.\n\n";
    if (hasAssessment) return note + "The assessment above is complete: scores, risks, design brief and cost. You can still download the PDF report.";
    var app = null, ql = String(q || "").toLowerCase();
    for (var i = 0; i < KB.length; i++) if (KB[i].k.test(ql)) { app = KB[i]; break; }
    if (app) return note + app.a + (app.link ? "\nOpen: " + app.link[0] : "");
    if (wantsAssessment(q) && !hasLocation) return note + "To assess a plot, pick it first: open Map Explorer, search the UPI or tap the plot, then choose Analyze with GeoNEXA. I'll give you the scores, risks, design brief and cost.";
    return note + "I can still help with: scoring a plot for building, farming or investment (pick one in Map Explorer first), explaining risks and design, rough cost, and using GeoNEXA (plans, photo, language, layers, reports, messages). Try asking one of those.";
  }

  /* a compact fact sheet the AI must stick to when it words the answer */
  function factsFor(r) {
    return "VERIFIED FACTS FROM THE GEONEXA ENGINE (use these numbers; do not invent others):\n" + toText(r);
  }

  window.GX_ENGINE = { assess: assess, analyzeAt: analyzeAt, toText: toText, toHtml: toHtml, toMini: toMini, answerApp: answerApp, wantsAssessment: wantsAssessment, factsFor: factsFor, fallbackReply: fallbackReply, RATES: RATES, landClass: landClass };
})();
