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
 if(!env.WINDSOR_API_KEY)return json({configured:false,connected:false,message:"Windsor.ai API key is not configured in Cloudflare."});
 try{
  const url=new URL("https://onboard.windsor.ai/api/common/ds-accounts");
  url.searchParams.set("datasource","youtube");
  url.searchParams.set("api_key",env.WINDSOR_API_KEY);
  const response=await fetch(url.toString(),{cache:"no-store"});
  const data=await response.json().catch(()=>[]);
  if(!response.ok)return json({configured:true,connected:false,message:"Windsor.ai could not verify the YouTube channel."},502);
  const accounts=Array.isArray(data)?data:(Array.isArray(data.accounts)?data.accounts:[]);
  const account=accounts.find(item=>String(item.account_id||item.id||"")===ACCOUNT_ID);
  return json(account?{configured:true,connected:true,provider:"windsor.ai",channelName:account.account_name||account.name||"YouTube channel",accountId:ACCOUNT_ID}:{configured:true,connected:false,provider:"windsor.ai",message:"The expected YouTube channel is not available under this Windsor.ai API key."});
 }catch(error){console.error("Windsor YouTube status failed",String(error));return json({configured:true,connected:false,message:"Windsor.ai status could not be checked."},502);}
}
