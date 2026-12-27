// Runs in the page world. Observe only completed X post requests. Never issue a
// request or forward a full response, request headers, or page session data.
(() => {
  'use strict';

  const allowedHost = /^(?:(?:www|mobile|api|pro)\.)?(?:x|twitter)\.com$/i;
  if (location.protocol !== 'https:' || !allowedHost.test(location.hostname)) return;

  // GraphQL operation IDs and version suffixes change across X experiments.
  // Keep a positive post-query family match, with private routes excluded first.
  const postFamily = /timeline|tweets?|posts?|user_?media|likes?|liked|bookmark|history|favorite|search|highlights|explore|watch_?later/i;
  const nonPost = /(?:^|[\/_-])dms?|dminbox|dmthread|direct[_-]?message|messages?|inbox|private|chat|encrypted|settings|account|session|login|oauth|password|payment|security|notification|contacts|preferences|savedsearch|searchsuggest/i;
  const privateView = () => /^\/(?:i\/)?(?:messages?|dm|chat|settings|account|login)(?:\/|$)/i.test(location.pathname);
  const maxLength = 6 * 1024 * 1024;
  const cache = new Map();
  let storedChars = 0;
  let lastReplay = -Infinity;

  function isPostResponse(raw) {
    if (!raw || privateView()) return false;
    const url = new URL(raw);
    if (url.protocol !== 'https:' || !allowedHost.test(url.hostname) || url.port) return false;
    const path = url.pathname.replace(/^\/i\/api\//, '/');
    const op = path.match(/^\/graphql\/(?:[\w-]+\/)?([\w-]+)\/?$/i);
    if (op) return !nonPost.test(op[1]) && !/DM(?:s|[A-Z]|$)/.test(op[1]) && postFamily.test(op[1]);
    if (nonPost.test(path)) return false;
    return /^\/(?:1\.1\/(?:statuses\/(?:show|lookup|home_timeline|user_timeline)(?:\/\d+)?|favorites\/list)\.json|2\/(?:timeline|likes|history|bookmarks|favorites|search)(?:\/[\w-]+)*\.json|(?:i\/)?(?:history|likes|bookmarks)(?:\/[\w-]+)*(?:\.json)?|tweet-result)\/?$/i.test(path);
  }

  function digits(value) {
    if (Number.isSafeInteger(value)) value = String(value);
    return typeof value === 'string' && /^\d{1,22}$/.test(value) ? value : '';
  }

  function imageOrVideo(raw, video) {
    if (typeof raw !== 'string' || raw.length > 2048) return '';
    try {
      const url = new URL(raw);
      if (url.protocol !== 'https:' || url.username || url.password || url.port) return '';
      if (video) {
        if (url.hostname !== 'video.twimg.com' || !/\.mp4$/i.test(url.pathname)) return '';
      } else if (url.hostname !== 'pbs.twimg.com') return '';
      url.hash = '';
      return url.href;
    } catch { return ''; }
  }

  function videoItem(m, index, inline = false) {
    if (!m || typeof m !== 'object') return null;
    const source = [];
    // Some media wrappers hold a manifest instead of video_info. Stay within
    // this attachment so a sibling/quoted video's rendition cannot leak in.
    for (const wrapper of [m, m.legacy, m.media, m.video, m.manifest]) {
      if (!wrapper || typeof wrapper !== 'object') continue;
      for (const info of [wrapper, wrapper.video_info, wrapper.videoInfo, wrapper.video, wrapper.manifest]) {
        for (const variants of [info?.variants,info?.sources,info?.manifest?.variants]) {
          if (Array.isArray(variants)) source.push(...variants.slice(0, 32));
        }
      }
    }
    if (!source.length) return null;
    const files = new Map();
    for (const v of source) {
      const mime = v?.content_type || v?.contentType || v?.mime_type;
      if (mime && !/^video\/mp4(?:;|$)/i.test(mime)) continue;
      const url = imageOrVideo(typeof v === 'string' ? v : v?.url || v?.src, true);
      if (!url) continue;
      const rate = Number(v.bitrate ?? v.bit_rate ?? v.bitRate);
      const bitrate = Number.isSafeInteger(rate) && rate > 0 ? rate : 0;
      files.set(url, Math.max(files.get(url) || 0, bitrate));
    }
    if (!files.size) return null;
    const variants = Array.from(files, ([url, bitrate]) => ({url, bitrate}))
      .sort((a, b) => b.bitrate - a.bitrate).slice(0, 12);
    const rawKey = m.media_key || m.mediaKey || m.legacy?.media_key || m.video?.media_key;
    const key = typeof rawKey === 'string' ? rawKey.replace(/^\d+_/, '') : '';
    const mediaId = digits(m.mediaId) || digits(m.media_id_string) || digits(key)
      || (inline ? '' : digits(m.id_str) || digits(m.legacy?.id_str) || digits(m.id));
    const poster = imageOrVideo(m.media_url_https || m.mediaUrlHttps || m.media_url || m.preview_image_url
      || m.thumbnail_url || m.thumbnailUrl || m.poster || m.video?.poster || m.legacy?.media_url_https, false);
    return {mediaId, poster, index, variants};
  }

  function emit(detail) {
    document.dispatchEvent(new CustomEvent('framekeep:media:v1', {detail}));
  }

  function publish(post) {
    const detail = JSON.stringify(post);
    const previous = cache.get(post.postId);
    if (previous === detail || detail.length > 128 * 1024) return;
    if (previous) {
      storedChars -= previous.length;
      cache.delete(post.postId);
    }
    cache.set(post.postId, detail);
    storedChars += detail.length;
    while (cache.size > 200 || storedChars > 1024 * 1024) {
      const first = cache.keys().next().value;
      storedChars -= cache.get(first).length;
      cache.delete(first);
    }
    emit(detail);
  }

  // Match actual media owners, not the nearest timeline wrapper. A quoted post
  // and the outer post can both contain videos with their own attachment order.
  function attachments(row, mediaNodes) {
    if (!row) return [];
    const lists = [row.extended_entities?.media, row.extendedEntities?.media, row.mediaDetails,
      row.media_details, row.entities?.media, row.media, row.attachments?.media,
      row.manifest?.mediaDetails, row.manifest?.media, row.manifest?.videos, row.videos];
    for (const list of lists) {
      if (!Array.isArray(list) || !list.length) continue;
      for (const m of list.slice(0, 8)) if (m && typeof m === 'object') mediaNodes.add(m);
      const items = list.slice(0, 8).map((m, index) => videoItem(m, index)).filter(Boolean);
      if (items.length) return items;
    }
    if (row.video || row.video_info || row.videoInfo || row.manifest || row.media?.video_info || row.media?.videoInfo) {
      const inline = videoItem(row, 0, true);
      if (inline) return [inline];
    }
    return [];
  }

  function collect(payload) {
    if (!payload || typeof payload !== 'object' || privateView()) return;
    const pending = [payload];
    const found = new Set();
    const mediaNodes = new WeakSet();
    const users = payload.globalObjects?.users;
    let remaining = 60000;
    while (pending.length && --remaining > 0) {
      const node = pending.pop();
      if (mediaNodes.has(node)) continue;
      const row = node.legacy || node;
      const postId = digits(node.rest_id) || digits(row.id_str) || digits(node.id_str)
        || digits(node.tweetId) || digits(node.tweet_id) || digits(node.postId) || digits(row.id);
      if (postId && !found.has(postId) && !node.media_key && !node.mediaKey) {
        let items = attachments(row, mediaNodes);
        if (!items.length && row !== node) items = attachments(node, mediaNodes);
        if (items.length) {
          found.add(postId);
          const user = node.core?.user_results?.result || row.user || node.user || users?.[row.user_id_str];
          const name = user?.core?.screen_name || user?.legacy?.screen_name || user?.screen_name;
          const author = typeof name === 'string' && /^[a-zA-Z0-9_]{1,30}$/.test(name) ? name : '';
          publish({postId, author, items});
        }
      }
      for (const name of Object.keys(node)) {
        // Some likes responses nest the whole timeline inside the user result.
        // Follow just this timeline, skipping unrelated profile information.
        if (/^user_?results$/i.test(name)) {
          const user = node[name]?.result;
          for (const timeline of [user?.timeline,user?.timeline_v2,user?.timelineV2,user?.likes_timeline]) {
            if (timeline && typeof timeline === 'object' && pending.length < remaining) pending.push(timeline);
          }
          continue;
        }
        if (nonPost.test(name) || /^(?:video_?info|variants|cookie|auth|credentials|token)$/i.test(name)) continue;
        const value = node[name];
        if (value && typeof value === 'object' && pending.length < remaining) pending.push(value);
      }
    }
  }

  function parseText(text) {
    if (typeof text === 'string' && text.length <= maxLength && /"(?:video_?info|variants|sources)"\s*:/i.test(text)) {
      collect(JSON.parse(text));
    }
  }

  // Handle preloaded JSON data only. Never evaluate inline JavaScript.
  const scanned = new WeakSet();
  function preloaded() {
    if (privateView() || !document.querySelectorAll) return;
    let budget = maxLength;
    const scripts = document.querySelectorAll('script[type="application/json"]:not([src]),script[type="application/ld+json"]:not([src])');
    for (let i = 0; i < Math.min(scripts.length, 24) && budget > 0; i++) {
      const script = scripts[i];
      if (scanned.has(script) || nonPost.test(script.id || '')) continue;
      const text = script.textContent;
      if (!text || text.length > budget) continue;
      budget -= text.length;
      try { parseText(text); scanned.add(script); } catch { /* incomplete or non-JSON */ }
    }
  }
  document.addEventListener('DOMContentLoaded', preloaded, {once:true});
  // A content script may attach after initial timeline responses have arrived.
  document.addEventListener('framekeep:ready:v1', () => {
    const now = performance.now();
    if (now - lastReplay < 1000) return;
    lastReplay = now;
    for (const detail of [...cache.values()]) emit(detail);
    preloaded();
  });

  const nativeFetch = window.fetch;
  if (typeof nativeFetch === 'function') {
    window.fetch = function fetch(input) {
      const result = Reflect.apply(nativeFetch, this, arguments);
      result.then(response => {
        if (!response.ok || !isPostResponse(response.url)) return;
        if (Number(response.headers.get('content-length')) > maxLength) return;
        const type = response.headers.get('content-type');
        if (type && !/\bjson\b/i.test(type)) return;
        return response.clone().text().then(parseText);
      }).catch(() => {}); // A parse or clone failure must never affect the page.
      return result;
    };
  }

  const xhr = window.XMLHttpRequest?.prototype;
  if (xhr) {
    const nativeSend = xhr.send;
    const observed = new WeakSet();
    function onLoad() {
      try {
        if (this.status !== 200 || !isPostResponse(this.responseURL)) return;
        if (this.responseType === 'json') collect(this.response);
        else if (!this.responseType || this.responseType === 'text') parseText(this.responseText);
      } catch { /* The host application owns the original response. */ }
    }
    xhr.send = function send() {
      if (!observed.has(this)) {
        this.addEventListener('load', onLoad);
        observed.add(this);
      }
      return Reflect.apply(nativeSend, this, arguments);
    };
  }
})();
