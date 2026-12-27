// One page-side surface for X and for the current tab on toolbar clicks.
// The controls and records remain in the extension's own document.
(() => {
  'use strict';
  if (window !== top || !/^https?:$/.test(location.protocol) || globalThis.__framekeepPanel) return;
  globalThis.__framekeepPanel = true;
  let active;

  function close(failed = false) {
    const panel = active;
    if (!panel) return;
    active = null;
    clearTimeout(panel.timeout);
    panel.listeners.abort();
    panel.host.remove();
    panel.respond?.({ok: !failed});
    if (panel.previous?.isConnected && document.activeElement === document.body) {
      panel.previous.focus({preventScroll:true});
    }
  }
  function show(respond) {
    const host = document.createElement('div');
    const root = host.attachShadow({mode:'closed'});
    const style = document.createElement('style');
    // Keep the iframe and popup.css on the same explicit scheme list.
    // "normal" can resolve differently under X's color-scheme meta tag.
    style.textContent = `
      :host {
        all:initial!important; position:fixed!important; display:block!important;
        z-index:2147483647!important; right:12px!important; top:12px!important;
        width:min(400px,100vw - 24px)!important; height:min(590px,100dvh - 24px)!important;
        color-scheme:light dark!important; pointer-events:none!important
      }
      section {
        position:absolute; inset:0; border-radius:24px; overflow:hidden;
        backdrop-filter:blur(15px) saturate(155%);
        box-shadow:0 12px 44px rgb(0 0 0/.24),0 2px 6px rgb(0 0 0/.1);
        visibility:hidden
      }
      section.open {pointer-events:auto;visibility:visible}
      section::after {
        content:"";position:absolute;inset:0;pointer-events:none;border-radius:inherit;
        box-shadow:inset 0 0 0 1px rgb(160 172 186/.28),inset 0 1px 0 rgb(255 255 255/.24)
      }
      iframe {display:block;border:0;width:100%;height:100%;background:transparent;color-scheme:light dark}
      @media (prefers-reduced-motion:no-preference) {
        section.open {transform-origin:92% top;animation:appear .24s cubic-bezier(.22,1.12,.3,1)}
        @keyframes appear {from{transform:translateY(-6px) scale(.965)}}
      }
      @media (prefers-reduced-transparency:reduce),(forced-colors:active) {section{backdrop-filter:none}}
    `;
    const surface = document.createElement('section');
    const frame = document.createElement('iframe');
    // getRandomValues also works on non-HTTPS pages.
    const ticket = Array.from(crypto.getRandomValues(new Uint8Array(16)),
      byte => byte.toString(16).padStart(2, '0')).join('');
    frame.title = 'X 网页视频下载器 · Framekeep';
    frame.referrerPolicy = 'no-referrer';
    frame.src = chrome.runtime.getURL('popup.html') + '#' + ticket;
    surface.append(frame);
    root.append(style, surface);
    const listeners = new AbortController();
    const opts = {capture:true,signal:listeners.signal};
    active = {host,surface,frame,ticket,respond,listeners,previous:document.activeElement,
      timeout:setTimeout(() => close(true), 2400)};
    document.documentElement.append(host);
    document.addEventListener('pointerdown', e => {
      if (!e.composedPath().includes(host)) close();
    }, opts);
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') {e.stopPropagation();close()}
    }, opts);
    document.addEventListener('visibilitychange', () => {if(document.hidden)close()}, opts);
    window.addEventListener('pagehide', () => close(), opts);
  }
  chrome.runtime.onMessage.addListener((msg,sender,reply) => {
    if (sender.id !== chrome.runtime.id || sender.tab) return;
    if (msg?.type === 'FRAMEKEEP_PANEL_TOGGLE') {
      if (active) {close();reply({ok:true});return}
      try { show(reply); } catch { if (active) close(true); else reply({ok:false}); }
      return true;
    }
    if (msg?.type !== 'FRAMEKEEP_PANEL_VERIFY') return;
    const panel = active;
    if (!panel || !panel.host.isConnected || !msg.doc || panel.ticket !== msg.ticket) {
      reply({ok:false});return;
    }
    if (msg.op === 'bind' && !panel.doc) {
      panel.doc = msg.doc;
      clearTimeout(panel.timeout);
      panel.surface.className = 'open';
      panel.frame.focus({preventScroll:true});
      panel.respond({ok:true});
      panel.respond = null;
    }
    const ok = panel.doc === msg.doc;
    reply({ok});
    if (ok && msg.op === 'close') close();
  });
})();
