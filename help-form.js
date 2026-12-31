// GeoNEXA — home page "Saba ubufasha" form. No account needed; calls submit_public_request (supabase/public-requests.sql).
(function () {
  "use strict";
  var f = document.getElementById("hfForm"); if (!f) return;
  var $ = function (id) { return document.getElementById(id); };
  function say(t, ok) { var o = $("hfOut"); o.className = "hf-msg " + (ok ? "ok" : "bad"); o.textContent = t; }
  var pos = null;
  $("hfLoc").addEventListener("click", function () {
    var b = $("hfLoc"), n = $("hfLocNote");
    if (!navigator.geolocation) { n.textContent = "Telefone yawe ntishyigikira location. Andika akarere hejuru."; return; }
    b.textContent = "Turashaka aho uri…";
    navigator.geolocation.getCurrentPosition(function (p) {
      pos = { lat: +p.coords.latitude.toFixed(6), lng: +p.coords.longitude.toFixed(6) };
      b.classList.add("on"); b.textContent = "✓ Aho uri hamenyekanye"; n.textContent = "Murakoze. Tuzakoresha aha hantu kugira ngo tuze kugufasha.";
    }, function () { b.textContent = "📍 Koresha aho ndi (location)"; n.textContent = "Ntitwabashije kubona aho uri. Emeza location muri telefone cyangwa wandike akarere."; }, { enableHighAccuracy: true, timeout: 15000 });
  });
  f.addEventListener("submit", async function (e) {
    e.preventDefault();
    var name = $("hfName").value.trim(), phone = $("hfPhone").value.trim(), msg = $("hfMsg").value.trim();
    if (name.length < 2) return say("Andika amazina yawe.", false);
    if (phone.replace(/\D/g, "").length < 9) return say("Andika nimero ya telefone nyayo.", false);
    if (msg.length < 5) return say("Sobanura ikibazo cyawe mu magambo make.", false);
    if (typeof SUPABASE_URL === "undefined" || typeof SUPABASE_ANON_KEY === "undefined") return say("Hari ikibazo cya tekiniki. Ongera ugerageze.", false);
    var b = $("hfBtn"); b.disabled = true; b.textContent = "Birimo koherezwa…";
    try {
      var r = await (window.gxFetch || fetch)(SUPABASE_URL + "/rest/v1/rpc/submit_public_request", {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: SUPABASE_ANON_KEY, Authorization: "Bearer " + SUPABASE_ANON_KEY },
        body: JSON.stringify({ p_name: name, p_phone: phone, p_service: $("hfService").value, p_district: $("hfDistrict").value.trim(), p_message: msg, p_hp: $("hfHp").value, p_lat: pos ? pos.lat : null, p_lng: pos ? pos.lng : null })
      });
      var j = await r.json().catch(function () { return null; });
      if (r.ok && j && j.ok) { f.reset(); pos = null; $("hfLoc").classList.remove("on"); $("hfLoc").textContent = "📍 Koresha aho ndi (location)"; say("Murakoze! Twakiriye ubusabe bwawe. Tuzagufasha vuba kuri telefone cyangwa WhatsApp.", true); }
      else if (j && j.error === "limit") say("Mwohereje ubusabe bwinshi. Mutegereze gato mongere mugerageze.", false);
      else say("Ntibyakunze koherezwa. Ongera ugerageze.", false);
    } catch (_) { say("Ntibyakunze koherezwa. Reba interineti, ongera ugerageze.", false); }
    b.disabled = false; b.textContent = "Ohereza ubusabe";
  });
})();
