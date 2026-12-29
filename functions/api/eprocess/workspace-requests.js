const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});
async function ownerContext(request,env){
 if(!env.SUPABASE_URL||!env.SUPABASE_ANON_KEY||!env.EPROCESS_OWNER_EMAIL)
  return {error:json({error:"Workspace account approval is not configured. Check the Supabase URL, public key and owner email."},503)};
 const authorization=request.headers.get("authorization")||"";
 if(!/^Bearer\s+\S+$/i.test(authorization))return {error:json({error:"Sign in with the System Owner account."},401)};
 const base=env.SUPABASE_URL.replace(/\/+$/,"");
 const verified=await fetch(base+"/auth/v1/user",{headers:{apikey:env.SUPABASE_ANON_KEY,authorization}});
 if(!verified.ok)return {error:json({error:"Your sign-in session is invalid or expired."},401)};
 const user=await verified.json();
 if(!user?.id||!user?.email||user.email.toLowerCase()!==env.EPROCESS_OWNER_EMAIL.trim().toLowerCase())
  return {error:json({error:"Only the System Owner can review workspace account registrations."},403)};
 return {base,user,headers:{apikey:env.SUPABASE_ANON_KEY,authorization,"content-type":"application/json"}};
}
async function readJson(response){return response.json().catch(()=>null)}
export async function onRequest({request,env}){
 if(!["GET","PATCH"].includes(request.method))return json({error:"Method not allowed."},405);
 const ctx=await ownerContext(request,env);if(ctx.error)return ctx.error;
 const table=ctx.base+"/rest/v1/eprocess_workspace_account_requests";
 if(request.method==="GET"){
  const response=await fetch(ctx.base+"/rest/v1/rpc/eprocess_owner_workspace_requests",{method:"POST",headers:ctx.headers,body:"{}"});
  const rows=await readJson(response);
  if(!response.ok)return json({error:rows?.message||rows?.details||rows?.hint||"Could not load workspace account registrations. Refresh and try again."},502);
  return json({requests:Array.isArray(rows)?rows:[]});
 }
 let body;try{body=await request.json()}catch{return json({error:"Send valid JSON."},400)}
 const id=typeof body.request_id==="string"?body.request_id.trim():"";
 const status=body.status;
 if(!/^[0-9a-f-]{36}$/i.test(id)||!["approved","rejected"].includes(status))return json({error:"Choose a valid registration and approval status."},400);
 const response=await fetch(ctx.base+"/rest/v1/rpc/eprocess_review_workspace_request",{method:"POST",headers:ctx.headers,body:JSON.stringify({p_request_id:id,p_status:status,p_owner_notes:typeof body.owner_notes==="string"?body.owner_notes.trim().slice(0,1000):null})});
 const result=await readJson(response);
 if(!response.ok)return json({error:result?.message||result?.details||result?.hint||"Could not update this workspace registration. Refresh the list and try again."},response.status===404?404:502);
 return json({request:result,message:status==="approved"?"Workspace account approved. Company access will be connected after the matching company workspace is active.":"Workspace account request rejected."});
}