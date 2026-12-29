const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});
const ALLOWED=new Set(["facebook","threads","youtube","tiktok"]);
const ACCOUNTS={
 facebook:String("1314292138434129"),
 youtube:String("217459"),
 tiktok:String("_0009YXq_rAzksJNi8T73KbnfdRqk4K9JRla")
};
const headers=key=>({apikey:key,authorization:"Bearer "+key,"content-type":"application/json"});
const body=value=>JSON.stringify(value);

async function providerAction(env,connector,account,action,params){
 const url=new URL("https://connectors.windsor.ai/"+connector+"/actions");
 url.searchParams.set("api_key",env.WINDSOR_API_KEY);
 const response=await fetch(url.toString(),{method:"POST",headers:{"content-type":"application/json"},body:body({account,action,params})});
 const data=await response.json().catch(()=>({}));
 if(!response.ok||data.error||data.success===false||data.status==="error")throw new Error(String(data.error||data.message||("Provider HTTP "+response.status)).slice(0,500));
 return data.result??data.data??data;
}
async function threadsAccount(env){
 if(env.WINDSOR_THREADS_ACCOUNT_ID)return String(env.WINDSOR_THREADS_ACCOUNT_ID);
 const existingAccountId="41428920410032626";
 const url=new URL("https://onboard.windsor.ai/api/common/ds-accounts");
 url.searchParams.set("datasource","threads");url.searchParams.set("api_key",env.WINDSOR_API_KEY);
 const response=await fetch(url.toString(),{cache:"no-store"});
 if(!response.ok)throw new Error("Threads account lookup failed.");
 const data=await response.json().catch(()=>[]);
 const rows=Array.isArray(data)?data:(Array.isArray(data.accounts)?data.accounts:[]);
 const row=rows.find(x=>x.account_id||x.id);
 if(!row)return existingAccountId;
 return String(row.account_id||row.id);
}
async function publish(env,platform,post){
 const video=post.media_type==="video",image=post.media_type==="image",hasMedia=!!post.media_url;
 if(hasMedia&&!/^https:\/\//i.test(post.media_url))throw new Error("Media URL must use HTTPS.");
 if(!env.WINDSOR_API_KEY)throw new Error("Windsor publishing is not configured.");
 if(platform==="facebook"){
  const account=String(env.WINDSOR_FACEBOOK_ACCOUNT_ID||ACCOUNTS.facebook);
  if(video)return providerAction(env,"facebook_organic",account,"create_video_post",{video_url:post.media_url,title:"",description:post.content});
  if(image)return providerAction(env,"facebook_organic",account,"create_photo_post",{image_url:post.media_url,caption:post.content});
  return providerAction(env,"facebook_organic",account,"create_post",{message:post.content});
 }
 if(platform==="threads"){
  if(video)throw new Error("Video publishing is not enabled for Threads in the connected provider.");
  const account=await threadsAccount(env);
  if(image)return providerAction(env,"threads",account,"create_image_post",{image_url:post.media_url,text:post.content});
  return providerAction(env,"threads",account,"create_text_post",{text:post.content});
 }
 if(platform==="youtube"){
  if(!video)throw new Error("The connected YouTube integration requires a video upload.");
  return providerAction(env,"youtube",String(env.WINDSOR_YOUTUBE_ACCOUNT_ID||ACCOUNTS.youtube),"upload_video",{video_url:post.media_url,title:post.content.slice(0,100),description:post.content,tags:[],made_for_kids:false,privacy_status:"private"});
 }
 if(platform==="tiktok"){
  if(!video)throw new Error("The connected TikTok integration supports video publishing only.");
  if(String(env.WINDSOR_TIKTOK_MEDIA_DOMAIN_VERIFIED||"").toLowerCase()!=="true")throw new Error("TikTok media-host domain verification is not enabled.");
  return providerAction(env,"tiktok_organic",String(env.WINDSOR_TIKTOK_ACCOUNT_ID||ACCOUNTS.tiktok),"create_video_post",{video_url:post.media_url,caption:post.content});
 }
 throw new Error("This platform is not supported.");
}
async function updatePost(env,post,status,results){
 const base=env.SUPABASE_URL.replace(/\/+$/,"");
 const response=await fetch(base+"/rest/v1/scheduled_social_posts?id=eq."+encodeURIComponent(post.id)+"&status=eq.processing",{method:"PATCH",headers:{...headers(env.SUPABASE_SERVICE_ROLE_KEY),Prefer:"return=representation"},body:body({status,results,updated_at:new Date().toISOString()})});
 const rows=await response.json().catch(()=>[]);
 if(!response.ok||!rows.length)throw new Error("Could not save scheduled post delivery results.");
 const actionStatus=status==="failed"?"failed":status==="partial"?"partial":"executed";
 const actionError=status==="failed"||status==="partial"?JSON.stringify(results).slice(0,1500):null;
 await fetch(base+"/rest/v1/assistant_action_requests?id=eq."+encodeURIComponent(post.approval_id),{method:"PATCH",headers:{...headers(env.SUPABASE_SERVICE_ROLE_KEY),Prefer:"return=minimal"},body:body({status:actionStatus,executed_at:new Date().toISOString(),error:actionError})}).catch(()=>null);
 return rows[0];
}
export async function onRequestPost({request,env}){
 if(!env.CRON_SECRET||!env.SUPABASE_URL||!env.SUPABASE_SERVICE_ROLE_KEY)return json({error:"Scheduled delivery is not configured."},503);
 const auth=request.headers.get("authorization")||"";
 if(auth!=="Bearer "+env.CRON_SECRET)return json({error:"Not authorised."},401);
 if(!env.WINDSOR_API_KEY)return json({error:"Publishing provider is not configured. No posts were claimed."},503);
 const base=env.SUPABASE_URL.replace(/\/+$/,""),db=headers(env.SUPABASE_SERVICE_ROLE_KEY),now=new Date().toISOString();
 const due=await fetch(base+"/rest/v1/scheduled_social_posts?status=eq.queued&scheduled_for=lte."+encodeURIComponent(now)+"&select=id,user_id,approval_id,platforms,content,media_url,media_type,scheduled_for,attempts&order=scheduled_for.asc&limit=10",{headers:db,cache:"no-store"});
 if(!due.ok)return json({error:"Could not read the scheduled delivery queue."},502);
 const posts=await due.json().catch(()=>[]);
 const processed=[];
 for(const post of posts){
  const claim=await fetch(base+"/rest/v1/scheduled_social_posts?id=eq."+encodeURIComponent(post.id)+"&status=eq.queued&scheduled_for=lte."+encodeURIComponent(now),{method:"PATCH",headers:{...db,Prefer:"return=representation"},body:body({status:"processing",attempts:Number(post.attempts||0)+1,updated_at:new Date().toISOString()})});
  const claimed=await claim.json().catch(()=>[]);
  if(!claim.ok||!claimed.length)continue;
  const results={};
  const platforms=Array.isArray(post.platforms)?[...new Set(post.platforms.map(x=>String(x).toLowerCase()).filter(x=>ALLOWED.has(x)))]:[];
  if(!platforms.length)results.validation={status:"failed",error:"No supported destination platform was saved."};
  if(post.media_url&&!post.media_type)results.validation={status:"failed",error:"Media type is missing. This post was not sent."};
  if(post.media_type&&!post.media_url)results.validation={status:"failed",error:"A media type was saved without a media URL. This post was not sent."};
  if(post.media_type&&!["image","video"].includes(post.media_type))results.validation={status:"failed",error:"Unsupported media type. This post was not sent."};
  if(!results.validation){
   for(const platform of platforms){
    try{const provider=await publish(env,platform,post);results[platform]={status:"accepted",provider_result:provider};}
    catch(error){results[platform]={status:"failed",error:String(error?.message||error).slice(0,500)};}
   }
  }
  const values=Object.values(results),success=values.filter(x=>x.status==="accepted").length,failed=values.filter(x=>x.status==="failed").length;
  const status=success===0?"failed":failed===0?"published":"partial";
  try{await updatePost(env,claimed[0],status,{attempted_at:new Date().toISOString(),platforms:results,provider_acceptance_only:true});processed.push({id:post.id,status,results});}
  catch(error){processed.push({id:post.id,status:"result_save_failed",error:String(error?.message||error)});}
 }
 return json({success:true,checked:posts.length,processed:processed.length,results:processed,notice:"Provider acceptance is recorded per platform. This worker never retries an uncertain external publish automatically, to reduce duplicate posts."});
}
