const form=document.querySelector("#auth-form");
const email=document.querySelector("#auth-email");
const password=document.querySelector("#auth-password");
const submit=document.querySelector("#auth-submit");
const feedback=document.querySelector("#auth-feedback");

if(!form||!email||!password||!submit||!feedback){
  console.error("Mr Light X auth form elements are missing.");
}else{
  form.hidden=false;
  form.style.setProperty("display","block","important");
  form.style.setProperty("visibility","visible","important");
  form.style.setProperty("opacity","1","important");
  for(const el of form.querySelectorAll("label,input,button")){
    el.style.setProperty("display",el.tagName==="BUTTON"?"flex":"block","important");
    el.style.setProperty("visibility","visible","important");
  }
  let client=null;
  let busy=false;
  const isSignup=form.dataset.mode==="signup";
  function showMessage(text,isError=false){
    feedback.textContent=text;
    feedback.style.color=isError?"#ff9b9b":"#80e0b5";
  }
  async function initialise(){
    try{
      const response=await fetch("/api/config",{cache:"no-store"});
      const config=await response.json();
      if(!response.ok)throw new Error(config.error||"Account service is unavailable.");
      if(!config.supabaseUrl||!config.supabaseKey)throw new Error("Account service configuration is incomplete.");
      const {createClient}=await import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.1/+esm");
      client=createClient(config.supabaseUrl,config.supabaseKey,{
        auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}
      });
      const {data,error}=await client.auth.getSession();
      if(error)throw error;
      submit.disabled=false;
      showMessage(data.session?"An account session already exists on this device. You can still sign in with another account.":"Ready. Enter your account details.");
    }catch(error){
      submit.disabled=true;
      showMessage(error.message||"Could not connect to the account service.",true);
      console.error("Mr Light X authentication initialisation failed:",error);
    }
  }
  form.addEventListener("submit",async event=>{
    event.preventDefault();
    if(busy)return;
    if(!client){showMessage("The account service is still connecting. Please wait a moment and try again.",true);return;}
    if(!email.value.trim()||!password.value){showMessage("Enter your email address and password.",true);return;}
    if(password.value.length<8){showMessage("Your password must contain at least 8 characters.",true);return;}
    busy=true;
    submit.disabled=true;
    submit.textContent=isSignup?"Creating account…":"Signing in…";
    showMessage(isSignup?"Creating your account…":"Checking your sign-in details…");
    try{
      const credentials={email:email.value.trim(),password:password.value};
      const result=isSignup
        ?await client.auth.signUp(credentials)
        :await client.auth.signInWithPassword(credentials);
      if(result.error)throw result.error;
      if(isSignup&&!result.data.session){
        showMessage("Your account was created, but email confirmation is required. Check your inbox, confirm your email, then sign in.",true);
        return;
      }
      if(!result.data.session)throw new Error("Authentication did not create a session. Please try again.");
      showMessage(isSignup?"Account created. Opening your workspace…":"Signed in. Opening your workspace…");
      location.assign("/dashboard.html");
    }catch(error){
      showMessage(error.message||"Authentication failed. Check your details and try again.",true);
    }finally{
      busy=false;
      submit.disabled=false;
      submit.textContent=isSignup?"Create account →":"Sign in →";
    }
  });
  initialise();
}
