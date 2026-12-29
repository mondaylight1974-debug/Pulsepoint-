const grid=document.querySelector("#system-grid");
const overall=document.querySelector("#overall-state");
const updated=document.querySelector("#system-updated");
const refresh=document.querySelector("#system-refresh");
function render(results){
 const passed=results.filter(item=>item.status==="pass").length;
 overall.textContent=passed+" of "+results.length+" live checks passed";
 overall.className="system-state "+(passed===results.length?"ready":"missing");
 grid.replaceChildren();
 for(const result of results){
  const card=document.createElement("article");card.className="system-card";
  const top=document.createElement("div");top.className="system-card-top";
  const title=document.createElement("h3");title.textContent=result.name;
  const state=document.createElement("span");state.className="system-state "+(result.status==="pass"?"ready":"missing");state.textContent=result.status==="pass"?"Live check passed":"Needs attention";
  top.append(title,state);
  const detail=document.createElement("p");detail.textContent=result.detail||"No additional details.";
  const duration=document.createElement("small");duration.className="system-meta";duration.textContent="Response time: "+Number(result.duration_ms||0)+" ms";
  card.append(top,detail,duration);grid.append(card);
 }
}
async function check(){
 refresh.disabled=true;refresh.textContent="Testing…";overall.textContent="Running live checks…";overall.className="system-state";
 try{
  let client=window.__mrLightSupabase;
  for(let attempt=0;!client&&attempt<30;attempt++){await new Promise(resolve=>setTimeout(resolve,200));client=window.__mrLightSupabase;}
  if(!client)throw Error("Secure account connection is unavailable. Refresh and sign in again.");
  const {data:{session},error}=await client.auth.getSession();
  if(error||!session?.access_token)throw Error("Sign in to run private system diagnostics.");
  const response=await fetch("/api/system/diagnostics",{method:"POST",headers:{authorization:"Bearer "+session.access_token},cache:"no-store"});
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw Error(data.error||"The diagnostic service could not complete the checks.");
  render(data.results||[]);
  updated.textContent="Last tested: "+new Date(data.checked_at||Date.now()).toLocaleString()+" · "+(data.note||"Read-only checks.");
 }catch(error){
  overall.textContent="Diagnostics unavailable";overall.className="system-state missing";
  grid.replaceChildren();const card=document.createElement("article");card.className="system-card";const p=document.createElement("p");p.textContent=error.message;card.append(p);grid.append(card);
  updated.textContent="No successful diagnostic result was returned.";
 }finally{refresh.disabled=false;refresh.textContent="Run live checks ↻";}
}
refresh?.addEventListener("click",check);
check();
