// One local file. A length-delimited manifest, its SHA-256, then uncompressed Blobs.
// File.slice keeps the whole library out of the JS heap while checking each entry.
import { api } from './api.js';
import * as recent from './recent.js';
import { original } from './pdfsave.js';

const CHUNK = 512 * 1024, MiB = 1024 ** 2, MAX = 256 * MiB, HEADER = 4 * MiB;
const sha = /^[a-f0-9]{64}$/, key = 'kgr.pos';
const encode = s => new TextEncoder().encode(s);
const decode = b => new TextDecoder('utf-8', { fatal: true }).decode(b);
const hash = async bytes => [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(n => n.toString(16).padStart(2, '0')).join('');
const json = v => new Blob([JSON.stringify(v)], { type: 'application/json' });
const check = b => { if (!b) throw Error('Invalid or incomplete KG Reader transfer.'); };
const dbName = /^local\/(?:library|positions)\.json$/;
const originalName = /^originals\/([a-f0-9]{64})\/([^/]+)$/;
const bookName = /^glasses\/([a-f0-9]{64})\/([^/]+)$/;
const nameOK = s => typeof s === 'string' && s.length <= 220 && !/[\\/:*?"<>|\x00-\x1f]/.test(s) && !/[. ]$/.test(s) && !s.startsWith('.') && !/^(con|nul|prn|aux|com\d|lpt\d)(\.|$)/i.test(s);
const parse = bytes => JSON.parse(decode(bytes), (k, v) => {
  check(!['__proto__', 'constructor', 'prototype'].includes(k));
  return v;
});
const call = (action, params = {}) => api('backup/portable/' + action, params);
const cancel = id => id && call('cancel', { id }).catch(() => {});
const from64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
function to64(buf) {
  let s = '';
  for (let i = 0; i < buf.length; i += 16384) s += String.fromCharCode(...buf.subarray(i, i + 16384));
  return btoa(s);
}
const limit = n => { if (n > MAX) throw Error('256 MiB limit. Export fewer groups or documents. / 超過 256 MiB，請減少勾選項目或原檔。'); };

async function pack(files) {
  const list = [], parts = [];
  let total = 0;
  for (const [name, file] of files) {
    limit(total += file.size);
    const digest = await hash(await file.arrayBuffer());
    list.push({ name, size: file.size, sha: digest });
    parts.push(file);
  }
  check(list.length > 0 && list.length <= 25000);
  const head = encode(JSON.stringify({ version: 1, files: list }));
  check(head.length < HEADER);
  const prefix = 'KGReader/1 ' + String(head.length).padStart(8, '0') + ' ' + await hash(head) + '\n';
  return new Blob([prefix, head, ...parts], { type: 'application/octet-stream' });
}

async function inspect(file) {
  // Reject paths before writing any part of the package, including browser-only files.
  const first = decode(await file.slice(0, 85).arrayBuffer());
  const match = /^KGReader\/1 (\d{8}) ([a-f0-9]{64})\n$/.exec(first);
  check(match && +match[1] <= HEADER);
  let offset = first.length + +match[1];
  const header = await file.slice(first.length, offset).arrayBuffer();
  check(await hash(header) === match[2]);
  const manifest = parse(header);
  check(manifest.version === 1 && Array.isArray(manifest.files) && manifest.files.length && manifest.files.length <= 25000);
  const files = new Map(), keys = new Set(), entries = [], books = new Map(), originals = [];
  let local = null, positions = null;
  for (const e of manifest.files) {
    const name = e.name;
    check(typeof name === 'string' && name.length < 320 && !keys.has(name.toLowerCase()) && Number.isSafeInteger(e.size) &&
      e.size > 0 && e.size <= MAX && offset + e.size <= file.size && sha.test(e.sha));
    const part = file.slice(offset, offset + e.size);
    offset += e.size;
    keys.add(name.toLowerCase());
    const bytes = await part.arrayBuffer();
    check(await hash(bytes) === e.sha);
    files.set(name, part);
    if (dbName.test(name)) {
      if (name === 'local/library.json') {
        local = parse(bytes);
        check(local && typeof local === 'object' && !Array.isArray(local));
      } else positions = cleanPositions(parse(bytes), true);
    } else if (bookName.test(name)) {
      const [, id, leaf] = bookName.exec(name);
      check(nameOK(leaf));
      if (!books.has(id)) books.set(id, new Map());
      books.get(id).set(leaf, part);
    } else if (originalName.test(name)) {
      const [, id, leaf] = originalName.exec(name);
      check(nameOK(leaf) && !originals.some(x => x.id === id));
      check((await original(bytes)).sha256 === id);
      originals.push({ id, leaf, part });
    } else {
      check(name.startsWith('reader/'));
      entries.push({ name: name.slice(7), size: e.size, sha: e.sha });
    }
  }
  check(offset === file.size);
  limit(file.size - first.length - header.byteLength);
  for (const [id, group] of books) {
    const meta = group.get('source.json');
    check(meta && meta.size <= 8 * MiB);
    const info = parse(await meta.arrayBuffer());
    validateBook(info, id);
    check(group.has(info.name) && (!info.original || group.has('reference.pdf')));
    check([...group.keys()].every(k => k === info.name || k === 'source.json' || info.original && k === 'reference.pdf'));
    check((await original(await group.get(info.name).arrayBuffer())).sha256 === id);
  }
  return { files, entries, books, originals, local, positions };
}

function cleanPositions(obj, strict = false) {
  check(obj && typeof obj === 'object' && !Array.isArray(obj));
  const valid = {};
  for (const [id, pos] of Object.entries(obj)) {
    const n = pos?.n ?? pos;
    if (!sha.test(id) || !Number.isInteger(n) || n < 1 || n > 1000000 || (pos?.y !== undefined && !Number.isFinite(pos.y))) {
      if (strict) check(false);
      continue;
    }
    valid[id] = { n, y: Math.min(1, Math.max(0, pos.y || 0)) };
  }
  return valid;
}
const positionsNow = () => cleanPositions(JSON.parse(localStorage.getItem(key) || '{}'));
function validateBook(info, id) {
  check(info?.sha === id && nameOK(info.name) && !/^(?:source\.json|reference\.pdf)$/i.test(info.name) &&
    /\.(?:pdf|png|jpe?g|webp)$/i.test(info.name) && Array.isArray(info.pages) && info.pages.length && info.pages.length <= 100000 &&
    info.pages.every(p => Number.isFinite(p?.time) && p.time >= 0 && (!p.flags || Array.isArray(p.flags))));
  if (info.time != null) check(Number.isFinite(info.time) && info.time >= 0);
}
const directory = async (name, create = false) => {
  try { return await (await navigator.storage.getDirectory()).getDirectoryHandle(name, { create }); }
  catch (e) { if (e.name === 'NotFoundError' && !create) return null; throw e; }
};
async function readBooks(files, quiet, missed) {
  const dir = await directory('glasses-books');
  if (!dir) return;
  for await (const [id, book] of dir.entries()) {
    if (!sha.test(id) || book.kind !== 'directory' || quiet.has(id)) continue;
    try {
      const get = async name => (await book.getFileHandle(name)).getFile();
      const meta = await get('source.json'), info = parse(await meta.arrayBuffer());
      validateBook(info, id);
      const pdf = await get(info.name), reference = info.original && await get('reference.pdf');
      limit(pdf.size);
      check((await original(await pdf.arrayBuffer())).sha256 === id);
      const at = 'glasses/' + id + '/';
      files.set(at + 'source.json', meta);
      files.set(at + info.name, pdf);
      if (reference) files.set(at + 'reference.pdf', reference);
    } catch { missed.push(id.slice(0, 10)); }
  }
}
async function previewBrowser(plan, o) {
  const positions = positionsNow();
  const seen = new Set((await recent.known()).map(r => r.sha));
  let added = 0, skipped = 0;
  const count = present => { if (present) skipped++; else added++; };
  for (const id of Object.keys(plan.positions || {})) count(Object.hasOwn(positions, id));
  for (const [folder, ids] of [['glasses-books', plan.books.keys()], ['kgr-documents', plan.originals.map(x => x.id)]]) {
    const dir = await directory(folder);
    const existing = new Set();
    if (dir) for await (const [id] of dir) existing.add(id);
    for (const id of ids) count(existing.has(id) || folder === 'kgr-documents' && seen.has(id));
  }
  if (plan.local) {
    const counts = await o.putLocal(plan.local, { preview: true });
    added += counts?.added || 0;
    skipped += counts?.skipped || 0;
  }
  return { added, skipped };
}

// Avoid evicting an older recent file while restoring. An add transaction also
// rejects a record written in another window after we displayed the preview.
async function remember(sha, name, pages, handle) {
  const db = await new Promise((ok, no) => {
    const req = indexedDB.open('kgr', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('files', { keyPath: 'sha' });
    req.onsuccess = () => ok(req.result);
    req.onerror = () => no(req.error);
  });
  try {
    await new Promise((resolve, reject) => {
      const t = db.transaction('files', 'readwrite');
      t.objectStore('files').add({ sha, name, pages, handle, at: Date.now(), quiet: false, path: '' });
      t.oncomplete = () => resolve();
      t.onabort = () => t.error?.name === 'ConstraintError' ? resolve() : reject(t.error);
    });
  } finally { db.close(); }
}
async function restoreFiles(plan) {
  if (!navigator.locks) throw Error('Web Locks unavailable. Open in a supported browser.');
  return navigator.locks.request('kgr-file-archive', () => restoreExclusive(plan));
}
async function restoreExclusive(plan) {
  let added = 0, skipped = 0;
  for (const [folder, items] of [['glasses-books', plan.books], ['kgr-documents', plan.originals.map(r => [r.id, new Map([[r.leaf, r.part]])])]]) {
    if (!items.size && !items.length) continue;
    const dir = await directory(folder, true), seen = new Set();
    for await (const [id] of dir) seen.add(id);
    for (const [id, group] of items) {
      const existing = await recent.find(id);
      if (seen.has(id) || (existing && folder === 'kgr-documents')) { skipped++; continue; }
      const book = group.has('source.json') ? parse(await group.get('source.json').arrayBuffer()) : null;
      const name = book?.name || group.keys().next().value;
      const d = await dir.getDirectoryHandle(id, { create: true }), made = [];
      try {
        for (const [leaf, body] of [...group].sort(([a], [b]) => Number(a === 'source.json') - Number(b === 'source.json'))) {
          const h = await d.getFileHandle(leaf, { create: true });
          made.push(leaf);
          const writer = await h.createWritable();
          try { await writer.write(body); await writer.close(); }
          catch (e) { await writer.abort().catch(() => {}); throw e; }
        }
        if (!existing) await remember(id, name, book?.pages.length || 1, await d.getFileHandle(name));
        added++;
      } catch (e) {
        for (const leaf of made) await d.removeEntry(leaf).catch(() => {});
        await dir.removeEntry(id).catch(() => {});
        throw e;
      }
    }
  }
  return { added, skipped };
}

export function mountTransfer(root, o) {
  const word = (zh, en) => o.english ? en : zh;
  const box = document.createElement('section');
  box.className = 'kg-transfer';
  box.innerHTML = '<h2></h2><p></p><fieldset></fieldset><div class="xfer-actions"></div><div class="xfer-state" role="status" aria-live="polite"></div><div class="xfer-preview"></div>';
  root.replaceChildren(box);
  const pick = sel => box.querySelector(sel), controls = pick('fieldset'), actions = pick('.xfer-actions'), state = pick('.xfer-state'), preview = pick('.xfer-preview');
  pick('h2').textContent = word('搬到另一台電腦', 'Move to another computer');
  pick('p').textContent = word('在本機製作一份未加密的檔案，請妥善保管。只還原缺少的記錄，同名檔案與既有研究資料庫整份保留。只匯入自己信任的檔案。', 'Keep this unencrypted local copy safe. Only missing records are added. Existing files and research databases stay intact. Import trusted files only.');
  function option(zh, en, checked) {
    const label = document.createElement('label'), input = document.createElement('input');
    input.type = 'checkbox'; input.checked = checked;
    label.append(input, word(zh, en)); controls.append(label);
    return input;
  }
  const research = option('研究室、證據收藏、追蹤與研究圖譜', 'Studio, saved evidence, watches and reading map', true);
  const local = option('收件匣、學習、閱讀位置與匯入內容', 'Inbox, study, reading positions and imports', true);
  const glasses = option('眼鏡書架、來源時間及保存的原圖', 'Glasses books, time index and saved reference images', false);
  const originals = option('近期可讀取的原始文件與手選檔案', 'Readable recent originals and selected files', false);
  const desk = option('精讀標記與註記（不含揭答狀態）', 'Reading desk marks and notes, without reveal state', false);
  local.onchange = () => { desk.disabled = !local.checked; };
  const select = document.createElement('input');
  select.type = 'file'; select.multiple = true; select.hidden = true; select.accept = '.pdf,.jpg,.jpeg,.png,.webp,.ppt,.pptx,.pps,.ppsx';
  const info = document.createElement('small');
  info.textContent = word('固定包含一般提問、標記、設計成品、工作區和教材，教材也會記著引用的 PDF 在這台電腦的位置。排除匿名問答、私人設定、登入資料、未送出草稿與原始影片。可匯出達 256 MiB。', 'Includes regular Q&A, annotations, designs, workspaces and lessons. Lessons also name where the PDFs they cite are on this computer. Excludes private chats, personal settings, credentials, unsent drafts and source videos. Up to 256 MiB.');
  const warning = document.createElement('small');
  warning.textContent = word('研究追蹤還原為手動，請自行開啟排程。筆記或對話可能包含您親自輸入的私人內容。', 'Restored watches run manually until you re-enable schedules. Notes or chats may include personal information you typed.');
  const choose = document.createElement('button'); choose.type = 'button'; choose.className = 'ln';
  const countFiles = () => { choose.hidden = !originals.checked; choose.textContent = word('另選原檔', 'Choose files') + (select.files?.length ? ' · ' + select.files.length : ''); };
  choose.onclick = () => select.click(); select.onchange = originals.onchange = countFiles; countFiles();
  controls.append(select, choose, info, warning);
  const input = document.createElement('input'); input.type = 'file'; input.hidden = true; input.accept = '.kgrpack';
  const button = (where, label, fn, primary = false) => {
    const b = document.createElement('button'); b.type = 'button'; b.className = primary ? 'pri' : 'ln';
    b.textContent = label; b.onclick = fn; where.append(b); return b;
  };
  let busy = false, active = true, current = null, link;
  function clear() {
    if (link) URL.revokeObjectURL(link);
    link = null; preview.replaceChildren();
    if (current) cancel(current); current = null;
  }
  async function run(fn) {
    if (busy || !active) return;
    busy = true; state.textContent = word('正在檢查檔案…', 'Checking files…');
    controls.disabled = actions.inert = preview.inert = true;
    try { await fn(); }
    catch (e) {
      clear();
      state.textContent = word('無法完成，請重新檢查資料與剩餘空間。', 'Could not complete. Check the file and available space. ') + (e.message || e.name);
    } finally {
      busy = controls.disabled = actions.inert = preview.inert = false;
      if (!active) clear();
    }
  }
  const line = msg => { const p = document.createElement('p'); p.textContent = msg; preview.append(p); };
  function listMissing(items) {
    if (!items.length) return;
    const d = document.createElement('details'), s = document.createElement('summary');
    s.textContent = word('略過或找不到的項目', 'Skipped or unavailable items') + ' · ' + items.length;
    const pre = document.createElement('pre'); pre.textContent = items.join('\n');
    d.append(s, pre); preview.append(d);
  }
  function summary(files) {
    const counts = new Map();
    for (const name of files.keys()) {
      const group = name.split('/'), type = group[0] === 'reader' ? group[1].split('.')[0] : group[0];
      counts.set(type, (counts.get(type) || 0) + 1);
    }
    const labels = { docs: word('文件紀錄', 'Documents'), desk: word('首頁對話', 'Desk chats'), crops: word('裁切圖', 'Crops'),
      photos: word('便利貼照片', 'Photos'), lessons: word('教材檔案', 'Lesson files'), concepts: word('概念清單', 'Concept lists'), artifacts: word('設計成品', 'Designs'), 'textbook-shelves': word('教科書分類', 'Textbook shelving'), shelves: word('工作區', 'Workspaces'),
      local: word('瀏覽器資料', 'Browser data'), originals: word('原檔', 'Originals'), glasses: word('眼鏡檔案', 'Glasses files'),
      studio: word('研究室', 'Studio'), radar: word('追蹤', 'Watch feeds'), discovery: word('研究圖譜', 'Graph'), research: word('證據', 'Evidence') };
    line([...counts].map(([name, n]) => (Object.hasOwn(labels, name) ? labels[name] : name) + ' ' + n).join(' · '));
  }
  async function build() {
    clear();
    const all = await recent.known(), requested = originals.checked, browser = local.checked, books = glasses.checked;
    const quiet = new Set(all.filter(r => r.quiet).map(r => r.sha));
    const includeDesk = browser && desk.checked;
    const res = await call('export', { research: research.checked, desk: includeDesk });
    current = res.id;
    const files = new Map(), missing = [...res.missing], seen = new Set();
    let total = 0;
    function add(name, blob) { if (!files.has(name)) { limit(total += blob.size); files.set(name, blob); } }
    try {
      for (const [i, e] of res.entries.entries()) {
        if (!active) return;
        state.textContent = word('正在核對資料', 'Checking records') + '  ' + (i + 1) + ' / ' + res.entries.length;
        const chunks = [];
        for (let offset = 0; offset < e.size; offset += CHUNK) chunks.push(from64((await call('read', { id: res.id, index: i, offset })).data));
        const file = new Blob(chunks);
        check(file.size === e.size && await hash(await file.arrayBuffer()) === e.sha);
        add('reader/' + e.name, file);
      }
    } finally { await cancel(res.id); current = null; }
    if (browser) {
      const places = Object.fromEntries(Object.entries(positionsNow()).filter(([id]) => !quiet.has(id)));
      add('local/positions.json', json(places));
      const snapshot = await o.getLocal({ originals: requested, desk:includeDesk, quiet, lessonVersions:res.lessonVersions });
      if (snapshot.omittedFiles) missing.push(word('未勾選原檔，略過已匯入檔案', 'Imported files omitted by choice') + ' × ' + snapshot.omittedFiles);
      add('local/library.json', json(snapshot));
    }
    if (books) {
      const scans = new Map();
      await readBooks(scans, quiet, missing);
      for (const [name, file] of scans) { seen.add(name.split('/')[1]); add(name, file); }
    }
    if (requested) {
      async function attach(file, expected) {
        const leaf = file.name;
        check(nameOK(leaf) && /\.(?:pdf|jpeg|jpg|png|webp|pptx?|ppsx?)$/i.test(leaf));
        limit(file.size);
        const id = (await original(await file.arrayBuffer())).sha256;
        check(!expected || id === expected);
        if (quiet.has(id) || seen.has(id)) return;
        add('originals/' + id + '/' + leaf, file); seen.add(id);
      }
      for (const file of select.files || []) await attach(file);
      for (const item of all) {
        if (!item.handle || item.quiet || item.lesson || seen.has(item.sha)) continue;
        try {
          if (await recent.allowed(item, false) !== 'granted') throw Error();
          await attach(await item.handle.getFile(), item.sha);
        } catch (e) {
          if (e.message?.startsWith('256 MiB')) throw e;
          missing.push(item.name);
        }
      }
    }
    const portable = await pack(files);
    if (!active) return;
    summary(files);
    const refs = new Set([...files.keys()].map(n => /^reader\/docs\/([a-f0-9]{64})\.json$/.exec(n)?.[1]).filter(Boolean));
    const missingFiles = [...refs].filter(id => !seen.has(id)).length;
    line(word('未隨附原檔的文件紀錄', 'Document records without originals') + ' · ' + missingFiles);
    if (res.privateCount) line(word('略過的匿名或空白紀錄', 'Private or empty records excluded') + ' · ' + res.privateCount);
    listMissing(missing);
    const a = document.createElement('a');
    link = a.href = URL.createObjectURL(portable);
    a.download = 'KG-Reader-' + new Date().toISOString().slice(0, 10) + '.kgrpack';
    a.textContent = word('儲存搬移檔', 'Save transfer file'); preview.append(a);
    state.textContent = word('已建立本機搬移檔', 'Local transfer ready') + ' · ' + (portable.size / MiB).toFixed(2) + ' MiB';
  }
  async function checkFile(file) {
    clear();
    limit(file.size - HEADER - 85);
    const plan = await inspect(file);
    if (plan.books.size || plan.originals.length) {
      check(navigator.storage?.getDirectory);
      const capacity = await navigator.storage.estimate?.();
      const needed = [...plan.files].reduce((sum, [name, body]) => sum + (name.startsWith('reader/') ? 0 : body.size), 0);
      if (capacity?.quota && capacity.quota - capacity.usage < needed) throw Error(word('瀏覽器剩餘空間不足，請清出空間後再試。', 'Insufficient browser storage. Free some space and retry.'));
    }
    const browser = await previewBrowser(plan, o);
    const server = await call('preview', { entries: plan.entries });
    current = server.id;
    if (!active) { await cancel(current); return; }
    const count = word('將新增', 'To add') + ' ' + (server.added + browser.added) + ' · ' +
      word('保留本機現有項目', 'Keep existing') + ' ' + (server.skipped + browser.skipped);
    state.textContent = word('檔案與內容雜湊已核對', 'Checksums verified') + ' · ' + count;
    summary(plan.files);
    line(word('請確認檔案來自可信任的電腦。內容可能含個人筆記、教材互動程式及研究資料。', 'Confirm the source is trusted. This may include personal notes, interactive lessons and research data.'));
    button(preview, word('確認還原', 'Confirm restore'), () => run(async () => {
      let result;
      try { result = await writePlan(plan, current, o, state, word); }
      catch (e) {
        throw Error(word('部分資料可能已新增，請重新預覽後補上缺項。', 'Some items may already be restored. Preview again to add missing items. ') + e.message);
      }
      current = null;
      preview.replaceChildren();
      state.textContent = word('還原完成，請重新開啟 Reader。', 'Restore complete. Reopen Reader.') + ' ' +
        word('新增', 'Added') + ' ' + result.added + ' · ' + word('保留', 'Kept') + ' ' + result.skipped;
    }), true);
    button(preview, word('取消', 'Cancel'), () => { clear(); state.textContent = ''; });
  }
  button(actions, word('預覽匯出', 'Preview export'), () => run(build), true);
  button(actions, word('選檔檢查並還原', 'Verify & restore'), () => input.click());
  input.onchange = () => { const file = input.files[0]; input.value = ''; if (file) run(() => checkFile(file)); };
  actions.append(input);
  return () => { active = false; if (!busy) clear(); };
}

async function writePlan(plan, id, o, state, word) {
  for (const [index, e] of plan.entries.entries()) {
    state.textContent = word('正在驗證資料', 'Validating records') + '  ' + (index + 1) + ' / ' + plan.entries.length;
    const body = plan.files.get('reader/' + e.name);
    for (let offset = 0; offset < e.size; offset += CHUNK) {
      const data = to64(new Uint8Array(await body.slice(offset, offset + CHUNK).arrayBuffer()));
      await call('restore', { id, index, offset, data });
    }
  }
  const result = await call('finish', { id, desk:!!plan.local?.desk });
  const counts = await restoreFiles(plan);
  const pos = positionsNow();
  if (plan.positions) {
    for (const [sha, where] of Object.entries(plan.positions)) {
      if (Object.hasOwn(pos, sha)) counts.skipped++;
      else { pos[sha] = where; counts.added++; }
    }
    localStorage.setItem(key, JSON.stringify(pos));
  }
  const local = plan.local ? await o.putLocal(plan.local,{lessonVersions:result.lessonVersions}) : null;
  return { added: result.added + counts.added + (local?.added || 0), skipped: result.skipped + counts.skipped + (local?.skipped || 0) };
}
