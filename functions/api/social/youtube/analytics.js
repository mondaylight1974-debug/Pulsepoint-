const json=(data,status=200)=>Response.json(data,{status,headers:{"cache-control":"no-store"}});
const ACCOUNT_ID="217459";
async function signedIn(request,env){
 const auth=request.headers.get("authorization")||"";
 if(!/^Bearer\s+\S+$/i.test(auth)||!env.SUPABASE_URL||!env.SUPABASE_ANON_KEY)return false;
 const r=await fetch(env.SUPABASE_URL.replace(/\/+$/,"")+"/auth/v1/user",{headers:{apikey:env.SUPABASE_ANON_KEY,authorization:auth},cache:"no-store"});
 return r.ok;
}
export async function onRequestGet({request,env}){
 if(!await signedIn(request,env))return json({error:"Sign in required."},401);
 if(!env.WINDSOR_API_KEY)return json({error:"Windsor.ai API key is not configured in Cloudflare."},503);
 try{
  const url=new URL("https://connectors.windsor.ai/youtube");
  url.searchParams.set("api_key",env.WINDSOR_API_KEY);
  url.searchParams.set("fields","account_name,subscriber_count,view_count,video_count");
  url.searchParams.set("select_accounts",ACCOUNT_ID);
  url.searchParams.set("date_preset","last_7d");
  const response=await fetch(url.toString(),{headers:{"user-agent":"Windsor/1.0"},cache:"no-store"});
  const payload=await response.json().catch(()=>({}));
  if(!response.ok)return json({error:payload.error||"Windsor.ai could not retrieve YouTube analytics."},502);
  const row=Array.isArray(payload.data)?payload.data[0]:null;
  if(!row)return json({error:"No YouTube analytics were returned for the connected channel."},404);
  return json({channelName:row.account_name||"YouTube channel",subscribers:Number(row.subscriber_count||0),views:Number(row.view_count||0),videos:Number(row.video_count||0),source:"Windsor.ai"});
 }catch(error){console.error("Windsor YouTube analytics failed",String(error));return json({error:"Could not load YouTube analytics from Windsor.ai."},502);}
}
