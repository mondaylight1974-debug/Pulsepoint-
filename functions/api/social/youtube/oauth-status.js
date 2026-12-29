import {connectionStatus} from "../../../_lib/social-oauth.js";
export async function onRequestGet({request,env}){
 return connectionStatus(request,env,"youtube");
}
