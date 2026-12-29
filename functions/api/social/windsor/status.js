const json=(data,status=200)=>Response.json(data,{status,headers:{"cache-control":"no-store"}});
const PAGE_ACCOUNT_ID="1314292138434129";
export async function onRequestGet({env}){
 if(!env.WINDSOR_API_KEY)return json({configured:false,connected:false,pageName:"SmartWebDev",message:"Add WINDSOR_API_KEY as a Cloudflare Pages Production secret."});
 try{
  const url=new URL("https://onboard.windsor.ai/api/common/ds-accounts");
  url.searchParams.set("datasource","facebook_organic");
  url.searchParams.set("api_key",env.WINDSOR_API_KEY);
  const response=await fetch(url.toString(),{cache:"no-store"});
  const data=await response.json().catch(()=>[]);
  if(!response.ok)return json({configured:true,connected:false,message:"Windsor.ai could not verify the connected Page."},502);
  const accounts=Array.isArray(data)?data:(Array.isArray(data.accounts)?data.accounts:[]);
  const wanted=String(env.WINDSOR_FACEBOOK_ACCOUNT_ID||PAGE_ACCOUNT_ID);
  const page=accounts.find(item=>String(item.account_id||item.id||"")===wanted||String(item.account_name||item.name||"").trim().toLowerCase()==="smartwebdev");
  return json(page?{configured:true,connected:true,pageName:page.account_name||page.name||"SmartWebDev",accountId:String(page.account_id||page.id||wanted)}:{configured:true,connected:false,pageName:"SmartWebDev",message:"The SmartWebDev Page is not available to this Windsor.ai API key."});
 }catch(error){
  console.error("Windsor status check failed",String(error));
  return json({configured:true,connected:false,message:"Windsor.ai status could not be checked."},502);
 }
}
