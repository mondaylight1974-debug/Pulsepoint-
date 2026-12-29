const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});
export async function onRequest({request,env}){
 if(!env.SUPABASE_URL||!env.SUPABASE_ANON_KEY)return json({error:"Supabase is not configured."},503);
 const authorization=request.headers.get("authorization")||"";
 if(!/^Bearer\s+\S+$/i.test(authorization))return json({error:"Sign in is required."},401);
 const base=env.SUPABASE_URL.replace(/\/+$/,""),headers={apikey:env.SUPABASE_ANON_KEY,authorization,"content-type":"application/json"};
 const userCheck=await fetch(base+"/auth/v1/user",{headers:{apikey:env.SUPABASE_ANON_KEY,authorization}});
 if(!userCheck.ok)return json({error:"Your sign-in session has expired."},401);
 if(request.method==="GET"){
  const r=await fetch(base+"/rest/v1/social_drafts?select=id,platform,caption,media_url,scheduled_for,status,created_at&order=created_at.desc&limit=100",{headers});
  return new Response(r.body,{status:r.status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});
 }
 if(request.method==="POST"){
  let input;try{input=await request.json();}catch{return json({error:"A valid JSON body is required."},400);}
  const platform=typeof input.platform==="string"?input.platform.trim():"",caption=typeof input.caption==="string"?input.caption.trim():"";
  const allowed=["Facebook","Instagram","TikTok","LinkedIn","YouTube","X"];
  if(!allowed.includes(platform)||!caption||caption.length>5000)return json({error:"Choose a supported platform and provide a caption under 5,000 characters."},400);
  const r=await fetch(base+"/rest/v1/social_drafts",{method:"POST",headers:{...headers,Prefer:"return=representation"},body:JSON.stringify({platform,caption,status:"draft"})});
  const body=await r.text();return new Response(body,{status:r.status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});
 }
 return json({error:"Method not allowed."},405);
}