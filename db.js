/* CRICDAIRY permanent local IndexedDB persistence */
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
window.Store=Store;
