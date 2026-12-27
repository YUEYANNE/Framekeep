// Last resort for a list item whose public embed has no rendition. The helper
// never downloads anything. The original trusted click owns the save decision.
'use strict';
globalThis.PostReader=(()=>{
  const M=FrameMedia;
  const jobs=new Map(), helpers=new Map();
  const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  function userOwns(tabId) {
    const job=helpers.get(tabId);
    if(job)job.keep=true;
  }
  chrome.tabs.onActivated.addListener(({tabId})=>userOwns(tabId));
  chrome.tabs.onDetached.addListener(userOwns);
  chrome.tabs.onRemoved.addListener(tabId=>{
    const job=helpers.get(tabId);
    if(job)job.gone=true;
    for(const task of jobs.values())task.sources.delete(tabId);
  });
  function decode(data,id){
    if(data?.postId!==id||!Array.isArray(data.items))return [];
    return data.items.slice(0,8).map(item=>M.normalize({...item,postId:id})).filter(Boolean);
  }
  function accepts(items,hint){
    if(!items.length)return false;
    if(hint.thumb){
      const mid=hint.thumb.startsWith('v:')?'m:'+hint.thumb.split(':').pop():'';
      return items.some(x=>x.aliases.includes(hint.thumb)||x.aliases.includes(mid)||
        M.thumbAlias(x.poster)===hint.thumb);
    }
    if(hint.index>=0)return items.some(x=>x.index===hint.index);
    return hint.count<=1||items.length>=hint.count;
  }
  async function probe(tabId,job,remaining){
    let timeout;
    try{
      return await Promise.race([
        chrome.tabs.sendMessage(tabId,
          {type:'FRAMEKEEP_READ_POST',postId:job.postId,thumb:job.thumb},{frameId:0}),
        new Promise(resolve=>{timeout=setTimeout(()=>resolve(null),Math.min(900,remaining))})
      ]);
    }catch{return null}
    finally{clearTimeout(timeout)}
  }
  async function collect(job) {
    const {postId,windowId,author}=job;
    const url='https://x.com/'+(author||'i')+'/status/'+postId;
    let helper;
    try{
      helper=await chrome.tabs.create({windowId,active:false,url});
      if(!Number.isInteger(helper.id))return {reason:'failed'};
      job.keep=!!helper.active;
      helpers.set(helper.id,job);
      const until=Date.now()+12500;
      let delay=80;
      while(Date.now()<until&&job.sources.size&&!job.gone){
        const result=await probe(helper.id,job,until-Date.now());
        const items=decode(result,postId);
        if(accepts(items,job))return {posts:[{postId,items}]};
        await wait(Math.min(delay,Math.max(0,until-Date.now())));
        delay=Math.min(450,delay+60);
      }
      return {reason:job.gone?'closed':'timeout'};
    }catch{return {reason:'failed'}}
    finally{
      if(helper?.id!=null){
        try {
          if(!job.keep&&!job.gone){
            const current=await chrome.tabs.get(helper.id);
            if(!current.active&&!current.pinned&&!job.keep&&!job.gone&&current.windowId===windowId)
              await chrome.tabs.remove(helper.id);
          }
        }catch{/* Already closed by Chrome or the user. */}
        helpers.delete(helper.id);
      }
    }
  }
  function read(msg,sender){
    const postId=M.digits(msg.postId),windowId=sender.tab.windowId;
    if(!postId||!Number.isInteger(windowId)||sender.frameId!==0||helpers.has(sender.tab.id))return Promise.resolve({reason:'invalid'});
    const thumb=M.validKey(msg.thumb)&&/^(?:v|g):/.test(msg.thumb)?msg.thumb:'';
    const index=Number.isInteger(msg.index)&&msg.index>=0&&msg.index<100?msg.index:-1;
    const count=Number.isInteger(msg.count)&&msg.count>=1&&msg.count<=8?msg.count:1;
    const author=M.handle(msg.author);
    const key=[windowId,postId,thumb||index].join('/');
    let job=jobs.get(key);
    if(!job){
      job={windowId,postId,author,thumb,index,count,keep:false,gone:false,sources:new Set([sender.tab.id])};
      jobs.set(key,job);
      job.result=collect(job).finally(()=>jobs.delete(key));
    }else job.sources.add(sender.tab.id);
    return job.result;
  }
  return {read};
})();
