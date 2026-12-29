import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.1/+esm";
const form=document.querySelector("#task-form"),task=document.querySelector("#task"),feedback=document.querySelector("#feedback");
const channelStatus=document.querySelector(".secure-badge");
const authForm=document.querySelector("#auth-form"),authEmail=document.querySelector("#auth-email"),authPassword=document.querySelector("#auth-password");
const authFeedback=document.querySelector("#auth-feedback"),authToggle=document.querySelector("#auth-toggle"),authHeading=document.querySelector("#auth-heading"),authSubmit=document.querySelector("#auth-submit");
const authMessage=document.querySelector("#auth-message"),signedIn=document.querySelector("#signed-in"),signedInLabel=document.querySelector("#signed-in-label"),taskList=document.querySelector("#task-list");
if(authForm){authForm.hidden=false;authForm.style.setProperty("display","block","important");authForm.style.setProperty("visibility","visible","important");}
let supabase=null,isSignUp=authForm?.dataset.mode==="signup",currentSession=null;
window.__mrLightSupabase=null;
async function loadProspects(){
 const list=document.querySelector("#client-lead-list");if(!list||!currentSession?.access_token)return;
 const state=document.querySelector("#client-load-state");if(state)state.textContent="Loading…";
 try{const r=await fetch("/api/prospects",{headers:{authorization:"Bearer "+currentSession.access_token},cache:"no-store"});const rows=await r.json();if(!r.ok)throw Error(rows.error||"Could not load leads.");
 const filter=(document.querySelector("#client-filter")?.value||"").toLowerCase();const stageFilter=document.querySelector("#client-stage-filter")?.value||"";
 const shown=rows.filter(x=>(!stageFilter||x.stage===stageFilter)&&(!filter||[x.business_name,x.country,x.website,x.notes].join(" ").toLowerCase().includes(filter)));
 const counts={total:rows.length,qualified:rows.filter(x=>["qualified","contact_drafted"].includes(x.stage)).length,contacted:rows.filter(x=>["contacted","replied","handover"].includes(x.stage)).length};
 for(const [id,val] of [["client-total",counts.total],["client-qualified",counts.qualified],["client-contacted",counts.contacted]]){const el=document.getElementById(id);if(el)el.textContent=val;}
 list.replaceChildren();
 if(!shown.length){const p=document.createElement("div");p.className="empty-leads";p.textContent=rows.length?"No leads match this filter.":"No saved leads yet. Search for a business and save your first lead above.";list.append(p);}
 shown.forEach(item=>{const card=document.createElement("article");card.className="lead-card";
 const top=document.createElement("div");top.className="lead-card-top";const title=document.createElement("div");const h=document.createElement("h4");h.textContent=item.business_name;title.append(h);
 const meta=document.createElement("p");meta.className="lead-meta";meta.textContent=[item.country,item.website].filter(Boolean).join(" · ")||"No location or website added";title.append(meta);top.append(title);
 const select=document.createElement("select");select.className="lead-stage";select.setAttribute("aria-label","Lead stage for "+item.business_name);[["research","Research"],["qualified","Qualified"],["contact_drafted","Contact drafted"],["contacted","Contacted"],["replied","Replied"],["handover","Needs attention"],["closed","Closed"]].forEach(([v,l])=>{const o=document.createElement("option");o.value=v;o.textContent=l;o.selected=item.stage===v;select.append(o);});
 select.addEventListener("change",async()=>{select.disabled=true;try{const r=await fetch("/api/prospects",{method:"PATCH",headers:{"content-type":"application/json",authorization:"Bearer "+currentSession.access_token},body:JSON.stringify({id:item.id,stage:select.value})});const d=await r.json();if(!r.ok)throw Error(d.error||"Could not update lead.");await loadProspects();}catch(e){select.value=item.stage;alert(e.message);}finally{select.disabled=false;}});
 top.append(select);card.append(top);
 if(item.notes){const n=document.createElement("p");n.className="lead-notes";n.textContent=item.notes;card.append(n);}
 const links=document.createElement("div");links.className="lead-links";if(item.website){const a=document.createElement("a");a.href=item.website;a.target="_blank";a.rel="noopener noreferrer";a.textContent="Open website ↗";links.append(a);}if(item.source_url){const a=document.createElement("a");a.href=item.source_url;a.target="_blank";a.rel="noopener noreferrer";a.textContent="Source ↗";links.append(a);}card.append(links);
 const date=document.createElement("small");date.className="lead-date";date.textContent="Saved "+new Date(item.created_at).toLocaleDateString();card.append(date);list.append(card);
 });
 if(state)state.textContent=shown.length+" of "+rows.length+" leads";
 }catch(e){list.textContent=e.message;if(state)state.textContent="Could not load";}
}
document.querySelector("#client-search-form")?.addEventListener("submit",e=>{e.preventDefault();const niche=document.querySelector("#client-niche").value.trim(),locationText=document.querySelector("#client-location").value.trim();if(!niche||!locationText)return;const q=niche+" in "+locationText;const box=document.querySelector("#client-search-feedback");const heading=document.createElement("p");heading.className="search-query-label";heading.textContent="Search phrase: "+q;const links=document.createElement("div");links.className="search-shortcuts";const encoded=encodeURIComponent(q),socialQuery=encodeURIComponent(niche+" "+locationText+" business");const destinations=[["Google Search","https://www.google.com/search?q="+encoded],["Google Maps","https://www.google.com/maps/search/"+socialQuery],["Bing","https://www.bing.com/search?q="+encoded],["DuckDuckGo","https://duckduckgo.com/?q="+encoded],["LinkedIn","https://www.linkedin.com/search/results/companies/?keywords="+encoded],["Facebook","https://www.facebook.com/search/pages/?q="+encoded],["Instagram","https://www.google.com/search?q=site%3Ainstagram.com+"+encoded],["Business directories","https://www.google.com/search?q="+encodeURIComponent(q+" directory contact")]];links.replaceChildren(...destinations.map(([label,url])=>{const a=document.createElement("a");a.href=url;a.target="_blank";a.rel="noopener noreferrer";a.className="client-search-result";a.textContent=label+" ↗";return a;}));const copy=document.createElement("button");copy.type="button";copy.className="copy-search-query";copy.textContent="Copy search phrase";copy.addEventListener("click",async()=>{try{await navigator.clipboard.writeText(q);copy.textContent="Copied";}catch{copy.textContent="Select and copy: "+q;}});box.replaceChildren(heading,links,copy);const country=document.querySelector("#lead-country");if(country&&!country.value)country.value=locationText;const notes=document.querySelector("#lead-notes");if(notes&&!notes.value)notes.value="Found through business research: "+q+". Verify the business details and website before contacting.";});
document.querySelector("#client-lead-form")?.addEventListener("submit",async e=>{e.preventDefault();const feedback=document.querySelector("#lead-feedback"),button=document.querySelector("#lead-save");if(!currentSession?.access_token){feedback.textContent="Please sign in again to save leads.";return;}const input={business_name:document.querySelector("#lead-name").value.trim(),website:document.querySelector("#lead-website").value.trim(),country:document.querySelector("#lead-country").value.trim(),source_url:document.querySelector("#lead-source").value.trim(),notes:document.querySelector("#lead-notes").value.trim()};button.disabled=true;feedback.textContent="Saving lead…";try{const r=await fetch("/api/prospects",{method:"POST",headers:{"content-type":"application/json",authorization:"Bearer "+currentSession.access_token},body:JSON.stringify(input)});const d=await r.json();if(!r.ok)throw Error(d.error||"Could not save lead.");e.target.reset();feedback.textContent="Lead saved privately.";await loadProspects();}catch(err){feedback.textContent=err.message;}finally{button.disabled=false;}});
document.querySelector("#client-filter")?.addEventListener("input",loadProspects);
document.querySelector("#client-stage-filter")?.addEventListener("change",loadProspects);

async function loadJobRecords(){
 const list=document.querySelector("#job-list");if(!list||!currentSession?.access_token)return;
 const state=document.querySelector("#job-load-state");if(state)state.textContent="Loading…";
 try{
  const response=await fetch("/api/tasks",{headers:{authorization:"Bearer "+currentSession.access_token},cache:"no-store"});
  const rows=await response.json();if(!response.ok)throw Error(rows.error||"Could not load saved opportunities.");
  const jobs=rows.filter(item=>item.category==="job_application").map(item=>{try{return {...item,job:JSON.parse(String(item.instructions||"").replace(/^MRLIGHT_JOB_V1\\n/,""))};}catch{return {...item,job:{title:item.title,notes:"Saved record needs review."}};}});
  const query=(document.querySelector("#job-filter")?.value||"").toLowerCase();
  const shown=jobs.filter(item=>[item.title,item.job?.company,item.job?.location,item.job?.notes].join(" ").toLowerCase().includes(query));
  list.replaceChildren();
  if(!shown.length){const empty=document.createElement("p");empty.className="empty-leads";empty.textContent=jobs.length?"No saved opportunities match this filter.":"No opportunities saved yet. Search a listing and add it above.";list.append(empty);}
  shown.forEach(item=>{
   const card=document.createElement("article");card.className="job-card";
   const top=document.createElement("div");top.className="job-card-top";
   const heading=document.createElement("div");const title=document.createElement("h4");title.textContent=item.job?.title||item.title;heading.append(title);
   const meta=document.createElement("p");meta.textContent=[item.job?.company,item.job?.location].filter(Boolean).join(" · ")||"Employer or location not provided";heading.append(meta);top.append(heading);
   const status=document.createElement("span");status.className="status-pill";status.textContent="Saved";top.append(status);card.append(top);
   if(item.job?.notes){const note=document.createElement("p");note.className="job-notes";note.textContent=item.job.notes;card.append(note);}
   const url=item.job?.url; if(typeof url==="string"&&/^https?:\/\//i.test(url)){const link=document.createElement("a");link.href=url;link.target="_blank";link.rel="noopener noreferrer";link.textContent="Open original listing ↗";card.append(link);}
   const date=document.createElement("small");date.className="job-date";date.textContent="Saved "+(item.created_at?new Date(item.created_at).toLocaleString():"date unavailable");card.append(date);list.append(card);
  });
  if(state)state.textContent=jobs.length+" saved";
 }catch(error){list.textContent=error.message;if(state)state.textContent="Could not load";}
}
document.querySelector("#job-search-form")?.addEventListener("submit",event=>{
 event.preventDefault();const role=document.querySelector("#job-role").value.trim(),place=document.querySelector("#job-location").value.trim();if(!role||!place)return;
 const query=role+" "+place,encoded=encodeURIComponent(query);
 const sources=[
  ["Google Jobs","https://www.google.com/search?q="+encoded+"&ibp=htl;jobs"],
  ["LinkedIn Jobs","https://www.linkedin.com/jobs/search/?keywords="+encodeURIComponent(role)+"&location="+encodeURIComponent(place)],
  ["Indeed","https://www.indeed.com/jobs?q="+encodeURIComponent(role)+"&l="+encodeURIComponent(place)],
  ["Wellfound","https://wellfound.com/jobs"],
  ["Remote OK","https://remoteok.com/remote-"+encodeURIComponent(role.toLowerCase().replace(/\s+/g,"-"))+"-jobs"]
 ];
 const box=document.querySelector("#job-search-results");box.replaceChildren(...sources.map(([label,url])=>{const a=document.createElement("a");a.href=url;a.target="_blank";a.rel="noopener noreferrer";a.textContent=label+" ↗";return a;}));
});
document.querySelector("#job-save-form")?.addEventListener("submit",async event=>{
 event.preventDefault();const feedback=document.querySelector("#job-save-feedback"),button=document.querySelector("#job-save-button");
 if(!currentSession?.access_token){feedback.textContent="Please sign in again to save an opportunity.";return;}
 const job={title:document.querySelector("#job-title").value.trim(),company:document.querySelector("#job-company").value.trim(),location:document.querySelector("#job-place").value.trim(),url:document.querySelector("#job-url").value.trim(),notes:document.querySelector("#job-notes").value.trim()};
 if(!/^https?:\/\//i.test(job.url)){feedback.textContent="Enter a valid http or https listing URL.";return;}
 button.disabled=true;feedback.textContent="Saving privately…";
 try{
  const response=await fetch("/api/tasks",{method:"POST",headers:{"content-type":"application/json",authorization:"Bearer "+currentSession.access_token},body:JSON.stringify({title:job.title,instructions:"MRLIGHT_JOB_V1\\n"+JSON.stringify(job),category:"job_application"})});
  const result=await response.json();if(!response.ok)throw Error(result.error||"Could not save this opportunity.");
  event.target.reset();feedback.textContent="Opportunity saved to your account.";await loadJobRecords();
 }catch(error){feedback.textContent=error.message;}finally{button.disabled=false;}
});
document.querySelector("#job-filter")?.addEventListener("input",loadJobRecords);
document.querySelector("#job-refresh")?.addEventListener("click",loadJobRecords);

function setAuthView(session){
 currentSession=session;
 window.dispatchEvent(new CustomEvent("mr-light-x-auth-ready",{detail:{session}}));
 const logged=Boolean(session?.user);
 if(authForm){authForm.hidden=false;authForm.style.setProperty("display","block","important");}
 if(signedIn)signedIn.hidden=!logged;
 if(signedInLabel)signedInLabel.textContent=logged?"Signed in as "+(session.user.email||"your account"):"Account";
 if(logged){
  if(authHeading)authHeading.textContent="Your account is active";
  if(authMessage)authMessage.textContent="Your private workspace is ready.";
  loadTasks();
  loadWorkspaceOverview();
  loadJobRecords();
  loadProspects();
  loadActivity();
 }
}
async function loadWorkspaceOverview(){
 if(!currentSession?.access_token||!document.querySelector("#dashboard-tasks"))return;
 const headers={authorization:"Bearer "+currentSession.access_token};
 const set=(id,value)=>{const el=document.getElementById(id);if(el)el.textContent=String(value);};
 const requests=await Promise.allSettled([
  fetch("/api/tasks",{headers,cache:"no-store"}).then(async r=>{const d=await r.json();if(!r.ok)throw Error(d.error||"Tasks unavailable");return d;}),
  fetch("/api/prospects",{headers,cache:"no-store"}).then(async r=>{const d=await r.json();if(!r.ok)throw Error(d.error||"Leads unavailable");return d;}),
  fetch("/api/automation",{headers,cache:"no-store"}).then(async r=>{const d=await r.json();if(!r.ok)throw Error(d.error||"Automation unavailable");return d;})
 ]);
 if(requests[0].status==="fulfilled"){
  const rows=Array.isArray(requests[0].value)?requests[0].value:[];
  set("dashboard-tasks",rows.filter(x=>x.category!=="job_application").length);
  set("dashboard-jobs",rows.filter(x=>x.category==="job_application").length);
 }else{set("dashboard-tasks","—");set("dashboard-jobs","—");}
 if(requests[1].status==="fulfilled")set("dashboard-leads",Array.isArray(requests[1].value)?requests[1].value.length:"—");
 else set("dashboard-leads","—");
 if(requests[2].status==="fulfilled")set("dashboard-pending",(requests[2].value.actions||[]).filter(x=>x.status==="awaiting_approval").length);
 else set("dashboard-pending","—");
}
async function loadTasks(){
 if(!currentSession?.access_token||!taskList)return;
 try{const r=await fetch("/api/tasks",{headers:{authorization:"Bearer "+currentSession.access_token}});const d=await r.json();if(!r.ok)throw Error(d.error||"Could not load tasks.");
 taskList.replaceChildren();if(!d.length){const p=document.createElement("p");p.textContent="No saved tasks yet.";taskList.append(p);return;}
 d.forEach(item=>{const row=document.createElement("div");row.className="task-item";const b=document.createElement("b");b.textContent=item.title;const s=document.createElement("small");s.textContent=" · "+item.status+" · "+new Date(item.created_at).toLocaleString();row.append(b,s);taskList.append(row);});
 }catch(e){taskList.textContent=e.message;}
}
const activityList=document.querySelector("#activity-list");
async function loadActivity(){
 if(!activityList||!currentSession?.access_token)return;
 const state=document.querySelector("#activity-state");
 if(state)state.textContent="Loading activity…";
 try{
  const response=await fetch("/api/tasks",{headers:{authorization:"Bearer "+currentSession.access_token},cache:"no-store"});
  const rows=await response.json();
  if(!response.ok)throw Error(rows.error||"Could not load activity.");
  const completed=rows.filter(item=>item.status==="completed").length;
  const open=rows.filter(item=>["queued","in_progress","awaiting_approval"].includes(item.status)).length;
  for(const [id,value] of [["activity-total",rows.length],["activity-completed",completed],["activity-open",open]]){
   const node=document.getElementById(id);if(node)node.textContent=String(value);
  }
  const filter=document.querySelector("#activity-filter")?.value||"all";
  const shown=filter==="all"?rows:rows.filter(item=>item.status===filter);
  activityList.replaceChildren();
  if(!shown.length){
   const empty=document.createElement("p");empty.textContent=rows.length?"No records match this status filter.":"No task requests have been saved in this workspace yet.";activityList.append(empty);
  }
  shown.forEach(item=>{
   const card=document.createElement("article");card.className="task-item";card.style.cssText="padding:16px 0;border-bottom:1px solid var(--line)";
   const heading=document.createElement("div");heading.style.cssText="display:flex;justify-content:space-between;gap:12px;align-items:flex-start;flex-wrap:wrap";
   const title=document.createElement("b");title.textContent=item.title||"Untitled task";
   const status=document.createElement("span");status.className="status-pill";status.textContent=String(item.status||"unknown").replaceAll("_"," ");
   heading.append(title,status);card.append(heading);
   const meta=document.createElement("small");meta.style.cssText="display:block;color:var(--muted);margin-top:9px;font-size:10px";
   const date=item.created_at?new Date(item.created_at).toLocaleString():"Date unavailable";
   meta.textContent=(item.category||"general")+" · Saved "+date;card.append(meta);
   const note=document.createElement("p");note.style.cssText="font-size:10px;color:var(--muted);margin:9px 0 0";note.textContent="Record of a saved request only. Check the relevant service before assuming an external action happened.";card.append(note);
   activityList.append(card);
  });
  if(state)state.textContent="Showing "+shown.length+" of "+rows.length+" saved requests";
 }catch(error){
  activityList.replaceChildren();const p=document.createElement("p");p.textContent=error.message;activityList.append(p);
  if(state)state.textContent="Could not load";
 }
}
document.querySelector("#activity-filter")?.addEventListener("change",loadActivity);
document.querySelector("#activity-refresh")?.addEventListener("click",loadActivity);
authToggle?.addEventListener("click",()=>{isSignUp=!isSignUp;if(authHeading)authHeading.textContent=isSignUp?"Create your Mr Light X account":"Sign in to Mr Light X";if(authSubmit)authSubmit.textContent=isSignUp?"Create account":"Sign in";authToggle.textContent=isSignUp?"I already have an account":"Create account";authPassword.autocomplete=isSignUp?"new-password":"current-password";if(authFeedback)authFeedback.textContent="";});
authForm?.addEventListener("submit",async e=>{
 e.preventDefault();if(!supabase)return;authSubmit.disabled=true;if(authFeedback)authFeedback.textContent=isSignUp?"Creating your account...":"Signing in...";
 try{const credentials={email:authEmail.value.trim(),password:authPassword.value};const result=isSignUp?await supabase.auth.signUp(credentials):await supabase.auth.signInWithPassword(credentials);if(result.error)throw result.error;
 if(isSignUp&&!result.data.session){authFeedback.textContent="Email confirmation is still enabled in Supabase. Disable it to allow immediate sign-in after account creation."}
 else{if(authFeedback)authFeedback.textContent=isSignUp?"Account created. Opening your workspace...":"Signed in successfully.";authPassword.value="";setAuthView(result.data.session);setTimeout(()=>location.href="/dashboard.html",700);}
 }catch(error){if(authFeedback)authFeedback.textContent=error.message||"Authentication failed. Please try again.";}finally{authSubmit.disabled=false;}
});
document.querySelector("#sign-out")?.addEventListener("click",async()=>{if(!supabase)return;const {error}=await supabase.auth.signOut();if(error&&authFeedback)authFeedback.textContent=error.message;else setAuthView(null);});
form?.addEventListener("submit",async e=>{
 e.preventDefault();const value=task.value.trim();if(!value){feedback.textContent="Please enter a task first.";return;}if(!currentSession?.access_token){feedback.textContent="Please sign in before saving a task.";return;}
 feedback.textContent="Saving your task...";try{const r=await fetch("/api/tasks",{method:"POST",headers:{"content-type":"application/json",authorization:"Bearer "+currentSession.access_token},body:JSON.stringify({title:value.length>180?value.slice(0,177)+"...":value,instructions:value,category:"general"})});const d=await r.json();if(!r.ok)throw Error(d.message||d.error||"Task could not be saved.");feedback.textContent="Task saved privately. It has not been executed.";task.value="";await loadTasks();}catch(error){feedback.textContent=error.message;}
});
async function initialise(){
 try{
  const r=await fetch("/api/config",{cache:"no-store"});
  const config=await r.json();
  if(!r.ok)throw Error(config.error||"Account service is not configured.");
  supabase=createClient(config.supabaseUrl,config.supabaseKey,{auth:{
   persistSession:true,autoRefreshToken:true,detectSessionInUrl:true
  }});
  window.__mrLightSupabase=supabase;
  const authPage=document.body.classList.contains("auth-page");
  const publicPage=authPage||location.pathname==="/"||location.pathname==="/index.html";
  let authEventSession;
  let initialEventSeen=false;
  const {data:{subscription}}=supabase.auth.onAuthStateChange((event,session)=>{
   if(event==="INITIAL_SESSION"){initialEventSeen=true;authEventSession=session;}
   setAuthView(session);
   const onAuthPage=document.body.classList.contains("auth-page");
   if(session&&onAuthPage)location.replace("/dashboard.html");
   if(event==="SIGNED_OUT"&&!onAuthPage)location.replace("/");
  });
  let {data,error}=await supabase.auth.getSession();
  if(error)throw error;
  // Give Supabase's persisted session restoration a moment on mobile browsers
  // before deciding that a protected workspace page has no signed-in user.
  if(!data.session&&!publicPage){
   for(let attempt=0;attempt<4&&!data.session;attempt++){
    await new Promise(resolve=>setTimeout(resolve,350));
    const retry=await supabase.auth.getSession();
    if(retry.error)throw retry.error;
    data=retry.data;
    if(!data.session&&initialEventSeen&&authEventSession)data={session:authEventSession};
   }
  }
  if(data.session&&authPage){location.replace("/dashboard.html");return;}
  if(!data.session&&!publicPage){location.replace("/login.html");return;}
  setAuthView(data.session);
 }catch(error){
  if(authFeedback)authFeedback.textContent=error.message;
  if(authSubmit)authSubmit.disabled=true;
  if(channelStatus){const s=channelStatus.querySelector("small");if(s)s.textContent="Account service needs configuration.";}
 }
}
initialise();
document.querySelector("#telegram-connect")?.addEventListener("click",async()=>{
 const button=document.querySelector("#telegram-connect"),feedback=document.querySelector("#telegram-feedback"),result=document.querySelector("#telegram-chat-result"),idInput=document.querySelector("#telegram-chat-id");
 if(!currentSession?.access_token){feedback.textContent="Please sign in again before connecting Telegram.";return;}
 button.disabled=true;feedback.textContent="Checking your Telegram bot and private chat…";result.hidden=true;
 try{
  const response=await fetch("/api/telegram/connect",{method:"POST",headers:{authorization:"Bearer "+currentSession.access_token}});
  const data=await response.json();if(!response.ok||!data.ok)throw Error(data.error||"Telegram connection failed.");
  idInput.value=data.chatId;result.hidden=false;feedback.textContent="Connected. A test message has been sent to your Telegram account.";
 }catch(error){feedback.textContent=error.message;}
 finally{button.disabled=false;}
});
document.querySelector("#telegram-enable")?.addEventListener("click",async()=>{
 const button=document.querySelector("#telegram-enable"),feedback=document.querySelector("#telegram-enable-feedback");
 if(!currentSession?.access_token){feedback.textContent="Please sign in again before enabling Telegram commands.";return;}
 button.disabled=true;feedback.textContent="Registering the secure Telegram webhook…";
 try{const r=await fetch("/api/telegram/configure",{method:"POST",headers:{authorization:"Bearer "+currentSession.access_token}});const d=await r.json();if(!r.ok||!d.ok)throw Error(d.error||"Could not enable Telegram commands.");feedback.textContent="Telegram commands are enabled. Open your bot and send /help.";button.textContent="Telegram commands enabled";}
 catch(e){feedback.textContent=e.message;}
 finally{button.disabled=false;}
});
document.querySelector("#telegram-copy-id")?.addEventListener("click",async()=>{
 const input=document.querySelector("#telegram-chat-id");try{await navigator.clipboard.writeText(input.value);document.querySelector("#telegram-copy-id").textContent="Copied";}catch{input.select();document.querySelector("#telegram-feedback").textContent="Select and copy the chat ID."; }
});
// Cursor reveal, particle vortex and click-physics effects.
const glow=document.createElement("div");glow.className="cursor-glow";document.body.append(glow);
let lastParticle=0;
document.addEventListener("pointermove",e=>{
 glow.style.left=e.clientX+"px";glow.style.top=e.clientY+"px";
 document.querySelectorAll(".stat-card").forEach(card=>{const r=card.getBoundingClientRect();const dx=e.clientX-(r.left+r.width/2),dy=e.clientY-(r.top+r.height/2),dist=Math.hypot(dx,dy);if(dist<150){card.style.transform="translate("+(-dx/18)+"px,"+(-dy/18)+"px) rotateX("+(-dy/55)+"deg) rotateY("+(dx/55)+"deg)";}else card.style.transform="";});
 if(Date.now()-lastParticle>75){lastParticle=Date.now();const p=document.createElement("i");p.className="particle";p.style.left=e.clientX+"px";p.style.top=e.clientY+"px";const a=Math.random()*Math.PI*2,d=25+Math.random()*45;p.style.setProperty("--dx",Math.cos(a)*d+"px");p.style.setProperty("--dy",Math.sin(a)*d+"px");document.body.append(p);setTimeout(()=>p.remove(),850);}
});
document.addEventListener("pointerleave",()=>{glow.style.opacity="0";document.querySelectorAll(".stat-card").forEach(c=>c.style.transform="");});
document.addEventListener("pointerenter",()=>glow.style.opacity="1");
document.addEventListener("click",e=>{const r=document.createElement("i");r.className="click-ripple";r.style.left=e.clientX-8+"px";r.style.top=e.clientY-8+"px";document.body.append(r);setTimeout(()=>r.remove(),600);});
const sharedNav=document.querySelector(".main-nav");
if(sharedNav){
 const extraNav=[
  {href:"/automation.html",icon:"workflow",label:"Automation Studio"},
  {href:"/telegram.html",icon:"send",label:"Telegram"},
  {href:"/system.html",icon:"settings",label:"System Centre"}
 ];
 for(const item of extraNav){
  if(![...sharedNav.querySelectorAll("a")].some(link=>link.pathname===item.href)){
   const link=document.createElement("a");link.href=item.href;const icon=document.createElement("i");icon.dataset.icon=item.icon;icon.setAttribute("aria-hidden","true");link.append(icon,document.createTextNode(item.label));sharedNav.append(link);
  }
 }
}
document.querySelectorAll(".main-nav a").forEach(a=>{a.classList.toggle("active",a.pathname===location.pathname||(location.pathname==="/"&&a.pathname==="/"));});

/* Draw the workspace icons as inline SVG so they never depend on an external icon CDN. */
const mrIconPaths={
house:'<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"/>',
sparkles:'<path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="m19 14 1.2 2.8L23 18l-2.8 1.2L19 22l-1.2-2.8L15 18l2.8-1.2z"/>',
users:'<path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="10" cy="7" r="4"/><path d="M20 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
briefcase:'<rect x="3" y="7" width="18" height="14" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 12h18M10 12v2h4v-2"/>',
mail:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
share:'<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.7 10.7 6.6-4.4m-6.6 7 6.6 4.4"/>',
workflow:'<rect x="3" y="3" width="6" height="6" rx="1"/><rect x="15" y="15" width="6" height="6" rx="1"/><rect x="15" y="3" width="6" height="6" rx="1"/><path d="M9 6h6M18 9v6M6 9v6h12"/>',
approval:'<path d="M9 4h6l2 2h3v15H4V6h3z"/><path d="m8 13 2.5 2.5L16 10"/>',
clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
send:'<path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/>',
settings:'<circle cx="12" cy="12" r="3"/><path d="M19.4 15a8 8 0 0 0 0-6l1.5-1.1-1.5-2.6-1.8.7a8 8 0 0 0-5.2-1.5L12 2.5h-3l-.4 2a8 8 0 0 0-2.2 1.3l-1.8-.7-1.5 2.6L4.6 9a8 8 0 0 0 0 6l-1.5 1.1 1.5 2.6 1.8-.7a8 8 0 0 0 2.2 1.3l.4 2h3l.4-2a8 8 0 0 0 2.2-1.3l1.8.7 1.5-2.6z"/>'
};
function renderMrLightWorkspaceIcons(){
 const aliases={home:'house',sparkles:'sparkles',bot:'sparkles',users:'users','users-round':'users','briefcase-business':'briefcase',mail:'mail','share-2':'share',workflow:'workflow','check-check':'approval','clipboard-check':'approval','clock-3':'clock',history:'clock',send:'send','settings-2':'settings',settings:'settings'};
 document.querySelectorAll('.main-nav [data-lucide],.main-nav [data-icon],.quick-grid [data-icon]').forEach(el=>{
  const name=el.getAttribute('data-lucide')||el.getAttribute('data-icon');
  const paths=mrIconPaths[aliases[name]||name];if(!paths)return;
  el.innerHTML='<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+paths+'</svg>';
  el.classList.add('mr-icon-ready');
 });
}
renderMrLightWorkspaceIcons();
