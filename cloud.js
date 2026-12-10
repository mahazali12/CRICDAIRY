const Cloud = (() => {
 const SESSION_KEY='cricdairy_auth_session_v1';
 let config=null;
 function configure(raw=window.CRICDAIRY_CONFIG||{}){
  const url=String(raw.supabaseUrl||'').trim().replace(/\/+$/,'');
  const key=String(raw.supabaseAnonKey||'').trim();
  if(!url&&!key){config=null;return false}
  if(!url||!key)throw new Error('Both Supabase Project URL and public anon/publishable key are required.');
  const parsed=new URL(url);
  if(parsed.protocol!=='https:'&&!(parsed.protocol==='http:'&&['localhost','127.0.0.1'].includes(parsed.hostname)))throw new Error('Supabase must use HTTPS.');
  config={url,key};return true;
 }
 function configured(){return !!config}
 function session(){try{return JSON.parse(localStorage.getItem(SESSION_KEY))}catch(error){return null}}
 function saveSession(value){if(value)localStorage.setItem(SESSION_KEY,JSON.stringify(value));else localStorage.removeItem(SESSION_KEY)}
 async function request(path,{method='GET',body,token,auth=false}={}){
  if(!config)throw new Error('Cloud accounts are not configured. Add the Supabase URL and public key to config.js.');
  const headers={'apikey':config.key,'Accept':'application/json'};
  if(body!==undefined)headers['Content-Type']='application/json';
  if(token)headers.Authorization='Bearer '+token;
  const response=await fetch(config.url+(auth?'/auth/v1':'/rest/v1')+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
  const text=await response.text();let data=null;
  if(text){try{data=JSON.parse(text)}catch(error){data=text}}
  if(!response.ok){const message=data&&(data.msg||data.message||data.error_description||data.hint);const err=new Error(message||`Cloud request failed (${response.status}).`);err.status=response.status;throw err}
  return data;
 }
 function sessionFrom(data){if(!data||!data.access_token||!data.refresh_token||!data.user||!data.user.id)throw new Error('Supabase returned an incomplete sign-in session.');const value={access_token:data.access_token,refresh_token:data.refresh_token,expires_at:Math.floor(Date.now()/1000)+(data.expires_in||3600),user:data.user};saveSession(value);return value}
 async function currentUser(token){return request('/user',{token,auth:true})}
 async function refresh(value){const data=await request('/token?grant_type=refresh_token',{method:'POST',body:{refresh_token:value.refresh_token},auth:true});return sessionFrom(data)}
 async function validSession(value){if(value.expires_at<=Math.floor(Date.now()/1000)+60){const updated=await refresh(value);Object.assign(value,updated)}return value}
 function isPhone(value){return /^\+?[0-9\s().-]{8,}$/.test(value)}
 async function usernameSignIn(username,password){
  if(!config)throw new Error('Cloud accounts are not configured. Add the Supabase URL and public anon key to config.js.');
  const response=await fetch(config.url+'/functions/v1/username-sign-in',{method:'POST',headers:{apikey:config.key,'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify({username,password})});
  const text=await response.text();let data=null;
  if(text){try{data=JSON.parse(text)}catch(error){data={message:text}}}
  if(!response.ok)throw new Error(data&&(data.message||data.error_description)||'Username or password is incorrect.');
  return sessionFrom(data);
 }
 async function restoreSession(){
  const fragment=new URLSearchParams(location.hash.slice(1));
  if(fragment.has('access_token')&&fragment.has('refresh_token')){
   const recovered={access_token:fragment.get('access_token'),refresh_token:fragment.get('refresh_token'),expires_in:Number(fragment.get('expires_in'))||3600};
   history.replaceState(null,'',location.pathname+location.search);
   const user=await currentUser(recovered.access_token);
   return sessionFrom({...recovered,user});
  }
  let value=session();if(!value)return null;
  try{
   if(value.expires_at<=Math.floor(Date.now()/1000)+60)value=await refresh(value);
   value.user=await currentUser(value.access_token);value.offline=false;saveSession(value);return value;
  }catch(err){
   if(!err.status){value.offline=true;return value}
   if(err.status===401){saveSession(null);return null}
   throw err;
  }
 }
 async function signIn(identifier,password){
  const value=String(identifier||'').trim();
  if(value.includes('@'))return sessionFrom(await request('/token?grant_type=password',{method:'POST',body:{email:value,password},auth:true}));
  if(value.startsWith('+')&&isPhone(value))return sessionFrom(await request('/token?grant_type=password',{method:'POST',body:{phone:value.replace(/[\s().-]/g,''),password},auth:true}));
  return usernameSignIn(value,password);
 }
 async function signUp(contact,password,username){
  const value=String(contact||'').trim(),phone=isPhone(value),contactValue=phone?value.replace(/[\s().-]/g,''):value;
  const body={password,data:{username},...(phone?{phone:contactValue,channel:'sms'}:{email:contactValue})};
  const redirect=phone?'':'?redirect_to='+encodeURIComponent(location.origin+location.pathname);
  const data=await request('/signup'+redirect,{method:'POST',body,auth:true});
  return data&&data.access_token?{session:sessionFrom(data),confirmationRequired:false,phone}:{session:null,confirmationRequired:true,phone,contact:contactValue};
 }
 async function verifyPhoneOtp(phone,token){
  const value=await request('/verify',{method:'POST',body:{phone:String(phone).replace(/[\s().-]/g,''),token:String(token).trim(),type:'sms'},auth:true});
  return sessionFrom(value);
 }
 async function getAccount(value){
  await validSession(value);
  const rows=await request('/cricdairy_accounts?select=username,single_team&user_id=eq.'+encodeURIComponent(value.user.id)+'&limit=1',{token:value.access_token});
  if(!Array.isArray(rows))throw new Error('Unexpected account settings response.');
  const account=rows.length?{username:rows[0].username||'',single_team:rows[0].single_team===true}:{username:'',single_team:false};
  value.account=account;saveSession(value);return account;
 }
 async function setUsername(value,username){
  await validSession(value);
  const result=await request('/rpc/set_cricdairy_username',{method:'POST',token:value.access_token,body:{p_username:String(username).trim().toLowerCase()}});
  if(typeof result!=='string')throw new Error('The account username was not saved.');
  value.account={...(value.account||{}),username:result};saveSession(value);return result;
 }
 async function signOut(value){try{if(value&&value.access_token)await request('/logout',{method:'POST',token:value.access_token,auth:true})}finally{saveSession(null)}}
 async function getData(value){
  await validSession(value);
  const userId=encodeURIComponent(value.user.id);
  const rows=await request('/cricdairy_user_data?select=payload,updated_at&user_id=eq.'+userId+'&limit=1',{token:value.access_token});
  if(!Array.isArray(rows))throw new Error('Unexpected cloud backup response.');
  return rows.length?rows[0]:null;
 }
 async function saveData(value,payload,expectedUpdatedAt=null){
  await validSession(value);
  const safe=JSON.parse(JSON.stringify(payload));
  safe.settings=safe.settings||{};delete safe.settings.password;delete safe.settings.login;
  const result=await request('/rpc/save_cricdairy_backup',{method:'POST',token:value.access_token,body:{p_payload:safe,p_expected_updated_at:expectedUpdatedAt||null}});
  const updatedAt=Array.isArray(result)&&result[0]?result[0].updated_at:result;
  if(typeof updatedAt!=='string')throw new Error('Cloud sync did not return a backup timestamp.');
  return updatedAt;
 }
 return {configure,configured,session,restoreSession,signIn,signUp,verifyPhoneOtp,getAccount,setUsername,signOut,getData,saveData};
})();
