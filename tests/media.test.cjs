'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');
const {readFileSync} = require('node:fs');
const vm = require('node:vm');
require('../extension/media.js');
const media = globalThis.FrameMedia;
const cdn = 'https://video.twimg.com/ext_tw_video';
const low = cdn + '/101/vid/360x640/low.mp4?tag=1';
const high = cdn + '/101/vid/720x1280/high.mp4?tag=2';

test('MP4 variants are deduplicated and ordered by bitrate', () => {
  const item = media.normalize({variants: [
    {url: low, bitrate: 500000},
    {src: high, bitRate: 200000},
    {url: high, bitrate: 2000000},
  ]});
  assert.deepEqual(item.variants, [
    {url: high, bitrate: 2000000, width: 720, height: 1280},
    {url: low, bitrate: 500000, width: 360, height: 640},
  ]);
});

test('mixed videos need a matching thumbnail or media ID', () => {
  const other = cdn + '/202/vid/480x270/other.mp4';
  const variants = [{url: high}, {url: other}];
  assert.equal(media.normalize({variants}), null);
  const poster = 'https://pbs.twimg.com/ext_tw_video_thumb/202/cover.jpg?name=small';
  const item = media.normalize({variants, poster});
  assert.equal(item.key, 'v:ext_tw_video:202');
  assert.deepEqual(item.variants.map(v => v.url), [other]);
  assert.equal(media.normalize({variants, mediaId: '101'}).variants[0].url, high);
});

test('untrusted hosts, playlists and stream fragments are not downloadable videos', () => {
  for (const url of [
    low.replace('https:', 'http:'),
    low.replace('twimg.com', 'twimg.com.invalid'),
    low.replace('low.mp4', 'playlist.m3u8'),
    low.replace('low.mp4', 'init.mp4'),
    low.replace('low.mp4', 'segment-3.mp4'),
  ]) {
    assert.equal(media.normalize({postId: '123', variants: [{url}]}), null, url);
  }
});

// Exercise the worker's in-memory history functions without starting a browser,
// opening IndexedDB or sending any requests.
function worker() {
  const event = {addListener() {}};
  const local = {};
  const context = {
    FrameMedia: media, importScripts() {}, indexedDB: {open: () => ({})},
    crypto: {randomUUID},
    chrome: {
      runtime: {onMessage: event, onStartup: event},
      downloads: {onChanged: event, onErased: event, search: async () => [{state: 'in_progress'}]},
      storage: {local: {
        get: async () => structuredClone(local),
        set: async data => Object.assign(local, structuredClone(data)),
      }},
    },
  };
  vm.runInNewContext(readFileSync(require.resolve('../extension/worker.js'), 'utf8'), context);
  return context;
}

test('legacy rows migrate together, using opaque keys and no clip ID in notifications', async () => {
  const db = worker();
  const local = db.chrome.storage.local;
  const saved = {key: 'm:101', aliases: ['m:101'], completedAt: 100, filename: 'clip.mp4'};
  const pending = {id: 123, key: 'm:202', aliases: ['m:202']};
  const prefs = {folder: 'Clips', quality: 'ask'};
  await local.set({settings: prefs, revision: {event: 'pending', key: pending.key}});
  const commits = [];
  db.readHistory = async () => ({saved: [saved], pending: [pending]});
  db.commit = async ops => commits.push(structuredClone(ops));
  // Vault behavior is tested separately. Here inspect the storage boundary.
  const contexts = new Set();
  db.FrameVault = {seal: async (data, context) => {
    contexts.add(context);
    return {iv: 'nonce', box: 'ciphertext'};
  }};
  await db.restore();
  assert.equal(commits.length, 1);
  const ops = commits[0];
  for (const [name, field, oldId] of [['saved', 'key', saved.key], ['pending', 'id', pending.id]]) {
    const row = ops.find(([store, op]) => store === name && op === 'add')[2];
    assert.notEqual(row[field], oldId);
    assert(contexts.has('framekeep/v1/' + name + '/' + row[field]));
    assert.deepEqual(row, {[field]: row[field], v: 1, iv: 'nonce', box: 'ciphertext'});
    assert(ops.some(([store, op, id]) => store === name && op === 'delete' && id === oldId));
  }
  assert.equal(db.state(saved.aliases).state, 'done');
  assert.equal(db.state(pending.aliases).state, 'pending');
  assert.deepEqual(structuredClone(await db.settings()), prefs);
  const stored = await local.get();
  assert.equal(stored.settings.box, 'ciphertext');
  assert(!('folder' in stored.settings));
  assert(!('key' in stored.revision));
});

test('clearing history waits for commit and keeps unfinished downloads', async () => {
  const db = worker();
  const saved = {key: 'm:101', aliases: ['m:101'], completedAt: 200};
  const pending = {id: 123, key: 'm:202', aliases: ['m:202']};
  db.cache(saved);
  db.cache(pending, true);
  db.commit = async () => { throw Error('write failed'); };
  await assert.rejects(db.clearHistory(), /write failed/);
  assert.equal(db.state(saved.aliases).state, 'done');
  db.commit = async ops => assert.deepEqual(structuredClone(ops), [['saved', 'clear']]);
  assert.equal((await db.clearHistory()).cleared, 1);
  assert.equal(db.state(saved.aliases).state, 'new');
  assert.equal(db.state(pending.aliases).state, 'pending');
  const {revision} = await db.chrome.storage.local.get();
  assert.equal(revision.event, 'cleared');
  assert(!('key' in revision));
});

test('history matches the same clip across filenames, qualities and media aliases', () => {
  const db = worker();
  const item = media.normalize({mediaId: '888', variants: [{url: low}]});
  const row = db.cleanRecord({...item, filename: 'moved/renamed.mp4', completedAt: 100});
  assert.equal(row.filename, 'renamed.mp4');
  db.cache(row);
  assert.equal(db.state([media.pathKey(high)]).state, 'done');
  assert.equal(db.state(['m:888']).state, 'done');
  assert.equal(db.state(['v:ext_tw_video:202']).state, 'new');
  const merged = db.mergeRecord(row, {key: 'm:888', aliases: ['m:888'], completedAt: 200});
  assert.equal(merged.key, item.key);
  assert.equal(merged.completedAt, 200);
  assert.equal(merged.filename, 'renamed.mp4');
});

test('download folders stay relative to the browser download directory', () => {
  const db = worker();
  assert.equal(db.cleanSettings({folder: 'Clips\\X'}).folder, 'Clips/X');
  for (const folder of ['../outside', '/absolute', 'C:\\temp', 'clips/../temp', 'clips/NUL']) {
    assert.throws(() => db.cleanSettings({folder}), undefined, folder);
  }
});
