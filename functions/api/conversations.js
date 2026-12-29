const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});
async function getUser(request,env){
 if(!env.SUPABASE_URL||!env.SUPABASE_ANON_KEY||!env.SUPABASE_SERVICE_ROLE_KEY)return {error:json({error:"Chat history is not configured."},503)};
 const authorization=request.headers.get("authorization")||"";
 if(!/^Bearer\s+\S+$/i.test(authorization))return {error:json({error:"Please sign in."},401)};
 const base=env.SUPABASE_URL.replace(/\/+$/,"");
 const response=await fetch(base+"/auth/v1/user",{headers:{apikey:env.SUPABASE_ANON_KEY,authorization}});
 if(!response.ok)return {error:json({error:"Your sign-in session has expired."},401)};
 const user=await response.json();
 if(!user?.id)return {error:json({error:"Account could not be verified."},401)};
 return {base,user,service:env.SUPABASE_SERVICE_ROLE_KEY};
}
function cleanMessages(value){
 if(!Array.isArray(value))return null;
 return value.slice(-100).filter(x=>x&&["user","model"].includes(x.role)&&typeof x.text==="string")
  .map(x=>({role:x.role,text:x.text.trim().slice(0,6000)})).filter(x=>x.text);
}
export async function onRequest({request,env}){
 const auth=await getUser(request,env);if(auth.error)return auth.error;
 const {base,user,service}=auth;
 const headers={apikey:service,authorization:"Bearer "+service,"content-type":"application/json"};
 const url=new URL(request.url),id=url.searchParams.get("id");
 if(request.method==="GET"){
  const fields="id,title,created_at,updated_at,messages";
  const endpoint=id?"/rest/v1/chat_conversations?"+new URLSearchParams({select:fields,id:"eq."+id,user_id:"eq."+user.id,limit:"1"}):"/rest/v1/chat_conversations?"+new URLSearchParams({select:"id,title,created_at,updated_at",user_id:"eq."+user.id,order:"updated_at.desc",limit:"50"});
  const r=await fetch(base+endpoint,{headers});
  const rows=await r.json().catch(()=>[]);
  if(!r.ok)return json({error:"Could not load chat history."},502);
  if(id&&!rows.length)return json({error:"Conversation not found."},404);
  return json(id?rows[0]:rows);
 }
 if(request.method==="POST"||request.method==="PUT"){
  let body;try{body=await request.json()}catch{return json({error:"Send valid JSON."},400)}
  const messages=cleanMessages(body.messages);
  if(!messages||!messages.length)return json({error:"A conversation must contain at least one message."},400);
  const first=messages.find(x=>x.role==="user")?.text||"New conversation";
  const title=first.replace(/\s+/g," ").slice(0,72)||"New conversation";
  if(request.method==="POST"){
   const r=await fetch(base+"/rest/v1/chat_conversations",{method:"POST",headers:{...headers,Prefer:"return=representation"},body:JSON.stringify({user_id:user.id,title,messages})});
   const rows=await r.json().catch(()=>[]);
   if(!r.ok||!rows[0])return json({error:"Could not save this conversation."},502);
   return json(rows[0],201);
  }
  if(!id)return json({error:"Conversation ID is required."},400);
  const r=await fetch(base+"/rest/v1/chat_conversations?"+new URLSearchParams({id:"eq."+id,user_id:"eq."+user.id}),{method:"PATCH",headers:{...headers,Prefer:"return=representation"},body:JSON.stringify({title,messages,updated_at:new Date().toISOString()})});
  const rows=await r.json().catch(()=>[]);
  if(!r.ok)return json({error:"Could not update this conversation."},502);
  if(!rows.length)return json({error:"Conversation not found."},404);
  return json(rows[0]);
 }
 return json({error:"Method not allowed."},405);
}
