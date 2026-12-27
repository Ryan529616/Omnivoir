// What other computers have put into the same folder, taken in here: questions, highlights, slips, mind maps, workspaces and lessons.
// Every computer writes only to its own part of that folder (server/backup.mjs) and reads the parts of the others, so no cloud drive ever
// has two versions of one file. server/merge.mjs decides what counts. What is read is checked first; a picture that has not arrived yet
// holds back only what it belongs to, until the next look.
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { config } from './config.mjs';
import * as store from './store.mjs';
import * as shelves from './shelves.mjs';
import { merge } from './merge.mjs';
import { PENS } from './settings.mjs';

const io = fs.promises, here = (...p) => path.join(config.dataDir, ...p), there = p => io.access(p).then(() => true, () => false), ID = /^[a-z0-9]{6,40}$/, BIG = 80e6;

/* ---------- what the open pages are told ---------- */
let n = Date.now(); const news = new Map(), tell = k => news.set(k, ++n);
/** What came in since `m`. A page keeps the number and asks again later. */
export const since = m => { const l = [...news].filter(x => x[1] > m).map(x => x[0]); return { n, docs: l.filter(k => k.length === 64), shelves: l.includes('shelves'), lessons: l.includes('lessons') }; };

/* ---------- checking ---------- */
const time = v => typeof v === 'string' && Number.isFinite(Date.parse(v)), word = v => typeof v === 'string', rect = r => Array.isArray(r) && r.length === 4 && r.every(Number.isFinite), page = x => Number.isInteger(x.page) && x.page > 0;
const only = (l, ok) => (Array.isArray(l) ? l : []).filter(x => { try { return x && ID.test(x.id || '') && ok(x); } catch { return false; } });
const chart = m => !!m && time(m.at) && Array.isArray(m.nodes) && m.nodes.length > 0 && m.nodes.length < 3000 && m.nodes.every(x => /^n\d{1,6}$/.test(x?.id || '') && word(x.title) && (x.up === undefined || x.up === '' || x.up === null || /^n\d{1,6}$/.test(x.up)));
/** A record of another computer with everything left out that is not as this program writes it. null: it is not one at all. */
export function tidy(r, sha) {
  if (r?.sha256 !== sha || !Array.isArray(r.boxes)) return null;
  const turns = (x, ok) => ({ ...x, turns: only(x.turns, t => time(t.at) && word(t.question) && ok(t)) }), said = t => word(t.answer) && Array.isArray(t.sent?.text) && Array.isArray(t.sent?.images) && (!t.alts || (Array.isArray(t.alts) && t.alts.every(a => a !== t && time(a?.at) && word(a.question) && said({ ...a, alts: undefined }))));
  const { map, log, boxes, chats, marks, slips, name, kind, pages, size, createdAt } = r, { old, ...top } = map || {};
  return {
    v: 1, sha256: sha, name: String(name || '').slice(0, 260), size: +size || 0, kind: ['image', 'lesson'].includes(kind) ? kind : 'pdf', pages: +pages || 1, createdAt: time(createdAt) ? createdAt : new Date().toISOString(),
    boxes: only(boxes, b => page(b) && rect(b.rect) && time(b.createdAt) && new RegExp(`^crops/${sha}/${b.id}\\.(png|jpe?g|webp)$`).test(b.crop || '')).map(b => turns(b, t => !!t.answer && typeof t.answer === 'object')),
    chats: only(chats, c => time(c.createdAt)).map(c => turns(c, said)),
    marks: only(marks, m => page(m) && Object.hasOwn(PENS, m.color) && word(m.text) && time(m.at) && Array.isArray(m.rects) && m.rects.length <= 400 && m.rects.every(rect) && (m.a ? Array.isArray(m.a) : m.rects.length > 0) && (m.note === undefined || word(m.note))),
    slips: only(slips, s => page(s) && ['side', 'on', 'before', 'after'].includes(s.place) && word(s.title) && time(s.at) && Array.isArray(s.photos) && s.photos.every(p => ID.test(p?.id || '')) && Array.isArray(s.blocks) && s.blocks.every(b => ['text', 'more', 'pic'].includes(b?.t) && word(b.md) && (b.t !== 'pic' || !!s.photos[b.photo]))),
    ...(chart(map) && { map: { ...top, ...(chart(old) && { old }) } }), log: times(log),
  };
}
const times = l => Object.fromEntries(Object.entries(l && typeof l === 'object' ? l : {}).filter(([k, v]) => (k === 'map' || /^[a-z]\/[^/]{1,80}(\/[^/]{1,80})?$/.test(k)) && Number.isSafeInteger(v) && Math.abs(v) < 1e14));

/* ---------- taking in ---------- */
const read = async f => { const i = await io.stat(f).catch(() => null); if (!i?.isFile() || i.size > BIG) return null; return io.readFile(f).catch(() => null); }, json = async f => { try { return JSON.parse(await read(f)); } catch { return null; } };
/** Has all of a picture arrived? Each kind says itself where it ends. */
const whole = b => b?.length >= 60 && (b[0] === 0xff ? b.lastIndexOf(Buffer.from([0xff, 0xd9])) > b.length - 64 : b[0] === 0x89 ? b.lastIndexOf('IEND') > b.length - 64 : b.toString('latin1', 0, 4) !== 'RIFF' || b.length >= b.readUInt32LE(4) + 8);
async function picture(dir, rel) {
  if (await there(here(rel))) return true; const b = await read(path.join(dir, rel)); if (!whole(b)) return false;
  await io.mkdir(path.dirname(here(rel)), { recursive: true }); const t = here(rel) + '.tmp'; await io.writeFile(t, b); await io.rename(t, here(rel)); return true;
}
/** {changed, all}: `all` when nothing had to be left for the next time. */
async function doc(dir, sha) {
  const r = tidy(await json(path.join(dir, 'docs', sha + '.json')), sha); if (!r) return { all: false }; let all = true;
  const next = merge(store.getDoc(sha), r), gone = new Set(); for (const p of store.pictures(next)) if (!await picture(dir, p)) gone.add(p);
  if (gone.size) { all = false; r.boxes = r.boxes.filter(b => !gone.has(b.crop)); r.slips = r.slips.filter(s => !s.photos.some(p => gone.has(`photos/${sha}/${p.id}.jpg`))); }
  const changed = store.take(sha, r); if (changed) tell(sha); return { changed, all };
}

/* ---------- lessons ---------- */
// A lesson has no parts that could be put together: it is taken as a whole. Every computer writes down which states of it it has had, in
// lessons.json. The one that has had the state of the other and went on from there has the newer one; when neither has, both were changed.
const LESSON = /^[a-z0-9-]{2,61}$/, HASH = /^[a-f0-9]{40}$/, MANY = 60, sha1 = s => crypto.createHash('sha1').update(s).digest('hex');
/** The files of a lesson here, and a sign that is another one as soon as one of them was written. */
function look(d) {
  const l = []; try { for (const e of fs.readdirSync(d, { recursive: true, withFileTypes: true })) if (e.isFile() && !e.name.endsWith('.tmp') && !e.name.startsWith('.')) { const f = path.join(e.parentPath, e.name), i = fs.statSync(f); l.push([path.relative(d, f).replaceAll('\\', '/'), Math.round(i.mtimeMs), i.size]); } } catch { return null; }
  l.sort((a, b) => (a[0] < b[0] ? -1 : 1)); return { files: l.map(x => x[0]), sig: sha1(l.join('\n')) };
}
/** What is in them. null while one of them cannot be read or is not whole. */
async function inside(d, l) { const h = crypto.createHash('sha1'); for (const f of l) { const b = await read(path.join(d, f)); if (!b) return null; if (f.endsWith('.json')) try { JSON.parse(b); } catch { return null; } h.update(`${f} ${b.length} `).update(b); } return h.digest('hex'); }
const before = (now, ...l) => [...new Set(l.flat().filter(h => h && h !== now))].slice(-MANY);
/** Every lesson as it is by now: {mem: with those that were removed, to keep here, list: for the others}. An entry is {now, n: how many states, past, files}. */
export async function lessons(mem = {}) {
  const all = { ...mem }, list = {};
  for (const id of await io.readdir(here('lessons')).catch(() => [])) {
    if (!LESSON.test(id)) continue; const d = here('lessons', id), l = look(d), old = all[id]; if (!l?.files.includes('base.json')) continue;
    if (old?.sig !== l.sig) { const now = await inside(d, l.files); if (!now) continue; all[id] = now === old?.now ? { ...old, sig: l.sig } : { sig: l.sig, now, n: (old?.n || 0) + 1, past: before(now, old?.past, old?.now), files: l.files }; }
    const { sig, ...x } = all[id]; list[id] = x;
  }
  return { mem: all, list };
}
/** The same from another computer, checked. */
export const states = f => Object.fromEntries(Object.entries(f?.list && typeof f.list === 'object' ? f.list : {}).filter(([id, x]) => LESSON.test(id) && HASH.test(x?.now || '') && Number.isSafeInteger(x.n) && Array.isArray(x.files) && x.files.length < 2000 && x.files.includes('base.json') && x.files.every(f => typeof f === 'string' && f.length < 240 && f.split('/').every(p => /^[^\\:*?"<>|\x00-\x1f]{1,120}$/.test(p) && p[0] !== '.')))
  .map(([id, x]) => [id, { now: x.now, n: x.n, files: x.files, past: (Array.isArray(x.past) ? x.past : []).filter(h => HASH.test(h)).slice(-MANY) }]));
/** Brings one in when it is newer. {changed, all, both: changed on both}; `mem` is kept up to date. */
async function lesson(dir, id, x, mem) {
  const from = path.join(dir, 'lessons', id), to = here('lessons', id), mine = mem[id], has = look(to); if (mine && !has) return { all: true }; // it was removed here
  if (has && has.sig !== mine?.sig) return { all: false }; // being written just now
  if (mine?.now === x.now) { const add = x.past.filter(h => h !== mine.now && !mine.past.includes(h)); if (add.length || x.n > mine.n) mem[id] = { ...mine, n: Math.max(mine.n, x.n), past: [...add, ...mine.past].slice(-MANY) }; return { all: true }; }
  if (mine) { const newer = x.past.includes(mine.now), older = mine.past.includes(x.now); if (older && !(newer && (x.n === mine.n ? x.now > mine.now : x.n > mine.n))) return { all: true }; if (!newer) return { all: false, both: true }; } // both when one went back to how it was
  const t = here('lessons', `.${id}.tmp`), old = here('lessons', `.${id}.old`), drop = d => io.rm(d, { recursive: true, force: true }); await drop(t); await drop(old);
  try { for (const f of x.files) { await io.mkdir(path.dirname(path.join(t, f)), { recursive: true }); await io.copyFile(path.join(from, f), path.join(t, f)); } } catch { await drop(t); return { all: false }; }
  if (await inside(t, x.files) !== x.now) { await drop(t); return { all: false }; }
  // from here nothing comes in between: what was saved here in the meantime is not lost
  if (look(to)?.sig !== has?.sig) { await drop(t); return { all: false }; }
  if (has) fs.renameSync(to, old); try { fs.renameSync(t, to); } catch (e) { if (has) fs.renameSync(old, to); throw e; }
  mem[id] = { sig: look(to).sig, now: x.now, n: Math.max(x.n, mine?.n || 0), past: before(x.now, x.past, mine?.past, mine?.now), files: x.files }; tell('lessons'); await drop(old); return { changed: true, all: true };
}
/** Puts right what was left when the computer went off in the middle of that. */
export function mend() {
  let l; try { l = fs.readdirSync(here('lessons')); } catch { return; }
  for (const n of l.sort()) { const [, id, end] = /^\.([a-z0-9-]{2,61})\.(old|tmp)$/.exec(n) || []; if (!id) continue; if (end === 'old' && !fs.existsSync(here('lessons', id))) fs.renameSync(here('lessons', n), here('lessons', id)); else fs.rmSync(here('lessons', n), { recursive: true, force: true }); }
}

let tried = 0;
/** One look at the parts of other computers, [{name, dir}]. `mem` is what was seen last time, and comes back as it is now. */
export async function pull(from, mem, place) {
  const seen = {}, { mem: les } = await lessons(mem.lessons), both = new Set(); let changed = false, waiting = 0, moved = false;
  for (const { name, dir } of from) {
    const was = mem.seen?.[name] || {}, is = (seen[name] = {}), one = async (rel, sig, f) => {
      if (!sig) return; if (was[rel] === sig) { is[rel] = sig; return; }
      try { const r = await f(); if (r.changed) changed = true; if (r.all) is[rel] = sig; else if (!r.both) waiting++; } catch (e) { waiting++; console.error(new Date().toISOString(), 'sync', rel, e.message); }
    }, sig = async f => { const i = await io.stat(path.join(dir, f)).catch(() => null); return i?.isFile() ? `${Math.round(i.mtimeMs)} ${i.size}` : ''; };
    for (const f of await io.readdir(path.join(dir, 'docs')).catch(() => [])) if (/^[a-f0-9]{64}\.json$/.test(f)) await one(`docs/${f}`, await sig(path.join('docs', f)), () => doc(dir, f.slice(0, 64)));
    for (const [id, x] of Object.entries(states(await json(path.join(dir, 'lessons.json'))))) await one(`lessons/${id}`, `${x.now} ${x.n}`, async () => { const r = await lesson(dir, id, x, les); if (r.both) both.add(id); return r; });
    await one('shelves.json', await sig('shelves.json'), async () => { const f = await json(path.join(dir, 'shelves.json')); if (!f) return { all: false }; const t = shelves.tidy(f), c = shelves.take({ ...t, log: times(t.log) }); if (c) { moved = true; tell('shelves'); } return { changed: c, all: true }; });
  }
  if (from.length && (moved || Date.now() - tried > 600000)) {
    tried = Date.now(); const got = new Map(); for (const x of shelves.lost()) if (!got.has(x.away)) { const p = await place(x.away); if (p) got.set(x.away, p); } if (got.size && shelves.found(got)) tell('shelves');
  }
  return { changed, waiting, both: [...both], mem: { seen, lessons: les } };
}
