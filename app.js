let state, currentId=null, undoStack=[], pendingExtra=null, cloudUser=null, cloudScope='local', cloudReady=false, cloudUpdatedAt=null, cloudDirty=false, cloudSyncTimer=null, cloudSyncInFlight=false, installPrompt=null, offlineBackupSession=false, phoneOtpContact='', localProfile=null, screenWakeLock=null, scoreImageBlob=null, scoreImageUrl=null, scoreImageFilename='scorecard.png';
let celebrationQueue=[],celebrationTimer=null;
const OFFLINE_BACKUP_SESSION_KEY='cricdairy_offline_account_v1';
const $=id=>document.getElementById(id), uid=()=>Math.random().toString(36).slice(2,10);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function toast(s){$('toast').textContent=s;$('toast').classList.add('show');setTimeout(()=>$('toast').classList.remove('show'),2300)}
function queueCelebration(type,title,detail,icon){
 celebrationQueue.push({type,title,detail,icon});
 if(!celebrationTimer)celebrationTimer=setTimeout(()=>{celebrationTimer=null;showNextCelebration()},0);
}
function showNextCelebration(){
 if(celebrationTimer)return;
 if(document.querySelector('dialog[open]'))return;
 const item=celebrationQueue.shift(),banner=$('celebrationBanner');
 if(!item){banner.classList.add('hidden');return}
 banner.className=`celebration-banner celebration-${item.type}`;
 banner.innerHTML=`<span class="celebration-icon">${esc(item.icon)}</span><div><small>CRICDAIRY MOMENT</small><strong>${esc(item.title)}</strong><p>${esc(item.detail)}</p></div><span class="celebration-spark">✦</span>`;
 celebrationTimer=setTimeout(()=>{banner.classList.add('hidden');celebrationTimer=null;showNextCelebration()},2800);
}
function readOfflineBackupSession(){try{return JSON.parse(localStorage.getItem(OFFLINE_BACKUP_SESSION_KEY)||'null')}catch(error){return null}}
function save(){Store.save(state,cloudScope).catch(error=>toast(`Offline save failed: ${error.message}`));renderAll();if(cloudUser&&cloudReady){cloudDirty=true;queueCloudSync()}}
function updateOfflineTag(){
 const online=navigator.onLine,controlled='serviceWorker'in navigator&&!!navigator.serviceWorker.controller;
 if($('offlineTag'))$('offlineTag').textContent=online?(controlled?'● OFFLINE READY':'◷ PREPARING OFFLINE'):'● OFFLINE MODE';
}
async function requestPersistentStorage(){
 const status=$('localDataPersistence');
 if(!status)return;
 if(!navigator.storage||typeof navigator.storage.persisted!=='function'||typeof navigator.storage.persist!=='function'){
  status.textContent='This browser cannot request persistent local storage. Guest data may be removed by browser storage cleanup.';
  return;
 }
 try{
  if(await navigator.storage.persisted()){status.textContent='This browser has granted persistent local storage for this app.';return}
  const granted=await navigator.storage.persist();
  status.textContent=granted?'This browser has granted persistent local storage for this app.':'The browser did not grant persistent storage. Guest data may be removed by browser cleanup or uninstall.';
 }catch(error){status.textContent='Could not confirm local storage persistence: '+error.message}
}
function hideSplash(){const splash=$('splashScreen');if(!splash)return;splash.classList.add('splash-hidden');setTimeout(()=>splash.remove(),500)}
function page(p){document.querySelectorAll('.page').forEach(x=>x.classList.toggle('active',x.id===p));document.querySelectorAll('.nav,.bottom-nav-item').forEach(x=>x.classList.toggle('active',x.dataset.page===p));if(p==='scorer'&&currentId){state.settings.lastActiveMatchId=currentId;Store.save(state,cloudScope).catch(error=>toast(`Offline save failed: ${error.message}`));requestScreenLock()}if(p==='scorer')renderScorer();if(p==='teamplayerhistory')showCareerHistory('team')}
function activeMatch(){return state.matches.find(m=>m.id===currentId)}
function matchFormatLabel(m){const format=m.format||'Match';return m.overs&&!/overs/i.test(format)?`${format} · ${m.overs} overs`:format}
function resumeCurrentMatch(){
 const liveMatches=state.matches.filter(item=>item.status==='live'||item.status==='paused'),match=liveMatches.find(item=>item.id===state.settings.lastActiveMatchId)||liveMatches.sort((a,b)=>(b.created||0)-(a.created||0))[0];
 if(!match)return;
 if(match.status==='paused')match.status='live';
 currentId=match.id;page('scorer');
 if(!match.inningsBreak&&match.pendingSelections?.length)openNextPendingSelection();
 else if(!match.inningsBreak&&(!match.striker||!match.non||!match.bowler))openStartingPlayersDialog();
}
function team(id){return state.teams.find(t=>t.id===id)}
function playersFor(teamId){return state.players.filter(p=>p.teamId===teamId)}
function isSingleTeamAccount(){return cloudUser?.account?.single_team===true}
function managedTeamCount(){return state.teams.filter(t=>t.managed!==false).length}
function addTeam(name,managed=true){if(!name.trim())return false;if(managed&&isSingleTeamAccount()&&managedTeamCount()>=1){toast('This account can manage one team. Add an opponent from match setup.');return false}state.teams.push({id:uid(),name:name.trim(),managed});save();updateAccountUI();return true}
function hasLocalData(data){return !!(data&&(data.teams?.length||data.players?.length||data.matches?.length||data.tournaments?.length))}
function normalizeTeamOwnership(data,singleTeam){
 if(!singleTeam||managedTeamCountFor(data)<=1)return data;
 const managed=(data.teams.find(item=>item.managed!==false)||data.teams[0])?.id;
 return {...data,teams:data.teams.map(item=>({...item,managed:item.id===managed}))};
}
function defaultProfileName(){const email=cloudUser?.user?.email;return cloudUser?.account?.username||cloudUser?.user?.user_metadata?.username||email?.split('@')[0]?.trim()||'My Profile'}
function normalizeState(data){const value=Store.normalize(data||Store.defaults());if(!value.settings.profileName||value.settings.profileName==='Admin')value.settings.profileName=defaultProfileName();if(!value.settings.profilePhoto||value.settings.profilePhoto==='./assets/admin-profile.jpg')value.settings.profilePhoto='';delete value.settings.login;delete value.settings.password;delete value.settings.displayPhoto;return value}
function cloudStatus(message){if($('cloudStatus'))$('cloudStatus').textContent=message||'';if($('accountStatus'))$('accountStatus').textContent=message||'Cloud sync is ready.'}
function updateAccountUI(){
 if($('cloudStatus'))$('cloudStatus').textContent=localProfile?`● ${localProfile.displayName||localProfile.username}`:'○ Guest';
 if($('accountStatus'))$('accountStatus').textContent=localProfile?`Signed in locally as ${localProfile.username}`:'Guest mode — complete offline use';
 if($('accountBtn')){ $('accountBtn').classList.toggle('hidden',!!localProfile);$('accountBtn').textContent='Local account'; }
 if($('accountAction'))$('accountAction').textContent=localProfile?'Log out':'Choose local profile';
 $('addQuickTeam').textContent='＋ Add team';
}
async function init(){
 let session=null;
 try{session=await LocalAuth.restoreSession()}catch(error){toast('Local profile could not be restored: '+error.message)}
 localProfile=session;
 cloudScope=session?.id||'local';
 try{state=normalizeState(await Store.init(cloudScope))}
 catch(error){toast('Local storage could not be opened: '+error.message);state=Store.defaults()}
 $('matchDate').value=new Date().toISOString().slice(0,10);
 renderAll();setup();restoreMatchSetupDraft();updateAccountUI();requestPersistentStorage();updateProfileList();loadSettingsControls();updateStorageInfo();
 document.documentElement.dir='ltr';
 const welcomeSeen=localStorage.getItem('cricdairy_welcome_seen_v1')==='1';
 if(!welcomeSeen||(!session&&!localStorage.getItem('cricdairy_guest_v1'))){localStorage.setItem('cricdairy_welcome_seen_v1','1');setTimeout(()=>openLocalAuth('login'),50)}
 resumeCurrentMatch();hideSplash();
}
function openLocalAuth(mode='login'){
 $('login').classList.remove('hidden');
 $('signupFields').classList.toggle('hidden',mode!=='create');
 $('forgotPasswordFields').classList.toggle('hidden',mode!=='forgot');
 $('localAuthLogin').classList.toggle('hidden',mode==='create'||mode==='forgot');
 $('forgotPassword').classList.toggle('hidden',mode==='create'||mode==='forgot');
 $('cloudAuthMsg').textContent='';
}
async function switchToProfile(profile){
 try{
  await LocalAuth.logout();
  localStorage.removeItem('cricdairy_guest_v1');
  const session=await LocalAuth.login(profile.username,await promptPassword('Enter password for '+profile.username));
  localProfile=session;cloudScope=session.id;
  state=normalizeState(await Store.load(cloudScope));
  await Store.save(state,cloudScope);renderAll();updateAccountUI();resumeCurrentMatch();$('login').classList.add('hidden');toast('Profile switched');
 }catch(error){toast(error.message)}
}
async function promptPassword(text){const value=prompt(text);if(!value)throw new Error('Password is required');return value}
async function activateProfile(profile){
 localProfile=profile;cloudScope=profile.id;
 const guestState=normalizeState(await Store.load('local'));
 let profileState=normalizeState(await Store.load(cloudScope));
 if(hasLocalData(guestState)&&(!hasLocalData(profileState))&&confirm('Move guest teams, players and matches into this local profile?')){
  profileState=guestState;await Store.save(profileState,cloudScope);
 }
 state=profileState;renderAll();restoreMatchSetupDraft();updateAccountUI();updateProfileList();
}
async function updateProfileList(){
 const box=$('profileList');if(!box)return;
 try{const profiles=await LocalAuth.listProfiles();box.innerHTML=profiles.length?profiles.map(profile=>`<button class="ghost profile-switch" type="button" data-profile-id="${esc(profile.id)}">${esc(profile.displayName||profile.username)} · ${esc(profile.username)}</button>`).join(''):'<p class="muted">No local profiles yet.</p>';document.querySelectorAll('[data-profile-id]').forEach(button=>button.onclick=()=>switchProfileById(button.dataset.profileId));}catch(error){box.innerHTML='<p class="muted">Profiles could not be opened.</p>'}
}
async function switchProfileById(id){const profiles=await LocalAuth.listProfiles();const profile=profiles.find(item=>item.id===id);if(profile)await switchToProfile(profile)}
async function loadAccountData(user,allowLocalImport){
 const account=await Cloud.getAccount(user),remote=await Cloud.getData(user);
 let nextState=Store.defaults(),shouldUpload=false;
 const offlineRecord=readOfflineBackupSession(),hasOfflineCopy=offlineRecord?.userId===user.user.id;
 if(remote&&hasOfflineCopy){
  if(confirm('This phone has an offline account copy and the cloud also has data. Replace the cloud data with this offline copy? Choose Cancel to use the cloud copy.')){
   nextState=normalizeState(await Store.load(cloudScope));cloudUpdatedAt=remote.updated_at;shouldUpload=true;
  }else{nextState=normalizeState(remote.payload);cloudUpdatedAt=remote.updated_at}
  localStorage.removeItem(OFFLINE_BACKUP_SESSION_KEY);
 }else if(remote){
  nextState=normalizeState(remote.payload);cloudUpdatedAt=remote.updated_at;
 }else{
  const cached=normalizeState(await Store.load(cloudScope));
  const legacy=cloudScope==='local'?Store.defaults():normalizeState(await Store.load('local'));
  if(hasLocalData(cached)){nextState=cached;shouldUpload=true}
  else if(allowLocalImport&&hasLocalData(legacy)&&confirm(account.single_team?'This account manages one team. Add this device’s data to the account? The first existing team will be the managed team and the others will be opponent teams. Your profile stays separate.':'This account has no cloud data yet. Add this device’s teams, players and matches to it? Your profile stays separate.')){nextState=legacy;nextState.settings.profileName=defaultProfileName();nextState.settings.profilePhoto='';shouldUpload=true}
  cloudUpdatedAt=null;
 }
 nextState=normalizeTeamOwnership(nextState,account.single_team);
 delete nextState.settings.login;delete nextState.settings.password;
 user.account=account;cloudUser=user;cloudScope=user.user.id;cloudReady=true;cloudDirty=false;offlineBackupSession=false;currentId=null;state=nextState;
 await Store.save(state,cloudScope);renderAll();restoreMatchSetupDraft();$('login').classList.add('hidden');
 resumeCurrentMatch();
 updateAccountUI();
 if(shouldUpload){cloudDirty=true;await syncCloudNow(true);toast('This device’s data was added to your cloud account')}
 else cloudStatus(remote?'Cloud data loaded on this device.':'Cloud account ready; make a change or tap Sync now to upload its first copy.');
}
function managedTeamCountFor(data){return(data.teams||[]).filter(item=>item.managed!==false).length}
async function finishCloudSignIn(user){
 const previousUser=cloudUser;
 cloudUser=user;cloudScope=user.user.id;cloudReady=true;
 try{await loadAccountData(user,true)}
 catch(error){
  cloudReady=false;
  if(previousUser?.offlineBackup){cloudUser=previousUser;cloudScope=previousUser.user.id}
  else{cloudUser=null;cloudScope='local'}
  $('cloudAuthMsg').textContent='Could not load cloud data: '+error.message;
 }
}
async function syncCloudNow(showToast){
 if(!cloudUser||!cloudReady)return toast('Sign in to sync this account');
 if(cloudUser.offline)return toast('Connect to the internet before syncing');
 if(cloudSyncInFlight)return toast('Sync is already in progress');
 cloudSyncInFlight=true;$('syncNow').disabled=true;
 try{
  if(cloudDirty){
   cloudStatus('Syncing this device’s changes…');
   const snapshot=JSON.stringify(state),timestamp=await Cloud.saveData(cloudUser,state,cloudUpdatedAt);
   cloudUpdatedAt=timestamp;cloudDirty=JSON.stringify(state)!==snapshot;
   await Store.save(state,cloudScope);
   cloudStatus(cloudDirty?'A newer change is waiting to sync.':'Cloud sync is up to date.');
   if(showToast)toast('Cloud data synced');
  }else{
   const remote=await Cloud.getData(cloudUser);
   if(remote&&remote.updated_at!==cloudUpdatedAt){
    state=normalizeState(remote.payload);
    cloudUpdatedAt=remote.updated_at;currentId=null;cloudDirty=false;
    await Store.save(state,cloudScope);renderAll();
    cloudStatus('Latest cloud data loaded on this device.');
   }else if(remote)cloudStatus('Cloud data is already up to date.');
   else{cloudUpdatedAt=await Cloud.saveData(cloudUser,state,null);cloudStatus('First cloud sync completed for this account.')}
   if(showToast)toast('Cloud sync checked');
  }
 }catch(error){
  if(String(error.message).includes('CRICDAIRY_SYNC_CONFLICT'))cloudStatus('Another device updated the data. Load the latest cloud data before continuing to avoid overwriting it.');
  else cloudStatus('Cloud sync failed: '+error.message);
  if(showToast)toast('Cloud sync failed. Your device copy is still saved.');
 }finally{
  cloudSyncInFlight=false;$('syncNow').disabled=!cloudUser||!!cloudUser.offline;
  if(cloudDirty&&cloudUser&&!cloudUser.offline&&$('cloudStatus').textContent.includes('waiting to sync'))queueCloudSync();
 }
}
function queueCloudSync(){
 clearTimeout(cloudSyncTimer);
 if(!cloudUser||!cloudReady||cloudUser.offline)return;
 cloudSyncTimer=setTimeout(()=>syncCloudNow(false),1000);
}
async function loadLatestCloudData(){
 if(!cloudUser||!cloudReady||cloudUser.offline)return toast('Sign in online to load cloud data');
 try{
  const remote=await Cloud.getData(cloudUser);
  if(!remote){cloudDirty=true;await syncCloudNow(true);return}
  if(cloudDirty&&!confirm('Replace this device’s unsynced changes with the latest cloud data?'))return;
  state=normalizeState(remote.payload);
  cloudUpdatedAt=remote.updated_at;cloudDirty=false;currentId=null;
  await Store.save(state,cloudScope);renderAll();cloudStatus('Latest cloud data loaded on this device.');toast('Cloud data loaded');
 }catch(error){cloudStatus('Could not load cloud data: '+error.message);toast('Cloud data was not changed')}
}
async function signOutCloud(){
 if(!cloudUser)return;
 if(cloudDirty&&!confirm('There are unsynced changes on this device. Sign out anyway? The saved device copy will remain here.'))return;
 const user=cloudUser;
 try{await Cloud.signOut(user)}catch(error){toast('Signed out on this device; remote session could not be revoked: '+error.message)}
 cloudUser=null;cloudScope='local';cloudReady=false;cloudUpdatedAt=null;cloudDirty=false;currentId=null;undoStack=[];state=normalizeState(await Store.load('local'));
 renderAll();updateAccountUI();$('login').classList.add('hidden');$('cloudAuthMsg').textContent='';
}
function setupBackupAndSettings(){
 $('exportBackup').onclick=async()=>{
  try{
   const profiles=await LocalAuth.listProfiles();
   const backup={format:'CRICDAIRY_FULL_BACKUP',version:1,createdAt:new Date().toISOString(),profiles,data:state};
   download(new Blob([JSON.stringify(backup,null,2)],{type:'application/json'}),'cricdairy-full-backup-'+new Date().toISOString().slice(0,10)+'.json');
   $('backupStatus').textContent='Full backup exported successfully.';
   toast('Full backup exported');
  }catch(error){$('backupStatus').textContent='Backup export failed: '+error.message;toast('Backup export failed')}
 };
 $('importBackup').onchange=async event=>{
  const file=event.target.files[0];if(!file)return;
  try{
   if(file.size>50*1024*1024)throw new Error('Backup is larger than 50 MB');
   const parsed=JSON.parse(await file.text());
   if(parsed.format!=='CRICDAIRY_FULL_BACKUP'||parsed.version!==1||!parsed.data)throw new Error('This is not a valid CRICDAIRY full backup');
   const restored=Store.normalize(parsed.data);
   if(!confirm('Replace ALL current teams, players, matches and settings with this validated backup?'))return;
   if(parsed.profiles)await LocalAuth.importProfiles(parsed.profiles);
   state=restored;await Store.save(state,cloudScope);renderAll();restoreMatchSetupDraft();$('backupStatus').textContent='Backup restored successfully.';
   toast('Backup restored');
  }catch(error){$('backupStatus').textContent='Restore failed: '+error.message;toast('Invalid or failed backup')}
  finally{event.target.value=''}
 };
 $('saveSettings').onclick=async()=>{
  state.settings.appearance=$('appearanceSetting').value;
  state.settings.scoringLayout=$('scoringLayoutSetting').value;
  state.settings.commentaryLang=$('commentaryLangSetting').value;
  state.settings.commentary=$('commentarySetting').value==='on';
  state.settings.fourEffect=$('fourEffectSetting').value==='on';
  state.settings.sixEffect=$('sixEffectSetting').value==='on';
  state.settings.wicketEffect=$('wicketEffectSetting').value==='on';
  state.settings.screenLock=$('screenLockSetting').value==='on';
  await Store.save(state,cloudScope);renderAll();toast('Settings saved');
 };
 $('profilePhotoInput').onchange=()=>{};
 updateStorageInfo();
}
function loadSettingsControls(){
 const s=state?.settings||{};
 if($('appearanceSetting'))$('appearanceSetting').value=s.appearance||'dark-futuristic';
 if($('scoringLayoutSetting'))$('scoringLayoutSetting').value=s.scoringLayout||'normal';
 if($('commentaryLangSetting'))$('commentaryLangSetting').value=s.commentaryLang||'ur';
 if($('commentarySetting'))$('commentarySetting').value=s.commentary===false?'off':'on';
 if($('fourEffectSetting'))$('fourEffectSetting').value=s.fourEffect===false?'off':'on';
 if($('sixEffectSetting'))$('sixEffectSetting').value=s.sixEffect===false?'off':'on';
 if($('wicketEffectSetting'))$('wicketEffectSetting').value=s.wicketEffect===false?'off':'on';
 if($('screenLockSetting'))$('screenLockSetting').value=s.screenLock===false?'off':'on';
}
async function updateStorageInfo(){
 const box=$('storageInfo');if(!box)return;
 try{
  if(navigator.storage?.estimate){const estimate=await navigator.storage.estimate();box.textContent=`Browser storage: ${Math.round((estimate.usage||0)/1024/1024)} MB used of ${Math.round((estimate.quota||0)/1024/1024)} MB. IndexedDB is enabled.`}
  else box.textContent='IndexedDB is used; browser storage details are unavailable.';
 }catch(error){box.textContent='Could not inspect storage: '+error.message}
}
async function requestScreenLock(){
 if(state?.settings?.screenLock!==true||!navigator.wakeLock)return;
 try{screenWakeLock=await navigator.wakeLock.request('screen')}catch(error){toast('Screen lock could not be enabled')}
}
function setupLocalAuth(){
 if($('addAnotherAccount'))$('addAnotherAccount').onclick=()=>openLocalAuth('create');
 if($('accountModeToggle'))$('accountModeToggle').onclick=()=>openLocalAuth('create');
 if($('cancelCreateAccount'))$('cancelCreateAccount').onclick=()=>openLocalAuth('login');
 if($('forgotPassword'))$('forgotPassword').onclick=()=>openLocalAuth('forgot');
 if($('cancelForgotPassword'))$('cancelForgotPassword').onclick=()=>openLocalAuth('login');
 $('cloudSignIn').onclick=async()=>{
  const username=$('accountIdentifier').value.trim(),password=$('accountPassword').value;
  if(!username||!password){$('cloudAuthMsg').textContent='Enter username and password.';return}
  $('cloudSignIn').disabled=true;$('cloudAuthMsg').textContent='Opening local profile…';
  try{
   const profile=await LocalAuth.login(username,password);
   await activateProfile(profile);
   await Store.save(state,profile.id);
   localStorage.removeItem('cricdairy_guest_v1');
   $('login').classList.add('hidden');toast('Local profile opened');
  }catch(error){$('cloudAuthMsg').textContent=error.message}
  finally{$('cloudSignIn').disabled=false}
 };
 if($('accountPassword'))$('accountPassword').onkeydown=e=>{if(e.key==='Enter')$('cloudSignIn').click()};
 $('cloudSignUp').onclick=async()=>{
  const displayName=$('accountUsername').value.trim(),username=$('localCreateUsername').value.trim(),password=$('localCreatePassword').value,recovery=$('localRecoveryAnswer').value;
  $('cloudSignUp').disabled=true;$('cloudAuthMsg').textContent='Creating local profile…';
  try{
   const profile=await LocalAuth.createAccount(displayName,username,password,recovery);
   await activateProfile(profile);
   await Store.save(state,profile.id);
   localStorage.removeItem('cricdairy_guest_v1');
   localProfile=profile;cloudScope=profile.id;updateAccountUI();$('login').classList.add('hidden');toast('Local account created');
  }catch(error){$('cloudAuthMsg').textContent=error.message}
  finally{$('cloudSignUp').disabled=false}
 };
 $('resetLocalPassword').onclick=async()=>{
  try{await LocalAuth.resetPassword($('forgotUsername').value,$('forgotAnswer').value,$('forgotNewPassword').value);$('cloudAuthMsg').textContent='Password reset successfully. You can log in now.';openLocalAuth('login')}
  catch(error){$('cloudAuthMsg').textContent=error.message}
 };
 $('offlineAccess').onclick=async()=>{
  await LocalAuth.logout();localProfile=null;cloudScope='local';
  localStorage.setItem('cricdairy_guest_v1','1');
  state=normalizeState(await Store.load('local'));await Store.save(state,'local');
  renderAll();restoreMatchSetupDraft();updateAccountUI();$('login').classList.add('hidden');resumeCurrentMatch();toast('Using this device as Guest');
 };
  if($('accountBtn'))$('accountBtn').onclick=()=>openLocalAuth('login');
  if($('accountAction'))$('accountAction').onclick=async()=>{
  await LocalAuth.logout();localProfile=null;cloudScope='local';
  state=normalizeState(await Store.load('local'));renderAll();updateAccountUI();openLocalAuth('login');
 };
  if($('switchProfile'))$('switchProfile').onclick=()=>openLocalAuth('login');
 setupBackupAndSettings();
}
function setup(){
 document.querySelectorAll('dialog').forEach(dialog=>dialog.addEventListener('close',()=>setTimeout(showNextCelebration,0)));
 if($('pauseMatch'))$('pauseMatch').onclick=()=>{
  const m=activeMatch();if(!m||m.status!=='live')return;
  m.status='paused';m.pausedAt=Date.now();save();$('matchSettingsDialog')?.close();page('live');toast('Match paused and saved');
 };
 if($('abandonMatch'))$('abandonMatch').onclick=()=>{
  const m=activeMatch();if(!m||m.status==='completed')return;if(!confirm('Abandon this match? You can keep it in history and cannot normally resume scoring.'))return;
  m.status='abandoned';m.abandonedAt=Date.now();save();$('matchSettingsDialog')?.close();page('history');toast('Match abandoned and saved');
 };
 setupLocalAuth();
 window.addEventListener('beforeinstallprompt',event=>{event.preventDefault();installPrompt=event;$('installApp').classList.remove('hidden')});
 window.addEventListener('appinstalled',()=>{$('installApp').classList.add('hidden');installPrompt=null;toast('CRICDAIRY installed')});
 if($('installApp'))$('installApp').onclick=async()=>{if(!installPrompt)return;installPrompt.prompt();await installPrompt.userChoice;installPrompt=null;$('installApp').classList.add('hidden')};
 window.addEventListener('online',()=>{updateOfflineTag();if(cloudUser?.offlineBackup){updateAccountUI();cloudStatus('Internet restored. Sign in to your cloud account to sync this offline copy.')}else if(cloudUser){cloudUser.offline=false;updateAccountUI();cloudStatus('Internet restored. Syncing pending account changes…');if(cloudDirty)queueCloudSync();else syncCloudNow(false)}});
 window.addEventListener('offline',()=>{updateOfflineTag();if(cloudUser){cloudUser.offline=true;updateAccountUI();cloudStatus('Offline: changes are saved on this device. Reconnect and tap Sync now.')}});
 if('serviceWorker'in navigator)navigator.serviceWorker.addEventListener('controllerchange',updateOfflineTag);
 updateOfflineTag();
 if($('saveProfile'))$('saveProfile').onclick=saveProfile;
 if($('removeProfilePhoto'))$('removeProfilePhoto').onclick=()=>{state.settings.profilePhoto='';$('profilePhotoInput').value='';save();toast('Profile picture removed')};
 document.querySelectorAll('.nav,.bottom-nav-item').forEach(b=>b.onclick=()=>page(b.dataset.page));
 document.querySelectorAll('[data-go]').forEach(b=>b.onclick=()=>page(b.dataset.go));
 if($('teamHistoryTab'))$('teamHistoryTab').onclick=()=>showCareerHistory('team');if($('playerHistoryTab'))$('playerHistoryTab').onclick=()=>showCareerHistory('player');
 $('teamHistorySelect').onchange=renderCareerHistory;$('playerHistoryTeamSelect').onchange=renderCareerHistory;$('playerHistorySelect').onchange=renderCareerHistory;
 $('addTeam').onclick=()=>{if(addTeam($('newTeamName').value))toast('Team added');$('newTeamName').value=''};
 $('addQuickTeam').onclick=()=>{const managed=!isSingleTeamAccount()||managedTeamCount()===0,n=prompt(managed?'Team name':'Opponent team name');if(n){addTeam(n,managed);fillTeamSelects()}};
 $('addPlayer').onclick=async()=>{const name=$('newPlayerName').value.trim(),teamId=$('playerTeam').value;if(!name||!teamId)return toast('Enter player name and team');let photo='';const f=$('playerPhoto').files[0];if(f)photo=await new Promise(r=>{const rd=new FileReader();rd.onload=()=>r(rd.result);rd.readAsDataURL(f)});state.players.push({id:uid(),name,teamId,role:$('playerRole').value,photo,stats:{runs:0,balls:0,wickets:0,matches:0}});$('newPlayerName').value='';$('playerPhoto').value='';save();toast('Player added')};
 $('startMatch').onclick=savePlayingXI;
 $('createMatchAfterToss').onclick=startMatch;
 $('editPlayingXI').onclick=()=>{$('matchTossStage').classList.add('hidden');$('matchDetailsStage').classList.remove('hidden')};
 $('tossWinner').onchange=saveTossDraft;$('tossDecision').onchange=saveTossDraft;
 if($('addMatchPlayer'))$('addMatchPlayer').onclick=()=>{$('matchSettingsDialog')?.close();openAddMatchPlayerDialog(false)};
 $('addMatchPlayerFromStart').onclick=()=>openAddMatchPlayerDialog(true);
 $('cancelAddMatchPlayer').onclick=()=>$('addMatchPlayerDialog').close();
 $('saveMatchPlayer').onclick=saveMatchPlayer;
 ['teamA','teamB'].forEach(id=>$(id).onchange=renderSquadPickers);
 ['teamA','teamB'].forEach(side=>$(`${side}PlayerSearch`).oninput=()=>filterSquadPlayers(side==='teamA'?'A':'B'));
 ['teamACount','teamBCount'].forEach(id=>$(id).onchange=()=>{$(id).dataset.touched='1';renderSquadPickers();});
 document.querySelectorAll('[data-run]').forEach(b=>b.onclick=()=>deliver(+b.dataset.run,'run'));
 $('changeStrikeBtn').onclick=manualChangeStrike;
 $('normalLayoutBtn').onclick=()=>setScoringLayout('normal');$('compactLayoutBtn').onclick=()=>setScoringLayout('compact');
 document.querySelectorAll('[data-extra]').forEach(b=>b.onclick=()=>extra(b.dataset.extra));
 document.querySelectorAll('[data-extra-runs]').forEach(b=>b.onclick=()=>recordExtraRuns(Number(b.dataset.extraRuns)));
 $('cancelExtra').onclick=()=>{pendingExtra=null;$('extraDialog').close()};
 $('wicketBtn').onclick=openWicketDialog;
 $('dismissal').onchange=updateWicketFields;
 $('cancelWicket').onclick=()=>$('wicketDialog').close();
 $('confirmWicket').onclick=confirmWicket;
 $('startSecondInnings').onclick=startSecondInnings;
 $('playerOfMatchBtn').onclick=openPlayerOfMatchDialog;
 $('savePlayerOfMatch').onclick=savePlayerOfMatch;
 $('autoPlayerOfMatch').onclick=autoSelectPlayerOfMatch;
 $('skipPlayerOfMatch').onclick=()=>$('playerOfMatchDialog').close();
 $('startScoring').onclick=confirmStartingPlayers;
 $('choosePlayersLater').onclick=()=>$('startingPlayersDialog').close();
 $('savePlayerChange').onclick=confirmPlayerChange;
 $('cancelPlayerChange').onclick=()=>{if(activeMatch()?.pendingSelections?.length)return toast('Select a player to continue scoring');$('playerChangeDialog').close()};
 $('undoBtn').onclick=undo;
 $('startStriker').onchange=()=>{if($('startStriker').value===$('startNon').value)$('startNon').value=''};
 $('startNon').onchange=()=>{if($('startNon').value===$('startStriker').value)$('startNon').value=''};
 $('endInnings').onclick=endInnings;$('finishMatch').onclick=finishMatch;if($('backLive'))$('backLive').onclick=()=>page('live');
 $('historySearch').oninput=renderHistory;
 if($('addTournament'))$('addTournament').onclick=createTournament;
 if($('addManualCommentary'))$('addManualCommentary').onclick=addManualCommentary;
 if($('followOnSecondInnings'))$('followOnSecondInnings').onclick=()=>startSecondInnings(true);
 $('closeScoreImage').onclick=()=>$('scoreImageDialog').close();
 $('shareScoreImage').onclick=shareScoreImage;
 $('shareScorecard').onclick=openShareScorecardDialog;
 $('shareScoreImageOption').onclick=()=>{$('shareScorecardDialog').close();downloadScoreImage()};
 $('shareScorePdfOption').onclick=()=>{$('shareScorecardDialog').close();shareScorecardPdf()};
 $('closeShareScorecard').onclick=()=>$('shareScorecardDialog').close();
 if($('topMatchSettings'))$('topMatchSettings').onclick=()=>{
  $('matchScoringLayout').value=state.settings.scoringLayout||'normal';
  $('matchCommentarySetting').value=state.settings.commentary===false?'off':'on';
  $('matchCommentaryLang').value=state.settings.commentaryLang||'ur';
  $('matchScreenLock').value=state.settings.screenLock===true?'on':'off';
  $('matchSettingsDialog').showModal();
 };
 if($('openMatchSettings'))$('openMatchSettings').onclick=()=>{
  $('matchScoringLayout').value=state.settings.scoringLayout||'normal';
  $('matchCommentarySetting').value=state.settings.commentary===false?'off':'on';
  $('matchCommentaryLang').value=state.settings.commentaryLang||'ur';
  $('matchScreenLock').value=state.settings.screenLock===true?'on':'off';
  $('matchSettingsDialog').showModal();
 };
 if($('closeMatchSettings'))$('closeMatchSettings').onclick=()=>$('matchSettingsDialog').close();
 if($('saveMatchSettings'))$('saveMatchSettings').onclick=()=>{
  state.settings.scoringLayout=$('matchScoringLayout').value;
  state.settings.commentary=$('matchCommentarySetting').value==='on';
  state.settings.commentaryLang=$('matchCommentaryLang').value;
  state.settings.screenLock=$('matchScreenLock').value==='on';
  save();renderScorer();$('matchSettingsDialog').close();
  toast('Match settings saved');
 };
 $('viewFirstInnings').onclick=openFirstInningsDialog;
 $('closeFirstInnings').onclick=()=>$('firstInningsDialog').close();
 $('scoreImageDialog').addEventListener('close',()=>{if(scoreImageUrl)URL.revokeObjectURL(scoreImageUrl);scoreImageBlob=null;scoreImageUrl=null;$('scoreImagePreview').removeAttribute('src');$('saveScoreImage').removeAttribute('href')});
 setupLocalAuth();
 if($('demoBtn'))$('demoBtn').onclick=demo;if($('clearDemo'))$('clearDemo').onclick=()=>{const message=cloudUser?'Delete ALL teams, players and matches from this account and its cloud data?':'Delete ALL local teams, players and matches?';if(confirm(message)){state=Store.defaults();currentId=null;undoStack=[];save();if(cloudUser){cloudDirty=true;queueCloudSync()}toast('Local data cleared')}};
 if('serviceWorker'in navigator && location.protocol!=='file:')navigator.serviceWorker.register('./sw.js').catch(()=>{});
}
function saveProfile(){
 const name=$('profileNameInput').value.trim()||defaultProfileName();
 const file=$('profilePhotoInput').files[0];
 const commit=photo=>{state.settings.profileName=name;if(photo!==undefined)state.settings.profilePhoto=photo;save();toast('Profile saved')};
 if(!file){commit(undefined);return}
 if(!file.type.startsWith('image/'))return toast('Please choose an image file');
 const reader=new FileReader();
 reader.onload=()=>{const img=new Image();img.onload=()=>{const canvas=document.createElement('canvas');const max=480;const scale=Math.min(1,max/Math.max(img.width,img.height));canvas.width=Math.round(img.width*scale);canvas.height=Math.round(img.height*scale);canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);commit(canvas.toDataURL('image/jpeg',0.82));$('profilePhotoInput').value=''};img.onerror=()=>toast('Could not read this image');img.src=reader.result};
 reader.readAsDataURL(file);
}
function profileMarkup(){
 const photo=state.settings.profilePhoto||'';
 const name=state.settings.profileName||defaultProfileName();
 const initial=(name.trim()[0]||'M').toUpperCase();
 const placeholder='data:image/svg+xml;charset=UTF-8,'+encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160"><rect width="100%" height="100%" fill="#174327"/><text x="50%" y="55%" dominant-baseline="middle" text-anchor="middle" font-family="Arial" font-size="76" font-weight="700" fill="#eaffef">${initial}</text></svg>`);
 ['headerProfilePhoto','dashboardProfilePhoto','settingsProfilePreview'].forEach(id=>{const el=$(id);if(!el)return;el.src=photo||placeholder;el.style.display='inline-flex'});
 ['headerProfileName','dashboardProfileName'].forEach(id=>{if($(id))$(id).textContent=name});
 if($('profileNameInput'))$('profileNameInput').value=name;
}
function fillTeamSelects(){const prevA=$('teamA').value,prevB=$('teamB').value;const opts=state.teams.map(t=>`<option value="${t.id}">${esc(t.name)}</option>`).join('');['teamA','teamB','tossWinner','playerTeam'].forEach(id=>$(id).innerHTML=opts);if(state.teams.some(t=>t.id===prevA))$('teamA').value=prevA;if(state.teams.some(t=>t.id===prevB))$('teamB').value=prevB;$('tossWinner').innerHTML='<option value="">Select toss winner</option>'+opts;renderSquadPickers()}
function renderSquadPickers(){
 if(!state)return;
 [['A','teamA','teamAPlayers','teamACount'],['B','teamB','teamBPlayers','teamBCount']].forEach(([side,teamId,boxId,countId])=>{
  const tid=$(teamId).value,ps=playersFor(tid),countEl=$(countId),box=$(boxId),preserveCurrent=box.dataset.teamId===tid,search=$(`team${side}PlayerSearch`);
  const previous=new Set([...box.querySelectorAll(`.squad-check-${side}:checked`)].map(input=>input.value)),draftIds=state.settings.matchDraft?.squads?.[tid]||[],draftSelected=new Set(draftIds);
  if(!preserveCurrent)search.value='';
  if(!countEl.dataset.touched)countEl.value=Math.min(11,ps.length||11);
  countEl.max=Math.max(1,Math.min(15,ps.length));
  const count=Math.max(1,Math.min(15,Number(countEl.value)||1));
  if(!ps.length){box.dataset.teamId=tid;box.innerHTML='<p class="hint">No players in this team yet. Add players under Teams & Players.</p>';return}
  box.innerHTML=ps.map((p,index)=>{const checked=preserveCurrent?previous.has(p.id):draftIds.length?draftSelected.has(p.id):index<count;return `<label class="squad-player"><input type="checkbox" class="squad-check-${side}" value="${esc(p.id)}" ${checked?'checked':''}><span>${esc(p.name)}</span><small>${esc(p.role||'Player')}</small></label>`}).join('');
  box.dataset.teamId=tid;filterSquadPlayers(side);
 });
}
function filterSquadPlayers(side){
 const query=$(`team${side}PlayerSearch`).value.trim().toLowerCase();
 document.querySelectorAll(`.squad-check-${side}`).forEach(input=>{
  const card=input.closest('.squad-player'),text=`${input.parentElement.querySelector('span')?.textContent||''} ${input.parentElement.querySelector('small')?.textContent||''}`.toLowerCase();
  card.hidden=Boolean(query)&&!text.includes(query);
 });
}

function savePlayingXI(){
 const a=$('teamA').value,b=$('teamB').value;if(!a||!b||a===b)return toast('Create/select two different teams');
 const squadA=[...document.querySelectorAll('.squad-check-A:checked')].map(x=>x.value),squadB=[...document.querySelectorAll('.squad-check-B:checked')].map(x=>x.value);
 const needA=Math.max(1,Number($('teamACount').value)||1),needB=Math.max(1,Number($('teamBCount').value)||1);
 if(needA>15||needB>15)return toast('A team can have a maximum of 15 selected players');if(needA>playersFor(a).length||needB>playersFor(b).length)return toast('Selected player count is greater than the team squad');if(squadA.length!==needA)return toast(`Select exactly ${needA} players for Team A`);if(squadB.length!==needB)return toast(`Select exactly ${needB} players for Team B`);
 if(!squadA.length||!squadB.length)return toast('Select players for both teams');
 const overs=$('matchFormat').value==='Test Match'?null:Math.max(1,Number($('matchOvers').value)||20);
 const title=$('matchTitle').value.trim()||`${team(a).name} vs ${team(b).name}`,venue=$('matchVenue').value.trim();
 state.settings.matchDraft={title,format:$('matchFormat').value,matchType:$('matchType')?.value||'Friendly',overs,venue,date:$('matchDate').value,teams:[a,b],squads:{[a]:squadA,[b]:squadB},stage:'toss'};
 save();showTossStage();toast('Playing XI saved. Record the toss to continue.');
}
function showTossStage(){
 const draft=state.settings.matchDraft;if(!draft)return;
 $('matchDetailsStage').classList.add('hidden');$('matchTossStage').classList.remove('hidden');
 $('tossWinner').innerHTML='<option value="">Select toss winner</option>'+draft.teams.map(id=>`<option value="${esc(id)}">${esc(team(id)?.name||'Team')}</option>`).join('');
 $('tossWinner').value=draft.teams.includes(draft.tossWinner)?draft.tossWinner:'';
 $('tossDecision').value=draft.tossDecision||'bat';
 $('savedXiSummary').textContent=draft.teams.map((id,index)=>`${team(id)?.name||'Team'}: ${draft.squads[id]?.length||0} selected`).join(' • ');
}
function saveTossDraft(){
 const draft=state.settings.matchDraft;if(!draft)return;
 draft.tossWinner=$('tossWinner').value;draft.tossDecision=$('tossDecision').value;
 save();showTossStage();
}
function restoreMatchSetupDraft(){
 const draft=state.settings.matchDraft;if(!draft||!draft.teams?.every(id=>state.teams.some(item=>item.id===id)))return;
 $('matchTitle').value=draft.title||'';$('matchFormat').value=draft.format||'T20';if($('matchType'))$('matchType').value=draft.matchType||'Friendly';$('matchOvers').value=draft.overs||20;$('matchVenue').value=draft.venue||'';$('matchDate').value=draft.date||$('matchDate').value;
 $('teamA').value=draft.teams[0];$('teamB').value=draft.teams[1];
 $('teamACount').value=draft.squads[draft.teams[0]]?.length||1;$('teamBCount').value=draft.squads[draft.teams[1]]?.length||1;
 $('teamACount').dataset.touched='1';$('teamBCount').dataset.touched='1';renderSquadPickers();
 [['A',draft.teams[0]],['B',draft.teams[1]]].forEach(([side,teamId])=>{const selected=new Set(draft.squads[teamId]||[]);document.querySelectorAll(`.squad-check-${side}`).forEach(input=>input.checked=selected.has(input.value))});
 if(draft.stage==='toss')showTossStage();
}
function startMatch(){
 const draft=state.settings.matchDraft,winner=$('tossWinner').value;
 if(!draft)return toast('Save both playing XIs before recording the toss');
 if(state.matches.some(match=>match.status==='live'||match.status==='paused'))return toast('Finish, abandon or pause the current match? Only one active match is allowed.');
 if(!draft.teams.includes(winner))return toast('Select which team won the toss');
 const decision=$('tossDecision').value,batFirst=decision==='bat'?winner:draft.teams.find(id=>id!==winner);
 const m={...draft,id:uid(),toss:{winner,decision},innings:[newInnings(batFirst,batFirst===draft.teams[0]?draft.teams[1]:draft.teams[0])],current:0,status:'live',created:Date.now(),superOver:false};
 delete m.stage;delete m.tossWinner;delete m.tossDecision;delete state.settings.matchDraft;
 state.matches.unshift(m);currentId=m.id;undoStack=[];save();page('scorer');openStartingPlayersDialog();
}
function openStartingPlayersDialog(){
 const m=activeMatch();if(!m||m.status!=='live')return;const inn=getInnings(m);
 fillPlayerPick('startStriker',matchPlayers(m,inn.batting),'');
 fillPlayerPick('startNon',matchPlayers(m,inn.batting),'');
 fillBowlerPick('startBowler',m,inn,matchPlayers(m,inn.bowling),'');
 $('startingPlayersDialog').showModal();
}
function confirmStartingPlayers(){
 const m=activeMatch();if(!m||m.status!=='live')return;
 const striker=$('startStriker').value,non=$('startNon').value,bowlerId=$('startBowler').value;
 if(!striker||!non||!bowlerId)return toast('Select striker, non-striker and bowler');
 if(striker===non)return toast('Choose two different batters');
 if(!matchPlayers(m,getInnings(m).batting).some(p=>p.id===striker)||!matchPlayers(m,getInnings(m).batting).some(p=>p.id===non)||!matchPlayers(m,getInnings(m).bowling).some(p=>p.id===bowlerId))return toast('Select players from the batting and bowling teams');
 if(bowlerAtLimit(m,getInnings(m),bowlerId))return toast(`${playerName(bowlerId)} has reached the ${bowlerOverLimit(m)}-over limit`);
 m.striker=striker;m.non=non;m.bowler=bowlerId;m.strikerCardSlotA=striker;m.nonCardSlotB=non;save();renderScorer();$('startingPlayersDialog').close();toast('Match started');
}
function openNextPendingSelection(){
 const m=activeMatch(),slot=m?.pendingSelections?.[0];
 if(!slot)return;
 openPlayerChangeDialog(slot,true);
}
function openPlayerChangeDialog(slot,automatic=false){
 const m=activeMatch();if(!m||m.status!=='live')return toast('Player changes are only available during a live match');
 if(m.inningsBreak||!['striker','non','bowler'].includes(slot))return;
 const inn=getInnings(m),teamId=slot==='bowler'?inn.bowling:inn.batting;
 const candidates=matchPlayers(m,teamId).filter(p=>{
 if(slot==='bowler')return !bowlerAtLimit(m,inn,p.id)&&!((automatic||m.pendingSelections?.[0]==='bowler')&&p.id===m.pendingPreviousBowler);
 const other=slot==='striker'?m.non:m.striker;
 return p.id!==other&&(p.id===m[slot]||(!inn.batters[p.id]||!inn.batters[p.id].out));
 });
 if(!candidates.length){
  if(slot==='bowler'){
   const max=bowlerOverLimit(m),canStillBowl=matchPlayers(m,teamId).some(p=>!bowlerAtLimit(m,inn,p.id));
   return toast(max!==null&&!canStillBowl?`All bowlers have reached the ${max}-over limit; add a player to the bowling team.`:'No eligible different bowler is available; add a player to the bowling team.');
  }
  return toast('No eligible batters are available; add a player to the batting team.');
 }
 $('playerChangeTitle').textContent=slot==='bowler'?(automatic?'Select next bowler':'Change bowler'):automatic?'Select next batter':`Change ${slot==='striker'?'striker':'non-striker'}`;
 $('savePlayerChange').textContent=automatic?(slot==='bowler'?'Select bowler':'Select batter'):'Use player';
 $('playerChangeDialog').dataset.slot=slot;
 if(slot==='bowler')fillBowlerPick('playerChangeSelect',m,inn,candidates,m[slot]||'');
 else fillPlayerPick('playerChangeSelect',candidates,m[slot]||'');
 $('playerChangeDialog').showModal();
}
function openAddMatchPlayerDialog(fromStartingPlayers=false){
 const m=activeMatch();if(!m||m.status!=='live')return toast('Add players from a live match');
 $('matchPlayerTeam').innerHTML=m.teams.map(id=>`<option value="${esc(id)}">${esc(team(id)?.name||'Team')}</option>`).join('');
 const inn=getInnings(m);$('matchPlayerTeam').value=inn.batting;
 $('matchPlayerName').value='';$('matchPlayerRole').value='Batter';
 $('addMatchPlayerDialog').dataset.returnToStartingPlayers=fromStartingPlayers?'true':'false';
 if(fromStartingPlayers)$('startingPlayersDialog').close();
 $('addMatchPlayerDialog').showModal();
}
function saveMatchPlayer(){
 const m=activeMatch(),name=$('matchPlayerName').value.trim(),teamId=$('matchPlayerTeam').value;
 if(!m||m.status!=='live')return toast('Add players from a live match');
 if(!name||!m.teams.includes(teamId))return toast('Enter a player name and select a match team');
 m.squads=m.squads||{};
 const squad=m.squads[teamId]||matchPlayers(m,teamId).map(p=>p.id);
 if(squad.length>=15)return toast('A match squad can have at most 15 players');
 if(playersFor(teamId).some(p=>p.name.toLowerCase()===name.toLowerCase()))return toast('This player is already in the team roster');
 const player={id:uid(),name,teamId,role:$('matchPlayerRole').value,photo:'',stats:{runs:0,balls:0,wickets:0,matches:0}};
 state.players.push(player);squad.push(player.id);m.squads[teamId]=squad;
 const returnToStartingPlayers=$('addMatchPlayerDialog').dataset.returnToStartingPlayers==='true';
 save();renderScorer();$('addMatchPlayerDialog').close();toast(`${name} added to ${team(teamId)?.name||'the team'} and this match`);
 if(returnToStartingPlayers)openStartingPlayersDialog();
 else if(m.pendingSelections?.length)openNextPendingSelection();
}
function confirmPlayerChange(){
 const m=activeMatch();if(!m||m.status!=='live')return;
 const slot=$('playerChangeDialog').dataset.slot,id=$('playerChangeSelect').value,inn=getInnings(m);
 if(!['striker','non','bowler'].includes(slot))return;
 if(!id)return toast('Select a player');
 if(slot!=='bowler'){
 const other=slot==='striker'?m.non:m.striker;
 if(id===other)return toast('The batters must be different');
 if(inn.batters[id]?.out&&id!==m[slot])return toast('A dismissed batter cannot return');
 }
 if(!matchPlayers(m,slot==='bowler'?inn.bowling:inn.batting).some(p=>p.id===id))return toast('Select a player from the correct match team');
 if(slot==='bowler'&&m.pendingSelections?.[0]==='bowler'&&id===m.pendingPreviousBowler)return toast('Choose a different bowler for the new over');
 if(slot==='bowler'&&bowlerAtLimit(m,inn,id))return toast(`${playerName(id)} has reached the ${bowlerOverLimit(m)}-over limit`);
 m[slot]=id;
 if(slot==='striker'){
  m.strikerCardSlotA=m.striker;
 }else if(slot==='non'){
  m.nonCardSlotB=m.non;
 }
 if(m.pendingSelections?.[0]===slot){m.pendingSelections.shift();if(!m.pendingSelections.length){delete m.pendingSelections;delete m.pendingPreviousBowler}}
 save();renderScorer();$('playerChangeDialog').close();toast(`${slot==='bowler'?'Bowler':slot==='striker'?'Batter': 'Batter'} selected`);
 if(m.pendingSelections?.length)openNextPendingSelection();
}
function newInnings(bat,bowl){return {batting:bat,bowling:bowl,runs:0,wickets:0,legal:0,balls:[],batters:{},bowlers:{},fallOfWickets:[],extras:{wide:0,noball:0,bye:0,legbye:0,overthrow:0,penalty:0},partnership:0,partnershipBalls:0,wicketStreak:0,wicketStreakBowler:''}}
function getInnings(m){const inn=m.innings[m.current];if(!inn.extras)inn.extras={};if(!Object.prototype.hasOwnProperty.call(inn.extras,'overthrow'))inn.extras.overthrow=0;if(!Number.isFinite(inn.partnershipBalls))inn.partnershipBalls=0;if(!Array.isArray(inn.fallOfWickets))inn.fallOfWickets=[];return inn}
function bowlerOverLimit(m){
 const formatCaps={T10:2,T20:4,'ODI 50 Overs':10},formatCap=formatCaps[m.format];
 if(!formatCap)return null;
 const overs=Number(m.overs);
 return Number.isFinite(overs)&&overs>0?Math.min(formatCap,Math.ceil(overs/5)):formatCap;
}
function bowlerAtLimit(m,inn,id){const limit=bowlerOverLimit(m);return limit!==null&&(Number(inn.bowlers?.[id]?.legal)||0)>=limit*6}
function fillBowlerPick(id,m,inn,players,selected){
 const limit=bowlerOverLimit(m);
 const options=limit===null?players:players.map(p=>{const legal=Number(inn.bowlers?.[p.id]?.legal)||0;return {...p,optionLabel:`${p.name} — ${Math.floor(legal/6)}.${legal%6}/${limit} overs`}});
 fillPlayerPick(id,options,selected);
}
function batter(inn,id){if(!inn.batters[id])inn.batters[id]={runs:0,balls:0,fours:0,sixes:0,out:false,dismissal:''};return inn.batters[id]}
function bowler(inn,id){if(!inn.bowlers[id])inn.bowlers[id]={legal:0,runs:0,wickets:0,maidens:0,wides:0,noballs:0,hatTricks:0};return inn.bowlers[id]}
function snapshot(m){undoStack.push(JSON.stringify(m));if(undoStack.length>40)undoStack.shift()}
function addBall(runs,type='run',extraRuns=0,legal=true,offBat=false,noBallExtraType='bat',overthrowRunType='bat'){
 const m=activeMatch();if(!m||m.status!=='live'||m.inningsBreak)return;const inn=getInnings(m);
 if(!m.striker||!m.non||!m.bowler)return toast('Select striker, non-striker and bowler first');
 if(!['run','wide','noball','bye','legbye','overthrow','penalty'].includes(type))return toast('Unsupported scoring type');
 if(bowlerAtLimit(m,inn,m.bowler))return toast(`${playerName(m.bowler)} has reached the ${bowlerOverLimit(m)}-over limit`);
 snapshot(m);
 const bat=batter(inn,m.striker),bw=bowler(inn,m.bowler),previousBatterRuns=bat.runs;
 const noBallByes=type==='noball'&&['bye','legbye'].includes(noBallExtraType),overthrowByes=type==='overthrow'&&['bye','legbye'].includes(overthrowRunType);
 const total=type==='run'?runs:extraRuns+(['wide','noball'].includes(type)?1:0);
 const batRuns=type==='run'?runs:['noball','overthrow'].includes(type)&&offBat?extraRuns:0;
 if(type==='run'||(['noball','overthrow'].includes(type)&&offBat)){bat.runs+=batRuns;bat.balls++;if(batRuns===4)bat.fours++;if(batRuns===6)bat.sixes++}
 if(previousBatterRuns<50&&bat.runs>=50)queueCelebration('fifty','HALF CENTURY!',`${playerName(m.striker)} reaches ${bat.runs} runs`,'🏏');
 if(previousBatterRuns<100&&bat.runs>=100)queueCelebration('century','CENTURY!',`${playerName(m.striker)} reaches ${bat.runs} runs`,'💯');
 if(type==='noball'&&noBallByes){
  inn.extras.noball=(Number(inn.extras.noball)||0)+1;
  inn.extras[noBallExtraType]=(Number(inn.extras[noBallExtraType])||0)+extraRuns;
 }else if(type==='overthrow'&&overthrowByes){
  inn.extras[overthrowRunType]=(Number(inn.extras[overthrowRunType])||0)+extraRuns;
 }else if(type!=='run'&&!(type==='overthrow'&&offBat))inn.extras[type]=(Number(inn.extras[type])||0)+(type==='noball'&&offBat?1:total);
 if(type==='wide')bw.wides++;
 if(type==='noball')bw.noballs++;
 inn.runs+=total;inn.partnership+=total;
 inn.wicketStreak=0;inn.wicketStreakBowler='';
 if(noBallByes)bw.runs++;
 else if(type==='noball')bw.runs++;
 else if(type==='overthrow'){
  if(offBat)bw.runs+=extraRuns;
 }else if(type==='run'||type==='wide')bw.runs+=total;
 else if(!['bye','legbye','penalty'].includes(type))bw.runs+=total;
 if(legal){inn.legal++;bw.legal++}
 if(legal||(type==='noball'&&offBat))inn.partnershipBalls++;
 const extraRunType=noBallByes?noBallExtraType:overthrowByes?overthrowRunType:'';
 const ball={runs:batRuns,total,type,legal,over:Math.floor((inn.legal-(legal?1:0))/6),text:ballText(runs,type,total,extraRuns,extraRunType)};if(noBallByes)ball.noBallExtraType=noBallExtraType;if(overthrowByes)ball.overthrowRunType=overthrowRunType;inn.balls.push(ball);
 addCommentary(`${playerName(m.striker)}: ${ball.text}; score ${inn.runs}/${inn.wickets}`);
 const strikeRuns=type==='run'?runs:extraRuns;
 if(type!=='penalty'&&strikeRuns%2===1)[m.striker,m.non]=[m.non,m.striker];
 if(legal&&inn.legal%6===0)[m.striker,m.non]=[m.non,m.striker];
 const targetReached=m.current===1&&inn.runs>(m.innings[0]?.runs||0),overCompleted=legal&&inn.legal>0&&inn.legal%6===0;
 if(targetReached){m.status='completed';m.result=matchResult(m);celebrateMatchWin(m);toast(`Target reached. ${m.result}`)}
 else if(m.overs&&inn.legal>=m.overs*6)endInnings(false);
 else if(overCompleted&&m.status==='live'&&!m.inningsBreak){m.pendingSelections=m.pendingSelections||[];m.pendingPreviousBowler=m.bowler;m.bowler=null;m.pendingSelections.push('bowler')}
 save();renderScorer();
 if(targetReached)openPlayerOfMatchDialog();
 else if(m.pendingSelections?.length)openNextPendingSelection();
}
function ballText(r,t,total,extraRuns=0,extraRunType=''){if(t==='run')return r===0?'•':String(r);if(t==='wide')return `Wd${extraRuns?`+${extraRuns}`:''}`;if(t==='noball')return `Nb${extraRuns?`+${extraRuns}${extraRunType==='bye'?'B':extraRunType==='legbye'?'Lb':''}`:''}`;if(t==='bye')return `B${extraRuns}`;if(t==='legbye')return `Lb${extraRuns}`;if(t==='overthrow')return `Ov${extraRunType==='bye'?'B':extraRunType==='legbye'?'Lb':''}${extraRuns}`;return `P${total}`}
function deliver(r){addBall(r,'run',0,true)}
function extra(type){
 const m=activeMatch();if(!m)return;
 if(!m.striker||!m.non||!m.bowler)return toast('Select striker, non-striker and bowler first');
 if(type==='penalty'){addBall(0,'penalty',5,false);return}
 if(!['wide','noball','bye','legbye','overthrow'].includes(type))return toast('Unsupported extra type');
 pendingExtra=type;
 const labels={wide:'Wide',noball:'No Ball',bye:'Bye',legbye:'Leg Bye',overthrow:'Overthrow'};
 $('extraDialogTitle').textContent=`${labels[type]}: select runs`;
 $('extraDialogNote').textContent=type==='noball'?'One penalty run is added automatically. Choose whether completed runs came off the bat, as byes, or as leg byes, then select the runs. Bye and leg-bye runs are extras, not batter runs.':type==='overthrow'?'Choose Off the bat, Bye, or Leg Bye. Off-the-bat runs go to the batter; byes and leg byes are extras.':type==='wide'?'One penalty run is added automatically. Select completed runs.':'Select completed runs. They are recorded as extras and are not added to the batter.';
 $('noBallRunTypeField').classList.toggle('hidden',type!=='noball');
 $('noBallRunType').value='bat';
 $('overthrowRunTypeField').classList.toggle('hidden',type!=='overthrow');
 $('overthrowRunType').value='bat';
 document.querySelector('[data-extra-runs="5"]').classList.toggle('hidden',type!=='overthrow');
 $('extraDialog').showModal();
}
function recordExtraRuns(runs){
 const type=pendingExtra;if(!type)return;
 const noBallExtraType=type==='noball'?$('noBallRunType').value:'bat';
 const overthrowRunType=type==='overthrow'?$('overthrowRunType').value:'bat';
 const offBat=type==='noball'?noBallExtraType==='bat':type==='overthrow'&&overthrowRunType==='bat';
 pendingExtra=null;$('extraDialog').close();
 addBall(0,type,runs,['bye','legbye','overthrow'].includes(type),offBat,noBallExtraType,overthrowRunType);
}
function openWicketDialog(){
 const m=activeMatch();if(!m)return;const inn=getInnings(m);
 if(!m.striker||!m.non||!m.bowler)return toast('Select both batters and a bowler first');
 const needsIncoming=inn.wickets<9;
 const candidates=matchPlayers(m,inn.batting).filter(p=>p.id!==m.striker&&p.id!==m.non&&!inn.batters[p.id]);
 if(needsIncoming&&!candidates.length)return toast('No eligible next batter is available');
 fillPlayerPick('outBatter',matchPlayers(m,inn.batting).filter(p=>p.id===m.striker||p.id===m.non),m.striker);
 fillPlayerPick('dismissalFielder',matchPlayers(m,inn.bowling),'');
 $('dismissal').value='Bowled';updateWicketFields();
 $('wicketDialog').showModal();
}
function updateWicketFields(){
 const kind=$('dismissal').value;
 $('runOutBatterField').classList.toggle('hidden',kind!=='Run Out');
 $('dismissalFielderField').classList.toggle('hidden',!['Caught','Run Out','Stumped'].includes(kind));
}
function confirmWicket(){
 const m=activeMatch();if(!m)return;
 const kind=$('dismissal').value,inn=getInnings(m),outId=kind==='Run Out'?$('outBatter').value:m.striker;
 const fielderId=$('dismissalFielder').value||null;
 if(!outId)return toast('Select the batter who was dismissed');
 if(fielderId&&!matchPlayers(m,inn.bowling).some(p=>p.id===fielderId))return toast('Select a fielder from the opposition');
 $('wicketDialog').close();wicket(kind,outId,null,fielderId);
}
function wicket(kind,outId,_nextBatter=null,fielderId=null){
 const m=activeMatch();if(!m||m.inningsBreak)return;const inn=getInnings(m);
 if(!m.striker||!m.non||!m.bowler)return toast('Select both batters and a bowler first');
 if(bowlerAtLimit(m,inn,m.bowler))return toast(`${playerName(m.bowler)} has reached the ${bowlerOverLimit(m)}-over limit`);
 if(outId!==m.striker&&outId!==m.non)return toast('Select a batter currently at the crease');
 const retiredHurt=kind==='Retired Hurt';
 const timedOut=kind==='Timed Out';
 if(retiredHurt){
   snapshot(m);
   const retired=batter(inn,outId);
   retired.out=false;retired.dismissal='Retired Hurt';
   const outSlot=outId===m.striker?'striker':'non';
   m[outSlot]=null;
   m.pendingSelections=m.pendingSelections||[];m.pendingSelections.push(outSlot);
   save();renderScorer();toast('Batter retired hurt; wicket not counted');
   if(m.pendingSelections?.length)openNextPendingSelection();
   return;
 }
 const needsIncoming=inn.wickets<9;
 const candidates=matchPlayers(m,inn.batting).filter(p=>p.id!==m.striker&&p.id!==m.non&&!inn.batters[p.id]);
 if(needsIncoming&&!candidates.length)return toast('No eligible batter is available; add a player to the batting team before recording this wicket.');
 snapshot(m);
 const outSlot=outId===m.striker?'striker':'non';
 const b=batter(inn,outId),bw=bowler(inn,m.bowler),bowlerCredited=!['Run Out','Retired Out','Timed Out','Retired Hurt','Obstructing the Field'].includes(kind);b.out=true;b.dismissal=kind;b.dismissalFielder=fielderId||'';b.dismissalBowler=bowlerCredited?m.bowler:'';b.balls++;
 inn.wickets++;inn.partnership=0;inn.partnershipBalls=0;
 if(!Array.isArray(inn.fallOfWickets))inn.fallOfWickets=[];
 inn.fallOfWickets.push({runs:inn.runs,wickets:inn.wickets});
 if(bowlerCredited){
  bw.wickets++;
  inn.wicketStreak=inn.wicketStreakBowler===m.bowler?(inn.wicketStreak||0)+1:1;
  inn.wicketStreakBowler=m.bowler;
  if(inn.wicketStreak===3){bw.hatTricks=(Number(bw.hatTricks)||0)+1;queueCelebration('hattrick','HAT-TRICK!',`${playerName(m.bowler)} takes three wickets in a row`,'🎩')}
  if(bw.wickets===5)queueCelebration('fiveWicket','FIVE-WICKET HAUL!',`${playerName(m.bowler)} has taken 5 wickets`,'🎯');
 }else{inn.wicketStreak=0;inn.wicketStreakBowler=''}
 inn.balls.push({runs:0,total:0,type:'wicket',legal:true,text:'W'});inn.legal++;bw.legal++;
 addCommentary(`${playerName(outId)}: ${dismissalText(b)}. Wicket ${inn.wickets}.`);
 if(outSlot==='striker')m.striker=null;else m.non=null;
 if(inn.wickets>=10)endInnings(false);
 else{
  m.pendingSelections=m.pendingSelections||[];m.pendingSelections.push(outSlot);
  if(inn.legal%6===0){m.pendingPreviousBowler=m.bowler;m.bowler=null;m.pendingSelections.push('bowler')}
 }
 save();renderScorer();toast('Wicket recorded');
 if(m.pendingSelections?.length)openNextPendingSelection();
}
function undo(){const m=activeMatch();if(!m||!undoStack.length)return toast('Nothing to undo');const prev=JSON.parse(undoStack.pop());Object.assign(m,prev);save();renderScorer();toast('Last action undone')}
function endInnings(ask=true){
 const m=activeMatch();if(!m||m.status!=='live'||m.inningsBreak)return;const inn=getInnings(m);
 if(ask&&!confirm('End this innings?'))return;
 let completed=false;
 if(m.current===0){m.inningsBreak=true;toast('First innings saved. Start the second innings when ready.')}
 else{m.status='completed';m.result=matchResult(m);completed=true;celebrateMatchWin(m);toast('Match completed')}
 save();renderScorer();
 if(completed)openPlayerOfMatchDialog();
}
function startSecondInnings(followOn=false){
 const m=activeMatch();if(!m||m.status!=='live'||!m.inningsBreak||m.current!==0)return toast('The first innings is not ready to close');
 const first=getInnings(m);m.innings.push(newInnings(first.bowling,first.batting));m.current=1;m.inningsBreak=false;m.striker=null;m.non=null;m.bowler=null;
 if(followOn){
  m.innings[1]=newInnings(first.batting,first.bowling);
  m.followOn=true;
 }
  delete m.strikerCardSlotA;delete m.nonCardSlotB;
 save();renderScorer();openStartingPlayersDialog();
}
function matchResult(m){const a=m.innings[0]?.runs||0,b=m.innings[1]?.runs||0;if(a===b)return 'Match tied';return b>a?`${team(m.innings[1].batting)?.name||'Team'} won`:`${team(m.innings[0].batting)?.name||'Team'} won`}
function celebrateMatchWin(m){if(m.result&&m.result!=='Match tied')queueCelebration('win','MATCH WON!',m.result,'🏆')}
function finishMatch(){const m=activeMatch();if(!m||m.status!=='live')return;if(!confirm('Finish this match now?'))return;m.status='completed';m.result=matchResult(m);celebrateMatchWin(m);save();page('scorer');openPlayerOfMatchDialog()}
function playerOfMatchPlayers(m){
 const ids=(m.teams||[]).flatMap(id=>matchPlayers(m,id).map(p=>p.id));
 return [...new Set(ids)].map(id=>state.players.find(p=>p.id===id)).filter(Boolean);
}
function openPlayerOfMatchDialog(){
 const m=activeMatch();if(!m||m.status!=='completed')return;
 const players=playerOfMatchPlayers(m);
 if(!players.length)return toast('No players are available for Player of the Match');
 fillPlayerPick('playerOfMatchSelect',players.map(player=>({...player,optionLabel:`${player.name} — ${team(player.teamId)?.name||'Team'}`})),m.playerOfMatch||'');
 $('playerOfMatchDialog').showModal();
}
function savePlayerOfMatch(){
 const m=activeMatch();if(!m||m.status!=='completed')return;
 const id=$('playerOfMatchSelect').value;
 if(!playerOfMatchPlayers(m).some(p=>p.id===id))return toast('Select a player from this match');
 m.playerOfMatch=id;save();renderScorer();$('playerOfMatchDialog').close();toast(`${playerName(id)} selected as Player of the Match`);
}
function autoSelectPlayerOfMatch(){
 const m=activeMatch();if(!m||m.status!=='completed')return;
 const players=playerOfMatchPlayers(m),stats=new Map(players.map(p=>[p.id,{runs:0,wickets:0,played:false}]));
 (m.innings||[]).forEach(inn=>{
  Object.entries(inn.batters||{}).forEach(([id,b])=>{const s=stats.get(id);if(s){s.runs+=Number(b.runs)||0;s.played=true}});
  Object.entries(inn.bowlers||{}).forEach(([id,b])=>{const s=stats.get(id);if(s){s.wickets+=Number(b.wickets)||0;s.played=true}});
 });
 const candidates=players.filter(p=>stats.get(p.id)?.played);
 if(!candidates.length)return toast('No recorded player stats to auto-select');
 candidates.sort((a,b)=>{
  const first=stats.get(a.id),second=stats.get(b.id);
  return (second.runs+20*second.wickets)-(first.runs+20*first.wickets)||second.wickets-first.wickets||second.runs-first.runs||a.name.localeCompare(b.name);
 });
 const id=candidates[0].id;
 m.playerOfMatch=id;save();renderScorer();$('playerOfMatchDialog').close();toast(`${playerName(id)} auto-selected as Player of the Match`);
}
function renderScorer(){const m=activeMatch();if(!m)return;const inn=getInnings(m),a=team(inn.batting),b=team(inn.bowling),inningsBreak=m.status==='live'&&m.current===0&&m.inningsBreak===true,liveChase=m.status==='live'&&m.current===1;$('scorerTitle').textContent=m.title;$('matchMeta').textContent=[matchFormatLabel(m),m.venue,m.date].filter(Boolean).join(' • ');$('addMatchPlayer').classList.toggle('hidden',m.status!=='live'||inningsBreak);$('scorer').classList.toggle('innings-break',inningsBreak);$('inningsBreakNotice').classList.toggle('hidden',!inningsBreak);$('inningsBreakSummary').textContent=inningsBreak?`${a?.name||'Batting team'} finished on ${inn.runs}/${inn.wickets} (${Math.floor(inn.legal/6)}.${inn.legal%6} overs). This innings is saved. Start the second innings when ready.`:'';$('inningsLabel').textContent=`${m.current+1}${m.current===0?'st':'nd'} Innings • ${a?.name||''} batting`;$('scoreRuns').textContent=inn.runs;$('scoreWkts').textContent=inn.wickets;$('oversText').textContent=`${Math.floor(inn.legal/6)}.${inn.legal%6}${m.overs?` / ${m.overs}`:''} overs`;$('runRate').textContent=inn.legal?(inn.runs/(inn.legal/6)).toFixed(2):'0.00';
 const target=liveChase?(m.innings[0].runs+1):null;$('targetText').textContent=target?`Target ${target} • Need ${Math.max(0,target-inn.runs)} from ${m.overs?Math.max(0,m.overs*6-inn.legal):'—'} balls`:'';$('targetText').classList.toggle('hidden',!target);
 const projected=m.current===0&&m.status==='live'&&m.overs?Math.round((inn.legal?inn.runs/(inn.legal/6):0)*m.overs):null;$('projectedScoreText').textContent=projected===null?'':`Projected score: ${projected}`;$('projectedScoreText').classList.toggle('hidden',projected===null);
 $('viewFirstInnings').classList.toggle('hidden',!m.innings?.[1]);
 const bs=inn.batters[m.striker]||{runs:0,balls:0,fours:0,sixes:0},ns=inn.batters[m.non]||{runs:0,balls:0,fours:0,sixes:0},bo=inn.bowlers[m.bowler]||{runs:0,wickets:0,legal:0,maidens:0};
 const batterCard=(id,stats,isStrike)=>{
  const pl=state.players.find(p=>p.id===id),photo=pl?.photo||'',slot=isStrike?'striker':'non',role=isStrike?'striker':'non-striker',sr=stats.balls?(stats.runs/stats.balls*100).toFixed(1):'0.0';
  return `<article class="batter-card ${isStrike?'is-striker':''}" data-player-slot="${slot}" role="button" tabindex="0" aria-label="Change ${role}"><div class="player-photo-wrap">${photo?`<img class="live-player-photo" src="${photo}" alt="">`:`<div class="live-player-photo photo-placeholder">${esc((pl?.name||'?').slice(0,1).toUpperCase())}</div>`}${isStrike?'<span class="strike-star">★</span>':''}</div><div class="batter-details"><small>${isStrike?'STRIKER':'NON-STRIKER'}</small><b>${esc(pl?.name||'Select batsman')}</b><strong>${stats.runs} <small>(${stats.balls})</small></strong><span>SR ${sr}</span></div></article>`;
 };
 const bowlerPhoto=state.players.find(p=>p.id===m.bowler)?.photo||'';const economy=bo.legal?(bo.runs/(bo.legal/6)).toFixed(2):'0.00',bowlerLimit=bowlerOverLimit(m),bowlerOvers=`${Math.floor(bo.legal/6)}.${bo.legal%6}${bowlerLimit===null?'':`/${bowlerLimit}`} overs`;
 const leftId=m.strikerCardSlotA||m.striker||m.non;
 const rightId=m.nonCardSlotB||(leftId===m.striker?m.non:m.striker)||m.non;
 const leftStats=inn.batters[leftId]||{runs:0,balls:0,fours:0,sixes:0};
 const rightStats=inn.batters[rightId]||{runs:0,balls:0,fours:0,sixes:0};
 $('advancedPlayers').innerHTML=`<div class="batter-pair">${batterCard(leftId,leftStats,leftId===m.striker)}${batterCard(rightId,rightStats,rightId===m.striker)}</div><article class="bowler-card" data-player-slot="bowler" role="button" tabindex="0" aria-label="Change bowler"><div>${bowlerPhoto?`<img class="live-bowler-photo" src="${bowlerPhoto}" alt="">`:'<div class="live-bowler-photo photo-placeholder">🏏</div>'}</div><div><small>BOWLER</small><b>${esc(playerName(m.bowler))}</b><span>${bowlerOvers} · ${bo.maidens||0} M · ${bo.runs} R · ${bo.wickets} W · Econ ${economy}</span></div></article>`;
 document.querySelectorAll('#advancedPlayers [data-player-slot]').forEach(card=>{
  card.onclick=()=>openPlayerChangeDialog(card.dataset.playerSlot);
  card.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();openPlayerChangeDialog(card.dataset.playerSlot)}};
 });
 const rrr=liveChase&&m.overs&&inn.legal<m.overs*6?((Math.max(0,target-inn.runs))/((m.overs*6-inn.legal)/6)).toFixed(2):'—';
 $('liveInsights').innerHTML=`${liveChase?`<div><small>REQUIRED RR</small><b>${rrr}</b></div>`:''}<div><small>PARTNERSHIP</small><b>${inn.partnership||0} (${inn.partnershipBalls||0} balls)</b></div><div><small>SINCE LAST BOUNDARY</small><b>${sinceLastBoundary(inn)}</b></div>`;
 document.querySelector('.scoring-layout')?.classList.toggle('compact-scoring',state.settings.scoringLayout==='compact');$('normalLayoutBtn')?.classList.toggle('active',state.settings.scoringLayout!=='compact');$('compactLayoutBtn')?.classList.toggle('active',state.settings.scoringLayout==='compact');
 $('playerOfMatchBtn').classList.toggle('hidden',m.status!=='completed');
 $('playerOfMatchBtn').textContent=m.playerOfMatch?'Change Player of the Match':'Select Player of the Match';
 $('shareScorecard').classList.toggle('hidden',m.status!=='completed');
 $('scoringLayout').classList.toggle('hidden',inningsBreak||m.status!=='live');
 $('overByOverPanel').classList.toggle('hidden',m.status!=='completed');if(m.status==='completed')renderOverByOver(m);
 renderScorecard(inn);
 renderFallOfWickets(inn);
 renderLiveCommentary(inn);
 const first= m.innings?.[0];
 const followEligible=inningsBreak&&(m.format==='Test Match'||m.matchType==='Official')&&first;
 $('followOnSecondInnings').classList.toggle('hidden',!followEligible);
}
function manualChangeStrike(){const m=activeMatch();if(!m||!m.striker||!m.non)return toast('Select both batsmen first');snapshot(m);[m.striker,m.non]=[m.non,m.striker];save();renderScorer();toast('Strike changed')}
function setScoringLayout(mode){state.settings.scoringLayout=mode;save();renderScorer();toast(mode==='compact'?'Compact scoring enabled':'Normal scoring enabled')}
function matchPlayers(m,teamId){const ids=m.squads?.[teamId];return (ids?ids.map(id=>state.players.find(p=>p.id===id)):playersFor(teamId)).filter(p=>p&&p.teamId===teamId)}
function fillPlayerPick(id,arr,selected){
 const select=$(id),label=select.closest('label'),items=arr.map(p=>({id:p.id,name:p.name,teamName:team(p.teamId)?.name||'',role:p.role||'',optionLabel:p.optionLabel||p.name}));
 let search=label.querySelector('.player-option-search');
 if(!search){search=document.createElement('input');search.type='search';search.className='player-option-search';search.autocomplete='off';search.setAttribute('aria-controls',id);label.insertBefore(search,select)}
 if(!select.dataset.searchSelectionTracking){select.addEventListener('change',()=>{select.dataset.lastPlayerSelection=select.value});select.dataset.searchSelectionTracking='1'}
 const teams=[...new Set(items.map(item=>item.teamName).filter(Boolean))],placeholder=teams.length===1?`Search ${teams[0]} players`:'Search players';
 search.placeholder=placeholder;search.setAttribute('aria-label',placeholder);select.setAttribute('aria-label',teams.length===1?`Player from ${teams[0]}`:'Player');search.value='';
 const renderOptions=(query,preferred='')=>{
  const term=query.trim().toLowerCase(),matches=term?items.filter(item=>`${item.name} ${item.teamName} ${item.role}`.toLowerCase().includes(term)):items;
  select.innerHTML='<option value="">Select player</option>'+matches.map(item=>`<option value="${esc(item.id)}">${esc(item.optionLabel)}</option>`).join('')+(term&&!matches.length?'<option value="" disabled>No matching players</option>':'');
  select.value=matches.some(item=>item.id===preferred)?preferred:'';
 };
 select.dataset.lastPlayerSelection=items.some(item=>item.id===selected)?selected:'';
 search.oninput=()=>renderOptions(search.value,select.value||select.dataset.lastPlayerSelection||'');
 renderOptions('',selected);
}
function playerName(id){return state.players.find(p=>p.id===id)?.name||'Not selected'}
function dismissalText(stats){
 if(!stats.out)return 'not out';
 const kind=stats.dismissal||'out',bowler=stats.dismissalBowler?playerName(stats.dismissalBowler):'',fielder=stats.dismissalFielder?playerName(stats.dismissalFielder):'';
 if(kind==='Run Out')return fielder?`run out (${fielder})`:'run out';
 if(kind==='Caught')return fielder&&bowler?`c ${fielder} b ${bowler}`:fielder?`c ${fielder}`:bowler?`Caught b ${bowler}`:'Caught';
 if(kind==='Stumped')return fielder&&bowler?`st ${fielder} b ${bowler}`:fielder?`st ${fielder}`:bowler?`Stumped b ${bowler}`:'Stumped';
 if(kind==='Bowled')return bowler?`b ${bowler}`:'Bowled';
 if(kind==='LBW')return bowler?`lbw b ${bowler}`:'LBW';
 if(kind==='Hit Wicket')return bowler?`hit wicket b ${bowler}`:'Hit Wicket';
 return kind;
}
function renderScorecard(inn,targetId='scorecard'){const rows=Object.entries(inn.batters).map(([id,s])=>`<tr><td>${esc(playerName(id))}</td><td>${s.runs}</td><td>${s.balls}</td><td>${s.fours}</td><td>${s.sixes}</td><td>${s.balls?(s.runs/s.balls*100).toFixed(1):'0.0'}</td><td>${esc(dismissalText(s))}</td></tr>`).join('');const br=Object.entries(inn.bowlers).map(([id,s])=>`<tr><td>${esc(playerName(id))}</td><td>${Math.floor(s.legal/6)}.${s.legal%6}</td><td>${s.maidens}</td><td>${s.runs}</td><td>${s.wickets}</td><td>${s.legal?(s.runs/(s.legal/6)).toFixed(2):'0.00'}</td></tr>`).join('');const m=activeMatch(),award=m?.playerOfMatch?`<p class="player-of-match-award"><b>Player of the Match:</b> ${esc(playerName(m.playerOfMatch))}</p>`:'';$(targetId).innerHTML=`<h3>${esc(team(inn.batting)?.name||'Batting')} — ${inn.runs}/${inn.wickets}</h3><div class="table-wrap"><table><thead><tr><th>Batter</th><th>R</th><th>B</th><th>4s</th><th>6s</th><th>SR</th><th>Dismissal</th></tr></thead><tbody>${rows||'<tr><td colspan="7">No batting data yet</td></tr>'}</tbody></table></div><h3>Bowling</h3><div class="table-wrap"><table><thead><tr><th>Bowler</th><th>O</th><th>M</th><th>R</th><th>W</th><th>Econ</th></tr></thead><tbody>${br||'<tr><td colspan="6">No bowling data yet</td></tr>'}</tbody></table></div><p class="hint">Extras: ${Object.entries(inn.extras).map(([k,v])=>`${k} ${v}`).join(' • ')}</p>${award}`}
function renderFallOfWickets(inn){
 const box=$('fallOfWickets');if(!box)return;
 const wickets=(inn.fallOfWickets||[]).map(item=>`${item.runs}/${item.wickets}`);
 box.classList.toggle('hidden',wickets.length===0);
 box.innerHTML=wickets.length?`<h3>Fall of Wickets</h3><div class="fall-of-wicket-list">${wickets.map(value=>`<span>${esc(value)}</span>`).join('')}</div>`:'';
}
function renderLiveCommentary(inn){
 const box=$('liveCommentary');if(!box)return;
 const entries=Array.isArray(inn.commentary)?inn.commentary.slice(-12).reverse():[];
 box.classList.toggle('hidden',entries.length===0);
 box.innerHTML=entries.length?`<h3>Commentary</h3>${entries.map(entry=>`<p class="hint"><b>${entry.kind==='manual'?'Manual':'Auto'}:</b> ${esc(entry.text)}</p>`).join('')}`:'';
}
function addCommentary(text,kind='auto'){
 if(state.settings.commentary===false)return;
 const inn=getInnings(activeMatch());inn.commentary=Array.isArray(inn.commentary)?inn.commentary:[];
 inn.commentary.push({text:String(text),kind,at:Date.now()});
 if(inn.commentary.length>200)inn.commentary.shift();
}
function addManualCommentary(){
 const input=$('manualCommentaryInput'),text=input.value.trim();
 if(!text)return toast('Enter commentary text');
 addCommentary(text,'manual');save();input.value='';toast('Commentary added');
}
function sinceLastBoundary(inn){
 const balls=Array.isArray(inn.balls)?inn.balls:[];
 let lastBoundary=-1;
 for(let i=balls.length-1;i>=0;i--)if(Number(balls[i].runs)===4||Number(balls[i].runs)===6){lastBoundary=i;break}
 const since=balls.slice(lastBoundary+1);
 const runs=since.reduce((sum,ball)=>sum+(Number(ball.total)||0),0);
 const legalBalls=since.filter(ball=>ball.legal).length;
 return `${legalBalls} balls`;
}
function openShareScorecardDialog(){
 if(activeMatch()?.status!=='completed')return toast('Scorecards can be shared after the match is complete');
 $('shareScorecardDialog').showModal();
}
function openFirstInningsDialog(){const m=activeMatch();if(!m?.innings?.[0])return toast('First innings scorecard is unavailable');renderScorecard(m.innings[0],'firstInningsScorecard');$('firstInningsDialog').showModal()}
function renderOverByOver(m){
 $('overByOverContent').innerHTML=(m.innings||[]).map((inn,index)=>{
  const overs=new Map();let legalBefore=0;
  (inn.balls||[]).forEach(ball=>{const over=Number.isInteger(ball.over)&&ball.over>=0?ball.over:Math.floor(legalBefore/6);if(!overs.has(over))overs.set(over,[]);overs.get(over).push(ball);if(ball.legal)legalBefore++});
  const rows=[...overs.entries()].sort((a,b)=>a[0]-b[0]).map(([over,balls])=>`<div class="over-by-over-row"><b>Over ${over+1}</b><div>${balls.map(ball=>`<span class="over-pill">${esc(ball.text)}</span>`).join('')}</div></div>`).join('');
  return `<section class="innings-over-summary"><h4>${index+1}${index===0?'st':'nd'} Innings · ${esc(team(inn.batting)?.name||'Batting')} ${inn.runs}/${inn.wickets}</h4>${rows||'<p class="hint">No deliveries recorded.</p>'}</section>`;
 }).join('');
}
function scorecardSvg(m,innings=m.innings||[]){
 const width=1200,elements=[],allInnings=m.innings||[];
 const text=(x,y,value,size=15,color='#eff8f1',weight=400)=>`<text x="${x}" y="${y}" fill="${color}" font-family="Arial,sans-serif" font-size="${size}" font-weight="${weight}">${esc(value)}</text>`;
 const line=y=>`<path d="M40 ${y}H1160" stroke="#1b3d59" stroke-width="1"/>`;
 const heading=(label,y)=>{elements.push(text(45,y,label,21,'#28e7ff',700));return y+31};
 const ordinal=index=>{const number=index+1,suffix=number%100>=11&&number%100<=13?'th':number%10===1?'st':number%10===2?'nd':number%10===3?'rd':'th';return `${number}${suffix}`};
 const totalOvers=inn=>`${Math.floor((Number(inn.legal)||0)/6)}.${(Number(inn.legal)||0)%6}`;
 const result=m.result||(m.current>0?`Target ${Number(allInnings[0]?.runs||0)+1}`:'In progress');
 const summaryItems=allInnings.map((inn,index)=>({inn,label:`${ordinal(index)} innings`,name:team(inn.batting)?.name||'Batting'}));
 const represented=new Set(allInnings.map(inn=>inn.batting));
 (m.teams||[]).filter(id=>!represented.has(id)).forEach(id=>summaryItems.push({label:'Yet to bat',name:team(id)?.name||'Team'}));
 elements.push(`<rect width="${width}" height="100%" fill="#061226"/>`);
 elements.push(text(45,53,m.title||'Cricket match',31,'#eff8f1',700));
 elements.push(text(45,82,[matchFormatLabel(m),m.venue,m.date].filter(Boolean).join(' · '),15,'#9bb8cc'));
 elements.push(text(45,112,`RESULT · ${result}`,16,'#20d66b',700));
 const toss=m.toss?`Toss · ${team(m.toss.winner)?.name||'Team'} won and chose to ${m.toss.decision==='bowl'?'bowl':'bat'}`:'';
 if(toss)elements.push(text(45,139,toss,13,'#9bb8cc'));
 let y=summaryItems.length?158:148;
 const cardWidth=548,cardHeight=68;
 summaryItems.forEach((item,index)=>{
  const column=index%2,row=Math.floor(index/2),x=40+column*560,top=y+row*78;
  elements.push(`<rect x="${x}" y="${top}" width="${cardWidth}" height="${cardHeight}" rx="12" fill="#0b2943" stroke="#1d5a77"/>`);
  elements.push(text(x+18,top+24,`${item.label} · ${item.name}`,13,'#28e7ff',700));
  if(item.inn)elements.push(text(x+18,top+53,`${item.inn.runs}/${item.inn.wickets}   •   ${totalOvers(item.inn)} overs`,21,'#eff8f1',700));
  else elements.push(text(x+18,top+53,'Yet to bat',18,'#9bb8cc',700));
 });
 if(summaryItems.length)y+=Math.ceil(summaryItems.length/2)*78+20;
 else y+=12;
 innings.forEach(inn=>{
  const index=Math.max(0,allInnings.indexOf(inn)),rowsBatter=Object.entries(inn.batters||{}),notOutPlayers=(m.squads?.[inn.batting]||[]).filter(id=>!inn.batters?.[id]).map(id=>[id,{runs:0,balls:0,fours:0,sixes:0,didNotBat:true}]),battingRows=[...rowsBatter,...notOutPlayers],rowsBowler=Object.entries(inn.bowlers||{});
  const battingName=team(inn.batting)?.name||'Batting',runRate=inn.legal?(inn.runs/(inn.legal/6)).toFixed(2):'0.00';
  elements.push(`<rect x="35" y="${y-15}" width="1130" height="54" rx="12" fill="#0b2943" stroke="#1d5a77"/>`);
  elements.push(text(55,y+9,`${ordinal(index).toUpperCase()} INNINGS · ${battingName.toUpperCase()}`,17,'#28e7ff',700));
  elements.push(text(55,y+31,`${inn.runs}/${inn.wickets}   •   ${totalOvers(inn)} overs   •   Run rate ${runRate}${index===1&&allInnings[0]?`   •   Target ${(Number(allInnings[0].runs)||0)+1}`:''}`,15,'#eff8f1',700));
  y+=68;
  y=heading('Batting',y);
  elements.push(text(50,y,'BATTER',12,'#9bb8cc',700),text(570,y,'R',12,'#9bb8cc',700),text(640,y,'B',12,'#9bb8cc',700),text(710,y,'4s',12,'#9bb8cc',700),text(780,y,'6s',12,'#9bb8cc',700),text(850,y,'SR',12,'#9bb8cc',700),text(930,y,'DISMISSAL',12,'#9bb8cc',700));
  y+=13;elements.push(line(y));y+=27;
  if(!battingRows.length){elements.push(text(50,y,'No batting data recorded',14,'#668399'));y+=31;elements.push(line(y));y+=9}
  battingRows.forEach(([id,s])=>{
   elements.push(text(50,y,playerName(id),14),text(570,y,s.didNotBat?'—':s.runs||0,14),text(640,y,s.didNotBat?'—':s.balls||0,14),text(710,y,s.didNotBat?'—':s.fours||0,14),text(780,y,s.didNotBat?'—':s.sixes||0,14),text(850,y,s.didNotBat?'—':s.balls?(s.runs/s.balls*100).toFixed(1):'0.0',14),text(930,y,s.didNotBat?'Did not bat':dismissalText(s),13,'#9bb8cc'));
   y+=28;elements.push(line(y));y+=8;
  });
  const extras=inn.extras||{},extraTotal=Object.values(extras).reduce((sum,value)=>sum+(Number(value)||0),0);
  const extrasDetail=[['Wides',extras.wide],['No balls',extras.noball],['Byes',extras.bye],['Leg byes',extras.legbye],['Overthrows',extras.overthrow],['Penalty',extras.penalty]].map(([label,value])=>`${label} ${Number(value)||0}`).join(' · ');
  y+=7;elements.push(text(50,y,`Extras ${extraTotal}  (${extrasDetail})`,13,'#9bb8cc'));y+=32;
  y=heading('Bowling',y);
  elements.push(text(50,y,'BOWLER',12,'#9bb8cc',700),text(700,y,'O',12,'#9bb8cc',700),text(790,y,'M',12,'#9bb8cc',700),text(880,y,'R',12,'#9bb8cc',700),text(970,y,'W',12,'#9bb8cc',700),text(1060,y,'ECON',12,'#9bb8cc',700));
  y+=13;elements.push(line(y));y+=27;
  if(!rowsBowler.length){elements.push(text(50,y,'No bowling data recorded',14,'#668399'));y+=31;elements.push(line(y));y+=9}
  rowsBowler.forEach(([id,s])=>{
   const legal=Number(s.legal)||0,economy=legal?(s.runs/(legal/6)).toFixed(2):'0.00';
   elements.push(text(50,y,playerName(id),14),text(700,y,`${Math.floor(legal/6)}.${legal%6}`,14),text(790,y,s.maidens||0,14),text(880,y,s.runs||0,14),text(970,y,s.wickets||0,14),text(1060,y,economy,14,'#9bb8cc'));
   y+=28;elements.push(line(y));y+=8;
  });
  y+=35;
 });
 if(m.playerOfMatch){y+=8;elements.push(text(45,y,`PLAYER OF THE MATCH · ${playerName(m.playerOfMatch)}`,17,'#20d66b',700));y+=34}
 y+=20;elements.push(text(45,y,'CRICDAIRY · Official match scorecard',11,'#668399',400));
 const height=y+28;
 return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${elements.join('')}</svg>`;
}
function downloadScoreImage(){
 const m=activeMatch();if(!m)return toast('Open a match first');
 if(m.status!=='completed')return toast('Scorecards can be shared after the match is complete');
 const url=URL.createObjectURL(new Blob([scorecardSvg(m)],{type:'image/svg+xml;charset=utf-8'})),image=new Image();
 image.onload=()=>{
  const scale=2,canvas=document.createElement('canvas');canvas.width=image.naturalWidth*scale;canvas.height=image.naturalHeight*scale;
  const context=canvas.getContext('2d');
  if(!context){URL.revokeObjectURL(url);return toast('Could not create the score image')}
  context.scale(scale,scale);context.drawImage(image,0,0);
  canvas.toBlob(blob=>{
   URL.revokeObjectURL(url);
   if(!blob)return toast('Could not create the score image');
   if(scoreImageUrl)URL.revokeObjectURL(scoreImageUrl);
   const filename=(m.title||'match').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'match';
   scoreImageBlob=blob;scoreImageFilename=`${filename}-scorecard.png`;scoreImageUrl=URL.createObjectURL(blob);$('scoreImagePreview').src=scoreImageUrl;$('saveScoreImage').href=scoreImageUrl;$('saveScoreImage').download=scoreImageFilename;$('scoreImageDialog').showModal();
  },'image/png');
 };
 image.onerror=()=>{URL.revokeObjectURL(url);toast('Could not render the score image')};
 image.src=url;
}
async function shareScoreImage(){
 if(activeMatch()?.status!=='completed')return toast('Scorecards can be shared after the match is complete');
 if(!scoreImageBlob)return toast('Preview a scorecard first');
 if(!navigator.share||!navigator.canShare)return toast('Direct image sharing is not available here. Save the PNG and share it from your device.');
 const m=activeMatch();
 try{
  const file=new File([scoreImageBlob],scoreImageFilename,{type:'image/png'});
  if(!navigator.canShare({files:[file]}))return toast('This browser cannot share PNG files. Save the image and share it from your device.');
  await navigator.share({files:[file],title:m?.title||'Cricket scorecard',text:'Cricket scorecard'});
  toast('Scorecard shared');
 }catch(error){
  if(error.name==='AbortError')return;
  toast(`Could not share scorecard: ${error.message}`);
 }
}
function concatBytes(parts){const length=parts.reduce((sum,part)=>sum+part.length,0),result=new Uint8Array(length);let offset=0;parts.forEach(part=>{result.set(part,offset);offset+=part.length});return result}
function pdfFromJpegs(pages){
 const encoder=new TextEncoder(),ascii=value=>encoder.encode(value),pageWidth=595,pageHeight=842;
 const pageIds=pages.map((_,index)=>3+index*3),objects=[
  [ascii('<< /Type /Catalog /Pages 2 0 R >>')],
  [ascii(`<< /Type /Pages /Kids [${pageIds.map(id=>`${id} 0 R`).join(' ')}] /Count ${pages.length} >>`)]
 ];
 pages.forEach((page,index)=>{
  const pageId=pageIds[index],contentId=pageId+1,imageId=pageId+2,scale=Math.min(535/page.width,782/page.height),imageWidth=page.width*scale,imageHeight=page.height*scale,x=(pageWidth-imageWidth)/2,y=(pageHeight-imageHeight)/2;
  const content=ascii(`q\n${imageWidth.toFixed(2)} 0 0 ${imageHeight.toFixed(2)} ${x.toFixed(2)} ${y.toFixed(2)} cm\n/Im0 Do\nQ\n`);
  objects.push(
   [ascii(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /XObject << /Im0 ${imageId} 0 R >> >> /Contents ${contentId} 0 R >>`)],
   [ascii(`<< /Length ${content.length} >>\nstream\n`),content,ascii('endstream')],
   [ascii(`<< /Type /XObject /Subtype /Image /Width ${page.width} /Height ${page.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.jpeg.length} >>\nstream\n`),page.jpeg,ascii('\nendstream')]
  );
 });
 const parts=[ascii('%PDF-1.4\n')],offsets=[0];let offset=parts[0].length;
 objects.forEach((object,index)=>{offsets.push(offset);const bytes=concatBytes([ascii(`${index+1} 0 obj\n`),...object,ascii('\nendobj\n')]);parts.push(bytes);offset+=bytes.length});
 const xrefOffset=offset,xref=`xref\n0 ${offsets.length}\n0000000000 65535 f \n${offsets.slice(1).map(value=>`${String(value).padStart(10,'0')} 00000 n \n`).join('')}trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
 parts.push(ascii(xref));return new Blob(parts,{type:'application/pdf'});
}
function renderScorecardJpeg(svg){
 return new Promise((resolve,reject)=>{
  const svgUrl=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml;charset=utf-8'})),image=new Image();
  image.onload=()=>{
   URL.revokeObjectURL(svgUrl);
   const scale=1.5,canvas=document.createElement('canvas');canvas.width=Math.ceil(image.naturalWidth*scale);canvas.height=Math.ceil(image.naturalHeight*scale);
   const context=canvas.getContext('2d');if(!context)return reject(new Error('Could not render the PDF scorecard'));
   context.fillStyle='#061226';context.fillRect(0,0,canvas.width,canvas.height);context.scale(scale,scale);context.drawImage(image,0,0);
   canvas.toBlob(async blob=>{
    if(!blob)return reject(new Error('Could not encode the PDF scorecard'));
    try{resolve({jpeg:new Uint8Array(await blob.arrayBuffer()),width:canvas.width,height:canvas.height})}
    catch(error){reject(new Error(`Could not encode the PDF scorecard: ${error.message}`))}
   },'image/jpeg',0.94);
  };
  image.onerror=()=>{URL.revokeObjectURL(svgUrl);reject(new Error('Could not render the PDF scorecard'))};
  image.src=svgUrl;
 });
}
async function createScorecardPdf(m){
 const innings=m.innings||[];
 if(!innings.length)throw new Error('No innings are available for this scorecard');
 const pages=await Promise.all(innings.map(inn=>renderScorecardJpeg(scorecardSvg(m,[inn]))));
 return pdfFromJpegs(pages);
}
async function shareScorecardPdf(){
 const m=activeMatch();if(!m)return toast('Open a match first');
 if(m.status!=='completed')return toast('Scorecards can be shared after the match is complete');
 try{
  const pdf=await createScorecardPdf(m),filename=`${(m.title||'match').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'match'}-scorecard.pdf`,file=new File([pdf],filename,{type:'application/pdf'});
  if(navigator.share&&navigator.canShare&&navigator.canShare({files:[file]})){await navigator.share({files:[file],title:m.title||'Cricket scorecard'});toast('Scorecard PDF shared');return}
  const url=URL.createObjectURL(pdf),link=document.createElement('a');link.href=url;link.download=filename;document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);toast('PDF downloaded. Share it from your device.');
 }catch(error){if(error.name==='AbortError')return;toast(`Could not share scorecard PDF: ${error.message}`)}
}
function renderAll(){profileMarkup();fillTeamSelects();fillTournamentTeams();renderDashboard();renderRecentMatches();renderTeams();renderCareerHistory();renderHistory();renderLive();renderTournaments()}
function renderDashboard(){$('totalMatches').textContent=state.matches.length;$('totalTeams').textContent=state.teams.length;$('totalPlayers').textContent=state.players.length;$('liveCount').textContent=state.matches.filter(m=>m.status==='live').length}
function renderRecentMatches(){const recent=state.matches.slice(0,5);const list=$('recentMatches');list.className=recent.length?'match-list':'match-list empty';list.innerHTML=recent.map(matchCard).join('')||'No matches yet. Create your first match.';bindCards()}
function matchCard(m){
 const scores=(m.teams||[]).map(id=>{const t=team(id),inn=(m.innings||[]).find(x=>x.batting===id);return `<div class="match-side"><span class="team-mark">${esc((t?.name||'?').slice(0,1).toUpperCase())}</span><div class="match-team-name"><b>${esc(t?.name||'Team')}</b><small>${inn?`${Math.floor(inn.legal/6)}.${inn.legal%6} overs`: 'Yet to bat'}</small></div><strong>${inn?`${inn.runs}/${inn.wickets}`:'—'}</strong></div>`}).join('');
 const live=m.status==='live';
 const paused=m.status==='paused';
 const abandoned=m.status==='abandoned';
 const completed=m.status==='completed';
 const award=m.playerOfMatch?`<small class="match-award">Player of the Match: ${esc(playerName(m.playerOfMatch))}</small>`:'';
 return `<article class="match-card"><div class="match-card-top"><span class="match-status ${live?'is-live':'is-completed'}">${live?'● LIVE':paused?'Ⅱ PAUSED':abandoned?'× ABANDONED':completed?'✓ COMPLETED':'Match'}</span><span>${esc(matchFormatLabel(m))}${m.venue?` · ${esc(m.venue)}`:''}</span></div><h3>${esc(m.title)}</h3><div class="match-scoreboard">${scores}</div><div class="match-card-bottom"><div><small>${esc(m.result||m.date||'Match in progress')}</small>${award}</div><div class="actions match-card-actions"><button data-open="${esc(m.id)}" class="ghost">${live||paused?'Open scorer':'View scorecard'} →</button>${completed?`<button data-share-match="${esc(m.id)}" class="primary">Share</button>`:''}</div></div></article>`;
}
function bindCards(){document.querySelectorAll('[data-open]').forEach(b=>b.onclick=()=>{const match=state.matches.find(item=>item.id===b.dataset.open);if(match?.status==='paused'){match.status='live';save()}currentId=b.dataset.open;page('scorer')});document.querySelectorAll('[data-share-match]').forEach(b=>b.onclick=()=>{const match=state.matches.find(item=>item.id===b.dataset.shareMatch);if(!match||match.status!=='completed')return toast('Scorecards can be shared after the match is complete');currentId=match.id;page('scorer');openShareScorecardDialog()})}
function renderLive(){$('liveMatches').innerHTML=state.matches.filter(m=>m.status==='live'||m.status==='paused').map(matchCard).join('')||'No live matches.';bindCards()}
function renderHistory(){const q=($('historySearch')?.value||'').toLowerCase();const arr=state.matches.filter(m=>(m.title+' '+m.venue+' '+m.teams.map(id=>team(id)?.name).join(' ')).toLowerCase().includes(q));$('historyList').innerHTML=arr.map(matchCard).join('')||'No matching matches.';bindCards()}
function renderTeams(){
 $('teamList').innerHTML=state.teams.map(t=>`<div class="player-row career-roster-row"><div><b>${esc(t.name)}</b><small>${t.managed===false?'Opponent • match scoring':'Managed team'} • ${playersFor(t.id).length} players</small></div><button class="ghost" data-open-team-career="${esc(t.id)}">Performance</button></div>`).join('')||'<p class="muted">No teams added.</p>';
 $('playerList').innerHTML=state.players.map(p=>`<div class="player-row career-roster-row">${p.photo?`<img src="${p.photo}" alt="">`:'<span>🏏</span>'}<div><b>${esc(p.name)}</b><small>${esc(team(p.teamId)?.name||'')} • ${esc(p.role)}</small></div><button class="ghost" data-open-player-career="${esc(p.id)}">Career</button></div>`).join('')||'<p class="muted">No players added.</p>';
 document.querySelectorAll('[data-open-team-career]').forEach(button=>button.onclick=()=>openTeamCareer(button.dataset.openTeamCareer));
 document.querySelectorAll('[data-open-player-career]').forEach(button=>button.onclick=()=>openPlayerCareer(button.dataset.openPlayerCareer));
}
function openTeamCareer(teamId){$('teamHistorySelect').value=teamId;page('teamplayerhistory');showCareerHistory('team');renderTeamHistory(teamId)}
function showCareerHistory(type){const teamSelected=type==='team';$('teamHistoryPane').classList.toggle('hidden',!teamSelected);$('playerHistoryPane').classList.toggle('hidden',teamSelected);$('teamHistoryTab').classList.toggle('primary',teamSelected);$('teamHistoryTab').classList.toggle('ghost',!teamSelected);$('playerHistoryTab').classList.toggle('primary',!teamSelected);$('playerHistoryTab').classList.toggle('ghost',teamSelected);$('teamHistoryTab').setAttribute('aria-selected',String(teamSelected));$('playerHistoryTab').setAttribute('aria-selected',String(!teamSelected))}
function renderCareerHistory(){
 const teamSelect=$('teamHistorySelect'),playerTeamSelect=$('playerHistoryTeamSelect'),playerSelect=$('playerHistorySelect');
 const previousTeam=teamSelect.value,previousPlayerTeam=playerTeamSelect.value,previousPlayer=playerSelect.value;
 teamSelect.innerHTML='<option value="">Select a team</option>'+state.teams.map(t=>`<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('');
 playerTeamSelect.innerHTML='<option value="">Select a team</option>'+state.teams.map(t=>`<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('');
 teamSelect.value=state.teams.some(t=>t.id===previousTeam)?previousTeam:state.teams[0]?.id||'';
 playerTeamSelect.value=state.teams.some(t=>t.id===previousPlayerTeam)?previousPlayerTeam:state.teams[0]?.id||'';
 const playerOptions=playersFor(playerTeamSelect.value).map(p=>({...p,optionLabel:`${p.name} — ${team(p.teamId)?.name||'Team'}`})),selectedPlayer=playerOptions.some(p=>p.id===previousPlayer)?previousPlayer:playerOptions[0]?.id||'';
 fillPlayerPick('playerHistorySelect',playerOptions,selectedPlayer);
 renderTeamHistory(teamSelect.value);renderPlayerHistory(playerSelect.value);
}
function playerCareerStats(playerId,matchSet=state.matches){
 const player=state.players.find(p=>p.id===playerId);
 const matches=matchSet.filter(m=>m.matchType!=='Friendly').filter(m=>{
  const squad=m.squads?.[player?.teamId],selected=Array.isArray(squad)?squad.includes(playerId):!m.squads&&m.teams?.includes(player?.teamId);
  const hasStats=(m.innings||[]).some(inn=>inn.batters?.[playerId]||inn.bowlers?.[playerId]||Object.values(inn.batters||{}).some(s=>s.dismissalFielder===playerId));
  return selected||hasStats;
 });
 const batting=matches.flatMap(m=>(m.innings||[]).map(inn=>inn.batters?.[playerId]).filter(Boolean));
 const bowling=matches.flatMap(m=>(m.innings||[]).map(inn=>inn.bowlers?.[playerId]).filter(Boolean));
 const runs=batting.reduce((sum,s)=>sum+(Number(s.runs)||0),0),balls=batting.reduce((sum,s)=>sum+(Number(s.balls)||0),0);
 const dismissals=batting.filter(s=>s.out).length,wickets=bowling.reduce((sum,s)=>sum+(Number(s.wickets)||0),0);
 const conceded=bowling.reduce((sum,s)=>sum+(Number(s.runs)||0),0),legal=bowling.reduce((sum,s)=>sum+(Number(s.legal)||0),0);
 const fifties=batting.filter(s=>Number(s.runs)>=50&&Number(s.runs)<100).length,centuries=batting.filter(s=>Number(s.runs)>=100).length;
 const fiveWicketHauls=bowling.filter(s=>Number(s.wickets)>=5).length,hatTricks=bowling.reduce((sum,s)=>sum+(Number(s.hatTricks)||0),0);
 const bestBowling=bowling.filter(s=>Number(s.wickets)>0).sort((a,b)=>Number(b.wickets)-Number(a.wickets)||Number(a.runs)-Number(b.runs))[0]||null;
 const fieldingDismissals=matches.reduce((count,m)=>count+(m.innings||[]).reduce((sum,inn)=>sum+Object.values(inn.batters||{}).filter(s=>s.dismissalFielder===playerId).length,0),0);
 return {matches,batting,bowling,runs,balls,dismissals,wickets,conceded,legal,fifties,centuries,fiveWicketHauls,hatTricks,bestBowling,fieldingDismissals,highestScore:batting.reduce((best,s)=>Math.max(best,Number(s.runs)||0),0),fours:batting.reduce((sum,s)=>sum+(Number(s.fours)||0),0),sixes:batting.reduce((sum,s)=>sum+(Number(s.sixes)||0),0)};
}
function teamOutcome(m,teamId){
 if(m.result==='Match tied')return 'tie';
 const own=(m.innings||[]).filter(inn=>inn.batting===teamId).reduce((sum,inn)=>sum+(Number(inn.runs)||0),0);
 const against=(m.innings||[]).filter(inn=>inn.batting!==teamId).reduce((sum,inn)=>sum+(Number(inn.runs)||0),0);
 return own===against?'tie':own>against?'win':'loss';
}
function bindCareerPlayerLinks(){
 document.querySelectorAll('[data-career-player]').forEach(button=>button.onclick=()=>openPlayerCareer(button.dataset.careerPlayer));
}
function openPlayerCareer(playerId){
 const selectedPlayer=state.players.find(player=>player.id===playerId);
 if(selectedPlayer)$('playerHistoryTeamSelect').value=selectedPlayer.teamId;
 renderCareerHistory();
 $('playerHistorySelect').value=playerId;
 page('teamplayerhistory');
 showCareerHistory('player');
 renderPlayerHistory(playerId);
}
function renderTeamHistory(teamId){
 const summary=$('teamHistorySummary'),table=$('teamHistoryTable'),performance=$('teamPlayerPerformance'),heading=$('teamCareerHeading');
 if(!teamId){heading.innerHTML='';summary.innerHTML='';table.innerHTML='<p class="muted">Add a team to view its match history.</p>';performance.innerHTML='';return}
 const selectedTeam=team(teamId);
 heading.innerHTML=`<div class="career-team-mark">${esc((selectedTeam?.name||'?').slice(0,1).toUpperCase())}</div><div><small>TEAM PERFORMANCE</small><h2>${esc(selectedTeam?.name||'Team')}</h2><p>${selectedTeam?.managed===false?'Opponent team':'Managed team'} · ${playersFor(teamId).length} registered players</p></div>`;
 const matches=state.matches.filter(m=>m.teams?.includes(teamId)&&m.matchType!=='Friendly');
 const complete=matches.filter(m=>m.status==='completed'),live=matches.filter(m=>m.status==='live');
 const outcomes=complete.map(m=>teamOutcome(m,teamId)),battingInnings=matches.flatMap(m=>(m.innings||[]).filter(inn=>inn.batting===teamId)),bowlingInnings=matches.flatMap(m=>(m.innings||[]).filter(inn=>inn.bowling===teamId));
 const wins=outcomes.filter(x=>x==='win').length,losses=outcomes.filter(x=>x==='loss').length,ties=outcomes.filter(x=>x==='tie').length;
 const runsFor=battingInnings.reduce((sum,inn)=>sum+(Number(inn.runs)||0),0),runsAgainst=bowlingInnings.reduce((sum,inn)=>sum+(Number(inn.runs)||0),0);
 const wicketsLost=battingInnings.reduce((sum,inn)=>sum+(Number(inn.wickets)||0),0),wicketsTaken=bowlingInnings.reduce((sum,inn)=>sum+(Number(inn.wickets)||0),0);
 const ballsFaced=battingInnings.reduce((sum,inn)=>sum+(Number(inn.legal)||0),0),ballsBowled=bowlingInnings.reduce((sum,inn)=>sum+(Number(inn.legal)||0),0);
 const highestScore=battingInnings.reduce((best,inn)=>Math.max(best,Number(inn.runs)||0),0),winRate=complete.length?`${(wins/complete.length*100).toFixed(1)}%`:'—';
 summary.innerHTML=careerMetrics([['Matches',matches.length],['Completed',complete.length],['Live',live.length],['Wins',wins],['Losses',losses],['Ties',ties],['Win rate',winRate],['Runs scored',runsFor],['Highest innings',highestScore],['Wickets lost',wicketsLost],['Overs batted',`${Math.floor(ballsFaced/6)}.${ballsFaced%6}`],['Wickets taken',wicketsTaken],['Runs conceded',runsAgainst],['Bowling economy',ballsBowled?(runsAgainst/(ballsBowled/6)).toFixed(2):'—']]);
 const teamPlayers=playersFor(teamId);
 const playerRows=teamPlayers.map(p=>{
  const stats=playerCareerStats(p.id,matches),avg=stats.dismissals?(stats.runs/stats.dismissals).toFixed(2):'—',strikeRate=stats.balls?(stats.runs/stats.balls*100).toFixed(1):'—';
  const best=stats.bestBowling?`${stats.bestBowling.wickets}/${stats.bestBowling.runs}`:'—';
  return `<tr><td><button class="ghost career-player-link" data-career-player="${esc(p.id)}">${esc(p.name)}</button><small class="career-role">${esc(p.role||'Player')}</small></td><td>${stats.matches.length}</td><td>${stats.runs}</td><td>${stats.highestScore}</td><td>${stats.fifties}</td><td>${stats.centuries}</td><td>${avg}</td><td>${strikeRate}</td><td>${stats.wickets}</td><td>${best}</td><td>${stats.fiveWicketHauls}</td><td>${stats.hatTricks}</td></tr>`;
 }).join('');
 performance.innerHTML=teamPlayers.length?`<table><thead><tr><th>Player</th><th>Matches</th><th>Runs</th><th>High</th><th>50s</th><th>100s</th><th>Bat avg</th><th>SR</th><th>Wkts</th><th>Best bowl</th><th>5W</th><th>Hat-tricks</th></tr></thead><tbody>${playerRows}</tbody></table>`:'<p class="muted">No players are registered for this team.</p>';
 bindCareerPlayerLinks();
 const rows=matches.map(m=>{
  const opponent=(m.teams||[]).find(id=>id!==teamId),score=(m.innings||[]).map(inn=>`${team(inn.batting)?.name||'Team'} ${inn.runs}/${inn.wickets} (${Math.floor((Number(inn.legal)||0)/6)}.${(Number(inn.legal)||0)%6})`).join(' · ')||'No innings recorded';
  const outcome=m.status==='live'?'In progress':({win:'Won',loss:'Lost',tie:'Tie'}[teamOutcome(m,teamId)]||m.result||'Completed');
  return `<tr><td>${esc(m.date||'—')}</td><td>${esc(m.title||'Match')}</td><td>${esc(team(opponent)?.name||'—')}</td><td>${esc(score)}</td><td>${esc(outcome)}</td><td>${matchActionButtons(m)}</td></tr>`;
 }).join('');
 table.innerHTML=matches.length?`<table><thead><tr><th>Date</th><th>Match</th><th>Opponent</th><th>Innings scores</th><th>Result</th><th></th></tr></thead><tbody>${rows}</tbody></table>`:'<p class="muted">No matches recorded for this team yet.</p>';
 bindCards();
}
function renderPlayerHistory(playerId){
 const summary=$('playerHistorySummary'),table=$('playerHistoryTable'),heading=$('playerCareerHeading');
 if(!playerId){heading.innerHTML='';summary.innerHTML='';table.innerHTML='<p class="muted">Add a player to view their match history.</p>';return}
 const player=state.players.find(p=>p.id===playerId);
 heading.innerHTML=player?`${player.photo?`<img src="${esc(player.photo)}" alt="">`:`<div class="career-team-mark">${esc((player.name||'?').slice(0,1).toUpperCase())}</div>`}<div><small>PLAYER CAREER PROFILE</small><h2>${esc(player.name)}</h2><p>${esc(player.role||'Player')} · ${esc(team(player.teamId)?.name||'No team')}</p></div>`:'';
 const stats=playerCareerStats(playerId),avg=stats.dismissals?(stats.runs/stats.dismissals).toFixed(2):'—',strikeRate=stats.balls?(stats.runs/stats.balls*100).toFixed(1):'—';
 const economy=stats.legal?(stats.conceded/(stats.legal/6)).toFixed(2):'—',bowlingAverage=stats.wickets?(stats.conceded/stats.wickets).toFixed(2):'—';
 const best=stats.bestBowling?`${stats.bestBowling.wickets}/${stats.bestBowling.runs}`:'—';
 summary.innerHTML=careerMetrics([['Matches',stats.matches.length],['Batting innings',stats.batting.length],['Runs',stats.runs],['Highest score',stats.highestScore],['50s',stats.fifties],['100s',stats.centuries],['Batting average',avg],['Strike rate',strikeRate],['Fours',stats.fours],['Sixes',stats.sixes],['Not outs',stats.batting.length-stats.dismissals],['Wickets',stats.wickets],['Best bowling',best],['5-wicket hauls',stats.fiveWicketHauls],['Hat-tricks',stats.hatTricks],['Bowling average',bowlingAverage],['Economy',economy],['Overs bowled',`${Math.floor(stats.legal/6)}.${stats.legal%6}`],['Runs conceded',stats.conceded],['Fielding dismissals',stats.fieldingDismissals]]);
 const matches=stats.matches;
 const rows=matches.map(m=>{
  const batLines=(m.innings||[]).filter(i=>i.batters?.[playerId]).map(i=>{const s=i.batters[playerId];return `${team(i.batting)?.name||'Team'} ${s.runs} (${s.balls})${s.out?' out':' not out'}`});
  const bowlLines=(m.innings||[]).filter(i=>i.bowlers?.[playerId]).map(i=>{const s=i.bowlers[playerId];return `${team(i.bowling)?.name||'Team'} ${Math.floor((Number(s.legal)||0)/6)}.${(Number(s.legal)||0)%6} ov, ${s.runs} R, ${s.wickets} W`});
  const fielding=(m.innings||[]).reduce((sum,inn)=>sum+Object.values(inn.batters||{}).filter(s=>s.dismissalFielder===playerId).length,0);
  return `<tr><td>${esc(m.date||'—')}</td><td>${esc(m.title||'Match')}</td><td>${esc(batLines.join(' · ')||'Did not bat')}</td><td>${esc(bowlLines.join(' · ')||'Did not bowl')}</td><td>${fielding||'—'}</td><td>${esc(m.result||(m.status==='live'?'In progress':'Completed'))}</td><td>${matchActionButtons(m)}</td></tr>`;
 }).join('');
 table.innerHTML=matches.length?`<table><thead><tr><th>Date</th><th>Match</th><th>Batting</th><th>Bowling</th><th>Fielding dismissals</th><th>Result</th><th></th></tr></thead><tbody>${rows}</tbody></table>`:'<p class="muted">No matches recorded for this player yet.</p>';
 bindCards();
}
function careerMetrics(entries){return entries.map(([label,value])=>`<div><small>${esc(label)}</small><b>${esc(value)}</b></div>`).join('')}
function matchActionButtons(m){return `<button class="ghost" data-open="${esc(m.id)}">Scorecard</button>${m.status==='completed'?` <button class="ghost" data-share-match="${esc(m.id)}">Share</button>`:''}`}
function fillTournamentTeams(){
 const box=$('tournamentTeams');if(!box)return;
 box.innerHTML=state.teams.length?state.teams.map(teamItem=>`<label class="tournament-team-option"><input type="checkbox" value="${esc(teamItem.id)}"><span>${esc(teamItem.name)}</span></label>`).join(''):'<p class="muted">Add teams before creating a tournament.</p>';
}
function generateTournamentFixtures(teamIds,format){
 const fixtures=[];
 if(format==='roundRobin'||format==='groupKnockout'){
  for(let i=0;i<teamIds.length;i++)for(let j=i+1;j<teamIds.length;j++)fixtures.push({id:uid(),stage:format==='groupKnockout'?'Group':'Round Robin',teams:[teamIds[i],teamIds[j]],status:'scheduled',result:''});
 }
 if(format==='knockout'||format==='groupKnockout'){
  for(let i=0;i<teamIds.length;i+=2){
   if(teamIds[i+1])fixtures.push({id:uid(),stage:'Knockout',teams:[teamIds[i],teamIds[i+1]],status:'scheduled',result:''});
  }
 }
 return fixtures;
}
function createTournament(){
 const name=$('tournamentName').value.trim(),format=$('tournamentFormat').value;
 const teamIds=[...document.querySelectorAll('#tournamentTeams input:checked')].map(input=>input.value);
 if(!name)return toast('Enter a tournament name');
 if(teamIds.length<2)return toast('Select at least two participating teams');
 const tournament={id:uid(),name,format,teamIds,fixtures:generateTournamentFixtures(teamIds,format),createdAt:Date.now(),status:'active'};
 state.tournaments.push(tournament);$('tournamentName').value='';
 save();renderAll();toast(`${name} created locally`);
}
function renderTournaments(){
 $('tournamentList').innerHTML=state.tournaments.map(t=>{
  const labels={roundRobin:'Round Robin',knockout:'Knockout',groupKnockout:'Group Stage + Knockout',custom:'Custom'};
  const fixtures=(t.fixtures||[]).map(f=>`<li>${esc(team(f.teams[0])?.name||'Team')} vs ${esc(team(f.teams[1])?.name||'Team')} · ${esc(f.stage)} · ${esc(f.status||'scheduled')}${f.result?` · ${esc(f.result)}`:''}</li>`).join('');
  return `<div class="tournament-row"><span class="tournament-icon">🏆</span><div><b>${esc(t.name)}</b><small>${esc(labels[t.format]||t.format||'Competition')} · ${t.teamIds?.length||0} teams · ${t.fixtures?.length||0} fixtures</small><ul>${fixtures||'<li>No fixtures</li>'}</ul></div></div>`;
 }).join('')||'<p class="muted">No tournaments yet. Create one to get started.</p>';
 const stats=new Map();
 const rowFor=id=>{if(!stats.has(id))stats.set(id,{id,played:0,wins:0,losses:0,ties:0,points:0,runsFor:0,ballsFor:0,runsAgainst:0,ballsAgainst:0});return stats.get(id)};
 state.matches.filter(m=>m.status==='completed'&&m.matchType!=='Friendly'&&m.teams?.length===2&&m.innings?.length>=2).forEach(m=>{
  const first=m.innings[0],second=m.innings[1],a=rowFor(first.batting),b=rowFor(second.batting);
  a.played++;b.played++;
  if(first.runs===second.runs){a.ties++;b.ties++;a.points++;b.points++}
  else{const winner=second.runs>first.runs?b:a,loser=winner===a?b:a;winner.wins++;loser.losses++;winner.points+=2}
  if(Number.isFinite(m.overs)&&m.overs>0){
   const quota=Math.floor(m.overs*6),balls1=first.wickets>=10?quota:first.legal,balls2=second.wickets>=10?quota:second.legal;
   a.runsFor+=first.runs;a.ballsFor+=balls1;a.runsAgainst+=second.runs;a.ballsAgainst+=balls2;
   b.runsFor+=second.runs;b.ballsFor+=balls2;b.runsAgainst+=first.runs;b.ballsAgainst+=balls1;
  }
 });
 const rows=[...stats.values()].map(s=>({...s,nrr:s.ballsFor&&s.ballsAgainst?s.runsFor/(s.ballsFor/6)-s.runsAgainst/(s.ballsAgainst/6):null})).sort((a,b)=>b.points-a.points||(b.nrr??-Infinity)-(a.nrr??-Infinity)||a.id.localeCompare(b.id));
 const body=rows.length?rows.map((r,i)=>`<tr class="${i===0?'top-team':''}"><td>${i===0?'<span class="rank-star">★</span>':'#'+(i+1)}</td><td><span class="standings-team"><span class="team-mark">${esc((team(r.id)?.name||'?').slice(0,1).toUpperCase())}</span><b>${esc(team(r.id)?.name||'Team')}</b></span></td><td>${r.played}</td><td>${r.wins}</td><td>${r.losses}</td><td><b>${r.points}</b></td><td>${r.nrr===null?'—':`${r.nrr>=0?'+':''}${r.nrr.toFixed(2)}`}</td></tr>`).join(''):'<tr><td colspan="7" class="standings-empty">Standings will appear after a completed match.</td></tr>';
 $('pointsTable').innerHTML=`<div class="standings-heading"><div><h3>🏆 Points Table</h3><p>Based on completed matches recorded on this device</p></div><span class="standings-live">● UPDATED</span></div><div class="table-wrap standings-table"><table><thead><tr><th>#</th><th>Team</th><th>P</th><th>W</th><th>L</th><th>Pts</th><th>NRR</th></tr></thead><tbody>${body}</tbody></table></div>`;
}
function download(blob,name){const a=document.createElement('a'),url=URL.createObjectURL(blob);a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)}
function demo(){let a=state.teams.find(t=>t.name==='Green XI'&&t.managed!==false)||state.teams.find(t=>t.managed!==false),b=state.teams.find(t=>t.name==='City Stars'&&t.id!==a?.id);if(!a){a={id:uid(),name:'Green XI',managed:true};state.teams.push(a)}if(!b){b={id:uid(),name:'City Stars',managed:!isSingleTeamAccount()};state.teams.push(b)}for(let i=1;i<=11;i++){if(!state.players.some(p=>p.teamId===a.id&&p.name===`Green Player ${i}`))state.players.push({id:uid(),name:`Green Player ${i}`,teamId:a.id,role:i>7?'Bowler':'Batter'}) ;if(!state.players.some(p=>p.teamId===b.id&&p.name===`City Player ${i}`))state.players.push({id:uid(),name:`City Player ${i}`,teamId:b.id,role:i>7?'Bowler':'Batter'})}const m={id:uid(),title:'CRICDAIRY Demo Match',format:'T10',matchType:'Friendly',overs:10,venue:'Demo Ground',date:new Date().toISOString().slice(0,10),teams:[a.id,b.id],toss:{winner:a.id,decision:'bat'},innings:[newInnings(a.id,b.id)],current:0,status:'live',created:Date.now()};state.matches.unshift(m);currentId=m.id;save();page('scorer');openStartingPlayersDialog();toast('Demo match ready')}
init();