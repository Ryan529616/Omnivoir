// Papers that plugins propose, each with a line that says what is surprising in it. Choosing a new list takes minutes and goes on when the page is
// closed or loaded again. What a plugin gives is cut to size here, and only addresses with https are passed on. The full text comes from arXiv only.
import { InputError } from './store.mjs';
import { ARXIV, fetchPdf } from './arxiv.mjs';
import { say } from './locale.mjs';
import * as plugins from './plugins.mjs';

const MARKS = ['read', 'dismissed', 'liked'], LONG = 45 * 60000;
const text = (s, n) => (typeof s === 'string' ? s.replace(/[\x00-\x08\x0b-\x1f\x7f]/g, ' ').trim().slice(0, n) : '');
function clean(from, p) {
  const id = text(p?.id, 300), title = text(p?.title, 400), hook = text(p?.hook, 200); if (!id || !title || !hook) return [];
  return [{ id: `${from}:${id}`, title, hook, why: text(p.why, 1200), venue: text(p.venue, 60), authors: text(p.authors, 600), abstract: text(p.abstract, 8000), arxiv: ARXIV.test(p.arxiv) ? p.arxiv : '', url: /^https:\/\/[^\s\\]{4,500}$/.test(p.url) ? p.url : '', place: text(p.place, 40), free: p.free === true, mark: MARKS.includes(p.mark) ? p.mark : null, day: /^\d{4}-\d\d-\d\d$/.test(p.day) ? p.day : '' }];
}
let job = null; // {from, state: busy | done | failed | stopped, text, part, added, error}, the last one stays until the next
const shown = () => (job ? { from: job.from, n: job.n, state: job.state, text: job.text, part: job.part, added: job.added, error: job.error } : null);

/** All lists, in the order of the plugins. One that does not answer does not keep the others back. */
export async function list() {
  const got = await Promise.all(plugins.giving('papers').map(async ({ id, name, gives }) => {
    const me = { id, name, settings: gives.includes('settings') };
    try { const r = await plugins.call(id, 'papers.list'); return { ...me, needs: r?.needs === 'settings', note: text(r?.note, 200), rows: (Array.isArray(r?.papers) ? r.papers : []).slice(0, 500).flatMap(p => clean(id, p)) }; } catch (e) { return { ...me, rows: [], error: say(e.message) }; }
  }));
  return { from: got.map(({ rows, ...x }) => x), rows: got.flatMap(x => x.rows), job: shown() };
}
const split = id => { const i = String(id).indexOf(':'); return [String(id).slice(0, i), String(id).slice(i + 1)]; };
export async function mark(b) { if (b.mark !== null && !MARKS.includes(b.mark)) throw new InputError('格式不對。'); const [from, id] = split(b.id); await plugins.call(from, 'papers.mark', { id, mark: b.mark }); return {}; }
/** The paper was opened, here or at its publisher. */
export async function opened(b) { const [from, id] = split(b.id); await plugins.call(from, 'papers.opened', { id }); return {}; }
export async function pdf(b) {
  const [from] = split(b.id), r = await plugins.call(from, 'papers.list'), p = (Array.isArray(r?.papers) ? r.papers : []).flatMap(p => clean(from, p)).find(p => p.id === b.id);
  if (!p) throw new InputError('清單上沒有這一篇。', 'gone'); if (!p.arxiv) throw new InputError('這一篇沒有可以直接讀的全文。');
  const f = await fetchPdf(p.arxiv, p.title); await opened(b).catch(() => { }); return f;
}

/** Starts a new list and returns at once; `now` says how far it is. */
export function more(b) {
  if (job?.state === 'busy') throw new InputError('已經在挑了。', 'busy'); if (!plugins.giving('papers').some(x => x.id === b.from)) throw new InputError('找不到這個插件。', 'gone');
  const stop = new AbortController(), me = job = { from: b.from, n: (job?.n || 0) + 1, state: 'busy', text: '', part: 0, added: 0, error: '', stop };
  plugins.call(b.from, 'papers.more', {}, { signal: stop.signal, model: String(b.model || ''), ms: LONG, step: s => { me.text = s.text; if (s.part !== null) me.part = s.part; } })
    .then(r => { me.state = 'done'; me.added = Math.max(0, Math.trunc(r?.added) || 0); }, e => { me.state = e.code === 'cancelled' ? 'stopped' : 'failed'; me.error = say(e.message); });
  return { job: shown() };
}
export const now = () => ({ job: shown() });
export const stop = () => { if (job?.state === 'busy') job.stop.abort(); return now(); };
