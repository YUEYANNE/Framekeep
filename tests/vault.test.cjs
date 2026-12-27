'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {webcrypto} = require('node:crypto');
const {readFileSync} = require('node:fs');
const vm = require('node:vm');

const source = readFileSync(require.resolve('../extension/vault.js'), 'utf8');

// Node has Web Crypto but no IndexedDB. Supply a previously stored CryptoKey
// through a read-only test double. The actual cipher runs in Web Crypto.
function vault(key) {
  const indexedDB = {
    open() {
      const request = {};
      request.result = {
        transaction(name, mode) {
          assert.equal(name, 'keys');
          assert.equal(mode, 'readonly');
          const tx = {objectStore: () => ({get: () => ({result: key})})};
          queueMicrotask(() => tx.oncomplete());
          return tx;
        },
        close() {},
      };
      queueMicrotask(() => request.onsuccess());
      return request;
    },
  };
  const context = {
    crypto: webcrypto, CryptoKey: key.constructor, indexedDB,
    TextEncoder, TextDecoder, btoa, atob,
  };
  vm.runInNewContext(source, context);
  return context.FrameVault;
}

const newKey = (extractable = false) => webcrypto.subtle.generateKey(
  {name: 'AES-GCM', length: 256}, extractable, ['encrypt', 'decrypt']
);

test('records survive a new vault instance and use fresh IVs', async () => {
  const key = await newKey();
  const db = vault(key);
  const data = {name: '海 🌊', items: ['片'.repeat(25000), 42, true, null]};
  const [a, b] = await Promise.all([db.seal(data, 'saved:1'), db.seal(data, 'saved:1')]);
  assert.deepEqual(Object.keys(a).sort(), ['box', 'iv']);
  assert.equal(Buffer.from(a.iv, 'base64').length, 12);
  assert.notEqual(a.iv, b.iv);
  assert.notEqual(a.box, b.box);
  const result = await vault(key).open(JSON.parse(JSON.stringify(a)), 'saved:1');
  assert.deepEqual(structuredClone(result), data);
});

test('a sealed record is bound to its context and local key', async () => {
  const db = vault(await newKey());
  const record = await db.seal('example.mp4', 'saved:1');
  await assert.rejects(db.open(record, 'saved:2'));
  await assert.rejects(vault(await newKey()).open(record, 'saved:1'));
  await assert.rejects(db.open({...record, box: 'invalid!'}, 'saved:1'));
  assert.equal(await db.open(record, 'saved:1'), 'example.mp4');
});

test('an extractable stored key is rejected', async () => {
  const db = vault(await newKey(true));
  await assert.rejects(db.seal({id: 1}, 'saved:1'));
});
