import {getProviderAccessToken} from "../../../_lib/social-oauth.js";
const json=(data,status=200)=>Response.json(data,{status,headers:{"cache-control":"no-store"}});
const headers=key=>({apikey:key,authorization:"Bearer "+key,"content-type":"application/json"});
async function readCursor(env,userId){
 const base=env.SUPABASE_URL.replace(/\\/+$/g,"");
 const r=await fetch(base+"/rest/v1/social_inbox_cursors?user_id=eq."+encodeURIComponent(userId)+"&provider=eq.youtube&select=last_seen_at,scan_page_token,scan_new_comments,scan_newest_at,scan_baseline&limit=1",{headers:headers(env.SUPABASE_SERVICE_ROLE_KEY),cache:"no-store"});
 if(!r.ok)throw Error("Could not read the YouTube inbox cursor.");
 const rows=await r.json();return rows[0]||null;
}
async function saveCursor(env,userId,state){
 const base=env.SUPABASE_URL.replace(/\\/+$/g,"");
 const r=await fetch(base+"/rest/v1/social_inbox_cursors?on_conflict=user_id,provider",{method:"POST",headers:{...headers(env.SUPABASE_SERVICE_ROLE_KEY),Prefer:"resolution=merge-duplicates,return=minimal"},body:JSON.stringify({user_id:userId,provider:"youtube",...state,updated_at:new Date().toISOString()})});
 if(!r.ok)throw Error("Could not save the YouTube inbox cursor.");
}
export async function onRequestPost({request,env}){
 if(!env.SUPABASE_URL||!env.SUPABASE_SERVICE_ROLE_KEY)return json({error:"Inbox monitoring storage is not configured."},503);
 try{
  const auth=await getProviderAccessToken(request,env,"youtube");
  if(!(auth.scopes||[]).includes("https://www.googleapis.com/auth/youtube.readonly")&&!(auth.scopes||[]).includes("https://www.googleapis.com/auth/youtube.force-ssl"))return json({connected:true,available:false,provider:"youtube",reason:"The connected YouTube account has no recognised read-only comments permission. Reconnect and approve YouTube read access."},200);
  const cursor=await readCursor(env,auth.userId);
  const previous=cursor?.last_seen_at||null;
  const baseline=!previous;
  const continuing=!!cursor?.scan_page_token;
  const baselineScan=continuing&&!!cursor?.scan_baseline;
  let pageToken=continuing?cursor.scan_page_token:null;
  let scanned=0,newComments=Number(cursor?.scan_new_comments||0),newest=cursor?.scan_newest_at||null,oldest=null,pages=0,finished=false;
  const channelResponse=await fetch("https://www.googleapis.com/youtube/v3/channels?part=id&mine=true",{headers:{authorization:"Bearer "+auth.accessToken},cache:"no-store"});
  const channelData=await channelResponse.json().catch(()=>({}));
  if(!channelResponse.ok||!channelData.items?.[0]?.id)return json({connected:true,available:false,provider:"youtube",reason:channelData.error?.message||"Could not identify the connected YouTube channel."},502);
  const channelId=channelData.items[0].id;
  do{
   const url=new URL("https://www.googleapis.com/youtube/v3/commentThreads");
   url.searchParams.set("part","snippet");url.searchParams.set("allThreadsRelatedToChannelId",channelId);
   url.searchParams.set("maxResults","100");url.searchParams.set("order","time");url.searchParams.set("textFormat","plainText");
   if(pageToken)url.searchParams.set("pageToken",pageToken);
   const response=await fetch(url.toString(),{headers:{authorization:"Bearer "+auth.accessToken},cache:"no-store"});
   const data=await response.json().catch(()=>({}));
   if(!response.ok)return json({connected:true,available:false,provider:"youtube",reason:data.error?.message||"YouTube comments could not be retrieved."},502);
   const items=Array.isArray(data.items)?data.items:[];
   pages++;scanned+=items.length;oldest=null;
   for(const item of items){
    const snippet=item.snippet?.topLevelComment?.snippet||{},published=snippet.publishedAt;
    if(published&&(!newest||Date.parse(published)>Date.parse(newest)))newest=published;
    if(published&&(!oldest||Date.parse(published)<Date.parse(oldest)))oldest=published;
    if(previous&&!baselineScan&&published&&Date.parse(published)>Date.parse(previous))newComments++;
   }
   pageToken=data.nextPageToken||null;
   if(previous&&oldest&&Date.parse(oldest)<=Date.parse(previous)){pageToken=null;finished=true;break;}
   if(!pageToken){finished=true;break;}
  }while(pageToken&&pages<10);
  const scanLimitReached=!!pageToken&&pages>=10;
  if(scanLimitReached){
   const baselineCursor=baseline?(newest||new Date().toISOString()):previous;
   await saveCursor(env,auth.userId,{last_seen_at:baselineCursor,scan_page_token:pageToken,scan_new_comments:baseline?0:newComments,scan_newest_at:newest,scan_baseline:baseline||baselineScan});
   return json({connected:true,available:true,provider:"youtube",newComments:0,scanned,baselineEstablished:baseline||baselineScan,scanInProgress:true,scanLimitReached:true,message:"Large inbox: safely continuing the scan on your next check. No partial unread count is shown.",checkedAt:new Date().toISOString(),source:"YouTube Data API"});
  }
  const totalUnread=(baseline||baselineScan)?0:newComments;
  const nextCursor=baseline?(newest||new Date().toISOString()):(newest&&Date.parse(newest)>Date.parse(previous||"")?newest:(previous||newest));
  await saveCursor(env,auth.userId,{last_seen_at:nextCursor,scan_page_token:null,scan_new_comments:0,scan_newest_at:null,scan_baseline:false});
  return json({connected:true,available:true,provider:"youtube",newComments:totalUnread,scanned,baselineEstablished:baseline||baselineScan,baselineMessage:(baseline||baselineScan)?"First check established a baseline; older comments were not counted as unread.":undefined,scanInProgress:false,checkedAt:new Date().toISOString(),source:"YouTube Data API"});
 }catch(error){
  const message=String(error?.message||error);
  const status=/sign in/i.test(message)?401:500;
  return json({connected:false,available:false,provider:"youtube",reason:message},status);
 }
}
