const $=s=>document.querySelector(s);let db,session;
const feedback=(id,msg)=>{const el=$(id);if(el)el.textContent=msg;};
async function checkYouTubeInbox(){
 const btn=$("#youtube-inbox-check"),state=$("#youtube-inbox-state"),count=$("#youtube-inbox-count"),detail=$("#youtube-inbox-detail"),feedbackEl=$("#inbox-monitor-feedback");
 if(!session?.access_token){if(feedbackEl)feedbackEl.textContent="Sign in again to check comments.";return;}
 if(btn){btn.disabled=true;btn.textContent="Checking…";}
 if(state)state.textContent="Checking";
 if(feedbackEl)feedbackEl.textContent="Contacting YouTube securely…";
 try{
  const r=await fetch("/api/social/youtube/inbox",{method:"POST",headers:{authorization:"Bearer "+session.access_token,accept:"application/json"},cache:"no-store"});
  const d=await r.json();
  if(!r.ok||!d.available)throw Error(d.reason||d.error||"YouTube comment monitoring is unavailable.");
  if(d.scanInProgress){
   if(count)count.textContent="—";
   if(state)state.textContent="Scanning";
   if(detail)detail.textContent=d.message||"Large inbox scan is continuing. Check again to resume.";
   if(feedbackEl)feedbackEl.textContent="Partial results are hidden until the scan is complete. Press the check button again to continue.";
  }else{
   if(count)count.textContent=Number(d.newComments||0).toLocaleString();
   if(state)state.textContent=d.baselineEstablished?"Baseline saved":"Checked";
   if(detail)detail.textContent=d.baselineEstablished?d.baselineMessage:"New top-level comments since last check · scanned "+d.scanned;
   if(feedbackEl)feedbackEl.textContent=d.baselineEstablished?"First check completed. Future checks will count newer comments.":"YouTube comment check completed.";
  }
 }catch(e){
  if(state)state.textContent="Unavailable";
  if(feedbackEl)feedbackEl.textContent=e.message||"Could not check YouTube comments.";
 }finally{if(btn){btn.disabled=false;btn.textContent="Check YouTube comments";}}
}
$("#youtube-inbox-check")?.addEventListener("click",checkYouTubeInbox);
async function init(){try{const c=await fetch("/api/config",{cache:"no-store"}).then(r=>r.json());if(!c.supabaseUrl||!c.supabaseKey)throw Error("Account service is not configured.");const {createClient}=await import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.1/+esm");db=createClient(c.supabaseUrl,c.supabaseKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});const got=await db.auth.getSession();session=got.data.session;if(!session){location.replace("/login.html");return;}await loadDrafts();await loadProviderConnections();}catch(e){feedback("#social-load-state",e.message);}}
async function loadThreadsStatus(){
 const badge=$("#threads-connection-state"),detail=$("#threads-publishing-state");
 try{
  const r=await fetch("/api/social/threads/status",{headers:{authorization:"Bearer "+session.access_token},cache:"no-store"});
  const d=await r.json();if(!r.ok)throw Error(d.message||d.error||"Threads status unavailable");
  if(badge)badge.textContent=d.connected?"Connected · Windsor.ai":"Not connected";
  if(detail)detail.textContent=d.connected?"Windsor text/image path configured · official Threads video support exists but is not yet connected here":(d.message||"Threads account connection required.");
 }catch(e){if(badge)badge.textContent="Setup required";if(detail)detail.textContent=e.message||"Threads status could not be checked.";}
}
async function loadProviderConnections(){
 const tb=$("#tiktok-connection-state");
 if(tb){
  try{
   const r=await fetch("/api/social/tiktok/status",{headers:{authorization:"Bearer "+session.access_token},cache:"no-store"});
   const d=await r.json();
   if(!r.ok)throw Error(d.message||d.error||"TikTok status unavailable");
   tb.textContent=d.connected?"Analytics connected · Windsor.ai":"Analytics not connected";
   const btn=$("#connect-tiktok");if(btn){btn.disabled=!!d.officialApi?.connected;btn.textContent=d.officialApi?.connected?"TikTok account connected":"Connect TikTok account to Mr Light X";}const officialBadge=$("#tiktok-official-connection-state");if(officialBadge)officialBadge.textContent=d.officialApi?.connected?"Official TikTok connected":"Official TikTok not connected";
   const publishing=$("#tiktok-publishing-state");
   if(publishing)publishing.textContent="Publishing is not enabled by the current official TikTok connection. Only basic profile access is requested; publishing requires separate TikTok approval, additional scopes and a tested publishing workflow.";
   const official=$("#tiktok-official-api-state");
   if(official){const a=d.officialApi||{},c=a.capabilities||{};const enabled=[c.profile?"basic profile":"",c.stats?"profile stats":"",c.publicVideos?"public videos":"",c.photoAndVideoDrafts?"photo/video drafts":"",c.directPhotoAndVideo?"direct photo/video posts":"",c.manageOwnPosts?"post management":""].filter(Boolean);official.textContent=a.connected?"Authorized scopes: "+(a.scopes||[]).join(", ")+" · available: "+(enabled.join(" · ")||"no recognized permissions"):(a.message||"Official TikTok Login Kit is not connected. Connect your TikTok account above."); }
   if(d.connected){
    const ar=await fetch("/api/social/tiktok/analytics",{headers:{authorization:"Bearer "+session.access_token},cache:"no-store"});
    const ad=await ar.json();
    if(ar.ok){
     const set=(id,value)=>{const el=$(id);if(el)el.textContent=Number(value).toLocaleString();};
     set("#tiktok-followers",ad.followers);set("#tiktok-likes",ad.likes);set("#tiktok-views",ad.views);
     feedback("#tiktok-analytics-state","Live account overview · "+ad.accountName+" · via Windsor.ai");
    }else feedback("#tiktok-analytics-state",ad.error||"TikTok analytics unavailable.");
   }else feedback("#tiktok-analytics-state",d.message||"Connect TikTok in Windsor.ai to view analytics.");
  }catch(e){tb.textContent="Setup required";feedback("#tiktok-analytics-state",e.message||"Windsor.ai TikTok check failed.");}
 }
 try{
  await loadThreadsStatus();
  const yr=await fetch("/api/social/youtube/status",{headers:{authorization:"Bearer "+session.access_token},cache:"no-store"});
  const yd=await yr.json();
  const yb=$("#youtube-connection-state");
  if(yb)yb.textContent=yd.connected?"Connected · Windsor.ai":yd.configured?"Needs verification":"Windsor API key needed";
  const ybtn=$("#connect-youtube");
  if(ybtn){ybtn.disabled=false;ybtn.textContent="Connect Google / YouTube permissions";}
  const or=await fetch("/api/social/youtube/oauth-status",{headers:{authorization:"Bearer "+session.access_token},cache:"no-store"});
  const od=await or.json();
  const ob=$("#youtube-google-state");
  if(ob)ob.textContent=od.connected?"Google authorised · "+(od.accountName||"YouTube channel"):od.needsReauthorization?"Reconnect required": "Google authorisation needed";
  const os=$("#youtube-google-detail");
  if(os)os.textContent=od.connected?"YouTube API access is authorised for this signed-in channel.":(od.message||"Connect Google separately to enable YouTube comment monitoring.");
  if(yd.connected){
   const ar=await fetch("/api/social/youtube/analytics",{headers:{authorization:"Bearer "+session.access_token},cache:"no-store"});
   const ad=await ar.json();
   if(ar.ok){
    const set=(id,value)=>{const el=$(id);if(el)el.textContent=Number(value).toLocaleString();};
    set("#youtube-subscribers",ad.subscribers);set("#youtube-views",ad.views);set("#youtube-videos",ad.videos);
    feedback("#youtube-analytics-state","Live channel overview · "+ad.channelName+" · via Windsor.ai");
   }else feedback("#youtube-analytics-state",ad.error||"YouTube analytics unavailable.");
  }else feedback("#youtube-analytics-state",yd.message||"Connect YouTube in Windsor.ai to view channel analytics.");
 }catch(e){feedback("#youtube-analytics-state","Windsor.ai connection could not be checked.");}
  try{const [mr,wr]=await Promise.all([fetch("/api/social/meta/status",{cache:"no-store"}),fetch("/api/social/windsor/status",{cache:"no-store"})]);const d=await mr.json();const wd=await wr.json();const fb=$("#facebook-connection-state");const metaBadge=$("#meta-connection-state");if(fb)fb.textContent=wd.connected?"Connected · Windsor.ai":wd.configured?"Needs verification":"Windsor API key needed";if(metaBadge)metaBadge.textContent=d.connected?"Meta API authorised":"Meta API not authorised";}catch{const metaBadge=$("#meta-connection-state");if(metaBadge)metaBadge.textContent="Meta API status unavailable";};
 try{
  const fr=await fetch("/api/social/facebook/analytics",{headers:{authorization:"Bearer "+session.access_token},cache:"no-store"});
  const fd=await fr.json();
  if(fr.ok){
   const set=(id,value)=>{const el=$(id);if(el)el.textContent=Number(value).toLocaleString();};
   set("#facebook-likes",fd.likes);set("#facebook-impressions",fd.impressions);set("#facebook-engagements",fd.engagements);
   feedback("#facebook-analytics-state","Last 7 days · "+fd.pageName+" · via Windsor.ai");
  }else feedback("#facebook-analytics-state",fd.error||"Facebook Page analytics unavailable.");
 }catch(e){feedback("#facebook-analytics-state","Facebook Page analytics could not be checked.");}
 const params=new URLSearchParams(location.search);
 if(params.get("connected")==="1"){feedback("#social-load-state",params.get("connection")+" account connected successfully.");history.replaceState({},"",location.pathname);}
 if(params.get("error")){feedback("#social-load-state",params.get("error"));history.replaceState({},"",location.pathname);}
}
async function connectProvider(provider){
 const btn=$("#connect-"+provider);
 const label=btn?.textContent;
 if(btn){btn.disabled=true;btn.textContent="Preparing secure connection…";}
 feedback("#social-load-state","Starting "+provider+" authorisation…");
 feedback("#social-feedback","");
 try{
  if(!session?.access_token)throw Error("Your Mr Light X session has expired. Sign in again, then reconnect.");
  const r=await fetch("/api/social/"+provider+"/connect",{
   method:"POST",
   headers:{authorization:"Bearer "+session.access_token,accept:"application/json"},
   cache:"no-store"
  });
  let d={};
  try{d=await r.json();}catch{throw Error("The connection server returned an unreadable response (HTTP "+r.status+").");}
  if(!r.ok)throw Error(d.error||("Could not start "+provider+" connection (HTTP "+r.status+")."));
  if(typeof d.url!=="string"||!/^https:\/\//i.test(d.url))throw Error("The provider did not return a valid secure authorisation link.");
  feedback("#social-load-state","Opening secure sign-in…");
  window.location.href=d.url;
 }catch(e){
  const message=e?.message||"Could not start the account connection. Please try again.";
  feedback("#social-load-state","Connection setup required");
  feedback("#social-feedback",message);
  if(btn){btn.disabled=false;btn.textContent=label||("Connect "+provider);}
 }
}
$("#connect-youtube")?.addEventListener("click",()=>{if(!session?.access_token){feedback("#social-feedback","Your sign-in is still loading or has expired. Refresh this page, sign in again, and retry.");return;}connectProvider("youtube");});
$("#connect-tiktok")?.addEventListener("click",()=>connectProvider("tiktok"));

async function generate(prompt){if(!session?.access_token)throw Error("Please sign in again.");const r=await fetch("/api/assistant",{method:"POST",headers:{"content-type":"application/json",authorization:"Bearer "+session.access_token},body:JSON.stringify({message:prompt,history:[]})});const d=await r.json();if(!r.ok)throw Error(d.error||"AI generation failed.");return d.answer;}
$("#social-create-form")?.addEventListener("submit",async e=>{e.preventDefault();const btn=$("#social-generate");btn.disabled=true;feedback("#social-feedback","Creating your draft…");try{const platform=$("#social-platform").value,brand=$("#social-brand").value.trim(),audience=$("#social-audience").value.trim(),goal=$("#social-goal").value,topic=$("#social-topic").value.trim();const answer=await generate("Write one original, polished "+platform+" post for the brand "+brand+". Audience: "+audience+". Goal: "+goal+". Topic: "+topic+". Include a clear call to action, natural language and suitable hashtags. Keep it platform-appropriate. Return only the post caption; do not claim it has been published.");$("#social-caption").value=answer;$("#social-save").disabled=false;feedback("#social-feedback","Draft generated. Review and edit it, then save.");}catch(err){feedback("#social-feedback",err.message);}finally{btn.disabled=false;}});
$("#social-save")?.addEventListener("click",async()=>{const caption=$("#social-caption").value.trim(),platform=$("#social-platform").value;if(!caption){feedback("#social-feedback","Generate or write a caption first.");return;}const btn=$("#social-save");btn.disabled=true;try{const r=await fetch("/api/social-drafts",{method:"POST",headers:{"content-type":"application/json",authorization:"Bearer "+session.access_token},body:JSON.stringify({platform,caption,status:"draft"})});const d=await r.json();if(!r.ok)throw Error(d.error||"Could not save draft.");feedback("#social-feedback","Saved privately as a draft. It has not been published.");$("#social-caption").value="";$("#social-topic").value="";btn.disabled=true;await loadDrafts();}catch(e){feedback("#social-feedback",e.message);btn.disabled=false;}});
$("#social-message-form")?.addEventListener("submit",async e=>{e.preventDefault();const btn=$("#message-generate");btn.disabled=true;feedback("#message-feedback","Preparing your message…");try{const recipient=$("#message-recipient").value.trim()||"the business owner",channel=$("#message-channel").value,context=$("#message-context").value.trim();const answer=await generate("Draft a brief, respectful first-contact "+channel+" message to "+recipient+" introducing my web development service. Offer: "+(context||"professional website design and development")+". Personalise without inventing facts about the recipient. No pressure, no exaggerated claims, no repeated follow-ups. Return only the message.");$("#message-body").value=answer;feedback("#message-feedback","Message drafted. Review it before sending through your own account.");}catch(e){feedback("#message-feedback",e.message);}finally{btn.disabled=false;}});
$("#message-copy")?.addEventListener("click",async()=>{const value=$("#message-body").value.trim();if(!value){feedback("#message-feedback","Write or generate a message first.");return;}try{await navigator.clipboard.writeText(value);feedback("#message-feedback","Message copied. It has not been sent.");}catch{feedback("#message-feedback","Clipboard unavailable. Select and copy the message manually.");}});
async function loadDrafts(){const list=$("#social-draft-list");if(!list||!session?.access_token)return;feedback("#social-load-state","Loading…");try{const r=await fetch("/api/social-drafts",{headers:{authorization:"Bearer "+session.access_token},cache:"no-store"});const rows=await r.json();if(!r.ok)throw Error(rows.error||"Could not load drafts.");list.replaceChildren();if(!rows.length){list.innerHTML='<div class="empty-leads">No saved post drafts yet. Create your first one above.</div>';}rows.forEach(item=>{const card=document.createElement("article");card.className="lead-card";const head=document.createElement("div");head.className="lead-card-top";const title=document.createElement("h4");title.textContent=item.platform+" · "+item.status.replaceAll("_"," ");head.append(title);card.append(head);const body=document.createElement("p");body.className="lead-notes";body.textContent=item.caption;card.append(body);const actions=document.createElement("div");actions.className="lead-links";const copy=document.createElement("button");copy.className="secondary-button";copy.type="button";copy.textContent="Copy caption";copy.addEventListener("click",async()=>{try{await navigator.clipboard.writeText(item.caption);copy.textContent="Copied";}catch{copy.textContent="Select caption to copy";}});actions.append(copy);card.append(actions);const date=document.createElement("small");date.className="lead-date";date.textContent="Saved "+new Date(item.created_at).toLocaleString();card.append(date);list.append(card);});feedback("#social-load-state",rows.length+" saved drafts");}catch(e){feedback("#social-load-state",e.message);}}
init();