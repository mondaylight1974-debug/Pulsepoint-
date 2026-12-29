const EXISTING_THREADS_ACCOUNT_ID="41428920410032626";
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json","cache-control":"no-store"}});
async function signedIn(request,env){
 const auth=request.headers.get("authorization")||"";
 if(!auth.startsWith("Bearer ")||!env.SUPABASE_URL||!env.SUPABASE_ANON_KEY)return false;
 const base=env.SUPABASE_URL.replace(/\/+$/g,"");
 const r=await fetch(base+"/auth/v1/user",{headers:{apikey:env.SUPABASE_ANON_KEY,authorization:auth},cache:"no-store"});
 return r.ok;
}
export async function onRequestGet({request,env}){
 if(!await signedIn(request,env))return json({error:"Sign in required."},401);
 if(!env.WINDSOR_API_KEY)return json({configured:false,connected:false,publishing:{enabled:false,media:["text","image"]},message:"Windsor.ai API key is not configured in Cloudflare."});
 try{
  const url=new URL("https://onboard.windsor.ai/api/common/ds-accounts");
  url.searchParams.set("datasource","threads");
  url.searchParams.set("api_key",env.WINDSOR_API_KEY);
  const response=await fetch(url.toString(),{cache:"no-store"});
  const data=await response.json().catch(()=>[]);
  const rows=Array.isArray(data)?data:(Array.isArray(data.accounts)?data.accounts:[]);
  const account=rows.find(item=>String(item.account_id||item.id||"")===String(env.WINDSOR_THREADS_ACCOUNT_ID||EXISTING_THREADS_ACCOUNT_ID))||rows.find(item=>item.account_id||item.id);
  if(!response.ok)return json({configured:true,connected:false,publishing:{enabled:false,media:["text","image"]},message:"Threads account lookup failed at the provider."},502);
  const accountId=String(env.WINDSOR_THREADS_ACCOUNT_ID||(account?.account_id||account?.id)||EXISTING_THREADS_ACCOUNT_ID);
  return json({configured:true,connected:true,provider:"windsor.ai",accountName:account?.account_name||account?.name||"Existing Threads account",accountId,publishing:{enabled:true,media:["text","image"],video:false,providerTested:false},message:"Account identifier is configured; a real publishing test is still pending."});
 }catch(error){
  console.error("Threads status check failed",String(error));
  return json({configured:true,connected:false,publishing:{enabled:false,media:["text","image"]},message:"Threads connection could not be checked."},502);
 }
}
