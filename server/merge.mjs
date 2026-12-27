// Two computers, one set of notes. Every question, mark, slip, workspace and file in a workspace counts by itself: the later change of it
// wins, and what was removed leaves the time of its removal behind, so that it does not come back from the other computer. The times are in
// `log` of a record: {'m/<id>': 1766650000000}, below zero for something that was removed. An item without an entry counts from when it was
// made. Merging gives the same whichever side begins and however often it is done. What was asked in private never takes part.
const LISTS = { doc: [['b', 'boxes', 'turns'], ['c', 'chats', 'turns'], ['m', 'marks'], ['s', 'slips']], shelves: [['w', 'list', 'items']] };
const HERE = { doc: ['session', 'unsaved'], shelves: ['path', 'away'] }; // only of this computer
const canon = v => (Array.isArray(v) ? v.map(canon) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).filter(k => v[k] !== undefined).sort().map(k => [k, canon(v[k])])) : v);
const text = v => JSON.stringify(canon(v)) || '', same = (a, b) => text(a) === text(b);
/** Of two states from the same moment the one that says more, such as the one with a note. Both computers choose the same one. */
const richer = (a, b) => { const x = text(a), y = text(b); return x.length === y.length ? x > y : x.length > y.length; };
const born = v => Date.parse(v?.at || v?.createdAt || '') || 0, name = x => x.id || x.sha, hidden = x => x?.mode === 'private';
const without = (o, keys) => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)));

/** An item as the other computer may see it, and whether it may at all. */
const shown = x => (x.alts ? { ...x, alts: x.alts.filter(a => !hidden(a)) } : x);
const secret = (x, kids) => hidden(x) || (!!kids && x[kids]?.length > 0 && x[kids].every(hidden));
const openMap = m => { if (!m) return null; const { old, ...top } = m; return top.private ? (old && !old.private ? old : null) : { ...top, ...(old && !old.private && { old }) }; };

/** A record without what was asked in private. null: nothing else is in it, and nothing was ever removed. */
export function open(rec) {
  const { map: any, log = {}, ...rest } = rec, map = openMap(rec.map), off = new Set(), pub = (p, l) => (l || []).filter(x => { const no = secret(x, 'turns') || !x.turns.length; if (no) off.add(`${p}/${x.id}`); return !no; }).map(x => ({ ...without(x, HERE.doc), turns: x.turns.filter(t => { if (hidden(t)) off.add(`${p}/${x.id}/${t.id}`); return !hidden(t); }).map(shown) }));
  const r = { ...rest, ...(map && { map }), boxes: pub('b', rec.boxes), ...(rec.chats && { chats: pub('c', rec.chats) }) }, l = Object.fromEntries(Object.entries(log).filter(([k]) => !off.has(k) && !off.has(k.split('/').slice(0, 2).join('/'))));
  if (Object.keys(l).length) r.log = l;
  return full(r) || r.saved || Object.values(l).some(s => s < 0) ? r : null;
}
/** Is there anything to see in it? */
export const full = r => !!(r?.boxes?.length || r?.chats?.length || r?.marks?.length || r?.slips?.length || r?.map);

/** Every item by its key: `s` when it last changed, `gone`, `v` what the other computer sees, `raw` what lies here, `off` when it is private. */
function items(rec, kind) {
  const log = rec?.log || {}, m = new Map(), put = (k, x, kids, up) => { const s = log[k] ?? born(x), raw = kids ? without(x, [kids]) : x; m.set(k, { s: Math.abs(s), gone: s < 0, raw, v: shown(without(raw, HERE[kind])), up, off: secret(x, kids) || (up && m.get(up).off && hidden(m.get(up).raw)) }); };
  for (const [p, list, kids] of LISTS[kind]) for (const x of rec?.[list] || []) { const k = `${p}/${name(x)}`; put(k, x, kids); if (kids) for (const y of x[kids] || []) put(`${k}/${name(y)}`, y, null, k); }
  const map = kind === 'doc' && openMap(rec?.map); if (map) m.set('map', { s: log.map ?? born(map), v: map, raw: map });
  for (const [k, s] of Object.entries(log)) if (s < 0 && !m.has(k)) { const up = k.split('/'); m.set(k, { s: -s, gone: true, ...(up.length > 2 && { up: up.slice(0, 2).join('/') }) }); }
  return m;
}
/** Writes down in `rec.log` what is different from `old`, the record as it was until now. */
export function mark(old, rec, kind = 'doc', now = Date.now()) {
  const log = { ...(rec.log || old?.log) }, was = items(old, kind), is = items({ ...rec, log: {} }, kind), later = (...t) => Math.max(now, ...t.map(x => x + 1));
  for (const [k, x] of is) {
    if (x.off) { delete log[k]; continue; }
    const o = was.get(k), t = log[k]; if (!o?.raw || o.off) { if (t !== undefined) log[k] = later(Math.abs(t)); } else if (!same(o.v, x.v)) log[k] = later(o.s);
  }
  for (const [k, o] of was) {
    if (!o.raw || o.off || o.up || is.has(k) || k === 'map') continue; // a map is only ever covered by another one
    // everything that was in it goes at the same moment, each by itself: what was asked in it elsewhere, and is not known here yet, stays
    const kids = [...was].filter(([, y]) => y.up === k && y.raw && !y.off), t = -later(o.s, ...kids.map(([, y]) => y.s)); log[k] = t; for (const [i] of kids) log[i] = t;
  }
  for (const [k, o] of was) if (o.up && o.raw && !o.off && !is.has(k) && is.has(o.up)) log[k] = -later(o.s);
  for (const k of Object.keys(log)) if (log[k] >= 0 && !is.has(k)) delete log[k];
  if (Object.keys(log).length) rec.log = log; else delete rec.log; return rec;
}

/** The two of them together, as a new record: `mine` with what `theirs` has later. */
export function merge(mine, theirs, kind = 'doc') {
  const A = items(mine, kind), B = items(theirs, kind), all = new Map(A), from = new Set(), keys = [...new Set([...A.keys(), ...B.keys()])];
  for (const k of [...keys.filter(k => k.split('/').length < 3), ...keys.filter(k => k.split('/').length > 2)]) {
    const a = A.get(k), b = B.get(k), up = (a || b).up; if (a?.off || b?.off) continue;
    const first = !b || (!!a && (a.s !== b.s ? a.s > b.s : a.gone !== b.gone ? a.gone : same(a.v, b.v) || richer(a.v, b.v))); let [w, l] = first ? [a, b] : [b, a];
    // it went together with what it was in, and that was changed later somewhere else and lives on: so does this
    const lid = w.gone && up && !all.get(up)?.gone && (w === a ? A : B).get(up); if (lid?.gone && lid.s === w.s) { if (!l) { all.delete(k); continue; } [w, l] = [l, w]; }
    if (!b) continue; // only here
    const at = w.raw ? w : l?.raw ? l : null; // the place of something removed is kept as long as something newer lies in it
    let raw = at && (at === a ? a.raw : kept(b.raw, a?.raw, kind)); if (kind === 'shelves' && at === a && raw && !raw.path && b.raw?.path) raw = { ...raw, away: b.raw.path };
    all.set(k, { ...w, ...(at && { raw, v: at.v }) }); if (w === b) from.add(k);
  }
  const own = mine?.map; if (own?.private && own.old?.private) { all.delete('map'); from.delete('map'); } // both places are taken, and what is in them is nowhere else
  const base = { ...(mine || without(theirs, ['log', 'saved', 'map', ...LISTS[kind].map(l => l[1])])) }, log = {}, kids = new Map();
  for (const [k, x] of all) if (x.up && !x.gone && x.raw && all.get(x.up)?.raw) kids.set(x.up, [...(kids.get(x.up) || []), k]);
  const there = (k, x) => !!x.raw && (!x.gone || kids.has(k)), sorted = l => l.sort((a, b) => born(a) - born(b) || (name(a) < name(b) ? -1 : 1));
  for (const [p, list, inner] of LISTS[kind]) {
    const keys = [...all.keys()].filter(k => k.startsWith(p + '/') && k.split('/').length === 2 && there(k, all.get(k))), l = keys.map(k => {
      const x = all.get(k); if (!inner) return x.raw; const ks = kids.get(k) || [], news = ks.some(i => from.has(i)); const r = { ...x.raw, [inner]: sorted(ks.map(i => all.get(i).raw)) }; if (news) delete r.session; return r;
    });
    if (l.length || base[list] || list === 'boxes' || list === 'list') base[list] = sorted(l);
  }
  for (const [k, x] of all) { if (x.off || (x.up && !all.has(x.up))) continue; if (x.gone) log[k] = -x.s; else if (x.s !== born(x.v)) log[k] = x.s; }
  if (from.has('map')) { const m = all.get('map').raw; base.map = !own ? m : own.private ? { ...own, old: m } : own.old && (own.old.private || (!m.old && own.at === m.at)) ? { ...m, old: own.old } : m; }
  if (Object.keys(log).length) base.log = log; else delete base.log;
  return kind === 'doc' ? once(base) : base;
}
/** An item of the other computer as it is kept here, with what only this one knows of it. Where its file lies there is only a hint. */
function kept(raw, mine, kind) {
  const r = without(raw, HERE[kind]); if (kind === 'shelves') { const far = raw.path || mine?.away || raw.away; if (mine?.path) r.path = mine.path; else if (far) r.away = far; return r; }
  for (const k of HERE.doc) if (mine?.[k] !== undefined) r[k] = mine[k]; if (mine?.alts?.some(hidden)) r.alts = [...r.alts || [], ...mine.alts.filter(hidden)]; return r;
}
/** The same words marked on both, or read back from a PDF on both: one mark is enough. Both computers come to the same one. */
function once(rec) {
  const near = (a, b) => a.page === b.page && a.color === b.color && a.rects?.length === b.rects?.length && a.rects.length > 0 && a.rects.every((r, i) => r.every((n, j) => Math.abs(n - b.rects[i][j]) < 1)), l = [...(rec.marks || [])].sort((a, b) => !!b.note - !!a.note || (a.id < b.id ? -1 : 1)), off = new Set();
  l.forEach((a, i) => { if (!off.has(a)) for (const b of l.slice(i + 1)) if (!off.has(b) && !a.a && !b.a && near(a, b) && (!b.note || b.note === a.note)) off.add(b); });
  if (off.size) { rec.log ??= {}; for (const m of off) rec.log['m/' + m.id] = -(Math.abs(rec.log['m/' + m.id] ?? born(m)) + 1); rec.marks = rec.marks.filter(m => !off.has(m)); }
  return rec;
}
export { same };
