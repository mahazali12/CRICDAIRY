/* CRICDAIRY permanent local persistence and local profiles */
const Store = (() => {
 const KEY='cricdairy_data_v1';
 let db;
 const defaults=()=>({
  teams:[],players:[],matches:[],tournaments:[],
  settings:{lang:'en',scoringLayout:'normal',commentary:true,commentaryLang:'ur',fourEffect:true,sixEffect:true,wicketEffect:true,screenLock:false}
 });
 function normalize(data){
  if(!data||typeof data!=='object'||Array.isArray(data)||!Array.isArray(data.teams)||!Array.isArray(data.matches))throw new Error('Invalid local data');
  for(const key of ['players','tournaments'])if(data[key]!==undefined&&!Array.isArray(data[key]))throw new Error('Invalid local data');
  if(data.settings!==undefined&&(!data.settings||typeof data.settings!=='object'||Array.isArray(data.settings)))throw new Error('Invalid local data');
  const base=defaults();
  return {...base,...data,players:data.players||[],tournaments:data.tournaments||[],settings:{...base.settings,...data.settings}};
 }
 function scopedKey(scope){return scope==='local'?KEY:`${KEY}:${scope}`}
 async function load(scope='local'){
  const key=scope==='local'?'state':`state:${scope}`;
  if(db){
   const value=await new Promise((resolve,reject)=>{
    const request=db.transaction('app').objectStore('app').get(key);
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error||new Error('IndexedDB read failed'));
   });
   if(value)return normalize(value);
  }
  try{
   const stored=JSON.parse(localStorage.getItem(scopedKey(scope)));
   return stored?normalize(stored):defaults();
  }catch(error){throw new Error('Could not read saved local data: '+error.message)}
 }
 async function init(scope='local'){
  try{
   db=await new Promise((resolve,reject)=>{
    const request=indexedDB.open('CRICDAIRY_DB',2);
    request.onupgradeneeded=()=>{
     if(!request.result.objectStoreNames.contains('app'))request.result.createObjectStore('app');
     if(!request.result.objectStoreNames.contains('accounts'))request.result.createObjectStore('accounts',{keyPath:'id'});
     if(!request.result.objectStoreNames.contains('sessions'))request.result.createObjectStore('sessions',{keyPath:'id'});
    };
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error||new Error('IndexedDB could not be opened'));
    request.onblocked=()=>reject(new Error('IndexedDB upgrade is blocked by another open tab'));
   });
  }catch(error){db=null}
  return load(scope);
 }
 async function save(data,scope='local'){
  if(!db)throw new Error('IndexedDB is unavailable; the change was not saved');
  const key=scope==='local'?'state':`state:${scope}`;
  await new Promise((resolve,reject)=>{
   const tx=db.transaction('app','readwrite');
   tx.objectStore('app').put(data,key);
   tx.oncomplete=()=>resolve();
   tx.onerror=()=>reject(tx.error||new Error('IndexedDB save failed'));
   tx.onabort=()=>reject(tx.error||new Error('IndexedDB save was aborted'));
  });
 }
 return {init,load,save,defaults,normalize};
})();

const LocalAuth = (() => {
 const SESSION_KEY='cricdairy_local_session_v1';
 let db;
 async function open(){
  if(db)return db;
  db=await new Promise((resolve,reject)=>{
   const request=indexedDB.open('CRICDAIRY_DB',2);
   request.onupgradeneeded=()=>{
    if(!request.result.objectStoreNames.contains('app'))request.result.createObjectStore('app');
    if(!request.result.objectStoreNames.contains('accounts'))request.result.createObjectStore('accounts',{keyPath:'id'});
    if(!request.result.objectStoreNames.contains('sessions'))request.result.createObjectStore('sessions',{keyPath:'id'});
   };
   request.onsuccess=()=>resolve(request.result);
   request.onerror=()=>reject(request.error||new Error('Local account database could not be opened'));
  });
  return db;
 }
 function randomBytes(size){return crypto.getRandomValues(new Uint8Array(size))}
 function bytesToBase64(bytes){let text='';bytes.forEach(byte=>text+=String.fromCharCode(byte));return btoa(text)}
 function base64ToBytes(value){return Uint8Array.from(atob(value),character=>character.charCodeAt(0))}
 async function derive(value,salt){
  if(!crypto?.subtle)throw new Error('Secure local password hashing is unavailable. Use HTTPS or localhost.');
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(value),'PBKDF2',false,['deriveBits']);
  const bits=await crypto.subtle.deriveBits({name:'PBKDF2',salt,iterations:150000,hash:'SHA-256'},key,256);
  return bytesToBase64(new Uint8Array(bits));
 }
 async function put(store,value){
  const database=await open();
  return new Promise((resolve,reject)=>{
   const tx=database.transaction(store,'readwrite');
   tx.objectStore(store).put(value);
   tx.oncomplete=()=>resolve(value);
   tx.onerror=()=>reject(tx.error||new Error('Local account save failed'));
   tx.onabort=()=>reject(tx.error||new Error('Local account save was aborted'));
  });
 }
 async function get(store,key){
  const database=await open();
  return new Promise((resolve,reject)=>{
   const request=database.transaction(store).objectStore(store).get(key);
   request.onsuccess=()=>resolve(request.result);
   request.onerror=()=>reject(request.error||new Error('Local account read failed'));
  });
 }
 async function getAll(store){
  const database=await open();
  return new Promise((resolve,reject)=>{
   const request=database.transaction(store).objectStore(store).getAll();
   request.onsuccess=()=>resolve(request.result||[]);
   request.onerror=()=>reject(request.error||new Error('Local profiles could not be read'));
  });
 }
 async function createAccount(displayName,username,password,recoveryAnswer){
  if(!displayName.trim())throw new Error('Enter a display name');
  if(!/^[a-z0-9_]{3,32}$/i.test(username.trim()))throw new Error('Username must be 3–32 letters, numbers or underscores');
  if(password.length<8)throw new Error('Password must contain at least 8 characters');
  if(!recoveryAnswer.trim())throw new Error('Enter a recovery answer');
  const normalized=username.trim().toLowerCase();
  const accounts=await getAll('accounts');
  if(accounts.some(account=>account.username===normalized))throw new Error('That username is already in use on this device');
  const passwordSalt=bytesToBase64(randomBytes(16)),recoverySalt=bytesToBase64(randomBytes(16));
  const account={id:`acct_${Date.now().toString(36)}_${Math.random().toString(36).slice(2,9)}`,displayName:displayName.trim(),username:normalized,passwordHash:await derive(password,base64ToBytes(passwordSalt)),passwordSalt,recoveryHash:await derive(recoveryAnswer.trim().toLowerCase(),base64ToBytes(recoverySalt)),recoverySalt,photo:'',createdAt:Date.now()};
  await put('accounts',account);
  await put('sessions',{id:'current',accountId:account.id,guest:false,createdAt:Date.now()});
  localStorage.setItem(SESSION_KEY,account.id);
  return account;
 }
 async function login(username,password){
  const normalized=username.trim().toLowerCase();
  const accounts=await getAll('accounts');
  const account=accounts.find(item=>item.username===normalized);
  if(!account)throw new Error('Account not found');
  if(await derive(password,base64ToBytes(account.passwordSalt))!==account.passwordHash)throw new Error('Incorrect password');
  await put('sessions',{id:'current',accountId:account.id,guest:false,createdAt:Date.now()});
  localStorage.setItem(SESSION_KEY,account.id);
  return account;
 }
 async function resetPassword(username,recoveryAnswer,newPassword){
  if(newPassword.length<8)throw new Error('New password must contain at least 8 characters');
  const normalized=username.trim().toLowerCase();
  const accounts=await getAll('accounts');
  const account=accounts.find(item=>item.username===normalized);
  if(!account)throw new Error('Account not found');
  if(await derive(recoveryAnswer.trim().toLowerCase(),base64ToBytes(account.recoverySalt))!==account.recoveryHash)throw new Error('Recovery answer is incorrect');
  account.passwordSalt=bytesToBase64(randomBytes(16));
  account.passwordHash=await derive(newPassword,base64ToBytes(account.passwordSalt));
  await put('accounts',account);
  return account;
 }
 async function restoreSession(){
  const accountId=localStorage.getItem(SESSION_KEY);
  if(!accountId)return null;
  const session=await get('sessions','current');
  if(!session||session.accountId!==accountId)return null;
  return get('accounts',accountId);
 }
 async function logout(){
  localStorage.removeItem(SESSION_KEY);
  const database=await open();
  await new Promise((resolve,reject)=>{
   const tx=database.transaction('sessions','readwrite');
   tx.objectStore('sessions').delete('current');
   tx.oncomplete=()=>resolve();
   tx.onerror=()=>reject(tx.error||new Error('Logout failed'));
  });
 }
 async function listProfiles(){return getAll('accounts')}
 async function enterGuest(){await logout();localStorage.setItem('cricdairy_guest_v1','1')}
 async function updateProfile(accountId,changes){
  const account=await get('accounts',accountId);if(!account)throw new Error('Profile not found');
  const updated={...account,...changes};
  await put('accounts',updated);return updated;
 }
 async function importProfiles(accounts){
  if(!Array.isArray(accounts))throw new Error('Backup profile list is invalid');
  for(const account of accounts){
   if(!account?.id||!account?.username||!account?.passwordHash||!account?.passwordSalt||!account?.recoveryHash||!account?.recoverySalt)throw new Error('Backup contains an invalid local profile');
   await put('accounts',account);
  }
 }
 return {createAccount,login,resetPassword,restoreSession,logout,listProfiles,enterGuest,updateProfile,importProfiles};
})();

window.Store=Store;
window.LocalAuth=LocalAuth;
