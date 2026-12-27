// The isolated content script asks about one currently rendered video. Read
// local presentation props only. No React state, store, requests or page-wide scan.
(() => {
  'use strict';
  const object = x => x !== null && typeof x === 'object';
  function own(o, k) {
    // Plain values only. A player may expose methods, getters and lazy objects.
    try { return object(o) ? Object.getOwnPropertyDescriptor(o, k)?.value : undefined; }
    catch { return undefined; }
  }
  function names(o) {
    try { return Object.getOwnPropertyNames(o).slice(0, 160); }
    catch { return []; }
  }
  const digits = n => ((typeof n === 'string' || Number.isSafeInteger(n)) && /^\d{1,24}$/.test(n)) ? String(n) : '';
  function firstId(o, keys) {
    for (const k of keys) {
      const n = digits(own(o, k));
      if (n) return n;
    }
    return '';
  }
  const ids = ['rest_id', 'id_str', 'idStr', 'id'];
  const tweetIds = ['tweetId','tweetID','tweet_id','tweet_id_str','tweetIdStr','statusId','status_id','postId','post_id'];
  const mediaIds = ['mediaId','mediaID','media_id','media_id_str','mediaIdStr','media_id_string'];
  const posterNames = ['media_url_https','mediaUrlHttps','mediaUrl','media_url','poster','posterImage','posterUrl',
    'poster_url','preview_image_url','previewImageUrl','thumbnailUrl','thumbnail_url','thumbnail','image'];
  const urlField = /^(?:url|src|uri|file|href|videoUrl|playbackUrl|sourceUrl|mp4Url|mp4|videoSrc|progressiveUrl|streamUrl|hlsUrl)$/i;
  const postField = /^(?:tweet|tweetdata|tweetresult|tweetresults|quotedtweet|quotedstatusresult|status|post|originaltweet|tweetobject|tweetwithvisibilityresults)$/;
  const mediaArray = /^(?:media|mediaentities|mediainfo|mediadetails|mediaitems|medialist|videos|attachments|mediagroup|mediaobjects)$/;
  const rendition = /^(?:variants|videovariants|sources|videosources|playbacksources|qualities|renditions|streams|formats|urls|tracks|mp4s|progressive|encodings|playbackvariants)$/;
  const wrapper = /^(?:props|data|legacy|result|entry|wrapper|node|record|attributes|details|items|json|timelineentry|module|entrycontent|item|itemcontent|content|contentitem|extendedentities|entities|attachments|manifest|source|config|configuration|options|payload|model|metadata|value|player|playback|asset|clip|playable|vmap|adaptive|links|progressive|file|bindings|bindingvalues|card|carddata|component|element|renderer|containerprops|initialprops|timelineitem|hydratedtweet|currenttweet|tweetprops|tweetcontext|image|preview|container|contents|videoplayer|mediaentity|playbackinfo)$/;
  // X wraps player configs in versioned or surface-specific prop names.
  const mediaWrapper = /(?:video|media|tweet|player|playback|source|manifest|attachment|rendition|asset)/;
  const deny = /(?:^dm|directmessage|chat|message|inbox|account|auth|store|redux|state|global|session|network|contextvalue|credential|token|headers|cookie|private|secret|password|owner|ref$|callback|request|response|containerstate|viewer|provider|tracking|analytics|client|logging)/;
  const clean = k => k.replace(/[_-]/g,'').toLowerCase();

  // A rendition belongs to a CDN asset, not to its particular URL or quality.
  // Avoid combining unrelated clips when a post contains several videos.
  function scan(video) {
    const queue = [], seen = new WeakSet(), fibers = new WeakSet(), clips = new Map();
    let postId = '', hls = false;
    const empty = {pid:'', mid:'', poster:'', index:-1};
    function enqueue(o, ctx=empty, field='', depth=0) {
      if (!object(o) || seen.has(o) || depth > 18 || queue.length >= 500) return;
      seen.add(o);
      queue.push({o, ctx, field, depth});
    }
    function consider(raw, ctx, rate=0) {
      if (typeof raw !== 'string' || raw.length > 4096 || !raw.startsWith('https://video.twimg.com/')) return;
      let u;
      try { u = new URL(raw); } catch { return; }
      if (u.origin !== 'https://video.twimg.com' || u.username || u.password) return;
      if (/\.m3u8$/i.test(u.pathname)) { hls = true; return; }
      if (!/\.mp4$/i.test(u.pathname) || /\/(?:init|map|segment|chunk)[-_.\d]*\.mp4$/i.test(u.pathname)) return;
      const key = u.pathname.match(/^\/((?:ext_tw_video|amplify_video)\/\d{1,24})\//)?.[1]
        || u.pathname.match(/^\/(tweet_video\/[\w-]+)\.mp4$/)?.[1];
      if (!key) return;
      u.hash = '';
      let clip = clips.get(key);
      if (!clip) {
        if (clips.size >= 8) return;
        clip = {postId:'', mediaId:'', poster:'', index:-1, files:new Map()};
        clips.set(key, clip);
      }
      clip.postId ||= ctx.pid;
      clip.mediaId ||= ctx.mid;
      clip.poster ||= ctx.poster;
      if (clip.index < 0 && ctx.index >= 0) clip.index = ctx.index;
      const bitrate = Number.isSafeInteger(rate) && rate > 0 ? rate : 0;
      if (clip.files.size < 24 || clip.files.has(u.href)) {
        clip.files.set(u.href, Math.max(clip.files.get(u.href) || 0, bitrate));
      }
    }

    // Follow only the chain above this player. X nests many layout components
    // between the host video and the component holding its timeline props.
    const boundary = 'article,[role="dialog"],[role="link"],[data-testid="quoteTweet"]';
    for (let el = video, level = 0; el && level < 30; el = el.parentElement, level++) {
      for (const key of names(el)) {
        if (/^__react(?:Props|EventHandlers)\$/.test(key)) enqueue(own(el,key));
        if (!/^__react(?:Fiber|InternalInstance)\$/.test(key)) continue;
        let fiber = own(el,key);
        for (let j = 0; object(fiber) && j < 48 && !fibers.has(fiber); j++,fiber=own(fiber,'return')) {
          fibers.add(fiber);
          const props = own(fiber,'memoizedProps');
          enqueue(props);
          if (own(fiber,'type') === 'article' || ['link','dialog'].includes(own(props,'role'))
              || ['quoteTweet','tweet','cellInnerDiv'].includes(own(props,'data-testid'))) break;
        }
      }
      for (const name of ['data-mp4-url','data-video-url','data-video-src']) consider(el.getAttribute?.(name),empty);
      if (el.matches?.(boundary)) break;
    }
    consider(video.currentSrc,empty);
    consider(video.src,empty);
    for (const s of video.querySelectorAll?.('source') || []) consider(s.src,empty);

    for (let q = 0; q < queue.length; q++) {
      const {o,ctx,field,depth} = queue[q];
      if (Array.isArray(o)) {
        const count = Math.min(o.length, rendition.test(field) ? 32 : 8);
        for (let i = 0; i < count; ++i) {
          const val = own(o,i);
          const child = mediaArray.test(field) ? {...ctx,index:i} : ctx;
          if (typeof val === 'string') consider(val,child);
          else enqueue(val,child,field,depth+1);
        }
        continue;
      }
      const looksPost = postField.test(field) || own(o,'__typename') === 'Tweet' ||
        own(o,'extended_entities') || own(o,'extendedEntities') || own(o,'full_text') ||
        own(o,'mediaDetails') || own(o,'legacy') || own(own(o,'entities'),'media');
      let pid = firstId(o,tweetIds) || (looksPost && (firstId(o,ids) || firstId(own(o,'legacy'),ids))) || ctx.pid;
      if (!pid) {
        const link = own(o,'permalink') || own(o,'expanded_url') || own(o,'tweetUrl');
        if (typeof link === 'string') pid = link.match(/\/status\/(\d{1,24})(?:[/?#]|$)/)?.[1] || '';
      }
      if (!postId && pid) postId = pid;
      const rawKey = own(o,'mediaKey') || own(o,'media_key');
      const mediaLike = own(o,'video_info') || own(o,'videoInfo') || mediaArray.test(field) || field==='mediaentity';
      const mid = firstId(o,mediaIds) || (typeof rawKey === 'string' && digits(rawKey.replace(/^\d+_/,''))) ||
        (mediaLike && !looksPost && firstId(o,ids)) || ctx.mid;
      let poster = ctx.poster;
      for (const k of posterNames) {
        const value = own(o,k);
        const raw = object(value) ? own(value,'url') || own(value,'src') : value;
        if (typeof raw === 'string' && raw.length <= 2048 && raw.startsWith('https://pbs.twimg.com/')) {
          poster = raw;
          break;
        }
      }
      const index = own(o,'mediaIndex') ?? own(o,'media_index');
      const next = {pid,mid,poster,index: Number.isInteger(index) && index >= 0 && index < 100 ? index : ctx.index};
      const rate = own(o,'bitrate') ?? own(o,'bitRate') ?? own(o,'bit_rate') ?? own(o,'bandwidth');
      const bps = typeof rate === 'string' ? Number(rate) : rate;

      for (const key of names(o)) {
        if (key.startsWith('_') || key.length > 64) continue;
        const k = clean(key);
        if (deny.test(k)) continue;
        // A single child element is a wrapper. Don't walk arbitrary sibling trees.
        if (k === 'children') {
          let child = own(o,key);
          if (Array.isArray(child)) child = child.length === 1 ? own(child,0) : null;
          enqueue(own(child,'props'),next,'props',depth+1);
          continue;
        }
        const isSource = urlField.test(k) || rendition.test(field) || rendition.test(k);
        if (!isSource && !wrapper.test(k) && !postField.test(k) && !mediaArray.test(k) && !mediaWrapper.test(k)) continue;
        const value = own(o,key);
        if (typeof value === 'string') consider(value,next,bps);
        else enqueue(value,next,k,depth+1);
      }
    }
    const items = [];
    for (const {files,...info} of clips.values()) {
      const variants = Array.from(files, ([url,bitrate]) => ({url,bitrate})).sort((a,b) => b.bitrate-a.bitrate).slice(0,12);
      let total = variants.reduce((sum,v) => sum+v.url.length,0);
      while (variants.length > 1 && total>12500) total -= variants.pop().url.length;
      items.push({...info,variants});
    }
    items.sort((a,b)=>a.index-b.index);
    return {postId,items,hls};
  }
  document.addEventListener('framekeep:probe:v1',e=>{
    if (!(e.target instanceof HTMLVideoElement) || !e.target.isConnected ||
        /^\/(?:i\/)?(?:messages?|dm|chat|settings|account|login)(?:\/|$)/i.test(location.pathname)) return;
    try {
      const detail = JSON.stringify(scan(e.target));
      if (detail.length < 131072) e.target.dispatchEvent(new CustomEvent('framekeep:reply:v1',{detail}));
    } catch { /* Nonstandard page objects must not disrupt playback. */ }
  },true);
})();
