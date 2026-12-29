// Plugins: programs of their own that give the reader something to show. The reader starts one with the Node.js it runs on itself, talks with it over
// standard input and output, and draws everything itself: nothing of a plugin runs in the page. public/docs/plugins.md has the form of the talk.
// A plugin can ask the reader's own model only while it does something the reader pressed a button for.
import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import { config } from './config.mjs';
import { InputError, readJson, writeJson } from './store.mjs';
import { language, say } from './locale.mjs';
import * as agent from './agent/index.mjs';

export const API = 1, MANIFEST = 'kgr-plugin.json', GIVES = ['papers', 'settings'];
const LIST = path.join(config.dataDir, 'plugins.json'), ID = /^[a-z][a-z0-9-]{1,30}$/;
const LIMIT = { line: 8 * 1024 * 1024, start: 15000, call: 20000, stop: 4000, idle: config.pluginIdleMs, asks: 80, atOnce: 3, system: 12000, prompt: 400000, schema: 8000 };
const lost = m => new InputError(m, 'plugin'), clip = (s, n) => (typeof s === 'string' ? s.slice(0, n) : '');
/** The language as plugins are told: zh is Traditional Chinese. */
const tongue = () => (language() === 'zh' ? 'zh-Hant' : language());
/** A text of a manifest: one for all, or one for each language. */
const inTongue = (t, n) => clip(typeof t === 'string' ? t : t?.[tongue()] ?? t?.en, n);

/* ---------- what is installed ---------- */
const stored = () => (readJson(LIST)?.list || []).filter(x => ID.test(x?.id) && typeof x.folder === 'string');
const keep = list => writeJson(LIST, { v: 1, list });
export const dataOf = id => path.join(config.dataDir, 'plugins', id);
/** What a folder says it is. Throws, in words for the reader, when it is no plugin or one for another reader. */
function manifest(folder) {
  let m; try { m = JSON.parse(fs.readFileSync(path.join(folder, MANIFEST), 'utf8').slice(0, 65536)); } catch { throw lost('這個資料夾裡沒有插件。'); }
  if (!ID.test(m?.id) || !clip(m.name, 40).trim() || !/^[\w.+-]{1,30}$/.test(m.version) || typeof m.main !== 'string' || !Array.isArray(m.gives)) throw lost('這個插件的說明檔不完整。');
  if (m.api !== API) throw lost(m.api > API ? '這個插件要比較新的 KG Reader。' : '這個插件太舊，這一版 KG Reader 不能用。');
  const root = fs.realpathSync(folder); let main; try { main = fs.realpathSync(path.join(root, m.main)); } catch { } if (!main || !main.startsWith(root + path.sep)) throw lost('這個插件的說明檔不完整。');
  return { id: m.id, name: clip(m.name, 40).trim(), version: m.version, gives: GIVES.filter(g => m.gives.includes(g)), about: inTongue(m.about, 300), sends: inTongue(m.sends, 400), root, main };
}
function look({ id, folder, on }) {
  try { const m = manifest(folder); if (m.id !== id) throw lost('這個資料夾裡現在是另一個插件。'); return { ...m, folder, on, trouble: live.get(id)?.failed || '' }; } catch (e) { return { id, name: id, version: '', gives: [], about: '', sends: '', folder, on, broken: true, trouble: e.code === 'plugin' ? e.message : '讀不到這個插件。' }; }
}
export const all = () => ({ list: stored().map(look).map(({ root, main, ...x }) => ({ ...x, trouble: say(x.trouble), data: dataOf(x.id) })) });
/** Those that are on and give this. */
export const giving = what => stored().filter(x => x.on).map(look).filter(x => x.gives.includes(what));

/** Takes a folder in. The plugin has to start once, so that one that cannot work is not kept. */
export async function add(b) {
  const folder = clip(b.folder, 260).trim().replace(/^"|"$/g, ''); if (!path.isAbsolute(folder)) throw new InputError('請給完整的資料夾路徑。');
  const m = manifest(folder), old = stored(); end(m.id); keep([...old.filter(x => x.id !== m.id), { id: m.id, folder: m.root, on: true }]);
  try { await up(m.id).ready; } catch (e) { keep(old); end(m.id); throw e; }
  return { ...all(), added: m.id };
}
const one = id => { const l = stored(), x = l.find(x => x.id === id); if (!x) throw new InputError('找不到這個插件。', 'gone'); return [l, x]; };
export async function change(b) { const [l, x] = one(b.id); x.on = b.on === true; end(x.id); keep(l); if (x.on) try { await up(x.id).ready; } catch { } return all(); } // what is wrong stands in the list
/** Out of the list. Its folder and what it kept are left alone. */
export function remove(b) { const [l, x] = one(b.id); end(x.id); keep(l.filter(y => y !== x)); return all(); }

/* ---------- the running ones ---------- */
const live = new Map();
/** Node.js can keep a program to its own folders and from starting others. That is a fence and no wall: the network stays open, and SQLite does not ask it. */
const has = f => process.allowedNodeEnvironmentFlags.has(f);
const fence = (root, data) => [root, data].flatMap(d => [`--allow-fs-read=${d}`, `--allow-fs-read=${path.join(d, '*')}`]).concat(`--allow-fs-write=${data}`, `--allow-fs-write=${path.join(data, '*')}`, ...(has('--allow-net') ? ['--allow-net'] : []));
/** Of the surroundings only what Node.js needs, so no keys or tokens that stand in there. */
const around = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => /^(SystemRoot|windir|TEMP|TMP|TMPDIR|HTTPS?_PROXY|NO_PROXY|NODE_EXTRA_CA_CERTS|LANG|TZ)$/i.test(k)));

function up(id) {
  const old = live.get(id); if (old && (!old.failed || Date.now() - old.at < 20000)) return old;
  const it = look(one(id)[1]), me = { id, name: it.name, calls: new Map(), n: 0, failed: '', at: Date.now(), p: null }; if (it.broken) throw lost(it.trouble); if (!has('--permission')) throw lost('插件要 Node.js 22.13 以上。');
  live.set(id, me); const data = dataOf(id); fs.mkdirSync(data, { recursive: true });
  const p = me.p = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', '--permission', ...fence(it.root, fs.realpathSync(data)), it.main], { cwd: data, env: { ...around(), KGR_PLUGIN: String(API) }, stdio: 'pipe', windowsHide: true });
  let err = '', out = '';
  me.fail = (why, message) => { if (me.failed || me.ended) return; me.failed = message; me.at = Date.now(); console.error(new Date().toISOString(), 'plugin', id, why, err.trim()); p.kill(); for (const c of [...me.calls.values()]) c.no(lost(message)); };
  p.stderr.on('data', d => { err = (err + d).slice(-1500); }); p.stdin.on('error', () => { });
  p.on('error', e => me.fail(e.message, `${it.name} 啟動不了。`)); p.on('exit', c => { me.fail('ended with ' + c, `${it.name} 自己結束了。`); if (me.ended && live.get(id) === me) live.delete(id); });
  p.stdout.setEncoding('utf8').on('data', d => {
    out += d; if (out.length > LIMIT.line) return me.fail('too much on one line', `${it.name} 給的資料太多。`);
    for (let i; (i = out.indexOf('\n')) >= 0;) { const line = out.slice(0, i); out = out.slice(i + 1); let m; try { m = JSON.parse(line); } catch { continue; } if (m && typeof m === 'object') took(me, m); }
  });
  me.ready = put(me, 'start', { data, reader: config.version }, { ms: LIMIT.start }).then(r => { if (r?.api !== API) { me.fail('speaks ' + r?.api, `${it.name} 和這一版 KG Reader 不合。`); throw lost(me.failed); } });
  me.ready.catch(() => { }); return me;
}
/** Ends one: its input closes, which it takes as the end. */
function end(id) { const me = live.get(id); if (!me) return; live.delete(id); me.ended = true; clearTimeout(me.idle); for (const c of [...me.calls.values()]) c.no(lost(`${me.name} 關掉了。`)); me.p?.stdin.end(); setTimeout(() => me.p?.kill(), 2000).unref(); }
const tell = (me, o) => { if (me.p.stdin.writable) me.p.stdin.write(JSON.stringify(o) + '\n'); };

function put(me, name, what, { signal, step, model, ms = LIMIT.call } = {}) {
  if (me.failed) return Promise.reject(lost(me.failed)); clearTimeout(me.idle);
  return new Promise((ok, no) => {
    const n = ++me.n, over = new AbortController(), c = { step, model, asks: 0, line: [], busy: 0, over: over.signal };
    const done = fn => v => { if (!me.calls.delete(n)) return; clearTimeout(c.late); signal?.removeEventListener('abort', stop); over.abort(); if (!me.calls.size && !me.ended && !me.failed) (me.idle = setTimeout(() => end(me.id), LIMIT.idle)).unref(); fn(v); };
    c.ok = done(ok); c.no = done(e => no(c.fault || e)); me.calls.set(n, c);
    /** Told to stop, it gets a moment to do so. */
    const stop = () => { tell(me, { stop: n }); over.abort(); c.fault = new InputError('已停止。', 'cancelled'); clearTimeout(c.late); c.late = setTimeout(() => me.fail('did not stop', `${me.name} 沒有回應。`), LIMIT.stop); };
    c.late = setTimeout(() => me.fail(`no answer to ${name}`, `${me.name} 沒有回應。`), ms);
    if (signal?.aborted) return stop(); signal?.addEventListener('abort', stop, { once: true });
    tell(me, { call: n, name, with: what, language: tongue() });
  });
}
function took(me, m) {
  if (m.reply) { const c = me.calls.get(m.reply); if (!c) return; return m.error ? c.no(lost(`${me.name}：${clip(m.error, 300)}`)) : c.ok(m.ok); }
  if (m.step) return me.calls.get(m.step)?.step?.({ text: clip(m.text, 120), part: Number.isFinite(m.part) ? Math.min(1, Math.max(0, m.part)) : null });
  if (m.ask) { const c = me.calls.get(m.for); if (!c) return tell(me, { answer: m.ask, error: 'This call is over.' }); c.line.push(m); next(me, c); }
}
/** Questions for the model, a few at a time. What went wrong with the sign-in or the plan is said to the reader as it is, not as the plugin repeats it. */
function next(me, c) {
  while (c.busy < LIMIT.atOnce && c.line.length) {
    const m = c.line.shift(), no = error => tell(me, { answer: m.ask, error }), schema = m.schema && typeof m.schema === 'object' && !Array.isArray(m.schema) && m.schema.type === 'object' ? m.schema : null;
    if (!c.model || c.over.aborted) { no('The model cannot be asked now.'); continue; } if (++c.asks > LIMIT.asks) { no('Too many questions for the model.'); continue; }
    if (typeof m.system !== 'string' || typeof m.prompt !== 'string' || !schema || m.system.length > LIMIT.system || m.prompt.length > LIMIT.prompt || JSON.stringify(schema).length > LIMIT.schema) { no('A question has system, prompt and schema, each within its size.'); continue; }
    c.busy++; agent.forPlugin({ plugin: me.id, system: m.system, prompt: m.prompt, schema, light: m.light === true, model: c.model, signal: c.over })
      .then(r => tell(me, { answer: m.ask, ok: r }), e => { if (['auth', 'missing', 'limit', 'unsafe'].includes(e.code)) c.fault ||= e; no(say(e.message)); }).finally(() => { c.busy--; next(me, c); });
  }
}
/** Asks a plugin that is on. `model`: it may ask that one meanwhile; `step`: what it says on the way. */
export async function call(id, name, what = {}, more) { const [, x] = one(id); if (!x.on) throw lost('這個插件關著。'); const me = up(id); await me.ready; return put(me, name, what, more); }

/* ---------- its settings ---------- */
const key = s => /^[\w-]{1,40}$/.test(s);
/** A small form, drawn by the reader: ticks, one of several, or a text. */
export function cleanForm(r) {
  return (Array.isArray(r?.form) ? r.form : []).slice(0, 12).flatMap(f => {
    if (!key(f?.key) || !clip(f.label, 60)) return []; const base = { key: f.key, kind: f.kind, label: clip(f.label, 60), help: clip(f.help, 300) };
    if (f.kind === 'text') { const most = Math.min(2000, Math.max(1, Math.trunc(f.most) || 300)); return [{ ...base, most, value: clip(f.value, most) }]; }
    const options = (Array.isArray(f.options) ? f.options : []).slice(0, 40).filter(o => key(o?.id) && clip(o.label, 60)).map(o => ({ id: o.id, label: clip(o.label, 60) })), there = v => options.some(o => o.id === v);
    return f.kind === 'many' ? [{ ...base, options, value: (Array.isArray(f.value) ? f.value : []).filter(there) }] : f.kind === 'choice' ? [{ ...base, options, value: there(f.value) ? f.value : '' }] : [];
  });
}
export const form = async b => ({ form: cleanForm(await call(b.id, 'settings.read')) });
export async function fill(b) {
  const f = cleanForm(await call(b.id, 'settings.read')).find(f => f.key === b.key), there = v => f.options.some(o => o.id === v); if (!f) throw new InputError('格式不對。');
  const v = f.kind === 'text' ? clip(b.value, f.most) : f.kind === 'many' ? (Array.isArray(b.value) ? b.value : []).filter(there) : there(b.value) ? b.value : null; if (v === null) throw new InputError('格式不對。');
  return { form: cleanForm(await call(b.id, 'settings.write', { [f.key]: v })) };
}
