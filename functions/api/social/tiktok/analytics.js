const json=(data,status=200)=>Response.json(data,{status,headers:{"cache-control":"no-store"}});
async function signedIn(request,env){
 const auth=request.headers.get("authorization")||"";
 if(!/^Bearer\s+\S+$/i.test(auth)||!env.SUPABASE_URL||!env.SUPABASE_ANON_KEY)return false;
 const r=await fetch(env.SUPABASE_URL.replace(/\/+$/,"")+"/auth/v1/user",{headers:{apikey:env.SUPABASE_ANON_KEY,authorization:auth},cache:"no-store"});
 return r.ok;
}

const ACCOUNT_ID="_0009YXq_rAzksJNi8T73KbnfdRqk4K9JRla";
export async function onRequestGet({request,env}){
 if(!await signedIn(request,env))return json({error:"Sign in required."},401);
 if(!env.WINDSOR_API_KEY)return json({error:"Windsor.ai API key is not configured in Cloudflare."},503);
 try{
  const url=new URL("https://connectors.windsor.ai/tiktok_organic");
  url.searchParams.set("api_key",env.WINDSOR_API_KEY);
  url.searchParams.set("select_accounts",ACCOUNT_ID);
  url.searchParams.set("fields","account_name,total_followers_count,total_likes,video_views");
  const r=await fetch(url.toString(),{cache:"no-store"});
  const d=await r.json().catch(()=>({}));
  if(!r.ok)return json({error:d.error||"Windsor.ai could not retrieve TikTok analytics."},502);
  const row=Array.isArray(d.data)?d.data[0]:null;
  if(!row)return json({error:"No TikTok analytics were returned."},404);
  return json({accountName:row.account_name||"TikTok",followers:Number(row.total_followers_count||0),likes:Number(row.total_likes||0),views:Number(row.video_views||0),source:"Windsor.ai"});
 }catch(e){console.error("Windsor TikTok analytics failed",String(e));return json({error:"Could not load TikTok analytics from Windsor.ai."},502);}
}
