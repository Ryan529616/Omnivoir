// The conversations of the start page: with the user's own agent, about no file in particular. One JSON for each in data/desk/.
// The work goes on in the server, whatever the page does: it may open another file or be loaded again, and finds what runs by its conversation.
import fs from 'fs';
import path from 'path';
import { config } from './config.mjs';
import { InputError, checkId, newId, readJson, writeJson } from './store.mjs';
import * as lessons from './lessons.mjs';
import { workspaceOf } from './lesson-author.mjs';
import { AgentError } from './agent/proc.mjs';
import { say } from './locale.mjs';
import { begin as blank, hear } from '../web/desk-job.js';

const dir = () => path.join(config.dataDir, 'desk'), fileOf = id => path.join(dir(), checkId(id) + '.json');
const clip = (s, n) => { s = String(s ?? ''); return s.length > n ? s.slice(0, n) + '…' : s; };
const jobs = new Map(), bin = new Map(); // conversation → what runs in it; what was deleted, for as long as the server runs

/** A question whose answer never came, because the program ended meanwhile, becomes a turn like one that was stopped. */
function settle(t) { if (t?.pending && !jobs.has(t.id)) { const { q, at, model } = t.pending; t.turns.push({ id: newId(), at, question: q, answer: '', model, stopped: 'closed' }); delete t.pending; } return t; }
const read = id => settle(readJson(fileOf(id)));
const need = id => { const t = read(id); if (!t) throw new InputError('這段對話已經不在了。', 'gone'); return t; };
const save = t => { t.updatedAt = new Date().toISOString(); writeJson(fileOf(t.id), t); };
const titleOf = t => clip((t.turns[0]?.question || t.pending?.q || '').replace(/\s+/g, ' '), 90);

/** @returns {{id:string,title:string,at:string,n:number,running:boolean}[]} the newest first */
export function list() {
  let names; try { names = fs.readdirSync(dir()).filter(f => /^[a-z0-9]{6,40}\.json$/.test(f)); } catch { return []; }
  return names.map(f => { try { const t = readJson(path.join(dir(), f)); return t && { id: t.id, title: titleOf(t), at: t.updatedAt, n: t.turns.length, running: jobs.has(t.id) }; } catch { return null; } }).filter(t => t?.title).sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 200);
}
/** One conversation as the page gets it: without the agent's own session id. */
export function get(id) { const { session, pending, turns, ...t } = need(id); return { ...t, turns: turns.map(spoken), running: jobs.has(id) }; }
const spoken = t => (t.error ? { ...t, error: say(t.error) } : t);

/* ---------- what a turn made ---------- */
const states = () => new Map(lessons.ids().map(id => { try { return [id, lessons.version(id)]; } catch { return [id, '']; } }));
/** Is this name in there as a word of its own? Lessons are also written by others at the same time: only those this agent named are its work. */
const named = (id, text) => new RegExp(`(?<![a-z0-9-])${id}(?![a-z0-9-])`, 'i').test(text);
const touched = (before, text) => [...states()].filter(([id, v]) => before.get(id) !== v && named(id, text)).map(([id]) => ({ ...lessons.glance(id), fresh: !before.has(id) }));
async function finished(before, text) {
  const l = touched(before, text);
  for (const x of l) try { x.errors = (await lessons.check(x.id)).problems.filter(p => p.level === 'error').length; } catch { x.errors = 1; }
  return l;
}
const PLACE = /(?:[A-Za-z]:[\\/]|\/(?:Users|home|Volumes)\/)[^"<>|*?\n`]{1,400}?\.(?:pdf|pptx?|ppsx?)(?![\w])/gi;
/** The files an answer names by their full place and that are really there. */
function files(text) {
  const l = []; for (const [p] of text.matchAll(PLACE)) { const f = path.normalize(p); if (l.length < 8 && !l.some(x => x.path === f)) try { if (fs.statSync(f).isFile()) l.push({ path: f, name: path.basename(f) }); } catch { /* not a place on this computer */ } }
  return l;
}

/* ---------- asking ---------- */
const shown = ({ q, at, model, text, steps, asks, lessons, wait }) => ({ q, at, model, text, steps, asks, lessons, wait });
/** @param {{desk:Function, handlers:(tell:Function)=>object, broken:string}} o  the agent, what connects its questions with the page, and what is said when the reader itself fails */
async function work(t, job, q, near, o) {
  const cast = j => { hear(job, j); for (const e of job.ears) e(j); };
  for (;;) {
    const vendor = job.model.split(':')[0], turn = { id: newId(), at: new Date().toISOString(), question: q }, before = t.workspace ? null : states(); let used = '', created = '';
    cast({ job: { ...blank(q, turn.at, job.model), wait: job.wait } }); t.pending = { q, at: turn.at, model: job.model }; save(t);
    const look = () => { if (!before) return; const l = touched(before, used); if (JSON.stringify(l) !== JSON.stringify(job.lessons)) cast({ lessons: l }); }, timer = setInterval(look, 2500);
    const teach = o.teaching?.(t.id,cast,job.ctl.signal,id=>{ created=id; used+='\n'+id; },t.workspace);
    try {
      const old = !t.workspace && t.session?.vendor === vendor ? t.session : null;
      const r = await o.desk({ question: q, history: t.turns, near, model: job.model, signal: job.ctl.signal, onDelta: s => cast({ delta: s }), open: { ...o.handlers(cast), teaching:teach?.binding, key: t.id, resume: old?.id, seen: old?.turns || 0, name: say(`KG Reader：${titleOf(t)}`), onUse: raw => { used += '\n' + clip(typeof raw === 'string' ? raw : JSON.stringify(raw ?? ''), 3000); } } });
      Object.assign(turn, { answer: r.answer, ms: r.ms, model: r.model, ...(r.steps?.length && { steps: r.steps }) }); if (r.session) t.session = { vendor, id: r.session, turns: t.turns.length + 1 };
    } catch (e) { // what was done and written until then stays, and so does the agent's session: it can be told to go on
      const known = e instanceof InputError || e instanceof AgentError; if (!known) console.error(turn.at, 'desk', e);
      Object.assign(turn, { answer: job.text.trim(), ms: Date.now() - Date.parse(turn.at), model: job.model, stopped: e.code === 'cancelled' ? 'you' : 'failed', ...(e.code !== 'cancelled' && { error: known ? e.message : o.broken }) }); const steps = job.steps.slice(-60).map(({ id, ...s }) => s); if (steps.length) turn.steps = steps;
      if (e.session) t.session = { vendor, id: e.session, turns: t.turns.length + 1 }; job.wait = [];
    } finally { clearInterval(timer); teach?.dispose(); }
    const made = before ? await finished(before, used + '\n' + turn.answer) : created ? [{...lessons.glance(created),fresh:true}] : [];
    const named = t.workspace ? [] : files(turn.answer); if (made.length) turn.lessons = made; if (named.length) turn.files = named;
    delete t.pending; t.turns.push(turn); save(t); if (!job.wait.length) return;
    cast({ turn: spoken(turn) }); q = job.wait.shift();
  }
}
/** Begins with a question, or puts it behind the one that is being answered. `near`: the files the user opened last. @returns {boolean} whether it began */
export function ask(b, o) {
  const id = checkId(b.id), q = clip(b.question, config.maxDeskChars).trim(); if (!q) throw new InputError('請先輸入問題。');
  let workspace;
  if (b.workspace != null) {
    if (!o.teaching) throw new InputError('請在一般模式啟用工作區教學。');
    const ws = workspaceOf(b.workspace.id);
    if (ws.name !== b.workspace.name) throw new InputError('工作區已更名，請重新選擇。');
    workspace = {id:ws.id,name:ws.name};
  }
  const saved = read(id);
  if (saved && (saved.workspace?.id !== workspace?.id || saved.workspace?.name !== workspace?.name))
    throw new InputError('對話的工作區不同，請從工作區另開教學對話。');
  const running = jobs.get(id);
  if (running && workspace) throw new InputError('請等這次教材提案結束後，再送出下一次要求。');
  if (running) { running.wait.push(q); for (const e of running.ears) e({ wait: running.wait }); return false; }
  const t = saved || { v: 1, id, createdAt: new Date().toISOString(), turns: [], ...(workspace && {workspace}) }, near = !workspace && Array.isArray(b.near) ? b.near.slice(0,12).map(f => ({ name: clip(f?.name, 200), path: clip(f?.path, 500) })).filter(f=>f.name) : [];
  const job = { ...blank(q, new Date().toISOString(), String(b.model || '')), ears: new Set(), ctl: new AbortController() }; jobs.set(id, job);
  job.done = work(t, job, q, near, o).catch(e => console.error(new Date().toISOString(), 'desk', e)).finally(() => { jobs.delete(id); }); return true;
}
/** Tells how it goes until everything is answered, or the page stops listening. */
export async function follow(id, tell, signal) {
  const job = jobs.get(checkId(id));
  if (job) { tell({ job: shown(job) }); job.ears.add(tell); await Promise.race([job.done, new Promise(ok => signal.addEventListener('abort', ok, { once: true }))]); job.ears.delete(tell); }
  return { talk: get(id) };
}
export function stop(id) { const job = jobs.get(checkId(id)); if (job) { job.wait = []; job.ctl.abort(); } return { ok: true }; }
export function remove(id) {
  if (jobs.has(checkId(id))) throw new InputError('這段對話還在回答，先停止。'); const t = need(id); fs.rmSync(fileOf(id), { force: true }); bin.set(id, t); return { ok: true };
}
export function restore(id) { const t = bin.get(checkId(id)); if (!t) throw new InputError('已經沒辦法復原。', 'gone'); if (!readJson(fileOf(id))) writeJson(fileOf(id), t); bin.delete(id); return { ok: true }; }
