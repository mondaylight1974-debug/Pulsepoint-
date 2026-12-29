const json=(data,status=200)=>Response.json(data,{status,headers:{"cache-control":"no-store"}});
async function signedIn(request,env){
 const auth=request.headers.get("authorization")||"";
 if(!/^Bearer\s+\S+$/i.test(auth)||!env.SUPABASE_URL||!env.SUPABASE_ANON_KEY)return false;
 const r=await fetch(env.SUPABASE_URL.replace(/\/+$/,"")+"/auth/v1/user",{headers:{apikey:env.SUPABASE_ANON_KEY,authorization:auth},cache:"no-store"});
 return r.ok;
}

const ACCOUNT_ID="1314292138434129";
export async function onRequestGet({request,env}){
 if(!await signedIn(request,env))return json({error:"Sign in required."},401);
 if(!env.WINDSOR_API_KEY)return json({error:"Windsor.ai API key is not configured in Cloudflare."},503);
 try{
  const url=new URL("https://connectors.windsor.ai/facebook_organic");
  url.searchParams.set("api_key",env.WINDSOR_API_KEY);
  url.searchParams.set("select_accounts",ACCOUNT_ID);
  url.searchParams.set("fields","page_name,page_fans,page_impressions,page_post_engagements");
  url.searchParams.set("date_preset","last_7d");
  const r=await fetch(url.toString(),{cache:"no-store"});
  const d=await r.json().catch(()=>({}));
  if(!r.ok)return json({error:d.error||"Windsor.ai could not retrieve Facebook Page analytics."},502);
  const row=Array.isArray(d.data)?d.data[0]:null;
  if(!row)return json({error:"No Facebook Page analytics were returned."},404);
  return json({pageName:row.page_name||"SmartWebDev",likes:Number(row.page_fans||0),impressions:Number(row.page_impressions||0),engagements:Number(row.page_post_engagements||0),period:"last 7 days",source:"Windsor.ai"});
 }catch(e){console.error("Windsor Facebook analytics failed",String(e));return json({error:"Could not load Facebook Page analytics from Windsor.ai."},502);}
}
