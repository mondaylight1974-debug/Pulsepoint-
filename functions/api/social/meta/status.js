const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});
export async function onRequestGet({env}) {
 if(!env.SUPABASE_URL||!env.SUPABASE_SERVICE_ROLE_KEY)return json({connected:false,error:"Connection storage is not configured."},503);
 const base=env.SUPABASE_URL.replace(/\/+$/,"");
 const r=await fetch(base+"/rest/v1/meta_page_connections?connection_key=eq.smartwebdev&select=page_name,page_id,connected_at,instagram_account_id,instagram_username&limit=1",{headers:{apikey:env.SUPABASE_SERVICE_ROLE_KEY,authorization:"Bearer "+env.SUPABASE_SERVICE_ROLE_KEY},cache:"no-store"});
 if(!r.ok)return json({connected:false,error:"Could not read connection status."},503);
 const rows=await r.json();const row=rows[0];
 return json(row?{connected:true,pageName:row.page_name,connectedAt:row.connected_at,instagramConnected:!!row.instagram_account_id,instagramUsername:row.instagram_username||null}:{connected:false,instagramConnected:false});
}
