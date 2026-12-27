// What was done on another computer, shown here while the page is open: the server says which files changed, and the page fetches those it has.
import { api, calls } from './api.js';

const EVERY = 20000, json = JSON.stringify, wait = ms => new Promise(r => setTimeout(r, ms));
const same = (now, old) => [...new Set([...Object.keys(now), ...['note', 'title', 'unsure', 'dest'].filter(k => k in old)])].every(k => json(now[k]) === json(old[k]));

/** Puts `now`, the record as the server has it, into `r`, the one the page works with. What is being asked, written or drawn at this moment
 * stays as it is. `busy(list, id)`: that slip, or the note on that mark, is being written. Returns what is different: {boxes, chats, marks, slips, map}. */
export function renew(r, now, busy) {
  const did = {}, held = t => t.draft || t.job || t.wait?.length;
  for (const k of ['boxes', 'chats']) {
    const l = now[k] || [], old = new Map((r[k] || []).map(x => [x.id, x])), next = l.map(x => {
      const o = old.get(x.id); if (!o) { did[k] = true; return x; } if (o.job || same(x, o)) return o;
      const show = new Map(o.turns.map(t => [t.id, t.show])); did[k] = true; Object.assign(o, x); for (const t of o.turns) if (show.get(t.id) !== undefined) t.show = show.get(t.id); return o;
    });
    for (const o of old.values()) if (!l.some(x => x.id === o.id)) { if (held(o)) next.push(o); else did[k] = true; }
    if (did[k]) r[k] = next;
  }
  for (const k of ['marks', 'slips']) {
    const l = now[k] || [], old = new Map((r[k] || []).map(x => [x.id, x])), stay = o => busy(k, o.id), next = l.map(x => { const o = old.get(x.id); if (o && (same(x, o) || (k === 'slips' && stay(o)))) return o; did[k] = true; return x; });
    for (const o of old.values()) if (!l.some(x => x.id === o.id)) { if (stay(o)) next.push(o); else did[k] = true; }
    if (did[k]) r[k] = next;
  }
  if (now.map && json(now.map) !== json(r.map)) { r.map = now.map; did.map = true; }
  return did;
}

/** @param {object} o  files(): [{d, r}] the files the page has, fetch(d): the record of one, came(d, r, now), shelves(): promise of false when it is not a good moment, lessons(), home() */
export function setupSync(o) {
  let n = 0, on = false, timer = 0, at = 0, busy = false, later = { docs: new Set(), shelves: false, lessons: false };
  async function ask(look) {
    clearTimeout(timer); if (busy) return; busy = true; at = Date.now(); let first = false;
    try {
      const r = await api('news', { n, ...(look && n && { look: true }) }); first = !n; on = r.on; n = r.n;
      if (!first) { for (const s of r.docs) later.docs.add(s); later.shelves ||= r.shelves; later.lessons ||= r.lessons; } await use();
    } catch (e) { if (e.code !== 'offline') { if (e.code !== 'x') console.warn(e); else on = false; } } finally { busy = false; }
    if (first && on) return ask(true); if (on && !document.hidden) timer = setTimeout(ask, EVERY);
  }
  async function use() {
    if (later.docs.size) {
      const l = later.docs, left = new Set(); // forgotten only when all went well
      for (const { d, r } of o.files()) {
        if (d.kind === 'lesson' ? !l.size : !l.has(d.sha256)) continue; let ok = false;
        // the answer of the server is only good when nothing was changed here while it was on its way
        for (let i = 0; i < 4 && !ok; i++) { const c = calls.n, now = await o.fetch(d); if (calls.n === c && !calls.open) { o.came(d, r, now || { sha256: d.sha256 }); ok = true; } else await wait(700); }
        if (!ok) left.add(d.sha256);
      }
      later.docs = left; o.home();
    }
    if (later.shelves && await o.shelves() !== false) later.shelves = false; if (later.lessons) { later.lessons = false; o.lessons(); }
  }
  const back = () => { if (document.hidden) return; const ago = Date.now() - at; if (ago > 4000) ask(true); else if (on) { clearTimeout(timer); timer = setTimeout(ask, 4000 - ago, true); } };
  addEventListener('focus', back); document.addEventListener('visibilitychange', back); ask();
  return { now: () => ask(true) };
}
