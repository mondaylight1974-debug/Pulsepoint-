const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});
const headers=key=>({apikey:key,authorization:"Bearer "+key,"content-type":"application/json"});
export async function onRequest({request,env}){
 if(!env.SUPABASE_URL||!env.SUPABASE_ANON_KEY||!env.SUPABASE_SERVICE_ROLE_KEY)return json({error:"Approval service is not configured."},503);
 const authorization=request.headers.get("authorization")||"";if(!/^Bearer\s+\S+$/i.test(authorization))return json({error:"Sign in is required."},401);
 const base=env.SUPABASE_URL.replace(/\/+$/,""),verified=await fetch(base+"/auth/v1/user",{headers:{apikey:env.SUPABASE_ANON_KEY,authorization}});
 if(!verified.ok)return json({error:"Your sign-in session has expired."},401);
 const user=await verified.json();if(!user?.id)return json({error:"Account could not be verified."},401);
 const db=headers(env.SUPABASE_SERVICE_ROLE_KEY),filter="user_id=eq."+encodeURIComponent(user.id);
 if(request.method==="GET"){
  const r=await fetch(base+"/rest/v1/assistant_action_requests?"+filter+"&select=id,action_type,payload,status,created_at&order=created_at.desc&limit=30",{headers:db});
  const body=await r.text();return new Response(body,{status:r.status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});
 }
 if(request.method!=="POST")return json({error:"Method not allowed."},405);
 let input;try{input=await request.json()}catch{return json({error:"Send valid JSON."},400)}
 const id=String(input.id||""),decision=String(input.decision||"");
 if(!/^[0-9a-f-]{36}$/i.test(id)||!["approve","reject"].includes(decision))return json({error:"A valid action ID and approval decision are required."},400);
 const status=decision==="approve"?"approved":"rejected";
 const r=await fetch(base+"/rest/v1/assistant_action_requests?id=eq."+encodeURIComponent(id)+"&"+filter+"&status=eq.awaiting_approval",{method:"PATCH",headers:{...db,Prefer:"return=representation"},body:JSON.stringify({status,reviewed_at:new Date().toISOString()})});
 const rows=await r.json().catch(()=>[]);if(!r.ok)return json({error:"Could not update approval."},502);if(!rows.length)return json({error:"This request is no longer awaiting approval."},409);
 if(decision==="reject")return json({success:true,status:"rejected",message:"Action rejected. Nothing was executed."});
 const action=rows[0];
 if(["create_post","schedule_post"].includes(action.action_type)){
  const p=action.payload||{};
  const due=action.action_type==="create_post"?new Date().toISOString():p.scheduled_for;
  // Make approval retries idempotent: never create a second queue row for one approval.
  const existingResponse=await fetch(base+"/rest/v1/scheduled_social_posts?approval_id=eq."+encodeURIComponent(id)+"&user_id=eq."+encodeURIComponent(user.id)+"&select=id,status,scheduled_for&limit=1",{headers:db,cache:"no-store"});
  const existingRows=await existingResponse.json().catch(()=>[]);
  if(existingResponse.ok&&existingRows[0])return json({success:true,status:"already_queued",post:existingRows[0],message:"This approval already has a delivery-queue entry. No duplicate was created."});
  if(!existingResponse.ok)return json({error:"Could not verify whether this approval is already queued. No new queue row was created."},502);
  const scheduled=await fetch(base+"/rest/v1/scheduled_social_posts",{method:"POST",headers:{...db,Prefer:"return=representation"},body:JSON.stringify({user_id:user.id,approval_id:id,platforms:p.platforms||[],content:p.content,media_url:p.media_url||null,media_type:p.media_type||null,scheduled_for:due,status:"queued"})});
  const saved=await scheduled.json().catch(()=>[]);
  if(!scheduled.ok||!saved[0]){
   // A concurrent retry may have inserted the unique approval row. Check before restoring.
   const check=await fetch(base+"/rest/v1/scheduled_social_posts?approval_id=eq."+encodeURIComponent(id)+"&user_id=eq."+encodeURIComponent(user.id)+"&select=id,status,scheduled_for&limit=1",{headers:db,cache:"no-store"});
   const found=await check.json().catch(()=>[]);
   if(check.ok&&found[0])return json({success:true,status:"already_queued",post:found[0],message:"This approval was queued by another request. No duplicate was created."});
   await fetch(base+"/rest/v1/assistant_action_requests?id=eq."+encodeURIComponent(id)+"&"+filter+"&status=eq.approved",{method:"PATCH",headers:{...db,Prefer:"return=minimal"},body:JSON.stringify({status:"awaiting_approval",reviewed_at:null})}).catch(()=>null);
   return json({success:false,status:"approved_queue_failed",error:"Approval was saved, but the scheduled-post queue could not be created. The request has been returned to pending review; no post was published."},502);
  }
  return json({success:true,status:"queued_for_delivery",post:saved[0],message:"Approved and saved to the delivery queue. Publishing still requires the scheduled delivery worker and valid platform authorisation."});
 }
 return json({success:true,status:"approved",message:"Approved and recorded. The relevant execution integration is not enabled yet, so no external action was taken."});
}
