// GeoNEXA — Our Services: the company's activities, what is live, and a request form for the rest.
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { var d = document.createElement("div"); d.textContent = String(s == null ? "" : s); return d.innerHTML; };
  var S = [
    { k: "ai", t: "Artificial Intelligence and Software", d: "AI-powered software, digital platforms, applications and technology solutions.", st: "live", link: ["ai-assistant.html", "Open GeoNEXA"] },
    { k: "gis", t: "Geographic Information Systems (GIS)", d: "Geospatial data management, digital mapping, spatial analysis and location intelligence.", st: "live", link: ["map-explorer.html", "Open the map"] },
    { k: "survey", t: "Land Surveying and Field Services", d: "Land, topographical and GPS/GNSS surveys, mapping, land measurement and related field services.", st: "request", note: "Subject to applicable professional licensing and regulatory requirements.", link: ["engineers.html", "Find a surveyor"] },
    { k: "land", t: "Land Intelligence and Real Estate Technology", d: "Digital solutions for land information, property analysis, land risk assessment and real estate intelligence.", st: "live", link: ["property-analysis.html", "Analyse a property"] },
    { k: "sat", t: "Satellite Data and Remote Sensing", d: "Acquisition, processing and analysis of satellite imagery, remote sensing data and Earth observation information.", st: "partly", note: "Map layers are live. Custom imagery processing is on request.", link: ["map-explorer.html", "See map layers"] },
    { k: "match", t: "Project Matching and Partnership Facilitation", d: "Connecting project owners, entrepreneurs, organisations and businesses with partners, investors, funders and service providers.", st: "soon" },
    { k: "consult", t: "Project Development and Consultancy", d: "Project identification, concept development, project design, proposal writing, budgeting and business planning.", st: "request", link: ["quantity-surveying.html", "QS workspace"] },
    { k: "train", t: "Online Training and Capacity Building", d: "Online and in-person training in project development and management, proposal writing, business planning, monitoring and evaluation, GIS and digital skills.", st: "soon" },
    { k: "climate", t: "Environmental and Climate Intelligence", d: "Geospatial environmental analysis, climate risk assessment and data-driven environmental solutions.", st: "partly", note: "Risk layers and daily weather are live. Full climate risk reports are on request.", link: ["map-explorer.html", "See risk layers"] },
    { k: "research", t: "Research, Data Analytics and Consultancy", d: "Research, data processing, analytics and technology-related consultancy.", st: "request" }
  ];
  var TAG = { live: ["Live", "ok"], partly: ["Partly live", "warn"], request: ["On request", "warn"], soon: ["Coming soon", "bad"] };
  var cur = null, sb = null;

  function draw() {
    $("svRoot").innerHTML = "<div class='tools'>" + S.map(function (s, i) {
      var tg = TAG[s.st];
      return "<div class='tool' style='cursor:default'><span class='tag " + tg[1] + "' style='float:right'>" + tg[0] + "</span><b>" + (i + 1) + ". " + esc(s.t) + "</b><span>" + esc(s.d) + "</span>" +
        (s.note ? "<div class='muted' style='margin-top:6px'>" + esc(s.note) + "</div>" : "") +
        "<div class='acts' style='margin-top:10px'>" + (s.link ? "<a class='b g s' href='" + s.link[0] + "'>" + esc(s.link[1]) + "</a>" : "") +
        "<button class='b s' data-k='" + s.k + "' type='button'>" + (s.st === "soon" ? "Tell me when it opens" : "Request this service") + "</button></div></div>";
    }).join("") + "</div><p class='muted' style='margin-top:14px'>GEONEXA GEO-SPATIAL &amp; FIELD SOLUTIONS LTD may undertake other lawful activities related to its objectives, subject to applicable laws, professional requirements and regulatory approvals.</p>" +
      "<div id='srModal' style='display:none;position:fixed;inset:0;z-index:100000;background:rgba(0,0,0,.6);align-items:center;justify-content:center;padding:16px'><div class='card' style='max-width:440px;width:100%;margin:0'><h2 id='srTitle'></h2><label>What do you need?</label><textarea id='srMsg' rows='4' maxlength='1500' style='width:100%;padding:10px 12px;border-radius:9px;border:1px solid var(--border);background:var(--panel-alt);color:var(--text);font:inherit;font-size:13px' placeholder='Tell us about your project, place and timing'></textarea><div style='height:8px'></div><label>Phone or email to reach you</label><input id='srContact' maxlength='200'><p class='muted' id='srErr' style='color:#f87171;min-height:16px'></p><div class='acts'><button class='b' id='srSend' type='button'>Send request</button><button class='b g' id='srCancel' type='button'>Cancel</button></div></div></div>";
    document.querySelectorAll("[data-k]").forEach(function (b) { b.onclick = function () { open(b.dataset.k); }; });
    $("srCancel").onclick = close; $("srSend").onclick = send;
  }
  function open(k) {
    cur = S.filter(function (s) { return s.k === k; })[0];
    if (!sb) { location.href = "login.html"; return; }
    $("srTitle").textContent = (cur.st === "soon" ? "Notify me: " : "Request: ") + cur.t; $("srErr").textContent = "";
    $("srMsg").value = cur.st === "soon" ? "Please tell me when this opens." : ""; $("srModal").style.display = "flex";
  }
  function close() { $("srModal").style.display = "none"; }
  async function send() {
    var m = $("srMsg").value.trim(), c = $("srContact").value.trim();
    if (m.length < 5 || c.length < 5) { $("srErr").textContent = "Please write a short message and how we can reach you."; return; }
    $("srSend").disabled = true;
    var r = await sb.from("service_requests").insert({ service: cur.t, message: m, contact: c });
    $("srSend").disabled = false;
    if (r.error) { $("srErr").textContent = /relation|exist/i.test(r.error.message) ? "Requests are not switched on yet. Please try again soon." : r.error.message; return; }
    close(); $("svRoot").insertAdjacentHTML("afterbegin", "<div class='card' style='border-color:#22e0ab'>Thank you. We received your request for <b>" + esc(cur.t) + "</b> and will contact you.</div>");
    window.scrollTo(0, 0);
  }

  window.addEventListener("load", async function () {
    draw();
    var t = 0; while (!window.supabaseClient && t++ < 40) await new Promise(function (r) { setTimeout(r, 100); });
    sb = window.supabaseClient || null;
  });
})();
