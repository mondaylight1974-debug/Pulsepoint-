const html = (message, status = 200) => new Response("<!doctype html><html><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>Facebook connection · Mr Light X</title></head><body style=\"font:16px system-ui;max-width:620px;margin:12vh auto;padding:24px;background:#080b14;color:#eef2ff\"><h2>Mr Light X · Facebook</h2><p>" + message + "</p><p><a style=\"color:#8ab4ff\" href=\"/social.html\">Return to Social Studio</a></p></body></html>", {status,headers:{"content-type":"text/html; charset=utf-8","cache-control":"no-store","content-security-policy":"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'"}});
function b64urlDecode(value) { const s=value.replace(/-/g,"+").replace(/_/g,"/"); const bin=atob(s+"=".repeat((4-s.length%4)%4)); return Uint8Array.from(bin,c=>c.charCodeAt(0)); }
async function verify(value, signature, secret) { const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-256"},false,["verify"]); return crypto.subtle.verify("HMAC",key,b64urlDecode(signature),new TextEncoder().encode(value)); }
async function encryptionKey(secret) { const material=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(secret+"|mr-light-x-meta-page-token-v1")); return crypto.subtle.importKey("raw",material,{name:"AES-GCM"},false,["encrypt"]); }
async function encryptToken(token, secret) { const iv=crypto.getRandomValues(new Uint8Array(12)); const key=await encryptionKey(secret); const encrypted=await crypto.subtle.encrypt({name:"AES-GCM",iv},key,new TextEncoder().encode(token)); const all=new Uint8Array(iv.length+encrypted.byteLength);all.set(iv);all.set(new Uint8Array(encrypted),iv.length);let s="";for(const b of all)s+=String.fromCharCode(b);return btoa(s); }
async function graph(path, params) { const url=new URL("https://graph.facebook.com/"+path); for(const [k,v] of Object.entries(params))url.searchParams.set(k,String(v)); const r=await fetch(url.toString(),{cache:"no-store"});const data=await r.json().catch(()=>({}));if(!r.ok||data.error)throw new Error(data.error?.message||"Meta Graph API request failed.");return data; }
export async function onRequestGet({request,env}) {
  const url=new URL(request.url), code=url.searchParams.get("code"), state=url.searchParams.get("state"), error=url.searchParams.get("error");
  const cookie=(request.headers.get("cookie")||"").split(";").map(x=>x.trim()).find(x=>x.startsWith("mr_light_meta_state="))?.slice("mr_light_meta_state=".length);
  const clearCookie="mr_light_meta_state=; Max-Age=0; Path=/api/social/meta; Secure; HttpOnly; SameSite=Lax";
  if(error)return new Response(null,{status:302,headers:{location:"/social.html?facebook=cancelled","set-cookie":clearCookie,"cache-control":"no-store"}});
  if(!env.META_APP_ID||!(env.META_APP_SECRET || env.META_APP_SECRETq)||!env.SUPABASE_URL||!env.SUPABASE_SERVICE_ROLE_KEY)return html("Facebook connection is not fully configured on the server.",503);
  if(!code||!state||!cookie||cookie!==state)return html("The connection request could not be verified. Return to Social Studio and try again.",400);
  const parts=state.split(".");
  if(parts.length!==2||!await verify(parts[0],parts[1],(env.META_APP_SECRET || env.META_APP_SECRETq)))return html("The security check failed. Please start the connection again.",400);
  let stateData;try{stateData=JSON.parse(new TextDecoder().decode(b64urlDecode(parts[0])));}catch{return html("The security check failed. Please start again.",400);}
  if(!stateData.exp||stateData.exp<Date.now())return html("This connection request expired. Please start again.",400);
  const origin=url.origin, redirectUri=origin+"/api/social/meta/callback", version=env.META_GRAPH_VERSION||"v27.0";
  try {
    const tokenData=await graph(version+"/oauth/access_token",{client_id:env.META_APP_ID,client_secret:(env.META_APP_SECRET || env.META_APP_SECRETq),redirect_uri:redirectUri,code});
    const longToken=await graph(version+"/oauth/access_token",{grant_type:"fb_exchange_token",client_id:env.META_APP_ID,client_secret:(env.META_APP_SECRET || env.META_APP_SECRETq),fb_exchange_token:tokenData.access_token});
    const userToken=longToken.access_token||tokenData.access_token;
    const accounts=await graph(version+"/me/accounts",{fields:"id,name,access_token,tasks,instagram_business_account{id,username}",access_token:userToken});
    const page=(accounts.data||[]).find(p=>String(p.name||"").trim().toLowerCase()==="smartwebdev" && p.access_token);
    if(!page)return html("Meta authorised the account, but the SmartWebDev Page was not returned. Check that the Facebook profile you approved has a Page role and try again.");
    const encrypted=await encryptToken(page.access_token,(env.META_APP_SECRET || env.META_APP_SECRETq));
    const base=env.SUPABASE_URL.replace(/\/+$/,"");
    const save=await fetch(base+"/rest/v1/meta_page_connections?on_conflict=connection_key",{method:"POST",headers:{apikey:env.SUPABASE_SERVICE_ROLE_KEY,authorization:"Bearer "+env.SUPABASE_SERVICE_ROLE_KEY,"content-type":"application/json",prefer:"resolution=merge-duplicates,return=minimal"},body:JSON.stringify({connection_key:"smartwebdev",page_id:String(page.id),page_name:String(page.name),encrypted_access_token:encrypted,instagram_account_id:page.instagram_business_account?.id?String(page.instagram_business_account.id):null,instagram_username:page.instagram_business_account?.username||null,connected_at:new Date().toISOString(),token_expires_at:null})});
    if(!save.ok){console.error("Meta token storage failed",save.status);return html("Facebook access was approved, but secure storage failed. No connection was saved.",500);}
    return new Response(null,{status:302,headers:{location:"/social.html?facebook=connected","set-cookie":clearCookie,"cache-control":"no-store"}});
  } catch(e) {
    console.error("Meta OAuth callback failed",String(e));
    return new Response(null,{status:302,headers:{location:"/social.html?facebook=error","set-cookie":clearCookie,"cache-control":"no-store"}});
  }
}
