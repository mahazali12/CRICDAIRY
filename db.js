/* CRICDAIRY local persistence: IndexedDB with localStorage fallback */
const Store = (() => {
 const KEY='cricdairy_data_v1'; let db;
 const defaults=()=>({teams:[],players:[],matches:[],tournaments:[],settings:{lang:'en',scoringLayout:'normal',commentary:true,commentaryLang:'ur',fourEffect:true,sixEffect:true,wicketEffect:true}});
 function normalize(data){if(!data||typeof data!=='object'||Array.isArray(data)||!Array.isArray(data.teams)||!Array.isArray(data.matches))throw new Error('Invalid backup data');for(const key of ['players','tournaments'])if(data[key]!==undefined&&!Array.isArray(data[key]))throw new Error('Invalid backup data');if(data.settings!==undefined&&(!data.settings||typeof data.settings!=='object'||Array.isArray(data.settings)))throw new Error('Invalid backup data');const base=defaults();return {...base,...data,players:data.players||[],tournaments:data.tournaments||[],settings:{...base.settings,...data.settings}}}
 function scopedKey(scope){return scope==='local'?KEY:`${KEY}:${scope}`}
 async function load(scope='local'){const key=scope==='local'?'state':`state:${scope}`;if(db){try{const v=await new Promise((res,rej)=>{const r=db.transaction('app').objectStore('app').get(key);r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)});if(v)return normalize(v);}catch(e){}}try{const stored=JSON.parse(localStorage.getItem(scopedKey(scope)));return stored?normalize(stored):defaults()}catch(e){return defaults()}}
 async function init(scope='local'){try{db=await new Promise((res,rej)=>{const r=indexedDB.open('CRICDAIRY_DB',2);r.onupgradeneeded=()=>{if(!r.result.objectStoreNames.contains('app'))r.result.createObjectStore('app');if(!r.result.objectStoreNames.contains('accounts'))r.result.createObjectStore('accounts',{keyPath:'id'});if(!r.result.objectStoreNames.contains('sessions'))r.result.createObjectStore('sessions',{keyPath:'id'})};r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)});}catch(e){db=null;}return load(scope);}
 async function save(data,scope='local'){const key=scope==='local'?'state':`state:${scope}`;if(db){try{await new Promise((res,rej)=>{const tx=db.transaction('app','readwrite');tx.objectStore('app').put(data,key);tx.oncomplete=()=>res();tx.onerror=()=>rej(tx.error||new Error('IndexedDB save failed'));tx.onabort=()=>rej(tx.error||new Error('IndexedDB save was aborted'))});return}catch(e){localStorage.setItem(scopedKey(scope),JSON.stringify(data));return}}localStorage.setItem(scopedKey(scope),JSON.stringify(data))}
 return {init,load,save,defaults,normalize};
})();

const LocalAuth = (() => {
 const SESSION_KEY='cricdairy_local_session_v1';
 let db;
 async function open(){
  if(db)return db;
  db=await new Promise((res,rej)=>{
   const r=indexedDB.open('CRICDAIRY_DB',2);
   r.onupgradeneeded=()=>{if(!r.result.objectStoreNames.contains('app'))r.result.createObjectStore('app');if(!r.result.objectStoreNames.contains('accounts'))r.result.createObjectStore('accounts',{keyPath:'id'});if(!r.result.objectStoreNames.contains('sessions'))r.result.createObjectStore('sessions',{keyPath:'id'})};
   r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error);
  });
  return db;
 }
 function bytes(size){return crypto.getRandomValues(new Uint8Array(size))}
 function toBase64(bytes){let text='';bytes.forEach(b=>text+=String.fromCharCode(b));return btoa(text)}
 function fromBase64(value){return Uint8Array.from(atob(value),c=>c.charCodeAt(0))}
 async function derive(password,salt){
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveBits']);
  const bits=await crypto.subtle.deriveBits({name:'PBKDF2',salt,iterations:150000,hash:'SHA-256'},key,256);
  return toBase64(new Uint8Array(bits));
 }
 async function put(store,value){
  const database=await open();
  return new Promise((res,rej)=>{const tx=database.transaction(store,'readwrite');tx.objectStore(store).put(value);tx.oncomplete=()=>res(value);tx.onerror=()=>rej(tx.error);tx.onabort=()=>rej(tx.error||new Error('Local account save failed'))});
 }
 async function get(store,key){
  const database=await open();
  return new Promise((res,rej)=>{const r=database.transaction(store).objectStore(store).get(key);r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)});
 }
 async function getAll(store){
  const database=await open();
  return new Promise((res,rej)=>{const r=database.transaction(store).objectStore(store).getAll();r.onsuccess=()=>res(r.result||[]);r.onerror=()=>rej(r.error)});
 }
 async function createAccount(displayName,username,password,recoveryAnswer){
  if(!displayName.trim())throw new Error('Enter a display name');
  if(!/^[a-z0-9_]{3,32}$/i.test(username.trim()))throw new Error('Username must be 3–32 letters, numbers or underscores');
  if(password.length<8)throw new Error('Password must contain at least 8 characters');
  if(!recoveryAnswer.trim())throw new Error('Enter a recovery answer');
  const normalized=username.trim().toLowerCase();
  const accounts=await getAll('accounts');
  if(accounts.some(account=>account.username===normalized))throw new Error('That username is already in use on this device');
  const passwordSalt=toBase64(bytes(16)),recoverySalt=toBase64(bytes(16));
  const account={id:uidLocal(),displayName:displayName.trim(),username:normalized,passwordHash:await derive(password,fromBase64(passwordSalt)),passwordSalt,recoveryHash:await derive(recoveryAnswer.trim().toLowerCase(),fromBase64(recoverySalt)),recoverySalt,photo:'',createdAt:Date.now()};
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
  if(await derive(password,fromBase64(account.passwordSalt))!==account.passwordHash)throw new Error('Incorrect password');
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
  if(await derive(recoveryAnswer.trim().toLowerCase(),fromBase64(account.recoverySalt))!==account.recoveryHash)throw new Error('Recovery answer is incorrect');
  account.passwordSalt=toBase64(bytes(16));account.passwordHash=await derive(newPassword,fromBase64(account.passwordSalt));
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
  await new Promise((res,rej)=>{const tx=database.transaction('sessions','readwrite');tx.objectStore('sessions').delete('current');tx.oncomplete=res;tx.onerror=()=>rej(tx.error)});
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
 function uidLocal(){return `acct_${Date.now().toString(36)}_${Math.random().toString(36).slice(2,9)}`}
 return {createAccount,login,resetPassword,restoreSession,logout,listProfiles,enterGuest,updateProfile,importProfiles};
})();
window.Store=Store;
window.LocalAuth=LocalAuth;