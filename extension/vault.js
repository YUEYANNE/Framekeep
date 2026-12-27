'use strict';

// Encrypt JSON values at rest. A local key is not portable between profiles.
globalThis.FrameVault = (() => {
  const encoder = new TextEncoder();
  const decoder = new TextDecoder('utf-8', {fatal: true});
  let keyPromise;

  async function loadKey(create) {
    // Web Crypto is asynchronous. Prepare a candidate before opening IndexedDB
    // so the upgrade transaction never waits for work outside the database.
    const candidate = create && await crypto.subtle.generateKey(
      {name: 'AES-GCM', length: 256}, false, ['encrypt', 'decrypt']
    );
    return new Promise((resolve, reject) => {
      const request = indexedDB.open('framekeep-vault', 1);
      request.onupgradeneeded = event => {
        // Only a new database can receive a key. Concurrent opens must read
        // the winner's committed key. A decrypt request must never create one.
        if (event.oldVersion !== 0 || !candidate) {
          request.transaction.abort();
          return;
        }
        request.result.createObjectStore('keys').add(candidate, 'master');
      };
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        try {
          const tx = db.transaction('keys', 'readonly');
          const read = tx.objectStore('keys').get('master');
          tx.onabort = () => reject(tx.error);
          tx.oncomplete = () => {
            const key = read.result;
            if (!(key instanceof CryptoKey) || key.type !== 'secret' || key.extractable ||
                key.algorithm.name !== 'AES-GCM' || key.algorithm.length !== 256 ||
                !key.usages.includes('encrypt') || !key.usages.includes('decrypt')) {
              reject(Error('Framekeep 本地密钥不可用'));
              return;
            }
            resolve(key);
          };
        } catch (error) {
          reject(error);
        } finally {
          db.close();
        }
      };
    });
  }

  function encode(buffer) {
    const bytes = new Uint8Array(buffer);
    let binary = '';
    for (let i = 0; i < bytes.length; i += 16384) {
      binary += String.fromCharCode(...bytes.subarray(i, i + 16384));
    }
    return btoa(binary);
  }

  function decode(text) {
    if (typeof text !== 'string') throw TypeError('无效的密文');
    const binary = atob(text);
    if (btoa(binary) !== text) throw TypeError('无效的密文');
    return Uint8Array.from(binary, char => char.charCodeAt(0));
  }

  function params(iv, context) {
    if (iv.length !== 12 || typeof context !== 'string' || !context) {
      throw TypeError('无效的加密参数');
    }
    return {name: 'AES-GCM', iv, additionalData: encoder.encode(context), tagLength: 128};
  }

  async function seal(data, context) {
    const json = JSON.stringify(data);
    if (json === undefined) throw TypeError('无法保存非 JSON 数据');
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const algorithm = params(iv, context);
    const key = await (keyPromise ??= loadKey(true));
    const box = await crypto.subtle.encrypt(algorithm, key, encoder.encode(json));
    return {iv: encode(iv), box: encode(box)};
  }

  async function open({iv, box}, context) {
    const algorithm = params(decode(iv), context);
    const ciphertext = decode(box);
    const key = await (keyPromise ??= loadKey(false));
    const data = await crypto.subtle.decrypt(algorithm, key, ciphertext);
    return JSON.parse(decoder.decode(data));
  }

  return Object.freeze({seal, open});
})();
