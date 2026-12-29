import {finishOAuth} from "../../../_lib/social-oauth.js";
export async function onRequestGet({request,env}){return finishOAuth(request,env,"youtube");}
