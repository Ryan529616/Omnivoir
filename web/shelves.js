// Workspaces: papers, pictures and lessons that belong together, in groups that can lie inside one another. The groups are one of the lists on the
// start page; next to the pages, a tab lists the other files of the workspace the open one is in. Only names and places are kept
// (server/shelves.mjs), so nothing here ever moves, copies or deletes a file.
import { api } from './api.js';
import { esc, icon } from './render.js';
import { openFile } from './doc.js';
import { TAG } from './lang.js';
import * as files from './recent.js';
import { setupConcepts } from './concepts.js';

const $ = i => document.getElementById(i), INNER = 'application/x-kgr', SORTS = { at: '先列新加入的', name: '照名稱排' }, LOOSE = '-', FEW = 8, MANY = 60; // LOOSE: in the place of a workspace's id, for the files that are in none
/** What a workspace keeps about a file from the list of recent ones, or about the one that is open. A lesson is one thing, whichever edition was read. */
export const itemOf = o => (o.lesson || o.kind === 'lesson' ? { sha: 'lesson ' + (o.lesson?.id || o.id), name: o.name.replace(/\s*[（(][^（）()]*[）)]$/, ''), kind: 'lesson', pages: 0 } : { sha: o.sha || o.sha256, name: o.name, pages: o.pages, kind: o.kind || 'pdf', path: o.path || '' });
/** Attributes of a row that can be dragged onto a workspace, and the button that asks for one. */
export const carry = o => `draggable="true" data-it="${esc(JSON.stringify(itemOf(o)))}"`;
export const putBtn = `<button type="button" class="sq put" data-put aria-label="放進工作區" title="放進工作區" aria-haspopup="menu">${icon('shelf')}</button>`;

/** @param {object} o  from app.js: doc(), host, choose(file, event), last(id) edition, limits, pick(), row(item, counts, buttons), look(item, counts, open) for the picture on the right, toast, did, get, set, lessons() all there are, count(items) what was done with them, again() to write the start page anew, home() to show the workspaces there, tab() to turn to them there, painted(number of workspaces, or false) */
export function setupShelves(o) {
  const col = $('shelf'), view = $('ws'), pane = $('shp'), menu = $('shelm'), page = $('empty');
  let all = [], loose = [], few = FEW, taught = true; // everything this computer knows, and of that what is in no workspace, the last one used first
  let list = [], counts = {}, at = '', // `at`: the workspace on show below their names
      naming = null, dragging = null, face = 'files', // `face`: of the workspace on show, its files or the concepts of its lessons
      folded = new Set(o.get('shelfShut', [])), wide = new Set(), // wide: parts of a large workspace that are open
      sort = o.get('shelfSort', 'at'), from = null;
  let seenAt = '';
  const me = { on: false, load, paint, opened, dropped, over, close, show, open, groups, get at() { return at; } };
  const get = id => list.find(s => s.id === id), label = x => x.title || x.name, order = (a, b) => a.name.localeCompare(b.name, TAG, { numeric: true });
  const kids = up => list.filter(s => (s.up || '') === up).sort(order), below = id => [id, ...kids(id).flatMap(s => below(s.id))], many = id => new Set(below(id).flatMap(i => get(i).items.map(x => x.sha))).size;
  const flat = (up = '', level = 0) => kids(up).flatMap(s => [{ s, level }, ...flat(s.id, level + 1)]);
  const sorted = l => (sort === 'name' ? [...l].sort((a, b) => label(a).localeCompare(label(b), TAG, { numeric: true })) : [...l].reverse());
  const holding = sha => flat().map(x => x.s).filter(s => s.items.some(x => x.sha === sha));

  const some = () => (me.on ? list.length + loose.length : false), sift = () => { loose = all.filter(x => !files.held.has(x.sha)); };
  function take(l) { list = l; files.held.clear(); for (const s of l) for (const x of s.items) files.held.add(x.sha); if (at && at !== LOOSE && !get(at)) at = ''; sift(); }
  async function gather() {
    const [seen, made] = await Promise.all([files.known(), o.lessons()]), by = new Map(), time = x => +new Date(x.at || 0);
    for (const f of seen.sort((a, b) => b.at - a.at)) { const x = itemOf(f); if (!by.has(x.sha) && !(x.kind === 'lesson' && made.length)) by.set(x.sha, { ...x, at: f.at || '' }); }
    for (const l of made) { const sha = 'lesson ' + l.id, read = seen.find(f => f.lesson?.id === l.id); by.set(sha, { sha, name: l.title?.zh || l.id, kind: 'lesson', pages: 0, at: read?.at || l.at }); }
    taught = !!made.length; all = [...by.values()].sort((a, b) => time(b) - time(a)); sift();
  }
  async function load() { try { const r = await api('shelves', { id: at === LOOSE ? '' : at }); take(r.list); if (r.done && at !== LOOSE) counts = r.done; me.on = true; } catch { me.on = false; } $('nWs').hidden = !me.on; if (!me.on) return; await gather(); if (at === LOOSE) counts = await o.count(loose); }
  /** They were changed on another computer. False while something is being typed or dragged here. */
  me.fresh = async () => { if (naming || dragging || !menu.hidden || view.querySelector('.tn')) return false; await load(); paint(); };
  /** `said`: what to tell the reader, with `back` as the way to undo it. */
  async function change(b, said, back) { try { const r = await api('shelves/change', b); take(r.list); paint(); if (said) (back ? o.did(said, back) : o.toast(said)); return r; } catch (e) { o.toast(e.message); paint(); } }

  /* ---------- the workspaces on the start page ---------- */
  const input = (value, up) => `<div class="wr nm" style="--l:${up ? depth(up) : 0}"><input id="wsn" maxlength="80" value="${esc(value)}" placeholder="工作區名稱" aria-label="工作區名稱" autocomplete="off" spellcheck="false"></div>`;
  const depth = id => { let n = 1; for (let s = get(id); s?.up; s = get(s.up)) n++; return n; };
  function branch(up) {
    return (naming && !naming.id && naming.up === up ? input('', up) : '') + kids(up).map(s => {
      const has = kids(s.id).length || (naming && !naming.id && naming.up === s.id), shut = folded.has(s.id), n = many(s.id);
      return (naming?.id === s.id ? input(s.name, s.up) : `<div class="wr${at === s.id ? ' on' : ''}" data-ws="${s.id}" draggable="true" style="--l:${depth(s.id) - 1}">${has ? `<button type="button" class="wf" data-fold aria-expanded="${!shut}" aria-label="${shut ? '展開' : '收合'}">${icon('next')}</button>` : ''}<button type="button" class="wn" data-at="${s.id}"${at === s.id ? ' aria-current="true"' : ''} title="${esc(s.name)}">${icon('shelf')}<span>${esc(s.name)}</span><small>${n || ''}</small></button><button type="button" class="sq" data-more aria-haspopup="menu" aria-label="「${esc(s.name)}」的選單">${icon('more')}</button></div>`) + (has && !shut ? branch(s.id) : '');
    }).join('');
  }
  function paint() {
    const now = document.activeElement, row = now?.closest?.('#ws [data-v]')?.dataset.v, was = now?.closest?.('[data-ws]')?.dataset.ws, top = $('hlist').scrollTop, up = col.scrollTop;
    col.innerHTML = `${branch('') || '<p class="by">把同一個主題的檔案放在一起，像資料夾一樣，可以分層。檔案留在原來的地方，不會搬走或複製。</p>'}${loose.length || at === LOOSE ? `<div class="wr${at === LOOSE ? ' on' : ''}"><button type="button" class="wn" data-at="${LOOSE}"${at === LOOSE ? ' aria-current="true"' : ''} title="還沒放進工作區的檔案">${icon('inbox')}<span>未分類</span><small>${loose.length || ''}</small></button></div>` : ''}<button type="button" class="nw0" data-new>${icon('plus')}新工作區</button>${!taught && o.teach() ? '<p class="by">要教材時，對 Claude Code 或 Codex 說「做教材：想學的主題」。寫好會列在「未分類」。</p>' : ''}`;
    view.hidden = !at; if (at) paintView(); paintPane(); o.painted(some()); $('hlist').scrollTop = top; col.scrollTop = up;
    if (at !== seenAt) { // on a low window the names scroll by themselves: the one on show is among them
      seenAt = at; const on = col.querySelector('.wr.on'), a = on?.getBoundingClientRect(), b = col.getBoundingClientRect();
      if (a && b.height && (a.top < b.top || a.bottom > b.bottom)) col.scrollTop += a.top - b.top - (b.height - a.height) / 2;
    }
    o.workspaceChanged?.(me.current());
    if (naming) { const i = $('wsn'); i?.focus(); i?.select(); } else if (row && view.querySelector(`[data-v="${CSS.escape(row)}"] button`)) view.querySelector(`[data-v="${CSS.escape(row)}"] button`).focus({ preventScroll: true }); else if (was !== undefined) col.querySelector(`[data-ws="${was}"] .wn`)?.focus({ preventScroll: true });
  }
  /** Shows what is in a workspace. */
  async function show(id) { if (id !== at) { few = FEW; face = 'files'; } at = id; naming = null; paint(); if (id) { await load(); if (at === id && !dragging) paint(); } }

  /* ---------- one workspace ---------- */
  const ideas = setupConcepts({ model: o.model, quiet: o.quiet, lang: () => o.get('lang', 'zh'), toast: o.toast, again: () => { if (at && at !== LOOSE && face === 'ideas' && !naming && !dragging) paint(); }, open: (id, fact, e) => o.choose({ sha: 'lesson ' + id, lesson: { id, kind: o.last(id), facts: [[fact]] } }, e) });
  const inside = () => [...new Map(below(at).flatMap(i => get(i).items).map(x => [x.sha, x])).values()], books = () => inside().filter(x => x.kind === 'lesson').map(x => x.sha.slice(7));
  function paintLoose() {
    const l = sort === 'name' ? sorted(loose) : loose, by = { ...SORTS, at: '先列最近的' }; delete view.dataset.ws;
    view.innerHTML = `<div class="rh"><h2>未分類</h2>${l.length > 1 ? `<select class="pick" data-sort aria-label="排列">${Object.entries(by).map(([k, t]) => `<option value="${k}"${k === sort ? ' selected' : ''}>${t}</option>`).join('')}</select>` : ''}</div><div class="rl">${l.slice(0, few).map(x => { const { at: when, ...it } = x, own = x.kind !== 'lesson'; return `<div class="ri" data-v="${LOOSE} ${esc(x.sha)}" draggable="true" data-it="${esc(JSON.stringify(it))}">${o.row({ ...it, at: when }, counts[x.sha])}${putBtn.replace('sq put', own ? 'sq b2' : 'sq')}${own ? `<button type="button" class="sq" data-rm="${esc(x.sha)}" aria-label="從清單拿掉" title="從清單拿掉，不會刪檔案">${icon('close')}</button>` : ''}</div>`; }).join('') || `<div class="nil">${icon('check')}<h3>都分好了</h3><p>打開過、還沒放進工作區的檔案會列在這裡。</p></div>`}</div>${l.length > few ? `<button type="button" class="nx" data-rest>再看一些，還有 ${l.length - few} 份</button>` : ''}`;
  }
  function paintView() {
    if (at === LOOSE) {
      paintLoose();
      o.catalog?.(loose.filter(x => x.kind === 'lesson').map(x => x.sha.slice(7)));
      return;
    }
    const s = get(at), up = []; for (let u = get(s.up); u; u = get(u.up)) up.unshift(u);
    const btns = x => `<button type="button" class="sq b2" data-name aria-label="改顯示的名稱" title="改顯示的名稱，檔名不會變">${icon('edit')}</button><button type="button" class="sq" data-out aria-label="從這個工作區拿掉" title="從這個工作區拿掉，不會刪檔案">${icon('close')}</button>`;
    const rows = s => sorted(s.items).map(x => `<div class="ri" data-v="${s.id} ${esc(x.sha)}" draggable="true" data-of="${s.id}" data-it="${esc(JSON.stringify(x))}">${o.row({ ...x, name: label(x) }, counts[x.sha])}${btns(x)}</div>`).join('');
    const large = many(s.id) > MANY; // such as all the textbooks: their names, each opened by itself
    const parts = below(s.id).slice(1).map(get).map(k => { const shut = large && !wide.has(k.id);
      return `<section data-ws="${k.id}"><h3>${large ? `<button type="button" data-part aria-expanded="${!shut}">${icon('next')}<span>${esc(names(k, s))}</span><small>${k.items.length || ''}</small></button>` : `<button type="button" data-at="${k.id}">${esc(names(k, s))}</button>`}</h3>${shut ? '' : `<div class="rl">${rows(k) || '<p class="by none">還沒有檔案。</p>'}</div>`}</section>`; }).join('');
    const lessons = books(), two = lessons.length > 1, idea = two && face === 'ideas';
    view.dataset.ws = s.id;
    view.innerHTML = `<div class="rh">${up.length ? `<p class="cr">${up.map(u => `<button type="button" class="ln" data-at="${u.id}">${esc(u.name)}</button>`).join('')}</p>` : ''}<h2>${esc(s.name)}</h2>${many(s.id) > 1 && !idea ? `<select class="pick" data-sort aria-label="排列">${Object.entries(SORTS).map(([k, t]) => `<option value="${k}"${k === sort ? ' selected' : ''}>${t}</option>`).join('')}</select>` : ''}<button type="button" class="ln" data-add>${icon('plus')}加檔案</button>${two ? `<div class="fc" role="tablist" aria-label="看什麼">${[['files', '檔案'], ['ideas', '概念']].map(([k, t]) => `<button type="button" role="tab" data-face="${k}" aria-selected="${face === k}">${t}</button>`).join('')}</div>` : ''}</div>${idea ? ideas.html(lessons, inside().length - lessons.length) : `<div class="rl">${rows(s) || (parts ? '' : `<div class="nil">${icon('shelf')}<h3>還沒有檔案</h3><p>按「加檔案」一次選好幾份，或從檔案總管拖進來。「未分類」裡的檔案，拖到工作區的名稱上就放進去。</p></div>`)}</div>${parts}`}`;
    o.catalog?.(lessons);
  }
  me.current = () => { const s = get(at); return s && {id:s.id, name:s.name}; };
  me.documents = () => [...new Map([...list.flatMap(s => s.items), ...all].map(x => [x.sha, x])).values()];
  me.create = () => name('');
  /** What the picture on the right needs about one row. */
  me.look = r => { if (r.dataset.c) return ideas.look(r); const x = JSON.parse(r.dataset.it); return o.look({ ...x, title: x.title }, counts[x.sha], e => open(x, e)); };
  /** Coming here without having picked one: the first is as good as any. */
  me.enter = () => { if (!at && !naming && some()) show(list.length ? flat()[0].s.id : LOOSE); };
  /** For the menu that opens files: the workspaces that hold something, then what is in none. `skip`: the one that is open. */
  async function groups(skip) { await load(); if (!me.on) return []; return [...flat().map(({ s }) => ({ id: s.id, name: names(s), items: sorted(s.items) })), { id: LOOSE, name: '未分類', items: loose }].map(g => ({ ...g, items: g.items.filter(x => x.sha !== skip) })).filter(g => g.items.length); }
  const names = (k, top) => { const l = [k.name]; for (let u = get(k.up); u && u !== top; u = get(u.up)) l.unshift(u.name); return l.join(' / '); };

  /* ---------- next to the pages ---------- */
  const small = x => { const p = o.at(x.sha); return x.kind === 'lesson' ? '教材' : x.pages > 1 ? `第 ${Math.min(p, x.pages)} 頁，共 ${x.pages} 頁` : ''; };
  function paintPane() {
    const d = o.doc(); if (!d || $('shp').hidden) return; const key = itemOf(d).sha, l = holding(key);
    pane.innerHTML = l.length ? `${l.map(s => `<h3 class="wt"><button type="button" data-go="${s.id}" title="在首頁打開這個工作區">${esc(s.name)}</button></h3>${sorted(s.items).map(x => `<button type="button" class="ti wi" data-it="${esc(JSON.stringify(x))}"${x.sha === key ? ' aria-current="true"' : ''}>${icon(x.kind === 'lesson' ? 'book' : 'doc')}<span>${esc(label(x))}<small>${small(x)}</small></span></button>`).join('')}`).join('')}<button type="button" class="ln wp" data-put>${icon('shelf')}放進別的工作區</button>`
      : `<div class="nil">${icon('shelf')}<h3>這份還沒放進工作區</h3><p>放進去之後，這裡會列出同一個工作區的其他檔案，點一下就換過去。</p><button type="button" class="ln wp" data-put>放進工作區</button></div>`;
  }

  /* ---------- opening ---------- */
  /** `id`: the workspace it was picked from. */
  async function open(x, e, id = at) {
    if (x.kind === 'lesson') { const id = x.sha.slice(7); return o.choose({ sha: x.sha, lesson: { id, kind: o.last(id) } }, e); }
    const known = await files.find(x.sha), path = x.path || known?.path || (o.host && x.away && (await api('place', { path: x.away }).catch(() => ({}))).path) || '', t = { sha: x.sha, name: x.name, path, handle: known?.handle, gone: id && id !== LOOSE ? () => out(x, id) : undefined };
    if (!(o.host && path) && !t.handle) return o.toast(x.away ? `這台電腦上找不到「${label(x)}」。把檔案放進雲端硬碟，兩台就都打得開；或者在這裡選一次檔案。` : `這裡找不到「${label(x)}」放在哪，請再選一次檔案。`, '選檔', o.pick);
    const before = o.doc(); await o.choose(t, e); const d = o.doc();
    if (d && d !== before && d.sha256 !== x.sha && (o.host ? d.path === path : d.handle === t.handle)) change({ op: 'seen', was: x.sha, ...itemOf(d) }); // the file has been written anew since
  }
  /** A file has been opened: its name or place may be another one now. */
  function opened() {
    const d = o.doc(), i = itemOf(d); if (i.kind !== 'lesson' && list.some(s => s.items.some(x => x.sha === i.sha && (x.name !== i.name || (i.path && x.path !== i.path) || x.pages !== i.pages)))) change({ op: 'seen', ...i }); else paintPane();
  }

  /* ---------- putting in and taking out ---------- */
  const put = (id, items) => { const fresh = items.filter(x => !get(id).items.some(y => y.sha === x.sha)); if (!fresh.length) return o.toast(`已經在「${get(id).name}」裡了。`); return change({ op: 'add', id, items }, `已放進「${get(id).name}」${items.length > 1 ? `，共 ${items.length} 份` : ''}`, () => change({ op: 'take', id, shas: fresh.map(x => x.sha) })).then(async r => { if (r && at) { await load(); paint(); } }); };
  const out = (x, id = at) => change({ op: 'take', id, shas: [x.sha] }, `已從「${get(id).name}」拿掉，檔案還在原處`, () => change({ op: 'add', id, items: [x] }));
  /** Files from the disk, several at once. Each is read once, to know it again later. */
  async function add(id, l) {
    const good = [], bad = []; let lost = 0;
    for (const [i, x] of l.entries()) {
      if (l.length > 1) o.toast(`讀取中…${i + 1} / ${l.length}`);
      try {
        let h = await x.handle; if (h?.kind !== 'file') h = null; const path = o.host ? await o.host.pathOf(x.file) : ''; if (!h && !path) throw new Error('no place');
        const d = await openFile(x.file, o.limits()), it = { ...itemOf(d), path }; d.close(); if (h) await files.keep(it.sha, it.name, it.pages, h, path, undefined, false); good.push(it);
      } catch (e) { console.warn(e); bad.push(x.file.name); if (e.message === 'no place') lost++; }
    }
    if (good.length) await put(id, good); if (bad.length) o.toast(`${bad.length === 1 ? `「${bad[0]}」` : `有 ${bad.length} 個檔案`}放不進來。${lost === bad.length ? '要先存在電腦裡，才記得住它放在哪。' : '可以放 PDF、PowerPoint，或 PNG、JPEG、WebP 圖片。'}`);
  }
  let asking = null; // held here: WebKit drops an input nobody holds while its file panel is still open, and the files with it
  async function pickInto(id) {
    if (!o.host && window.showOpenFilePicker) { let hs; try { hs = await showOpenFilePicker({ ...o.kinds, multiple: true }); } catch { return; } return add(id, await Promise.all(hs.map(async h => ({ file: await h.getFile(), handle: h })))); }
    const i = asking = Object.assign(document.createElement('input'), { type: 'file', multiple: true, accept: $('file').accept }); i.onchange = () => add(id, [...i.files].map(file => ({ file }))); i.click();
  }

  /* ---------- dragging ---------- */
  const target = e => { const t = e.target.closest?.('[data-ws]'); return t && (dragging?.shelf ? !below(dragging.shelf).includes(t.dataset.ws) && (get(dragging.shelf).up || '') !== t.dataset.ws : t.dataset.ws && dragging?.of !== t.dataset.ws) && t; };
  /** Held over the name of this list, it comes to the front, to drop the file on a workspace. */
  const lead = e => { if (e.target.closest?.('[data-h=wsp]')) o.tab(); };
  const light = t => { for (const x of document.querySelectorAll('[data-ws].to')) if (x !== t) x.classList.remove('to'); t?.classList.add('to'); };
  /** A file from outside is held over the page: true when a workspace would take it. */
  function over(e) { lead(e); const t = me.on && !page.hidden && target(e); light(t || null); return !!t; }
  function dropped(e) {
    const t = me.on && !page.hidden && target(e); light(null); if (!t) return false;
    const got = [...e.dataTransfer.items].filter(i => i.kind === 'file').map(i => ({ file: i.getAsFile(), handle: i.getAsFileSystemHandle?.().catch(() => null) })).filter(x => x.file); add(t.dataset.ws, got); return true;
  }
  $('empty').addEventListener('dragstart', e => {
    const s = e.target.closest?.('#shelf [data-ws][draggable]'), x = !s && e.target.closest?.('[draggable][data-it]'); if (!s && !x) return;
    dragging = s ? { shelf: s.dataset.ws } : { item: JSON.parse(x.dataset.it), of: x.dataset.of }; e.dataTransfer.setData(INNER, '1'); e.dataTransfer.effectAllowed = s ? 'move' : 'copy'; close();
  });
  $('empty').addEventListener('dragover', e => { if (!dragging) return; lead(e); const t = target(e); light(t || null); if (t) { e.preventDefault(); e.dataTransfer.dropEffect = dragging.shelf ? 'move' : 'copy'; } });
  $('empty').addEventListener('drop', e => {
    if (!dragging) return; e.preventDefault(); const t = target(e), { shelf, item } = dragging; dragging = null; light(null); if (!t) return;
    if (item) return put(t.dataset.ws, [item]); const s = get(shelf), was = s.up; folded.delete(t.dataset.ws); change({ op: 'move', id: shelf, up: t.dataset.ws }, t.dataset.ws ? `「${s.name}」移到「${get(t.dataset.ws).name}」裡了` : `「${s.name}」移到最上層了`, () => change({ op: 'move', id: shelf, up: was }));
  });
  addEventListener('dragend', () => { dragging = null; light(null); });

  /* ---------- names ---------- */
  async function named(value, i) {
    const n = naming; if (!n) return; naming = null; value = value.trim(); if (!value || (n.id && get(n.id)?.name === value)) return paint();
    if (n.id) { const was = get(n.id).name; return change({ op: 'name', id: n.id, name: value }, `改名為「${value}」`, () => change({ op: 'name', id: n.id, name: was })); }
    const r = await change({ op: 'new', name: value, up: n.up }); if (!r) return; if (n.item) return put(r.id, [n.item]); if (i) { show(r.id); me.created?.(); }
  }
  const keys = e => { if (e.target.id !== 'wsn' || e.isComposing || e.keyCode === 229) return; if (e.key === 'Enter') { e.preventDefault(); named(e.target.value, true); } if (e.key === 'Escape') { e.stopPropagation(); naming = null; paint(); } };
  col.onkeydown = keys; col.addEventListener('focusout', e => { if (e.target.id === 'wsn' && naming) named(e.target.value, false); });
  const name = (up, id) => { close(); if (up) folded.delete(up); naming = id ? { id } : { up: up || '' }; paint(); };
  /** The name of one file, changed where it stands. */
  function title(row) {
    const x = JSON.parse(row.dataset.it), b = row.querySelector('b'), i = Object.assign(document.createElement('input'), { value: label(x), maxLength: 300, className: 'tn', ariaLabel: '顯示的名稱' }); let over = false;
    const end = keep => { if (over) return; over = true; const v = i.value.trim(); if (!keep || v === label(x)) return paint(); change({ op: 'title', sha: x.sha, title: v === x.name ? '' : v }, '名稱改好了', () => change({ op: 'title', sha: x.sha, title: x.title || '' })); };
    row.draggable = false; row.querySelector('button').replaceWith(Object.assign(document.createElement('div'), { className: 'tw' })); row.firstElementChild.append(i); i.focus(); i.select();
    i.onblur = () => end(true); i.onkeydown = e => { if (e.isComposing || e.keyCode === 229) return; if (e.key === 'Enter') { e.preventDefault(); end(true); } if (e.key === 'Escape') { e.stopPropagation(); end(false); } };
  }

  /* ---------- the two menus ---------- */
  function close() { menu.hidden = true; from?.setAttribute('aria-expanded', 'false'); from = null; }
  function pop(b, html) { if (from === b && !menu.hidden) return close(); close(); from = b; menu.innerHTML = html; menu.hidden = false; b.setAttribute('aria-expanded', 'true'); const r = b.getBoundingClientRect(); menu.style.left = Math.max(6, Math.min(r.left, innerWidth - menu.offsetWidth - 6)) + 'px'; menu.style.top = (r.bottom + 4 + menu.offsetHeight > innerHeight - 6 ? Math.max(6, r.top - menu.offsetHeight - 4) : r.bottom + 4) + 'px'; (menu.querySelector('button,input'))?.focus(); }
  function where(b, item) {
    const l = flat(); menu.item = item;
    pop(b, `<p><b>放進工作區</b><small>${esc(label(item))}</small></p>${l.length ? `<div class="wl">${l.map(({ s, level }) => { const on = s.items.some(x => x.sha === item.sha); return `<button type="button" role="menuitemcheckbox" aria-checked="${on}" data-in="${s.id}" style="--l:${level}"><span class="sg">${on ? icon('check') : ''}</span><span>${esc(s.name)}</span></button>`; }).join('')}</div><hr>` : ''}<div class="nwf">${icon('plus')}<input id="wsq" maxlength="80" placeholder="新工作區" aria-label="新工作區的名稱" autocomplete="off" spellcheck="false"></div>`);
    if (!l.length) $('wsq').focus();
  }
  menu.onclick = async e => {
    const b = e.target.closest('button'); if (!b) return; const { in: id, m } = b.dataset, s = get(menu.shelf);
    if (id) { const x = menu.item, on = b.getAttribute('aria-checked') === 'true', back = from; close(); await (on ? out(x, id) : put(id, [x])); return back?.isConnected && back.focus({ preventScroll: true }); }
    if (m === 'sub') return name(s.id); if (m === 'name') return name('', s.id);
    if (m === 'drop') { close(); const gone = below(s.id).map(get), up = s.up; if (gone.some(g => g.id === at)) at = up || ''; await change({ op: 'drop', id: s.id }, `已刪除「${s.name}」${gone.length > 1 ? `和裡面的 ${gone.length - 1} 個工作區` : ''}，檔案都還在`, () => change({ op: 'back', shelves: gone })); if (at) show(at); }
  };
  menu.onkeydown = e => {
    if (e.isComposing || e.keyCode === 229) return; const l = [...menu.querySelectorAll('button,input')], i = l.indexOf(document.activeElement), d = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (d) { e.preventDefault(); l[(i + d + l.length) % l.length].focus(); }
    if (e.key === 'Escape') { e.stopPropagation(); const b = from; close(); b?.focus(); }
    if (e.key === 'Enter' && e.target.id === 'wsq') { e.preventDefault(); const v = e.target.value; if (!v.trim()) return; close(); naming = { up: '', item: menu.item }; named(v, false); }
  };
  /** Everything that asks where to put a file, wherever it stands. */
  function ask(b) {
    const row = b.closest('[data-it]'), d = o.doc(); if (row) return where(b, JSON.parse(row.dataset.it));
    if (d.kind !== 'lesson' && !d.path && !d.handle) return o.toast(d.kind === 'image' ? '這張圖是貼上的，先存成檔案再打開，才能放進工作區。' : '不知道這個檔案放在哪。用「選檔」或拖進來再開一次，就能放進工作區。'); where(b, itemOf(d));
  }

  function click(e) {
    const b = e.target.closest('button'); if (!b) return; const s = b.dataset, row = b.closest('[data-it]');
    if ('fold' in s) { const id = b.closest('[data-ws]').dataset.ws; if (!folded.delete(id)) folded.add(id); o.set('shelfShut', [...folded]); return paint(); }
    if ('part' in s) { const id = b.closest('[data-ws]').dataset.ws; if (!wide.delete(id)) wide.add(id); paint(); return view.querySelector(`[data-ws="${id}"] [data-part]`)?.focus({ preventScroll: true }); }
    if ('more' in s) { menu.shelf = b.closest('[data-ws]').dataset.ws; const deep = depth(menu.shelf) >= 4; return pop(b, `${deep ? '' : `<button type="button" role="menuitem" data-m="sub">${icon('plus')}在裡面加一個</button>`}<button type="button" role="menuitem" data-m="name">${icon('edit')}改名</button><hr><button type="button" role="menuitem" data-m="drop">${icon('del')}刪除工作區</button>`); }
    if ('rm' in s) return files.drop(s.rm).then(o.again); if ('rest' in s) { few += 12; return paint(); }
    if ('face' in s) { face = s.face; if (face === 'ideas') ideas.stale(); paint(); return view.querySelector('[data-face][aria-selected=true]')?.focus({ preventScroll: true }); } if (ideas.click(b, at && at !== LOOSE ? books() : [])) return; const c = b.closest('[data-c]'); if (c) return o.mark(c);
    if ('new' in s) return name(''); if ('add' in s) return pickInto(at); if ('at' in s) return show(s.at);
    if ('name' in s) return title(row); if ('out' in s) return out(JSON.parse(row.dataset.it), row.dataset.of); if (row) open(JSON.parse(row.dataset.it), e);
  }
  col.onclick = click; view.onclick = click; view.onchange = e => { if (e.target.matches('[data-sort]')) { sort = e.target.value; o.set('shelfSort', sort); paint(); } };
  pane.onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.go) { o.home(); return show(b.dataset.go); } if (b.dataset.it && b.getAttribute('aria-current') !== 'true') open(JSON.parse(b.dataset.it), e); };
  document.addEventListener('click', e => { const b = e.target.closest?.('[data-put]'); if (b) { e.stopPropagation(); ask(b); } }, true);
  me.pane = paintPane; return me;
}
