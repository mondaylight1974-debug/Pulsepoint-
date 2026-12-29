import {startOAuth} from "../../../_lib/social-oauth.js";
export async function onRequestPost({request,env}){return startOAuth(request,env,"youtube");}
