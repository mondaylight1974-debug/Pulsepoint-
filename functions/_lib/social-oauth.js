const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});
const enc=new TextEncoder();
const b64url=bytes=>btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
const fromB64=s=>Uint8Array.from(atob(String(s).replace(/-/g,"+").replace(/_/g,"/").padEnd(Math.ceil(String(s).length/4)*4,"=")),c=>c.charCodeAt(0));
function adminHeaders(env){const key=env.SUPABASE_SERVICE_ROLE_KEY;return {apikey:key,authorization:"Bearer "+key,"content-type":"application/json"};}
async function verifyUser(request,env){
 const auth=request.headers.get("authorization")||"";
 if(!/^Bearer\s+\S+$/i.test(auth)||!env.SUPABASE_URL||!env.SUPABASE_ANON_KEY)return null;
 const r=await fetch(env.SUPABASE_URL.replace(/\/+$/,"")+"/auth/v1/user",{headers:{apikey:env.SUPABASE_ANON_KEY,authorization:auth},cache:"no-store"});
 if(!r.ok)return null;const u=await r.json();return u?.id?u:null;
}
async function adminFetch(env,path,options={}){
 const base=env.SUPABASE_URL.replace(/\/+$/,"");
 return fetch(base+path,{...options,headers:{...adminHeaders(env),...(options.headers||{})},cache:"no-store"});
}
async function encryptionKey(env,usages){
 if(!env.SOCIAL_TOKEN_ENCRYPTION_KEY)throw Error("SOCIAL_TOKEN_ENCRYPTION_KEY is not configured.");
 const bytes=fromB64(env.SOCIAL_TOKEN_ENCRYPTION_KEY);
 if(bytes.length!==32)throw Error("SOCIAL_TOKEN_ENCRYPTION_KEY must be a base64-encoded 32-byte key.");
 return crypto.subtle.importKey("raw",bytes,{name:"AES-GCM"},false,usages);
}
async function encryptTokens(env,tokens){
 const key=await encryptionKey(env,["encrypt"]),iv=crypto.getRandomValues(new Uint8Array(12));
 const cipher=await crypto.subtle.encrypt({name:"AES-GCM",iv},key,enc.encode(JSON.stringify(tokens)));
 return b64url(iv)+"."+btoa(String.fromCharCode(...new Uint8Array(cipher)));
}
async function decryptTokens(env,value){
 if(typeof value!=="string"||!value.includes("."))throw Error("Stored account credentials are unreadable. Reconnect this account.");
 const [ivPart,cipherPart]=value.split(".");
 const key=await encryptionKey(env,["decrypt"]);
 const plain=await crypto.subtle.decrypt({name:"AES-GCM",iv:fromB64(ivPart)},key,fromB64(cipherPart));
 return JSON.parse(new TextDecoder().decode(plain));
}
export async function startOAuth(request,env,provider){
 const user=await verifyUser(request,env);if(!user)return json({error:"Sign in again before connecting an account."},401);
 if(!env.SUPABASE_SERVICE_ROLE_KEY)return json({error:"Secure server storage is not configured. Add SUPABASE_SERVICE_ROLE_KEY in Cloudflare Pages secrets."},503);
 const requestOrigin=new URL(request.url).origin;
 // TikTok requires an exact, static redirect URI registered in Login Kit. Always use the production hostname, even if a user opens a Pages preview URL.
 const origin=provider==="tiktok"?"https://mr-light-x.pages.dev":requestOrigin;
 const redirectUri=origin+"/api/social/"+provider+"/callback";
 let url;
 if(provider==="youtube"){
  if(!env.YOUTUBE_CLIENT_ID||!env.YOUTUBE_CLIENT_SECRET)return json({error:"Add YOUTUBE_CLIENT_ID and YOUTUBE_CLIENT_SECRET to Cloudflare Pages secrets first."},503);
 }else if(provider==="tiktok"){
  if(!String(env.TIKTOK_CLIENT_KEY||"").trim()||!String(env.TIKTOK_CLIENT_SECRET||"").trim())return json({error:"Add valid TIKTOK_CLIENT_KEY and TIKTOK_CLIENT_SECRET values to Cloudflare Pages secrets first."},503);
 }else return json({error:"Unsupported social provider."},400);
 if(!env.SOCIAL_TOKEN_ENCRYPTION_KEY)return json({error:"Secure token encryption is not configured. Add SOCIAL_TOKEN_ENCRYPTION_KEY in Cloudflare Pages secrets."},503);
 try{await encryptionKey(env,["encrypt","decrypt"]);}catch(e){return json({error:e.message},503);}
 const state=b64url(crypto.getRandomValues(new Uint8Array(32)));
 const expires=new Date(Date.now()+10*60*1000).toISOString();
 const saved=await adminFetch(env,"/rest/v1/social_oauth_states",{method:"POST",headers:{prefer:"return=minimal"},body:JSON.stringify({state,user_id:user.id,provider,expires_at:expires})});
 if(!saved.ok)return json({error:"Could not start secure account authorisation."},502);
 if(provider==="youtube"){
  const q=new URLSearchParams({client_id:env.YOUTUBE_CLIENT_ID,redirect_uri:redirectUri,response_type:"code",scope:"https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly",access_type:"offline",include_granted_scopes:"true",prompt:"consent",state});
  url="https://accounts.google.com/o/oauth2/v2/auth?"+q;
 }else{
  const q=new URLSearchParams({client_key:String(env.TIKTOK_CLIENT_KEY).trim(),redirect_uri:redirectUri,response_type:"code",scope:"user.info.basic",state});
  url="https://www.tiktok.com/v2/auth/authorize/?"+q;
 }
 return json({url});
}
export async function finishOAuth(request,env,provider){
 const url=new URL(request.url),state=url.searchParams.get("state"),code=url.searchParams.get("code"),error=url.searchParams.get("error");
 const fail=(message)=>Response.redirect(new URL("/social.html?connection="+provider+"&error="+encodeURIComponent(message),url.origin),302);
 if(error)return fail(url.searchParams.get("error_description")||error);
 if(!state||!code)return fail("The provider did not return an authorisation code.");
 const lookup=await adminFetch(env,"/rest/v1/social_oauth_states?state=eq."+encodeURIComponent(state)+"&provider=eq."+provider+"&select=state,user_id,expires_at&limit=1");
 if(!lookup.ok)return fail("Could not verify the authorisation request.");
 const rows=await lookup.json(),pending=rows[0];
 await adminFetch(env,"/rest/v1/social_oauth_states?state=eq."+encodeURIComponent(state),{method:"DELETE"});
 if(!pending||Date.parse(pending.expires_at)<Date.now())return fail("The connection request expired. Please try again.");
 const redirectUri=url.origin+"/api/social/"+provider+"/callback";
 let tokenResponse,tokens,scopes=[];
 if(provider==="youtube"){
  if(!env.YOUTUBE_CLIENT_ID||!env.YOUTUBE_CLIENT_SECRET)return fail("Add the YouTube OAuth client ID and secret in Cloudflare Pages.");
  tokenResponse=await fetch("https://oauth2.googleapis.com/token",{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},body:new URLSearchParams({code,client_id:env.YOUTUBE_CLIENT_ID,client_secret:env.YOUTUBE_CLIENT_SECRET,redirect_uri:redirectUri,grant_type:"authorization_code"})});
  const data=await tokenResponse.json().catch(()=>({}));if(!tokenResponse.ok)return fail(data.error_description||"YouTube token exchange failed.");
  scopes=String(data.scope||"").split(" ").filter(Boolean);
  tokens={access_token:data.access_token,refresh_token:data.refresh_token||null,expires_at:Date.now()+Number(data.expires_in||3600)*1000,token_type:data.token_type};
 }else if(provider==="tiktok"){
  if(!String(env.TIKTOK_CLIENT_KEY||"").trim()||!String(env.TIKTOK_CLIENT_SECRET||"").trim())return fail("Add valid TikTok client key and secret values in Cloudflare Pages.");
  tokenResponse=await fetch("https://open.tiktokapis.com/v2/oauth/token/",{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},body:new URLSearchParams({client_key:String(env.TIKTOK_CLIENT_KEY).trim(),client_secret:String(env.TIKTOK_CLIENT_SECRET).trim(),code,grant_type:"authorization_code",redirect_uri:redirectUri})});
  const data=await tokenResponse.json().catch(()=>({}));if(!tokenResponse.ok||data.error)return fail(data.error_description||data.error||"TikTok token exchange failed.");
  scopes=String(data.scope||"").split(",").filter(Boolean);
  tokens={access_token:data.access_token,refresh_token:data.refresh_token,expires_at:Date.now()+Number(data.expires_in||86400)*1000,refresh_expires_at:Date.now()+Number(data.refresh_expires_in||31536000)*1000,open_id:data.open_id,token_type:"Bearer"};
 }else return fail("Unsupported social provider.");
 let encrypted;try{encrypted=await encryptTokens(env,tokens);}catch(e){return fail(e.message);}
 const saved=await adminFetch(env,"/rest/v1/social_connections?on_conflict=user_id,provider",{method:"POST",headers:{prefer:"resolution=merge-duplicates,return=minimal"},body:JSON.stringify({user_id:pending.user_id,provider,encrypted_tokens:encrypted,scopes,provider_account_id:tokens.open_id||null,connected_at:new Date().toISOString(),updated_at:new Date().toISOString()})});
 if(!saved.ok)return fail("The provider authorised Mr Light X, but secure token storage failed. Please reconnect after setup is fixed.");
 return Response.redirect(new URL("/social.html?connection="+provider+"&connected=1",url.origin),302);
}
async function loadConnection(env,userId,provider){
 const r=await adminFetch(env,"/rest/v1/social_connections?user_id=eq."+encodeURIComponent(userId)+"&provider=eq."+provider+"&select=provider,scopes,connected_at,provider_account_id,encrypted_tokens&limit=1");
 if(!r.ok)throw Error("Could not load the saved account connection.");
 const rows=await r.json();if(!rows[0])return null;
 return {...rows[0],tokens:await decryptTokens(env,rows[0].encrypted_tokens)};
}
async function saveTokens(env,userId,provider,row,tokens){
 const encrypted=await encryptTokens(env,tokens);
 const r=await adminFetch(env,"/rest/v1/social_connections?user_id=eq."+encodeURIComponent(userId)+"&provider=eq."+provider,{method:"PATCH",headers:{prefer:"return=minimal"},body:JSON.stringify({encrypted_tokens:encrypted,scopes:row.scopes||[],provider_account_id:tokens.open_id||row.provider_account_id||null,updated_at:new Date().toISOString()})});
 if(!r.ok)throw Error("The refreshed credentials could not be saved securely.");
}
async function refreshTokens(env,provider,tokens){
 let response,data;
 if(provider==="youtube"){
  if(!tokens.refresh_token)throw Error("YouTube did not grant a refresh token. Reconnect the account and approve offline access.");
  response=await fetch("https://oauth2.googleapis.com/token",{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},body:new URLSearchParams({client_id:env.YOUTUBE_CLIENT_ID,client_secret:env.YOUTUBE_CLIENT_SECRET,refresh_token:tokens.refresh_token,grant_type:"refresh_token"})});
  data=await response.json().catch(()=>({}));
  if(!response.ok)throw Error(data.error_description||data.error||"YouTube token refresh failed.");
  return {...tokens,access_token:data.access_token,expires_at:Date.now()+Number(data.expires_in||3600)*1000,token_type:data.token_type||tokens.token_type};
 }
 if(provider==="tiktok"){
  if(!tokens.refresh_token)throw Error("TikTok refresh token is missing. Reconnect the account.");
  response=await fetch("https://open.tiktokapis.com/v2/oauth/token/",{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},body:new URLSearchParams({client_key:String(env.TIKTOK_CLIENT_KEY||"").trim(),client_secret:String(env.TIKTOK_CLIENT_SECRET||"").trim(),grant_type:"refresh_token",refresh_token:tokens.refresh_token})});
  data=await response.json().catch(()=>({}));
  if(!response.ok||data.error)throw Error(data.error_description||data.error||"TikTok token refresh failed.");
  return {...tokens,access_token:data.access_token,refresh_token:data.refresh_token||tokens.refresh_token,expires_at:Date.now()+Number(data.expires_in||86400)*1000,refresh_expires_at:Date.now()+Number(data.refresh_expires_in||0)*1000,open_id:data.open_id||tokens.open_id,token_type:data.token_type||"Bearer"};
 }
 throw Error("Unsupported social provider.");
}
export async function getProviderAccessToken(request,env,provider){
 const user=await verifyUser(request,env);if(!user)throw Error("Sign in required.");
 const row=await loadConnection(env,user.id,provider);if(!row)throw Error("This "+provider+" account is not connected.");
 let tokens=row.tokens;
 if(!tokens.access_token)throw Error("Saved "+provider+" credentials are incomplete. Reconnect the account.");
 if(Number(tokens.expires_at||0)<=Date.now()+5*60*1000){
  tokens=await refreshTokens(env,provider,tokens);
  await saveTokens(env,user.id,provider,row,tokens);
 }
 return {accessToken:tokens.access_token,userId:user.id,providerAccountId:tokens.open_id||row.provider_account_id||null,scopes:row.scopes||[]};
}
async function verifyProviderToken(provider,accessToken){
 let response,data;
 if(provider==="youtube"){
  response=await fetch("https://www.googleapis.com/youtube/v3/channels?part=id&mine=true",{headers:{authorization:"Bearer "+accessToken},cache:"no-store"});
  data=await response.json().catch(()=>({}));
  if(!response.ok)return {valid:false,message:data.error?.message||"YouTube did not accept the saved access token."};
  return {valid:true,accountId:data.items?.[0]?.id||null,accountName:data.items?.[0]?.snippet?.title||null};
 }
 response=await fetch("https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name",{headers:{authorization:"Bearer "+accessToken},cache:"no-store"});
 data=await response.json().catch(()=>({}));
 if(!response.ok||data.error?.code&&data.error.code!=="ok")return {valid:false,message:data.error?.message||"TikTok did not accept the saved access token."};
 return {valid:true,accountId:data.data?.user?.open_id||null,accountName:data.data?.user?.display_name||null};
}
export async function connectionStatus(request,env,provider){
 const user=await verifyUser(request,env);if(!user)return json({error:"Sign in required."},401);
 try{
  const row=await loadConnection(env,user.id,provider);if(!row)return json({connected:false,provider});
  let tokens=row.tokens;
  if(Number(tokens.expires_at||0)<=Date.now()+5*60*1000){
   tokens=await refreshTokens(env,provider,tokens);
   await saveTokens(env,user.id,provider,row,tokens);
  }
  const check=await verifyProviderToken(provider,tokens.access_token);
  if(!check.valid)return json({connected:false,provider,needsReauthorization:true,message:check.message});
  return json({connected:true,provider,accountId:check.accountId||row.provider_account_id||null,accountName:check.accountName||null,scopes:row.scopes||[],connectedAt:row.connected_at});
 }catch(e){return json({connected:false,provider,needsReauthorization:true,message:e.message},200);}
}
export async function disconnect(request,env,provider){
 const user=await verifyUser(request,env);if(!user)return json({error:"Sign in required."},401);
 const r=await adminFetch(env,"/rest/v1/social_connections?user_id=eq."+encodeURIComponent(user.id)+"&provider=eq."+provider,{method:"DELETE"});
 return r.ok?json({disconnected:true}):json({error:"Could not disconnect account."},502);
}
