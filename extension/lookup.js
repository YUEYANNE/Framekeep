// Public embed metadata only. Keep lookups outside the database write queue.
// No session cookies, login tokens, credentials, or third-party parsing service.
'use strict';
globalThis.FrameLookup=(()=>{
  const active=new Map();
  const M=FrameMedia;
  function parse(root,id){
    const posts=[],seen=new Set();
    let playlist=false;
    for(const obj of [root,root?.quoted_tweet,root?.retweeted_status]){
      if(!obj||typeof obj!=='object')continue;
      const postId=M.digits(obj.id_str)||M.digits(obj.rest_id)||(obj===root?id:'');
      if(!postId||seen.has(postId)||(obj===root&&postId!==id))continue;
      seen.add(postId);
      const author=M.handle(obj.user?.screen_name);
      const media=[obj.mediaDetails,obj.extended_entities?.media,obj.entities?.media].find(a=>Array.isArray(a)&&a.length)||[];
      const items=[];
      function add(m,index){
        const info=m?.video_info||m?.videoInfo||m?.video||m;
        const vs=info?.variants||info?.sources;
        if(!Array.isArray(vs))return;
        if(vs.some(v=>/\.m3u8(?:\?|$)/i.test(v?.url||v?.src||'')))playlist=true;
        const item=M.normalize({postId,author,index,mediaId:M.digits(m?.id_str)||M.digits(String(m?.media_key||'').replace(/^\d+_/,'')),
          poster:m?.media_url_https||m?.poster||info?.poster||obj.video?.poster||'',variants:vs});
        if(item&&!items.some(x=>x.key===item.key))items.push(item);
      }
      media.slice(0,8).forEach(add);
      if(!items.length&&obj.video&&media.length<=1)add(obj.video,0);
      if(items.length)posts.push({postId,author,items});
    }
    return {posts,playlist};
  }
  async function resolve(id){
    const u=new URL('https://cdn.syndication.twimg.com/tweet-result');
    // Numeric parameter used by public X embeds, derived solely from the post ID.
    const embed=(Math.PI*(Number(id)/1e15)).toString(36).replace(/[0.]/g,'');
    u.search=new URLSearchParams({id,lang:'en',token:embed});
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),1500);
    try{
      const res=await fetch(u,{credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',signal:controller.signal});
      if(res.status===429)return {reason:'busy'};
      if([401,403,404].includes(res.status))return {reason:'unavailable'};
      if(!res.ok||Number(res.headers.get('content-length'))>2000000)return {reason:'network'};
      const json=await res.json();
      if(!json||json.__typename==='TweetTombstone'||!Object.keys(json).length)return {reason:'unavailable'};
      return parse(json,id);
    }catch(e){return {reason:controller.signal.aborted?'timeout':'network'}}
    finally{clearTimeout(timer)}
  }
  function lookup(id){
    if(!M.digits(id))return Promise.resolve({reason:'missing'});
    if(!active.has(id))active.set(id,resolve(id).finally(()=>active.delete(id)));
    return active.get(id);
  }
  return {lookup};
})();
