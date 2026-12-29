const json=(data,status=200)=>Response.json(data,{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});
const trim=value=>{let out=String(value||"");while(out.endsWith("/"))out=out.slice(0,-1);return out;};
async function timedFetch(url,options={},timeout=7000){
 const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),timeout);
 try{return await fetch(url,{...options,signal:controller.signal,cache:"no-store"});}
 finally{clearTimeout(timer);}
}
async function check(name,fn){
 const started=Date.now();
 try{const detail=await fn();return {name,status:"pass",detail,duration_ms:Date.now()-started};}
 catch(error){return {name,status:"fail",detail:String(error?.message||"Service check failed").slice(0,180),duration_ms:Date.now()-started};}
}
export async function onRequestPost({request,env}){
 const base=trim(env.SUPABASE_URL);
 if(!base||!env.SUPABASE_ANON_KEY)return json({error:"Account authentication is not configured."},503);
 const authorization=request.headers.get("authorization")||"";
 if(!(authorization.toLowerCase().startsWith("bearer ")&&authorization.slice(7).trim()))return json({error:"Sign in is required."},401);
 let userResponse;
 try{userResponse=await timedFetch(base+"/auth/v1/user",{headers:{apikey:env.SUPABASE_ANON_KEY,authorization}});}
 catch{return json({error:"Could not reach the account service."},502);}
 if(!userResponse.ok)return json({error:"Your sign-in session has expired. Sign in again."},401);
 const user=await userResponse.json().catch(()=>null);
 if(!user?.id)return json({error:"Your account could not be verified."},401);
 const results=await Promise.all([
  check("Database",async()=>{
   const response=await timedFetch(base+"/rest/v1/tasks?select=id&limit=1",{headers:{apikey:env.SUPABASE_ANON_KEY,authorization}});
   if(!response.ok)throw Error("Workspace database request returned HTTP "+response.status);
   return "Signed-in account can read its workspace data.";
  }),
  check("Gemini AI",async()=>{
   if(!env.GEMINI_API_KEY)throw Error("Gemini API key is not configured.");
   const response=await timedFetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key="+encodeURIComponent(env.GEMINI_API_KEY),{
    method:"POST",headers:{"content-type":"application/json"},
    body:JSON.stringify({contents:[{role:"user",parts:[{text:"Reply with exactly: OK"}]}],generationConfig:{temperature:0,maxOutputTokens:8}})
   });
   const data=await response.json().catch(()=>({}));
   const answer=(data.candidates?.[0]?.content?.parts||[]).map(part=>part.text||"").join("").trim();
   if(!response.ok||!answer)throw Error("AI provider returned HTTP "+response.status+(data.error?.message?": "+String(data.error.message).slice(0,100):""));
   return "AI model returned a response.";
  }),
  check("Telegram bot",async()=>{
   if(!env.TELEGRAM_BOT_TOKEN)throw Error("Telegram bot token is not configured.");
   const response=await timedFetch("https://api.telegram.org/bot"+env.TELEGRAM_BOT_TOKEN+"/getMe");
   const data=await response.json().catch(()=>({}));
   if(!response.ok||!data.ok)throw Error("Telegram rejected the bot status request.");
   return "Bot API responded for @"+String(data.result?.username||"configured bot")+".";
  }),
  check("Telegram webhook",async()=>{
   if(!env.TELEGRAM_BOT_TOKEN)throw Error("Telegram bot token is not configured.");
   const response=await timedFetch("https://api.telegram.org/bot"+env.TELEGRAM_BOT_TOKEN+"/getWebhookInfo");
   const data=await response.json().catch(()=>({}));
   if(!response.ok||!data.ok)throw Error("Telegram webhook status is unavailable.");
   const expected=new URL(request.url).origin+"/api/telegram/webhook";
   if(data.result?.url!==expected)throw Error(data.result?.url?"Webhook URL does not match the current production endpoint.":"No Telegram webhook is registered.");
   if(data.result?.last_error_message)throw Error("Telegram reports a delivery issue: "+String(data.result.last_error_message).slice(0,110));
   return "Production webhook is registered; "+Number(data.result?.pending_update_count||0)+" pending update(s).";
  }),
  check("Telegram owner chat",async()=>{
   if(!env.TELEGRAM_OWNER_CHAT_ID)throw Error("Owner chat ID is not configured.");
   return "Private notification destination is configured; its ID is hidden.";
  })
 ]);
 const passed=results.filter(item=>item.status==="pass").length;
 return json({ok:passed===results.length,checked_at:new Date().toISOString(),results,summary:passed+" of "+results.length+" live checks passed.",note:"Read-only diagnostics. No Telegram message was sent and no social account was changed."});
}
