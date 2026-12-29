const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});
const ACTIONS=new Set(["check_messages","create_post","schedule_post","draft_reply","get_analytics","find_businesses","find_jobs","prepare_application"]);
const PLATFORMS=new Set(["facebook","threads","youtube","tiktok"]);
function cleanAction(value){
 if(!value||typeof value!=="object"||!ACTIONS.has(value.type))return null;
 const action={type:value.type,summary:String(value.summary||"").trim().slice(0,240)};
 if(["create_post","schedule_post"].includes(action.type)){
  const platforms=Array.isArray(value.platforms)?[...new Set(value.platforms.map(x=>String(x).toLowerCase()).filter(x=>PLATFORMS.has(x)))]:[];
  const content=String(value.content||"").trim().slice(0,5000);
  const mediaUrl=typeof value.media_url==="string"&&value.media_url.trim()?value.media_url.trim().slice(0,1000):null;
  const mediaType=value.media_type==="image"||value.media_type==="video"?value.media_type:null;
  const scheduledFor=typeof value.scheduled_for==="string"?value.scheduled_for:null;
  if(!platforms.length||!content)return null;
  if(mediaUrl){try{const media=new URL(mediaUrl);if(media.protocol!=="https:"||media.username||media.password||!mediaType)return null;}catch{return null;}}
  if(action.type==="schedule_post"&&(!scheduledFor||!Number.isFinite(Date.parse(scheduledFor))||Date.parse(scheduledFor)<Date.now()+60_000))return null;
  Object.assign(action,{platforms,content,media_url:mediaUrl,media_type:mediaType,scheduled_for:action.type==="schedule_post"?scheduledFor:null});
 } else if(action.type==="find_businesses"||action.type==="find_jobs"){
  action.query=String(value.query||"").trim().slice(0,600);
  action.location=String(value.location||"Worldwide").trim().slice(0,160);
  if(!action.query)return null;
 } else if(action.type==="draft_reply"){
  action.message=String(value.message||"").trim().slice(0,3000);
  action.reply=String(value.reply||"").trim().slice(0,3000);
  if(!action.message||!action.reply)return null;
 } else {
  action.platforms=Array.isArray(value.platforms)?[...new Set(value.platforms.map(x=>String(x).toLowerCase()).filter(x=>PLATFORMS.has(x)))]:[];
 }
 return action;
}
export async function onRequest({request,env}){
 if(request.method!=="POST")return json({error:"Method not allowed."},405);
 if(!env.SUPABASE_URL||!env.SUPABASE_ANON_KEY||!env.SUPABASE_SERVICE_ROLE_KEY)return json({error:"Assistant database is not configured."},503);
 if(!env.GEMINI_API_KEY)return json({error:"Gemini is not configured."},503);
 const authorization=request.headers.get("authorization")||"";
 if(!/^Bearer\s+\S+$/i.test(authorization))return json({error:"Please sign in."},401);
 let input;try{input=await request.json()}catch{return json({error:"Send valid JSON."},400)}
 const message=typeof input.message==="string"?input.message.trim():"";
 if(!message||message.length>6000)return json({error:"Enter a message between 1 and 6,000 characters."},400);
 const base=env.SUPABASE_URL.replace(/\/+$/,"");
 const verified=await fetch(base+"/auth/v1/user",{headers:{apikey:env.SUPABASE_ANON_KEY,authorization}});
 if(!verified.ok)return json({error:"Your sign-in session has expired."},401);
 const user=await verified.json();if(!user?.id)return json({error:"Account could not be verified."},401);
 const history=Array.isArray(input.history)?input.history.slice(-10).filter(x=>x&&["user","model"].includes(x.role)&&typeof x.text==="string").map(x=>({role:x.role,parts:[{text:x.text.slice(0,3000)}]})):[];
 const system=`You are Mr Light X, a personal AI assistant operating through a website and Telegram. Understand natural language even with typos, fast typing, grammar errors, Nigerian English and mixed language. Infer likely intent from meaning and conversation, not hard-coded keywords. Ask one short clarification only if a required detail is genuinely missing or the action could be misinterpreted. Be concise and match the user's language.
Return ONLY valid JSON matching this shape: {"answer":"short natural-language response","actions":[{"type":"one supported action","summary":"short explanation","platforms":["facebook"],"content":"post text","media_url":null,"media_type":null,"scheduled_for":null,"query":"research query","location":"Worldwide","message":"original message","reply":"draft reply"}]}.
Supported action types: check_messages, create_post, schedule_post, draft_reply, get_analytics, find_businesses, find_jobs, prepare_application.
Create actions only when the user actually requests the action. For publishing, scheduling, sending replies, applying for jobs or other external changes, create a proposed action only; NEVER execute it. Every proposed action requires user approval. For create_post and schedule_post include exact platforms, content, optional media_url, media_type set to image or video when media_url is present, and an ISO-8601 scheduled_for for scheduled posts. Never invent a platform connection; select only platforms the user names or clearly requests. If the user says all connected platforms, use all connected platform choices only after backend connection discovery; if that list is not supplied, ask or return no action. For find_businesses and find_jobs include a clear query and location, defaulting to Worldwide only when user requests worldwide. Never claim research has happened unless a connected search integration actually ran. For check_messages and get_analytics, request the relevant platform list. Do not output markdown fences or properties outside the JSON object.`;
 let ai;try{ai=await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key="+encodeURIComponent(env.GEMINI_API_KEY),{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({systemInstruction:{parts:[{text:system}]},contents:[...history,{role:"user",parts:[{text:message}]}],generationConfig:{temperature:0.2,maxOutputTokens:1800,responseMimeType:"application/json"}})});}catch{return json({error:"Gemini could not be reached."},502)}
 const data=await ai.json().catch(()=>({}));if(!ai.ok)return json({error:ai.status===429?"Gemini quota or rate limit reached. Try again shortly.":"Gemini request failed."},502);
 const raw=(data.candidates?.[0]?.content?.parts||[]).map(p=>p.text||"").join("").trim();
 let parsed;try{parsed=JSON.parse(raw)}catch{return json({error:"Gemini returned an invalid action response. Please try again."},502)}
 const answer=String(parsed.answer||"I understood your request.").slice(0,3000);
 const actions=Array.isArray(parsed.actions)?parsed.actions.map(cleanAction).filter(Boolean).slice(0,5):[];
 const saved=[];
 for(const action of actions){
  const r=await fetch(base+"/rest/v1/assistant_action_requests",{method:"POST",headers:{apikey:env.SUPABASE_SERVICE_ROLE_KEY,authorization:"Bearer "+env.SUPABASE_SERVICE_ROLE_KEY,"content-type":"application/json",Prefer:"return=representation"},body:JSON.stringify({user_id:user.id,action_type:action.type,payload:action,status:"awaiting_approval"})});
  const rows=await r.json().catch(()=>[]);
  if(r.ok&&rows[0])saved.push({id:rows[0].id,type:action.type,summary:action.summary||action.type,payload:action,status:"awaiting_approval"});
  else console.error("Could not save assistant action",r.status);
 }
 return json({answer,actions:saved,requires_approval:saved.length>0,notice:saved.length?"Nothing has been sent or published. Review and approve each proposed action.":null});
}
