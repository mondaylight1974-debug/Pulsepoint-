const json=(data,status=200)=>Response.json(data,{status,headers:{"cache-control":"no-store"}});
async function verifyOwner(request,env){
 if(!env.SUPABASE_URL||!env.SUPABASE_ANON_KEY)return null;
 const auth=request.headers.get("authorization")||"";
 if(!auth.startsWith("Bearer "))return null;
 const r=await fetch(env.SUPABASE_URL.replace(/\/+$/,"")+"/auth/v1/user",{headers:{apikey:env.SUPABASE_ANON_KEY,authorization:auth}});
 if(!r.ok)return null;
 return r.json();
}
async function webhookSecret(token){
 const bytes=new TextEncoder().encode(token+"|mr-light-x-telegram-webhook-v1");
 const digest=await crypto.subtle.digest("SHA-256",bytes);
 return [...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,"0")).join("");
}
export async function onRequestPost({request,env}){
 if(!env.TELEGRAM_BOT_TOKEN)return json({ok:false,error:"Telegram bot token is not configured in Cloudflare."},503);
 if(!env.TELEGRAM_OWNER_CHAT_ID)return json({ok:false,error:"Add TELEGRAM_OWNER_CHAT_ID as a Cloudflare Pages production secret before enabling the bot."},503);
 const user=await verifyOwner(request,env);
 if(!user)return json({ok:false,error:"Sign in to your Mr Light X account first."},401);
 const secret=await webhookSecret(env.TELEGRAM_BOT_TOKEN);
 const url=new URL(request.url).origin+"/api/telegram/webhook";
 const response=await fetch("https://api.telegram.org/bot"+env.TELEGRAM_BOT_TOKEN+"/setWebhook",{
  method:"POST",headers:{"content-type":"application/json"},
  body:JSON.stringify({url,secret_token:secret,allowed_updates:["message"],drop_pending_updates:false})
 });
 const result=await response.json();
 if(!response.ok||!result.ok)return json({ok:false,error:"Telegram could not register the webhook. Check the bot token and try again."},502);
 return json({ok:true,webhook:true,description:"Telegram commands are enabled. Try /help in your bot chat."});
}
