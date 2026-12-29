const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});
const trimSlash=value=>{let out=String(value||"");while(out.endsWith("/"))out=out.slice(0,-1);return out;};
const headers=(key)=>({apikey:key,authorization:"Bearer "+key,"content-type":"application/json"});
async function event(env,userId,leadId,type,summary,details={}){
 const base=trimSlash(env.SUPABASE_URL);
 await fetch(base+"/rest/v1/automation_events",{method:"POST",headers:{...headers(env.SUPABASE_SERVICE_ROLE_KEY),Prefer:"return=minimal"},body:JSON.stringify({user_id:userId,lead_id:leadId,event_type:type,summary,details})});
}
async function qualifyLead(env,lead){
 if(!env.GEMINI_API_KEY)return null;
 const prompt="You are the lead qualification assistant for a small web-development business. Assess this enquiry fairly and do not invent facts. Return JSON only with: qualified (boolean), score (integer 0-100), summary (string under 350 chars), welcome_message (string under 900 chars), next_step (string under 180 chars). The welcome message must be polite, natural, non-pushy, and must not claim a price, deadline, feature, or promise not supplied. Lead data: "+JSON.stringify({name:lead.full_name,business:lead.business_name,interest:lead.interest,message:lead.message,source:lead.source});
 try{
  const r=await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key="+encodeURIComponent(env.GEMINI_API_KEY),{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({contents:[{role:"user",parts:[{text:prompt}]}],generationConfig:{temperature:0.2,responseMimeType:"application/json",maxOutputTokens:450}})});
  const d=await r.json().catch(()=>({}));if(!r.ok)return null;
  const raw=(d.candidates?.[0]?.content?.parts||[]).map(x=>x.text||"").join("");
  const result=JSON.parse(raw);return {qualified:!!result.qualified,score:Math.max(0,Math.min(100,Number(result.score)||0)),summary:String(result.summary||"").slice(0,350),welcome_message:String(result.welcome_message||"").slice(0,900),next_step:String(result.next_step||"").slice(0,180)};
 }catch(error){console.error("Lead qualification failed",String(error));return null;}
}
export async function onRequest({request,env}){
 if(!env.SUPABASE_URL||!env.SUPABASE_ANON_KEY||!env.SUPABASE_SERVICE_ROLE_KEY)return json({error:"Automation database is not configured."},503);
 const authorization=request.headers.get("authorization")||"";
 if(!(authorization.toLowerCase().startsWith("bearer ")&&authorization.slice(7).trim()))return json({error:"Sign in is required."},401);
 const base=trimSlash(env.SUPABASE_URL);
 let verified;try{verified=await fetch(base+"/auth/v1/user",{headers:{apikey:env.SUPABASE_ANON_KEY,authorization}})}catch{return json({error:"Could not verify your sign-in session."},502)}
 if(!verified.ok)return json({error:"Your sign-in session has expired."},401);
 const user=await verified.json();if(!user?.id)return json({error:"Account could not be verified."},401);
 const key=env.SUPABASE_SERVICE_ROLE_KEY,dbHeaders=headers(key),userFilter="user_id=eq."+encodeURIComponent(user.id);
 if(request.method==="GET"){
  const [leads,actions,events]=await Promise.all([
   fetch(base+"/rest/v1/automation_leads?"+userFilter+"&select=id,full_name,email,phone,business_name,source,interest,message,consent_to_contact,stage,qualification_score,ai_summary,created_at,updated_at&order=created_at.desc&limit=100",{headers:dbHeaders}),
   fetch(base+"/rest/v1/automation_actions?"+userFilter+"&select=id,lead_id,action_type,channel,message,status,created_at&order=created_at.desc&limit=50",{headers:dbHeaders}),
   fetch(base+"/rest/v1/automation_events?"+userFilter+"&select=id,lead_id,event_type,summary,details,created_at&order=created_at.desc&limit=60",{headers:dbHeaders})
  ]);
  if(!leads.ok||!actions.ok||!events.ok)return json({error:"Could not load automation data. Apply the latest Supabase migration first."},502);
  return json({leads:await leads.json(),actions:await actions.json(),events:await events.json()});
 }
 if(request.method!=="POST")return json({error:"Method not allowed."},405);
 let input;try{input=await request.json()}catch{return json({error:"Send valid JSON."},400)}
 if(input.action==="create_lead"){
  const name=String(input.full_name||"").trim(),email=String(input.email||"").trim().slice(0,254),phone=String(input.phone||"").trim().slice(0,40);
  if(name.length<2||name.length>160||(!email&&!phone))return json({error:"Enter the customer's name and at least one contact method."},400);
  if(email){const parts=email.split("@");if(parts.length!==2||!parts[0]||!parts[1].includes(".")||parts[1].startsWith(".")||parts[1].endsWith("."))return json({error:"Enter a valid email address."},400);}
  const lead={user_id:user.id,full_name:name,email:email||null,phone:phone||null,business_name:String(input.business_name||"").trim().slice(0,160)||null,source:String(input.source||"manual").slice(0,80),interest:String(input.interest||"").trim().slice(0,500)||null,message:String(input.message||"").trim().slice(0,2000)||null,consent_to_contact:input.consent_to_contact===true,stage:"new"};
  const created=await fetch(base+"/rest/v1/automation_leads",{method:"POST",headers:{...dbHeaders,Prefer:"return=representation"},body:JSON.stringify(lead)});
  const rows=await created.json().catch(()=>[]);if(!created.ok||!rows[0]?.id)return json({error:"Could not save this lead. Check that the lead automation migration has been applied."},502);
  const saved=rows[0];const ai=await qualifyLead(env,saved);
  if(ai){
   const nextStage=ai.qualified?"qualified":"not_fit";
   await fetch(base+"/rest/v1/automation_leads?id=eq."+encodeURIComponent(saved.id)+"&"+userFilter,{method:"PATCH",headers:{...dbHeaders,Prefer:"return=representation"},body:JSON.stringify({stage:nextStage,qualification_score:ai.score,ai_summary:ai.summary,updated_at:new Date().toISOString()})});
   saved.stage=nextStage;saved.qualification_score=ai.score;saved.ai_summary=ai.summary;
   await event(env,user.id,saved.id,"ai_qualified",ai.summary,{score:ai.score,qualified:ai.qualified,next_step:ai.next_step});
   if(ai.qualified&&lead.consent_to_contact&&ai.welcome_message){
    const draft=await fetch(base+"/rest/v1/automation_actions",{method:"POST",headers:{...dbHeaders,Prefer:"return=representation"},body:JSON.stringify({user_id:user.id,lead_id:saved.id,action_type:"welcome_message",channel:email?"email":"manual",message:ai.welcome_message,status:"awaiting_approval"})});
    if(draft.ok){const actionRows=await draft.json().catch(()=>[]);saved.pending_action=actionRows[0]||null;if(actionRows[0]){saved.stage="draft_ready";await fetch(base+"/rest/v1/automation_leads?id=eq."+encodeURIComponent(saved.id),{method:"PATCH",headers:dbHeaders,body:JSON.stringify({stage:"draft_ready",updated_at:new Date().toISOString()})});await event(env,user.id,saved.id,"welcome_draft_created","AI prepared a welcome message; it is waiting for your approval.",{action_id:actionRows[0].id});}}
   }
  }else{await event(env,user.id,saved.id,"lead_received","A new lead was saved. AI qualification is not available right now.");}
  return json({lead:saved,qualified:!!ai,approval_required:!!saved.pending_action,message:saved.pending_action?"Lead saved, qualified and a welcome draft is waiting for your approval. No message was sent.":ai?"Lead saved and qualified. No outbound message was created without contact consent.":"Lead saved. AI qualification could not run; review this lead manually."},201);
 }
 if(input.action==="approve_action"){
  const id=String(input.id||"");if(!/^[0-9a-f-]{36}$/i.test(id))return json({error:"A valid action ID is required."},400);
  const r=await fetch(base+"/rest/v1/automation_actions?id=eq."+encodeURIComponent(id)+"&"+userFilter+"&status=eq.awaiting_approval",{method:"PATCH",headers:{...dbHeaders,Prefer:"return=representation"},body:JSON.stringify({status:"approved",updated_at:new Date().toISOString()})});
  const rows=await r.json().catch(()=>[]);if(!r.ok||!rows.length)return json({error:"This draft is no longer awaiting approval."},409);
  await event(env,user.id,rows[0].lead_id,"action_approved","You approved this draft for manual use. No message was sent.",{action_id:id});
  return json({success:true,message:"Draft approved for manual use. No message was sent."});
 }
 if(input.action==="reject_action"){
  const id=String(input.id||"");if(!/^[0-9a-f-]{36}$/i.test(id))return json({error:"A valid action ID is required."},400);
  const r=await fetch(base+"/rest/v1/automation_actions?id=eq."+encodeURIComponent(id)+"&"+userFilter+"&status=eq.awaiting_approval",{method:"PATCH",headers:{...dbHeaders,Prefer:"return=representation"},body:JSON.stringify({status:"rejected",updated_at:new Date().toISOString()})});
  const rows=await r.json().catch(()=>[]);if(!r.ok||!rows.length)return json({error:"This action is no longer awaiting approval."},409);
  await event(env,user.id,rows[0].lead_id,"action_rejected","You rejected an AI-prepared message.",{action_id:id});return json({success:true});
 }
 return json({error:"Unknown automation action."},400);
}
