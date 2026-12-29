// The concepts of lessons, so that the lessons of a workspace can be looked up by idea. A model only says which facts of a lesson belong to
// which concept: the words that are shown are always those of the lesson. There is one file for each lesson (data/concepts/<id>.json), so one
// that lies in two workspaces is read once, and the concepts of a workspace are nothing but those of the lessons that are in it now.
import path from 'path';
import crypto from 'crypto';
import { config } from './config.mjs';
import { InputError, readJson, writeJson } from './store.mjs';
import * as lessons from './lessons.mjs';
import { context, fill, many } from '../web/lesson-core.js';

export const ROLES = ['is', 'says', 'limits', 'example', 'uses', 'asks'];
const PART = { facts: 120, chars: 30000 }, KNOWN = 300, MOST = 1000;
const line = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const fileOf = id => { lessons.dirOf(id); return path.join(config.dataDir, 'concepts', id + '.json'); };
const kept = id => { const f = readJson(fileOf(id)); return Array.isArray(f?.list) ? f : null; };
/** The lessons that are asked for, each once. */
const peers = ids => { if (!Array.isArray(ids) || ids.length > MOST) throw new InputError('教材的清單不對。'); return [...new Set(ids)].filter(id => fileOf(id)); };
const usable = base => many(base.facts).filter(f => f?.id && (f.zh || f.en || f.tex));
/** Changes with the words of the facts, and with nothing else. */
export const sign = base => crypto.createHash('sha256').update(JSON.stringify(usable(base).map(f => [f.id, f.zh, f.en, f.tex, f.if]))).digest('hex').slice(0, 16);
const bare = s => line(s, 200).normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}+*]/gu, '');
/** Short names say too little to join two concepts by one of their other names. */
const tells = s => s.length >= (/^[\x20-\x7e]+$/.test(s) ? 3 : 2);

/** Whether a concept is the one a group is about: the same English name, the same name unless the English ones differ, or one is known under the other's name. */
function same(g, c) {
  const n = bare(c.name), e = bare(c.en), also = c.also.map(bare).filter(tells);
  if (e && g.ens.has(e)) return true; if (n && g.names.has(n)) return !e || !g.ens.size;
  return [n, e].some(x => x && tells(x) && g.also.has(x)) || also.some(x => g.names.has(x) || g.ens.has(x));
}
function join(groups, c) {
  let g = groups.find(g => same(g, c)); if (!g) groups.push(g = { name: c.name, en: '', names: new Set(), ens: new Set(), also: new Set(), others: new Map(), docs: [] });
  g.en ||= c.en; g.names.add(bare(c.name)); if (c.en) g.ens.add(bare(c.en)); for (const a of c.also) if (tells(bare(a))) g.also.add(bare(a));
  for (const a of [c.name, c.en, ...c.also]) if (a && !g.others.has(bare(a))) g.others.set(bare(a), a);
  return g;
}

const keyOf = c => bare(c.name) + ' ' + bare(c.en);
/** The facts of a lesson as the model gets them, in parts that fit into one call. */
function partsOf(base, cx, most = PART) {
  const parts = []; let size = 0;
  for (const f of usable(base)) { const x = { id: f.id, type: f.t, text: [fill(f.zh || f.en, 'zh', cx, { miss: () => '…' }), f.tex, f.if && `[if: ${f.if.zh || f.if.en}]`].filter(Boolean).join(' ') }; if (!parts.length || parts.at(-1).length >= most.facts || size + x.text.length > most.chars) { parts.push([]); size = 0; } parts.at(-1).push(x); size += x.text.length; }
  return parts;
}
/** What was answered about some facts: only those that are there, each once. */
const good = (l, there) => { const seen = new Set(); return many(l).filter(x => there.has(x?.id) && !seen.has(x.id) && seen.add(x.id)).map(x => ({ f: x.id, role: ROLES.includes(x.role) ? x.role : 'says' })); };
/** The lessons that have been read, and the concepts that some of them have not been asked about: a name can come up only after a lesson was read. */
function gaps(ids) {
  const read = [], groups = [];
  for (const id of peers(ids)) { let base; try { ({ base } = lessons.raw(id)); } catch { continue; } const k = kept(id); if (k?.text !== sign(base)) continue; read.push({ id, base, k, seen: new Set(many(k.seen)) }); for (const c of k.list) { const g = join(groups, c); (g.keys ||= new Set()).add(keyOf(c)); (g.in ||= new Set()).add(id); } }
  const open = (g, d) => !g.in.has(d.id) && ![...g.keys].some(k => d.seen.has(k)); return { read, open, groups: groups.filter(g => read.some(d => open(g, d))) };
}

/** What the lessons say, by concept: those that most of them speak about come first. `apart`: they have not been compared with each other yet. */
export function gather({ ids }) {
  const docs = [], groups = [], apart = gaps(ids).groups.length > 0;
  for (const id of peers(ids)) {
    let base; try { ({ base } = lessons.raw(id)); } catch { continue; }
    const facts = usable(base), by = new Map(facts.map(f => [f.id, f])), k = kept(id), cx = context(base), words = (s, l) => fill(s, l, cx, { miss: () => '…' });
    docs.push({ id, title: base.title, facts: facts.length, chars: facts.reduce((n, f) => n + (f.zh || f.en || '').length + (f.tex || '').length, 0), at: k?.at || '', old: !!k && k.text !== sign(base) });
    for (const c of k?.list || []) {
      const says = c.facts.filter(x => by.has(x.f)).map(x => { const f = by.get(x.f); return { f: f.id, role: x.role, ...(f.tex ? { tex: f.tex } : { zh: words(f.zh || f.en, 'zh'), en: words(f.en || f.zh, 'en') }), ...(f.if && { if: { zh: words(f.if.zh || f.if.en, 'zh'), en: words(f.if.en || f.if.zh, 'en') } }) }; });
      if (!says.length) continue; const g = join(groups, c), d = g.docs.find(d => d.id === id); if (d) d.says.push(...says.filter(x => !d.says.some(y => y.f === x.f))); else g.docs.push({ id, says });
    }
  }
  const sum = g => g.docs.reduce((n, d) => n + d.says.length, 0);
  for (const g of groups) for (const d of g.docs) d.says.sort((a, b) => ROLES.indexOf(a.role) - ROLES.indexOf(b.role));
  return { docs, apart, list: groups.sort((a, b) => b.docs.length - a.docs.length || sum(b) - sum(a)).map(g => ({ name: g.name, en: g.en, also: [...g.others.values()].filter(a => bare(a) !== bare(g.name) && bare(a) !== bare(g.en)).slice(0, 6), docs: g.docs })) };
}

/** Reads one lesson. `ids`: the lessons it lies with, whose concepts keep their names when this one is about them too. `ask`: the model. */
export async function make({ id, ids, model }, ask, signal) {
  const { base } = lessons.raw(id), facts = usable(base), cx = context(base), text = sign(base); if (!facts.length) throw new InputError('這份教材還沒有內容。');
  const known = new Map(), all = [], know = c => known.set(keyOf(c), { name: c.name, en: c.en }); for (const x of peers(ids || [])) if (x !== id) for (const c of kept(x)?.list || []) know(c);
  let by = '';
  for (const part of partsOf(base, cx)) {
    const r = await ask({ title: base.title?.zh || base.title?.en || id, facts: part, known: [...known.values()].slice(-KNOWN), model, signal }), there = new Set(part.map(f => f.id)); by = r.model;
    for (const c of r.concepts) {
      const name = line(c.name, 60), en = line(c.en, 80), also = [...new Set(many(c.also).map(a => line(a, 60)))].filter(a => a && a !== name && a !== en).slice(0, 6), own = good(c.facts, there);
      if (!name || !own.length) continue; const old = all.find(o => keyOf(o) === keyOf({ name, en }));
      if (old) { old.facts.push(...own.filter(x => !old.facts.some(y => y.f === x.f))); old.also = [...new Set([...old.also, ...also])].slice(0, 6); } else all.push({ name, en, also, facts: own }); know({ name, en });
    }
  }
  if (!all.length) throw new InputError('這次沒有整理出概念，可以再試一次。', 'format');
  writeJson(fileOf(id), { v: 1, at: new Date().toISOString(), model: by, text, list: all }); return { id, concepts: all.length };
}

/** Asks of the lessons that have been read what they say about the concepts that came up in the others. Several lessons go into one call. */
export async function link({ ids, model }, ask, signal) {
  const { read, open, groups } = gaps(ids); if (!groups.length) return { links: 0 };
  const names = groups.slice(0, KNOWN), calls = []; let size = 0, links = 0;
  for (const d of read) if (names.some(g => open(g, d))) for (const facts of partsOf(d.base, context(d.base))) { const n = facts.reduce((a, f) => a + f.text.length, 0); if (!calls.length || size + n > PART.chars) { calls.push([]); size = 0; } calls.at(-1).push({ d, facts }); size += n; }
  const found = new Map(read.map(d => [d.id, []]));
  for (const part of calls) {
    const r = await ask({ lessons: part.map((p, n) => ({ n, title: p.d.base.title?.zh || p.d.base.title?.en || p.d.id, facts: p.facts })), concepts: names.map((g, n) => ({ n, name: g.name, en: g.en, missing: part.flatMap((p, i) => (open(g, p.d) ? [i] : [])) })).filter(c => c.missing.length), model, signal });
    for (const x of r.links) {
      const p = part[x.lesson], g = names[x.concept]; if (!p || !g || !open(g, p.d)) continue; const own = good(x.facts, new Set(p.facts.map(f => f.id))); if (!own.length) continue;
      const l = found.get(p.d.id), old = l.find(c => c.name === g.name && c.en === g.en); if (old) old.facts.push(...own.filter(y => !old.facts.some(z => z.f === y.f))); else { l.push({ name: g.name, en: g.en, also: [], facts: own }); links++; }
    }
  }
  for (const d of read) { const now = kept(d.id); if (now?.text !== d.k.text || now.at !== d.k.at) continue; writeJson(fileOf(d.id), { ...now, seen: [...new Set([...d.seen, ...names.filter(g => open(g, d)).flatMap(g => [...g.keys])])], list: [...now.list, ...found.get(d.id)] }); }
  return { links };
}
