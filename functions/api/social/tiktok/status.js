import {getProviderAccessToken} from "../../../_lib/social-oauth.js";
const json=(data,status=200)=>Response.json(data,{status,headers:{"cache-control":"no-store"}});
async function signedIn(request,env){
 const auth=request.headers.get("authorization")||"";
 if(!auth.toLowerCase().startsWith("bearer ")||!auth.slice(7).trim()||!env.SUPABASE_URL||!env.SUPABASE_ANON_KEY)return false;
 const r=await fetch(env.SUPABASE_URL.replace(/\/+$/,"")+"/auth/v1/user",{headers:{apikey:env.SUPABASE_ANON_KEY,authorization:auth},cache:"no-store"});
 return r.ok;
}
const DEFAULT_ACCOUNT_ID="_0009YXq_rAzksJNi8T73KbnfdRqk4K9JRla";
async function checkOfficialTikTok(request,env){
 const configured=!!String(env.TIKTOK_CLIENT_KEY||"").trim()&&!!String(env.TIKTOK_CLIENT_SECRET||"").trim();
 const result={connected:false,clientCredentialsConfigured:configured,scopes:[],capabilities:{profile:false,stats:false,publicVideos:false,photoAndVideoDrafts:false,directPhotoAndVideo:false,manageOwnPosts:false},message:configured?"No official TikTok account connection is saved yet.":"TikTok Developer client credentials are not configured in Cloudflare."};
 try{
  const auth=await getProviderAccessToken(request,env,"tiktok");
  const response=await fetch("https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name",{headers:{authorization:"Bearer "+auth.accessToken},cache:"no-store"});
  const data=await response.json().catch(()=>({}));
  if(!response.ok||data.error?.code&&data.error.code!=="ok"){
   result.message=data.error?.message||"TikTok did not accept the saved access token. Reconnect the account.";
   result.needsReauthorization=true;
   return result;
  }
  const scopes=Array.isArray(auth.scopes)?auth.scopes:[];
  const has=scope=>scopes.includes(scope);
  const mediaDomainVerified=String(env.WINDSOR_TIKTOK_MEDIA_DOMAIN_VERIFIED||"").toLowerCase()==="true";
  return {connected:true,clientCredentialsConfigured:configured,scopes,accountName:data.data?.user?.display_name||null,capabilities:{
   profile:has("user.info.basic")||has("user.info.profile"),
   stats:has("user.info.stats"),
   publicVideos:has("video.list"),
   photoAndVideoDrafts:has("video.upload")&&mediaDomainVerified,
   directPhotoAndVideo:has("video.publish")&&mediaDomainVerified,
   manageOwnPosts:has("video.manage")
  },message:"TikTok access token was verified against the official User Info API. Capabilities depend on approved and granted scopes."};
 }catch(error){
  result.message=String(error?.message||"Official TikTok connection is not available.");
  return result;
 }
}
// Fresh production deployment loads the latest Cloudflare Pages secrets.
export async function onRequestGet({request,env}){
 if(!await signedIn(request,env))return json({error:"Sign in required."},401);
 const officialApi=await checkOfficialTikTok(request,env);
 const mediaDomainVerified=String(env.WINDSOR_TIKTOK_MEDIA_DOMAIN_VERIFIED||"").toLowerCase()==="true";
 const accountId=String(env.WINDSOR_TIKTOK_ACCOUNT_ID||DEFAULT_ACCOUNT_ID);
 let windsor={configured:!!env.WINDSOR_API_KEY,connected:false,provider:"windsor.ai",accountName:null,accountId,message:env.WINDSOR_API_KEY?"Windsor.ai TikTok account has not yet been verified.":"Windsor.ai API key is not configured in Cloudflare."};
 if(env.WINDSOR_API_KEY){
  try{
   const url=new URL("https://connectors.windsor.ai/tiktok_organic");
   url.searchParams.set("api_key",env.WINDSOR_API_KEY);
   url.searchParams.set("select_accounts",accountId);
   url.searchParams.set("fields","account_name,total_followers_count,total_likes,video_views");
   const r=await fetch(url.toString(),{cache:"no-store"});
   const data=await r.json().catch(()=>({}));
   const row=Array.isArray(data.data)?data.data[0]:null;
   if(r.ok&&row)windsor={configured:true,connected:true,provider:"windsor.ai",accountName:row.account_name||"TikTok account",accountId,message:null};
   else windsor.message=data.error||"Windsor.ai could not verify the connected TikTok account.";
  }catch(e){windsor.message="Windsor.ai TikTok status could not be checked.";}
 }
 return json({
  configured:windsor.configured,
  connected:windsor.connected,
  provider:windsor.provider,
  accountName:windsor.accountName,
  accountId:windsor.accountId,
  message:windsor.message,
  publishing:{enabled:windsor.connected&&mediaDomainVerified,media:"video",mode:"scheduled video posts",reason:mediaDomainVerified?null:"TikTok video publishing is blocked until the media-host domain is verified in TikTok and the Cloudflare verification setting is enabled."},
  officialApi
 });
}
