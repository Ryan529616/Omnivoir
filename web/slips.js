// Slips: notes made from photos, stuck on a page, beside it, or before or after it like a sheet of its own.
// A slip is set once, with text of 16 pixels, and then scaled together with its page. So its lines break at the same places at every zoom and in the PDF.
import { md } from './md.js';
import { esc, icon, fitTex, onLetters } from './render.js';
import { api, blobOf, toBase64 } from './api.js';
import { drawn, asData } from './slippdf.js';

export const PLACES = { side: '側邊', on: '這一頁上', before: '這一頁前面', after: '這一頁後面' };
const LAP = 10, TOP = 14, GAP = 12, MOST = 8, LONG = 2200, EDGE = 12; // LAP: how far a slip beside a page lies over it; LONG: a photo is kept with at most this many pixels on its long side
const part = v => Math.max(0, Math.min(1, v));

/** How a slip is set for a page of w × h: its own width, and the size of one of its pixels on the page. One that lies on its page has smaller letters. */
export function fit(s, w, h) { const wide = w > h, k = w * (wide ? 0.022 : 0.0175) * (s.place === 'on' ? 0.78 : 1) / 16; return { k, W: Math.round(s.place === 'side' ? (wide ? 270 : 330) : (s.place === 'on' ? s.w * w : w) / k) }; }
/** One that would be longer than its page gets smaller, down to a half. */
export const within = (s, k, H, h) => (s.place === 'on' ? k * Math.max(0.5, Math.min(1, 0.96 * h / (H * k))) : k);
/** Where the slips of one page go. b: the page, {x, y, w, h}, `left` when they stand to the left of it; all: [{s, W, H, u}], u the size of one of their pixels. @returns {{x:number, y:number}[]} */
function spots(all, b) {
  let side = b.y, up = b.y, low = b.y + b.h; for (const a of all) if (a.s.place === 'before') up -= (a.H + GAP) * a.u; else if (a.s.place === 'side' && side === b.y) side += TOP * a.u;
  return all.map(({ s, W, u, H }) => {
    const step = (H + GAP) * u; if (s.place === 'side') { side += step; return { x: b.left ? b.x - (W - LAP) * u : b.x + b.w - LAP * u, y: side - step }; } if (s.place === 'before') { up += step; return { x: b.x, y: up - step }; } if (s.place === 'after') { low += step; return { x: b.x, y: low - step + GAP * u }; }
    return { x: b.x + Math.max(0, Math.min(b.w - W * u, s.x * b.w)), y: b.y + Math.max(0, Math.min(b.h - H * u, s.y * b.h)) };
  });
}
/** A photo, or the part of it that matters. The address of the picture is filled in later. */
export function shot(s, b) {
  const p = s.photos[b.photo], [l, t, r, d] = b.box || [0, 0, 1, 1], n = x => +(x * 100).toFixed(3); if (!p) return '';
  return `<div class="shot" style="aspect-ratio:${((r - l) * p.w / ((d - t) * p.h)).toFixed(4)}"><img data-photo="${esc(p.id)}" alt="${esc(b.md || '照片')}" draggable="false" style="width:${n(1 / (r - l))}%;left:${n(-l / (r - l))}%;top:${n(-t / (d - t))}%"></div>`;
}
const words = t => md(t, () => '');
/** What stands on a slip. */
export function body(s) {
  const pic = b => `<figure>${shot(s, b)}${b.md ? `<figcaption>${words(b.md)}</figcaption>` : ''}</figure>`, text = b => (b.t === 'more' ? `<div class="more"><b>AI 補充</b>${words(b.md)}</div>` : `<div>${words(b.md)}</div>`);
  const pics = s.blocks.filter(b => b.t === 'pic'), rest = s.blocks.filter(b => b.t !== 'pic'), two = ['before', 'after'].includes(s.place) && pics.length && rest.length; // a wide one has its pictures in a column of their own
  const doubt = s.unsure?.length ? `<div class="doubt"><b>請對照原照片</b><ul>${s.unsure.map(u => `<li>${words(u)}</li>`).join('')}</ul></div>` : '', head = s.title ? `<h4>${words(s.title).replace(/^<p>|<\/p>$/g, '')}</h4>` : '';
  return two ? `<div class="cols"><div>${head}${rest.map(text).join('')}${doubt}</div><div>${pics.map(pic).join('')}</div></div>` : head + s.blocks.map(b => (b.t === 'pic' ? pic(b) : text(b))).join('') + doubt;
}
/** What it says, for the list and for questions about the file. */
export const said = s => [s.title, ...s.blocks.map(b => b.md)].filter(Boolean).join('\n');
export const nameOf = s => s.title || s.blocks.find(b => b.t !== 'pic')?.md.replace(/[*$#]/g, '').slice(0, 60) || '照片';

/** A photo as the page keeps it: upright, JPEG, not larger than needed. */
export async function photoOf(file) {
  const read = f => createImageBitmap(f).catch(() => new Promise((ok, no) => { const i = new Image(), u = URL.createObjectURL(f); i.onload = () => createImageBitmap(i).then(ok, no).finally(() => URL.revokeObjectURL(u)); i.onerror = () => { URL.revokeObjectURL(u); no(new Error('photo')); }; i.src = u; }));
  let bm; try { bm = await read(file); } catch {
    if (file.size > 14e6) throw new Error('打不開這張照片。'); const { data } = await api('photo/jpeg', { data: await toBase64(file) }); bm = await read(new Blob([Uint8Array.from(atob(data), c => c.charCodeAt(0))], { type: 'image/jpeg' }));
  }
  const k = Math.min(1, LONG / Math.max(bm.width, bm.height)), cv = document.createElement('canvas'); cv.width = Math.round(bm.width * k); cv.height = Math.round(bm.height * k);
  const g = cv.getContext('2d'); g.imageSmoothingQuality = 'high'; g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(bm, 0, 0, cv.width, cv.height); bm.close();
  const blob = await new Promise(ok => cv.toBlob(ok, 'image/jpeg', 0.86)); return { blob, w: cv.width, h: cv.height };
}

/** Where on a page a slip hides least: {x, y} as parts of the page. `w` and `h` are the size of the slip in the same way. */
export async function emptiest(picture, w, h) {
  const bm = await createImageBitmap(picture), X = 60, Y = Math.max(20, Math.round(X * bm.height / bm.width)), m = 6, cv = document.createElement('canvas'); cv.width = X * m; cv.height = Y * m;
  const g = cv.getContext('2d', { willReadFrequently: true }); g.drawImage(bm, 0, 0, cv.width, cv.height); bm.close(); const { data } = g.getImageData(0, 0, cv.width, cv.height), tone = i => (data[i] >> 4) * 256 + (data[i + 1] >> 4) * 16 + (data[i + 2] >> 4), count = new Map();
  for (let i = 0; i < data.length; i += 4) { const t = tone(i); count.set(t, (count.get(t) || 0) + 1); } const paper = [...count].sort((a, b) => b[1] - a[1])[0][0], base = [paper >> 8, (paper >> 4) & 15, paper & 15];
  const sum = Array.from({ length: Y + 1 }, () => new Float64Array(X + 1)); // ink above and to the left of each corner
  for (let y = 0; y < Y; y++) for (let x = 0; x < X; x++) { let ink = 0; for (let b = 0; b < m; b++) for (let a = 0; a < m; a++) { const i = ((y * m + b) * X * m + x * m + a) * 4; if (Math.abs((data[i] >> 4) - base[0]) + Math.abs((data[i + 1] >> 4) - base[1]) + Math.abs((data[i + 2] >> 4) - base[2]) > 3) ink++; } sum[y + 1][x + 1] = sum[y][x + 1] + sum[y + 1][x] - sum[y][x] + Math.min(1, ink / 4); }
  const cw = Math.min(X - 2, Math.ceil(w * X)), ch = Math.min(Y - 2, Math.ceil(h * Y)); let best = null;
  for (let y = 1; y + ch < Y; y++) for (let x = 1; x + cw < X; x++) { const ink = sum[y + ch][x + cw] - sum[y][x + cw] - sum[y + ch][x] + sum[y][x], cost = ink + (X - x - cw) * 0.02 + Math.abs(y + ch / 2 - Y * 0.6) * 0.01; if (!best || cost < best.cost) best = { cost, x: x / X, y: y / Y }; }
  return best ? { x: best.x, y: best.y } : { x: part(1 - w - 0.02), y: 0.02 };
}

/**
 * @param {{host:HTMLElement, vp:HTMLElement, dlg:HTMLDialogElement, menu:HTMLElement, view:()=>object, now:()=>{doc:object, rec:object}, info:(d:object)=>object, uid:()=>string, mode:()=>string, model:()=>string, sends:()=>string,
 *   toast:Function, did:(text:string, undo:()=>void)=>void, changed:()=>void}} o
 */
export function setupSlips(o) {
  const { host, vp, dlg, menu, now, toast, did } = o, els = new Map(), photos = new Map(), busy = new Map(), roam = new Set(); // busy: slip → {ctl} while a model writes it, {err} when that failed; roam: those that look for an empty place on their page by themselves
  let index = null, key = '';
  const probe = document.createElement('div'); probe.className = 'slipm'; document.body.append(probe);
  const list = () => now().rec?.slips || [], find = id => list().find(s => s.id === id);
  const on = n => { if (!index) { index = new Map(); if (now().doc?.kind === 'pdf') for (const s of list()) index.set(s.page, [...index.get(s.page) || [], s]); } return index.get(n); };

  /* ---------- one slip as an element ---------- */
  function status(s) {
    const b = busy.get(s.id); if (!b) return '';
    return b.err ? `<div class="st bad" role="alert"><span>${esc(b.err)}</span><button type="button" data-sl="again">再試一次</button><button type="button" data-sl="leave">只放照片</button></div>` : `<div class="st" role="status"><i class="spin"></i><span>正在看照片，整理成筆記…</span><button type="button" data-sl="stop">停止</button></div>`;
  }
  function build(s) {
    const e = document.createElement('article'); e.className = 'slip'; e.dataset.id = s.id; e.dataset.place = s.place; e.tabIndex = 0; e.setAttribute('aria-label', `便利貼：${nameOf(s)}`); e.innerHTML = status(s) + body(s); fill(e); return e;
  }
  /** The pictures come with the token of this page, so not by an address in the HTML. */
  function photo(id) { const sha = now().doc.sha256; if (!photos.has(id)) photos.set(id, blobOf(`photo/${sha}/${id}`).then(b => URL.createObjectURL(b))); return photos.get(id); }
  function fill(e) { for (const i of e.querySelectorAll('img[data-photo]')) photo(i.dataset.photo).then(u => { i.src = u; }, () => { const e = i.closest('.shot'); if (e) { e.classList.add('gone'); e.dataset.none = '找不到這張照片'; } }); }
  function height(s, W) {
    let e = els.get(s.id); if (!e) els.set(s.id, e = { el: build(s), W: 0, h: 0 });
    if (e.W !== W) { e.el.style.width = W + 'px'; if (!e.el.parentNode) probe.append(e.el); fitTex(e.el, 0.4); e.W = W; e.h = e.el.offsetHeight; } return e.h;
  }
  const forget = id => { els.get(id)?.el.remove(); els.delete(id); index = null; };
  /** Something changed on one slip, or on all: they are set again and the pages make room. */
  function fresh(id) { hide(); if (id) forget(id); else { for (const k of [...els.keys()]) forget(k); index = null; } o.view().relay(); o.changed(); }

  /* ---------- what the page view asks for ---------- */
  function around(n, w, h) {
    const l = on(n); if (!l) return; const r = { side: 0, t: 0, b: 0, low: 0 }; let y = TOP, k = 0;
    for (const s of l) { if (s.place === 'on') continue; const f = fit(s, w, h), H = height(s, f.W) + GAP; k = f.k; if (s.place === 'side') { r.side = (f.W - LAP) * k; y += H; } else if (s.place === 'before') r.t += H * k; else r.b += H * k; }
    if (r.side) r.low = Math.max(0, (y - GAP) * k - h); return r;
  }
  function placed(n, b) {
    const l = on(n); if (!l) return; const w = b.w / b.s, h = b.h / b.s, all = l.map(s => { const f = fit(s, w, h), H = height(s, f.W); return { s, W: f.W, u: within(s, f.k, H, h) * b.s, H }; }), at = spots(all, b);
    for (const [i, { s, W, u, H }] of all.entries()) {
      const { x, y } = at[i], e = els.get(s.id); e.at = { x, y, w: W * u, h: H * u, u, b }; e.el.style.transform = `translate(${x}px,${y}px) scale(${u})`; if (e.el.parentNode !== host) host.append(e.el);
    }
    if (shown && on(n)?.some(s => s.id === shown)) lay();
  }
  function gone(n) { for (const s of on(n) || []) { const e = els.get(s.id); if (e) { if (shown === s.id) hide(); probe.append(e.el); e.at = null; } } }
  function begin(d) {
    const k = d.sha256; hide(); for (const i of [...els.keys()]) forget(i); index = null; if (k === key) return;
    key = k; for (const p of photos.values()) p.then(u => URL.revokeObjectURL(u), () => { }); photos.clear();
  }
  // Fonts of formulas arrive after the first look at a page
  onLetters(() => { let other = false; for (const e of els.values()) if (e.W) { fitTex(e.el, 0.4); const h = e.el.offsetHeight; if (h !== e.h) { e.h = h; other = true; } } if (other) o.view().relay(); });

  /* ---------- the buttons over a slip ---------- */
  const bar = document.createElement('div'); bar.className = 'sbar'; bar.hidden = true; host.append(bar); let shown = '', away = 0;
  const hide = () => { clearTimeout(away); shown = ''; bar.hidden = true; menu.hidden = true; };
  function lay() { const e = els.get(shown); if (!e?.at) return hide(); const { x, y, w, h } = e.at; bar.style.left = Math.max(vp.scrollLeft + 6, Math.min(x + w - bar.offsetWidth - 6, vp.scrollLeft + vp.clientWidth - bar.offsetWidth - 6)) + 'px'; bar.style.top = Math.max(vp.scrollTop + 6, Math.min(y + h - 20, Math.max(y - 20, vp.scrollTop + 8))) + 'px'; }
  function show(id) {
    clearTimeout(away); if (shown === id) return; const s = find(id); if (!s || held) return; menu.hidden = true; shown = id; const b = (k, i, t) => `<button type="button" class="sq" data-sl="${k}" title="${t}" aria-label="${t}">${icon(i)}</button>`;
    bar.innerHTML = b('edit', 'edit', '改內容') + b('place', s.place + '1', '換位置') + b('photo', 'photo', '看原照片') + b('del', 'del', '刪掉'); bar.hidden = false; lay();
  }
  const leave = () => { clearTimeout(away); away = setTimeout(() => { if (menu.hidden && !bar.contains(document.activeElement)) hide(); }, 260); };
  host.addEventListener('pointerover', e => { const el = e.target.closest('.slip'); if (el) show(el.dataset.id); else if (e.target.closest('.sbar')) clearTimeout(away); });
  host.addEventListener('pointerout', e => { if (!e.relatedTarget?.closest?.('.slip,.sbar')) leave(); });
  host.addEventListener('focusin', e => { const el = e.target.closest('.slip'); if (el && el.matches(':focus-visible')) show(el.dataset.id); }); host.addEventListener('focusout', leave);
  vp.addEventListener('scroll', () => { if (shown) lay(); }, { passive: true });
  host.addEventListener('click', e => {
    const k = e.target.closest('[data-sl]')?.dataset.sl; if (!k) return; e.stopPropagation(); const id = e.target.closest('.slip')?.dataset.id || shown, s = find(id); if (!s) return hide();
    if (k === 'stop') busy.get(id)?.ctl?.abort(); else if (k === 'leave') { busy.delete(id); fresh(id); } else if (k === 'again') write(id, busy.get(id)?.wish); else if (k === 'edit') edit(s); else if (k === 'photo') look(s); else if (k === 'del') remove(s); else if (k === 'place') places(s, e.target.closest('button'));
  });
  function places(s, at) {
    if (!menu.hidden) return void (menu.hidden = true); menu.innerHTML = Object.entries(PLACES).map(([k, t]) => `<button type="button" role="menuitemradio" aria-checked="${k === s.place}" data-to="${k}">${icon(k + '1')}<span>${t}</span></button>`).join(''); menu.hidden = false;
    const r = at.getBoundingClientRect(); menu.style.left = Math.max(6, Math.min(innerWidth - menu.offsetWidth - 6, r.left - 6)) + 'px'; menu.style.top = Math.min(innerHeight - menu.offsetHeight - 6, r.bottom + 6) + 'px'; menu.querySelector('[aria-checked=true]').focus();
    menu.onclick = e => { const to = e.target.closest('[data-to]')?.dataset.to; if (!to) return; menu.hidden = true; if (to !== s.place) move(s, to); };
  }
  menu.onkeydown = e => { const l = [...menu.children], i = l.indexOf(document.activeElement), d = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (d) { e.preventDefault(); l[(i + d + l.length) % l.length].focus(); } if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); menu.hidden = true; } };
  addEventListener('pointerdown', e => { if (!menu.hidden && !menu.contains(e.target) && !bar.contains(e.target)) menu.hidden = true; });

  /* ---------- changing one ---------- */
  /** Only what was changed goes to the server, which may know more about the rest, from another computer. */
  const save = (d, id, patch) => api('slip', { doc: o.info(d), slip: { id, ...patch } }).catch(e => toast('便利貼沒有存下來：' + e.message));
  /** Puts a slip in the place of the one with the same id, also when its file is no longer the open one. */
  function put(d, r, s) { for (const l of new Set([r.slips, now().doc?.sha256 === d.sha256 && now().rec.slips])) { const i = l ? l.findIndex(x => x.id === s.id) : -1; if (i >= 0) l[i] = s; } if (now().doc?.sha256 === d.sha256) fresh(s.id); }
  function change(s, patch, text) {
    const { doc: d, rec: r } = now(), old = Object.fromEntries([...Object.keys(patch), ...('place' in patch ? ['x', 'y', 'w'] : [])].map(k => [k, s[k]])), set = p => { const was = (now().doc?.sha256 === d.sha256 ? now().rec : r).slips.find(x => x.id === s.id); if (was) { put(d, r, { ...was, ...p }); save(d, s.id, p); } };
    set(patch); did(text, () => set(old), d.sha256);
  }
  async function spotFor(d, s) { const pg = await d.page(s.page); let w, h, W; forget(s.id); els.set(s.id, { el: build({ ...s, place: 'on' }), W: 0, h: 0 });
    for (w of [0.37, 0.46, 0.56]) { const t = { ...s, place: 'on', w }, f = fit(t, pg.w, pg.h), H = height(t, f.W), k = within(t, f.k, H, pg.h); h = H * k / pg.h; W = f.W * k / pg.w; if (h < 0.8) break; } // a long one is made wider first
    forget(s.id); return { ...await emptiest((await pg.picture()).blob, W, h), w }; }
  async function move(s, to) { const { doc: d } = now(), at = to === 'on' ? await spotFor(d, s).catch(() => ({ x: 0.6, y: 0.5, w: 0.37 })) : {}; if (now().doc === d && find(s.id)) { change(find(s.id), { place: to, ...at }, '換好位置了。'); seen(s.id); } }
  function remove(s) {
    const { doc: d, rec: r } = now(), i = r.slips.findIndex(x => x.id === s.id); busy.get(s.id)?.ctl?.abort(); busy.delete(s.id); r.slips = r.slips.filter(x => x.id !== s.id); fresh(s.id);
    const off = api('delete', { kind: 'slip', sha: d.sha256, id: s.id }).catch(e => { if (e.code !== 'gone') toast(e.message); });
    did('已刪掉這張便利貼。', async () => { await off; let back; try { ({ item: back } = await api('restore', { sha: d.sha256, id: s.id })); } catch (e) { return toast(e.message); } if (r.slips.some(x => x.id === s.id)) put(d, r, back); else r.slips.splice(i, 0, back); if (now().doc?.sha256 === d.sha256) { if (now().rec !== r && !find(s.id)) now().rec.slips.push(back); fresh(s.id); } }, d.sha256);
  }

  /* moving and widening one that lies on its page */
  let held = null; const near = (e, el) => el.getBoundingClientRect().right - e.clientX < EDGE;
  host.addEventListener('pointermove', e => {
    if (!held) { const el = e.target.closest('.slip[data-place=on]'); if (el) el.classList.toggle('edge', near(e, el)); return; }
    const { s, at, k } = held, dx = e.clientX - held.x, dy = e.clientY - held.y; if (!held.on && Math.hypot(dx, dy) < 4) return; if (!held.on) { held.on = true; hide(); held.el.classList.add('held'); }
    if (k === 'wide') s.w = Math.max(0.12, Math.min(1 - at.x0, held.w + dx / at.b.w)); else { s.x = Math.max(0, Math.min(1 - at.w / at.b.w, at.x0 + dx / at.b.w)); s.y = Math.max(0, Math.min(1 - Math.min(1, at.h / at.b.h), at.y0 + dy / at.b.h)); } placed(s.page, at.b);
  });
  host.addEventListener('pointerdown', e => {
    const el = e.target.closest('.slip[data-place=on]'); if (!el || e.button || e.target.closest('button,a')) return; const s = find(el.dataset.id), at = els.get(s.id)?.at; if (!at) return; e.preventDefault(); el.focus({ preventScroll: true }); host.setPointerCapture(e.pointerId);
    held = { s, el, old: { ...s }, k: near(e, el) ? 'wide' : 'move', x: e.clientX, y: e.clientY, w: s.w, at: { ...at, x0: (at.x - at.b.x) / at.b.w, y0: (at.y - at.b.y) / at.b.h } };
  });
  const drop = ok => { const h = held; held = null; if (!h) return; h.el.classList.remove('held'); if (!h.on) return; const { x, y, w } = h.s; Object.assign(h.s, h.old); if (ok) { roam.delete(h.s.id); change(h.s, { x, y, w }, ''); } else fresh(h.s.id); };
  host.addEventListener('pointerup', () => drop(true)); host.addEventListener('pointercancel', () => drop(false));

  /* ---------- written by a model ---------- */
  async function write(id, wish = '') {
    const { doc: d, rec: r } = now(), s = find(id), ctl = new AbortController(), mode = o.mode(), model = o.model(); if (!s || busy.get(id)?.ctl) return; busy.set(id, { ctl }); fresh(id); const stop = () => { if (ctl.signal.aborted) throw Object.assign(new Error(), { code: 'cancelled' }); };
    try {
      const text = async n => { if (n < 1 || n > d.pages) return ''; const t = await (await d.page(n)).text(); return t.has ? t.items.map(i => i.s + (i.eol ? '\n' : '')).join('') : ''; }, shot = await (await d.page(s.page)).picture(), [a, b, c] = await Promise.all([text(s.page), text(s.page - 1), text(s.page + 1)]); stop();
      const near = [[s.page - 1, b], [s.page + 1, c]].filter(([, t]) => t.trim()).map(([n, t]) => `【p. ${n}】\n${t.slice(0, 2500)}`).join('\n\n');
      const { slip } = await api('slip/write', { doc: o.info(d), id, view: await toBase64(shot.blob), pageText: a, near, wish, model, mode }, ctl.signal); busy.delete(id);
      if (roam.delete(id) && slip.place === 'on' && now().doc === d) { const spot = await spotFor(d, slip).catch(() => ({})); Object.assign(slip, spot); save(d, id, spot); }
      put(d, r, slip); if (now().doc?.sha256 !== d.sha256) toast(`「${d.name}」的便利貼整理好了。`);
    } catch (e) { if (e.code === 'cancelled') busy.delete(id); else { if (!e.code) console.warn(e); busy.set(id, { err: e.code ? e.message : '這一頁讀不出來，筆記沒有整理。', wish }); } if (now().doc?.sha256 === d.sha256) fresh(id); }
    o.ended?.();
  }

  /* ---------- windows ---------- */
  const open = html => { hide(); dlg.className = 'sm'; dlg.innerHTML = html; dlg.showModal(); };
  const head = t => `<h2>${t}<button type="button" class="sq" data-w="no" aria-label="關閉">${icon('close')}</button></h2>`;
  const where = (n, place) => `<fieldset class="spot"><legend>貼在哪裡</legend><label class="pgno">頁碼<input name="page" inputmode="numeric" value="${n}"></label><div class="four">${Object.entries(PLACES).map(([k, t]) => `<label><input type="radio" name="place" value="${k}"${k === place ? ' checked' : ''}><span>${icon(k + '1')}${t}</span></label>`).join('')}</div></fieldset>`;
  const chosen = d => ({ page: Math.max(1, Math.min(d.pages, parseInt(dlg.querySelector('[name=page]').value, 10) || 1)), place: dlg.querySelector('[name=place]:checked').value });
  const closing = (urls, fn) => { dlg.onclose = () => { dlg.onclose = dlg.onclick = dlg.oninput = dlg.onpaste = dlg.ondragover = dlg.ondrop = null; dlg.innerHTML = ''; for (const u of urls) URL.revokeObjectURL(u); fn?.(); }; };

  /** Photos in, a new slip out. */
  function add(files = []) {
    const { doc: d, rec: r } = now(); if (d?.kind !== 'pdf') return toast('照片只能補進 PDF 講義。'); if (dlg.open) return; const got = [], urls = []; let pending = 0;
    open(`${head('把照片補進講義')}<div class="bd addp"><div class="drop1"></div><input type="file" accept="image/*,.heic,.heif" multiple hidden>
      ${where(o.view().page, 'side')}<label class="wish">要特別交代什麼（可以不填）<textarea name="wish" rows="2" maxlength="600" placeholder="例如：只整理右半邊，推導寫細一點"></textarea></label></div>
      <div class="ft"><span class="sp">${esc(o.sends())}</span><button type="button" class="ln" data-w="only" disabled>只放照片</button><button type="button" class="pri" data-w="write" disabled>整理成筆記</button></div>`);
    const q = s => dlg.querySelector(s), input = q('[type=file]'), box = q('.drop1');
    function paint(err = '') {
      box.innerHTML = `${got.map((p, i) => `<div class="th"><img src="${p.url}" alt="${esc(`照片 ${i + 1}`)}"><button type="button" class="sq" data-off="${i}" aria-label="拿掉這張" title="拿掉這張">${icon('close')}</button></div>`).join('')}${pending ? '<div class="th wait"><i class="spin"></i></div>' : ''}${got.length + pending < MOST ? `<button type="button" class="pickp" data-w="pick">${icon('photo')}<span>${got.length || pending ? '再加一張' : '<b>選照片</b>也可以拖進來，或按 Ctrl V 貼上'}</span></button>` : ''}${err ? `<p class="fg" role="alert">${esc(err)}</p>` : ''}`; box.classList.toggle('none', !got.length && !pending);
      for (const b of dlg.querySelectorAll('[data-w=only],[data-w=write]')) b.disabled = !got.length || pending > 0;
    }
    async function take(l) {
      l = [...l].filter(f => /^image\//.test(f.type) || /\.(hei[cf]|jpe?g|png|webp)$/i.test(f.name)); if (!l.length) return paint('只能加照片。'); const over = got.length + pending + l.length > MOST; l = l.slice(0, MOST - got.length - pending); pending += l.length; paint(); let err = over ? `一次最多 ${MOST} 張照片。` : '';
      for (const f of l) { try { const p = await photoOf(f); if (!dlg.open || !box.isConnected) return; urls.push(p.url = URL.createObjectURL(p.blob)); got.push(p); } catch (e) { err = e.code || !/^photo$/.test(e.message) ? e.message : '打不開這張照片。'; } pending--; if (box.isConnected) paint(err); }
    }
    closing(urls); paint(); if (files.length) take(files); else q('.pickp').focus();
    input.onchange = () => { take(input.files); input.value = ''; };
    dlg.onpaste = e => { const l = [...e.clipboardData?.files || []]; if (l.length) { e.preventDefault(); take(l); } };
    dlg.ondragover = e => { e.preventDefault(); }; dlg.ondrop = e => { e.preventDefault(); e.stopPropagation(); o.dropped?.(); if (e.dataTransfer.files.length) take(e.dataTransfer.files); };
    dlg.onclick = async e => {
      const off = e.target.closest('[data-off]')?.dataset.off, w = e.target.closest('[data-w]')?.dataset.w; if (off) { got.splice(+off, 1); return paint(); } if (w === 'no') return dlg.close(); if (w === 'pick') return input.click(); if (!w) return;
      const at = chosen(d), wish = q('[name=wish]').value.trim(), id = o.uid(); for (const b of dlg.querySelectorAll('.ft button')) b.disabled = true; q('.ft .sp').textContent = '存起來…';
      try {
        const spot = at.place === 'on' ? { w: 0.37, x: 0.6, y: 0.5 } : {}, { slip } = await api('slip', { doc: o.info(d), slip: { id, ...at, ...spot }, photos: await Promise.all(got.map(async p => ({ data: await toBase64(p.blob), w: p.w, h: p.h }))) }); dlg.close();
        (r.slips ??= []).push(slip); if (now().doc !== d) return; if (at.place === 'on') { roam.add(id); const spot = await spotFor(d, slip).catch(() => ({})); Object.assign(slip, spot); save(d, id, spot); if (w === 'only') roam.delete(id); } fresh(id); seen(id); if (w === 'write') write(id, wish);
      } catch (x) { if (dlg.open && box.isConnected) { q('.ft .sp').textContent = ''; paint(x.code ? x.message : '沒有加進去，請再試一次。'); } if (!x.code) console.warn(x); }
    };
  }

  /** Changing what stands on a slip by hand, or letting the model write it anew. */
  function edit(s) {
    const { doc: d } = now(), l = s.blocks.map(b => ({ ...b })), NAME = { text: '筆記', more: 'AI 補充' }; let doubt = [...s.unsure || []];
    open(`${head('改便利貼')}<div class="bd edits"><label>標題<input name="title" maxlength="80" value="${esc(s.title)}"></label><div class="bl"></div><div class="un"></div>${where(s.page, s.place)}
      <details class="redo"><summary>讓 AI 重新整理</summary><p>會看原來的照片再寫一次，換掉現在的內容。${esc(o.sends())}</p><textarea name="wish" rows="2" maxlength="600" aria-label="要特別交代什麼" placeholder="例如：公式的推導再寫細一點">${esc(s.wish || '')}</textarea><button type="button" class="ln" data-w="redo">重新整理</button></details></div>
      <div class="ft"><span class="sp"></span><button type="button" class="ln" data-w="no">取消</button><button type="button" class="pri" data-w="ok">存起來</button></div>`); closing([]);
    const q = x => dlg.querySelector(x);
    function paint() {
      q('.bl').innerHTML = l.map((b, i) => `<div class="eb${b.t === 'more' ? ' more' : ''}" data-i="${i}"><div class="eh"><span>${b.t === 'pic' ? '圖' : NAME[b.t]}</span>${b.t === 'pic' && b.box ? '<button type="button" class="ln" data-e="whole">改用整張照片</button>' : ''}<button type="button" class="sq" data-e="up" aria-label="往上移" title="往上移"${i ? '' : ' disabled'}>${icon('up')}</button><button type="button" class="sq" data-e="off" aria-label="拿掉這一段" title="拿掉這一段">${icon('del')}</button></div>${b.t === 'pic' ? `<div class="ep">${shot(s, b)}<input data-md maxlength="400" value="${esc(b.md)}" placeholder="圖說（可以不填）" aria-label="圖說"></div>` : `<textarea data-md maxlength="6000" rows="2">${esc(b.md)}</textarea>`}</div>`).join('') + '<button type="button" class="ln" data-e="add">加一段</button>';
      q('.un').innerHTML = doubt.length ? `<p>AI 不確定的地方，對過照片就可以拿掉：</p><ul>${doubt.map((u, i) => `<li><span>${words(u)}</span><button type="button" class="ln" data-u="${i}">對過了</button></li>`).join('')}</ul>` : ''; fill(dlg);
    }
    paint(); dlg.oninput = e => { const i = e.target.closest('[data-i]')?.dataset.i; if (i && e.target.matches('[data-md]')) l[i].md = e.target.value; };
    dlg.onclick = e => {
      const u = e.target.closest('[data-u]')?.dataset.u, k = e.target.closest('[data-e]')?.dataset.e, i = +(e.target.closest('[data-i]')?.dataset.i ?? -1), w = e.target.closest('[data-w]')?.dataset.w; if (u) { doubt.splice(+u, 1); return paint(); }
      if (k) { if (k === 'add') l.push({ t: 'text', md: '' }); else if (k === 'off') l.splice(i, 1); else if (k === 'up') l.splice(i - 1, 0, ...l.splice(i, 1)); else delete l[i].box; paint(); if (k === 'add') q('.bl [data-i]:nth-last-child(2) textarea').focus(); return; }
      if (w === 'no') return dlg.close(); if (w === 'redo') { const wish = q('[name=wish]').value.trim(); dlg.close(); return void write(s.id, wish); } if (w !== 'ok') return;
      const at = chosen(d), title = q('[name=title]').value.trim(), blocks = l.map(b => ({ ...b, md: b.md.trim() })).filter(b => b.t === 'pic' || b.md); if (!blocks.length && !title) { q('.ft .sp').innerHTML = '<span class="fg" role="alert">至少留一段。不要這張的話，用便利貼上的「刪掉」。</span>'; return; }
      dlg.close(); if (!find(s.id)) return; const moved = at.page !== s.page || at.place !== s.place, go = spot => { change(find(s.id), Object.fromEntries(Object.entries({ title, blocks, unsure: doubt, ...at, ...spot }).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(s[k] ?? (k === 'unsure' ? [] : undefined)))), '便利貼改好了。'); if (moved) seen(s.id); };
      if (at.place === 'on' && moved) spotFor(d, { ...s, ...at, title, blocks }).catch(() => ({ x: 0.6, y: 0.5, w: 0.37 })).then(spot => { if (now().doc === d && find(s.id)) go(spot); }); else go({});
    };
  }
  /** The photos as they were taken. */
  function look(s) { open(`${head(s.photos.length > 1 ? `原照片，共 ${s.photos.length} 張` : '原照片')}<div class="bd phs">${s.photos.map((p, i) => `<img data-photo="${esc(p.id)}" width="${p.w}" height="${p.h}" alt="${esc(`照片 ${i + 1}`)}">`).join('')}</div>`); dlg.className = ''; closing([]); fill(dlg); dlg.onclick = e => { if (e.target.closest('[data-w]')) dlg.close(); }; }

  /** All slips of the open file as pictures with their places, for the PDF. size(n): how large page n is. */
  async function pictures(size) {
    const { doc: d, rec: r } = now(), out = [];
    for (const n of [...new Set(r.slips.map(s => s.page))].sort((a, b) => a - b)) {
      const { w, h } = await size(n), all = [];
      for (const s of r.slips.filter(x => x.page === n && x.page <= d.pages)) {
        const f = fit(s, w, h), e = document.createElement('article'), hold = document.createElement('div'); e.className = 'slip'; e.dataset.place = s.place; e.style.width = f.W + 'px'; e.innerHTML = body(s); hold.append(e); probe.append(hold);
        try {
          await Promise.all([...e.querySelectorAll('img[data-photo]')].map(async i => { try { i.src = await asData(await blobOf(`photo/${d.sha256}/${i.dataset.photo}`)); await i.decode(); } catch { const x = i.closest('.shot'); x.classList.add('gone'); x.dataset.none = '找不到這張照片'; i.remove(); } })); await document.fonts.ready; fitTex(e, 0.4);
          const H = e.offsetHeight, u = within(s, f.k, H, h); all.push({ s, W: f.W, H, u, ...await drawn(e, f.W, H, u * 3.2) });
        } finally { hold.remove(); }
      }
      spots(all, { x: 0, y: 0, w, h }).forEach(({ x, y }, i) => { const { s, W, H, u, jpeg, pw, ph } = all[i]; out.push({ id: s.id, page: n, place: s.place, said: said(s), jpeg, pw, ph, x, y, w: W * u, h: H * u, fold: 19 * u }); });
    }
    return out;
  }
  /** Brings a slip into the window. */
  function seen(id) { const s = find(id), v = o.view(); if (!s) return; if (v.page !== s.page || !els.get(id)?.at) v.back({ n: s.page }); const at = els.get(id)?.at; if (!at) return; const H = vp.clientHeight; if (at.y < vp.scrollTop + 8 || at.y + at.h > vp.scrollTop + H - 8) vp.scrollTop = at.h > H - 40 ? at.y - 20 : at.y - Math.max(20, (H - at.h) / 2); if (at.x < vp.scrollLeft || at.x + at.w > vp.scrollLeft + vp.clientWidth) vp.scrollLeft = at.x + at.w - vp.clientWidth + 16; v.arrived(s.page); }
  /** The list was changed on another computer: those that are not the same any more are set again. */
  const renewed = was => { const l = list(); for (const s of was) if (l.find(x => x.id === s.id) !== s) forget(s.id); hide(); index = null; o.view().relay(); };
  return { around, placed, gone, begin, renewed, writing: id => !!busy.get(id), add, seen, write, hide, photo, pictures, get busy() { return [...busy.values()].some(b => b.ctl); }, /** Texts of the pages together with what the slips on them say. */ within(T, of) { const l = (of || []).filter(s => said(s)); if (!l.length) return T; const all = new Map(T); for (const s of l) all.set(s.page, `${all.get(s.page) || ''}\n[讀者貼在這一頁的筆記]\n${said(s)}`); return all; },
    /** The slip on a page that has these words, if there is one. */
    quoted(n, q) { const bare = t => t.replace(/[^\p{L}\p{N}]+/gu, '').toLowerCase(), k = bare(q); return k.length > 3 && list().find(s => s.page === n && bare(said(s)).includes(k))?.id; } };
}
