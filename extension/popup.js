'use strict';

const $ = id => document.getElementById(id);
const version = globalThis.chrome?.runtime?.getManifest?.().version;
if (version) $('version').textContent = 'Framekeep · ' + version;
const embedded = window !== top && location.protocol === 'chrome-extension:';
const ticket = embedded ? location.hash.slice(1) : '';
if (embedded) {
  document.documentElement.dataset.embedded = '';
}
const perPage = 5;
let records = [];
let settings = {quality: 'best', folder: 'Framekeep'};
let current = 0;
let ready = false;
let busy = false;
let refreshTimer;
let noticeTimer;
const darkMode = matchMedia('(prefers-color-scheme: dark)');
const appearance = $('prefs').elements.appearance;
const transparency = $('transparency');
// Keep visual preferences separate from the shared download settings.
let savedAppearance = 'auto';
let savedTransparency = transparency.defaultValue;
try {
  const value = localStorage.getItem('framekeep.appearance');
  if (value === 'light' || value === 'dark') savedAppearance = value;
  const percent = Number(localStorage.getItem('framekeep.transparency'));
  if (percent >= Number(transparency.min) && percent <= Number(transparency.max)) {
    savedTransparency = String(percent);
  }
} catch { /* Use the system default when storage is unavailable. */ }
function applyTransparency() {
  const n = transparency.valueAsNumber;
  const fraction = (n - transparency.min) / (transparency.max - transparency.min);
  document.documentElement.style.setProperty('--transmission', String(n / 100));
  transparency.style.setProperty('--filled', (100 * fraction) + '%');
  transparency.setAttribute('aria-valuetext', n + '%');
  $('percent').value = n + '%';
}
function applyAppearance() {
  const mode = appearance.value;
  document.documentElement.dataset.mode = mode === 'auto' ? (darkMode.matches ? 'dark' : 'light') : mode;
}
appearance.value = savedAppearance;
transparency.value = savedTransparency;
transparency.addEventListener('input', applyTransparency);
applyTransparency();
for (const radio of appearance) radio.addEventListener('change', applyAppearance);
darkMode.addEventListener('change', applyAppearance);
applyAppearance();

function notice(message = '', error = false, progress = false) {
  const el = $('status');
  clearTimeout(noticeTimer);
  $('message').textContent = message;
  el.classList.toggle('error', error);
  el.classList.toggle('progress', progress);
  el.hidden = !message;
  if (message && !progress) noticeTimer = setTimeout(() => notice(), error ? 6000 : 3400);
}
$('dismiss').onclick = () => notice();
async function request(type, values = {}) {
  let result;
  try {
    result = await chrome.runtime.sendMessage({type, ...values, ...(embedded ? {ticket} : {})});
  } catch {
    throw Error('无法连接 Framekeep 后台，请重新打开弹窗。');
  }
  if (!result?.ok) throw Error(result?.error || '操作未完成，请重试。');
  return result;
}
function controls() {
  for (const id of ['preferences','restore','migrate','backup','stop','clear']) {
    $(id).disabled = !ready || busy || (id === 'backup' && !records.length);
  }
  for (const id of ['back','save','retry']) $(id).disabled = busy;
}
function showSettings(enabled) {
  notice();
  appearance.value = savedAppearance;
  transparency.value = savedTransparency;
  applyTransparency();
  applyAppearance();
  $('settings').hidden = $('back').hidden = !enabled;
  $('library').hidden = $('preferences').hidden = enabled;
  if (enabled) {
    $('prefs').elements.quality.value = settings.quality;
    $('folder').value = settings.folder;
  }
  $(enabled ? 'back' : 'preferences').focus({preventScroll:true});
}
function blank(title, help) {
  $('empty').hidden = false;
  $('empty-title').textContent = title;
  $('empty-help').textContent = help;
}
const dateFormat = new Intl.DateTimeFormat('zh-CN', {
  year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'
});
function row(record) {
  const el = $('record').content.firstElementChild.cloneNode(true);
  const title = el.querySelector('.file');
  title.textContent = title.title = record.filename || '视频 ' + record.key;
  const author = el.querySelector('.author');
  author.hidden = !record.author;
  if (record.author) author.title = author.textContent = '@' + record.author;
  const time = el.querySelector('time');
  time.dateTime = new Date(record.completedAt).toISOString();
  time.textContent = dateFormat.format(record.completedAt);
  const link = el.querySelector('a');
  const id = FrameMedia.digits(record.postId);
  if (id) {
    link.href = 'https://x.com/i/status/' + id;
    link.title = '打开 X 原帖 ' + id;
    link.setAttribute('aria-label', link.title);
  } else {
    link.remove();
  }
  return el;
}
function render() {
  const filter = $('query').value.trim().toLowerCase().replace(/^@/, '');
  const matches = filter ? records.filter(r =>
    [r.filename,r.author,r.postId,r.key].some(v => v && v.toLowerCase().includes(filter))
  ) : records;
  const pages = Math.max(1, Math.ceil(matches.length / perPage));
  current = Math.max(0, Math.min(current, pages - 1));
  $('total').textContent = filter ? matches.length + ' / ' + records.length : String(records.length);
  $('filter').hidden = !records.length;
  $('empty').hidden = true;
  $('empty').toggleAttribute('data-search', Boolean(filter && records.length));
  if (!records.length) {
    blank('还没有下载记录', '点击 X 视频右上角的下载箭头，保存完成后就能在这里看到记录。');
  } else if (!matches.length) {
    blank('没有找到匹配项', '请试试其他作者、文件名或帖子编号。');
  }
  const offset = current * perPage;
  $('rows').replaceChildren(...matches.slice(offset, offset + perPage).map(row));
  $('paging').hidden = pages === 1;
  $('page').textContent = (current + 1) + ' / ' + pages;
  $('previous').disabled = current === 0;
  $('next').disabled = current === pages - 1;
  controls();
}
async function load() {
  const result = await request('LIST');
  records = result.records;
  settings = result.settings;
  ready = true;
  $('retry').hidden = true;
  render();
}
async function run(task) {
  if (busy) return;
  busy = true;
  controls();
  notice();
  try {
    await task();
  } catch (err) {
    notice(err.message || '操作未完成，请重试。', true);
    if (!ready) {
      blank('暂时无法读取记录', '请重试，或重新打开 Framekeep。');
      $('retry').hidden = false;
    }
  } finally {
    busy = false;
    controls();
  }
}

$('preferences').onclick = () => showSettings(true);
$('back').onclick = () => showSettings(false);
$('retry').onclick = () => run(load);
$('query').oninput = () => { current = 0; render(); };
$('previous').onclick = () => { current--; render(); };
$('next').onclick = () => { current++; render(); };
$('prefs').onsubmit = event => {
  event.preventDefault();
  run(async () => {
    const values = {folder:$('folder').value.trim(), quality:$('prefs').elements.quality.value};
    const result = await request('SETTINGS', {settings:values});
    settings = result.settings;
    savedAppearance = appearance.value;
    savedTransparency = transparency.value;
    try {
      localStorage.setItem('framekeep.appearance', savedAppearance);
      localStorage.setItem('framekeep.transparency', savedTransparency);
    } catch {
      showSettings(false);
      notice('下载设置已保存。当前浏览器无法记住弹窗外观。', true);
      return;
    }
    showSettings(false);
    notice('设置已保存。');
  });
};

// Keep a portable record of completed downloads only. Never back up CDN links.
function backupRecord(r) {
  if (!FrameMedia.validKey(r?.key) || !Number.isSafeInteger(r.completedAt) ||
      r.completedAt <= 0 || r.completedAt > Date.now() + 86400000) return null;
  const aliases = Array.isArray(r.aliases) ? r.aliases.filter(FrameMedia.validKey).slice(0,8) : [];
  const filename = typeof r.filename === 'string' && !r.filename.includes('://') ?
    r.filename.split(/[\\/]/).pop().slice(0,250) : '';
  return {key:r.key, aliases, postId:FrameMedia.digits(r.postId), author:FrameMedia.handle(r.author),
          filename, completedAt:r.completedAt};
}
function confirmAction(title, text, action) {
  const dialog = $('confirm');
  dialog.returnValue = 'cancel';
  $('decision').textContent = title;
  $('details').textContent = text;
  $('proceed').textContent = action;
  return new Promise(resolve => {
    dialog.onclose = () => resolve(dialog.returnValue === 'ok');
    dialog.showModal();
  });
}
$('clear').onclick = () => run(async () => {
  if (!await confirmAction('清空所有已完成记录？','清空后无法撤销，已下载标记也会消失。视频文件、浏览器下载列表和正在下载的任务会保留。','清空记录')) return;
  const {cleared} = await request('CLEAR_HISTORY');
  current = 0;
  $('query').value = '';
  await load();
  showSettings(false);
  notice('已清空 ' + cleared + ' 条本地记录。');
});
$('stop').onclick = () => run(async () => {
  if (!await confirmAction('停用视频识别？','停用后请刷新或关闭已打开的 X 页面。已有记录和设置会保留。下次点击图标可重新启用。','停用识别')) return;
  await request('DISABLE');
});
$('backup').onclick = () => run(async () => {
  if (!await confirmAction('导出未加密的 JSON 备份？','备份包含作者、文件名、媒体和帖子编号以及下载时间。请妥善保存，避免公开分享。','导出备份')) return;
  const now = new Date().toISOString();
  const data = {format:'Framekeep', version:1, exportedAt:now, records:records.map(backupRecord).filter(Boolean)};
  const blob = new Blob([JSON.stringify(data)], {type:'application/json'});
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.download = 'Framekeep-' + now.slice(0,10) + '.json';
  link.href = url;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  notice('已请求导出 ' + data.records.length + ' 条记录。备份不含视频文件。');
});
$('restore').onclick = () => $('json-file').click();
$('json-file').onchange = event => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  run(async () => {
    let parsed;
    try {
      parsed = JSON.parse((await file.text()).replace(/^\uFEFF/, ''));
    } catch {
      throw Error('无法读取文件。请选择 Framekeep 导出的 JSON 备份。');
    }
    const rows = Array.isArray(parsed) ? parsed : parsed?.records;
    if (!Array.isArray(rows)) throw Error('请选择 Framekeep 导出的 JSON 备份。');
    const clean = rows.map(backupRecord).filter(Boolean);
    if (!clean.length) throw Error('备份中没有有效的 Framekeep 记录。');
    let added = 0;
    // Batching keeps each message small even for a long-running library.
    for (let i = 0; i < clean.length; i += 1000) {
      notice('正在合并记录… ' + i + ' / ' + clean.length, false, true);
      const result = await request('IMPORT', {records:clean.slice(i,i+1000)});
      added += result.added;
    }
    current = 0;
    $('query').value = '';
    await load();
    const skipped = rows.length - clean.length;
    notice('已合并备份，新增 ' + added + ' 条记录。' + (skipped ? '跳过 ' + skipped + ' 条无效记录。' : ''));
  });
};
$('migrate').onclick = () => run(async () => {
  notice('正在匹配浏览器下载列表…', false, true);
  const result = await request('MIGRATE');
  current = 0;
  $('query').value = '';
  await load();
  notice(result.matched
    ? '匹配到 ' + result.matched + ' 条旧记录，新增 ' + result.added + ' 条。'
    : '没有找到 X Video Saver 已完成的下载记录。');
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area==='local' && changes.consent && !changes.consent.newValue) {
    ready = false;
    clearTimeout(refreshTimer);
    document.body.hidden = true;
    if (embedded) request('PANEL_CLOSE').catch(()=>{});
    else window.close();
    return;
  }
  if (area !== 'local' || !changes.revision || !ready) return;
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => {
    if (!busy) load().catch(err => notice(err.message, true));
  }, 200);
});
async function openView() {
  const active = (await chrome.storage.local.get('consent')).consent === true;
  const toolbar = !embedded && chrome.extension.getViews({type:'popup'}).includes(window);
  if (embedded) {
    // Do not display anything or fetch history in page-created frames.
    if (!ticket || !active) return;
    try { await request('PANEL_READY'); } catch { return; }
  } else if (toolbar && active) {
    // A protected tab needs no script injection and no second action click.
    // If the browser denies injection, keep this same native popup open.
    try {
      const [tab] = await chrome.tabs.query({active:true,currentWindow:true});
      if (/^https?:\/\//i.test(tab?.url || '')) {
        const {handled} = await request('TOOLBAR_PANEL', {tabId:tab.id});
        if (handled) { window.close(); return; }
      }
    } catch { /* Continue with the native view. */ }
  }
  $('library').hidden = !active;
  $('preferences').hidden = !active;
  $('welcome').hidden = active;
  document.body.hidden = false;
  const close = () => embedded ? request('PANEL_CLOSE').catch(()=>{}) : window.close();
  $('close-panel').hidden = false;
  $('close-panel').onclick = close;
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !$('confirm').open) {event.preventDefault();close()}
  });
  if (active) return run(load);
  $('later').onclick = close;
  if (!toolbar) {
    $('enable').disabled = true;
    notice('请点击浏览器工具栏里的 Framekeep 图标启用。');
    return;
  }
  $('enable').onclick = async event => {
    if (!event.isTrusted) return;
    $('enable').disabled = true;
    try {
      await request('ENABLE');
      $('welcome').hidden = true;
      $('library').hidden = $('preferences').hidden = false;
      await run(load);
      if (ready) notice('已启用，请刷新已打开的 X 页面。');
    } catch (error) {
      $('enable').disabled = false;
      notice(error.message, true);
    }
  };
}
openView();
