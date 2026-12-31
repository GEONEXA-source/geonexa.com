const ENGINEER_AI_ENDPOINT = "https://ogwckglzluhjwmucrodb.supabase.co/functions/v1/ai-assistant";
let session = null, profile = null, subscribed = false, selectedLocation = null, latestAnalysis = null, currentRole = "";
let planLevel = null; // 'monthly' | 'annual' | 'institution' — null means no AI access

// Different subscription tiers get a different depth of AI analysis.
// This is enforced by prepending an instruction to what's sent to the
// AI, so it works regardless of the Edge Function's own internals.
const PLAN_CONFIG = {
  trial:       { label: "Free trial", maxAttempts: 3, promptPrefix: "Give a thorough, detailed analysis of the following question. Cover: a direct answer, relevant zoning/legal considerations, potential risks, and recommended next steps." },
  monthly:     { label: "Monthly", maxAttempts: 3, promptPrefix: "Give a concise, direct answer (2-4 sentences) to the following question." },
  annual:      { label: "Annual",  maxAttempts: 3, promptPrefix: "Give a thorough, detailed analysis of the following question. Cover: a direct answer, relevant zoning/legal considerations, potential risks, and a clear recommendation. Use short labeled sections." },
  institution: { label: "Institution", maxAttempts: 8, promptPrefix: "Give a thorough, professional-grade analysis of the following question, suitable for an institutional user. Cover: a direct answer, relevant zoning/legal considerations, potential risks with a Low/Medium/High rating, and a clear recommendation. Use short labeled sections." },
};

// Frames the SAME underlying parcel data differently depending on who's
// asking — reusing real fields (land_use, suitability, area) rather than
// inventing new scoring systems. Falls back to no extra framing for
// roles not listed here (individual, engineer, surveyor, admin).
const ROLE_LENS = {
  bank: "The person asking is a bank/mortgage underwriter evaluating this parcel as loan collateral. Frame the answer around lending risk: highlight anything affecting collateral value, title/ownership clarity, and classify overall risk as Low/Medium/High based on the parcel's suitability and land use data — do not invent numeric scores beyond what the data supports.",
  developer: "The person asking is a real estate developer assessing development potential. Frame the answer around buildability: relevant zoning/land use, parcel size relative to typical development needs, and factors that would help or hinder a construction project — do not invent ROI or return figures beyond what the data supports.",
};

function gxLog(kind,level,msg){try{supabaseClient.rpc("gx_log_event",{p_kind:kind,p_level:level,p_message:String(msg||"").slice(0,300)}).then(function(){},function(){});}catch(_){}}
document.addEventListener("DOMContentLoaded", init);
async function init(){
 try{

  // Consume any handed-off location immediately, no matter what happens
  // next on this page. If this is skipped until after the subscription
  // check below, an unsubscribed user who lands here via "Analyze with
  // AI" hits the locked screen and this never runs — leaving the pending
  // location stuck in sessionStorage. The NEXT time they go back to
  // dashboard.html to leave, its handoff logic sees that leftover
  // location and immediately redirects them straight back here, trapping
  // them instead of letting them leave freely like any other page.
  restoreLocation();

  const {data,error}=await supabaseClient.auth.getSession();
  if(error||!data.session){location.href="login.html";return;}
  session=data.session;
  document.getElementById("hamb").onclick=()=>document.getElementById("sidebar").classList.toggle("open");
  document.getElementById("signOut").addEventListener("click",async(e)=>{e.preventDefault();if(window.showLoader)showLoader("Signing out…");await supabaseClient.auth.signOut();location.href="login.html";});
  const p=await supabaseClient.from("profiles").select("full_name,role,user_type,is_subscribed,subscription_plan,subscription_expires_at").eq("id",session.user.id).single();
  if(p.error){if(window.hideLoader)hideLoader();showLocked("Profile could not be loaded: "+p.error.message);return;}
  profile=p.data;

  const isAdmin = (profile.role||profile.user_type||"").toLowerCase()==="admin";
  const roleForNav = (profile.role||profile.user_type||"").toLowerCase();
  currentRole = roleForNav;
  const isEngineerRole = ["engineer","surveyor","admin"].includes(roleForNav);
  const navEP = document.getElementById("navEngineerPanel");
  const navTC = document.getElementById("navTeamChat");
  const navReports = document.getElementById("navReports");
  const navSaved = document.getElementById("navSaved");
  if(navEP) navEP.style.display = isEngineerRole ? "" : "none";
  if(navTC) navTC.style.display = isEngineerRole ? "" : "none";
  if(navReports) navReports.style.display = isEngineerRole ? "none" : "";
  if(navSaved) navSaved.style.display = isEngineerRole ? "none" : "";
  const notExpired = !profile.subscription_expires_at || new Date(profile.subscription_expires_at) > new Date();
  const plan = (profile.subscription_plan || "").toLowerCase();
  subscribed = isAdmin || !!(profile.is_subscribed && notExpired && PLAN_CONFIG[plan]);
  planLevel = isAdmin ? "institution" : (subscribed ? plan : null); // admin gets full (institution-level) access

  if(window.hideLoader)hideLoader();

  if(!subscribed){
    document.getElementById("planBadge").textContent = plan === "trial"
      ? "Free trial ended — subscribe to continue"
      : plan === "weekly"
      ? "Weekly plan — GeoNEXA needs Monthly or Annual"
      : "Free plan — subscription required";
    showLocked(plan === "trial"
      ? "Your 15-day free trial has ended. Subscribe to keep using the AI Assistant. Your saved work is safe."
      : "GeoNEXA is available on Monthly, Annual, and Institution plans. Weekly and free accounts don't include AI access.");
    return;
  }

  document.getElementById("planBadge").textContent = isAdmin ? "✓ Admin — full AI access" : `✓ ${PLAN_CONFIG[plan].label} plan — GeoNEXA access`;
  document.getElementById("workspace").style.display="grid";
  document.getElementById("chatForm").addEventListener("submit",sendMessage);
  document.getElementById("reportBtn").addEventListener("click",generateReport);
 }catch(err){
  if(window.hideLoader)hideLoader();
  console.error("GeoNEXA init failed:",err);
  showLocked("Something went wrong loading this page: "+(err.message||err)+". Try refreshing.");
 }
}
function showLocked(msg){document.getElementById("locked").style.display="block";if(msg)document.getElementById("lockStatus").textContent=msg;}
function restoreLocation(){try{const raw=sessionStorage.getItem("geonexa_pending_location");if(!raw)return;sessionStorage.removeItem("geonexa_pending_location");selectedLocation=JSON.parse(raw);renderLocation();}catch(_) {}}
function renderLocation(){const l=selectedLocation;if(!l)return;try{const rb=document.getElementById("reportBtn");if(rb&&!latestAnalysis){rb.disabled=false;document.getElementById("reportStatus").textContent="Tap the button for a full plot report, or ask a question first for a tailored one.";}}catch(_){}document.getElementById("locationBox").innerHTML=`<b>${esc(l.label||"Selected location")}</b><br>Lat ${Number(l.lat).toFixed(5)} · Lng ${Number(l.lng).toFixed(5)}${l.parcel?.upi?`<br>UPI: <b>${esc(l.parcel.upi)}</b>`:""}`;}
function formatWait(seconds){const m=Math.ceil(seconds/60);return m<=1?"about a minute":`about ${m} minutes`;}
async function sendMessage(e){e.preventDefault();const input=document.getElementById("chatInput"),msg=input.value.trim();if(!msg)return;
 const btn=document.getElementById("sendBtn");btn.disabled=true;
 const cfg=PLAN_CONFIG[planLevel];
 try{
   const {data:limit,error:limitErr}=await supabaseClient.rpc("check_ai_limit_allowed",{p_user_id:session.user.id,p_max_attempts:cfg.maxAttempts});
   if(limitErr){append("assistant","Couldn't verify rate limit — try again shortly.");btn.disabled=false;return;}
   if(!limit.allowed){append("assistant",`You've hit the question limit for now. Try again in ${formatWait(limit.retry_after_seconds)}.`);btn.disabled=false;return;}
   await supabaseClient.rpc("record_ai_attempt",{p_user_id:session.user.id});
 }catch(_){ /* fail open — never block on the limiter itself misbehaving */ }
 append("user",msg);input.value="";if(window.GX_REPORT)GX_REPORT("ai_request");
 let engineResult=null;
 if(window.GX_ENGINE){
   const app=GX_ENGINE.answerApp(msg);
   if(app){const row=append("assistant",app.a);if(app.link){const a=document.createElement("a");a.href=app.link[0];a.textContent=" "+app.link[1]+" →";a.style.color="var(--teal,#2dd4bf)";row.appendChild(a);}btn.disabled=false;return;}
   if(selectedLocation&&GX_ENGINE.wantsAssessment(msg)){
     const wait=append("assistant","Reading the plot, the map layers and nearby data…");
     try{engineResult=await GX_ENGINE.analyzeAt(selectedLocation);wait.className="msg assistant engine";wait.innerHTML=GX_ENGINE.toHtml(engineResult);}catch(err){console.error("Engine failed:",err);wait.textContent="The GeoNEXA Engine couldn't read this plot; continuing with the AI answer.";}
   }
 }
 const thinking=append("assistant","Thinking…");
 const apiMessage=`${cfg.promptPrefix}${ROLE_LENS[currentRole] ? " " + ROLE_LENS[currentRole] : ""}${engineResult?"\n\n"+GX_ENGINE.factsFor(engineResult)+"\n\nWord your answer in plain, friendly language using ONLY the verified facts above for scores, risks and costs. Do not contradict them.":""}\n\nQuestion: ${msg}`;
 // Gemini's free daily allowance is shared by every user. When it is used up, the GeoNEXA Engine answers on its own until it resets.
 const engineOnly=async(why)=>{
   thinking.textContent=GX_ENGINE.fallbackReply(msg,!!selectedLocation,!!engineResult,why);
   if(engineResult){latestAnalysis={message:msg,reply:GX_ENGINE.toText(engineResult),engine:engineResult,location:selectedLocation,plan:planLevel,timestamp:new Date().toISOString()};sessionStorage.setItem("geonexa_latest_ai_analysis",JSON.stringify(latestAnalysis));sessionStorage.setItem("geonexa_report_payload",JSON.stringify(latestAnalysis));document.getElementById("reportBtn").disabled=false;document.getElementById("reportStatus").textContent="Engine report ready — you can generate and download the PDF.";}
   btn.disabled=false;if(window.hideLoader)hideLoader();
 };
 try{const rs=await supabaseClient.rpc("gx_ai_reserve");if(!rs.error&&rs.data&&rs.data.allowed===false){await engineOnly("limit");return;}}catch(_){ /* function not installed yet: carry on with Gemini */ }
 try{const res=await (window.gxFetch||fetch)(ENGINEER_AI_ENDPOINT,{method:"POST",headers:{"Content-Type":"application/json","Authorization":`Bearer ${session.access_token}`},body:JSON.stringify({message:apiMessage,context:{user_type:profile.user_type,role:profile.role,plan:planLevel,workspace:"engineer"},location:(function(){try{return JSON.parse(localStorage.getItem("gx_prefs")||"{}").grounded_ai===false?null:selectedLocation}catch(_){return selectedLocation}})()})});const data=await res.json();if(!res.ok){const m=String(data.error||data.message||"");if(res.status===429||res.status===503||/quota|rate.?limit|resource.?exhausted|too many|overloaded|exceed/i.test(m)){try{await supabaseClient.rpc("gx_ai_mark_exhausted");}catch(_){}gxLog("ai","warn","Gemini quota/rate limit reached (status "+res.status+"): "+m.slice(0,160));await engineOnly("quota");return;}gxLog("ai","error","AI request failed ("+res.status+"): "+m.slice(0,160));throw new Error(data.error||`AI request failed (${res.status})`);}thinking.textContent=data.reply||"No response received.";latestAnalysis={message:msg,reply:(engineResult?GX_ENGINE.toText(engineResult)+"\n\nAI SUMMARY\n":"")+(data.reply||"No response received."),engine:engineResult||undefined,location:selectedLocation,plan:planLevel,timestamp:new Date().toISOString()};sessionStorage.setItem("geonexa_latest_ai_analysis",JSON.stringify(latestAnalysis));sessionStorage.setItem("geonexa_report_payload",JSON.stringify(latestAnalysis));document.getElementById("reportBtn").disabled=false;document.getElementById("reportStatus").textContent="Full report ready — you can generate and download the PDF.";}catch(err){gxLog("ai","error","AI call crashed: "+(err&&err.message));if(engineResult){thinking.textContent="The written AI summary is unavailable right now, but the GeoNEXA Engine assessment above is complete and can be downloaded.";latestAnalysis={message:msg,reply:GX_ENGINE.toText(engineResult),engine:engineResult,location:selectedLocation,plan:planLevel,timestamp:new Date().toISOString()};sessionStorage.setItem("geonexa_latest_ai_analysis",JSON.stringify(latestAnalysis));sessionStorage.setItem("geonexa_report_payload",JSON.stringify(latestAnalysis));document.getElementById("reportBtn").disabled=false;document.getElementById("reportStatus").textContent="Engine report ready — you can generate and download the PDF.";}else{await engineOnly("error");}}finally{btn.disabled=false;if(window.hideLoader)hideLoader();}}
function append(role,text){const row=document.createElement("div");row.className=`msg ${role}`;row.textContent=text;document.getElementById("chatLog").appendChild(row);document.getElementById("chatLog").scrollTop=999999;return row;}
async function generateReport(){
 if(!latestAnalysis?.reply){const raw=sessionStorage.getItem("geonexa_latest_ai_analysis");if(raw)try{latestAnalysis=JSON.parse(raw)}catch(_){} }
 const st=document.getElementById("reportStatus"),btn=document.getElementById("reportBtn");
 // No question asked yet: build the report straight from the GeoNEXA Engine for the selected plot.
 if(!latestAnalysis?.reply){
  if(!selectedLocation){st.textContent="Pick a plot first (Map Explorer or Saved Properties), then tap the button.";return;}
  if(!window.GX_ENGINE){st.textContent="The report engine did not load. Refresh the page and try again.";return;}
  btn.disabled=true;st.textContent="Reading the plot and map layers… this takes a few seconds.";
  try{
   const r=await GX_ENGINE.analyzeAt(selectedLocation);
   latestAnalysis={message:"Full plot assessment",reply:GX_ENGINE.toText(r),engine:r,location:selectedLocation,plan:planLevel,timestamp:new Date().toISOString()};
   sessionStorage.setItem("geonexa_latest_ai_analysis",JSON.stringify(latestAnalysis));
  }catch(err){console.error("Report engine failed:",err);st.textContent="Couldn't read this plot ("+(err&&err.message||"unknown error")+"). Try again, or ask a question first.";btn.disabled=false;return;}
  btn.disabled=false;
 }
 sessionStorage.setItem("geonexa_report_payload",JSON.stringify(latestAnalysis));location.href="ai-report.html";
}
function esc(s){const d=document.createElement("div");d.textContent=String(s??"");return d.innerHTML;}
