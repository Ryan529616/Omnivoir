// Portable reader data. Only approved records and their own images can enter a pack.
// Each request is authenticated by server.mjs. Preview never writes a file.
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { config } from './config.mjs';
import { InputError, pictures } from './store.mjs';
import { open } from './merge.mjs';
import { tidy } from './shelves.mjs';
import { docSha, version } from './lessons.mjs';
import { valid as design } from './artifacts.mjs';

const CHUNK = 512 * 1024, MAX = 256 * 1024 * 1024;
const books = 'textbook-shelves.json'; // which workspace every textbook lesson goes to; a computer without that part takes it and leaves it alone
const fixed = new Set(['shelves.json', 'studio.json', 'radar.json', 'research.json', 'discovery.json', books]);
const doc = /^docs\/([0-9a-f]{64})\.json$/;
const chat = /^desk\/([a-z0-9]{6,40})\.json$/;
const photo = /^(?:crops\/[0-9a-f]{64}\/[a-z0-9]{6,40}\.(?:png|jpg|jpeg|webp)|photos\/[0-9a-f]{64}\/[a-z0-9]{6,40}\.jpg)$/;
const lesson = /^lessons\/([a-z0-9][a-z0-9-]{1,60})\/(?:(?:base|fixed|stamp|paper|textbook|slides)\.json|figs\/[a-z0-9][a-zA-Z0-9_-]{0,60}\.(?:png|jpg|svg|webp)|history\/\d{13}\.json|sims\/[a-z0-9][a-zA-Z0-9_-]{0,60}\.html)$/;
const concept = /^concepts\/([a-z0-9][a-z0-9-]{1,60})\.json$/;
const artifact = /^artifacts\/([a-f0-9]{32})\.json$/;
const hash = b => createHash('sha256').update(b).digest('hex');
const bad = () => { throw new InputError('Invalid or incomplete KG Reader transfer.'); };
function allowed(name) {
  if (typeof name !== 'string' || name.length > 200 ||
      !(fixed.has(name) || doc.test(name) || chat.test(name) || concept.test(name) || artifact.test(name) || photo.test(name) || lesson.test(name)) ||
      name.split('/').some(s => /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(s))) bad();
  return name;
}
const exists = file => {
  try { return fs.lstatSync(file); }
  catch (e) { if (e.code === 'ENOENT') return null; throw e; }
};
// Inspect each ancestor. A junction inside a workspace must never lead outside it.
function target(name, create = false) {
  let dir = config.dataDir;
  const parts = allowed(name).split('/'), leaf = parts.pop();
  for (const part of parts) {
    dir = path.join(dir, part);
    if (create) { try { fs.mkdirSync(dir); } catch (e) { if (e.code !== 'EEXIST') throw e; } }
    const stat = exists(dir);
    if (stat && (stat.isSymbolicLink() || !stat.isDirectory())) bad();
  }
  const file = path.join(dir, leaf), stat = exists(file);
  if (stat && (!stat.isFile() || stat.isSymbolicLink() || stat.nlink > 1)) bad();
  return { file, stat };
}
function clean(key, value) {
  if (['__proto__', 'constructor', 'prototype'].includes(key)) bad();
  return value;
}
const secret = ['session', 'accessToken', 'refreshToken', 'apiKey', 'token', 'credential', 'credentials'];
const own = [...secret, 'pending', 'steps', 'path', 'away', 'unsaved']; // of questions, conversations and lists: what an agent did, and where files are on this computer
/** What someone wrote goes over as it is: "steps" can be a value of a lesson, "path" the note it cites, "pending" a design that waits for a decision.
 *  The place of a cited PDF stays too. It is often all that says which file was meant, and undo compares the whole lesson. Only a place on the
 *  network goes: a file from elsewhere must not make this computer call another one. */
const written = name => lesson.test(name) || concept.test(name) || artifact.test(name) || name === books;
function strip(v, whole, chosen = false) { // `chosen`: these names were given by the writer, "token" too can be a value
  for (const [k, x] of Object.entries(v)) {
    if (!chosen && (whole ? secret : own).includes(k) || k === 'path' && /^[\\/]{2}/.test(x)) delete v[k];
    else if (x && typeof x === 'object') strip(x, whole, whole && !Array.isArray(v) && ['values', 'figs', 'sources', 'data'].includes(k));
  }
}
function record(name, bytes) {
  if (!name.endsWith('.json')) return bytes;
  const raw = JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''), clean);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) bad();
  strip(raw, written(name));
  if (doc.test(name)) {
    if (raw.sha256 !== doc.exec(name)[1] || !Array.isArray(raw.boxes) || raw.memory || raw.private) bad();
    const shared = open(raw);
    if (!shared) return null;
    for (const box of shared.boxes) {
      if (!Array.isArray(box.rect) || box.rect.length !== 4 || !box.rect.every(Number.isFinite) ||
           !photo.test(box.crop) || !box.crop.startsWith('crops/' + raw.sha256 + '/' + box.id + '.')) bad();
    }
    for (const slip of shared.slips || []) {
      if (!Array.isArray(slip.photos) || !slip.photos.every(p => /^[a-z0-9]{6,40}$/.test(p?.id))) bad();
    }
    return shared;
  }
  if (chat.test(name)) {
    if (raw.id !== chat.exec(name)[1] || !Array.isArray(raw.turns)) bad();
    if (raw.mode === 'private' || raw.private) return null;
    raw.turns = raw.turns.filter(t => t.mode !== 'private' && !t.private);
    if (!raw.turns.length) return null;
  }
  if (concept.test(name) && (raw.v !== 1 || !Array.isArray(raw.list))) bad();
  if (artifact.test(name) && !design(raw, artifact.exec(name)[1])) bad();
  if (name === books && (raw.v !== 1 || typeof raw.parent !== 'string' || !Array.isArray(raw.added) || !raw.groups || typeof raw.groups !== 'object')) bad();
  if (name === 'shelves.json') {
    if (!Array.isArray(raw.list) || !raw.list.every(s => Array.isArray(s.items))) bad();
    return { v: 1, ...tidy(raw) };
  }
  if (name === 'studio.json' && (raw.v !== 1 || !Number.isSafeInteger(raw.rev) ||
    !['papers', 'watches', 'hypotheses', 'tables', 'lessons', 'bundles'].every(k => Array.isArray(raw[k])))) bad();
  if (name === 'research.json' && (raw.v !== 1 || !Array.isArray(raw.items) ||
    raw.items.some(x => !/^[a-f0-9]{64}$/.test(x?.source?.sha)))) bad();
  if (name === 'radar.json' && (raw.v !== 1 || !raw.feeds || typeof raw.feeds !== 'object' || Array.isArray(raw.feeds))) bad();
  if (name === 'discovery.json' && (!Number.isSafeInteger(raw.rev) || !(raw.v === 1 && Array.isArray(raw.nodes) ||
      raw.v === 2 && raw.entries && typeof raw.entries === 'object' && !Array.isArray(raw.entries)))) bad();
  return raw;
}
function names(prefix = '') {
  let entries;
  try { entries = fs.readdirSync(path.join(config.dataDir, prefix), { withFileTypes: true }); }
  catch (e) { if (e.code === 'ENOENT') return []; throw e; }
  return entries.flatMap(entry => {
    const name = prefix + entry.name;
    if (entry.isSymbolicLink()) return [];
    if (entry.isDirectory() && (/^(?:docs|desk|lessons|concepts|artifacts)$/.test(name) ||
      /^lessons\/[a-z0-9][a-z0-9-]{1,60}(?:\/(?:figs|sims|history))?$/.test(name))) return names(name + '/');
    return entry.isFile() && (fixed.has(name) || doc.test(name) || chat.test(name) || concept.test(name) || artifact.test(name) || lesson.test(name)) ? [name] : [];
  });
}

function bytesOf(name) {
  const { file, stat } = target(name);
  if (!stat || stat.size > MAX) bad();
  if (name.endsWith('.html') && stat.size > 300000 || (/\/figs\//.test(name) && stat.size > 3000000)) bad();
  const raw = fs.readFileSync(file);
  if (!name.endsWith('.json')) return raw;
  const safe = record(name, raw);
  return safe ? Buffer.from(JSON.stringify(safe)) : null;
}

function validate(entries) {
  if (!Array.isArray(entries) || entries.length > 25000) bad();
  const seen = new Set();
  let size = 0;
  for (const f of entries) {
    const name = allowed(f?.name).toLowerCase();
    if (name.endsWith('.html') && f.size > 300000 || name.includes('/figs/') && f.size > 3000000) bad();
    if (seen.has(name) || !Number.isSafeInteger(f.size) || f.size < 1 || f.size > MAX ||
        !/^[0-9a-f]{64}$/.test(f.sha) || (size += f.size) > MAX) bad();
    seen.add(name);
  }
  for (const name of seen) {
    const m = lesson.exec(name) || concept.exec(name);
    if (m && !seen.has('lessons/' + m[1] + '/base.json')) bad();
    if (photo.test(name) && !seen.has('docs/' + name.split('/')[1] + '.json') || name === books && !seen.has('shelves.json')) bad();
  }
}
function conflicts(entries) {
  const skip = new Set();
  for (const { name } of entries) {
    const lessonId = (lesson.exec(name) || concept.exec(name))?.[1], ownDoc = photo.test(name) && 'docs/' + name.split('/')[1] + '.json';
    if (target(name).stat || (lessonId && exists(path.join(config.dataDir, 'lessons', lessonId))) ||
        (ownDoc && target(ownDoc).stat) || name === books && target('shelves.json').stat) skip.add(name);
  }
  return skip;
}

const sessions = new Map();
function discard(id) {
  const item = sessions.get(id);
  if (!item) return;
  clearTimeout(item.timer);
  sessions.delete(id);
  if (item.stage) fs.rmSync(item.stage, { recursive: true, force: true });
}
function start(visit, entries, importing) {
  if (sessions.size >= 6) throw new InputError('Transfer busy.', 'busy');
  validate(entries);
  const id = randomUUID(), s = { id, visit, entries, importing };
  sessions.set(id, s);
  return use({ id }, visit, importing);
}
function use(b, visit, importing) {
  const s = sessions.get(b.id);
  if (!s || s.visit !== visit || s.importing !== importing) bad();
  clearTimeout(s.timer);
  s.timer = setTimeout(() => discard(s.id), 10 * 60 * 1000);
  s.timer.unref();
  return s;
}
// The lesson layout version includes mtimes. A freshly installed copy gets a new
// version, even with identical content. Never remap a pre-existing lesson.
function lessonVersions(entries) {
  const versions = {};
  for (const { name } of entries) {
    const m = /^lessons\/([^/]+)\/base\.json$/.exec(name);
    if (!m) continue;
    const v = version(m[1]);
    for (const kind of ['base','textbook','paper','slides']) versions[docSha(m[1],kind)] = v;
  }
  return versions;
}
function prepare({ research = false, desk = false }, res, visit) {
  const entries = [], missing = [], seen = new Set();
  let privateCount = 0, totalBytes = 0;
  const add = name => {
    allowed(name);
    if (seen.has(name)) return;
    seen.add(name);
    if (entries.length >= 25000) bad();
    const bytes = bytesOf(name);
    if (!bytes) { privateCount++; return; }
    if ((totalBytes += bytes.length) > MAX) throw new InputError('Transfer exceeds 256 MiB.', 'too-big');
    entries.push({ name, size: bytes.length, sha: hash(bytes) });
    if (doc.test(name)) for (const image of pictures(JSON.parse(bytes))) {
      if (target(image).stat) add(image);
      else missing.push(image);
    }
  };
  for (const name of names()) {
    if (concept.test(name) && !target('lessons/' + concept.exec(name)[1] + '/base.json').stat) continue;
    if (name === books && !target('shelves.json').stat || !research && fixed.has(name) && !['shelves.json', books].includes(name)) continue;
    add(name);
  }
  const { id } = start(visit, entries, false);
  return { id, entries, missing, privateCount, ...(desk && { lessonVersions:lessonVersions(entries) }) };
}
function read(b, res, visit) {
  const s = use(b, visit, false), e = s.entries[b.index];
  if (!Number.isInteger(b.index) || !e || !Number.isSafeInteger(b.offset) || b.offset < 0 || b.offset >= e.size) bad();
  if (s.index !== b.index) {
    const bytes = bytesOf(e.name);
    if (!bytes || hash(bytes) !== e.sha) throw new InputError('Reading data changed. Export again.', 'stale');
    s.index = b.index; s.bytes = bytes;
  }
  return { data: s.bytes.subarray(b.offset, b.offset + CHUNK).toString('base64') };
}
function preview({ entries }, res, visit) {
  const s = start(visit, entries, true);
  s.skip = conflicts(entries);
  s.index = 0;
  s.offset = 0;
  return { id: s.id, added: entries.length - s.skip.size, skipped: s.skip.size };
}
// Only the generated scratch directory ever sees an unconfirmed chunk.
// A complete file must verify before any of the reader's records is installed.
function restore(b, res, visit) {
  const s = use(b, visit, true), e = s.entries[s.index];
  if (!e || b.index !== s.index || b.offset !== s.offset || typeof b.data !== 'string' ||
      b.data.length > 700000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b.data)) bad();
  const bytes = Buffer.from(b.data, 'base64');
  if (!bytes.length || bytes.length > CHUNK || bytes.length + s.offset > e.size) bad();
  if (!s.stage) {
    fs.mkdirSync(config.dataDir, { recursive: true });
    s.stage = fs.mkdtempSync(path.join(config.dataDir, '.transfer-'));
  }
  const f = path.join(s.stage, String(s.index));
  fs.writeFileSync(f, bytes, { flag: s.offset ? 'a' : 'wx' });
  s.offset += bytes.length;
  if (s.offset === e.size) {
    const data = fs.readFileSync(f);
    if (hash(data) !== e.sha) bad();
    if (e.name.endsWith('.json')) {
      const value = record(e.name, data);
      if (!value) bad();
      // A schedule on the source machine is not permission to start external searches here.
      if (e.name === 'studio.json') for (const watch of value.watches) {
        if (!watch || typeof watch !== 'object' || Array.isArray(watch)) bad();
        watch.frequency = 'manual';
      }
      fs.writeFileSync(f, JSON.stringify(value));
    }
    s.index++; s.offset = 0;
  }
  return { next: s.index };
}
function finish(b, res, visit) {
  const s = use(b, visit, true);
  if (s.index !== s.entries.length) bad();
  const now = conflicts(s.entries);
  const refs = new Set();
  const files = s.entries.map((e, i) => {
    const file = path.join(s.stage, String(i));
    if (doc.test(e.name)) for (const img of pictures(JSON.parse(fs.readFileSync(file, 'utf8')))) refs.add(img);
    return { name: e.name, file };
  });
  if (files.some(f => photo.test(f.name) && !refs.has(f.name))) bad();
  // Install pictures before the record that refers to them. Hard links give us create-only
  // commits on Windows and Unix, even if a different window started writing after preview.
  const added = [], skipped = [];
  try {
    for (const f of files.sort((a, b) => Number(doc.test(a.name)) - Number(doc.test(b.name)))) {
      if (s.skip.has(f.name) || now.has(f.name)) { skipped.push(f.name); continue; }
      const to = target(f.name, true).file;
      fs.linkSync(f.file, to);
      added.push({ from: f.file, to });
    }
  } catch (e) {
    for (const a of added.reverse()) {
      const mine = exists(a.from), there = exists(a.to);
      if (mine && there?.ino === mine.ino && there.dev === mine.dev) fs.unlinkSync(a.to);
    }
    throw e;
  } finally { discard(s.id); }
  const result = { added: added.length, skipped: skipped.length };
  if (b.desk) {
    const kept = new Set(skipped);
    result.lessonVersions = lessonVersions(s.entries.filter(e => !kept.has(e.name)));
  }
  return result;
}

export const transferRoutes = {
  'POST /api/backup/portable/export': prepare,
  'POST /api/backup/portable/read': read,
  'POST /api/backup/portable/preview': preview,
  'POST /api/backup/portable/restore': restore,
  'POST /api/backup/portable/finish': finish,
  'POST /api/backup/portable/cancel': ({ id }, res, visit) => {
    if (sessions.get(id)?.visit === visit) discard(id);
    return { ok: true };
  },
};
