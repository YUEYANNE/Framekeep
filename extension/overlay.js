(() => {
  'use strict';
  const M=FrameMedia;
  const feed=new Map(), mounts=new Map();
  let byPoster=new Map(),byMedia=new Map(),queued=false,disabled=false,dirty=false,batching=false;
  const rootSelector='[data-testid="videoPlayer"],[data-testid="videoComponent"]';
  function schedule(){
    if(queued||disabled)return;
    queued=true;
    requestAnimationFrame(()=>{queued=false;scan()});
  }
  function indexMedia(){
    byPoster.clear();byMedia.clear();
    for(const items of feed.values()) for(const item of items) {
      const p=M.posterKey(item.poster);
      if(p)byPoster.set(p,item);
      for(const alias of item.aliases)byMedia.set(alias,item);
    }
  }
  function remember(id,items){
    if(!id||!items.length)return;
    const merged=new Map();
    for(const item of [...(feed.get(id)||[]),...items]){
      const old=merged.get(item.key);
      if(!old||item.variants.length>=old.variants.length)merged.set(item.key,item);
    }
    feed.delete(id);
    feed.set(id,[...merged.values()].sort((a,b)=>a.index-b.index).slice(0,8));
    if(feed.size>450)feed.delete(feed.keys().next().value);
    dirty=true;
    schedule();
  }
  document.addEventListener('framekeep:media:v1',evt=>{
    try{
      if(typeof evt.detail!=='string'||evt.detail.length>131072)return;
      const data=JSON.parse(evt.detail);
      const id=M.digits(data.postId);
      if(!id||!Array.isArray(data.items))return;
      const items=data.items.slice(0,8).map(item=>M.normalize({...item,postId:id,author:data.author})).filter(Boolean);
      remember(id,items);
    }catch{/* Skip unrelated or incomplete events. */}
  });
  document.dispatchEvent(new CustomEvent('framekeep:ready:v1'));
  function coordinates(node){
    const url=typeof node==='string'?node:node?.href || node?.getAttribute('data-href') || '';
    const m=url.match(/\/status\/(\d{1,24})(?:\/(?:video|photo)\/(\d+))?/);
    const author=M.handle(url.match(/\/([\w]{1,30})\/status\/\d/)?.[1]);
    return m?{id:m[1],i:m[2]?Number(m[2])-1:-1,author:author==='web'?'':author}:null;
  }

  function context(box){
    const dialog=box.closest('[role="dialog"],[aria-modal="true"]');
    const article=box.closest('article');
    const here=coordinates(location.pathname);
    if(here&&here.i>=0&&(dialog||!article))return {...here,scope:dialog||box};
    const scope=article||box.closest('[data-testid="cellInnerDiv"]')||dialog||box;
    const direct=coordinates(box.closest('a[href*="/status/"],[data-href*="/status/"]'));
    if(direct)return {...direct,scope};
    for(let el=box;el;el=el.parentElement){
      if(el===scope||el.matches('[role="link"],[data-testid="quoteTweet"]')){
        const links=[...el.querySelectorAll('a[href*="/status/"],[data-href*="/status/"]')].filter(a=>{
          const wrapper=a.parentElement?.closest('[role="link"],[data-testid="quoteTweet"]');
          return !wrapper||wrapper===el||!el.contains(wrapper);
        });
        const ref=coordinates(links.find(a=>a.querySelector('time'))||links[0]);
        if(ref)return {...ref,scope:el};
        if(el.matches('[data-testid="quoteTweet"]'))return {id:'',i:-1,scope:el};
      }
      if(el===scope)break;
    }
    if(here&&(!article||article===document.querySelector('main article')&&article.querySelector('[data-testid="tweetText"]')))
      return {...here,scope};
    return {id:'',i:-1,scope};
  }
  function evidence(box,video){
    const loc=context(box);
    const sources=[video.currentSrc,video.src,...[...video.querySelectorAll('source')].map(s=>s.src)];
    const raw=sources.find(s=>M.pathKey(s)),key=M.pathKey(raw);
    const thumbs=[video.poster];
    const parent=box.closest('[data-testid="videoComponent"]');
    const visuals=parent&&parent.querySelectorAll("video").length===1?parent:box;
    for(const img of visuals.querySelectorAll('img'))thumbs.push(img.currentSrc,img.src);
    for(const div of visuals.querySelectorAll('[style*="pbs.twimg.com"]')){
      const match=div.style.backgroundImage?.match(/https:\/\/pbs\.twimg\.com\/[^"')\s]+/);
      if(match)thumbs.push(match[0]);
    }
    const poster=thumbs.find(s=>M.thumbAlias(s))||thumbs.find(s=>M.posterKey(s))||'';
    const thumb=M.thumbAlias(poster);
    const source=video.currentSrc||video.src||'';
    const fingerprint=[loc.id,loc.i,M.posterKey(poster),key,source].join('|');
    return {...loc,raw,key,thumb,poster,fingerprint,source};
  }
  const hints=new WeakMap();
  function playerInfo(video,ev,force=false){
    const prev=hints.get(video);
    if(!force&&prev?.fingerprint===ev.fingerprint)return prev;
    const result={fingerprint:ev.fingerprint,postId:'',items:[],hls:false};
    const take=e=>{
      if(typeof e.detail!=='string'||e.detail.length>131072)return;
      try{
        const d=JSON.parse(e.detail);
        result.postId=M.digits(d.postId);result.hls=!!d.hls;
        result.items=(Array.isArray(d.items)?d.items:[]).slice(0,8).map(v=>M.normalize({...v,
          postId:M.digits(v.postId)||ev.id||result.postId,index:v.index>=0?v.index:Math.max(ev.i,0)})).filter(Boolean);
      }catch{}
    };
    video.addEventListener('framekeep:reply:v1',take,{once:true});
    video.dispatchEvent(new CustomEvent('framekeep:probe:v1',{bubbles:true}));
    video.removeEventListener('framekeep:reply:v1',take);
    hints.set(video,result);
    return result;
  }
  function select(items,ev,video){
    if(!items?.length)return null;
    const {thumb,poster,i,id,scope,key}=ev;
    if(key)return items.find(x=>x.aliases.includes(key))||null;
    if(thumb){
      const num=thumb.startsWith('v:')?'m:'+thumb.split(':').pop():'';
      const hit=items.find(x=>x.aliases.includes(thumb)||x.aliases.includes(num)||M.thumbAlias(x.poster)===thumb);
      if(hit)return hit;
    }
    const byImage=poster&&items.find(x=>M.posterKey(x.poster)===M.posterKey(poster));
    if(byImage)return byImage;
    const videos=[...scope.querySelectorAll('video')].filter(v=>context(v).id===id);
    let pick=i>=0?items.find(x=>x.index===i):null;
    if(i<0&&items.length===1&&videos.length<=1)pick=items[0];
    if(i<0&&videos.length===items.length)pick=items[videos.indexOf(video)];
    if(pick&&thumb&&M.thumbAlias(pick.poster)&&M.thumbAlias(pick.poster)!==thumb)return null;
    if(pick&&thumb&&!pick.poster&&pick.aliases.some(a=>a.startsWith('v:')||a.startsWith('g:')))return null;
    return pick||null;
  }
  function identify(box,video,force=false){
    const ev=evidence(box,video);
    const {id,i,poster,raw,key,thumb}=ev;
    if(dirty){indexMedia();dirty=false}
    const primary=select(feed.get(id),ev,video);
    if(primary)return primary;
    if(key)return byMedia.get(key)||M.normalize({postId:id,index:Math.max(i,0),poster,variants:[{url:raw,bitrate:0}]});
    const saved=byPoster.get(M.posterKey(poster))||byMedia.get(thumb)||
      (thumb.startsWith('v:')&&byMedia.get('m:'+thumb.split(':').pop()));
    if(saved)return saved;
    const nearby=playerInfo(video,ev,force);
    return select(nearby.items,ev,video)||select(feed.get(nearby.postId),ev,video);
  }
  // Background tabs can suspend animations. Read the feed synchronously without
  // waiting for scan(), requesting playback, or selecting the first reply.
  chrome.runtime.onMessage.addListener((msg,sender,reply)=>{
    if(msg?.type!=='FRAMEKEEP_READ_POST'||sender.id!==chrome.runtime.id||sender.tab)return;
    const postId=M.digits(msg.postId);
    if(!postId||coordinates(location.pathname)?.id!==postId){reply(null);return}
    const matches=new Map();
    function add(x){
      if(!x)return;
      const prev=matches.get(x.key);
      if(!prev||x.variants.length>prev.variants.length)matches.set(x.key,x);
    }
    for(const x of feed.get(postId)||[])add(x);
    if(!matches.size||msg.thumb){
      for(const video of document.querySelectorAll('video')){
        const box=video.closest(rootSelector)||video.parentElement;
        if(!box)continue;
        const ev=evidence(box,video);
        if(ev.id!==postId)continue;
        const found=identify(box,video,true);
        if(found&&(!found.postId||found.postId===postId))add(found);
      }
    }
    reply({postId,items:[...matches.values()].slice(0,8)});
  });

  function acceptPosts(data){
    for(const post of data?.posts||[]){
      const id=M.digits(post?.postId);
      if(!id||!Array.isArray(post.items))continue;
      remember(id,post.items.map(v=>M.normalize({...v,postId:id})).filter(Boolean));
    }
  }

  // Prefer already fetched, complete files. Avoid playlists, init fragments and
  // unrelated players on a multi-video page. A matching stable thumbnail is required.
  function loadedFile(ev,postId){
    if(!ev.thumb)return null;
    const variants=[];
    for(const row of performance.getEntriesByType('resource')){
      if(!row.name.startsWith('https://video.twimg.com/')||M.pathKey(row.name)!==ev.thumb)continue;
      const path=new URL(row.name).pathname;
      if(!/^\/(?:(?:ext_tw_video|amplify_video)\/\d+\/(?:pu\/)?vid\/(?:[\w-]+\/)?\d+x\d+\/|tweet_video\/)[\w-]+\.mp4$/i.test(path))continue;
      variants.push({url:row.name});
    }
    return M.normalize({postId,author:ev.author,poster:ev.poster,index:Math.max(ev.i,0),variants});
  }
  // While a public lookup is pending, a timeline can recycle its video element.
  // Never let that response start a download on a different card.
  function sameCard(box,video,ev){
    if(!box.isConnected||!video.isConnected||box.querySelector('video')!==video)return false;
    const now=evidence(box,video);
    return ev.id===now.id&&ev.i===now.i&&(!ev.source||!now.source||ev.source===now.source||ev.thumb&&ev.thumb===now.thumb)&&
      (!ev.thumb||!now.thumb||ev.thumb===now.thumb)&&
      (!ev.poster||!now.poster||M.posterKey(ev.poster)===M.posterKey(now.poster));
  }
  // A virtualized feed may discard a card while the user scrolls. Only complete
  // the original click when the same post and CDN video ID are both available.
  async function saveDetached(item,postId,thumb){
    if(!item||item.postId!==postId||!item.aliases.includes(thumb))return;
    const status=await request({type:'STATUS',aliases:item.aliases});
    if(status.quality==='best'&&status.state==='new'){
      await request({type:'START',item,url:item.variants[0].url,again:false});
    }
  }
  // Mouse clicks can leave focus on the button. Only keyboard focus or an
  // open menu should keep the picker expanded once the pointer moves away.
  const compact='.wrap[data-rest]:not(:hover):not(:has(button:focus-visible,button[aria-expanded=true]))';
  const style=String.raw`
    :host{all:initial!important;position:absolute!important;right:10px!important;top:10px!important;z-index:2147483600!important;pointer-events:none!important;display:block!important;direction:ltr!important;color-scheme:light!important}
    *{box-sizing:border-box}button{all:unset;box-sizing:border-box;font:600 13px/1.2 system-ui,"PingFang SC","Microsoft YaHei UI",sans-serif;cursor:pointer;pointer-events:auto;color:inherit;display:flex;align-items:center;justify-content:center;gap:5px}
    button:focus-visible{outline:2px solid #80cbff;outline-offset:2px}
    .wrap{
      --glass:11 16 22;--opacity:.92;--edge:rgb(255 255 255/.38);--ink:#fff;
      --caption:0px;--picker:0px;--ease:cubic-bezier(.22,.78,.23,1);
      display:flex;align-items:center;pointer-events:auto;border-radius:18px;font-size:13px;
      width:calc(37px + var(--caption) + var(--picker));
      color:var(--ink);border:1px solid var(--edge);
      background:linear-gradient(167deg,rgb(255 255 255/.14),rgb(255 255 255/.018) 52%,rgb(255 255 255/.055)),rgb(var(--glass)/var(--opacity));
      box-shadow:inset 0 1px 0 rgb(255 255 255/.18),inset 0 -1px 0 rgb(255 255 255/.055),0 1px 3px rgb(0 0 0/.18),0 5px 14px rgb(0 0 0/.14);
      text-shadow:0 1px 2px rgb(0 0 0/.32)
    }
    @supports (backdrop-filter:blur(1px)){
      .wrap{--opacity:.57;backdrop-filter:blur(16px) saturate(78%) brightness(.42)}
    }
    .wrap[data-state=none]{--ink:#f0f4f8;--edge:rgb(255 255 255/.3)}
    .wrap[data-state=looking]{--ink:#e0f2ff;--edge:rgb(212 236 255/.53)}
    .wrap[data-state=pending]{--glass:8 25 43;--ink:#c3e6ff;--edge:rgb(163 215 255/.72)}
    .wrap[data-state=done]{--glass:13 40 30;--ink:#76ffb2;--edge:rgb(102 245 166/.88)}
    .wrap[data-state=looking],.wrap[data-state=pending],.wrap[data-state=done]{--caption:calc(3em + 5px)}
    .wrap[data-more]{--picker:32px}
    .wrap button{min-width:0;height:32px;border-radius:17px;padding:0 9px;white-space:nowrap;gap:0}
    .wrap button:first-child{flex:1;justify-content:flex-start}
    .wrap[data-more] button:first-child{border-radius:17px 0 0 17px}
    .mark{flex:none;display:grid;width:17px;height:17px}
    .mark svg{grid-area:1/1;opacity:0;transform:scale(.74) translateY(-2px)}
    [data-state=new] .new,[data-state=none] .none,[data-state=looking] .spinner,
    [data-state=pending] .spinner,[data-state=done] .done{opacity:1;transform:none}
    .caption{position:relative;flex:1;min-width:0;height:100%;pointer-events:none}
    .caption span{display:flex;align-items:center;position:absolute;inset:0 auto 0 5px}
    .caption .out{opacity:0}
    .caption .out::before{content:attr(data-text)}
    .wrap button+button{
      position:relative;flex:none;padding:0;width:var(--picker);overflow:clip;
      border-radius:0 17px 17px 0;visibility:hidden;opacity:0;pointer-events:none
    }
    .wrap[data-more] button+button{visibility:visible;opacity:1;pointer-events:auto}
    .wrap button+button svg{flex:none}
    .wrap button+button::before{content:"";position:absolute;left:0;width:1px;height:14px;background:currentColor;opacity:.32}
    .wrap button[aria-expanded=true] svg{transform:rotate(180deg)}
    .wrap button:hover,.wrap button[aria-expanded=true]{background:rgb(255 255 255/.11)}
    .wrap[data-state=done] button:is(:hover,[aria-expanded=true]){background:rgb(0 25 14/.18)}
    .wrap button:active{box-shadow:inset 0 0 0 24px rgb(0 0 0/.15)}
    ${compact}{width:34px;--picker:0px;opacity:.48}
    ${compact} button:first-child{padding:0 7.5px;border-radius:17px}
    ${compact} .caption{opacity:0;transform:translateX(-3px);visibility:hidden}
    ${compact} button+button{opacity:0;visibility:hidden;pointer-events:none}
    @media (prefers-reduced-motion:no-preference){
      .wrap{transition:width .26s var(--ease),color .24s ease,border-color .24s ease,background-color .24s ease,opacity .13s ease-out}
      .wrap button{transition:background-color .14s,border-radius .24s var(--ease),padding .26s var(--ease)}
      .wrap button+button{transition:width .26s var(--ease),opacity .12s,visibility .12s,background-color .14s}
      .wrap[data-more] button+button{transition-delay:0s,.055s,0s,0s}
      .wrap button+button svg{transition:transform .2s var(--ease)}
      .mark{transition:transform .13s var(--ease)}
      button:active .mark{transform:scale(.87)}
      .mark svg{transition:opacity .095s,transform .22s var(--ease)}
      [data-state=new] .new,[data-state=none] .none,[data-state=looking] .spinner,
      [data-state=pending] .spinner,[data-state=done] .done{transition-delay:.03s,0s}
      [data-state=looking] .spinner path,[data-state=pending] .spinner path{
        transform-origin:center;animation:turn .88s linear infinite
      }
      [data-state=done] .done path{stroke-dasharray:1;animation:check .25s .045s var(--ease) backwards}
      .caption .in{animation:enter .16s .09s var(--ease) backwards}
      .caption .out{animation:leave .085s ease-out}
      .wrap[data-fold]{transition-delay:.08s,0s,0s,0s}
      .wrap[data-fold] button+button{transition-delay:.08s,.08s,.08s,0s}
      .wrap[data-rest] .caption{transition:opacity .15s .1s,transform .18s var(--ease) .1s}
      /* Clear the label before resizing. The check stays bright until the
         right-anchored glass has reached a circle, then the whole badge dims. */
      ${compact}{
        --shrink:.28s cubic-bezier(.36,0,.2,1) .08s;
        transition:width var(--shrink),opacity .28s ease-in-out .4s
      }
      ${compact} button:first-child{transition:padding var(--shrink),border-radius .2s,background-color .14s}
      ${compact} .caption{transition:opacity .08s,transform .08s,visibility .08s}
      ${compact} button+button{transition:width var(--shrink),opacity .08s,visibility .08s}
      @keyframes turn{to{transform:rotate(360deg)}}
      @keyframes check{from{stroke-dashoffset:1}to{stroke-dashoffset:0}}
      @keyframes enter{from{opacity:0;transform:translateY(5px)}to{opacity:1;transform:none}}
      @keyframes leave{from{opacity:1;transform:none}to{opacity:0;transform:translateY(-5px)}}
    }
    @media (prefers-reduced-transparency:reduce){.wrap{--opacity:1;backdrop-filter:none;opacity:1!important}}
    @media (forced-colors:active){.wrap{backdrop-filter:none;background:ButtonFace;color:ButtonText;border-color:ButtonText;opacity:1!important}}
    svg{width:17px;height:17px;fill:none;stroke:currentColor;stroke-width:2.05;stroke-linecap:round;stroke-linejoin:round}
    .panel{
      position:absolute;right:var(--shift,0px);top:40px;width:min(204px,var(--room,204px));max-height:var(--limit,220px);
      transform-origin:calc(100% - 17px) -23px;
      container-type:inline-size;overflow-y:auto;overscroll-behavior:contain;padding:6px;pointer-events:auto;
      background:#fafafa;color:#272727;border:1px solid rgb(255 255 255/.8);border-radius:17px;
      box-shadow:inset 0 1px 0 rgb(255 255 255/.55),inset 0 -1px 0 rgb(255 255 255/.14),0 1px 4px rgb(0 0 0/.1),0 10px 28px rgb(0 0 0/.18);
      font:13px/1.45 system-ui,"PingFang SC","Microsoft YaHei UI",sans-serif;font-variant-numeric:tabular-nums;
      scrollbar-width:thin
    }
    @supports (backdrop-filter:blur(1px)){
      .panel{
        background:linear-gradient(145deg,rgb(255 255 255/.34),transparent 70%),rgb(252 252 252/.74);
        backdrop-filter:blur(23px) saturate(0%) brightness(1.06)
      }
    }
    @media (prefers-reduced-transparency:reduce){.panel{background:#fafafa;backdrop-filter:none}}
    .panel button{
      position:relative;isolation:isolate;padding:10px 9px;width:100%;justify-content:space-between;border-radius:11px;
      flex-wrap:wrap;row-gap:2px;overflow-wrap:anywhere;font-variant-numeric:tabular-nums
    }
    .panel button::before{
      content:"";position:absolute;inset:0;z-index:-1;pointer-events:none;
      background:rgb(0 0 0/.075);border-radius:inherit;opacity:0
    }
    .panel button::after{
      content:"";position:absolute;top:0;left:9px;right:9px;height:1px;pointer-events:none;
      background:rgb(0 0 0/.105);transform:scaleY(.65)
    }
    .panel button:is(:hover,:focus-visible)::before{opacity:1}
    .panel button:is(:hover,:focus-visible)::after,.panel button:is(:hover,:focus-visible)+button::after{opacity:0}
    .panel button:active::before{background:rgb(0 0 0/.13)}
    .panel button:focus-visible{outline:2px solid #555;outline-offset:0}
    .panel .batch::after{background:rgb(0 0 0/.24)}
    @media (prefers-reduced-motion:no-preference){
      .panel button::before{transition:opacity .11s,transform .16s cubic-bezier(.22,.8,.3,1),background-color .1s}
      .panel button::after{transition:opacity .1s}
      /* Start the next highlight towards the hovered row, without moving its hit area. */
      .panel button:hover+button:not(:focus-visible)::before{transform:translateY(-20%)}
      .panel button:has(+button:hover):not(:focus-visible)::before{transform:translateY(20%)}
      .panel button:active::before{transform:scale(.97)}
    }
    .panel p{padding:5px 8px;margin:0;overflow-wrap:anywhere}
    .panel .heading{font-size:12px;line-height:1.45;color:#4b4b4b;font-weight:600;padding:5px 9px 8px}
    .panel small{font:12px/1.4 system-ui;color:#515151;font-variant-numeric:tabular-nums}
    @container (max-width:175px){
      .panel p,.panel .heading{padding:5px 6px 7px}
      .panel button{font-size:12px;padding:8px 5px;column-gap:4px}
      .panel button::after{left:6px;right:6px}
      .panel small{font-size:11.5px}
    }
    @container (max-width:140px){
      .panel button{flex-direction:column;align-items:flex-start;padding-block:6px}
    }
    @media (forced-colors:active){
      .panel{background:Canvas;color:CanvasText;border-color:CanvasText;backdrop-filter:none}
      .panel small{color:CanvasText}
    }
    [hidden]{display:none!important}
    .panel[hidden][data-exit]{display:block!important;pointer-events:none}
    .panel[data-exit] button{pointer-events:none}
  `;
  function make(tag,cls,label){
    const el=document.createElement(tag);
    if(cls)el.className=cls;
    if(label)el.textContent=label;
    return el;
  }
  const paths={new:'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',spinner:'M4 12a8 8 0 1 0 8-8',done:'M4 12l5 5L20 6',none:'M4 5h4M4 5v4M20 5h-4M20 5v4M12 9v10m-4-4 4 4 4-4',menu:'m7 10 5 5 5-5'};
  function icon(state){
    const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');
    svg.setAttribute('viewBox','0 0 24 24');
    svg.setAttribute('aria-hidden','true');
    svg.setAttribute('class',state);
    const p=document.createElementNS(ns,'path');
    if(state==='done')p.setAttribute('pathLength','1');
    p.setAttribute('d',paths[state]);svg.append(p);return svg;
  }
  async function request(payload){
    if(!chrome.runtime?.id)throw Error('Framekeep 已更新，请刷新页面');
    const res=await chrome.runtime.sendMessage(payload);
    if(!res?.ok)throw Error(res?.error||'无法连接 Framekeep，请刷新页面');
    return res;
  }

  function batchCandidates(){
    const entries=new Map();
    for(const ctrl of mounts.values()){
      const entry=ctrl.candidate();
      if(entry && ctrl.host.isConnected && ctrl.host.getClientRects().length)entries.set(entry.key,entry);
    }
    return [...entries.values()];
  }
  // Scale around the chevron, sampling an underdamped spring on the way in.
  // A short lift on dismissal gives the return stroke a softer start.
  function popFrames(show,scale,opacity){
    const frame=(s,a)=>({transform:'scale('+s+')',opacity:a});
    if(!show){
      const lift=scale>=.985&&scale<=1.004 ? .012 : 0;
      return [
        {...frame(scale,opacity),easing:'ease-out'},
        {...frame(scale+lift,opacity),offset:lift ? .22 : .04,easing:'cubic-bezier(.4,0,.42,1)'},
        frame(.76,0)
      ];
    }
    return Array.from({length:35},(_,i)=>{
      if(i===34)return frame(1,1);
      const t=i/100,decay=Math.exp(-16*t)*(Math.cos(21*t)+16/21*Math.sin(21*t));
      return frame(1-(1-scale)*decay,1-(1-opacity)*Math.max(0,1-t/.135)**2);
    });
  }
  // X can crop a wide player inside a narrower post. Only track clipping
  // ancestors while the menu is open. Leave room for the spring on both sides.
  function watchPanel(box,host,panel){
    const clips=[];
    const observer=new ResizeObserver(fit);
    observer.observe(box);
    for(let el=box.parentElement;el&&el!==document.documentElement;el=el.parentElement){
      const css=getComputedStyle(el);
      const x=css.overflowX!=='visible',y=css.overflowY!=='visible';
      if(x||y){
        clips.push({el,x,y});
        observer.observe(el);
      }
    }
    function fit(){
      const rect=box.getBoundingClientRect(),anchor=host.getBoundingClientRect();
      if(!rect.width||!rect.height)return;
      const sx=rect.width/box.offsetWidth,sy=rect.height/box.offsetHeight;
      let left=Math.max(0,rect.left),right=Math.min(document.documentElement.clientWidth,rect.right);
      let bottom=Math.min(document.documentElement.clientHeight,rect.bottom);
      for(const {el,x,y} of clips){
        const r=el.getBoundingClientRect();
        if(x){left=Math.max(left,r.left);right=Math.min(right,r.right)}
        if(y)bottom=Math.min(bottom,r.bottom);
      }
      const edge=Math.min(anchor.right,right-10*sx);
      panel.style.setProperty('--shift',(anchor.right-edge)/sx+'px');
      panel.style.setProperty('--room',Math.max(0,(edge-left)/sx-10)+'px');
      panel.style.setProperty('--limit',Math.max(62,(bottom-anchor.top)/sy-50)+'px');
    }
    fit();
    window.addEventListener('resize',fit);
    document.addEventListener('scroll',fit,true);
    return ()=>{
      observer.disconnect();
      window.removeEventListener('resize',fit);
      document.removeEventListener('scroll',fit,true);
    };
  }
  function mount(box){
    const host=make('div');
    host.dataset.framekeep='1';
    if(getComputedStyle(box).position==='static')box.style.position='relative';
    const shadow=host.attachShadow({mode:'closed'});
    const css=make('style','',style),wrap=make('div','wrap'),btn=make('button'),more=make('button'),panel=make('div','panel');
    btn.type=more.type='button';
    const mark=make('span','mark'),caption=make('span','caption');
    mark.append(icon('none'),icon('new'),icon('spinner'),icon('done'));
    caption.setAttribute('aria-hidden','true');
    btn.append(mark,caption);
    panel.hidden=panel.inert=true;
    more.title='选择画质';more.setAttribute('aria-label',more.title);
    more.setAttribute('aria-expanded','false');
    more.append(icon('menu'));wrap.append(btn,more);shadow.append(css,wrap,panel);
    for(const ev of ['pointerdown','pointerup','mousedown','mouseup','dblclick','touchstart','touchend']){
      shadow.addEventListener(ev,e=>e.stopPropagation());
    }
    shadow.addEventListener('click',e=>{e.stopPropagation();e.preventDefault()});
    shadow.addEventListener('keydown',e=>{e.stopPropagation();if(e.key==='Escape'){close();btn.focus()}});
    box.append(host);
    let item,state='none',quality='best',token=0,timer,completedAt=0,busy=false,resolving=false;
    let pop=null,unwatch;
    function present(show,instant=false){
      clearTimeout(timer);
      const alreadyOpen=!panel.hidden;
      if(!instant&&alreadyOpen===show)return;
      if(show)unwatch=watchPanel(box,host,panel);
      else{unwatch?.();unwatch=null}
      const animate=!instant&&host.isConnected&&!matchMedia('(prefers-reduced-motion: reduce)').matches;
      let scale=show ? .76 : 1,opacity=show?0:1;
      if(pop){
        // Reverse from the visible frame when consecutive clicks interrupt a spring.
        if(animate){
          const live=getComputedStyle(panel);
          scale=live.transform==='none'?1:new DOMMatrixReadOnly(live.transform).a;
          opacity=Number(live.opacity);
        }
        pop.cancel();
        pop=null;
      }
      panel.toggleAttribute('data-exit',animate&&!show);
      panel.hidden=panel.inert=!show;
      more.setAttribute('aria-expanded',String(show));
      if(!animate)return;
      const current=panel.animate(popFrames(show,scale,opacity),{duration:show?340:190,fill:'both'});
      pop=current;
      current.onfinish=()=>{
        if(pop!==current)return;
        panel.removeAttribute('data-exit');
        current.cancel();
        pop=null;
      };
    }
    function close(){present(false)}
    function open(){
      for(const it of mounts.values())if(it.host!==host)it.close();
      present(true);
    }
    function info(text){panel.replaceChildren(make('p','',text));open();timer=setTimeout(close,4300)}
    let captionSince=0,restTimer;
    function dispose(){
      clearTimeout(restTimer);
      present(false,true);
      host.remove();
    }
    function render(){
      const s=resolving?'looking':state;
      const hasPicker=!!item&&(s==='new'||s==='done');
      // Keep both buttons mounted so an interrupted transition can reverse
      // from its current width. Repeated status events must not restart it.
      wrap.toggleAttribute('data-more',hasPicker);
      more.disabled=!hasPicker;
      if(wrap.dataset.state===s)return;
      clearTimeout(restTimer);
      wrap.removeAttribute('data-rest');
      wrap.dataset.state=s;
      if(s==='done'){
        restTimer=setTimeout(()=>{
          if(host.isConnected&&wrap.dataset.state==='done')wrap.setAttribute('data-rest','');
        },1500);
      }
      btn.title='X 网页视频下载器 · Framekeep\n'+{looking:'正在查找视频，找到后自动继续',pending:'正在下载',
        done:'已下载，点击可重新保存',none:'查找并下载视频',new:'保存视频'}[s];
      btn.setAttribute('aria-label',btn.title);
      btn.setAttribute('aria-busy',String(s==='pending'||s==='looking'));
      const text={looking:'解析中',pending:'保存中',done:'已下载'}[s]||'';
      const previous=caption.textContent;
      // A tiny file may complete before the pending caption became visible.
      // Do not introduce that caption for a single frame on the way out.
      const now=performance.now(),leave=!!previous&&now-captionSince>=160;
      wrap.toggleAttribute('data-fold',leave&&!text);
      if(previous===text)return;
      captionSince=now;
      caption.replaceChildren();
      if(leave){
        const out=make('span','out');
        out.dataset.text=previous;
        caption.append(out);
      }
      if(text)caption.append(make('span','in',text));
    }
    function paint(s){
      state=s;
      render();
    }

    let unavailableKey='',probeBusy=false,failure='';
    async function refresh(revision){
      if(!item&&!unavailableKey)return;
      const n=++token;
      try {
        const response=await request({type:'STATUS',aliases:item?.aliases||[unavailableKey]});
        if(n!==token)return;
        completedAt=response.completedAt;quality=response.quality;failure='';
        const interrupted=state==='pending'&&response.state!=='pending'&&revision?.event==='interrupted';
        paint(!item&&response.state==='new'?'none':response.state);
        if(interrupted)info('下载未完成，可再次尝试');
      }catch(err){
        if(n===token){failure=err.message||'后台暂时没有响应';paint('none')}
      }
    }
    function update(next,thumb='',refreshNow=true){
      if(item?.key===next?.key&&item!==undefined&&item?.aliases.join('|')===next?.aliases.join('|')&&
         (next||thumb===unavailableKey)){
        item=next;
        return;
      }
      token++;item=next;unavailableKey=next?'':thumb;busy=false;completedAt=0;failure='';close();paint('none');
      if(refreshNow&&(next||thumb))refresh();
    }
    function looking(){
      close();
      resolving=true;
      render();
    }
    async function activate(showMenu){
      if(busy||probeBusy||state==='pending')return;
      const video=box.querySelector('video');
      if(!video){info('播放器正在切换，请稍后再点');return}
      const ev=evidence(box,video);
      let postId=ev.id;
      const path=location.pathname;
      const detached=()=>!showMenu&&ev.thumb&&postId&&location.pathname===path&&
        !box.isConnected&&!video.isConnected;
      function resolved(data){
        acceptPosts(data);
        if(detached())return feed.get(postId)?.find(x=>x.aliases.includes(ev.thumb));
        return identify(box,video,true)||loadedFile(ev,postId);
      }
      probeBusy=true;
      try{
        let next=identify(box,video,true);
        if(!next){
          const nearby=playerInfo(video,ev);
          postId=postId||nearby.postId;
          next=loadedFile(ev,postId);
          if(!next&&!postId){info('暂时无法定位这段视频，请等列表加载后再试。');return}
          if(!next){
            looking();
            const count=[...ev.scope.querySelectorAll('video')].filter(v=>context(v).id===ev.id).length;
            const reply=await request({type:'LOOKUP',postId});
            if(!sameCard(box,video,ev)&&!detached())return;
            next=resolved(reply);
            if(!next&&coordinates(location.pathname)?.id!==postId){
              looking();
              const result=await request({type:'RESOLVE_POST',postId,thumb:ev.thumb,
                author:ev.author||'',index:ev.i,count});
              if(!sameCard(box,video,ev)&&!detached())return;
              next=resolved(result);
            }
            if(detached())return await saveDetached(next,postId,ev.thumb);
            if(!next){
              const hls=reply.playlist||nearby.hls;
              info(hls?'只有 HLS 播放列表，未发现可保存的 MP4。':
                '未找到与当前视频匹配的 MP4，本次未下载。请稍后再试。');
              return;
            }
          }
          if(next?.postId)remember(next.postId,[next]);
        }
        const mustRefresh=!item||item.key!==next.key||state==='none'||failure;
        update(next,'',false);
        if(mustRefresh)await refresh();
        if(detached())return await saveDetached(next,postId,ev.thumb);
        if(!sameCard(box,video,ev)||!item||item.key!==next.key)return;
        if(failure||state==='none'){info('未能读取下载状态。请重新加载 Framekeep，再刷新 X 标签页。');return}
        resolving=false;
        if(state==='pending')return;
        if(state==='new'&&quality==='best'&&!showMenu)await save(item.variants[0],false);
        else menu();
      }catch(err){
        if(sameCard(box,video,ev))info('Framekeep 后台未响应。请重新加载扩展，再刷新 X 页面。');
      }finally{probeBusy=false;resolving=false;render()}
    }
    async function save(variant,again){
      if(!item||busy||state==='pending')return;
      const original=item;
      busy=true;close();paint('pending');
      try{
        const r=await request({type:'START',item:original,url:variant.url,again});
        if(item?.key===original.key) {
          paint(r.state);
          if(r.state==='new')info('未能完成下载，请重试');
        }
      }catch(err){
        if(item?.key===original.key){info(err.message||'下载没有开始，请刷新后重试');refresh()}
      }finally{if(item?.key===original.key)busy=false}
    }
    function menu(){
      if(!item||state==='none')return;
      if(state==='pending'||busy)return;
      if(!panel.hidden){close();return}
      const again=state==='done';
      const heading=again?'重新下载 · '+new Date(completedAt).toLocaleDateString():'选择画质';
      panel.replaceChildren(make('p','heading',heading));
      const original=item;
      item.variants.forEach((v,i)=>{
        const el=make('button','',v.width?v.width+' × '+v.height:'MP4 '+(i+1));
        el.type='button';
        el.append(make('small','',v.bitrate?(v.bitrate/1000000).toFixed(2)+' Mbps':i===0?'推荐':'保存'));
        el.addEventListener('click',e=>{if(e.isTrusted&&item?.key===original.key)save(v,again)});
        panel.append(el);
      });
      const queue=batchCandidates();
      if(!batching && queue.length>1){
        const batch=make('button','batch','批量保存 '+queue.length+' 段');
        batch.type='button';
        batch.append(make('small','','最高码率'));
        batch.addEventListener('click',async e=>{
          if(!e.isTrusted||batching)return;
          batching=true;
          let stopped=false,errors=0,handled=0;
          const text=make('p','','正在提交下载…'),stop=make('button','','停止后续任务');
          stop.type='button';
          stop.addEventListener('click',()=>{stopped=true});
          panel.replaceChildren(text,stop);
          try{
            for(const entry of queue){
              if(stopped||!host.isConnected||panel.hidden)break;
              try{
                await request({type:'START',item:entry,url:entry.variants[0].url,again:false});
              }catch{errors++}
              text.textContent='已处理 '+(++handled)+' / '+queue.length;
              await new Promise(resolve=>setTimeout(resolve,480));
            }
            if(!panel.hidden)info('已处理 '+handled+' 段'+(errors?'，提交失败 '+errors+' 段':'')+'。结果请看下载记录。');
          }finally{batching=false}
        });
        panel.append(batch);
      }
      open();
    }
    btn.addEventListener('click',e=>{
      if(!e.isTrusted||busy||state==='pending')return;
      activate(false);
    });
    more.addEventListener('click',e=>{if(e.isTrusted)activate(true)});
    return {host,update,close,dispose,refresh,candidate:()=>state==='new'&&!busy?item:null};
  }
  function scan(){
    if(!chrome.runtime?.id){disabled=true;observer.disconnect();return}
    if(dirty){indexMedia();dirty=false}
    const boxes=new Set();
    if(!/^\/(?:i\/)?(?:messages|chat)(?:\/|$)/i.test(location.pathname)){
      for(const video of document.querySelectorAll('video')){
        const box=video.closest(rootSelector)||video.parentElement;
        if(!box||boxes.has(box)||box===document.body)continue;
        if(!box.closest('article,[role="dialog"],[aria-modal="true"]')&&!coordinates(location.pathname)&&!box.matches(rootSelector))continue;
        boxes.add(box);
        let ctrl=mounts.get(box);
        if(!ctrl||ctrl.host.parentElement!==box){ctrl?.dispose();ctrl=mount(box);mounts.set(box,ctrl)}
        const matched=identify(box,video);
        ctrl.update(matched,matched?'':evidence(box,video).thumb);
      }
    }
    for(const [box,ctrl] of mounts) if(!boxes.has(box)){
      ctrl.dispose();mounts.delete(box);
    }
  }
  const observer=new MutationObserver(schedule);
  observer.observe(document,{subtree:true,childList:true,attributes:true,attributeFilter:['poster','src','data-href','href']});
  document.addEventListener('pointerdown',e=>{
    for(const ctrl of mounts.values())if(e.target!==ctrl.host)ctrl.close();
  },true);
  document.addEventListener('loadedmetadata',schedule,true);
  window.addEventListener('popstate',schedule);
  window.addEventListener('pageshow',()=>{schedule();for(const ctrl of mounts.values())ctrl.refresh()});
  chrome.storage.onChanged.addListener((changes,area)=>{
    if(area==='local'&&(changes.revision||changes.settings))for(const ctrl of mounts.values())ctrl.refresh(changes.revision?.newValue);
  });
  schedule();
})();
