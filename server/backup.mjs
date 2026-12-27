// A copy of the questions, highlights, workspaces and lessons in a folder of the user's choice, such as one that Google Drive keeps in the
// cloud. Every computer writes to a folder of its own, so two of them never overwrite each other. What the others put there is taken in
// only when that was switched on (server/sync.mjs); otherwise nothing is read back by itself. PDF files and private questions are not copied.
import * as graph from './graph-store.mjs';
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { config, ROOT } from './config.mjs';
import { InputError, checkSha, newId, readJson, writeJson } from './store.mjs';
import * as shelves from './shelves.mjs';
import { full, open } from './merge.mjs';
import { lessons, mend, pull, states } from './sync.mjs';
import { language, say, MAC } from './locale.mjs';

const io = fs.promises, NAMES = { zh: 'KG Reader 備份', en: 'KG Reader backup' }, MARK = 'kg-reader-backup.json', LESSONS = 'lessons.json', HELP = { zh: '怎麼找回.txt', en: 'How to restore.txt' };
const FILES = ['shelves.json', 'settings.json'], DIRS = ['docs', 'crops', 'photos', 'lessons', 'desk'];
const FILE = () => path.join(config.dataDir, 'backup.json'), SOON = +process.env.KGR_BACKUP_MS || 10000, OFTEN = +process.env.KGR_SYNC_MS || 60000;
const there = p => io.access(p).then(() => true, () => false);

let now = null, timer = 0, late = 0, running = null, trouble = null, looking = null, looked = null; // looked: what the last look at the other computers' parts was like
const state = () => (now ??= (() => { try { return readJson(FILE()) || {}; } catch { return {}; } })());
const keep = patch => { now = { v: 1, ...state(), ...patch }; writeJson(FILE(), now); };
/** What stays known of the others when everything is to be looked at once more: which states of the lessons there were. */
const afresh = () => ({ lessons: state().met?.lessons || {} });
/** Somebody copied the whole reader, to another computer or next to this one, and backup.json with it: two of them must never write into one part. */
function own() {
  const s = state(); if (!s.folder) return; let ino = ''; try { ino = String(fs.statSync(config.dataDir, { bigint: true }).ino); } catch { }
  const is = { ino, path: config.dataDir, host: os.hostname() }, was = s.spot || is; if (was.ino !== ino && (was.path !== is.path || was.host !== is.host)) keep({ id: newId(), dir: '', spot: is, done: {}, met: afresh() }); else if (JSON.stringify(s.spot) !== JSON.stringify(is)) keep({ spot: is });
}

/* ---------- drives: a stick or a cloud drive can come back under another letter ---------- */
/** The roots to look in, one after the other. A test gives folders that stand in for drives. */
async function roots() {
  if (process.env.KGR_DRIVES) return process.env.KGR_DRIVES.split(';').filter(Boolean);
  if (MAC) return []; const l = []; for (const c of 'CDEFGHIJKLMNOPQRSTUVWXYZ') if (await there(c + ':\\')) l.push(c + ':\\'); return l;
}
/** A path without its drive. */
const rest = p => { const r = (process.env.KGR_DRIVES || '').split(';').find(r => r && p.toLowerCase().startsWith(r.toLowerCase())); return p.slice(r ? r.length : 3); };
/** The place of a file when its drive has another letter by now, or when it was written down on another computer and lies in the cloud drive of both. null: not here. Never a guess between two. */
export async function place(p) {
  if (typeof p !== 'string' || p.length > 1000) return null; const own = (MAC ? /^\// : /^[a-z]:[\\/]/i).test(p); if (own && await there(p)) return p;
  const l = [], cloud = /(?:^|[\\/])(?:我的雲端硬碟|My Drive|com~apple~CloudDocs)[\\/](.+)$/.exec(p.normalize('NFC'))?.[1].split(/[\\/]/);
  if (cloud && !cloud.includes('..')) for (const r of await drives()) for (const f of new Set([cloud, cloud.map(x => x.normalize('NFD'))])) { const q = path.join(r, ...f); if (await there(q)) { l.push(q); break; } }
  if (own && !l.length) for (const r of await roots()) { const q = path.join(r, rest(p)); if (q.toLowerCase() !== path.normalize(p).toLowerCase() && await there(q)) l.push(q); }
  return l.length === 1 ? l[0] : null;
}
/** Folders of Google Drive on this computer: its own drive, or a folder in the user's home when it mirrors. On a Mac also iCloud Drive. */
async function drives() {
  const home = os.homedir(), macs = MAC ? (await io.readdir(path.join(home, 'Library/CloudStorage')).catch(() => [])).filter(d => d.startsWith('GoogleDrive-')).map(d => path.join(home, 'Library/CloudStorage', d)).concat(path.join(home, 'Library/Mobile Documents')) : [];
  const l = []; for (const r of [...await roots(), ...macs, ...(process.env.KGR_DRIVES ? [] : [home])]) for (const n of ['我的雲端硬碟', 'My Drive', ...(MAC ? ['com~apple~CloudDocs'] : [])]) if (await there(path.join(r, n))) l.push(path.join(r, n));
  return l;
}
/** Where a copy would go in each of them. One that is there already goes before the name in this language. */
async function clouds() { const l = []; for (const d of await drives()) { const all = [language(), 'zh', 'en'].map(k => path.join(d, NAMES[k] || NAMES.en)); let had; for (const f of all) if (!had && await there(f)) had = f; l.push(had || all[0]); } return l; }

/* ---------- copying ---------- */
const mine = () => state().dir || 'computer';
/** The folder of this computer, or null while the drive is away. The folder above the chosen one must exist: never build one on a wrong drive. */
async function target() {
  const s = state(); if (!s.folder) return null;
  if (await there(path.dirname(s.folder))) { if (!s.dir) keep({ dir: await part(s.folder, s.id) }); return path.join(s.folder, mine()); }
  for (const r of await roots()) { const f = path.join(r, rest(s.folder)), m = await io.readFile(path.join(f, mine(), MARK), 'utf8').then(JSON.parse, () => null); if (m && m.id === s.id) { keep({ folder: f }); return path.join(f, mine()); } }
  return null;
}
/** The name of a part for this computer. Never on top of a copy that is not this one's: after a new installation it is what there is to put back. */
async function part(f, id) {
  const host = os.hostname().replace(/[\\/:*?"<>|\s]+/g, '_') || 'computer'; let dir = host;
  for (let i = 2; ; i++) { const m = await io.readFile(path.join(f, dir, MARK), 'utf8').then(JSON.parse, () => null); if (m ? m.id === id : !await there(path.join(f, dir))) return dir; dir = `${host}-${i}`; }
}
async function sources() {
  const out = [], add = async rel => { const f = path.join(config.dataDir, rel), i = await io.stat(f).catch(() => null); if (i?.isFile()) out.push({ rel, f, sig: `${Math.round(i.mtimeMs)} ${i.size}` }); };
  for (const f of FILES) await add(f);
  for (const d of DIRS) for (const e of await io.readdir(path.join(config.dataDir, d), { recursive: true }).catch(() => [])) if (!/\.tmp$|(^|[\\/])\.DS_Store$/.test(e)) await add(path.join(d, e));
  return out;
}
async function copyAll() {
  const to = await target(), s = state(); if (!to) { trouble = 'away'; return; } // only then the state: looking may have found the folder under another letter
  const m = await io.readFile(path.join(to, MARK), 'utf8').then(JSON.parse, () => null), done = m?.id === s.id ? { ...s.done } : {};
  await io.mkdir(to, { recursive: true });
  const write = async (rel, body) => { const f = path.join(to, rel); await io.mkdir(path.dirname(f), { recursive: true }); await io.writeFile(f, body); };
  const list = await sources(), kept = new Set(), bad = []; let n = 0;
  // the pictures of boxes: only of those that are in the records that were copied
  const recs = new Map(); for (const x of list) if (/^docs[\\/][a-f0-9]{64}\.json$/.test(x.rel)) { try { const r = open(JSON.parse(await io.readFile(x.f, 'utf8'))); recs.set(x.rel, r); for (const b of r?.boxes || []) kept.add(path.normalize(b.crop)); } catch { bad.push(x.rel); recs.set(x.rel, null); } }
  for (const x of list) {
    if (state().folder !== s.folder) return; // stopped, or pointed elsewhere, meanwhile
    const top = x.rel.split(path.sep)[0]; if (done[x.rel] === x.sig || (top === 'crops' && !kept.has(x.rel)) || (top === 'docs' && !recs.get(x.rel))) continue;
    if (top === 'docs') await write(x.rel, JSON.stringify(recs.get(x.rel), null, 1));
    else { const b = await io.readFile(x.f).catch(() => null); if (!b) continue; if (FILES.includes(x.rel)) try { JSON.parse(b); } catch { bad.push(x.rel); continue; } await write(x.rel, b); }
    done[x.rel] = x.sig; n++;
  }
  for (const rel of Object.keys(done)) if (rel.startsWith('desk' + path.sep) && !list.some(x => x.rel === rel)) { await io.rm(path.join(to, rel), { force: true }); delete done[rel]; } // a conversation that was deleted
  // The graph is opt-in per destination. A complete snapshot uses atomic replacement.
  if(s.graph && state().graph && state().folder===s.folder) {
    const map=graph.snapshot();
    if(map) {
      const body=JSON.stringify(map), digest=crypto.createHash('sha256').update(body).digest('hex');
      if(done.discovery!==digest || !fs.existsSync(path.join(to,'discovery.json'))) {
        writeJson(path.join(to,'discovery.json'),map);
        done.discovery=digest; n++;
      }
    }
  }
  const les = await lessons(s.met?.lessons), all = JSON.stringify({ v: 1, list: les.list }), sig = crypto.createHash('sha1').update(all).digest('hex'); if (JSON.stringify(les.mem) !== JSON.stringify(s.met?.lessons || {})) keep({ met: { ...state().met, lessons: les.mem } });
  if (done[LESSONS] !== sig && (done[LESSONS] || Object.keys(les.list).length)) { await write(LESSONS, all); done[LESSONS] = sig; n++; } // after the files it tells about
  if (!n && m?.id === s.id && !!m.sync === !!s.sync && !!m.graph===!!s.graph) { trouble = bad.length ? 'bad' : null; return keep({ seen: new Date().toISOString(), bad }); }
  const at = new Date().toISOString(); await write(MARK, JSON.stringify({ v: 1, id: s.id, computer: os.hostname(), at, files: Object.keys(done).length, ...(s.sync && { sync: true }), ...(s.graph && {graph:true}) }, null, 1));
  if (m?.id !== s.id) await write(HELP[language()] || HELP.en, say(`這是 KG Reader 在「${os.hostname()}」的備份：問答、畫線、截圖${await there(path.join(config.dataDir, 'lessons')) ? '、工作區和教材' : '和工作區'}。\r\nPDF 本身和匿名的問答不在這裡。\r\n\r\n要找回：打開 KG Reader 的設定，選「備份」，按「找回」。\r\n只會補上電腦裡沒有的，已經有的不會動。\r\n`));
  if (state().folder === s.folder) keep({ done, at, seen: at, files: Object.keys(done).length, bad }); trouble = bad.length ? 'bad' : null;
}
/** Takes in what the other computers have. True when something here is different now. */
function mergeGraph(dir,restore) {
  const f=path.join(dir,'discovery.json');
  if(!fs.existsSync(f)) return 0;
  const stat=fs.lstatSync(f);
  if(stat.isSymbolicLink() || stat.size>32*1024*1024) throw new InputError('Invalid graph backup.');
  return graph.ingest(readJson(f),restore);
}
async function pullAll() {
  const s = state(); if (!s.folder || !s.sync || !await target()) return false; const met = s.met || {}, r = await pull((await copies()).filter(c => !c.here && c.sync), met, place); // one whose switch is off is a copy, perhaps an old one
  if(s.graph) for (const c of await copies()) {
    if(!c.here && c.graph && c.sync && state().graph && state().sync && state().folder===s.folder)
      r.changed=!!mergeGraph(c.dir,false) || r.changed;
  }
  if (state().folder !== s.folder || !state().sync) return r.changed; if (JSON.stringify(r.mem) !== JSON.stringify(met)) keep({ met: r.mem }); looked = { at: new Date().toISOString(), waiting: r.waiting, both: r.both }; return r.changed;
}
const wrong = e => { trouble = 'failed'; console.error(new Date().toISOString(), 'backup', e.message); }, queue = f => (running = (running || Promise.resolve()).then(f).catch(wrong));
/** Copies what is new, then takes in what others have. Calls that come while it runs wait for one more round. */
export function run() {
  clearTimeout(timer); late = 0; if (!state().folder) return Promise.resolve();
  return queue(async () => { await copyAll(); if (await pullAll()) await copyAll(); });
}
/** Only a look at what others have. */
export function look() { if (!state().folder || !state().sync) return Promise.resolve(); return (looking ??= queue(async () => { looking = null; if (await pullAll()) await copyAll(); })); }
export const syncing = () => !!(state().folder && state().sync);
/** Something may have been saved. Copied a little later, together with what follows it, but not put off for ever. */
export function touch() {
  if (!state().folder) return; const t = Date.now(); late ||= t; clearTimeout(timer);
  timer = setTimeout(run, Math.max(0, Math.min(SOON, late + SOON * 6 - t))); timer.unref();
}
export function begin() { try { own(); mend(); } catch (e) { wrong(e); } if (state().folder) setTimeout(run, SOON / 2).unref(); setInterval(look, OFTEN).unref(); setInterval(() => { if (state().folder) run(); }, 15 * 60000).unref(); }

/* ---------- what the settings page asks for ---------- */
export async function info() { if (state().folder && trouble === 'away') await run(); const { folder = '', at = '', files = 0, bad = [] } = state(); return { folder, graph:!!state().graph, at, files, bad: bad.length, sync: syncing(), looked: syncing() ? looked : null, trouble: folder ? trouble : null, clouds: folder ? [] : await clouds(), others: folder && trouble !== 'away' ? (await copies()).map(({ dir, ...c }) => c) : [] }; }
/** Days since the copy was last up to date, for a word when the reader opens. 0 without a folder. */
export async function overdue() { const days = () => (state().folder ? Math.floor((Date.now() - Date.parse(state().seen)) / 864e5) || 0 : 0); if (days() >= 3) await run(); return days(); }
export async function includeGraph({on}) {
  if(typeof on!=='boolean'||!state().folder)throw new InputError('Choose a backup folder first.');
  keep({graph:on});await run();return info();
}
export async function sync({ on }) { keep({ sync: !!on, met: afresh() }); looked = null; await run(); return info(); }
export async function choose({ folder }) {
  if (!folder) { clearTimeout(timer); keep({ folder: '', graph:false, sync: false, met: afresh(), done: {}, at: '', files: 0, bad: [] }); trouble = null; return info(); } // what was copied stays there
  const f = path.normalize(String(folder).trim().replace(/^"|"$/g, '')).replace(/[\\/]+$/, ''), inside = (a, b) => { const r = path.relative(a, b); return !r || (!r.startsWith('..') && !path.isAbsolute(r)); };
  if (!(MAC ? /^\/./ : /^[a-z]:\\./i).test(f) || f.length > 200) throw new InputError('請填完整的資料夾位置，例如 E:\\備份\\KG Reader。');
  if (inside(ROOT, f) || inside(config.dataDir, f) || inside(f, config.dataDir)) throw new InputError('不能備份到 KG Reader 自己的資料夾裡。');
  if (!await there(path.dirname(f))) throw new InputError(`找不到 ${path.dirname(f)}。`);
  try { await io.mkdir(f, { recursive: true }); const t = path.join(f, `.${newId()}.tmp`); await io.writeFile(t, ''); await io.rm(t); } catch { throw new InputError('這個資料夾寫不進去。'); }
  const id = state().id || newId(); keep({ folder: f, graph:false, id, dir: await part(f, id), met: afresh(), done: {}, at: '', seen: new Date().toISOString(), files: 0, bad: [] }); own(); await run(); return info();
}
/** The copies in the chosen folder, of this computer and of others. */
async function copies() {
  const { folder } = state(), l = []; if (!folder) return l;
  for (const d of await io.readdir(folder).catch(() => [])) { const m = await io.readFile(path.join(folder, d, MARK), 'utf8').then(JSON.parse, () => null); if (m?.v === 1) l.push({ dir: path.join(folder, d), name: d, computer: String(m.computer).slice(0, 60), at: m.at, files: m.files, sync: !!m.sync, graph:!!m.graph, here: d === mine() }); }
  return l;
}
/** Puts back what is not here. What is here stays as it is, also when the copy is newer. */
export async function restore({ name }) {
  const c = (await copies()).find(x => x.name === name); if (!c) throw new InputError('找不到這份備份。', 'gone');
  const n = { docs: 0, lessons: 0, shelves: 0, kept: 0 }, here = (...p) => path.join(config.dataDir, ...p);
  for (const f of await io.readdir(path.join(c.dir, 'docs')).catch(() => [])) {
    const sha = f.replace(/\.json$/, ''); if (!/^[a-f0-9]{64}\.json$/.test(f)) continue; if (await there(here('docs', f))) { n.kept++; continue; }
    let r; try { r = JSON.parse(await io.readFile(path.join(c.dir, 'docs', f), 'utf8')); } catch { continue; } if (r?.sha256 !== checkSha(sha) || !Array.isArray(r.boxes) || !(full(r) || r.saved)) continue;
    for (const b of r.boxes) { if (!new RegExp(`^crops/${sha}/[a-z0-9]{6,40}\\.(png|jpe?g|webp)$`).test(b.crop || '')) continue; const g = here(b.crop); if (!await there(g)) { await io.mkdir(path.dirname(g), { recursive: true }); await io.copyFile(path.join(c.dir, b.crop), g).catch(() => { }); } }
    for (const p of (Array.isArray(r.slips) ? r.slips : []).flatMap(s => s.photos || [])) { if (!/^[a-z0-9]{6,40}$/.test(p.id || '')) continue; const rel = path.join('photos', sha, p.id + '.jpg'), g = here(rel); if (!await there(g)) { await io.mkdir(path.dirname(g), { recursive: true }); await io.copyFile(path.join(c.dir, rel), g).catch(() => { }); } }
    if (!await there(here('docs', f))) { writeJson(here('docs', f), r); n.docs++; }
  }
  const known = states(await io.readFile(path.join(c.dir, LESSONS), 'utf8').then(JSON.parse, () => null)); // files that a lesson has no more are still in the copy
  for (const d of await io.readdir(path.join(c.dir, 'lessons'), { withFileTypes: true }).catch(() => [])) {
    if (!d.isDirectory() || !/^[a-z0-9-]{2,61}$/.test(d.name)) continue; if (await there(here('lessons', d.name))) { n.kept++; continue; }
    const top = path.join(c.dir, 'lessons', d.name), l = known[d.name]?.files; await io.cp(top, here('lessons', d.name), { recursive: true, errorOnExist: true, force: false, filter: (f, g) => { const rel = path.relative(top, f).replaceAll('\\', '/'); return !l || !rel || l.some(x => x === rel || x.startsWith(rel + '/')); } }); n.lessons++;
  }
  for (const f of await io.readdir(path.join(c.dir, 'desk')).catch(() => [])) { // the conversations of the start page
    if (!/^[a-z0-9]{6,40}\.json$/.test(f) || await there(here('desk', f))) continue; try { const t = JSON.parse(await io.readFile(path.join(c.dir, 'desk', f), 'utf8')); if (t?.id + '.json' === f && Array.isArray(t.turns)) writeJson(here('desk', f), t); } catch { /* half a file */ }
  }
  let l = []; try { l = JSON.parse(await io.readFile(path.join(c.dir, 'shelves.json'), 'utf8')).list || []; } catch { }
  const old = new Set(shelves.list().map(s => s.id)), add = l.filter(s => !old.has(s.id)); n.kept += l.length - add.length; if (add.length) { shelves.change({ op: 'back', shelves: add }); n.shelves = add.length; }
  if(state().graph && c.graph) n.graph=mergeGraph(c.dir,true);
  keep({ met: afresh() }); // what the others removed since is looked up again
  return { found: n };
}
