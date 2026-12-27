// Register video detection only after an explicit choice in the toolbar popup.
'use strict';
globalThis.FrameConsent = (() => {
  const matches = chrome.runtime.getManifest().host_permissions.filter(
    p => /^https:\/\/(?:(?:www|pro)\.)?(?:x|twitter)\.com\/\*$/.test(p)
  );
  const scripts = [
    {id:'framekeep-media', matches, js:['bridge.js','player-data.js'], world:'MAIN', runAt:'document_start'},
    {id:'framekeep-button', matches, js:['media.js','overlay.js'], world:'ISOLATED', runAt:'document_start'}
  ];
  const ids = scripts.map(s => s.id);
  const enabled = async () => (await chrome.storage.local.get('consent')).consent === true;
  let tail = Promise.resolve();
  const serial = task => {
    const next = tail.then(task);
    tail = next.catch(() => {});
    return next;
  };
  async function sync(enable) {
    const old = await chrome.scripting.getRegisteredContentScripts({ids});
    if (!enable) {
      if (old.length) await chrome.scripting.unregisterContentScripts({ids:old.map(s => s.id)});
    } else {
      const have = new Set(old.map(s => s.id));
      const add = scripts.filter(s => !have.has(s.id));
      if (old.length) await chrome.scripting.updateContentScripts(scripts.filter(s => have.has(s.id)));
      if (add.length) await chrome.scripting.registerContentScripts(add);
    }
    await chrome.action.setBadgeText({text:enable?'':'启用'});
  }
  const enable = () => serial(async () => {
    await chrome.storage.local.set({consent:true});
    try { await sync(true); }
    catch (err) {
      await chrome.storage.local.set({consent:false});
      await sync(false);
      throw err;
    }
  });
  const disable = () => serial(async () => {
    await sync(false);
    await chrome.storage.local.set({consent:false});
  });
  const restore = () => serial(async () => sync(await enabled()));
  chrome.runtime.onInstalled.addListener(restore);
  chrome.runtime.onStartup.addListener(restore);
  return {enabled,enable,disable};
})();
