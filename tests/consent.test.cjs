'use strict';

const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const manifest = require('../extension/manifest.json');
function setup(reject = false) {
  const local = {};
  const scripts = new Map();
  const chrome = {
    runtime: {getManifest: () => manifest, onStartup: {addListener() {}}, onInstalled: {addListener() {}}},
    storage: {local: {get: async () => local, set: async v => Object.assign(local, v)}},
    action: {setBadgeText: async () => {}},
    scripting: {
      getRegisteredContentScripts: async () => [...scripts.values()],
      async registerContentScripts(list) {
        if (reject) throw Error('Registration unavailable');
        for (const script of list) scripts.set(script.id, script);
      },
      async updateContentScripts(list) { for (const s of list) scripts.set(s.id, s); },
      async unregisterContentScripts({ids}) { for (const id of ids) scripts.delete(id); }
    }
  };
  const context = {chrome};
  vm.runInNewContext(fs.readFileSync(require.resolve('../extension/consent.js'), 'utf8'), context);
  return {consent: context.FrameConsent, scripts};
}

test('page scripts require opt-in, run only on X hosts, and unregister on opt-out', async () => {
  assert(!manifest.content_scripts?.length);
  const {consent, scripts} = setup();
  assert.equal(await consent.enabled(), false);
  await consent.enable();
  assert.equal(await consent.enabled(), true);
  assert.equal(scripts.size, 2);
  for (const script of scripts.values()) {
    assert.equal(script.matches.length, 5);
    assert.ok(script.matches.every(pattern => /^https:\/\/(?:(?:www|pro)\.)?(?:x|twitter)\.com\/\*$/.test(pattern)));
    for (const file of script.js) assert.ok(fs.existsSync(require.resolve('../extension/' + file)));
  }
  await Promise.all([consent.enable(), consent.disable()]);
  assert.equal(await consent.enabled(), false);
  assert.equal(scripts.size, 0);
});

test('failed script registration leaves consent off', async () => {
  const {consent, scripts} = setup(true);
  await assert.rejects(consent.enable(), /Registration unavailable/);
  assert.equal(await consent.enabled(), false);
  assert.equal(scripts.size, 0);
});
