const $=id=>document.getElementById(id);
const api=async(method="GET",body=null)=>{
 const client=window.__mrLightSupabase;
 if(!client)throw new Error("Secure account connection is still starting. Refresh the page in a moment.");
 const {data:{session}}=await client.auth.getSession();
 if(!session?.access_token)throw new Error("Please sign in again to use lead automation.");
 const response=await fetch("/api/automation",{method,headers:{authorization:"Bearer "+session.access_token,...(body?{"content-type":"application/json"}:{})},body:body?JSON.stringify(body):undefined,cache:"no-store"});
 const data=await response.json().catch(()=>({}));
 if(!response.ok)throw new Error(data.error||"Automation request failed.");
 return data;
};
const escapeText=value=>String(value??"");
function setText(id,value){const el=$(id);if(el)el.textContent=String(value??"");}
function itemCard(title,detail,meta){
 const card=document.createElement("article");card.className="engine-item";
 const h=document.createElement("b");h.textContent=title;card.append(h);
 if(detail){const p=document.createElement("p");p.textContent=detail;card.append(p);}
 if(meta){const s=document.createElement("small");s.textContent=meta;card.append(s);}
 return card;
}
function render(data){
 const leads=data.leads||[],actions=data.actions||[],events=data.events||[];
 setText("engine-total",leads.length);
 setText("engine-qualified",leads.filter(x=>["qualified","draft_ready","contacted","converted"].includes(x.stage)).length);
 setText("engine-pending",actions.filter(x=>x.status==="awaiting_approval").length);
 setText("engine-converted",leads.filter(x=>x.stage==="converted").length);
 const leadBox=$("engine-leads");leadBox.replaceChildren();
 if(!leads.length){const p=document.createElement("p");p.className="engine-muted";p.textContent="No customer leads yet. Add your first enquiry to start the pipeline.";leadBox.append(p);}
 leads.forEach(lead=>{
  const meta=[lead.stage.replaceAll("_"," "),lead.qualification_score==null?"AI score pending":"AI score "+lead.qualification_score,lead.consent_to_contact?"Contact consent recorded":"No contact consent"].join(" · ");
  const card=itemCard(lead.full_name,[lead.business_name,lead.interest,lead.ai_summary].filter(Boolean).join(" — "),meta);
  leadBox.append(card);
 });
 const actionBox=$("engine-actions");actionBox.replaceChildren();
 const pending=actions.filter(x=>x.status==="awaiting_approval");
 if(!pending.length){const p=document.createElement("p");p.className="engine-muted";p.textContent="No messages are waiting for approval.";actionBox.append(p);}
 pending.forEach(action=>{
  const lead=leads.find(x=>x.id===action.lead_id);
  const card=itemCard((lead?.full_name||"Customer")+" · "+action.action_type.replaceAll("_"," "),action.message,"Draft only · "+action.channel+" · No message has been sent");
  const approve=document.createElement("button");approve.type="button";approve.className="engine-approve";approve.textContent="Approve draft (no sending)";
  approve.addEventListener("click",async()=>{approve.disabled=true;try{const result=await api("POST",{action:"approve_action",id:action.id});setText("lead-feedback",result.message||"Draft approved. No message was sent.");await load();}catch(e){setText("lead-feedback",e.message);approve.disabled=false;}});
  const reject=document.createElement("button");reject.type="button";reject.className="engine-action";reject.textContent="Reject draft";
  reject.addEventListener("click",async()=>{reject.disabled=true;try{await api("POST",{action:"reject_action",id:action.id});await load();}catch(e){setText("lead-feedback",e.message);reject.disabled=false;}});
  card.append(approve,reject);actionBox.append(card);
 });
 const eventBox=$("engine-events");eventBox.replaceChildren();
 if(!events.length){const p=document.createElement("p");p.className="engine-muted";p.textContent="Automation activity will appear here.";eventBox.append(p);}
 events.forEach(event=>{
  const line=document.createElement("div");line.className="engine-log";
  line.textContent=new Date(event.created_at).toLocaleString()+" — "+event.summary;eventBox.append(line);
 });
 setText("engine-connection","● Database connected · AI "+(window.__mrLightSupabase?"ready":"checking"));
}
async function load(){
 try{const data=await api();render(data);return data;}
 catch(error){setText("engine-connection","Connection needs attention");setText("lead-feedback",error.message);throw error;}
}
function animateLeadResult(data){
 const nodes=[...document.querySelectorAll(".workflow-node")];
 if(nodes.length!==8)return;
 const states=nodes.map(n=>n.querySelector(".node-state"));
 const done=(index,label)=>{nodes[index].classList.remove("active");nodes[index].classList.add("done");states[index].textContent=label;};
 nodes[1].classList.add("active");states[1].textContent="Lead saved";
 setTimeout(()=>done(1,"Complete"),300);
 if(data.qualified){nodes[4].classList.add("active");states[4].textContent="AI qualified";setTimeout(()=>done(4,"Complete"),650);}
 if(data.approval_required){nodes[3].classList.add("active");states[3].textContent="Draft awaiting approval";setTimeout(()=>{nodes[3].classList.remove("active");nodes[3].classList.add("done");},900);}
 nodes[7].classList.add("done");states[7].textContent="Event recorded";
 setText("workflow-status","Real lead processed · "+(data.qualified?"AI qualification complete":"manual review needed"));
 const fill=$("progress-fill");if(fill)fill.style.width=data.approval_required?"62.5%":data.qualified?"62.5%":"25%";
}
$("lead-intake-form")?.addEventListener("submit",async event=>{
 event.preventDefault();const button=$("lead-submit");button.disabled=true;setText("lead-feedback","Saving lead and running AI qualification…");
 try{
  const data=await api("POST",{action:"create_lead",full_name:$("lead-full-name").value.trim(),email:$("lead-email").value.trim(),phone:$("lead-phone").value.trim(),business_name:$("lead-business").value.trim(),interest:$("lead-interest").value.trim(),message:$("lead-message").value.trim(),consent_to_contact:$("lead-consent").checked});
  event.target.reset();setText("lead-feedback",data.message);animateLeadResult(data);await load();
 }catch(error){setText("lead-feedback",error.message);}
 finally{button.disabled=false;}
});
let attempts=0;
async function boot(){
 if(!window.__mrLightSupabase&&attempts++<50){setTimeout(boot,200);return;}
 if(!window.__mrLightSupabase){setText("engine-connection","Sign-in connection unavailable");setText("lead-feedback","Could not initialise secure sign-in. Refresh the page or sign in again.");return;}
 try{await load();}catch{}
}
boot();
