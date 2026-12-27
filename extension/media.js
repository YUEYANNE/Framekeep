// Shared by the isolated content script and worker. No page credentials are used.
'use strict';
globalThis.FrameMedia = (() => {
  const digits = s => typeof s === 'string' && /^\d{1,24}$/.test(s) ? s : '';
  const handle = s => typeof s === 'string' && /^[A-Za-z0-9_]{1,30}$/.test(s) ? s : '';
  const validKey = s => typeof s === 'string' && /^(?:m:\d{1,24}|v:(?:ext_tw_video|amplify_video):\d{1,24}|g:[A-Za-z0-9_-]{1,160}|p:\d{1,24}:\d{1,2})$/.test(s);
  function mp4(raw) {
    if (typeof raw !== 'string' || raw.length > 4096) return null;
    try {
      const u = new URL(raw);
      if (u.origin !== 'https://video.twimg.com' || u.username || u.password || u.hash) return null;
      if (!/^\/(?:ext_tw_video|amplify_video|tweet_video)\/[\w./~%+-]+\.mp4$/i.test(u.pathname)) return null;
      if(/\/(?:init|map|segment|chunk)[-_.\d]*\.mp4$/i.test(u.pathname))return null;
      return u;
    } catch {return null}
  }
  // Deliberately ignore CDN query strings, file names, dimensions and encoding.
  function pathKey(url) {
    const u = mp4(url);
    if (!u) return '';
    const m = u.pathname.match(/^\/(ext_tw_video|amplify_video)\/(\d{1,24})\//);
    if (m) return 'v:'+m[1]+':'+m[2];
    const g = u.pathname.match(/^\/tweet_video\/([\w-]{1,160})\.mp4$/);
    return g ? 'g:'+g[1] : '';
  }
  function posterKey(raw) {
    if (!raw || typeof raw !== 'string' || raw.length > 4096) return '';
    try {
      const u = new URL(raw);
      if (u.origin !== 'https://pbs.twimg.com') return '';
      return u.pathname.replace(/:(?:orig|large|medium|small|thumb)$/,'').replace(/\.(?:jpg|png|webp|jpeg)$/i,'');
    } catch { return '' }
  }
  function thumbAlias(raw) {
    const p = posterKey(raw);
    const m = p.match(/^\/(ext_tw_video|amplify_video)_thumb\/(\d{1,24})(?:\/|$)/);
    const g = p.match(/^\/tweet_video_thumb\/([\w-]{1,160})$/);
    return m ? 'v:'+m[1]+':'+m[2] : g ? 'g:'+g[1] : '';
  }
  function normalize(data) {
    if (!data || !Array.isArray(data.variants)) return null;
    const mediaId=digits(data.mediaId), postId=digits(data.postId);
    const author=handle(data.author);
    const index=Number.isInteger(data.index) && data.index>=0 && data.index<100 ? data.index:0;
    const byUrl=new Map();
    for(const v of data.variants.slice(0,32)){
      const url=mp4(v?.url || v?.src);
      if (!url) continue;
      const dim=url.pathname.match(/\/(\d{2,5})x(\d{2,5})\//);
      const width=dim?Number(dim[1]):0, height=dim?Number(dim[2]):0;
      const rate=Number(v.bitrate??v.bitRate??0);
      const bitrate=Number.isSafeInteger(rate) && rate>0?rate:0;
      if(!byUrl.has(url.href)||byUrl.get(url.href).bitrate<bitrate)byUrl.set(url.href,{url:url.href,bitrate,width,height});
    }
    let variants=[...byUrl.values()].sort((a,b)=>b.bitrate-a.bitrate || b.width*b.height-a.width*a.height);
    if (!variants.length) return null;
    let paths=[...new Set(variants.map(v=>pathKey(v.url)).filter(Boolean))];
    if (paths.length>1) {
      const match=paths.find(p=>p===thumbAlias(data.poster))||paths.find(p=>mediaId&&p.endsWith(':'+mediaId));
      if(!match)return null;
      variants=variants.filter(v=>pathKey(v.url)===match);
      paths=[match];
    }
    const aliases=[...paths];
    if (mediaId) aliases.push('m:'+mediaId);
    if (!aliases.length && postId) aliases.push('p:'+postId+':'+index);
    if (!aliases.length) return null;
    return {key:aliases[0], aliases, postId,author,index,mediaId,variants,poster:posterKey(data.poster)?data.poster:''};
  }
  return {normalize, digits, handle, validKey, pathKey, posterKey, thumbAlias};
})();
