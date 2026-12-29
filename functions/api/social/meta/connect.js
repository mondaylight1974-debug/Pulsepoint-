const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
function b64url(bytes) { let s = ""; for (const b of bytes) s += String.fromCharCode(b); return btoa(s).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,""); }
async function sign(value, secret) { const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), {name:"HMAC",hash:"SHA-256"}, false, ["sign"]); return b64url(new Uint8Array(await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(value)))); }
export async function onRequestGet({ request, env }) {
  if (!env.META_APP_ID || !(env.META_APP_SECRET || env.META_APP_SECRETq) || !env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return json({error:"Facebook connection is not fully configured on the server."},503);
  const origin = new URL(request.url).origin;
  const redirectUri = origin + "/api/social/meta/callback";
  const stateData = b64url(new TextEncoder().encode(JSON.stringify({ nonce: crypto.randomUUID(), exp: Date.now() + 10 * 60 * 1000 })));
  const signature = await sign(stateData, (env.META_APP_SECRET || env.META_APP_SECRETq));
  const state = stateData + "." + signature;
  const cookie = "mr_light_meta_state=" + state + "; Max-Age=600; Path=/api/social/meta; Secure; HttpOnly; SameSite=Lax";
  const graphVersion = env.META_GRAPH_VERSION || "v27.0";
  const url = new URL("https://www.facebook.com/" + graphVersion + "/dialog/oauth");
  url.searchParams.set("client_id", env.META_APP_ID);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", "pages_show_list,pages_read_engagement,pages_manage_posts,instagram_basic,instagram_content_publish");
  url.searchParams.set("state", state);
  return new Response(null, {status:302, headers:{location:url.toString(),"set-cookie":cookie,"cache-control":"no-store"}});
}
