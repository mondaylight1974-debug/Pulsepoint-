const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});
export async function onRequest({request,env}){
 if(!env.SUPABASE_URL||!env.SUPABASE_ANON_KEY)return json({error:"Supabase is not configured."},503);
 const authorization=request.headers.get("authorization")||"";if(!/^Bearer\s+\S+$/i.test(authorization))return json({error:"Sign in is required."},401);
 const base=env.SUPABASE_URL.replace(/\/+$/,""),headers={apikey:env.SUPABASE_ANON_KEY,authorization,"content-type":"application/json"};
 if(request.method==="GET"){
  const upstream=await fetch(base+"/rest/v1/prospects?select=id,business_name,website,country,source_url,notes,stage,created_at,updated_at&order=created_at.desc&limit=200",{headers});
  return new Response(upstream.body,{status:upstream.status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});
 }
 if(!["POST","PATCH"].includes(request.method))return json({error:"Method not allowed."},405);
 let input;try{input=await request.json()}catch{return json({error:"A valid JSON body is required."},400)}
 if(request.method==="POST"){
  const business_name=typeof input.business_name==="string"?input.business_name.trim():"";
  if(!business_name||business_name.length>160)return json({error:"Business name is required (maximum 160 characters)."},400);
  const row={business_name,website:typeof input.website==="string"&&input.website.trim()?input.website.trim().slice(0,500):null,country:typeof input.country==="string"?input.country.trim().slice(0,120):null,source_url:typeof input.source_url==="string"&&input.source_url.trim()?input.source_url.trim().slice(0,500):null,notes:typeof input.notes==="string"?input.notes.trim().slice(0,2000):null,stage:"research"};
  const upstream=await fetch(base+"/rest/v1/prospects",{method:"POST",headers:{...headers,Prefer:"return=representation"},body:JSON.stringify(row)});
  const body=await upstream.text();return new Response(body,{status:upstream.status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});
 }
 const id=typeof input.id==="string"?input.id:"",stage=typeof input.stage==="string"?input.stage:"";
 const allowed=["research","qualified","contact_drafted","contacted","replied","handover","closed"];
 if(!/^[0-9a-f-]{36}$/i.test(id)||!allowed.includes(stage))return json({error:"A valid lead ID and stage are required."},400);
 const upstream=await fetch(base+"/rest/v1/prospects?id=eq."+encodeURIComponent(id),{method:"PATCH",headers:{...headers,Prefer:"return=representation"},body:JSON.stringify({stage,updated_at:new Date().toISOString()})});
 const body=await upstream.text();return new Response(body,{status:upstream.status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});
}