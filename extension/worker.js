'use strict';
importScripts('media.js','lookup.js','post-reader.js','vault.js','consent.js');
const M=FrameMedia;
const LEGACY_ID='cdiepbclbdekidfbjkiiapppmepoafpa';
const defaults={quality:'best',folder:'Framekeep'};
const historyByAlias=new Map(),inFlight=new Map(),records=new Map(),pending=new Map();
// Media and browser download IDs stay inside the encrypted payload. The old
// object store key paths are retained so migration needs no schema upgrade.
const primary={saved:'key',pending:'id'};
const diskIds={saved:new Map(),pending:new Map()};
let preferences=defaults;
const openDB=new Promise((resolve,reject)=>{
  const req=indexedDB.open('framekeep',1);
  req.onupgradeneeded=()=>{
    req.result.createObjectStore('saved',{keyPath:'key'});
    req.result.createObjectStore('pending',{keyPath:'id'});
  };
  req.onsuccess=()=>resolve(req.result);
  req.onerror=()=>reject(req.error);
});
function cache(row,active=false) {
  (active?pending:records).set(active?row.id:row.key,row);
  for (const key of row.aliases) (active?inFlight:historyByAlias).set(key,row);
}
function find(index,aliases){
  for (const name of aliases) if(index.has(name)) return index.get(name);
}
async function commit(ops){
  const db=await openDB;
  return new Promise((resolve,reject)=>{
    const tx=db.transaction([...new Set(ops.map(o=>o[0]))],'readwrite');
    tx.oncomplete=()=>resolve();
    tx.onabort=()=>reject(tx.error || Error('本地存储写入失败'));
    try{
      for(const [name,method,...args] of ops)tx.objectStore(name)[method](...args);
    }catch(error){
      tx.abort();
      reject(error);
    }
  });
}
function context(name,id){
  return 'framekeep/v1/'+name+'/'+id;
}
async function mapBatches(items,fn){
  const result=[];
  for(let i=0;i<items.length;i+=64){
    result.push(...await Promise.all(items.slice(i,i+64).map(fn)));
  }
  return result;
}
// Finish all Web Crypto work before opening the atomic IDB write transaction.
// Publish the in-memory mapping only after that transaction commits.
async function write(ops,migrating=false){
  const changes=await mapBatches(ops,async ([name,method,value])=>{
    const field=primary[name],remove=method==='delete';
    const key=remove?value:value[field];
    const known=diskIds[name].get(key);
    if(remove){
      if(!known)throw Error('找不到本地下载任务');
      return {name,key,ops:[[name,'delete',known]]};
    }
    const id=known||crypto.randomUUID();
    const data=await FrameVault.seal(value,context(name,id));
    const row={[field]:id,v:1,...data};
    const writes=[[name,known?'put':'add',row]];
    if(migrating)writes.push([name,'delete',key]);
    return {name,key,id,ops:writes};
  });
  await commit(changes.flatMap(c=>c.ops));
  for(const {name,key,id} of changes){
    if(id)diskIds[name].set(key,id);
    else diskIds[name].delete(key);
  }
}
async function readHistory(){
  const db=await openDB;
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(['saved','pending'],'readonly');
    const saved=tx.objectStore('saved').getAll(),tasks=tx.objectStore('pending').getAll();
    tx.oncomplete=()=>resolve({saved:saved.result,pending:tasks.result});
    tx.onabort=()=>reject(tx.error||Error('无法读取本地记录'));
  });
}
async function notify(event='changed'){
  await chrome.storage.local.set({revision:{event,stamp:crypto.randomUUID()}});
}
async function clearHistory(){
  const cleared=records.size;
  await commit([['saved','clear']]);
  diskIds.saved.clear();
  records.clear();
  historyByAlias.clear();
  await notify('cleared');
  return {cleared};
}
function basename(s) {
  return typeof s==='string' ? s.split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,'').slice(0,250) : '';
}
function cleanSettings(s) {
  const folder=String(s?.folder??defaults.folder).trim().replace(/\\/g,'/');
  const invalid=x=> !x || x.length>72 || /[<>:"|?*\u0000-\u001f]|[ .]$|^\.|^\s/.test(x) || /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(x);
  if(folder && (folder.length>120 || folder.split('/').some(invalid)))throw Error('请使用下载目录内的相对子文件夹，例如 Framekeep/X');
  return {folder,quality:s?.quality==='ask'?'ask':'best'};
}
async function settings(){
  return preferences;
}
async function sealedSettings(value){
  return {v:1,...await FrameVault.seal(value,'framekeep/v1/settings')};
}
async function saveSettings(value){
  const clean=cleanSettings(value);
  await chrome.storage.local.set({settings:await sealedSettings(clean)});
  preferences=clean;
  return clean;
}
function state(aliases) {
  const running=find(inFlight,aliases), done=find(historyByAlias,aliases);
  return {state:running?'pending':done?'done':'new',completedAt:done?.completedAt||0};
}
function mergeRecord(old,r){
  if (!old) return r;
  const newer=old.completedAt>r.completedAt?old:r;
  const aliases=[...new Set([...old.aliases,...r.aliases])].slice(0,8);
  return {...newer,key:old.key,aliases,postId:newer.postId||old.postId||r.postId,
    author:newer.author||old.author||r.author,filename:newer.filename||old.filename||r.filename};
}
// Commit the completed record and retire the pending task in one transaction.
async function reconcile(id,erased=false){
  const task=pending.get(id);
  if (!task) return;
  const item=erased?null:(await chrome.downloads.search({id}))[0];
  if(item?.state==='in_progress')return;
  const ops=[['pending','delete',id]];
  let row;
  if (item?.state==='complete' && item.byExtensionId===chrome.runtime.id){
    const {id:unused,...info}=task;
    row=mergeRecord(find(historyByAlias,task.aliases),{...info,completedAt:Date.parse(item.endTime)||Date.now(),filename:basename(item.filename)||task.filename});
    ops.push(['saved','put',row]);
  }
  await write(ops);
  pending.delete(id);
  for (const name of task.aliases) inFlight.delete(name);
  if(row)cache(row);
  await notify(row?'complete':'interrupted');
}
function encrypted(value){
  if(!value||typeof value!=='object')throw Error('本地数据格式异常');
  if(!('v' in value||'iv' in value||'box' in value))return false;
  if(value.v!==1)throw Error('不支持的本地数据版本');
  return true;
}
async function restore(){
  const [snapshot,local]=await Promise.all([readHistory(),chrome.storage.local.get(['settings','revision'])]);
  const legacy=[],decoded={},updates={};
  const plainSettings=local.settings!==undefined&&!encrypted(local.settings);
  const prefs=local.settings===undefined||plainSettings?local.settings:
    await FrameVault.open(local.settings,'framekeep/v1/settings');
  if(prefs!==undefined&&typeof prefs?.folder!=='string')throw Error('保存目录格式异常');
  const clean=cleanSettings(prefs);
  // Validate all existing ciphertext before creating a new key or writing
  // anything. A missing key or unreadable record must not reset the library.
  for(const name of ['saved','pending']){
    const field=primary[name],seen=new Set();
    diskIds[name].clear();
    decoded[name]=await mapBatches(snapshot[name],async raw=>{
      const wrapped=encrypted(raw),id=raw[field];
      const row=wrapped?await FrameVault.open(raw,context(name,id)):raw;
      if(!M.validKey(row?.key)||!Array.isArray(row.aliases)||!row.aliases.includes(row.key)||
          !row.aliases.every(M.validKey)||seen.has(row[field])||
          (name==='pending'?!Number.isSafeInteger(row.id):!Number.isSafeInteger(row.completedAt))){
        throw Error('本地下载记录格式异常');
      }
      seen.add(row[field]);
      if(wrapped)diskIds[name].set(row[field],id);
      else legacy.push([name,'put',row]);
      return row;
    });
  }
  if(plainSettings)updates.settings=await sealedSettings(clean);
  if(local.revision?.key!==undefined)updates.revision={event:'changed',stamp:crypto.randomUUID()};
  // All saved and pending plaintext is replaced in one transaction. Preferences
  // use a separate API, so either migration can safely resume after a restart.
  if(legacy.length)await write(legacy,true);
  if(Object.keys(updates).length)await chrome.storage.local.set(updates);
  preferences=clean;
  records.clear();pending.clear();historyByAlias.clear();inFlight.clear();
  for(const row of decoded.saved)cache(row);
  for(const row of decoded.pending)cache(row,true);
  for (const id of [...pending.keys()])await reconcile(id);
}
async function start(msg){
  const data=M.normalize(msg.item);
  if(!data)throw Error('未找到有效的 X 视频地址');
  const current=state(data.aliases);
  if(current.state==='pending'||(current.state==='done' && msg.again!==true))return current;
  const v=data.variants.find(v=>v.url===msg.url);
  if(!v)throw Error('该画质暂不可用');
  const pref=await settings();
  const suffix=data.key.split(':').pop().slice(0,40);
  const stem=[data.author||'X',data.postId, data.key.startsWith('p:')?'clip'+(data.index+1):suffix, v.width?v.width+'x'+v.height:''].filter(Boolean).join('_');
  const filename=stem+'.mp4';
  const id=await chrome.downloads.download({url:v.url,filename:(pref.folder?pref.folder+'/':'')+filename,saveAs:false,conflictAction:'uniquify'});
  const task={id, key:data.key,aliases:data.aliases,postId:data.postId,author:data.author,filename};
  await write([['pending','put',task]]);
  cache(task,true);
  await notify('pending');
  // Small files can finish before the download() promise resolves.
  await reconcile(id);
  return state(data.aliases);
}
function cleanRecord(r){
  if(!r || !M.validKey(r.key) || !Number.isSafeInteger(r.completedAt) || r.completedAt<=0 || r.completedAt>Date.now()+86400000) return null;
  const other=Array.isArray(r.aliases)?r.aliases.slice(0,7).filter(M.validKey):[];
  return {key:r.key,aliases:[...new Set([r.key,...other])],postId:M.digits(r.postId),author:M.handle(r.author),filename:basename(r.filename),completedAt:r.completedAt};
}
async function importRows(rows){
  if (!Array.isArray(rows)) throw Error('无法读取备份');
  const changes=new Map(),byAlias=new Map();
  let added=0, matched=0;
  for(const raw of rows) {
    const r=cleanRecord(raw);
    if(!r)continue;
    matched++;
    const old=find(byAlias,r.aliases)||find(historyByAlias,r.aliases);
    const out=mergeRecord(old,r);
    if(!old)added++;
    changes.set(out.key,out);
    for (const alias of out.aliases)byAlias.set(alias,out);
  }
  if(rows.length&&!matched)throw Error('未找到有效的 Framekeep 记录');
  if (changes.size){
    await write([...changes.values()].map(row=>['saved','put',row]));
    for (const row of changes.values())cache(row);
    await notify();
  }
  return {added,matched};
}
async function migrate(){
  // User-triggered only. Chrome has no byExtensionId filter in DownloadQuery.
  const items=await chrome.downloads.search({state:'complete',urlRegex:'^https://video\\.twimg\\.com/(ext_tw_video|amplify_video|tweet_video)/',limit:0});
  const rows=[];
  for(const item of items){
    if(item.byExtensionId!==LEGACY_ID) continue;
    const key=M.pathKey(item.url)||M.pathKey(item.finalUrl);
    if(!key)continue;
    rows.push({key,aliases:[key],completedAt:Date.parse(item.endTime||item.startTime)||Date.now(),filename:basename(item.filename)});
  }
  return importRows(rows);
}
function isPage(sender){
  try{
    const u=new URL(sender.url);
    return sender.tab && u.protocol==='https:' && ['x.com','www.x.com','pro.x.com','twitter.com','www.twitter.com'].includes(u.hostname);
  }catch{return false}
}
// Dynamic web-accessible URLs resolve to the extension's canonical origin.
// Check the exact document in both forms, never a matching filename alone.
function isPanelDocument(sender) {
  if (sender.id !== chrome.runtime.id) return false;
  const url = sender.url?.split('#')[0];
  return url === chrome.runtime.getURL('popup.html') ||
         url === 'chrome-extension://' + chrome.runtime.id + '/popup.html';
}
async function dispatch(msg,sender,verifiedFrame=false) {
  if(sender.id!==chrome.runtime.id)throw Error('请求来源不可用');
  if(isPage(sender)){
    if(msg.type==='STATUS')return {...state((Array.isArray(msg.aliases)?msg.aliases:[]).filter(M.validKey).slice(0,8)),quality:(await settings()).quality};
    if(msg.type==='START')return start(msg);
  }
  if(verifiedFrame || (!(sender.frameId>0) && isPanelDocument(sender))){
    if(msg.type==='LIST')return {records:[...records.values()].sort((a,b)=>b.completedAt-a.completedAt),settings:await settings()};
    if(msg.type==='SETTINGS'){
      return {settings:await saveSettings(msg.settings)};
    }
    if(msg.type==='CLEAR_HISTORY')return clearHistory();
    if(msg.type==='DISABLE'){
      await FrameConsent.disable();
      ready=false; // Reconcile tasks that finish while detection is off.
      return;
    }
    if(msg.type==='IMPORT')return importRows(msg.records);
    if(msg.type==='MIGRATE')return migrate();
  }
  throw Error('不支持的请求');
}
// Serialize mutations, including Chrome events from simultaneous clicks in other tabs.
let ready=false,tail=Promise.resolve();
function queue(fn){
  const job=tail.then(async()=>{
    if (!await FrameConsent.enabled()) throw Error('Framekeep 已停用。');
    if(!ready){await restore();ready=true}
    return fn();
  });
  tail=job.catch(()=>{});
  return job;
}
// The toolbar already owns an open popup. Only replace it when the current
// web document has acknowledged the panel or toggled an existing one.
async function togglePanel(tab) {
  if(!Number.isInteger(tab?.id) || !tab.active || !/^https?:\/\//i.test(tab.url || ''))return false;
  const toggle = target => chrome.tabs.sendMessage(tab.id,{type:'FRAMEKEEP_PANEL_TOGGLE'},target);
  try {
    let result=await toggle({frameId:0}).catch(()=>null);
    if(!result){
      const [frame]=await chrome.scripting.executeScript({
        target:{tabId:tab.id,frameIds:[0]},files:['panel.js'],world:'ISOLATED'
      });
      // Never forward the click to a different page after navigation.
      if(frame?.documentId) result=await toggle({documentId:frame.documentId});
    }
    return result?.ok === true;
  } catch { return false; }
}

// Only the isolated top frame knows the current panel's ticket. Check both
// that ticket and the requesting extension document on every embedded call.
async function panelRequest(msg,sender) {
  if(!sender.documentId || !sender.tab || !msg.ticket || !isPanelDocument(sender))throw Error();
  const op=msg.type==='PANEL_READY'?'bind':msg.type==='PANEL_CLOSE'?'close':'check';
  const result=await chrome.tabs.sendMessage(sender.tab.id,{
    type:'FRAMEKEEP_PANEL_VERIFY', op, ticket:msg.ticket, doc:sender.documentId
  },{frameId:0});
  if(!result?.ok)throw Error();
  if(op==='check')return queue(()=>dispatch(msg,sender,true));
}
async function route(msg,sender) {
  if (msg?.type==='ENABLE') {
    if (sender.tab || sender.frameId>0 || !isPanelDocument(sender)) throw Error('请点击工具栏图标启用。');
    await FrameConsent.enable();
    return;
  }
  if (msg?.type==='PANEL_CLOSE' && sender.frameId>0) return panelRequest(msg,sender);
  if (!await FrameConsent.enabled()) throw Error('请先点击工具栏图标启用 Framekeep。');
  if (msg?.type==='TOOLBAR_PANEL') {
    if (sender.tab || sender.frameId>0 || !isPanelDocument(sender) || !Number.isInteger(msg.tabId)) throw Error();
    return {handled:await togglePanel(await chrome.tabs.get(msg.tabId))};
  }
  if (sender.frameId>0) return panelRequest(msg,sender);
  if (msg?.type==='RESOLVE_POST' && isPage(sender)) return PostReader.read(msg,sender);
  if (msg?.type==='LOOKUP' && isPage(sender)) return FrameLookup.lookup(msg.postId);
  return queue(()=>dispatch(msg,sender));
}
chrome.runtime.onMessage.addListener((msg,sender,respond)=>{
  if(sender.id!==chrome.runtime.id)return;
  route(msg,sender).then(data=>respond({ok:true,...data}),err=>respond({ok:false,error:err?.message||'操作失败'}));
  return true;
});
async function whenEnabled(task) {
  if (await FrameConsent.enabled()) return queue(task);
}
chrome.downloads.onChanged.addListener(delta=>{
  if (delta.state?.current)whenEnabled(()=>reconcile(delta.id));
});
chrome.downloads.onErased.addListener(id=>whenEnabled(()=>reconcile(id,true)));
chrome.runtime.onStartup.addListener(()=>whenEnabled(()=>{}));
