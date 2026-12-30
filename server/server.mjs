// Omnivoir v0 local server. Binds 127.0.0.1 only. Because it can start `claude`, every /api call must carry
// the token created at this start, and requests from other hosts or origins are refused.
import http from 'http';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { spawn } from 'child_process';
import { config, ROOT } from './config.mjs';
import { updateService, webRevision } from './updates.mjs';
import { settings, change, defaults, ANSWERS, PENS } from './settings.mjs';
import { relevel } from './agent/live.mjs';
import { teachingTurn, canPresent, present, respond } from './teaching.mjs';
import { referenceOf } from './lesson-author.mjs';
import { openVoice, voiceCheck } from './agent/voice.mjs';
import { hasRecognizer, transcribe } from './agent/transcribe.mjs';
import { hasSpeaker, synthesize } from './agent/synthesize.mjs';
import * as agent from './agent/index.mjs';
import * as store from './store.mjs';
import * as slips from './slips.mjs';
import * as slides from './slides.mjs';
import * as lessons from './lessons.mjs';
import * as shelves from './shelves.mjs';
import * as backup from './backup.mjs';
import {transferRoutes} from './transfer.mjs';
import * as sync from './sync.mjs';
import { choose, inLanguage, language, say, LANGUAGES, MAC } from './locale.mjs';
import { tidy, way } from './mindmap.mjs';
import { simPage, SIM_CSP } from './simpage.mjs';
import * as notes from './notes.mjs';
import * as research from './research.mjs';
import * as lab from './lab.mjs';
import * as discovery from './discovery.mjs';
import * as concepts from './concepts.mjs';
import * as desk from './desk.mjs';
import * as artifacts from './artifacts.mjs';
import { framePage, frameHeaders } from './artifact-frame.mjs';
import * as plugins from './plugins.mjs';
import * as papers from './papers.mjs';
import * as arxiv from './arxiv.mjs';

const { InputError } = store;

// A present but empty list deliberately means crop-only. Never fall through
// to ordinary automatic context when the last excerpt is unchecked.
function checkedExcerpts(rows,pages){
  if(!Array.isArray(rows)||rows.length>8||!Number.isSafeInteger(pages)||pages<1)throw new InputError('附加範圍格式不對。');
  let size=0;
  const seen=new Set();
  return rows.map(row=>{
    const {n,kind,text}=row||{};
    if(!Number.isSafeInteger(n)||n<1||n>pages||!['caption','body','table','eq'].includes(kind)||
       typeof text!=='string'||!text.trim()||text.length>1000||(size+=text.length)>2700)
      throw new InputError('附加的文字或頁碼不符合範圍。');
    const key=n+' '+kind+' '+text;
    if(seen.has(key))throw new InputError('附加的文字重複。');
    seen.add(key);
    return {n,kind,text};
  });
}
const TOKEN = crypto.randomBytes(32).toString('base64url');
let port = config.port, active = 0;

/* ---------- static files: fixed roots, nothing else is served ---------- */
const TYPES = { '.gz': 'application/octet-stream', '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.pfb': 'application/octet-stream', '.bcmap': 'application/octet-stream', '.wasm': 'application/wasm', '.icc': 'application/octet-stream', '.png': 'image/png', '.svg': 'image/svg+xml' };
const NM = path.join(ROOT, 'node_modules');
const MOUNTS = [
  ['/vendor/fflate/', path.join(NM,'fflate/esm')],
  ['/vendor/ocr/', path.join(NM,'tesseract.js/dist')],
  ['/vendor/ocr-core/', path.join(NM,'tesseract.js-core')],
  ['/vendor/pdfjs/', path.join(NM, 'pdfjs-dist')], ['/vendor/katex/', path.join(NM, 'katex/dist')], ['/', path.join(ROOT, 'web')]];
function staticFile(urlPath) {
  let p; try { p = decodeURIComponent(urlPath); } catch { return null; }
  if (p.includes('\0') || p.includes('\\')) return null;
  const lang = /^\/vendor\/ocr-data\/(eng|chi_tra)\.traineddata\.gz$/.exec(p)?.[1];
  if (lang) {
    const asset = path.join(NM, '@tesseract.js-data', lang, '4.0.0_best_int', lang+'.traineddata.gz');
    return fs.existsSync(asset) ? asset : null;
  }
  const [prefix, dir] = MOUNTS.find(([m]) => p.startsWith(m));
  const f = path.resolve(dir, './' + p.slice(prefix.length));
  if (!f.startsWith(dir + path.sep) || !TYPES[path.extname(f)]) return null;
  // The library uses books.js and link.js independently of the optional studio.
  const local=path.relative(path.join(ROOT,'web'),f).split(path.sep).join('/').toLowerCase();
  if(!config.glasses && local.startsWith('glasses/') && !['glasses/books.js','glasses/link.js'].includes(local))return null;
  try { if (!fs.statSync(f).isFile()) return null; } catch { return null; }
  return f;
}

/* ---------- request checks ---------- */
const CSP = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self' data: blob:; connect-src 'self'; worker-src 'self' blob:; frame-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const same = (a, b) => { const x = Buffer.from(String(a || '')), y = Buffer.from(b); return x.length === y.length && crypto.timingSafeEqual(x, y); };
function refuse(req, url) {
  const hosts = [`127.0.0.1:${port}`, `localhost:${port}`];
  if (!hosts.includes(req.headers.host)) return 'host';
  const o = req.headers.origin;
  if (o !== undefined && !hosts.some(h => o === 'http://' + h)) return 'origin';
  const site = req.headers['sec-fetch-site'];
  const pageLoad = url.pathname === '/' && req.method === 'GET' && req.headers['sec-fetch-mode'] === 'navigate' && req.headers['sec-fetch-dest'] === 'document';
  if (site && !['same-origin', 'none'].includes(site) && !pageLoad) return 'site';
  // Tool credentials are accepted only on this write-only proposal endpoint.
  if (url.pathname === '/api/teaching/present') return req.method==='POST' && canPresent(req.headers['x-kgr-teach']) ? null : 'token';
  if (url.pathname.startsWith('/api/') && !same(req.headers['x-kgr-token'], TOKEN)) return 'token';
  return null;
}
const send = (res, code, body, type = 'application/json; charset=utf-8', extra = {}) => {
  if (res.writableEnded || res.destroyed) return;
  if (!res.headersSent) res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', 'Cross-Origin-Resource-Policy': 'same-origin', 'Cross-Origin-Opener-Policy': 'same-origin', ...extra });
  res.end(type.startsWith('application/json') && !Buffer.isBuffer(body) ? JSON.stringify(body) : body);
};
function readBody(req) {
  return new Promise((resolve, reject) => {
    if (!/^application\/json\b/.test(req.headers['content-type'] || '')) return reject(new InputError('格式不對。'));
    const big = () => reject(new InputError('送出的資料太大，請把框縮小。', 'too-big'));
    if (+req.headers['content-length'] > config.maxBodyBytes) { req.resume(); return big(); }
    const parts = []; let n = 0;
    req.on('data', d => { n += d.length; if (n > config.maxBodyBytes) { req.removeAllListeners('data'); req.resume(); big(); } else parts.push(d); });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(parts).toString('utf8'))); } catch { reject(new InputError('格式不對。')); } });
    req.on('error', reject);
  });
}

/* ---------- helpers ---------- */
const attr = s => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const clip = (s, n) => String(s ?? '').slice(0, n);
function decodeImage(b64, photo) {
  if (typeof b64 !== 'string' || !b64 || !/^[A-Za-z0-9+/]+=*$/.test(b64)) throw new InputError(photo ? '沒有收到照片。' : '沒有收到框選的圖。');
  const buf = Buffer.from(b64, 'base64');
  if (buf.length > config.maxCropBytes) throw new InputError(photo ? '照片太大。' : '框選的圖太大，請把框縮小。', 'too-big');
  if (photo && !(buf[0] === 0xff && buf[1] === 0xd8)) throw new InputError('打不開這張照片。');
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]))) return { buf, mime: 'image/png', ext: 'png' };
  if (buf[0] === 0xff && buf[1] === 0xd8) return { buf, mime: 'image/jpeg', ext: 'jpg' };
  throw new InputError('框選的圖不是 PNG 或 JPEG。');
}
const sourceLine = (rec, box) => `${rec.name}，第 ${box.page} 頁，框 [${box.rect.map(x => Math.round(x)).join(', ')}] ${rec.kind === 'pdf' ? 'pt（PDF 座標，原點在左下）' : 'px（圖片座標，原點在左上）'}`;
/** WebKit gives up on an answer that is silent for a minute, so after 20 seconds the answer begins, with empty lines; an error then comes as {error} in it. */
function beat(res) {
  const t = setInterval(() => {
    if (res.writableEnded || res.destroyed) return;
    if (!res.headersSent) res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'same-origin' });
    res.write('\n');
  }, 20000); return () => clearInterval(t);
}
/** One model call at a time per slot; the call stops when the browser closes the request. */
async function withCall(res, fn) {
  if (active >= config.maxConcurrentCalls) throw new agent.AgentError('busy', `同時最多 ${config.maxConcurrentCalls} 個提問，請等前一個答完。`);
  active++;
  if (res.destroyed) { active--; throw new agent.AgentError('cancelled', '已停止。'); }
  const ctl = new AbortController(), onClose = () => { if (!res.writableEnded) ctl.abort(); };
  res.on('close', onClose);
  const quiet = beat(res);
  try { return await fn(ctl.signal); } finally { quiet(); active--; res.off('close', onClose); }
}
/** An answer sent as JSON lines while it is made: whatever `tell` gets, then the result or {error}. Problems before the first line are normal error answers. */
function inLines(res, fn) {
  const tell = o => {
    if (res.writableEnded || res.destroyed) return;
    if (!res.headersSent) res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'same-origin' });
    res.write(JSON.stringify(o) + '\n');
  };
  return withCall(res, async signal => {
    try { tell(await fn(tell, signal)); }
    catch (e) {
      if (!res.headersSent) throw e;
      const known = e instanceof InputError || e instanceof agent.AgentError; if (!known) console.error(new Date().toISOString(), 'answer', e);
      tell({ error: { code: known ? e.code : 'internal', message: say(known ? e.message : BROKEN) } });
    }
    res.end();
  });
}
const BROKEN = config.app ? '閱讀器出錯了，細節在紀錄資料夾的 app.log。' : '伺服器出錯了，細節在啟動它的視窗裡。';
const asking = new Map(); // questions of a running agent that wait for the user: id → answer function
/** What a 一般 call needs besides the question. Only POST /api/allow, which carries the page's token, can answer `onAsk`. */
const openWith = tell => ({
  onStep: step => tell({ step }),
  onAsk: (info, cancelled) => new Promise(ok => {
    const id = crypto.randomUUID(), done = a => { if (asking.delete(id)) { tell({ asked: id }); ok(a); } };
    asking.set(id, done); cancelled.addEventListener('abort', () => done('no')); tell({ ask: { id, ...info } });
  }),
});
const modeOf = b => (b.mode === 'private' ? 'private' : 'normal');
const publicChat = ({ session, ...c }) => c;
/** Has the code of the server been replaced since it started? Then the page is newer than what answers it. */
const CODE = () => [...fs.readdirSync(config.codeDir, { recursive: true }).filter(f => f.endsWith('.mjs')).map(f => path.join(config.codeDir, f)), path.join(ROOT, 'web/lesson-core.js'), path.join(ROOT, 'web/expr.js'), path.join(ROOT, 'web/desk-job.js')];
const born = Date.now(), print = f => crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex'), began = new Map(CODE().map(f => [f, print(f)]));
const outdated = () => { try { return CODE().some(f => fs.statSync(f).mtimeMs > born && began.get(f) !== print(f)); } catch { return false; } };
const revision=webRevision(ROOT);
const macUpdate=process.platform==='darwin' && process.arch==='arm64' && config.app &&
  process.env.KGR_UPDATE_HOST==='mac-arm64' && !!process.env.KGR_MAC_UPDATE_KEY;
const updateHost=macUpdate || (process.platform==='win32' && config.app && ['installed','desktop'].includes(process.env.KGR_UPDATE_HOST));
const updates=updateService({dataDir:config.dataDir,version:config.version,
  platform:process.platform==='darwin'?'mac-arm64':'windows',macKey:macUpdate?process.env.KGR_MAC_UPDATE_KEY:'',
  installed:macUpdate || (updateHost && process.env.KGR_UPDATE_HOST==='installed'),
  offline:config.test || !!process.env.KGR_NO_REAL || process.env.KGR_APP_TEST==='1' || process.env.KGR_NO_UPDATES==='1'});

/** A lesson as it is now, and the version that says so. */
const lessonNow = async id => { const ver = lessons.version(id); return { ...await lessons.load(id), ver }; };

/* ---------- api ---------- */
function deskOptions(b,visit) {
  const reference=b.workspace ? referenceOf(b.reference) : undefined;
  return { desk:agent.desk, handlers:openWith, broken:BROKEN,
    teaching:b.teach===true && visit!=='none'
      ? (key,cast,abort,created,workspace)=>teachingTurn(key,port,visit,cast,abort,created,workspace,reference) : null };
}
const api = {
  'GET /api/artifacts': () => artifacts.list(),
  'POST /api/artifacts/get': b => artifacts.get(b.id),
  'POST /api/artifacts/create': b => artifacts.create(b),
  'POST /api/artifacts/change': b => artifacts.change(b),
  'POST /api/artifacts/delete': b => artifacts.remove(b),
  'POST /api/artifacts/ask': (b,res) => withCall(res, signal=>artifacts.ask(b,agent.designArtifact,signal,decodeImage)),
  ...transferRoutes,
  'POST /api/voice/check': (_,res) => withCall(res, voiceCheck),
  'POST /api/voice/local': () => ({available:hasRecognizer(),speaker:hasSpeaker()}),
  'POST /api/voice/synthesize': (b,res) => withCall(res,signal=>synthesize(b,signal)),
  'POST /api/voice/transcribe': (b,res) => withCall(res,signal=>transcribe(b,signal)),
  'POST /api/voice/turn': (b,res) => withCall(res,signal=>agent.voiceTurn(b,signal)),
  'POST /api/voice/session': (b,res) => inLines(res, (tell,signal) => openVoice(b,tell,signal)),
  'GET /api/status': async () => ({ ...await agent.status(), notes: notes.notesNow(), folders: { data: config.dataDir }, limits: { pdf: config.maxPdfBytes, image: config.maxImageBytes, question: config.maxQuestionChars } }),

  /* lessons: written by the user's own agent, shown and changed here */
  'GET /api/lessons': async () => ({ list: lessons.list() }),
  'POST /api/lesson': async b => lessonNow(b.id),
  'POST /api/lesson/ver': async b => ({ ver: lessons.version(b.id) }),
  'POST /api/lesson/fix': async b => { lessons.fix(b.id); return lessonNow(b.id); },
  'POST /api/lesson/seen': async b => { lessons.seen(b.id, b.kind); return lessonNow(b.id); },
  'POST /api/lesson/revert': async b => { lessons.revert(b.id); return lessonNow(b.id); },
  'POST /api/lesson/undo': async b => { lessons.undo(b.id); return lessonNow(b.id); },
  /** A note that the lesson names as a source, to read. */
  'POST /api/lesson/kg': async b => { const s = lessons.raw(b.id).base.sources?.[b.key], p = s?.kind === 'kg' && lessons.kgPage(s.path); if (!p) throw new InputError('找不到這一頁。', 'gone'); return { page: p }; },
  /** What an answer, or a wish, would change. Nothing is written. */
  'POST /api/lesson/draft': async (b, res) => {
    const question = clip(b.question, config.maxQuestionChars).trim(), ask = lessons.forDraft(b.id, b.kind, b.look); if (!question) throw new InputError('請寫下要怎麼改。');
    return withCall(res, async signal => {
      const { note, ...change } = await agent.draftLesson({ ...ask, question, answer: clip(b.answer, 20000), quote: clip(b.quote, 6000), retryNote: clip(b.retryNote, 6000), model: b.model, signal });
      return { change, note: clip(note, 600), ...lessons.preview(b.id, b.kind, change) };
    });
  },
  'POST /api/lesson/apply': async (b, res, visit) => {
    const at = lessons.apply(b.id, b.kind, b.change, { question: clip(b.question, 500), from: b.from }).at;
    const marked = b.key?.chatId ? store.setTurn({ sha: b.key.sha, chatId: b.key.chatId, turnId: b.key.turnId }, { lesson: { at: new Date().toISOString() } }, visit) : {};
    return { ...await lessonNow(b.id), at, ...(marked.chat && { chat: publicChat(marked.chat) }) };
  },

  /* workspaces */
  'POST /api/shelves': async b => ({ list: shelves.list(), ...(b.id && { done: shelves.done(b.id) }) }),
  'POST /api/shelves/change': async b => shelves.change(b),

  'POST /api/settings': async b => { const s = change(b); relevel(); return { settings: s }; },
  /* the copy in another folder, and files whose drive has another letter by now */
  'GET /api/backup': async () => backup.info(),
  'GET /api/backup/late': async () => ({ days: await backup.overdue() }),
  'POST /api/backup': async b => backup.choose(b),
  'POST /api/backup/graph': b => backup.includeGraph(b),
  'POST /api/backup/sync': async b => backup.sync(b),
  /** What came from other computers since the page asked last. `look`: see first whether there is more, but do not keep the page waiting. */
  'POST /api/news': async b => { if (b.look) await Promise.race([backup.look(), new Promise(r => setTimeout(r, 6000).unref())]); return { on: backup.syncing(), ...sync.since(+b.n || 0) }; },
  'POST /api/backup/now': async () => { await backup.run(); return backup.info(); },
  'POST /api/backup/restore': async b => { const r = await backup.restore(b); await backup.run(); return { ...r, ...await backup.info() }; },
  'POST /api/place': async b => ({ path: await backup.place(b.path) }),

  /* the folder of the user's own notes: found, looked at, chosen; and an answer kept there as a new note */
  'POST /api/research/records': b => research.records(b),
  'POST /api/research/library': b => research.library(b),
  'POST /api/research/ask': (b,res) => withCall(res,signal => research.ask(b,decodeImage,signal)),
  'GET /api/lab':()=>lab.read(),
  'POST /api/lab':b=>lab.change(b),
  'POST /api/lab/check':b=>lab.refresh(b.id),
  'POST /api/lab/pack':b=>lab.fetchPack(b),
  'GET /api/discover': () => ({ ...discovery.load(), local: false,
  }),
  'POST /api/discover/map': b => { const g=discovery.change(b);backup.touch();return g; },
  'POST /api/discover/extract': (b,res) => withCall(res,signal=>discovery.extract(b,decodeImage,agent.extractKnowledge,signal)),
  'POST /api/concepts': concepts.gather,
  'POST /api/concepts/make': (b, res) => withCall(res, signal => concepts.make(b, agent.concepts, signal)),
  'POST /api/concepts/link': (b, res) => withCall(res, signal => concepts.link(b, agent.conceptLinks, signal)),
  'POST /api/discover/catalog': discovery.catalog,
  'POST /api/discover/search': discovery.search,
  'POST /api/discover/pdf': async (b, res) => send(res, 200, await discovery.pdf(b.ref), 'application/pdf'),
  /* plugins, and the papers they propose */
  'GET /api/plugins': async () => plugins.all(), 'POST /api/plugins/add': plugins.add, 'POST /api/plugins/change': plugins.change, 'POST /api/plugins/remove': async b => plugins.remove(b), 'POST /api/plugins/form': plugins.form, 'POST /api/plugins/fill': plugins.fill,
  'GET /api/papers': papers.list, 'GET /api/papers/job': async () => papers.now(), 'POST /api/papers/more': async b => papers.more(b), 'POST /api/papers/stop': async () => papers.stop(),
  'POST /api/papers/mark': papers.mark, 'POST /api/papers/opened': papers.opened, 'POST /api/papers/pdf': papers.pdf,
  'GET /api/notes': async () => { await notes.refresh(true); return { notes: notes.notesNow(), usual: notes.usual() }; },
  'POST /api/notes': async b => { const s = change({ notes: notes.usable(b.folder) }); await notes.refresh(true); return { settings: s, notes: notes.notesNow() }; },
  'POST /api/note': async (b, res, visit) => {
    const { rec, box, turn } = store.findTurn(b, visit), text = clip(b.text, 100000).trim(), page = box?.page || turn.page || 1, pic = box && store.cropData(b.sha, box.id, visit); if (!text) throw new InputError('格式不對。');
    const file = notes.keep({ title: `${clip(turn.question, 48)} (${clip(rec.name.replace(/\.(pdf|pptx?|ppsx?|png|jpe?g|webp)$/i, ''), 60)}, p. ${page})`, text, image: pic?.buf, ext: pic && path.extname(pic.name).slice(1), head: { source: rec.name, page, created: new Date().toISOString().slice(0, 10), model: turn.model, status: 'draft' } });
    const now = store.setTurn(b, { note: { file, at: new Date().toISOString() } }, visit, false); return { file, ...(now.chat ? { chat: publicChat(now.chat) } : now) };
  },

  'POST /api/window': async b => { agent.openFor(b.what); return { ok: true }; },
  'GET /api/fresh': async () => ({ outdated: outdated(),revision:revision(),updates:updates.status() }),
  'POST /api/updates': b => updates.command(b),

  'POST /api/doc': async (b, res, visit) => {
    const rec = store.getDoc(b.sha256), mem = store.remembered(visit, b.sha256), all = b.lesson ? lessons.records(b.lesson) : [{ sha: b.sha256 }];
    const chats = all.flatMap(({ kind, sha }) => [store.getDoc(sha), store.remembered(visit, sha)].flatMap(r => r?.chats || []).map(c => ({ ...publicChat(c), sha, ...(kind && { ed: kind }) })));
    if (!rec && !mem && !chats.length) return { doc: null };
    return { doc: { sha256: b.sha256, ...(rec || mem), boxes: [...rec?.boxes || [], ...mem?.boxes || []], chats, map: rec?.map, pmap: mem?.map } };
  },
  /** How much was done with files opened before, for the start page: {sha256: {marks, asks}}. */
  'POST /api/counts': async b => ({ counts: Object.fromEntries((Array.isArray(b.list) ? b.list : []).slice(0, 30).map(o => (/^lesson /.test(o?.sha) ? [o.sha, shelves.tally({ sha: o.sha, kind: 'lesson' })] : o?.lesson ? [String(o.sha), store.counts(o.sha, lessons.records(o.lesson).map(r => r.sha))] : [String(o), store.counts(o)]))) }),
  /** Yes, no or always (for this conversation) to something the user's own agent wants to do. */
  'POST /api/allow': async b => {
    const done = asking.get(b.id); if (!done) throw new InputError('這個詢問已經結束了。', 'gone');
    if (!['yes', 'no', 'always'].includes(b.answer)) throw new InputError('格式不對。');
    done(b.answer); return { ok: true };
  },
  'POST /api/leave': async (b, res, visit) => { for (const id of store.forgetVisit(visit)) agent.forget(id); return { ok: true }; },
  'POST /api/mark': async b => ({ mark: store.putMark(b.doc, b.mark, Object.keys(PENS), b.set) }),
  // A slip: a note made from photos. With `photos` it is a new one; without, what was changed by hand: its place, or what stands on it.
  'POST /api/slip': async b => {
    if (b.doc?.kind !== 'pdf') throw new InputError('便利貼只能貼在 PDF 上。'); const pages = +b.doc.pages || 1;
    if (b.photos) {
      if (!Array.isArray(b.photos) || !b.photos.length || b.photos.length > slips.MOST) throw new InputError(`一次最多 ${slips.MOST} 張照片。`);
      const all = b.photos.map(p => ({ img: decodeImage(p.data, '照片'), id: slips.photoId(), w: Math.max(1, Math.min(9999, Math.trunc(+p.w) || 1)), h: Math.max(1, Math.min(9999, Math.trunc(+p.h) || 1)) }));
      return { slip: store.putSlip(b.doc, { ...slips.fresh(b.slip, all.map(({ id, w, h }) => ({ id, w, h }))), ...slips.cleanPlace(b.slip, pages) }, all.map(p => p.img.buf)) };
    }
    const { x, y, w, ...old } = store.getSlip(b.doc.sha256, b.slip?.id), s = b.slip;
    return { slip: store.putSlip(b.doc, { ...old, ...slips.cleanPlace({ x, y, w, ...old, ...s }, pages), ...(typeof s.title === 'string' && { title: clip(s.title, 80).trim() }), ...(s.blocks && { blocks: slips.cleanBlocks(s.blocks, old.photos.length) }), ...(Array.isArray(s.unsure) && { unsure: s.unsure.map(u => clip(u, 600)).slice(0, 8) }) }) };
  },
  /** A model writes a slip out of its photos. Where it lies may have changed meanwhile; what stands on it is replaced. */
  'POST /api/slip/write': async (b, res) => {
    const s = store.getSlip(b.doc?.sha256, b.id), view = b.view ? decodeImage(b.view) : null, wish = clip(b.wish, 600).trim();
    return withCall(res, async signal => {
      const out = await agent.slip({ name: clip(b.doc.name, 260), total: +b.doc.pages || 1, page: s.page, view: view && { mime: view.mime, data: b.view }, pageText: clip(b.pageText, config.maxPageTextChars), near: clip(b.near, config.maxOtherTextChars), photos: s.photos.map(p => ({ mime: 'image/jpeg', data: store.photo(b.doc.sha256, p.id).toString('base64') })), wish, model: b.model, hush: b.mode === 'private', signal });
      const { unsure, ...now } = store.getSlip(b.doc.sha256, b.id), w = slips.written(out, now.photos.length);
      return { slip: store.putSlip(b.doc, { ...now, title: w.title, blocks: w.blocks, ...(w.unsure.length && { unsure: w.unsure }), model: out.model, ...(wish && { wish }) }) };
    });
  },
  'POST /api/photo/jpeg': async b => ({ data: await slips.jpeg(b.data) }),
  'POST /api/saved': async b => ({ saved: store.putSaved(b.doc, b.saved) }),
  'POST /api/delete': async (b, res, visit) => { if (!['chat', 'box', 'mark', 'slip'].includes(b.kind)) throw new InputError('格式不對。'); store.remove(b.kind, b.sha, b.id, visit); if (b.kind === 'chat') agent.forget(b.id); return { ok: true }; },
  'POST /api/restore': async b => ({ item: publicChat(store.restore(b.sha, b.id)) }),

  // A question about a box. JSON lines: {step}, {ask}, {asked} while 一般 works, then {box, turnId} or {error}.
  'POST /api/ask': async (b, res, visit) => {
    const question = clip(b.question, config.maxQuestionChars).trim(), correction = clip(b.correction, config.maxQuestionChars).trim(), quote = clip(b.quote?.text, 6000);
    if (!question && !correction) throw new InputError('請先輸入問題。');
    store.checkSha(b.doc?.sha256); store.checkId(b.box?.id); store.cleanRect(b.box?.rect);
    let old; try { old = store.find(b.doc.sha256, b.box.id, null, visit).box; } catch (e) { if (e.code !== 'gone') throw e; }
    const mode = modeOf(old?.turns[0] || b); if (mode === 'normal' && b.mode === 'private') throw new InputError('這張圖先前是用一般模式問的，匿名要重新框一次。'); // a box stays in the way it was begun, like a conversation
    const img = decodeImage(old ? store.cropData(b.doc.sha256, old.id, visit).buf.toString('base64') : b.image);
    const excerpts=b.excerpts===undefined?null:checkedExcerpts(b.excerpts,b.doc.pages);
    if(excerpts&&mode!=='normal')throw new InputError('匿名模式不附加關聯段落。');
    const isolated=!!b.isolated||!!excerpts;
    const c = excerpts?{}:b.ctx || {}, history = isolated ? [] : old?.turns || [], last = history.at(-1)?.answer;
    const ctx = {
      page: +b.box.page || 1, noTextLayer: !!b.box.noTextLayer,
      boxText: clip(c.boxText, 2000), nearText: clip(c.nearText, 2000), caption: clip(c.caption, 800),
      pageText: clip(c.pageText, config.maxPageTextChars), otherText: clip(c.otherText, config.maxOtherTextChars),
    };
    if(excerpts){
      ctx.selected=true;
      ctx.otherText=excerpts.map(x=>'[p.'+x.n+' · '+x.kind+']\n'+x.text).join('\n\n');
    }
    // what to look up in the notes: the question, what the box says, and what was read there before
    const kgQuery = [question, quote, correction, ctx.caption, ctx.boxText, last ? last.read.labels.join(' ') : ctx.nearText].join(' ');
    ctx.kg = !isolated && settings().kg && mode === 'normal' ? await notes.searchNotes(kgQuery, 3) : [];
    return inLines(res, async (tell, signal) => {
      const r = await agent.explain({ isolated, image: img.buf.toString('base64'), mime: img.mime, question, quote, correction, ctx, history, model: b.model, signal, open: mode === 'normal' && !isolated ? openWith(tell) : null });
      const turn = {
        id: store.newId(), at: new Date().toISOString(), question: question || say('讀錯了，重新解釋'), ...(correction ? { correction } : {}), ...(quote ? { quote: { text: quote, from: 'answer' } } : {}), mode,
        answer: r.answer, layerWarning: r.layerWarning, ms: r.ms, model: r.model, ...(r.steps?.length ? { steps: r.steps } : {}),
        sent: excerpts?{excerpts:excerpts.map(({n,kind})=>({n,kind}))}:{ textLayer: !ctx.noTextLayer, caption: ctx.caption, otherPages: Array.isArray(c.otherPages) ? c.otherPages.map(Number).filter(Number.isFinite).slice(0, 5) : [], kg: ctx.kg.map(({ title, path: p, status, rid }) => ({ title, path: p, status, rid })) },
      };
      return { box: store.addTurn({ doc: b.doc, box: b.box, image: img.buf, ext: img.ext, turn, visit, keep: mode === 'normal' || settings().keepPrivate }), turnId: turn.id };
    });
  },

  // Whole-document question. JSON lines: {delta} while the model writes, {step}, {ask}, {asked} while 一般 works, then {chat, turnId} or {error}.
  'POST /api/teaching/project': async (b,res) => {
    const {question,model}=b;
    if(typeof question!=='string'||!question.trim()||question.length>2000||!Array.isArray(b.evidence)||!b.evidence.length||b.evidence.length>5)throw new InputError('請選取專案依據。');
    const evidence=b.evidence.map(({label,text,condition},index)=>{
      if(![label,text,condition].every(x=>typeof x==='string')||!text.trim()||label.length>120||text.length>4000||condition.length>1000)throw new InputError('專案條目格式不對。');
      return {reference:index+1,label,text,condition};
    });
    return inLines(res,(_,signal)=>agent.projectAnswer({question,evidence,model,signal}));
  },
  'POST /api/teaching/feedback': async (b,res) => {
    const {question,response,model}=b;
    if(typeof question!=='string'||!question.trim()||question.length>2000||typeof response!=='string'||!response.trim()||response.length>4000)throw new InputError('請確認這題與你的作答。');
    return inLines(res,(_,signal)=>agent.feedback({question,response,model,signal}));
  },
  'POST /api/reading/excerpt': async (b,res) => {
    const question=clip(b.question,config.maxQuestionChars).trim(), text=clip(b.text,16000).trim();
    if(!question||!text)throw new InputError('請選取一段原文並輸入問題。');
    return inLines(res,async(tell,signal)=>{
      const result=await agent.chat({isolated:true,hush:true,quick:true,open:null,model:b.model,question,
        name:'Excerpt',total:1,page:1,pages:[{n:1,text}],omitted:0,signal,onDelta:s=>tell({delta:s})});
      return {answer:result.answer};
    });
  },
  'POST /api/chat': async (b, res, visit) => {
    const question = clip(b.question, config.maxQuestionChars).trim(); if (!question) throw new InputError('請先輸入問題。');
    store.checkSha(b.doc?.sha256); store.checkId(b.chatId);
    let left = config.maxPaperChars;
    const pages = (Array.isArray(b.pages) ? b.pages : []).map(p => { const text = clip(p.text, left); left -= text.length; return { n: +p.n || 0, text }; }).filter(p => p.n && p.text);
    const images = (Array.isArray(b.images) ? b.images : []).slice(0, config.maxPaperImages).map(i => { const d = decodeImage(i.data); return { page: +i.page || 1, mime: d.mime, data: i.data }; });
    if (!pages.length && !images.length) throw new InputError('沒有收到文件內容，請重新開檔。');
    const page = +b.page || 1, omitted = Math.max(0, (+b.doc.pages || 1) - new Set([...pages.map(p=>p.n), ...images.map(i=>i.page)]).size);
    const quote = b.quote?.text ? { ...(+b.quote.page ? { page: +b.quote.page } : { from: ['marks', 'map'].includes(b.quote.from) ? b.quote.from : 'answer' }), text: clip(b.quote.text, 6000), ...(/^[\w-]{1,60}$/.test(b.quote.in || '') && !+b.quote.page ? { in: b.quote.in, at: Math.max(0, Math.trunc(+b.quote.at) || 0) } : {}), ...(b.quote.from === 'map' && !+b.quote.page && { names: clip(b.quote.names, 300), nodes: (Array.isArray(b.quote.nodes) ? b.quote.nodes : []).filter(x => /^n\d{1,6}$/.test(x)).slice(0, 60) }) } : null, look = b.doc.kind === 'lesson' && Array.isArray(b.look) ? b.look.filter(x => /^[\w-]{1,60}$/.test(x)).slice(0, 5) : [];
    if(b.quote?.segments!=null){
      const parts=b.quote.segments,invalid=()=>{throw new InputError('跨頁選文已變更，請重新選取。');};
      if(!quote?.page||!Array.isArray(parts)||parts.length<2||parts.length>Math.min(3000,b.doc.pages)||parts[0]?.n!==quote.page)invalid();
      let last=0;
      quote.segments=parts.map(p=>{
        if(!Number.isInteger(p?.n)||p.n<=last||p.n>b.doc.pages||typeof p.text!=='string'||!p.text.trim())invalid();
        last=p.n;return {n:p.n,text:p.text};
      });
      if(quote.segments.map(p=>p.text).join(' ')!==quote.text)invalid();
    }
    if(b.quote?.discussion!=null){
      const key=b.quote.discussion;
      const selected=quote?.segments||[{n:page,text:quote?.text}];
      if(!b.isolated||typeof key!=='string'||!/^[a-z0-9]{6,40}$/.test(key)||
        !Number.isInteger(quote?.page)||quote.page!==page||page<1||page>b.doc.pages||
        images.length||pages.length!==selected.length||pages.some((p,i)=>p.n!==selected[i].n||p.text!==selected[i].text))
        throw new InputError('請重新選取要討論的原文。');
      quote.discussion=key;
      if(b.doc.kind==='lesson'&&typeof b.quote.block==='string'&&/^[a-zA-Z][\w-]{0,40}$/.test(b.quote.block))quote.block=b.quote.block;
    }
    // a conversation about a lesson goes on in the record it was begun in, also when another edition is open by now
    const eds = b.doc.kind === 'lesson' ? lessons.records(b.doc.lesson) : [], ed = eds.find(r => r.sha === b.doc.sha256)?.kind, home = eds.some(r => r.sha === b.home) ? b.home : b.doc.sha256, homeEd = eds.find(r => r.sha === home)?.kind;
    const chat = store.getChat(home, b.chatId, visit), all = chat?.turns || [], replace = b.replace && all.at(-1)?.id === b.replace ? b.replace : '';
    if (quote?.in && !all.some(t => t.id === quote.in)) { delete quote.in; delete quote.at; } // the words of an answer that is still there
    if (b.replace && !replace) throw new InputError('只能改最後一題，請重新整理頁面。', 'gone');
    const mode=modeOf(chat||b), previous=replace?all.slice(0,-1):all, vendor=String(b.model||'').split(':')[0];
    // Keep focused exchanges out of general agent sessions. Only contiguous turns under
    // the same attachment can be used as context, and never for private or one-off calls.
    const history=b.isolated?[]:previous.filter(t=>!t.quote?.discussion);
    if(quote?.discussion&&b.continuePassage===true&&mode==='normal'){
      quote.contextual=true;
      for(let i=previous.length-1;i>=0&&history.length<4;i--){
        const t=previous[i],q=t.quote;
        if(t.mode!==mode||t.ed!==ed||!q?.contextual||q.discussion!==quote.discussion||q.text!==quote.text||q.page!==page||q.block!==quote.block||JSON.stringify(q.segments)!==JSON.stringify(quote.segments))break;
        history.unshift({question:clip(t.question,2000),answer:clip(t.answer,4000)});
      }
    }
    // a changed last question starts a new session of the agent, which must not know the old answer
    const session = !replace && chat?.session?.vendor === vendor ? { ed: homeEd, ...chat.session } : null;
    const kg = !b.isolated && settings().kgPaper && mode === 'normal' ? await notes.searchNotes([question, question, quote?.text].join(' '), 3) : [];
    return inLines(res, async (tell, signal) => {
      const useOpen = !b.isolated && mode === 'normal' && b.quick !== true; if (replace) agent.restart(b.chatId);
      const r = await agent.chat({ isolated:!!b.isolated, edition: !b.isolated && ed && { now: ed, first: homeEd, names: lessons.EDITIONS }, name: b.isolated ? 'Document' : clip(b.doc.name, 260), total: +b.doc.pages || 1, about: !b.isolated && b.doc.kind === 'lesson' ? lessons.about(b.doc.lesson, useOpen) : '', pages, omitted, images, page, quote, question, history, kg, model: b.model, quick: b.quick === true, hush: b.isolated || mode === 'private', signal, onDelta: s => tell({ delta: s }),
        open: useOpen ? { ...openWith(tell), key: b.chatId, resume: session?.id, seen: session || { pages: [], images: [], turns: 0 }, name: say(`Omnivoir：${clip(b.doc.name, 80)}`) } : null });
      const turn = { id: store.newId(), at: new Date().toISOString(), question, ...(quote ? { quote } : {}), ...(look.length ? { look } : {}), page, ...(ed && { ed }), mode, ...(b.quick === true && { quick: true }), answer: r.answer, ms: r.ms, model: r.model, ...(r.steps?.length ? { steps: r.steps } : {}),
        sent: { text: pages.map(p => p.n), images: images.map(i => i.page), added: r.sent, omitted, ...(quote?.discussion&&{followUps:history.length}), ...(kg.length ? { kg: kg.map(({ title, status, rid }) => ({ title, status, rid })) } : {}) } };
      const saved = store.addChatTurn({ doc: home === b.doc.sha256 ? b.doc : { sha256: home, kind: 'lesson' }, chatId: b.chatId, turn, mode, session: r.session && { vendor, ...r.session }, replace, visit, keep: mode === 'normal' || settings().keepPrivate });
      return { chat: publicChat(saved), turnId: turn.id };
    });
  },

  /* The start page: conversations with the agent about no file in particular. JSON lines: {job} as it is now, then what happens, then {talk}. */
  'POST /api/teaching/respond': (b,res,visit) => respond(b,visit),
  'GET /api/desk': async () => ({ list: desk.list() }),
  'POST /api/desk/open': async b => ({ talk: desk.get(b.id) }),
  'POST /api/desk/ask': (b, res, visit) => inLines(res, async (tell, signal) => { desk.ask(b, deskOptions(b,visit)); return desk.follow(b.id, tell, signal); }),
  'POST /api/desk/more': async (b,res,visit) => ({ began: desk.ask(b,deskOptions(b,visit)) }),
  'POST /api/desk/follow': (b, res) => inLines(res, (tell, signal) => desk.follow(b.id, tell, signal)),
  'POST /api/desk/stop': async b => desk.stop(b.id),
  'POST /api/desk/remove': async b => { const r = desk.remove(b.id); agent.restart(b.id); return r; },
  'POST /api/desk/restore': async b => desk.restore(b.id),

  /** Draws the mind map of a file, or, with `under`, adds more points below one that is there. */
  'POST /api/map': async (b, res, visit) => {
    store.checkSha(b.doc?.sha256); let left = config.maxPaperChars; const pages = (Array.isArray(b.pages) ? b.pages : []).map(p => { const text = clip(p.text, left); left -= text.length; return { n: +p.n || 0, text }; }).filter(p => p.n && p.text.trim());
    if (!pages.length) throw new InputError('這份檔案沒有文字層，畫不出心智圖。'); const total = +b.doc.pages || 1, omitted = Math.max(0, +b.omitted || 0), own = b.mode === 'private', old = store.getMap(b.doc.sha256, visit, own), at = b.under && old?.nodes.find(n => n.id === b.under); if (b.under && !at) throw new InputError('這個節點已經不在了，請重新整理頁面。', 'gone');
    const keep = !own || settings().keepPrivate;
    return withCall(res, async signal => {
      const r = await agent.mindMap({ name: clip(b.doc.name, 260), total, pages, omitted, model: b.model, hush: own, signal, ...(at && { under: { way: way(old.nodes, at.id), note: at.note, kids: old.nodes.filter(n => n.up === at.id).map(n => n.title) } }) });
      const now = store.getMap(b.doc.sha256, visit, own), base = at ? now?.nodes || [] : []; if (at && !base.some(n => n.id === at.id)) throw new InputError('心智圖在這段時間換過了，請再選一次。', 'gone');
      const nodes = tidy(r.nodes, { base, under: at ? at.id : '', pages: total }); if (nodes.length < base.length + (at ? 1 : 3)) throw new agent.AgentError('format', at ? '這一點在文件裡沒有更多內容了。' : '這次沒有畫出來，可以再試一次。');
      const { old: before, ...last } = now || {};
      return { kept: keep, map: store.putMap({ doc: b.doc, visit, own, keep, map: { ...(at ? { ...now, nodes } : { at: new Date().toISOString(), model: r.model, omitted, nodes, ...(now && { old: last }) }), ...(own && { private: true }) } }), added: nodes.length - base.length };
    });
  },
  /** Back to the map before this one; again brings this one back. */
  'POST /api/map/swap': async (b, res, visit) => {
    const own = b.mode === 'private', now = store.getMap(b.doc?.sha256, visit, own), keep = !(own && store.remembered(visit, b.doc?.sha256)?.map); if (!now?.old) throw new InputError('沒有上一張心智圖。', 'gone'); const { old, ...last } = now; return { kept: keep, map: store.putMap({ doc: b.doc, visit, own, keep, map: { ...old, old: last } }) };
  },

  'POST /api/dest': async (b, res, visit) => ({ box: store.setDest(b.sha, b.boxId, b.turnId, { understood: !!b.understood }, visit, false) }),

};
const HTTP = { input: 400, stale: 409, conflict: 409, network: 503, notes: 400, corrupt: 500, gone: 404, 'too-big': 413, busy: 429, auth: 503, missing: 503, limit: 429, timeout: 504, cancelled: 499, format: 502, failed: 502, unsafe: 500, plugin: 502 };

const DENY = {
  token: '伺服器重新啟動過，請重新整理這一頁再試。', host: '不接受這個網址。', origin: '不接受其他網頁的要求。', site: '不接受其他網頁的要求。',
};
const server = http.createServer(async (req, res) => {
  let url; try { url = new URL(req.url, 'http://x'); } catch { return send(res, 400, { error: { code: 'input', message: say('網址不對。') } }); }
  const no = refuse(req, url);
  if (no) return send(res, 403, { error: { code: 'denied-' + no, message: say(DENY[no]) } });
  try {
    if (url.pathname.startsWith('/api/')) {
      const crop = req.method === 'GET' && url.pathname.match(/^\/api\/crop\/([a-f0-9]{64})\/([a-z0-9]{6,40})$/);
      if (crop) { const c = store.cropData(crop[1], crop[2], req.headers['x-kgr-visit']); return send(res, 200, c.buf, c.name.endsWith('.png') ? 'image/png' : 'image/jpeg'); }
      const pic = req.method === 'GET' && url.pathname.match(/^\/api\/lesson\/([a-z0-9-]{2,61})\/([\w-]+\.(svg|png|jpg|webp))$/i);
      if (pic) return send(res, 200, lessons.file(pic[1], 'image', pic[2]), { svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' }[pic[3].toLowerCase()]);
      const shot = req.method === 'GET' && url.pathname.match(/^\/api\/photo\/([a-f0-9]{64})\/([a-z0-9]{6,40})$/);
      if (shot) return send(res, 200, store.photo(shot[1], shot[2]), 'image/jpeg', { 'Cache-Control': 'private, max-age=86400' });
      const pdf = req.method === 'GET' && url.pathname.match(/^\/api\/lesson\/([a-z0-9-]{2,61})\/source\/([\w-]{1,41})$/);
      if (pdf) return send(res, 200, lessons.sourceFile(pdf[1], pdf[2]), 'application/pdf');
      const deck = url.pathname.match(/^\/api\/slides\/([a-f0-9]{64})$/);
      if (deck && req.method === 'GET') return send(res, 200, slides.pdf(deck[1]), 'application/pdf');
      if (deck && req.method === 'POST') { const quiet = beat(res); try { return send(res, 200, await slides.make(req, { sha: deck[1], name: url.searchParams.get('name') })); } finally { quiet(); } }
      const text = req.method === 'GET' && url.pathname.match(/^\/api\/papers\/file\/([\dv.]{9,16})$/);
      if (text) return send(res, 200, arxiv.file(text[1]), 'application/pdf');
      if (url.pathname === '/api/teaching/present') {
        const plan=await readBody(req);
        return send(res,200,await present(req.headers['x-kgr-teach'],plan));
      }
      const fn = api[`${req.method} ${url.pathname}`];
      if (!fn) return send(res, 404, { error: { code: 'none', message: say('沒有這個功能。') } });
      const visit = /^[a-z0-9]{6,40}$/.exec(req.headers['x-kgr-visit'] || '')?.[0] || 'none';
      const out = await fn(req.method === 'POST' ? await readBody(req) : {}, res, visit); if (req.method === 'POST' && !/^\/api\/artifacts\/get$|backup|place|shelves$|counts$|notes$|news$|doc$|^\/api\/(?:research|discover|voice|plugins|papers)\//.test(url.pathname)) backup.touch();
      return res.writableEnded ? undefined : send(res, 200, out);
    }
    if (req.method !== 'GET') return send(res, 405, { error: { code: 'none', message: say('不支援。') } });
    if (url.pathname === '/health') return send(res, 200, { app: 'kg-reader' });
    if (url.pathname === '/artifact-frame') return send(res,200,framePage(),TYPES['.html'],frameHeaders);
    if (/^\/samples\/sampling-(en|zh)\.pdf$/.test(url.pathname)) {
      return send(res,200,fs.readFileSync(path.join(ROOT,'web',url.pathname)),'application/pdf');
    }
    if (url.pathname === '/') {
      choose(config.language || settings().ui, req.headers['accept-language']);
      return send(res, 200, inLanguage('web/index.html', fs.readFileSync(path.join(ROOT, 'web/index.html'), 'utf8')).replace('%LANG%', language() === 'zh' ? 'zh-Hant' : language()).replace('%TOKEN%', TOKEN).replace('%SETTINGS%', () => attr(JSON.stringify({ settings: settings(), defaults: defaults(), has: { own: !!config.own, glasses: config.glasses, mac: MAC, linux: process.platform === 'linux' && !MAC, notes: config.notes.name, maker: !!config.maker, talk: hasRecognizer(), lessons: !!config.maker || lessons.list().length > 0, answers: ANSWERS, languages: LANGUAGES, version: config.version, revision: revision(true), updateHost } }))), TYPES['.html'], { 'Content-Security-Policy': CSP });
    }
    const sim = url.pathname.match(/^\/sim\/([a-z0-9-]{2,61})\/([\w-]+\.html)$/);
    if (sim) return send(res, 200, simPage(lessons.file(sim[1], 'sim', sim[2]).toString('utf8'), url.searchParams.get('lang')), TYPES['.html'], { 'Content-Security-Policy': SIM_CSP, 'X-Frame-Options': 'SAMEORIGIN' });
    const f = staticFile(url.pathname);
    if (!f) return send(res, 404, 'not found', 'text/plain');
    if (url.pathname === '/glasses/index.html') return send(res,200,fs.readFileSync(f),TYPES['.html'],{
      'X-Frame-Options':'SAMEORIGIN','Content-Security-Policy':"frame-ancestors 'self'; object-src 'none'; base-uri 'none'"
    });
    if (url.pathname.startsWith('/vendor/')) return send(res, 200, fs.readFileSync(f), TYPES[path.extname(f)], { 'Cache-Control': 'private, max-age=86400' });
    send(res, 200, path.extname(f) === '.js' ? inLanguage('web' + url.pathname, fs.readFileSync(f, 'utf8')) : fs.readFileSync(f), TYPES[path.extname(f)]);
  } catch (e) {
    const known = e instanceof InputError || e instanceof agent.AgentError;
    if (!known) console.error(new Date().toISOString(), url.pathname, e);
    send(res, HTTP[e.code] && known ? HTTP[e.code] : 500, { error: { code: known ? e.code : 'internal', message: say(known ? e.message : BROKEN), detail: known && e.code === 'limit' ? clip(e.detail, 200) : undefined } });
  }
});
server.requestTimeout = 300000; server.headersTimeout = 15000;

/* ---------- start ---------- */
function openBrowser(u) {
  if (!config.openBrowser) return;
  const [f, a] = { win32: ['rundll32', ['url.dll,FileProtocolHandler', u]], darwin: ['open', [u]], linux: ['xdg-open', [u]] }[process.platform] || []; if (f) { const child=spawn(f,a,{detached:true,stdio:'ignore'});child.on('error',()=>console.log(u));child.unref(); }
}
const isOurs = p => new Promise(ok => {
  const r = http.get({ host: config.host, port: p, path: '/health', timeout: 1500 }, s => { let t = ''; s.on('data', d => { t += d; }); s.on('end', () => ok(t.includes('"kg-reader"'))); });
  r.on('error', () => ok(false)); r.on('timeout', () => { r.destroy(); ok(false); });
});
async function listen() {
  for (let i = 0; i < config.portTries; i++) {
    port = config.port + i;
    const err = await new Promise(ok => { const f = e => ok(e); server.once('error', f); server.listen(port, config.host, () => { server.off('error', f); ok(null); }); });
    if (!err) return true;
    if (err.code !== 'EADDRINUSE' && err.code !== 'EACCES') throw err;
    if (await isOurs(port)) { const u = `http://127.0.0.1:${port}/`; console.log(config.app ? 'KGR_BUSY ' + u : say(`Omnivoir 已經在執行：${u}`)); openBrowser(u); return false; }
  }
  throw new Error(`${config.port} 到 ${config.port + config.portTries - 1} 的埠都被占用。`);
}
choose(config.language || settings().ui, Intl.DateTimeFormat().resolvedOptions().locale); // until a page says what it wants
listen().then(ok => {
  if (!ok) return;
  const u = `http://127.0.0.1:${port}/`;
  console.log(config.app ? 'KGR_READY ' + u : say(`Omnivoir 已啟動：${u}\n關掉這個視窗就會停止。`));
  notes.refresh(); backup.begin(); lab.begin(); openBrowser(u);
  if (config.app) { // the program's end closes this input; running questions are stopped first
    const end = () => { server.close(); server.closeAllConnections(); setTimeout(() => process.exit(0), 300); };
    process.stdin.on('end', end).on('error', end).resume();
  }
}).catch(e => { console.error(say(`啟動失敗：${say(e.message)}`)); process.exitCode = 1; });
