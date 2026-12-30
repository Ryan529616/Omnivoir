import './webkit.js';
import {readingKit} from './reading-kit.js';
import {learningSteps} from './teach.js';
import {projectReading} from './project-reading.js';
import {mountScope,paintScope,recentOK,restricted,currentScope,scopeFor} from './share-scope.js';
import {figurePanel,resetLinks,selectedLinks,selectionError} from './figure-panel.js';
import { setupDiscovery } from './discovery.js';
import { setupStudio } from './studio.js';
import { guideFile } from './reading-guide.js';
import { openFile, boxContext, relatedPages, choosePages, checkQuote, linesIn, strokeIn, lettersIn, tokens, DocError } from './doc.js';
import { api, calls, stream, ApiError, cropImage, blobOf, toBase64, leaving } from './api.js';
import { setupUpdates } from './updates.js';
import { host } from './host.js';
import { md, plain } from './md.js';
import { esc, icon, math, fitTex, onLetters, turnHtml, boxText, stepsHtml, didHtml, askHtml, aboutHtml, quoteHtml, keptHtml, names, modelName, toolNow, KIND, MODE, DEST } from './render.js';
import { setupDialogs } from './dialogs.js';
import { dayOf, timeOf, amount, answers, listed } from './lang.js';
import { prefs, setPrefs, onPrefs, has } from './prefs.js';
import { setupSettings } from './settings.js';
import { VENDOR, card, nobody, press, underWay, checked } from './ready.js';
import { pageView } from './view.js';
import { readingDesk } from './reading-desk.js';
import { setupFind } from './find.js';
import { setupPeek } from './peek.js';
import { makeRefs } from './refs.js';
import { springKeys, annotationTools } from './tools.js';
import { documentTabs } from './document-tabs.js';
import { tableRows, tableTSV } from './pdf-layout.js';
import { PENS, dots, strips, pageSelection, fromSelection, covered, markHtml, listHtml, inOrder } from './marks.js';
import { setupSave } from './savedialog.js';
import { stamp } from './pdfsave.js';
import { setupSlips, nameOf, said as slipText } from './slips.js';
import { openLesson, printLesson, setupLesson, first, QUOTED } from './lessonui.js';
import { NAMES } from './lesson.js';
import { setupPractice } from './practice.js';
import { stopListening } from './listening.js';
import * as files from './recent.js';
import * as pics from './pics.js';
import { setupHome, lessonPreview } from './home.js';
import { setupLanding, brand } from './landing.js';
import { setupDesk } from './desk.js';
import { nest, letters, offset, places as wordsIn, holds, unfold } from './threads.js';
import { setupMap, MAPASK } from './mindmap.js';
import { setupAsks, placeOf, listHtml as questions } from './asks.js';
import { setupLayout, pageLook, WIDTHS } from './layoutmenu.js';
import { setupShelves, carry, putBtn, itemOf } from './shelves.js';
import { setupSync, renew } from './sync.js';
import { setupPapers } from './papers.js';

const $ = i => document.getElementById(i);
// What this browser remembers by itself: place in each file, unsent questions, zoom, panel width. Everything the user sets is in prefs.
const LS = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('kgr.' + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('kgr.' + k, JSON.stringify(v)); } catch { } },
  /** One entry per file in a common object; the oldest fall out. */
  put(k, sha, v, max = 200) { const all = LS.get(k, {}); delete all[sha]; if (v !== undefined) all[sha] = v; LS.set(k, Object.fromEntries(Object.entries(all).slice(-max))); },
};
const EXPLAIN = '解釋這段', TRANSLATE = () => `翻譯成${answers()}，術語保留英文`, MEANING = '這是什麼意思？'; // the buttons on selected text
const MAX_PICTURES = 20;
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

let research = null;
let limits = { pdf: 200 * 1048576, image: 30 * 1048576 };
// the open file: its document, its saved record, the box and the conversation in the panel, the text a question is about, texts of all pages
let doc = null, rec = null, cur = null, chat = null, quote = null, texts = new Map(), keys = new Map(), textsReady = Promise.resolve();
let mark = null;              // the place in the source an answer pointed to: {page, rects}
let selMode = false, penMode = false, tab = 'paper', mode = prefs.mode; // mode: 'normal', or 'private' while 匿名 is on; always that of the conversation in the panel
let aside = null, asideBox = null; // the conversation and the box 匿名 was switched on over, to go back to
let unseen = false;           // the conversation in the panel has just been put there: start at its last question
let plans = { claude: {}, codex: {}, gemini: {}, models: [] }, model = prefs.defaultModel || prefs.model;
/** Questions being answered. A job hangs on its box or conversation (`target.job`), so several can run and the reader can go on meanwhile. */
const jobs = new Set(), held = new Map(); // held: files that were left while a question about them was running

let toastTimer;
function toast(m, action, fn) {
  $('toast').innerHTML = `<span>${esc(m)}</span>${action ? `<button type="button">${esc(action)}</button>` : ''}`; $('toast').hidden = false;
  if (action) $('toast').querySelector('button').onclick = () => { $('toast').hidden = true; fn(); };
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').hidden = true; }, action ? 9000 : 5000);
}
/** The files of the reader are newer than the server that is still running: it drops what it does not know, and checks lessons the old way. */
const stale = prefs.claudeAsk === undefined, noNotes = prefs.peek === undefined; let outdated = stale, told = false;
function restart() {
  outdated = true; $('old').hidden = told;
  $('old').firstElementChild.textContent = `Omnivoir 更新過了，重開才會生效。${host ? '在系統匣的 Omnivoir 圖示上按右鍵選「結束」，再打開一次。' : '關掉正在跑的閱讀器（那個黑色視窗），再重新打開。'}`;
}
let updates,restoring=false;
async function freshness() {
  if(stale)return restart();
  try {
    const state=await api('fresh');
    if(state.outdated && !outdated){outdated=true;les.heads();}
    if(state.outdated && !has.updateHost)restart();
    updates?.local(state);
  } catch { /* asked again later */ }
}
$('old').lastElementChild.onclick = () => { told = true; $('old').hidden = true; };
/** Signal background activity without putting document names in the window title. */
function flag() {
  if (host) { if (!document.hasFocus()) host.tell({ do: 'flash' }); }
  else if (document.hidden) document.title = '● ' + brand;
}
// Lesson metadata separates the series and topic with a full-width bar.
// Keep file names literal, including any bars or brackets they contain.
function readingLabel(d) {
  if (d.kind !== 'lesson') return { topic: d.name };
  const names = d.data.base.title, english = d.set.lang === 'en' && names.en;
  const full = english || names.zh;
  const pair = names.zh.includes('\uFF5C') && full.split(english ? /:\s+/ : /\uFF5C/);
  if (pair?.length === 2 && pair.every(part => part.trim())) return { series: pair[0].trim(), topic: pair[1].trim() };
  return { topic: full };
}
function showLocation() {
  const home = !$('empty').hidden, back = $('bHome'), info = $('fileInfo');
  const { topic, series } = readingLabel(doc), where = $('where');
  info.hidePopover?.();
  where.hidden = home;
  where.textContent = topic;
  if (series) {
    const label = document.createElement('small');
    label.textContent = series; where.append(label);
  }
  const full = doc.kind === 'lesson' ? [series, topic, NAMES[doc.set.kind]].filter(Boolean).join(' · ') : doc.name;
  where.title = doc.path || full;
  where.ariaLabel = full;
  info.firstElementChild.textContent = full;
  info.lastElementChild.textContent = doc.path && doc.path !== doc.name ? doc.path : '';
  $('mark').hidden = !home;
  const globalTools = $('globalTools'), row = $('readerRow');
  if (home && row.contains(globalTools)) row.before(globalTools);
  if (!home && !row.contains(globalTools)) row.append(globalTools);
  docTabs.show(doc, topic, series, home);
  glassesButton.hidden = !has.glasses || home || !doc.glassFile;
  back.setAttribute('aria-pressed', home);
  back.querySelector('use').setAttribute('href', home ? '#i-back' : '#i-home');
  back.title = back.ariaLabel = home ? `回到 ${topic}` : '首頁';
}
if (!host) addEventListener('visibilitychange', () => { if (!document.hidden) document.title = brand; });
addEventListener('focus', () => freshness());

const WHO = { claude: 'Claude', codex: 'ChatGPT', gemini: 'Gemini' }, vendor = id => { const v = id.split(':')[0]; return WHO[v] ? v : 'claude'; }, who = (id = model) => WHO[vendor(id)];
const label = id => plans.models.find(m => m.id === id)?.label || who(id);
const inMenu = m => prefs.shown[m.id] ?? !m.older;
// Settings, returning from Terminal and a manual retry may coincide. Share
// one snapshot instead of racing multiple sets of CLI processes.
let readingStatus, slowModelTimer;
function status() {
  return readingStatus ??= readStatus().finally(() => { readingStatus = null; });
}
async function readStatus() {
  clearTimeout(slowModelTimer);
  try {
    const s = await api('status'); limits = { ...limits, ...s.limits }; plans = s;
    checked(s);
    for (const m of s.models) if (m.full && !names.has(m.full)) names.set(m.full, m.label);
    if (!s.models.some(m => m.id === model) && !s[vendor(model)]?.busy) model = s.defaultModel;
    if (s.gemini?.busy) slowModelTimer = setTimeout(status, 4000); // the others need not wait for a slow one
    menu(); practice.changed(); warn(); ready(); if (doc) keepScroll(panel); else composer();
    settings.refresh();
    return s;
  } catch (e) { $('warn').hidden = false; $('warn').textContent = e.message; return null; }
}
/** The menu under the question: the models ticked in the settings, and the one in use. */
function menu() {
  const known = plans.models.some(m => m.id === model), group = v => {
    const p = plans[v], all = plans.models.filter(m => m.vendor === v), list = all.filter(m => inMenu(m) || m.id === model); if (all.length ? !list.length : !p || p.code === 'missing') return '';
    if (p.busy && !known && vendor(model) === v) list.push({ id: model, label: who() }); // the one in use is still being asked for
    return `<optgroup label="${VENDOR[v]}">${list.map(m => `<option value="${esc(m.id)}">${esc(m.label)}</option>`).join('') || `<option disabled>${p.busy ? '讀取中…' : p.ok === null ? '讀不到狀態' : '還沒登入'}</option>`}</optgroup>`;
  };
  const list = plans.claude.ok === undefined ? '<option>讀取模型中…</option>' : (plans.models.length ? '' : '<option value="-" disabled>沒有能用的 AI</option>') + Object.keys(VENDOR).map(group).join('') + '<option value="" class="more">選擇要顯示的模型…</option>';
  for (const e of [$('mdl'), $('dmdl')]) { e.innerHTML = list; if (plans.claude.ok !== undefined) e.value = plans.models.length ? model : '-'; } // the second is on the start page
}
const EFFORT = { low: '低', medium: '中', high: '高', xhigh: '很高', max: '最高' }, LEVELS = { claude: [['ask', '先問我'], ['auto', '自動'], ['all', '全部允許']], codex: [['ask', '先問我'], ['same', '照 Codex 設定'], ['all', '全部允許']] };
LEVELS.gemini = LEVELS.claude;
const fill = (e, list, now) => { const h = list.map(([v, t]) => `<option value="${v}">${t}</option>`).join(''); if (e.dataset.of !== h) { e.innerHTML = h; e.dataset.of = h; } e.value = now; };
/** The switch for 匿名, and the two dials beside the model: how hard it thinks, and when it asks before doing something. Both are the settings of the chosen vendor. */
function dials() {
  const v = vendor(model), all = Object.keys(EFFORT), m = plans.models.find(x => x.id === model), has = m ? m.efforts ?? all : [], want = prefs.effort[v], off = mode === 'private';
  for (const e of [$('eff'), $('deff')]) { e.parentElement.hidden = !has.length; fill(e, [['', '預設'], ...all.filter(e => has.includes(e)).map(e => [e, EFFORT[e]])], all.slice(0, all.indexOf(want) + 1).reverse().find(e => has.includes(e)) || ''); }
  const at = prefs[v + 'Ask'], p = [$('perm'), $('dperm')].map(e => e.parentElement); p[0].hidden = off || stale; p[1].hidden = stale; for (const e of p) { fill(e.querySelector('select'), LEVELS[v], at); e.classList.toggle('open', at === 'all'); }
  p[0].title = p[1].title = { ask: `${who()} 改檔案、跑指令前都先問你`, auto: `由 ${v === 'gemini' ? 'Antigravity' : 'Claude Code'} 判斷，有風險的才問你`, same: '要不要先問，照你的 Codex 設定', all: `${who()} 改檔案、跑指令前都不會先問你` }[at] || '';
  $('bMode').setAttribute('aria-pressed', off); $('bMode').setAttribute('aria-label', '匿名對話'); $('bMode').title = off ? '離開匿名，回到原本的對話' : `匿名對話：沒有工具，不讀電腦的記憶${prefs.keepPrivate ? '' : '，問答不留下來'}`;
  $('anon').hidden = !off || !doc; $('anon').children[1].textContent = stays(tab === 'log' ? null : target()) ? '匿名：沒有工具，不讀電腦的記憶' : '匿名：關掉分頁就清掉';
}
$('eff').onchange = $('deff').onchange = e => remember({ effort: { ...prefs.effort, [vendor(model)]: e.target.value } });
$('perm').onchange = $('dperm').onchange = e => remember({ [vendor(model) + 'Ask']: e.target.value });
/** Without any of the three nothing can be asked: the start page says what to do, and the panel leads to the same in the settings. */
let none = false;
function ready() {
  const was = none, expanded = $('aiSetup')?.open;
  none = nobody(plans); $('ready').hidden = !none;
  if (none) { $('ready').innerHTML = card(plans); if (expanded) $('aiSetup').open = true; }
  if (was && Object.keys(WHO).some(v => plans[v]?.ok)) toast(`連上了，現在可以用 ${Object.keys(WHO).filter(v => plans[v]?.ok).map(v => WHO[v]).join('、')} 回答。`);
}
const accountClick = (e, say) => press(e, say, status, () => { ready(); if (settings.modelsOpen()) settings.refresh(); });
$('ready').onclick = async e => {
  const b = e.target.closest('[data-check]');
  if (!b) return accountClick(e, toast);
  b.disabled = true; b.textContent = '檢查中…';
  if (!await status()) { ready(); toast('無法確認登入狀態，請再試一次。'); }
};
let returnTimer;
function returned() {
  clearTimeout(returnTimer);
  if (document.hidden || !(underWay() || settings.modelsOpen())) return;
  // A check that started before the window regained focus may be stale.
  const previous = readingStatus;
  returnTimer = setTimeout(async () => {
    if (previous) await previous;
    if (!document.hidden && (underWay() || settings.modelsOpen())) status();
  }, 200);
}
addEventListener('focus', returned);
document.addEventListener('visibilitychange', returned);
function warn() {
  const v = plans[vendor(model)], all = nobody(plans); $('warn').hidden = v?.ok !== false; if (v?.ok !== false) return;
  $('warn').textContent = all ? '還沒連上任何一個 AI。' : v.message; if (all) { const b = document.createElement('button'); b.type = 'button'; b.className = 'ln'; b.textContent = '看怎麼做'; b.onclick = () => settings.open('model'); $('warn').append(b); }
}
$('mdl').onchange = $('dmdl').onchange = e => {
  if (!e.target.value) { e.target.value = model; return settings.open('model'); }
  model = e.target.value; remember({ model }); $('mdl').value = $('dmdl').value = model; warn(); keepScroll(panel);
};
const remember = patch => setPrefs(patch).catch(e => toast('設定沒有存下來：' + e.message));

/* ---------- open a file ---------- */
const PICK = { types: [{ description: 'PDF、PowerPoint 或圖片', accept: { 'application/pdf': ['.pdf'], 'application/vnd.openxmlformats-officedocument.presentationml.presentation': ['.pptx'], 'application/vnd.openxmlformats-officedocument.presentationml.slideshow': ['.ppsx'], 'application/vnd.ms-powerpoint': ['.ppt', '.pps'], 'image/png': ['.png'], 'image/jpeg': ['.jpg', '.jpeg'], 'image/webp': ['.webp'] } }] };
/** The system's file dialog. With a handle the file can be opened again later from the list. */
async function pick() {
  $('openm').hidden = true;
  if (host) { const f = await host.pick(); return f.handle ? open(f.handle.getFile(), f.handle, f.path) : f.missing ? toast('打不開這種檔案。請選 PDF、PowerPoint，或 PNG、JPEG、WebP 圖片。') : undefined; }
  if (!window.showOpenFilePicker) return $('file').click();
  let h; try { [h] = await showOpenFilePicker(PICK); } catch (e) { if (e.name !== 'AbortError') $('file').click(); return; }
  open(await h.getFile(), h);
}
/** A file by its place, also when its drive has another letter by now. */
async function fileAt(path) {
  let f = await host.file(path); if (f.handle || f.elsewhere) return { ...f, path };
  const r = await api('place', { path }).catch(() => null); if (r?.path && r.path !== path) { path = r.path; f = await host.file(path); } return { ...f, path };
}
async function reopen(o, ask = true) {
  $('openm').hidden = true; if (doc?.sha256 === o.sha) return startPage(false); if (o.lesson) return openLes(o.lesson.id, o.lesson.kind, { facts: o.lesson.facts });
  const fail = m => toast(m, o.gone ? '從工作區拿掉' : '從清單拿掉', o.gone || (async () => { await files.drop(o.sha); start(); }));
  if (host && o.path) {
    const f = await fileAt(o.path); if (f.elsewhere) return; if (!f.handle) return fail('找不到這個檔案，可能搬走或改名了。');
    return open(f.handle.getFile(), f.handle, f.path);
  }
  if (await files.allowed(o, ask) !== 'granted') return ask ? toast('瀏覽器沒有允許讀這個檔案。') : undefined;
  let f; try { f = await o.handle.getFile(); } catch { return fail('找不到這個檔案，可能搬走或改名了。'); }
  return open(f, o.handle);
}
const shown = () => host?.tell({ do: 'now', path: doc?.path || null });
async function selectDocument(t) {
  if (t.lesson) return openLes(t.lesson.id, t.lesson.kind, { at:t.at });
  const my = ++opening;
  try {
    // A path may have been opened in a different window while this tab slept.
    const f = host && t.path ? await fileAt(t.path) : t;
    if (my !== opening || f.elsewhere) return;
    if (f.handle) return open(f.handle.getFile(), f.handle, f.path, t.sha);
    if (f.file) return open(f.file, null, '', t.sha);
  } catch (e) { if (my === opening) toast(e.message); return; }
  toast('找不到這個檔案，可能搬走或改名了。');
}
async function closeLastDocument() {
  const leaving = doc, my = ++opening;
  if (!doc || $('dlg').open || save.busy) return false;
  if (nag() && await ask4pdf('close') === 'cancel') return false;
  if (opening !== my || doc !== leaving) return false;
  startPage(true);
  leave(); view.clear(); doc = rec = chat = cur = quote = aside = asideBox = null;
  named = home = mark = null; trail.length = ahead.length = 0; mapBack=false;ret();texts = new Map(); keys = new Map();
  $('q').value = '';
  for (const id of ['pages','nav','side','bHome','bOpen','pager','zoom','bar','bAsk','bToc','bMap','bPic','bFind','bSel','bPen','bPop','noText']) $(id).hidden = true;
  try { sessionStorage.removeItem('kgr.open'); } catch {}
  shown(); les.heads(); resumeButton();
  return true;
}
/** Something still needs this file: a question that is being answered, or one that waits behind it. */
const working = d => [...jobs].some(j => j.d === d || j.t.wait?.some(w => w.d === d));
/** Is this the open file, or another edition of the open lesson? A conversation belongs to the whole lesson. */
const mine = d => !!doc && (doc === d || (!stale && d.kind === 'lesson' && doc.kind === 'lesson' && doc.id === d.id));
let opening = 0;
async function open(file, handle, path = '', expected = '') {
  if (!file) return;
  const my = ++opening, say = m => { $('emsg').textContent = m; $('emsg').hidden = !m; };
  const fail = m => { say(doc ? '' : m); if (doc) toast(m); shown(); };
  if (!doc) say('打開中…');
  let next, hold = 0; const tell = m => { if (!doc) return say(m); toast(m); hold ||= setInterval(() => { if (my === opening) toast(m); }, 4000); };
  const told = () => { if (hold) { clearInterval(hold); hold = 0; $('toast').hidden = true; } };
  try { const source = await file; if(kit.isBook(source)){told();return await kit.book(source);} next = await openFile(source, limits, { tell }); if (!next.slides) next.glassFile = source; told(); }
  catch (e) { told(); console.warn(e); return my === opening ? fail(e instanceof DocError ? e.message : '這個檔案打不開。') : undefined; }
  if (my !== opening) return next.close();
  if (expected && next.sha256 !== expected) { next.close(); return fail('檔案已換版，請重新選取。'); }
  if (!handle && !path) next.tabFile = next.glassFile || await file;
  if (doc?.sha256 === next.sha256) { next.close(); doc.name = next.name; doc.handle = handle || doc.handle; doc.path = path || doc.path; startPage(false); shown(); files.keep(doc.sha256, doc.name, doc.pages, handle, doc.path, undefined, true, mode === 'private'); return toast('這個檔案已經開著。'); }
  return enter(next, my, fail, { handle, path });
}
/** Opens an edition of a lesson. `facts`: what was being read in another edition, to go on at the same subject. */
async function openLes(id, kind, { facts, at } = {}) {
  $('openm').hidden = true; const my = ++opening, fail = m => { if (doc) toast(m); else { $('emsg').textContent = m; $('emsg').hidden = false; } }; let next;
  try { next = await openLesson(id, { kind, lang: LS.get('lang', 'zh'), notes: LS.get('notes', true), off: prefs.lessonOff }); } catch (e) { console.warn(e); return fail(e instanceof ApiError ? e.message : '這份教材排不出來。'); }
  if (my !== opening) return next.close(); if (doc?.sha256 === next.sha256) { startPage(false); next.close(); const b = facts?.length && doc.withFacts(facts), to = b && doc.find(b); return to && jump(() => view.back({ n: to.n, y: doc.set.kind === 'slides' ? 0 : to.y - 0.03 })).then(controls); }
  const b = facts?.length && next.withFacts(facts), to = b && next.find(b); await enter(next, my, fail, { at: at || (facts && !to ? { n: 1 } : to && { n: to.n, y: next.set.kind === 'slides' ? 0 : to.y - 0.03 }) }); if (doc === next) LS.put('ed', id, next.set.kind);
}
const zoomKey = () => (doc.kind === 'lesson' ? 'zoom.' + doc.set.kind : 'zoom');
/** A document that has been read takes the place of the one that is open. */
async function enter(next, my, fail, { handle, path = '', at: goal } = {}) {
  let saved; const say = () => { $('emsg').hidden = true; }, was = held.get(next.sha256);
  if (!was) { try { saved = (await api('doc', { sha256: next.sha256, ...(next.kind === 'lesson' && { lesson: next.id }) })).doc; } catch (e) { next.close(); return fail(e.message); } }
  if (my !== opening) return next.close();
  peek.close(); closePop(); if (nag() && $('dlg').open) { next.close(); return toast('先關掉目前的視窗，再開別的檔案。'); } // the outgoing document stays in its tab; closing that one asks about its highlights
  const turned = mine(next), kin = turned ? { rec, chat } : !stale && next.kind === 'lesson' && [...held.values()].find(h => h.doc.kind === 'lesson' && h.doc.id === next.id); // another edition of the same lesson
  leave(); say(); named = home = null;
  if (was) { next.close(); held.delete(next.sha256); ({ doc, rec, cur, chat, quote, texts, keys, textsReady } = was); }
  else {
    doc = next; rec = saved || { sha256: doc.sha256, boxes: [] }; rec.chats ??= []; rec.marks ??= []; rec.slips ??= []; chat = cur = quote = null; texts = new Map(); keys = new Map();
    textsReady = collectTexts(doc, texts); rec.passed = docTabs.saved(doc)?.left?.passed ?? stamp(rec.marks); if (doc.written && !rec.marks.length && !rec.saved && !Object.keys(rec.log || {}).some(k => k.startsWith('m/'))) takeIn(doc, rec); // not when they were removed, perhaps on another computer
  }
  if (kin) { rec.chats = kin.rec.chats; chat = kin.chat; }
  if (!turned) { // 匿名 stays on until it is switched off; otherwise the conversation that was used last comes back
    const last = m => convs().find(c => modeOf(c) === m) || null; if (chat && modeOf(chat) !== mode) chat = null;
    const left = docTabs.saved(doc)?.left, same = left?.mode === mode; // back in a tab: the conversation that was open there, or the new one that was begun
    if (!chat && !(same && left.fresh)) chat = same && convs().find(c => c.id === left.chat && modeOf(c) === mode) || last(mode);
    aside = mode === 'private' ? last('normal') : null; unseen = true;
    if (boxMode(cur) && boxMode(cur) !== mode) cur = null; asideBox = null; if (was && was.mode !== mode && ofAnswer(quote)) quote = null;
  }
  if (doc.kind === 'lesson') for (const m of rec.marks) doc.spot(m);
  doc.texts = texts; doc.textsReady = textsReady; doc.handle = handle || doc.handle; doc.path = path || doc.path || ''; shown();
  mark = null; trail.length = 0; mapBack = false; ret(); find.close(); setMode(false); map.show(false); $('bMap').hidden = doc.kind === 'image'; busy(); files.keep(doc.sha256, doc.name, doc.pages, handle, doc.path, doc.kind === 'lesson' ? { id: doc.id, kind: doc.set.kind } : undefined, true, mode === 'private');
  try { sessionStorage.setItem('kgr.open', doc.sha256); } catch { } LS.set('last', doc.sha256);
  $('empty').hidden = true; $('nav').inert = $('vp').inert = $('side').inert = false; scopeFor(doc);
  for (const i of ['pages', 'bHome', 'bOpen', 'pager', 'zoom', 'bar', 'bSel', 'bPen', 'bPop', 'bFind', 'bToc', 'bAsk']) $(i).hidden = false; $('bPic').hidden = doc.kind !== 'pdf'; les.heads(); drawer(LS.get('drawer', false));
  $('pt').textContent = doc.pages; showLocation();
  const draft = secret() ? takeSecret() : LS.get('draft', {})[draftKey(doc)], hidden = docTabs.saved(doc)?.secret; if (hidden) hidden.over = draft?.q; $('q').value = draft?.q || ''; if (!draft?.ed || draft.ed === doc.set?.kind) quote ??= draft?.quote || null;
  const at = x => x?.turns.at(-1)?.at || '', lastBox = rec.boxes.map(at).sort().at(-1) || '';
  const seen = quote || chat?.job || at(chat) > lastBox ? 'paper' : lastBox ? 'log' : doc.kind === 'image' ? 'ask' : 'paper';
  const tabTo = prefs.openTab === 'auto' ? seen : prefs.openTab; if (turned) keepScroll(() => side(!$('side').hidden)); else if (prefs.openTab === 'closed') side(false, seen); else side(true, doc.kind === 'lesson' && tabTo === 'ask' ? 'paper' : tabTo);
  grow();
  const remembered = docTabs.saved(doc);
  ahead.length=0;
  if(remembered?.navigation && (!goal||goal===remembered.at)){
    trail.push(...remembered.navigation.back);
    ahead.push(...remembered.navigation.forward);
  }
  ret();
  const last = goal || remembered?.at || LS.get('pos', {})[doc.sha256] || rec.boxes.at(-1)?.page || 1;
  deskReader.load(doc, mode === 'private');
  const entering = doc;
  await view.load(doc, typeof last === 'number' ? { n: last } : last, remembered?.zoom ?? LS.get(zoomKey(), doc.set?.kind === 'slides' ? 'page' : 'fit'),remembered?.metrics);
  if (doc !== entering || view.doc !== entering) return;
  controls(); contents(); marksTab(); shelves.opened();
  if(mode==='normal'&&(!goal||goal===remembered?.at))deskReader.restore(remembered?.navigation?.desk);
  if(mode==='normal'&&draft?.region&&!cur&&!turned&&draft.region.page<=doc.pages&&draft.region.rect?.length===4){
    cur={page:draft.region.page,rect:draft.region.rect,id:uid(),draft:true,edit:true,turns:[]};await capture(cur,!!draft.region.cropOnly);
  }
}
/** The start page over the file that is open, to pick another one; Esc or its first button goes back. */
function startPage(on, to) {
  if (on) deskReader.close();
  if (on) { practice.endCall(); practice.close(); stopListening(); }
  $('openm').hidden = true; if (!doc) return;
  if (on) {
    map.show(false); find.close();
    $('rkMore').closest('header').classList.remove('rk-more');
    $('rkMore').setAttribute('aria-expanded', 'false');
  }
  $('empty').hidden = !on; $('nav').inert = $('vp').inert = $('side').inert = on; scopeFor(on ? null : doc);
  showLocation();
  if (!on) return $('vp').focus({ preventScroll: true });
  peek.close(); closePop(); setMode(false); setPen(false); resumeButton();
  hub.anew(); picture().finally(start); if (to) hub.to(to); $('dq').focus({ preventScroll: true });
}
/** A lesson has new content or is shown in another way: places, marks and texts are worked out again, and the reader stays at the same paragraph. */
async function relaid(patch, fresh, block) {
  steps.close();
  if (patch.kind || fresh) { practice.endCall(); practice.close(); }
  const d = doc, w = view.where(), b = !(w.n === 1 && w.y < 0.01) && d.blockAt(w.n, Math.max(0, w.y)), was = b && d.find(b), size = async n => (await d.page(n)).h, off = was ? (w.y + w.n - was.y - was.n) * await size(was.n) : 0;
  closePop(); peek.close(); mark = null; if (patch.lang) LS.set('lang', patch.lang); if ('notes' in patch) LS.set('notes', patch.notes);
  await d.relay(patch, fresh); if (doc !== d) return; for (const m of rec.marks) d.spot(m);
  deskReader.load(d, mode === 'private');
  texts.clear(); keys.clear(); textsReady = d.textsReady = collectTexts(d, texts); find.forget(); asks.forget(); $('pt').textContent = d.pages; showLocation(); les.heads();
  const to = block && d.find(block), same = !to && b && d.find(b), h = to || same ? await size((to || same).n) : 1;
  await view.load(d, to ? { n: to.n, y: to.y - 120 / h } : same ? { n: same.n, y: same.y + Math.max(-60, Math.min(400, off)) / h } : { n: Math.min(w.n, d.pages), y: w.y }, view.zoom);
  controls(); contents(); marksTab(); if (tab === 'paper') keepScroll(paper);
  if (to) setTimeout(() => { for (const e of $('pages').querySelectorAll(`[data-b="${CSS.escape(block)}"]`)) e.classList.add('fresh'); }, 60);
}
/** Before another file takes the place of this one. A running question goes on; its answer lands in the record of its own file. */
function leave() {
  if (doc) docTabs.remember(doc,view,{back:trail.slice(),forward:ahead.slice(),desk:mode==='normal'?deskReader.snapshot():null},{
    passed:rec.passed,unsaved:nag(),mode,chat:chat?.id,fresh:!chat,
  });
  if (doc && secret()) keepSecret();
  steps.enable(false);projects.changeDocument();deskReader.load(null);
  practice.endCall();
  practice.close(); stopListening();
  if (!doc) return; savePlace(); picture(); saveDraft(); view.freeze(); spot = null; if (cur) cur.edit = false;
  if (working(doc)) held.set(doc.sha256, { doc, rec, cur, chat, quote, mode, texts, keys, textsReady }); else doc.close();
}
/** Page texts, read in the background: for whole-document questions, for checking citations, and for the "other pages" context of a box. */
async function collectTexts(d, into) {
  const count=Math.min(d.pages,3000),batch=d.kind==='pdf'?4:1;
  if(d.kind==='pdf'&&count>80){
    await new Promise(resolve=>{
      const finish=()=>{clearTimeout(timer);delete d.beginIndex;resolve();};
      const timer=setTimeout(finish,450);
      d.beginIndex=finish;
    });
    if(doc!==d&&!held.has(d.sha256))return;
  }
  async function read(n){
    try {
      const page=await d.page(n);
      if(page.plainText)return await page.plainText();
      const t=await page.text();
      return t.has?t.items.map(i=>i.s+(i.eol?'\n':'')).join(''):'';
    }catch{return '';}
  }
  // Keep a small number of requests in flight, but commit in page order.
  // Let the visible page start rendering before filling the worker queue.
  for(let n=1;n<=count&&(doc===d||held.has(d.sha256)||!into.size);){
    const size=n===1?1:Math.min(batch,count-n+1);
    const values=await Promise.all(Array.from({length:size},(_,i)=>read(n+i)));
    for(const text of values)into.set(n++,text);
  }
  if (doc === d && tab === 'paper' && !chat?.job) keepScroll(paper);
}

/* ---------- pages ---------- */
const view = pageView($('vp'), $('pages'), {
  visible: d=>d.beginIndex?.(),
  paint: overlay, links: drawLinks, failed: () => toast('這一頁畫不出來。'), around: (n, w, h) => slips.around(n, w, h), placed: (n, b) => slips.placed(n, b), gone: n => slips.gone(n), begin: d => slips.begin(d),
  moved(turned) { scrolled(); peek.close(); if (turned) controls(); else zoomLabel(); clearTimeout(placeTimer); placeTimer = setTimeout(savePlace, 250); const t = trail.at(-1), w = view.where(); if (t && placeDistance(w,t) < .1) { trail.pop(); ret(); } },
}, pageLook());
let placeTimer = 0;
/** The page that is being read, for the start page. Nothing is kept of a file that cannot be opened from there, nor while 匿名 is on. */
let picTimer = 0, taken = ''; const picSoon = ms => { clearTimeout(picTimer); picTimer = setTimeout(picture, ms); };
async function picture() {
  clearTimeout(picTimer); const d = doc, n = view.page, p = view.live.get(n), r = rec; if (!d || view.doc !== d || !d.handle || d.kind === 'lesson' || mode === 'private') return;
  const kept = { boxes: r.boxes.filter(b => !b.unsaved && boxMode(b) === 'normal'), marks: r.marks }, key = [d.sha256, n, kept.boxes.length, kept.marks.length].join(); if (key === taken || !p) return; if (!p.el.dataset.ready) return picSoon(600);
  taken = key; await pics.take(d, n, kept, p.el.querySelector('canvas')).catch(e => { taken = ''; console.warn(e); });
}
const savePlace = () => { clearTimeout(placeTimer); const w = doc && view.doc === doc && view.where(); if (w) inToc(); if (w) { LS.put('pos', doc.sha256, { n: w.n, y: +w.y.toFixed(4), ...(Number.isFinite(w.x)&&{x:+w.x.toFixed(5)}) }); picSoon(1200); } };
const page = () => view.page;
// Hand a File only to the new same-origin simulator tab. No server-side PDF copy.
const glassesButton = document.createElement('button');
glassesButton.id = 'openGlasses';
glassesButton.innerHTML = icon('look') + '<span>眼鏡</span>';
glassesButton.title = '在 Glasses Studio 模擬閱讀目前頁面';
if(has.glasses)$('zoom').append(glassesButton);
glassesButton.onclick = () => { $('readerTools')?.hidePopover(); launchGlasses(false); };
function launchGlasses(studio){
  if(!has.glasses)return;
  if (!studio&&!doc?.glassFile) return toast('請先開啟 PDF 或圖片。');
  if (mode === 'private') return toast('眼鏡模擬目前只支援一般模式。');
  const key = crypto.randomUUID(), ch = new BroadcastChannel(key);
  const payload = { file: studio?null:doc.glassFile, page: studio?1:page(), scope:currentScope() };
  ch.onmessage = e => { if (e.data === 'ready') { ch.postMessage(payload); ch.close(); } };
  setTimeout(() => ch.close(), 30000);
  const url='/glasses/index.html#'+key;
  if(!host)return window.open(url,'_blank','noopener');
  // A native popup opens the system browser, which has different OPFS and BroadcastChannel storage.
  const shell=document.createElement('dialog'),frame=document.createElement('iframe'),back=document.createElement('button');
  shell.id='studioFrame';frame.title='Glasses Studio';frame.src=url;
  back.textContent='← Omnivoir';back.type='button';back.onclick=()=>shell.close();
  const receive=async e=>{
    if(e.origin!==location.origin||e.source!==frame.contentWindow||e.data?.type!=='return-to-reader')return;
    const {sha,n}=e.data;shell.close();
    if(!/^[a-f0-9]{64}$/.test(sha))return;
    const known=await files.find(sha);if(!known?.handle&&!(host&&known?.path))return toast('請回到影片書架重新連結文件。');
    if(doc?.sha256===sha)startPage(false);else await selectDocument({path:known.path,handle:known.handle,sha}); // with its path, so that one file is not opened in two windows
    if(doc?.sha256===sha&&Number.isInteger(n)&&n>0&&n<=doc.pages)go(n);
  };
  window.addEventListener('message',receive);
  shell.onclose=()=>{ch.close();window.removeEventListener('message',receive);shell.remove();kit.refresh();};
  shell.append(back,frame);document.body.append(shell);shell.showModal();

};
// Changing the width of the comparison pane can change fit zoom without turning a page.
function zoomLabel() {
  const value = Math.round(view.scale * 100) + '%';
  if ($('zVal').textContent !== value) $('zVal').textContent = value;
}
/** Everything in the top bar that depends on the page and the zoom. */
function controls() {
  discovery.sidebar.refresh();
  const n = page(), z = view.zoom; zoomLabel();
  const [i, t] = z === 'fit' ? ['whole', '看整頁'] : ['width', '符合頁寬（0）']; $('zFit').innerHTML = icon(i); $('zFit').title = t; $('zFit').setAttribute('aria-label', t);
  if (document.activeElement !== $('pn')) $('pn').value = n; $('bar').firstChild.style.width = view.last / doc.pages * 100 + '%'; $('pv').disabled = !view.more(-1); $('nx').disabled = !view.more(1);
  const d = doc; d.page(n).then(p => p.text()).then(x => { if (doc === d && page() === n) $('noText').hidden = x.has; }, () => { }); inToc();
}
const go = n => { view.back({ n: Math.max(1, Math.min(doc.pages, n)) }); controls(); }, turn = d => { view.turn(d); controls(); };

/* places to come back to */
const trail = [], ahead=[]; let mapBack = false; // the reader came from the mind map
const placeDistance=(a,b)=>a.n!==b.n?1:Math.max(Math.abs(a.y-b.y),Math.abs((a.x??.5)-(b.x??.5)));
function rememberPlace(stack,at){
  if(at&&(!stack.length||placeDistance(stack.at(-1),at)>.05))stack.push(at);
  if(stack.length>30)stack.shift();
}
async function jump(fn) {
  map.show(false); const owner=doc,from = view.where(); await fn(); const to = view.where(); if (!from || !to || doc!==owner) return;
  if (placeDistance(to,from) > .15) {rememberPlace(trail,from);ahead.length=0;ret();}
}
let home = null; // the lesson a source was opened from
function ret() {
  const next=ahead.at(-1),button=$('fwd');
  button.hidden=!next||mapBack;
  if(next){
    const label=discussText('前往第 '+next.n+' 頁','Forward to p. '+next.n);
    button.ariaLabel=label; button.title=label+' (Alt →)';
    button.innerHTML='<span>'+esc(label)+'</span>'+icon('back');
  }
  const t = trail.at(-1); $('ret').hidden = !t && !home && !mapBack; if (mapBack) { $('ret').innerHTML = `${icon('back')}回到心智圖`; $('ret').title = '回到心智圖（Alt ←）'; return; } if (!t && home) { $('ret').innerHTML = `${icon('back')}回到${isLes() && doc.id === home.id ? NAMES[home.kind] : '教材'}`; $('ret').title = '回到剛才讀的地方（Alt ←）'; } if (t) { $('ret').innerHTML = `${icon('back')}回到第 ${t.n} 頁`; $('ret').title = '回到剛才的位置（Alt ←）'; } }
function navigateTrail(forward=false) {
  if(mapBack&&!forward)return map.show(true);
  const target=(forward?ahead:trail).pop();
  if (!target) return void (!forward && home && openLes(home.id, home.kind, { at: home.at }));
  rememberPlace(forward?trail:ahead,view.where());
  view.back(target);controls();ret();
}
const goBack=()=>navigateTrail();
$('ret').onclick = goBack;
$('fwd').onclick = ()=>navigateTrail(true);

const STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4];
function setZoom(z, x, y) { if (!doc) return; view.setZoom(z, x, y); LS.set(zoomKey(), z); controls(); }
const zoomBy = d => setZoom(d > 0 ? STEPS.find(s => s > view.scale + 0.01) || 4 : [...STEPS].reverse().find(s => s < view.scale - 0.01) || 0.5);

async function drawLinks(n, p) {
  const list = await p.pg.links(); if (!list.length || view.live.get(n) !== p) return;
  p.an.innerHTML = list.map((l, i) => { const v = p.pg.toView(l.rect, 1), at = `left:${v.x / p.pg.w * 100}%;top:${v.y / p.pg.h * 100}%;width:${v.w / p.pg.w * 100}%;height:${v.h / p.pg.h * 100}%`; return l.url ? `<a href="${esc(l.url)}" target="_blank" rel="noopener noreferrer" draggable="false" title="${esc(l.url)}" style="${at}"></a>` : `<a href="#" draggable="false" data-l="${i}" aria-label="跳到文件裡的位置" style="${at}"></a>`; }).join('');
  p.an.onclick = async e => { const a = e.target.closest('[data-l]'); if (!a) return; e.preventDefault(); follow(await doc.place(list[+a.dataset.l].dest)); };
}
/** Go where a link or an outline entry leads. */
function follow(to) {
  peek.close();
  if (!to?.page) return toast('這個連結沒有寫要去哪裡。');
  return jump(async () => { if (to.y == null) return go(to.page); const p = await doc.page(to.page); await view.show(to.page, [0, to.y, 1, to.y + 1], 'top'); controls(); return p; });
}

/* a look at what is named, without going there */
const refsOf = d => (d.refs ??= makeRefs(d));
const peek = setupPeek($('peek'), { doc: () => doc, go: p => jump(() => view.show(p.page, p.rect)).then(controls) });
const quiet = () => !prefs.peek || drag || penMode || selMode || pop || !doc;
let named = null, lookAt = 0; // the [12] or Fig. 3 under the mouse: {p, m}
function overName(p, m) {
  if (named?.m === m) return; named?.p.an.querySelector('.rf')?.remove(); named = m && { p, m }; $('pages').classList.toggle('onref', !!m); if (!m) return;
  const v = p.pg.toView(m.rects[0], 1), i = document.createElement('i'); i.className = 'rf'; i.style.cssText = `left:${v.x / p.pg.w * 100}%;top:${v.y / p.pg.h * 100}%;width:${v.w / p.pg.w * 100}%;height:${v.h / p.pg.h * 100}%`; p.an.append(i);
}
$('pages').addEventListener('pointermove', async e => {
  if (e.buttons || Date.now() - lookAt < 50) return; lookAt = Date.now(); if (quiet()) { overName(); return peek.out(); }
  if (doc.kind === 'lesson') { if (les.over(e)) return; const k = markAt(e); return k?.note ? peek.over('n' + k.id + k.note, { left: e.clientX - 1, right: e.clientX + 1, top: e.clientY - 10, bottom: e.clientY + 10 }, async () => ({ text: k.note })) : peek.out(); }
  const d = doc, p = view.at(e.target), a = e.target.closest('.an a'); if (a?.dataset.l) { overName(); const l = (await p.pg.links())[+a.dataset.l]; return doc === d && a.matches(':hover') ? peek.over('l' + p.n + ' ' + a.dataset.l, a.getBoundingClientRect(), async () => refsOf(d).link(l.dest, lettersIn(await p.pg.exact(), [l.rect]))) : undefined; }
  if (a || !p?.pg || d.kind !== 'pdf') { overName(); return peek.out(); }
  const [x, y] = local(e, p), s = view.scaleOf(p.n), my = lookAt, list = p.names ??= await refsOf(d).mentions(p.n); if (doc !== d || my !== lookAt || !p.el.isConnected) return;
  const m = list.find(m => m.rects.some(r => { const v = p.pg.toView(r, s); return x >= v.x - 1 && x <= v.x + v.w + 1 && y >= v.y - 1 && y <= v.y + v.h + 1; })); overName(p, m); if (!m) { const k = markAt(e); return k?.note ? peek.over('n' + k.id + k.note, { left: e.clientX - 1, right: e.clientX + 1, top: e.clientY - 10, bottom: e.clientY + 10 }, async () => ({ text: k.note })) : peek.out(); }
  const v = p.pg.toView(m.rects[0], s), o = p.el.getBoundingClientRect(); peek.over('m' + m.key, { left: o.left + v.x, right: o.left + v.x + v.w, top: o.top + v.y, bottom: o.top + v.y + v.h }, () => refsOf(d).show(m));
});
$('pages').addEventListener('click', e => { if (getSelection().isCollapsed || e.target.closest('button')) les.click(e); });
$('pages').addEventListener('click', e => { // again and again: one after the other of those that were asked here
  const ids = e.target.closest('.qm')?.dataset.qs.split(' '); if (!ids) return; const id = ids[(ids.indexOf(e.target.closest('.qm').dataset.now) + 1) % ids.length], c = convs().find(x => x.turns.some(t => t.id === id)); if (!c) return;
  const t=c.turns.find(x=>x.id===id), n=view.at(e.target)?.n||t.quote.page, d=doc;
  openTurn(c,id);
  placeOf({exact:async()=>(await d.page(n)).exact()},excerptAt(t.quote,n)).then(rects=>{
    if(doc!==d||chat!==c)return;
    mark={page:n,rects};drawBoxes(n);
    view.live.get(n)?.el.querySelector(`.qm[data-qs="${CSS.escape(ids.join(' '))}"]`)?.setAttribute('data-now',id);
  });
});
$('pages').addEventListener('pointerleave', () => { lookAt = 0; overName(); peek.out(); });
$('pages').addEventListener('click', async e => { // a plain click on the name goes there, like a link
  const m = named?.m, d = doc; if (!m || quiet() || !getSelection().isCollapsed || e.target.closest('.an a,.bx,.qm') || markAt(e)) return; const w = await refsOf(d).show(m); if (doc === d) { peek.close(); await jump(() => view.show(w.parts[0].page, w.parts[0].rect)); controls(); }
});
for (const k of ['plog', 'log', 'pLog', 'map']) { $(k).addEventListener('pointerover', e => { const c = e.target.closest('.ct[data-p]:not([data-ed])'), d = doc; if (c && prefs.peek && d) peek.over('c' + c.dataset.p + c.dataset.q, c.getBoundingClientRect(), async () => (d.kind === 'lesson' ? { text: d.said(+c.dataset.p, c.dataset.q) } : refsOf(d).quote(+c.dataset.p, c.dataset.q))); }); $(k).addEventListener('pointerout', e => { if (e.target.closest('.ct[data-p]')) peek.out(); }); }

/* ---------- on top of a page: coloured marks, the quoted place, search hits, frames ---------- */
const HANDLES = ['nw', 'ne', 'sw', 'se'].map(h => `<i class="${h}" data-h="${h}"></i>`).join('');
function overlay(n, p) {
  deskReader.paint(n, p);
  const s = view.scaleOf(n), u = (rects, cls) => rects.map(q => { const v = p.pg.toView(q, s); return `<u class="${cls}" style="left:${v.x - 1}px;top:${v.y - 1}px;width:${v.w + 2}px;height:${v.h + 2}px"></u>`; }).join('');
  p.hl.innerHTML = rec.marks.filter(m => m.page === n).map(m => markHtml(m, p.pg, s)).join('') + (find.on ? find.on_page(n).map(h => u(strips(h.rects), h.now ? 'fd now' : 'fd')).join('') : '') + (mark?.page === n ? u(strips(mark.rects), 'src') : '');
  const frame = (rect, cls, inner = '', more = '') => { const v = p.pg.toView(rect, s); return `<div class="bx ${cls}" style="left:${v.x}px;top:${v.y}px;width:${v.w}px;height:${v.h}px;${more}">${inner}</div>`; };
  p.ov.innerHTML = (cur?.edit && cur.page === n ? frame(cur.rect, 'draft', HANDLES) : '') + (spot?.page === n ? frame(spot.rect, 'spot', '', `animation-delay:${spot.t0 - Date.now()}ms`) : '') + (prefs.askMarks === false ? '' : asks.html(n, p.pg, s)) + (drag?.k === 'pen' && drag.on && drag.p.n === n ? `<div class="strip c-${prefs.pen}" style="left:${drag.v.x}px;top:${drag.v.y}px;width:${drag.v.w}px;height:${drag.v.h}px"></div>` : '');
}
const drawBoxes = n => view.repaint(n);
/** The questions about words of one page, in the edition that is open. */
function excerptAt(quote,n){
  if(quote?.segments)return quote.segments.find(p=>p.n===n)?.text;
  return quote?.page===n?quote.text:undefined;
}
const asks=setupAsks({doc:()=>doc,repaint:n=>{if(doc)drawBoxes(n);},
  list:n=>convs().flatMap(c=>c.turns.flatMap(t=>{
    const text=excerptAt(t.quote,n);
    return text&&(!isLes()||(t.ed||c.ed)===doc.set.kind)?[{id:t.id,text,question:t.question}]:[];
  }))
});
/** A frame is on the page only while it is being drawn or adjusted. After that the crop in the conversation stands for it. */
function unframe(b = cur) { if (!b?.edit) return; b.edit = false; drawBoxes(b.page); if (b === cur && tab === 'ask') keepScroll(boxPanel); }
/** Shows for a moment where on the page a crop came from. */
let spot = null;
async function glimpse(b) {
  const d = doc; await jump(() => view.show(b.page, b.rect, 'nearest')); if (doc !== d) return; controls(); if (b.edit) return;
  const my = spot = { page: b.page, rect: b.rect, t0: Date.now() }; drawBoxes(b.page); setTimeout(() => { if (spot === my) { spot = null; if (doc === d) drawBoxes(b.page); } }, 1600);
}

/* tools */
function setMode(on) { if (on && doc?.kind === 'lesson') return toast('教材不用框。選字，或按圖右下角的按鈕就能問。'); if (on) setPen(false); selMode = on; $('bSel').setAttribute('aria-pressed', on); $('stage').classList.toggle('sel', on); }
function setPen(on) {
  if (on && selMode) setMode(false);
  penMode = on; $('pens').classList.remove('held'); $('bPen').setAttribute('aria-pressed', on); $('stage').classList.toggle('pen', on); $('pens').hidden = !on; if (on) { pens(); closePop(); }
}
function pens() {
  $('pens').innerHTML = `${dots(prefs.pen)}<button type="button" data-pen="">${icon('check')}完成</button>`; $('stage').dataset.pen = prefs.pen;
}
$('pens').onclick = e => { const b = e.target.closest('[data-pen]'); if (!b) return; if (!b.dataset.pen) return setPen(false); setColor(b.dataset.pen); };
function setColor(k) { remember({ pen: k }); $('stage').dataset.pen = k; if (penMode) pens(); }
let popHold = false; // S is down: the toolbar comes up for what is selected meanwhile
const looks = () => { $('bPop').setAttribute('aria-pressed', prefs.selTool || popHold); };
function setPop(on) { popHold = false; remember({ selTool: on }); toast(on ? '選字後會跳出工具列，再按一下 S 關掉。' : '選字不會再跳工具列，要用時按 S。'); }
const spring = springKeys({
  KeyB: { on: () => selMode, set: setMode, hold: setMode },
  KeyH: { on: () => penMode, set: setPen, hold: on => { setPen(on); $('pens').classList.toggle('held', on); }, tap: () => { const s = pageSelection(view, $('pages'), true); if (s && inSight(s)) { paintText(s); return true; } return false; } },
  KeyS: { on: () => prefs.selTool, set: setPop, hold: on => { popHold = on; looks(); }, down: () => showSelection() },
});

let drag = null;
const local = (e, p) => { const r = p.el.getBoundingClientRect(), c = (v, m) => Math.max(0, Math.min(m, v)); return [c(e.clientX - r.left, r.width), c(e.clientY - r.top, r.height)]; };
$('pages').addEventListener('mousedown', e => { if (drag) e.preventDefault(); }); // drawing must not select text
/** The letter next to a point that is not quite on one: just before a line, just after it, or between two words. */
function caretBy(e) {
  for (const d of [0, 3, -3, 6, -6, 9, -9]) {
    const span = document.elementFromPoint(e.clientX + d, e.clientY)?.closest('.textLayer span'), t = span && document.createTreeWalker(span, NodeFilter.SHOW_TEXT).nextNode(); if (!t) continue;
    const p = d || document.caretPositionFromPoint ? null : document.caretRangeFromPoint(e.clientX, e.clientY), c = d ? null : p ? { offsetNode: p.startContainer, offset: p.startOffset } : document.caretPositionFromPoint?.(e.clientX, e.clientY); return c && span.contains(c.offsetNode) ? { node: c.offsetNode, at: c.offset } : { node: t, at: d < 0 ? t.length : 0 };
  } return null;
}
$('pages').addEventListener('pointerdown', e => {
  const p = view.at(e.target), text = doc?.kind === 'lesson'; if (p) view.touch(p.n); if (e.button || !p?.pg || e.target.closest('.qm') || (e.target.closest('.an a') && !selMode && !e.shiftKey) || (text && e.target.closest('.x,.plot,button,input,a,label'))) return;
  const [x, y] = local(e, p), s = view.scaleOf(p.n), h = e.target.dataset.h, onDraft = !!e.target.closest('.bx'); spring.begin(); if (!onDraft && !selMode && !e.shiftKey) unframe();
  if (h) { const v = p.pg.toView(cur.rect, s); drag = { k: 'size', ax: h.includes('w') ? v.x + v.w : v.x, ay: h.includes('n') ? v.y + v.h : v.y, old: cur.rect }; }
  else if (onDraft) { const v = p.pg.toView(cur.rect, s); drag = { k: 'move', dx: x - v.x, dy: y - v.y, v, old: cur.rect }; }
  else if ((selMode || e.shiftKey) && !text) drag = { k: 'new', ax: x, ay: y, old: cur };
  else if (penMode && !text && !e.target.closest('.textLayer span,a')) { const from = caretBy(e); drag = from ? { k: 'text', from } : { k: 'pen', ax: x, ay: y }; } // on text the browser's own selection draws the line
  else {
    getSelection().removeAllRanges(); // a press on selected text would drag that text instead of selecting anew
    for (const q of view.live.values()) q.tl.firstChild?.classList.add('selecting');
    return;
  }
  drag.p = p; drag.s = s; getSelection().removeAllRanges(); closePop(); e.preventDefault(); $('pages').setPointerCapture(e.pointerId); $('vp').focus({ preventScroll: true });
});
$('pages').addEventListener('pointermove', e => {
  if (!drag) return; if (drag.k === 'text') { const f = drag.from, c = caretBy(e); if (c && f.node.isConnected) getSelection().setBaseAndExtent(f.node, f.at, c.node, c.at); return; }
  const p = drag.p, [x, y] = local(e, p); let v;
  if (drag.k === 'move') {
    const { w, h } = drag.v, W = p.el.clientWidth, H = p.el.clientHeight;
    v = { x: Math.max(0, Math.min(W - w, x - drag.dx)), y: Math.max(0, Math.min(H - h, y - drag.dy)), w, h };
  } else {
    v = { x: Math.min(x, drag.ax), y: Math.min(y, drag.ay), w: Math.abs(x - drag.ax), h: Math.abs(y - drag.ay) };
    if ((drag.k === 'new' || drag.k === 'pen') && !drag.on) { if (v.w < 5 && v.h < 5) return; drag.on = true; if (drag.k === 'new') { const o = cur; cur = { id: uid(), page: p.n, draft: true, edit: true, turns: [] }; if (o?.edit && o.page !== p.n) drawBoxes(o.page); } }
  }
  if (drag.k === 'pen') drag.v = v; else cur.rect = p.pg.toDoc(v, drag.s);
  drawBoxes(p.n);
});
function endDrag(cancel) {
  const d = drag; drag = null; if (!d) return; if (d.k === 'text') return void (cancel && getSelection().removeAllRanges()); // the selection is painted like any other
  if (d.k === 'pen') { drawBoxes(d.p.n); if (d.on && !cancel) paintArea(d); return; }
  const undo = () => { if (d.k === 'new') cur = d.old; else cur.rect = d.old; drawBoxes(); };
  if (cancel) return undo();
  if (d.k === 'new' && !d.on) return;
  const v = d.p.pg.toView(cur.rect, d.s);
  if (v.w < 8 || v.h < 8) { undo(); return toast('框太小了，再拖大一點。'); }
  if (d.k === 'new') setMode(false);
  if (d.k === 'new' || cur.rect.some((x, i) => Math.abs(x - d.old[i]) > 0.01)) capture(cur);
}
$('pages').addEventListener('pointerup', e => {
  const did = drag?.k, was = cur?.ready; if (!did) return; endDrag(false);
  if (e.pointerType === 'mouse' && cur?.edit && cur.ready !== was) { const b = cur; spring.after(() => { if (cur === b && tab === 'ask' && !$('dlg').open) $('q').focus({ preventScroll: true }); }); } // a new box: the question can be typed at once
  spring.end();
});
$('pages').addEventListener('pointercancel', () => { endDrag(true); spring.end(); });

/** Re-render the crop from the source file and show the box in the panel. */
async function capture(b,cropOnly=false) {
  resetLinks(b,cropOnly);
  if (b.cropUrl) URL.revokeObjectURL(b.cropUrl);
  b.cropUrl = b.crop = b.ctx = b.grid = null; b.err = null;
  const d=doc,rect=[...b.rect];
  const mine = b.ready = (async () => {
    const p = await d.page(b.page), [c, t] = await Promise.all([p.crop(rect), p.exact()]);
    return () => {
      b.crop=c;b.cropUrl=URL.createObjectURL(c.blob);b.noTextLayer=!t.has;
      readBox(b,d,t,rect);
    };
  })();
  if (cur === b) { drawBoxes(b.page); side(true, 'ask'); }
  try { const apply = await mine; if (b.ready === mine) apply(); }
  catch (e) { console.warn(e); toast('裁切圖產生失敗，請重框一次。'); }
  if (cur === b) panel();
}
function readBox(b,d,t,rect){
  b.ctx=boxContext(t,rect);
  b.grid=d.kind==='pdf'&&t.has?tableRows(t,rect):null;
  if(b.grid)b.ctx.boxText=tableTSV(b.grid);
}
function setCur(b) { cur = b; if (doc) drawBoxes(); panel(); }
async function openBox(id) {
  const b = rec.boxes.find(x => x.id === id), d = doc; if (!b) return;
  unframe(); turnTo(boxMode(b) || mode); setCur(b); side(true, 'ask'); glimpse(b);
  if (!b.cropUrl) { b.cropUrl = await cropImage(d.sha256, b.id); if (cur === b) panel(); }
  if(!b.ctx&&doc===d&&cur===b&&d.kind==='pdf'){
    try{
      const text=await (await d.page(b.page)).exact();
      if(doc===d&&cur===b){readBox(b,d,text,b.rect);keepScroll(boxPanel);}
    }catch{/* The saved crop remains usable without a text layer. */}
  }
}

/* ---------- highlighter ---------- */
const undos = []; // what Ctrl+Z takes back, the last one at the end
/** `key`: the document it was done to (a sha256, or draftKey for a whole lesson). Ctrl+Z only reaches what belongs to the open document, or to none: anything else would change out of sight. */
const did = (text, fn, key = '') => { const one = { fn, key }; undos.push(one); if (undos.length > 50) undos.shift(); if (text) toast(text, '復原', () => { const i = undos.indexOf(one); if (i >= 0) undos.splice(i, 1); fn(); }); };
const undoAt = () => undos.findLastIndex(u => !u.key || (doc && $('empty').hidden && [doc.sha256, draftKey(doc)].includes(u.key)));
/** A document that was left and opened again has a new record; the one that is on screen is the one to change. */
const live = (d, r) => { const h = doc?.sha256 === d.sha256 ? { doc, rec } : held.get(d.sha256); return h ? [h.doc, h.rec] : [d, r]; };
const docInfo = d => ({ sha256: d.sha256, name: d.name, size: d.size, kind: d.kind, pages: d.pages, ...(d.kind === 'lesson' && { lesson: d.id }) });
/** `set`: only these of it were changed; the server may know more about the rest, from another computer. */
const saveMark = (d, m, set) => api('mark', { doc: docInfo(d), mark: m, ...(set && { set }) })
  .then(() => deskReader.markChanged(d.sha256)).catch(e => toast('畫線沒有存下來：' + e.message));
const dropMark = (d, r, m) => {
  r.marks = r.marks.filter(x => x.id !== m.id);
  return api('delete', { kind: 'mark', sha: d.sha256, id: m.id })
    .then(() => deskReader.markChanged(d.sha256)).catch(e => { if (e.code !== 'gone') toast(e.message); });
};
/** Marks that were removed come back, unless they already did. */
const bringMarks = (d, r, l) => { for (const m of l) if (!r.marks.some(x => x.id === m.id)) { if (d.kind === 'lesson') d.spot(m); r.marks.push(m); saveMark(d, m, []); } if (doc === d) marksChanged(); };
const marksChanged = n => { drawBoxes(n); marksTab(); };
/** New strips replace the ones they cover. */
function addMarks(list) {
  const d = doc, r = rec, gone = r.marks.filter(m => list.some(x => covered(m, x))); if (!list.length) return;
  for (const g of gone) if (g.note) { const x = list.find(x => covered(g, x)); x.note = [x.note, g.note].filter(Boolean).join('\n'); } // painting over a mark keeps what was written on it
  for (const m of gone) dropMark(d, r, m); for (const m of list) { r.marks.push(m); saveMark(d, m); } marksChanged();
  did('', () => { const [e, q] = live(d, r); for (const m of list) dropMark(e, q, m); bringMarks(e, q, gone); }, d.sha256);
}
function paintText(sel) { addMarks(fromSelection(sel, prefs.pen, uid, n => view.scaleOf(n))); getSelection().removeAllRanges(); closePop(); }
/** A drawn rectangle colours the text lines in it; where there is no text (a figure, a scan) the rectangle itself. */
async function paintArea({ p, s, v }) {
  const rect = p.pg.toDoc(v, s), t = await p.pg.exact(), stroke = t.has && v.h < 14 && strokeIn(t, rect), l = stroke && stroke.rects.length ? stroke : t.has ? linesIn(t, rect) : { rects: [] };
  if (!l.rects.length && (v.w < 6 || v.h < 4)) return;
  addMarks([{ id: uid(), page: p.n, color: prefs.pen, text: l.rects.length ? l.text.replace(/\s+/g, ' ').slice(0, 6000) : '', rects: l.rects.length ? strips(l.rects).slice(0, 400) : [rect] }]);
}
/* notes made from photos */
const slips = setupSlips({ host: $('slips'), vp: $('vp'), dlg: $('dlg'), menu: $('slipm'), view: () => view, now: () => ({ doc, rec }), info: docInfo, uid, mode: () => mode, model: () => model, toast, did, changed: () => marksTab(), dropped: () => { depth = 0; over(false); },
  sends: () => `照片和這一頁會送給 ${who()}（${label(model)}）。`, ended() { if (closing) setTimeout(() => { if (closing && !working1()) bye(); }, 400); } });
const photos = () => slips.add(); $('bPic').onclick = photos;
/** Something is still being answered or written. */
const working1 = () => jobs.size > 0 || slips.busy || desk.busy;
/* the highlights in the PDF file itself */
const save = setupSave($('dlg'), { now: () => ({ doc, rec }), toast, pictures: size => slips.pictures(size), done: (d, r, s) => { r.saved = s; api('saved', { doc: docInfo(d), saved: s }).catch(e => toast(e.message)); if (doc === d) marksTab(); } });
const unsaved = () => doc?.kind === 'pdf' && (rec.marks.length > 0 || !!rec.saved) && stamp(rec.marks) !== rec.saved?.sig;
/** Ask before the file is closed? Only when something changed since it was opened or since the last time the answer was "not now". */
const nag = () => prefs.askSave && !doc?.slides && unsaved() && stamp(rec.marks) !== rec.passed;
async function ask4pdf(why) { const r = rec, sig = stamp(r.marks), a = await save.ask(why); if (a === 'later') r.passed = sig; return a; }
function savePdf() {
  if (doc.kind !== 'pdf') return toast(doc.kind === 'lesson' ? '教材的畫線和註記會自動留著，不用存。' : '圖片檔不能存畫線，畫線會留在閱讀器裡。');
  if (!rec.marks.length && !rec.saved && !rec.slips?.length) return toast('還沒有畫線或便利貼可以存。'); ask4pdf('key');
}
/** Highlights that are in the file but not in this computer's records: it was written on another one. */
async function takeIn(d, r) {
  try {
    const list = []; for (const m of await d.written()) { const t = await (await d.page(m.page)).exact(); list.push({ id: uid(), ...m, text: lettersIn(t, m.rects).slice(0, 6000) }); }
    if (!list.length || r.marks.length || r.saved) return; r.marks.push(...list); for (const m of list) saveMark(d, m);
    r.saved = { sig: stamp(r.marks), name: d.name }; api('saved', { doc: docInfo(d), saved: r.saved }).catch(() => { }); if (doc === d) marksChanged();
  } catch (e) { console.warn(e); }
}
/** The mark under the pointer. The text lies above the colours, so the place is compared, not the element. */
function markAt(e) {
  const p = view.at(e.target); if (!p?.pg || !rec) return null; const [x, y] = local(e, p), s = view.scaleOf(p.n);
  return [...rec.marks].reverse().find(m => m.page === p.n && m.rects.some(r => { const v = p.pg.toView(r, s); return x >= v.x - 1 && x <= v.x + v.w + 1 && y >= v.y - 1 && y <= v.y + v.h + 1; })) || null;
}
let hoverAt = 0;
$('pages').addEventListener('pointermove', e => { if (drag || e.buttons || !rec?.marks.length || Date.now() - hoverAt < 60) return; hoverAt = Date.now(); $('pages').classList.toggle('onmark', !!markAt(e)); });
function editMark(m, patch) {
  const d = doc, r = rec, set = Object.keys(patch || {}), old = Object.fromEntries(set.map(k => [k, m[k]])), put = (x, p) => { Object.assign(x, p); saveMark(d, x, set); }, back = fn => () => fn(...live(d, r));
  if (patch) { put(m, patch); did('', back((e, q) => { const x = q.marks.find(z => z.id === m.id); if (x) { put(x, old); if (doc === e) marksChanged(); } }), d.sha256); }
  else { dropMark(d, r, m); did('已刪掉這條畫線。', back((e, q) => bringMarks(e, q, [m])), d.sha256); }
  marksChanged(m.page);
}

/* ---------- selected text and its little toolbar ---------- */
let pop = null; // {kind: page | answer | mark, …}
const closePop = () => { if (!pop) return; const p = pop, v = p.kind === 'note' && $('selpop').querySelector('textarea').value.trim(); pop = null; $('selpop').hidden = true;
  // the mark may be another object by now, when something came in from another computer, with a note from there: then both are kept
  const m = p.kind === 'note' && v !== p.was && rec.marks.find(x => x.id === p.mark.id); if (m) editMark(m, { note: [m.note !== p.was && !v.includes(m.note || '') && m.note, v].filter(Boolean).join('\n') || undefined }); };
/** Writing a note on a mark. It is kept however the little window closes. */
function writeNote(m, r) {
  if (noNotes) { closePop(); told = false; return restart(); }
  showPop({ kind: 'note', mark: m, was: m.note || '' }, r); const t = $('selpop').querySelector('textarea'), fit = () => { t.style.height = 'auto'; t.style.height = Math.min(220, t.scrollHeight + 2) + 'px'; }; fit(); t.oninput = fit; t.focus(); t.setSelectionRange(t.value.length, t.value.length);
  t.onkeydown = e => { if (e.isComposing || e.keyCode === 229) return; if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); e.stopPropagation(); closePop(); } };
}
/** Closes the toolbar once its place has really moved. The event of an earlier scroll can arrive just after it opened. */
const places = () => [$('vp').scrollTop, $('vp').scrollLeft, $('vp').scrollHeight, $('pPaper').scrollTop, $('pAsk').scrollTop], scrolled = () => { if (pop && places().some((y, i) => Math.abs(y - pop.at[i]) > 3)) closePop(); };
const popBtn = (k, i, t) => `<button type="button" data-s="${k}">${icon(i)}${t}</button>`;
function showPop(p, r) {
  pop = { ...p, place: r, at: places() }; const e = $('selpop'); e.className = p.kind; peek.close();
  e.innerHTML = p.kind === 'note' ? `<textarea rows="2" maxlength="4000" aria-label="註記" placeholder="寫一句註記，之後在畫線清單裡看得到">${esc(p.mark.note || '')}</textarea><button type="button" class="ln" data-s="done">完成</button>`
    : p.kind === 'answer' ? popBtn('meaning', 'bulb', '這是什麼意思') + popBtn('ask', 'ask', '問這段') + popBtn('copy', 'copy', '複製')
    : p.kind === 'mark' ? `${p.mark.note ? `<p>${esc(p.mark.note)}</p>` : ''}<span class="dr">${dots(p.mark.color, 'data-c')}</span>${p.mark.text ? popBtn('ask', 'ask', '問這段') + popBtn('copy', 'copy', '複製') : ''}${popBtn('note', 'edit', p.mark.note ? '改註記' : '註記')}${popBtn('del', 'del', '刪除')}`
      : popBtn('ask', 'ask', '問這段') + popBtn('explain', 'bulb', '解釋') + (doc.kind === 'lesson' ? popBtn('rewrite', 'edit', '改寫') + popBtn('note', 'text', '註記') : popBtn('translate', 'lang', '翻譯') + popBtn('note', 'edit', '註記')) + `<span class="dr">${dots('', 'data-c')}</span>`;
  if (mode==='normal' && doc.kind==='pdf' && !['note','answer'].includes(p.kind) && p.text) e.insertAdjacentHTML('beforeend',popBtn('discover','find','探索'));
  if(mode==='normal'&&p.kind!=='note'&&p.text)e.insertAdjacentHTML('beforeend',popBtn('later','shelf','稍後看')+popBtn('study','bulb','複習'));
  if (p.kind === 'page' && p.region) e.insertAdjacentHTML('beforeend', popBtn('pinRegion', 'frame', document.documentElement.lang.startsWith('en') ? 'Pin' : '釘選'));
  e.hidden = false; const w = e.offsetWidth, h = e.offsetHeight; let y = r.bottom + 8; if (y + h > innerHeight - 6) y = Math.max(6, r.top - h - 8);
  e.style.left = Math.max(6, Math.min(innerWidth - w - 6, (r.x ?? r.right) - w / 2)) + 'px'; e.style.top = Math.max(56, Math.min(innerHeight - h - 6, y)) + 'px';
}
/** The text of a selected part of an answer; formulas come back as LaTeX, page marks are left out. */
function answerSelection() {
  const s = getSelection(); if (!s.rangeCount || s.isCollapsed) return null; const r = s.getRangeAt(0).cloneRange(), up = n => (n.nodeType === 3 ? n.parentElement : n), a = up(r.startContainer)?.closest?.('.a'), z = up(r.endContainer)?.closest?.('.a');
  if (!a || !$('side').contains(a)) return null; if (z !== a) r.setEnd(a, a.childNodes.length);
  const k0 = up(r.startContainer).closest('.katex'), k1 = up(r.endContainer).closest('.katex'); if (k0) r.setStartBefore(k0); if (k1) r.setEndAfter(k1);
  const f = r.cloneContents(); for (const k of f.querySelectorAll('.katex')) k.replaceWith(`$${k.querySelector('annotation')?.textContent ?? k.textContent}$`); for (const x of f.querySelectorAll('.ct,button,summary')) x.remove(); for (const x of f.querySelectorAll('p,li,h4,h5,tr,div,br')) x.append('\n'); for (const x of f.querySelectorAll('td,th')) x.append(' ');
  const text = f.textContent.replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim().slice(0, 6000), v = a.closest('.pane').getBoundingClientRect(), b = [...s.getRangeAt(0).getClientRects()].filter(x => x.bottom > v.top + 4 && x.top < v.bottom - 4);
  const md = a.dataset.t && a.querySelector(':scope>.md'), own = md && md.contains(r.startContainer) && { in: a.dataset.t, at: offset(letters(md), r) };
  const last = r.endContainer.nodeType === 1 && r.endContainer.childNodes[r.endOffset - 1], eq = last?.matches?.('.katex') && [...last.querySelectorAll('.katex-html>.katex-base')].map(e => e.getBoundingClientRect()); // a formula has parts above and below each other
  return text && b.length ? { kind: 'answer', text, inBox: $('log').contains(a), r: eq?.length ? { right: eq.at(-1).right, top: Math.min(...eq.map(x => x.top)), bottom: Math.max(...eq.map(x => x.bottom)) } : b.at(-1), own } : null; // scrolled out of sight does not count
}
/** An old selection somewhere else in the file does not count. */
const inSight = s => { const v = $('vp').getBoundingClientRect(); return s.pages.some(p => p.rects.some(r => r[3] > v.top && r[1] < v.bottom)); };
const blocksOf = a => [...new Set((a || []).map(x => x.t.split('|')[0]))].slice(0, 5); // of a lesson
/** Opens the toolbar for what is selected now; false when nothing is. */
function showSelection() {
  const a = answerSelection(); if (a) { showPop(a, a.r); return true; }
  const s = doc && pageSelection(view, $('pages')); if (!s || !inSight(s)) return false;
  const v = $('vp').getBoundingClientRect(), r = s.pages.flatMap(p => p.rects).filter(x => x[3] > v.top && x[1] < v.bottom).at(-1); if (!r) return false;
  const { p, n, rects } = s.pages[0];
  let region;
  if (!$('readingDesk').hidden && s.pages.length === 1 && p.pg && rects.length) {
    const page = p.el.getBoundingClientRect();
    const x = Math.min(...rects.map(r => r[0])), y = Math.min(...rects.map(r => r[1]));
    region = p.pg.toDoc({ x: x - page.left, y: y - page.top, w: Math.max(...rects.map(r => r[2])) - x,
      h: Math.max(...rects.map(r => r[3])) - y }, view.scaleOf(n));
  }
  showPop({ kind: 'page', text: s.text, page: n, segments:s.segments, region, look: blocksOf(s.pages.flatMap(p => p.a || [])) }, { right: r[2], top: r[1], bottom: r[3] }); return true;
}
/** A formula is one thing: dragging over a part of it selects all of it, even where the browser finds no letter under the mouse. */
function wholeFormulas(from, to) {
  const s = getSelection(), of = n => { const k = (n?.nodeType === 3 ? n.parentElement : n)?.closest?.('.katex'); return k?.closest('.a,.leaf') ? k : null; }, r = document.createRange();
  if (!s.rangeCount || s.isCollapsed) { const k = of(from) || (from?.closest?.('.a,.leaf') && !from.closest('input,button,select,textarea,a,summary,figure') && of(to)); if (!k) return; r.selectNode(k); }
  else { const o = s.getRangeAt(0), a = of(o.startContainer), b = of(o.endContainer); if (!a && !b) return; if (a) r.setStartBefore(a); else r.setStart(o.startContainer, o.startOffset); if (b) r.setEndAfter(b); else r.setEnd(o.endContainer, o.endOffset); }
  s.removeAllRanges(); s.addRange(r);
}
let downAt = [0, 0], downOn = null, clicks = 0;
addEventListener('mousedown', e => { clicks = e.detail; }, true);
addEventListener('pointerdown', e => { downAt = [e.clientX, e.clientY]; downOn = e.target; if (!e.target.closest?.('#selpop')) closePop(); if (!e.target.closest?.('#openm,#bOpen')) $('openm').hidden = true; if (!e.target.closest?.('#laym,#bLay')) lay.close(); if (!e.target.closest?.('#shelm,[data-more],[data-put]')) shelves.close(); if (listOn && !e.target.closest?.('#chead')) showList(false); if (!e.target.closest?.('#whym,#bWhy,#eds')) les.close(); if (e.target.closest?.('.pane')) spring.begin(); if (!e.button && !e.shiftKey && e.target.closest?.('.a') && !e.target.closest('button,a,summary,textarea')) getSelection().removeAllRanges(); });
addEventListener('pointercancel', () => { for (const p of view.live.values()) p.tl.firstChild?.classList.remove('selecting'); spring.end(); });
addEventListener('pointerup', e => {
  if ($('artifactStudio')?.open) return;
  for (const p of view.live.values()) p.tl.firstChild?.classList.remove('selecting');
  if (e.target.closest?.('#selpop') || e.button) return;
  const onPage = !!e.target.closest?.('#pages'), still = Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) < 4;
  setTimeout(() => { // the browser updates the selection after this event
    if (!still || clicks > 1) wholeFormulas(downOn, e.target); else if (!getSelection().isCollapsed) wholeFormulas();
    const s = doc && pageSelection(view, $('pages'), penMode), a = !s && answerSelection(), wants = prefs.selTool || popHold, pen = penMode; spring.end();
    if (s && pen) return paintText(s);
    if ((s || a) && wants) return showSelection();
    if (s && !still) { const n = LS.get('hint', 0); if (n < 3) { LS.set('hint', n + 1); toast('按 S 問這段，按 H 畫線。', '每次都跳出來', () => setPop(true)); } }
    if (onPage && still && !s && !selMode && !e.target.closest('a,.bx,.qm')) { const m = markAt(e); if (m) showPop({ kind: 'mark', mark: m, text: m.text, page: m.page, look: blocksOf(m.a) }, { x: e.clientX, top: e.clientY - 8, bottom: e.clientY + 8 }); }
  });
});
/** Copied formulas are LaTeX, not the letters and the hidden words the browser would take. */
addEventListener('copy', e => {
  const s = getSelection(); if (!s.rangeCount || s.isCollapsed) return;
  if (s.anchorNode.parentElement?.closest('.textLayer')) { e.clipboardData.setData('text/plain', String(s)); return e.preventDefault(); } // every word is a box of its own there: as rich text each would become a line
  if (!s.getRangeAt(0).cloneContents().querySelector('.katex')) return;
  const text = answerSelection()?.text || (isLes() && pageSelection(view, $('pages'))?.text); if (text) { e.clipboardData.setData('text/plain', text); e.preventDefault(); }
});
addEventListener('blur', () => spring.lost());
for (const p of ['pPaper', 'pAsk']) $(p).addEventListener('scroll', scrolled, { passive: true });
$('selpop').onmousedown = e => { if (e.target.nodeName !== 'TEXTAREA') e.preventDefault(); }; // keep the selection
$('selpop').onclick = async e => {
  const b = e.target.closest('button'), p = pop; if (!b || !p) return; const k = b.dataset.s, c = b.dataset.c, about = p.kind === 'answer' ? { text: p.text, from: 'answer', ...(!p.inBox && p.own) } : { page: p.page, text: p.text, ...(p.segments&&{segments:p.segments}), ...(p.look?.length && { look: p.look }) };
  if (c) { if (p.kind === 'mark') { editMark(p.mark, { color: c }); return closePop(); } setColor(c); const s = pageSelection(view, $('pages'), true); if (s) paintText(s); return closePop(); }
  if (k === 'note' && p.kind === 'mark') return writeNote(p.mark, p.place);
  if (k === 'note') { const s = pageSelection(view, $('pages'), true), l = s ? fromSelection(s, prefs.pen, uid, n => view.scaleOf(n)) : []; if (!l.length) return closePop(); addMarks(l); getSelection().removeAllRanges(); return writeNote(l.at(-1), p.place); }
  closePop(); if (k === 'done') return;
  if (k === 'pinRegion') return deskReader.pinSelection(p.page, p.region);
  if(k==='later'||k==='study'){
    const source={...readerSource(),page:p.page||page(),text:p.text,rect:undefined};
    return k==='later'?kit.clip(source):kit.open('study',{source,start:'new'});
  }
  if (k==='discover') return discovery.open({page:p.page || page(),text:p.text});
  if (k === 'del') return editMark(p.mark);
  if (k === 'copy') return copy(p.text, '已複製。');
  if (k === 'meaning') return p.inBox ? ask(cur, MEANING, '', about) : askPaper(MEANING, about);
  if (k === 'rewrite') { getSelection().removeAllRanges(); return les.rewrite(p.text, p.look || []); }
  if (k === 'explain') return askPaper(EXPLAIN, about);
  if (k === 'translate') return askPaper(TRANSLATE(), about, { use: plans.models.some(m => m.id === prefs.translateModel) ? prefs.translateModel : model, quick: true });
  if (p.inBox) { cur.quote = about; side(true, 'ask'); } else { quote = about; side(true, 'paper'); saveDraft(); }
  $('q').focus();
};
async function copy(text, ok) { try { await navigator.clipboard.writeText(text); toast(ok); } catch { toast('瀏覽器不讓網頁複製，請直接選取文字。'); } }

/* ---------- left side: outline and marks ---------- */
let toc = [], onlyColor = '', nav = LS.get('nav', 'toc');
async function contents() {
  const d = doc; toc = []; $('toc').innerHTML = '<p class="wait">讀取目錄…</p>'; const list = await d.outline(); if (doc !== d) return; toc = list;
  $('toc').innerHTML = toc.map((t, i) => `<button type="button" class="ti" data-i="${i}" style="--l:${Math.min(t.level, 5)}"${t.page || t.url ? '' : ' disabled'}><span>${esc(t.title)}</span>${t.page ? `<small>${t.page}</small>` : ''}</button>`).join('') || `<div class="nil">${icon('toc')}<h3>這份檔案沒有附目錄</h3><p>可以按 Ctrl F 在整份檔案裡找字。</p></div>`; inToc();
}
/** Marks the outline entry the reader is in: the last one that starts above the upper part of the window. */
async function inToc() {
  if ($('nav').hidden || !toc.length) return; const list = toc, n = page(), here = list.filter(t => t.page === n && t.y != null && t.at === undefined);
  if (here.length) { const p = await doc.page(n); for (const t of here) t.at = p.toView([0, t.y, 1, t.y + 1], 1).y / p.h; if (toc !== list || page() !== n) return; }
  const w = view.where(); if (!w) return; const low = w.y + Math.min($('vp').clientHeight / 3, 150) / (view.live.get(n)?.el.offsetHeight || 1e9); let on = -1; toc.forEach((t, i) => { if (t.page && (t.page < n || (t.page === n && (t.at ?? 0) <= low))) on = i; });
  for (const b of $('toc').querySelectorAll('[aria-current]')) b.removeAttribute('aria-current'); const b = $('toc').querySelector(`[data-i="${on}"]`); if (b) { b.setAttribute('aria-current', 'true'); b.scrollIntoView({ block: 'nearest' }); }
}
$('toc').onclick = e => { const t = toc[e.target.closest('[data-i]')?.dataset.i]; if (!t) return; if (t.page) follow(t); else if (t.url) window.open(t.url, '_blank', 'noopener,noreferrer'); };
function marksTab() {
  const n = rec?.marks.length || 0, sl = rec?.slips || [], both = n + sl.length; $('mkn').hidden = !both; $('mkn').textContent = both; if (onlyColor && !rec.marks.some(m => m.color === onlyColor)) onlyColor = '';
  const s = rec?.saved, state = doc?.kind !== 'pdf' || (!n && !s && !sl.length) ? '' : !n && !s ? '<div class="sv"><span>也可以放進 PDF</span><button type="button" class="ln" data-mk="save" title="Ctrl S">存一份</button></div>' : `<div class="sv"><span>${unsaved() ? '還沒存進 PDF' : `已存進「${esc(s.name)}」`}</span><button type="button" class="ln" data-mk="save" title="Ctrl S">${unsaved() ? '存進 PDF' : '再存一份'}</button></div>`;
  const own = [...sl].sort((a, b) => a.page - b.page).map(s => `<button type="button" class="ml1 sl1" data-slip="${esc(s.id)}"><span>${esc(nameOf(s))}</span><small>${s.place === 'side' ? `第 ${s.page} 頁側邊` : s.place === 'on' ? `第 ${s.page} 頁上` : s.place === 'before' ? `第 ${s.page} 頁前面` : `第 ${s.page} 頁後面`}</small></button>`).join('');
  $('mks').innerHTML = (own && `<h3 class="mhd">便利貼</h3>${own}${n ? '<h3 class="mhd">畫線</h3>' : ''}`) + (own && !n ? state : listHtml(rec?.marks || [], onlyColor, state, isLes()));
}
const chosen = () => inOrder(rec.marks.filter(m => !onlyColor || m.color === onlyColor));
$('mks').onclick = async e => {
  const b = e.target.closest('button'); if (!b) return; const { only, mk, go: id, slip } = b.dataset; if (slip) return void jump(() => slips.seen(slip)).then(controls);
  if (only) { onlyColor = onlyColor === only ? '' : only; return marksTab(); }
  if (mk === 'save') return savePdf();
  const list = chosen().filter(m => m.text || m.note), text = (list) => list.map(m => `- ${m.text || '圖上的一塊'}（第 ${m.page} 頁）${m.note ? `\n  我的註記：${m.note.replace(/\n/g, '\n  ')}` : ''}`).join('\n');
  if (mk && !list.length) return toast('這些畫線沒有文字。');
  if (mk === 'copy') return copy(`# ${doc.name}：畫線重點\n\n` + list.map(m => `- ${m.text || '圖上的一塊'}（p. ${m.page}，${PENS[m.color]}）${m.note ? `\n  - 註記：${m.note.replace(/\n/g, '\n    ')}` : ''}`).join('\n'), `已複製 ${list.length} 條重點。`);
  if (mk === 'ask') { quote = { from: 'marks', text: text(list).slice(0, 6000) }; side(true, 'paper'); saveDraft(); return $('q').focus(); }
  const m = rec.marks.find(x => x.id === id); if (m?.shut) return toast('這段在你收起來的內容裡。', '全部打開', () => setPrefs({ lessonOff: [] }).catch(e => toast(e.message))); if (m?.lost) return toast('教材改過，原來那段文字已經不在了。'); if (m?.away) await relaid({ lang: doc.set.lang === 'zh' ? 'en' : 'zh' });
  if (m) { await jump(() => view.show(m.page, m.rects[0])); controls(); for (const s of document.querySelectorAll(`.mk[data-m="${CSS.escape(id)}"]`)) s.classList.add('look'); }
};
function navTab(to) { nav = to; LS.set('nav', to); for (const [k, pane, btn] of [['toc', 'toc', 'nToc'], ['mk', 'mks', 'nMk'], ['ws', 'shp', 'nWs']]) { $(pane).hidden = k !== to; $(btn).setAttribute('aria-selected', k === to); } inToc(); if (to === 'ws') shelves.pane(); }
function drawer(show) { $('nav').hidden = !show; $('bToc').setAttribute('aria-expanded', show); LS.set('drawer', show); if (show) navTab(nav); }
$('bToc').onclick = () => drawer($('nav').hidden); $('nx2').onclick = () => drawer(false); $('nToc').onclick = () => navTab('toc'); $('nMk').onclick = () => navTab('mk'); $('nWs').onclick = () => navTab('ws');

/* ---------- side panel ---------- */
function side(show, to = tab) {
  if (!show || to==='log' || to==='knowledge') practice.endCall();
  if (!show || to !== 'paper') practice.close();
  if(to==='knowledge' && (mode!=='normal' || doc?.kind!=='pdf'))to='paper';
  if (!show || to !== 'ask') unframe(); tab = to; $('side').hidden = !show; $('bAsk').setAttribute('aria-expanded', show);
  for (const [t, pane, btn] of [['paper', 'pPaper', 'tPaper'], ['ask', 'pAsk', 'tAsk'], ['log', 'pLog', 'tLog'], ['knowledge','pKnowledge','tKnowledge']]) { $(pane).hidden = t !== tab; $(btn).setAttribute('aria-selected', t === tab); }
  $('ask').hidden = tab === 'log'||tab==='knowledge'; discovery.sidebar.refresh(true); count(); if (show) grow();
  if (tab === 'log') { dials(); logTab(); } else if(tab==='knowledge')dials(); else panel();
  if (show && unseen && tab === 'paper') { unseen = false; follows = true; toQuestion(); }
}
const count = () => { const n = (rec?.boxes.length || 0) + convs().length; $('count').hidden = !n; $('count').textContent = n; };
const panel = () => { if (tab === 'paper') paper(); else if (tab === 'ask') boxPanel(); if(tab!=='knowledge') composer(); };
const target = () => (tab === 'paper' ? chat : cur);
/** A conversation stays in the way it was begun. Those from before there were two ways go on as 一般. */
const modeOf = c => (c.mode === 'private' ? 'private' : 'normal');
/** So does a box: its first question decides. '' while nothing was asked about it. */
const boxMode = b => { const first = b?.turns[0] || b?.job; return first ? modeOf(first) : ''; };
/** A passage picked in an answer or on the mind map: it may come from 匿名. */
const ofAnswer = q => ['answer', 'map'].includes(q?.from);
/** Whether what is asked here in 匿名 is written down all the same: by a setting, or because this one is on disk already. */
const stays = t => prefs.keepPrivate || !!(t?.turns.length && !t.unsaved);
/** The conversations about this file, the one used last first, also those whose first answer is still being written. */
const convs = () => {
  const l = [...rec?.chats || []], used = c => (c.job ? '~' : c.turns.at(-1)?.at || ''); for (const j of jobs) if (!j.t.rect && mine(j.d) && !l.includes(j.t)) l.push(j.t);
  return l.sort((a, b) => (used(a) < used(b) ? 1 : used(a) > used(b) ? -1 : 0));
};
/** 匿名 on: an empty private conversation, over the one that was open. Off: back to that one. The open box changes in the same way; one that nothing was asked about yet goes along. */
function turnTo(m) {
  if (m !== mode) { steps.enable(false); projects.clear(); practice.endCall();
    if(quote?.discussion)quote=null;
  }
  practice.close();
  if (m === mode) return;
  const b = cur, other = !!boxMode(b) && boxMode(b) !== m; mode = m; kit.refresh(); find.forget(); research?.mode(); discovery.mode(); studio.mode(); if (find.on) find.close();
  deskReader.load(doc, m === 'private');
  if (m === 'private') { aside = chat; chat = null; asideBox = other ? b : null; if (other) cur = null; const box = $('q').value, was = secret() && (!box || box === docTabs.saved(doc)?.secret?.over || docTabs.saved(doc)?.secret?.q.includes(box)) ? takeSecret() : null; if (was) { $('q').value = was.q; quote ??= was.quote; grow(); } } // what was typed goes along; the draft of 一般 stays where it is
  else { const same = asideBox && b?.page === asideBox.page && `${b.rect}` === `${asideBox.rect}`; chat = aside; aside = null; if (!b || other || same) cur = asideBox; asideBox = null; if (ofAnswer(quote)) quote = null; unseen = true; const kept = doc && LS.get('draft', {})[draftKey(doc)]; if (kept?.q && kept.q !== $('q').value) { keepSecret(kept.q); $('q').value = kept.q; quote ??= kept.quote || null; grow(); } }
  if (cur !== b) drawBoxes(); map.draw(); if (doc) files.hush(doc.sha256, m === 'private');
}
/** Puts a conversation into the panel, at its last question. The switch for 匿名 follows it. */
function toChat(c) { turnTo(modeOf(c)); chat = c; unseen = true; side(true, 'paper'); }
const isLes = () => doc?.kind === 'lesson';
/** The input area belongs to the open tab. */
function composer() {
  const p = tab === 'paper', b = cur, t = target(), job = t?.job, can = p ? !!doc : !!b, about = p ? quote : b?.quote, m = mode, full = !!$('q').value.trim(), act = job && !full ? '停止' : job ? '排在後面' : '送出';
  $('go').innerHTML = icon(job && !full ? 'stop' : 'send') + `<span class="vh">${act}</span>`; $('go').title = act; $('go').disabled = !can; $('q').disabled = !can;
  $('q').placeholder = job ? '先寫下一題，會排在後面' : p ? (quote ? '針對這段提問' : chat?.turns.length ? (isLes() ? '繼續問' : '繼續問這篇') : isLes() ? '問這份教材' : '問這篇論文') : !b ? '先框選，再問' : b.turns.length ? '繼續追問這張圖' : prefs.ask.box.length ? '或自己輸入問題' : '問這張圖';
  const project=p&&$('side').hasAttribute('data-project');
  if(project)$('q').placeholder=discussText('查詢目前專案，送出前先預覽','Search this project. Preview before sending.');
  const chips = !can || job || project || p&&quote?.discussion&&chat?.turns.length ? [] : p ? (quote ? (quote.from === 'map' ? MAPASK.slice(quote.nodes.length > 1 ? 1 : 0, quote.nodes.length > 1 ? 3 : 1) : isLes() ? QUOTED : prefs.ask.quote) : chat?.turns.length ? [] : isLes() ? first(prefs.lessonOff) : prefs.ask.paper) : b.turns.length ? [] : prefs.ask.box;
  const limited=tab==='ask'?selectedLinks(b):null;
  $('chips').innerHTML = limited?'':chips.map(x => `<button type="button" data-p="${esc(x)}">${esc(x)}</button>`).join('');
  $('chips').classList.toggle('sep', !!(p && chat?.turns.length)); $('chips').classList.toggle('few', !!(p && !chat?.turns.length));
  $('att').hidden = !about||project; $('att').innerHTML = about&&!project ? `<span>${about.from === 'map' ? `心智圖：「${esc(about.names)}」` : about.page ? `第 ${about.segments?span(about.segments.map(p=>p.n)):about.page} 頁：` : about.from === 'marks' ? '螢光筆畫的重點：' : '回答裡的：'}${about.from === 'map' ? '' : `「${quoteHtml(about.text, isLes() || (!about.page && about.from !== 'marks'))}」`}</span><button type="button" class="sq" aria-label="不要引用這段" title="不要引用這段">${icon('close')}</button>` : '';
  const focused=p&&!project&&!!about?.discussion;
  $('att').toggleAttribute('data-focused',focused);
  if(p&&about?.page&&about.text&&!project){
    const tools=document.createElement('div');tools.className='context-tools';
    const action=document.createElement('button');action.type='button';
    action.dataset.discuss=focused?'source':'focus';
    action.textContent=focused?discussText('回到原文','Source'):discussText('只談這段','Discuss only this passage');
    if(!focused||!about.segments)tools.append(action);
    for(const part of about.segments||[]){
      const link=document.createElement('button');link.type='button';link.dataset.excerpt=part.n;
      link.textContent=discussText('第 '+part.n+' 頁','p. '+part.n);
      link.title=part.text.slice(0,120);tools.append(link);
    }
    if(focused){
      const hint=document.createElement('small');
      hint.textContent=discussionContext(about);
      tools.append(hint);
    }
    $('att').querySelector('span').prepend(tools);
    $('att').prepend($('att').querySelector(':scope>.sq'));
  }
  $('ask').classList.toggle('priv', m === 'private');
  dials(); const level = prefs[vendor(model) + 'Ask'], free = level === 'same' && plans.codex.free;
  const sends = [...(p ? ['整份文字', prefs.pagePicture && !isLes() && '這頁的畫面'] : ['框選的圖', '相關文字']), m === 'normal' && plans.notes && prefs[p ? 'kgPaper' : 'kg'] && '找到的筆記'].filter(Boolean);
  $('mdl').title = nobody(plans) ? '' : `${listed(sends)}會送給 ${who()}。` + (m === 'private' ? (stays(t) ? '沒有工具，不讀電腦的記憶。' : '沒有工具，不讀電腦的記憶，關掉分頁就清掉。') : level === 'all' ? '它能用電腦的工具和記憶，改檔案、跑指令都不會先問你。' : free ? '你的 Codex 設定是完全存取，它動手前不會先問。' : level === 'auto' ? '它能用電腦的工具和記憶，有風險的動作才會問你。' : '它能用電腦的工具和記憶，要動手時會先問你。');
  if(focused&&!nobody(plans))$('mdl').title=discussionContext(about)+' · '+who();
  if(limited)$('mdl').title=discussText('只附框圖與勾選的文字，送出前可核對。','Only the crop and checked excerpts. Preview before sending.');
  if(project&&!nobody(plans))$('mdl').title=discussText('只送確認後的問題和專案條目','Only the approved question and project entries')+' · '+who();
  if($('rkRail')){
    $('rkRail').toggleAttribute('data-focused',focused);
    $('rkRail').toggleAttribute('data-excerpts',!!limited);
    paintScope();
  }
  $('mdl').classList.toggle('fg', !limited && !focused && !project && m === 'normal' && level === 'all');
}
/** With the answers about a box on screen and no other box to go back to, the same place on the page is asked about from the start. */
$('bMode').onclick = () => {
  const b = cur; if (chat?.job || boxMode(b) && b.job) toast('這段對話會繼續答完，在提問紀錄裡。');
  turnTo(mode === 'private' ? 'normal' : 'private'); if (tab === 'ask' && b && !cur) { cur = { id: uid(), page: b.page, rect: [...b.rect], draft: true, turns: [] }; capture(cur); }
  mark = null; drawBoxes(); side(true, tab === 'log' ? 'paper' : tab); $('q').focus();
};
$('anon').lastElementChild.onclick = () => $('bMode').click();
const nil = (i, title, text) => `<div class="nil">${icon(i)}<h3>${title}</h3><p>${text}</p></div>`;
const jobHtml = (t, doing) => {
  const my = t.job; if (!my) return '';
  return `<div class="u">${aboutHtml(my.about)}${esc(my.q)}</div><div class="a job"><ol class="steps"></ol><div class="md live"></div><div class="asks"></div><p class="wait"><span>${esc(label(my.model))} <span class="stage">${esc(my.stage || doing)}</span>… <span class="sec" data-t0="${my.t0}"></span></span></p></div>`;
};
const queueHtml = t => (t.wait || []).map((w, i) => `<div class="u q"><small>排隊中</small>${esc(w.q)}<button type="button" class="sq" data-w="${i}" aria-label="不要問這題了" title="不要問這題了">${icon('close')}</button></div>`).join('');
const errHtml = (t, k) => (t.err && !t.job ? `${k === 'k' ? `<div class="u">${aboutHtml(t.last?.about)}${esc(t.last?.q || '')}</div>` : ''}<div class="er" role="alert">${icon('warn')}<p>${esc(t.err)}</p><button class="ln" data-${k}="retry">重試</button></div>` : '');
function boxPanel() {
  const b = cur;
  if (!b) {
    $('cur').innerHTML = doc ? nil('frame', '框一個公式、圖或電路', '按住 B 或 Shift，在頁面上拖出一個框。送出後框會收起來，截圖留在對話裡。問過的在「提問紀錄」。') : '';
    $('log').innerHTML = '';
    return;
  }
  $('cur').innerHTML = `${b.cropUrl ? `<button type="button" class="cropf" data-c="where" title="看它在頁面的哪裡"><img class="crop" alt="框起來的圖" src="${b.cropUrl}"></button>` : `<p class="wait">${b.draft ? '裁切中…' : '載入圖…'}</p>`}
  <div class="cap"><span>第 ${b.page} 頁${b.noTextLayer ? '，此頁沒有文字層' : ''}${b.unsaved ? '，匿名、不留紀錄' : ''}</span>${b.edit || b.job ? '' : '<button data-c="again">重框</button>'}${b.draft && !b.job ? '<button data-c="drop">取消</button>' : ''}</div>`;
  if (mode==='normal' && doc.kind==='pdf' && b.cropUrl) $('cur').querySelector('.cap').insertAdjacentHTML('beforeend','<button data-c="discover">探索</button>');
  if(doc.kind==='pdf'&&b.ctx&&!deskReader.covered(b.page)){
    const caption=b.ctx.caption;
    if(caption)$('cur').insertAdjacentHTML('beforeend',`<button class="box-caption" type="button" data-c="caption" title="${discussText('回到圖表說明','Go to caption')}"><b>${b.grid?discussText('表格標題','Table title'):discussText('相關圖說','Caption')}</b><span>${esc(caption)}</span>${icon('next')}</button>`);
    if(b.grid){
      const table=b.grid.map(row=>'<tr>'+row.map(cell=>'<td>'+esc(cell)+'</td>').join('')+'</tr>').join('');
      $('cur').insertAdjacentHTML('beforeend',`<section class="box-table"><div><span>${b.grid.length} × ${b.grid[0].length}　${discussText('表格預覽','Table preview')}</span><button type="button" data-c="copyTable">${icon('copy')}${discussText('複製表格','Copy table')}</button></div><div tabindex="0"><table>${table}</table></div></section>`);
    }
    const owner=doc;
    figurePanel($('cur'),b,owner,{
      mode,covered:deskReader.covered,toast,changed:()=>{composer();saveDraft();},refresh:refreshLinks,
      active:()=>doc===owner&&cur===b,
      caption:()=>showSource(b.page,b.ctx.caption),
      async show({n,rects}){
        mark={page:n,rects};
        await jump(()=>view.show(n,rects[0]));
        if(doc===owner&&cur===b){controls();drawBoxes();}
      },
    });
  }else if(selectedLinks(b)){
    const clear=document.createElement('button');clear.type='button';
    clear.textContent=discussText('已遮蓋 · 取消附加','Covered · Remove attachments');
    clear.onclick=()=>{resetLinks(b);keepScroll(panel);};$('cur').append(clear);
  }
  $('log').innerHTML = b.turns.map(turnHtml).join('') + jobHtml(b, '正在看圖') + errHtml(b, 'c') + queueHtml(b);
  fitTex($('log')); fillJob(b);
}
const keepScroll = f => { const y = ['pAsk', 'pPaper'].map(p => $(p).scrollTop); f(); ['pAsk', 'pPaper'].forEach((p, i) => { $(p).scrollTop = y[i]; }); };
const day = at => {
  const d = new Date(at), midnight = new Date().setHours(0, 0, 0, 0), ago = Math.ceil((midnight - d) / 864e5), time = timeOf(d);
  return ago <= 0 ? `今天 ${time}` : ago === 1 ? `昨天 ${time}` : `${dayOf(d, d.getFullYear() !== new Date().getFullYear())} ${time}`;
};
const asked1 = c => c.turns[0]?.question || c.job?.q || c.last?.q || '', about1 = c => [c.turns.length && `${c.turns.length} 個問題`, c.job ? '還在回答' : c.turns.length && day(c.turns.at(-1).at)].filter(Boolean);
/** Which editions of the lesson a conversation is about. */
const editions = c => [...new Set([...c.turns.map(t => t.ed || c.ed), c.job?.d.set?.kind])].filter(Boolean).map(k => NAMES[k]).join('、');
const entry = (k, id, sign, title, facts) => `<div class="it" data-${k}="${esc(id)}"><button class="t">${sign}<span>${esc(title)}<small>${esc(facts.join('，'))}</small></span></button><button data-x class="sq" aria-label="刪除" title="刪除">${icon('del')}</button></div>`;
function logTab() {
  count();
  const list = [...rec?.boxes || []].sort((a, b) => a.page - b.page || a.createdAt.localeCompare(b.createdAt)), kept = x => (x.unsaved ? ['匿名，關掉分頁就清掉'] : []);
  const chats = convs().map(c => entry('chat', c.id, icon(modeOf(c) === 'normal' ? 'doc' : 'mask'), asked1(c), [isLes() ? editions(c) : '整篇', ...about1(c), ...kept(c)])).join('');
  $('pLog').innerHTML = chats + list.map(b => {
    const t = b.turns[0], ds = b.turns.map(x => x.dest || {});
    const facts = [`第 ${b.page} 頁`, KIND[t.answer.read.kind] || '其他', ...kept(b)];
    if (b.turns.length > 1) facts.push(`追問 ${b.turns.length - 1} 次`);
    if (ds.some(d => d.note)) facts.push('已存成筆記');
    return entry('id', b.id, `<span class="th" data-th="${esc(b.id)}">${b.cropUrl ? `<img alt="" src="${b.cropUrl}">` : ''}</span>`, t.question, facts);
  }).join('') || chats || nil('ask', '這份檔案還沒有提問紀錄', '問過的整篇問題和框選都會列在這裡，下次打開同一個檔案也還在。匿名的不會留。');
  thumbs();
}
/** The crops of the listed frames, one after the other, for as long as the list is on screen. */
async function thumbs() {
  const d = doc; for (const b of [...rec?.boxes || []]) {
    if (b.cropUrl) continue; if (doc !== d || tab !== 'log') return;
    b.cropUrl = await cropImage(d.sha256, b.id).catch(() => ''); const e = b.cropUrl && doc === d && $('pLog').querySelector(`[data-th="${CSS.escape(b.id)}"]`); if (e) e.innerHTML = `<img alt="" src="${b.cropUrl}">`;
  }
}
$('pLog').onclick = async e => {
  const it = e.target.closest('.it'); if (!it) return;
  const id = it.dataset.id, cid = it.dataset.chat, x = e.target.closest('[data-x]'), d = doc, r = rec;
  if (!x && cid) return toChat(convs().find(c => c.id === cid));
  if (!x) return openBox(id);
  const kind = cid ? 'chat' : 'box', list = cid ? 'chats' : 'boxes', key = cid || id, at = r[list].findIndex(v => v.id === key), item = r[list][at];
  if (!item || item.job) return toast('這一題還在回答，先停止再刪。'); const sha = item.sha || d.sha256;
  try { await api('delete', { kind, sha, id: key }); } catch (err) { return toast(err.message); }
  r[list].splice(at, 1); if (chat === item) chat = null; if (aside === item) aside = null; if (cur === item) cur = null; if (asideBox === item) asideBox = null; if (mine(d)) { drawBoxes(); logTab(); }
  did(cid ? '已刪除這段對話。' : '已刪除這張圖和它的問答。', async () => {
    let back; try { ({ item: back } = await api('restore', { sha, id: key })); } catch (err) { return toast(err.message); }
    const [e, q] = live(d, r), now = q[list].find(v => v.id === key); Object.assign(now || item, back); if (!now) q[list].splice(at, 0, item); if (mine(e)) { drawBoxes(); if (tab === 'log') logTab(); else count(); }
  }, draftKey(d));
};

/* ---------- asking ---------- */
setInterval(() => { for (const e of document.querySelectorAll('.sec')) e.textContent = `${Math.round((Date.now() - e.dataset.t0) / 1000)} 秒`; }, 500);
const jobAt = t => (t === (tab === 'paper' ? chat : tab === 'ask' ? cur : null) ? $(tab === 'paper' ? 'plog' : 'log').querySelector('.job') : null);
/** Steps, permission questions and text so far of a running question, if it is on screen. */
function fillJob(t) {
  const my = t.job, e = my && jobAt(t); if (!e) return;
  e.querySelector('.steps').innerHTML = stepsHtml(my.steps); const asks = e.querySelector('.asks'), cards = my.asks.map(a => askHtml(a, who(my.model), vendor(my.model) !== 'codex' && prefs[vendor(my.model) + 'Ask'] === 'ask')).join(''); if (asks.kgrWas !== cards) { asks.innerHTML = cards; asks.kgrWas = cards; } // a new step must not take a button away under the mouse
  e.querySelector('.stage').textContent = my.asks.length ? '在等你允許' : my.stage; liveText(t);
}
let follows = true, liveAt = 0, liveTimer = 0;
$('pPaper').addEventListener('wheel', () => { follows = false; }, { passive: true });
/** Shows the text written so far, at most eight times a second, and keeps the question in view at the top. */
function liveText(t) {
  const my = t.job, e = my && jobAt(t), wait = 120 - (Date.now() - liveAt); if (!e) return;
  if (wait > 0) { clearTimeout(liveTimer); liveTimer = setTimeout(() => liveText(t), wait); return; }
  liveAt = Date.now(); const l = e.querySelector('.live'); l.innerHTML = t === chat ? md(my.text, citeIn(my.d.set?.kind), my.mode === 'normal') : ''; fitTex(l); toQuestion();
}
function toQuestion() {
  const job = $('plog').querySelector('.job'), id = chat?.turns.at(-1)?.id, u = job ? job.previousElementSibling : (id && $('plog').querySelector(`.u[data-u="${CSS.escape(id)}"]`)) || [...$('plog').querySelectorAll('.u:not(.q)')].at(-1), p = $('pPaper'); if (!u || !follows || tab !== 'paper') return;
  const f = u.closest('.fu'), v = p.getBoundingClientRect(), y = u.getBoundingClientRect().top - v.top;
  if (!f) p.scrollTop += y - 10 - $('chead').offsetHeight; else { if (y < 30 || y > v.height - 150) p.scrollTop += y - v.height * (job ? 0.5 : 0.25); follows = false; } // under the words it is about: what is being read stays in place
  const a = $('plog').querySelector('.job .perm:last-child'), over = a ? a.getBoundingClientRect().bottom + 8 - p.getBoundingClientRect().bottom : 0; if (over > 0) p.scrollTop += over; // its buttons must be in view
}
/** Takes one line of a running answer. */
const hear = (t, my, d) => j => {
  if (j.delta) { if (!my.text) { my.stage = '正在回答'; fillJob(t); } my.text += j.delta; liveText(t); }
  if (j.step) {
    if (j.step.said) { my.text = ''; my.steps.push(j.step); my.stage = '正在做'; }
    else { const i = my.steps.findIndex(s => s.id === j.step.id); if (i < 0) my.steps.push(j.step); else my.steps[i] = j.step; if (!j.step.ok && j.step.ok !== false) my.stage = toolNow(j.step.tool); }
    fillJob(t);
  }
  if (j.ask) {
    my.asks.push(j.ask); fillJob(t); flag(); const e = jobAt(t)?.querySelector('.perm');
    if (e) e.scrollIntoView({ block: 'nearest' }); else toast(`${who(my.model)} 要你允許才能繼續。`, '去看', () => goTo(d, t));
  }
  if (j.asked) { my.asks = my.asks.filter(a => a.id !== j.asked); fillJob(t); }
  if (j.chat || j.box) my.done = j;
};
$('side').addEventListener('click', async e => {
  const b = e.target.closest('[data-allow]'), w = e.target.closest('[data-w]'), l = e.target.closest('[data-level]')?.dataset.level;
  if (l) return remember({ [vendor(target()?.job?.model || model) + 'Ask']: l });
  if (w) { const t = target(); t.wait.splice(+w.dataset.w, 1); return keepScroll(panel); }
  if (!b) return; for (const x of b.parentElement.children) x.disabled = true;
  try { await api('allow', { id: b.dataset.id, answer: b.dataset.allow }); } catch (x) { toast(x.message); }
});
/** Back to a question that ran on while the reader was elsewhere. */
async function goTo(d, t) {
  if (!mine(d)) { const o = (await files.recent()).find(x => x.sha === d.sha256); if (!o) return toast(`請再打開「${d.name}」。`); await reopen(o); if (doc?.sha256 !== d.sha256) return; }
  if (t.err && $('q').value.trim() === t.last?.q.trim()) { $('q').value = ''; grow(); saveDraft(); } // it can be asked again right there
  if (!t.rect) return toChat(convs().find(x => x.id === t.id) || t);
  if (rec.boxes.some(x => x.id === t.id)) return openBox(t.id); turnTo(t.last.mode); setCur(t); side(true, 'ask');
}
/** Questions that were not sent while their document was not open wait in its question box. */
function keepAsked(d, items, m, quiet) {
  const k = draftKey(d), hidden = m === 'private' && !prefs.keepPrivate, t = hidden && docTabs.saved(d), old = hidden ? t?.secret : LS.get('draft', {})[k];
  if (hidden && !t) return false;
  const now = { ...old, q: [...items.map(i => i.q), old?.q].filter(Boolean).join('\n') };
  if (hidden) t.secret = now; else LS.put('draft', k, now, 40);
  if (!quiet) toast(`「${d.name}」有 ${items.length} 題沒有送出，文字放回那份文件的提問框了。`);
  return true;
}
/** Runs one question about a box or a conversation, then the next one in its queue. `fn(my)` does the call and returns what to do with the result.
 * A question keeps the file it was asked about (`item.d`, and its record `item.r`): another one may be open by the time it starts. */
async function run(t, item, extra, fn) {
  const { d, r } = item, my = t.job = { d, t, ctl: new AbortController(), model: item.use || model, q: item.q, about: item.about, mode: extra.mode, text: '', steps: [], asks: [], stage: extra.stage, t0: Date.now(), replace: item.replace };
  jobs.add(my); t.err = null; t.last = item; let ok = false, back = false;
  extra.shown?.();
  try { const put = await fn(my, d, r); if (!my.done) throw new ApiError('failed', '回答中斷了，沒有存下來，可以按重試。'); t.job = null; put(my.done); ok = true; }
  catch (e) {
    t.job = null; if (!(e instanceof ApiError)) console.warn(e);
    if (e.code === 'cancelled') { if (mine(d)) { toast('已停止，沒有存下這次提問。'); const typed = $('q').value, /* those that waited are never dropped */ back = [...(item.replace || typed ? [] : [item.q]), ...(t.wait || []).map(w => w.q)]; if (back.length) { $('q').value = [...back, typed].filter(Boolean).join('\n'); grow(); } } else if (!item.replace) keepAsked(d, [item, ...(t.wait || [])], my.mode); t.wait = []; extra.stopped?.(d); }
    else {
      t.err = e instanceof ApiError ? e.message : '頁面畫面產生失敗，可以按重試。';
      const rest = [...(item.replace ? [] : [item]), ...(t.wait || [])]; // nobody sees the queue stop behind another document
      if (!mine(d) && rest.length) { back = keepAsked(d, rest, my.mode, true); t.wait = []; }
    }
  }
  jobs.delete(my);
  const here = mine(d) && !$('side').hidden && t === target() && tab !== 'log', other = mine(d) ? '' : `「${d.name}」的問題`;
  if (mine(d)) extra.after(ok, my, here);
  if (ok && t.wait?.length) extra.again(t.wait.shift());
  if (doc !== d && !working(d)) { held.delete(d.sha256); d.close(); }
  if (closing) setTimeout(() => { if (closing && !working1()) bye(); }, 400); // the window was closed meanwhile; the next question in the queue may have started
  if (!ok && !t.err) return; // stopped by the reader
  flag();
  if (!here) toast(ok ? `${other}答好了。` : back ? `${other}沒有答完：${t.err} 文字放回那份文件的提問框了。` : `${other}沒有答完：${t.err}`, '去看', () => goTo(d, t));
}
/** Take over the server's copy of a box after it was saved there. */
function put(b, saved, r = rec) { if (!saved.unsaved) delete b.unsaved; Object.assign(b, saved, { draft: false }); if (!r.boxes.includes(b)) r.boxes.push(b); }
function ask(b, question, correction = '', about = b?.quote) {
  question = question.trim(); correction = correction.trim(); if (!b || !(question || correction)) return;
  const excerpts=selectedLinks(b),error=selectionError(excerpts,mode,b.page,deskReader.covered);
  if(error)return toast(error);
  const item = { q: question || '讀錯了，重新解釋', question, correction, about, excerpts, mode, d: doc, r: rec }; b.quote = null;
  if (b.job) { (b.wait ??= []).push(item); keepScroll(panel); $('pAsk').scrollTop = 1e6; return; }
  return askBox(b, item);
}
function askBox(b, item) {
  const { question, correction, about } = item, T = item.d.texts;
  return run(b, item, {
    mode: item.mode, stage: '正在看圖', shown: () => { unframe(b); if (cur === b) { panel(); $('pAsk').scrollTop = 1e6; } }, again: next => askBox(b, next),
    after(ok, my, here) { drawBoxes(b.page); if (!here) { count(); if (tab === 'log') logTab(); return; } const y = $('pAsk').scrollTop; panel(); if (ok) showTurn(my.done.turnId); else $('pAsk').scrollTop = my.ctl.signal.aborted ? y : 1e6; },
  }, async (my, d, r) => {
    const live = () => { if (my.ctl.signal.aborted) throw new ApiError('cancelled', '已停止。'); };
    if (b.draft) { await b.ready; await 0; if (!b.crop) throw new ApiError('crop', '裁切圖還沒好，請重框一次。'); }
    b.ctx ??= boxContext(await (await d.page(b.page)).text(), b.rect); live();
    const read = b.turns.at(-1)?.answer.read, rel = item.excerpts?[]:relatedPages(T, b.page, [question, about?.text, b.ctx.caption, b.ctx.boxText, read ? read.labels.join(' ') : ''].join(' '));
    await stream('ask', {
      doc: docInfo(d), box: { id: b.id, page: b.page, rect: b.rect, noTextLayer: b.noTextLayer }, mode: item.mode,
      image: b.draft ? await toBase64(b.crop.blob) : undefined, question, correction, quote: about, model: my.model,
      ...(item.excerpts?{excerpts:item.excerpts,isolated:true,checkSelection:()=>doc===d&&cur===b&&mode===item.mode&&!selectionError(item.excerpts,mode,b.page,deskReader.covered)}:{
        ctx: { ...b.ctx, otherText: rel.map(p => `（第 ${p.page} 頁）${p.text}`).join('\n\n'), otherPages: rel.map(p => p.page) },
      }),
    }, my.ctl.signal, hear(b, my, d));
    return done => put(b, done.box, r);
  });
}
function showTurn(id) {
  const e = $('log').querySelector(`[data-t="${id}"]`)?.previousElementSibling;
  if (e) $('pAsk').scrollTop += e.getBoundingClientRect().top - $('pAsk').getBoundingClientRect().top - 10;
}

/* ---------- asking about the whole document ---------- */
let ready1 = false, shaky = 0, askedAt = []; // askedAt: the words of answers that have a question under them
const folds = new Map(); // follow-ups that were opened or closed by hand
const inline = about => about?.from === 'answer' && !!about.in;
function fold(id, open) { folds.set(id, open); keepScroll(paper); }
function cite(n, q) {
  const c = checkQuote(texts, keys, n, q, doc.pages);
  if (!c.page) { shaky++; return `<span class="ct w" title="這份文件沒有第 ${n} 頁">第 ${n} 頁？</span>`; }
  if (c.state === 'missing' && slips.quoted(n, q)) c.state = 'slip'; const uncertain = ['missing', 'numeric', 'near'].includes(c.state); if (uncertain) shaky++;
  const why = { numeric: `數字或單位需核對：${q}`, near: `僅近似定位：${q}`, ok: `原文：${q}`, page: `跳到第 ${c.page} 頁`, moved: `原文在第 ${c.page} 頁（模型寫成第 ${n} 頁）：${q}`, slip: `你貼在第 ${n} 頁的筆記：${q}`, missing: `第 ${n} 頁找不到這句原文，請自己核對：${q}` }[c.state];
  return `<button class="ct${uncertain ? ' w' : ''}" data-match="${c.state}" data-p="${c.page}" data-q="${esc(q)}" ${prefs.peek && ['ok','page'].includes(c.state) ? 'aria-label' : 'title'}="${esc(why)}">第 ${c.page} 頁${c.state === 'numeric' ? ' 數值待核' : c.state === 'near' ? ' 近似' : c.state === 'missing' ? '？' : ''}</button>`;
}
/** Pages belong to an edition. Those of another one are not checked here; a click opens it at the place. */
const citeIn = ed => (!isLes() || !ed || ed === doc.set.kind ? cite : (n, q) => `<button class="ct" data-p="${+n}" data-q="${esc(q)}" data-ed="${esc(ed)}" title="換到${NAMES[ed]}版的第 ${+n} 頁${q ? `：${esc(q)}` : ''}">${NAMES[ed]}第 ${+n} 頁</button>`);
async function inEdition(ed, n, q) {
  const back = { id: doc.id, kind: doc.set.kind, at: view.where() }; await openLes(doc.id, ed, { at: { n } }); if (!isLes() || doc.set.kind !== ed) return;
  await showSource(Math.min(n, doc.pages), q); trail.length = 0; home = back; ret();
}
const span = a => { const o = []; for (const n of [...a].sort((x, y) => x - y)) { const l = o.at(-1); if (l && n === l[1] + 1) l[1] = n; else o.push([n, n]); } return o.map(([x, y]) => (x === y ? x : `${x}–${y}`)).join('、'); };
let NOTED = '筆記';
/** One question and its answer. Earlier versions of the last question stay reachable with ‹ 1/2 ›. */
function chatHtml(t, last) {
  const all = [...(t.alts || []), t], i = Math.min(t.show ?? all.length - 1, all.length - 1), v = all[i], idle = last && !chat.job;
  shaky = 0; const body = md(v.answer, citeIn(v.ed || chat.ed), v.mode === 'normal' && !v.quick), s = v.sent, bad = shaky, kg = s.kg?.length;
  let researchActions='';
  const sent = v.quote?.discussion
    ? (v.quote.block ? discussText('只引用題幹','Question only') : discussText('只引用選文','Selected text only'))+
      (s.followUps ? discussText('，接續 '+s.followUps+' 輪對話',', plus '+s.followUps+' prior turns') : '')
    : [s.text.length && `第 ${span(s.text)} 頁的文字`, s.images.length && `第 ${span(s.images)} 頁的畫面`, kg && `${NOTED}：${s.kg.map(k => k.title).join('、')}`].filter(Boolean).join('，');
  const flip = all.length > 1 ? `<span class="vs"><button data-k="older" class="sq" aria-label="上一個版本"${i ? '' : ' disabled'}>${icon('prev')}</button>${i + 1}/${all.length}<button data-k="newer" class="sq" aria-label="下一個版本"${i < all.length - 1 ? '' : ' disabled'}>${icon('next')}</button></span>` : '';
  return `<div class="u" data-u="${esc(t.id)}">${v.quote?.discussion&&!v.quote.segments&&s.followUps?'<small><button type="button" class="qp" data-ed="'+esc(v.ed||chat.ed||'')+'">'+esc(discussText('接續第 '+v.quote.page+' 頁','Follow-up · p. '+v.quote.page))+'</button></small>':aboutHtml(v.quote, v.ed || chat.ed)}${esc(v.question)}${idle ? `<button data-k="edit" class="sq" aria-label="修改這個問題" title="修改這個問題再問">${icon('edit')}</button>` : ''}</div><div class="a" data-t="${esc(t.id)}">${didHtml(v)}<div class="md">${body}</div>${bad ? `<p class="fg">有 ${bad} 個出處在原文裡對不上，請核對標記處。</p>` : ''}
  ${isLes()&&!v.quote?.discussion ? upHtml(v) : ''}<div class="meta">${flip}${researchActions}<button data-k="copy" class="sq" aria-label="複製" title="複製這個回答">${icon('copy')}</button>${DEST.note ? `<button data-k="note" class="sq" aria-label="存成筆記" title="存成筆記" aria-pressed="${!!v.dest?.note}">${icon('note')}</button>` : ''}${idle ? `<button data-k="redo" class="sq" aria-label="重答" title="用 ${esc(label(model))} 重答一次">${icon('again')}</button>` : ''}<p class="stl">${esc(modelName(v.model))}，${v.mode && !v.quick ? MODE[v.mode] + '，' : ''}${Math.round(v.ms / 1000)} 秒。範圍：${esc(sent)}${!v.quote?.discussion&&s.omitted ? `，另外 ${s.omitted} 頁沒送` : ''}。${!v.quote?.discussion&&s.added ? `本次送出 ${s.added.text.length} 頁文字、${s.added.images.length} 張圖。` : ''}</p></div>${v.dest?.note ? `<p class="stl">${keptHtml(v.dest.note)}</p>` : ''}</div>`;
}
/** Where an answer about a lesson can go, and where it went. */
const upHtml = v => {
  const l = v.dest?.lesson; let more = '', state = l ? `<span class="stl">已寫進教材，${day(l.at)}</span>` : '';
  return `<div class="up"><button type="button" class="ln" data-k="les">${icon('book')}${l ? '再更新教材' : '更新教材'}</button>${more}${state}</div>`;
};
const PAST = 5; // earlier conversations listed on the empty page
function paper() {
  const n = chat?.turns.length, job = chat?.job, all = [...texts.values()], ready = doc && texts.size >= Math.min(doc.pages, 3000), chars = all.reduce((a, s) => a + s.length, 0), blank = all.filter(s => !s.trim()).length;
  const size = !doc ? '' : !ready ? '正在讀取文字…' : !chars ? `這份檔案沒有文字層，會改送頁面圖片${doc.pages > MAX_PICTURES ? `，每次最多 ${MAX_PICTURES} 頁，以目前這一頁附近為主` : ''}。`
    : `${doc.pages} 頁，約 ${amount(chars)}字。${all.reduce((a, s) => a + tokens(s), 0) > 110000 ? '太長，每次只送和問題較相關的頁。' : '提問時整份送出。'}${blank ? `其中 ${blank} 頁沒有文字，最多送 ${Math.min(blank,MAX_PICTURES)} 頁畫面。` : ''}`;
  $('chead').hidden = !n; if (n) $('chead').innerHTML = `<span class="sp">${n > 1 ? `<button type="button" data-h="list" aria-expanded="${listOn}" title="這段對話的問題，點了就到那一題">${n} 個問題${icon('down')}</button>` : `${n} 個問題`}</span><button type="button" class="sq" data-h="copy" aria-label="複製整段對話" title="複製整段對話，可以貼到別的地方接著聊">${icon('copy')}</button><button type="button" id="newc" title="開始新的對話">${icon('new')}新對話</button><div id="cq" hidden></div>`;
  const past = !doc || n || job || chat?.err || mode === 'private' ? [] : convs().filter(c => c !== chat);
  $('pinfo').innerHTML = !doc || n || job || chat?.err ? '' : mode === 'private' ? nil('mask', '匿名對話', `沒有工具，也不讀電腦的記憶，只讀你寫在閱讀器設定裡的。${prefs.keepPrivate ? '你設定了要留紀錄。' : '問答在關掉分頁時清掉。檔名和讀到哪一頁還是會記，方便下次接著讀。'}</p><p class="size">${size}`) : nil(isLes() ? 'book' : 'doc', isLes() ? '問這份教材' : '問這份文件', `${isLes() ? '問整份，或按住 S 選一段再問，圖也可以問。回答能寫回教材。' : '問整份，或按住 S 在頁面上選一段文字再問。回答裡的頁碼可以點，會跳到原文並標出來。'}</p><p class="size">${size}`)
    + (past.length ? `<div class="past"><h4>先前的對話</h4>${past.slice(0, PAST).map(c => `<button type="button" data-chat="${esc(c.id)}">${icon(modeOf(c) === 'private' ? 'mask' : 'ask')}<span>${esc(asked1(c))}<small>${esc([isLes() && editions(c), ...about1(c)].filter(Boolean).join('，'))}</small></span></button>`).join('')}${past.length > PAST ? `<button type="button" class="all" data-all>全部 ${past.length} 段</button>` : ''}</div>` : '');
  const turns = chat?.turns || [], shown = job?.replace ? turns.slice(0, -1) : turns;
  const log = $('plog'); log.innerHTML = shown.map((t, i) => chatHtml(t, i === turns.length - 1)).join('') + (chat ? jobHtml(chat, '讀取文件中') + errHtml(chat, 'k') + queueHtml(chat) : '');
  const pair = e => (e ? [e.previousElementSibling, e] : []), rows = shown.map((t, i) => ({ id: t.id, about: ((t.alts || [])[t.show] || t).quote, open: folds.get(t.id) ?? i === turns.length - 1, els: pair(log.querySelector(`.a[data-t="${CSS.escape(t.id)}"]`)) }));
  const now = pair(log.querySelector('.job') || log.querySelector('.er')), late = [...log.querySelectorAll('.u.q')].map((e, i) => ({ id: 'q' + i, about: chat.wait[i].about, open: true, els: [e] }));
  askedAt = nest(log, [...rows, ...(now.length ? [{ id: 'now', about: job ? job.about : chat.last?.about, open: true, els: now }] : []), ...late]); CSS.highlights?.set('kgr-asked', new Highlight(...askedAt));
  for (let f = (now[0] || rows.at(-1)?.els[0])?.closest('.fu'); f; f = f.parentElement.closest('.fu')) if (folds.get(f.dataset.f) !== false) unfold(f, true); // the last question is never hidden in a closed one
  fitTex(log); if (job) fillJob(chat); if (n && listOn) showList(); if (ready1) find.again();
}
$('pinfo').onclick = e => { const id = e.target.closest('[data-chat]')?.dataset.chat, c = id && convs().find(x => x.id === id); if (c) toChat(c); if (e.target.closest('[data-all]')) side(true, 'log'); };
/** @param {{use?:string, quick?:boolean, replace?:string}} [o] quick: translation, which gains nothing from tools or long thinking; replace: the turn this question takes the place of */
function askPaper(question, about = quote, o = {}) {
  question = question.trim(); if (!doc || !question) return;
  if(projects.active())return projects.ask(question);
  if(about?.discussion&&!discussionAllowed(about))return;
  const here = isLes() && les.top(), item = { q: question, about, at: about?.discussion?about.page:page(), d: doc, r: rec, ...(here && { look: about?.look || [here] }), ...o };
  if (!o.replace&&!about?.discussion) quote = null;
  const c = chat ??= { id: uid(), mode, turns: [], sha: doc.sha256, ...(isLes() && { ed: doc.set.kind }) };
  if (c.job) { (c.wait ??= []).push(item); if (inline(about)) keepScroll(() => side(true, 'paper')); else { side(true, 'paper'); $('pPaper').scrollTop = 1e6; } return; }
  return askChat(c, item);
}
/** `next` is a question that waited in the queue: it starts by itself, so whatever the reader is looking at stays where it is. */
function askChat(c, item, next = false) {
  if (item.d !== doc && held.get(item.d.sha256)?.doc !== item.d && mine(item.d)) Object.assign(item, { d: doc, r: rec, at: page() }); // the edition it was asked in has been closed since
  const about = item.about, at = item.at, T = item.d.texts, ready = item.d.textsReady, mode = modeOf(c);
  return run(c, item, {
    mode: item.quick ? 'private' : mode, stage: '讀取文件中', shown: () => { if (chat !== c) return; if (next) { if (tab === 'paper') { keepScroll(panel); if (!inline(about)) toQuestion(); } return; } follows = true; side(true, 'paper'); toQuestion(); }, again: item => askChat(c, item, true),
    stopped: d => { if (mine(d) && !item.replace) quote ??= about; if (!c.turns.length && chat === c) c.err = null; },
    after(ok, my, here) { if (ok && about?.page) for(const part of about.segments||[{n:about.page}])drawBoxes(part.n); if (ok && about?.from === 'map') map.draw(); if (!here) { count(); if (tab === 'log') logTab(); return; } const p = $('pPaper'), y = p.scrollTop; if (ok && inline(about)) folds.set(my.done.turnId, true); panel(); p.scrollTop = ok || inline(about) ? y : 1e6; },
  }, async (my, d, r) => {
    const on = () => { if (my.ctl.signal.aborted) throw new ApiError('cancelled', '已停止。'); }, stage = s => { my.stage = s; fillJob(c); };
    const finish=done=>{Object.assign(c,done.chat);if(!r.chats.includes(c))r.chats.push(c);if(chat===c&&doc===d)practice.answered();};
    if(about?.discussion){
      if(d===doc&&(projects.active()||!discussionAllowed(about)))throw new ApiError('cancelled','已停止。'); // in another tab it was checked when it was asked
      await stream('chat',{doc:docInfo(d),home:c.sha,chatId:c.id,mode,question:item.q,
        quote:about,look:about.look,page:about.page,pages:about.segments||[{n:about.page,text:about.text}],images:[],
        isolated:true,model:my.model,replace:item.replace},my.ctl.signal,hear(c,my,d));
      return finish;
    }
    await ready; on();
    const old = item.replace ? c.turns.slice(0, -1) : c.turns, { pages, omitted } = choosePages(restricted(d)?T:slips.within(T, r.slips), at, [item.q, about?.text, ...(restricted(d)?[]:old.slice(-2).map(t => t.question))].join(' '));
    const wanted = new Set([...item.q.matchAll(/(?:第\s*(\d+)\s*頁|\b(?:pp?\.|pages?)\s*(\d+))/gi)].map(m => +(m[1] || m[2])));
    const near = [...T].filter(([, s]) => !s.trim()).map(([n]) => n).sort((x, y) => Number(wanted.has(y))-Number(wanted.has(x)) || Math.abs(x - at) - Math.abs(y - at)).slice(0, MAX_PICTURES), images = [];
    if (d.kind !== 'lesson') for (const n of [...new Set(prefs.pagePicture ? [...near, at] : near)].sort((x, y) => x - y)) { const p = await (await d.page(n)).picture(); on(); images.push({ page: n, data: await toBase64(p.blob) }); }
    stage('正在讀這份文件');
    await stream('chat', { doc: docInfo(d), home: c.sha, chatId: c.id, mode, question: item.q, quote: about, look: item.look, page: at, pages, omitted, images, model: my.model, quick: item.quick, replace: item.replace }, my.ctl.signal, hear(c, my, d));
    return finish;
  });
}
const retry = t => { const last = { ...t.last, d: doc, r: rec, at: t.last.d === doc ? t.last.at : page() }; t.err = null; return t === cur ? askBox(t, { ...last, mode, use: undefined }) : askChat(t, { ...last, use: last.quick ? last.use : undefined }); };
$('plog').addEventListener('click', async e => {
  const f = e.target.closest('.fu'); if (f && f.dataset.f !== 'now' && (e.target.closest('[data-fold]') || (e.target.closest('.u:not(.ed,.q)') && !e.target.closest('button') && getSelection().isCollapsed))) return fold(f.dataset.f, !f.classList.contains('open'));
  const ct = e.target.closest('.ct[data-p]'), k = e.target.closest('[data-k]')?.dataset.k, t = chat?.turns.find(x => x.id === (e.target.closest('.a[data-t]')?.dataset.t || e.target.closest('[data-u]')?.dataset.u));
  const qp=e.target.closest('.qp'),of=qp&&(t?.alts?.[t.show]?.quote||t?.quote||(chat.job||chat.last)?.about);
  if(of){
    if(of.from==='map')return map.point(of.nodes||[]);
    const ed=qp.dataset.ed,part=of.segments?.find(s=>s.n===Number(qp.dataset.page));
    const target=part?{page:part.n,text:part.text}:of;
    return isLes()&&ed&&ed!==doc.set.kind?inEdition(ed,target.page,target.text):returnToPassage(target);
  }
  if (ct) return ct.dataset.ed ? inEdition(ct.dataset.ed, +ct.dataset.p, ct.dataset.q) : showSource(+ct.dataset.p, ct.dataset.q);
  if (!k) return; if (k === 'retry') return retry(chat);
  const all = [...(t.alts || []), t], i = t.show ?? all.length - 1;
  if (k === 'copy') return copy(plain(all[i].answer), '已複製，頁碼寫成 (p. 3) 的樣子。');
  if (k === 'note') { const c = chat, v = all[i], q = v.quote?.text; return keepNote({ sha: c.sha || doc.sha256, chatId: c.id, turnId: v.id }, v, (q ? `> ${q.replace(/\n/g, '\n> ')}\n\n` : '') + plain(v.answer), r => answered(r.chat, c)); }
  if (k === 'older' || k === 'newer') { t.show = i + (k === 'older' ? -1 : 1); return keepScroll(paper); }
  if (k === 'les') return les.update(chat, all[i]);
  if (k === 'redo') return askPaper(all[i].question, all[i].quote, { replace: t.id });
  if (k === 'edit') editForm(e.target.closest('.u'), all[i], t.id);
});
function editForm(u, v, id) {
  u.classList.add('ed'); u.innerHTML = `${aboutHtml(v.quote, v.ed || chat.ed)}<textarea rows="2" maxlength="2000" aria-label="修改問題"></textarea><div class="acts"><button type="button" class="ln">取消</button><button type="button" class="pri">送出</button></div>`;
  const x = u.querySelector('textarea'), [no, yes] = u.querySelectorAll('button'), send = () => { if (x.value.trim()) askPaper(x.value, v.quote, { replace: id }); }; x.value = v.question; x.focus();
  no.onclick = () => keepScroll(paper); yes.onclick = send; x.onkeydown = e => { if (enters(e)) { e.preventDefault(); send(); } if (e.key === 'Escape') { e.stopPropagation(); keepScroll(paper); } };
}
/** The conversation as Markdown, for going on somewhere else. */
const chatText = () => `# 關於「${doc.name}」的對話\n\n` + chat.turns.map(t => `## 問：${t.question}\n\n${t.quote ? `> ${t.quote.page ? `（p. ${t.quote.segments?span(t.quote.segments.map(p=>p.n)):t.quote.page}）` : ''}${t.quote.text.replace(/\n/g, '\n> ')}\n\n` : ''}${plain(t.answer)}\n\n（${modelName(t.model)}）`).join('\n\n');
const newChat = () => { if (chat?.job) toast('這段對話會繼續答完，在提問紀錄裡。'); chat = quote = mark = null; drawBoxes(); saveDraft(); };
/* ---------- mind map ---------- */
/** Maps being drawn, by file. Each goes on when another file is opened; its result is kept by the server. */
const drawing = new Map(), busy = () => { $('bMap').classList.toggle('on', !!doc && drawing.has(doc.sha256)); };
/** The one drawn in 匿名 is seen only there. */
const mapOf = r => (mode === 'private' && r?.pmap) || r?.map || null;
function keepMap(r, out, m) { if (!out.kept) r.pmap = out.map; else { r.map = out.map; if (m === 'private') delete r.pmap; } }
async function drawMap(under = '') {
  const d = doc, r = rec, k = d.sha256, T = d.texts, m = mode, now = mapOf(r); if (drawing.has(k)) return; const job = { under, t0: Date.now(), ctl: new AbortController() }; drawing.set(k, job); busy(); map.draw();
  try {
    await d.textsReady; if (job.ctl.signal.aborted) return; if (doc !== d) throw new ApiError('gone', '檔案還沒讀完就關掉了，心智圖沒有畫。');
    const n = under && now.nodes.find(x => x.id === under), { pages, omitted } = choosePages(slips.within(T, r.slips), page(), n ? [n.title, n.note, n.quote].join(' ') : ''), out = await api('map', { doc: docInfo(d), pages, omitted, model, under, mode: m }, job.ctl.signal);
    keepMap(r, out, m); drawing.delete(k); if (doc !== d) return toast(`「${d.name}」的心智圖畫好了。`); if (!map.on || mapOf(r) !== out.map) toast(under ? '展開好了。' : '心智圖畫好了。', '打開', () => { if (mapOf(r) !== out.map) { turnTo(m); side(!$('side').hidden); } map.show(true); }); else if (under) map.grown(under); else map.draw();
  } catch (e) { if (e.code !== 'cancelled') toast((under ? '沒有展開：' : '心智圖沒有畫出來：') + e.message); } finally { drawing.delete(k); busy(); if (doc === d) map.draw(); }
}
const map = setupMap($('map'), {
  map: () => mapOf(rec), job: () => (doc && drawing.get(doc.sha256)) || null, draw: drawMap, stop: () => drawing.get(doc.sha256)?.ctl.abort(), cite,
  swap: async () => { const d = doc, r = rec, m = mode; try { keepMap(r, await api('map/swap', { doc: docInfo(d), mode: m }), m); } catch (e) { toast(e.message); } if (doc === d) map.draw(); },
  sends: () => `整份文字會送給 ${who()}。模型：${label(model)}。`,
  ask: (q, about) => askPaper(q, about), quote: about => { quote = about; side(true, 'paper'); saveDraft(); $('q').focus(); },
  source: (n, q) => { showSource(n, q).then(() => { mapBack = true; ret(); }); },
  asked: () => { const got = new Map(); for (const c of convs()) for (const t of c.turns) for (const id of t.quote?.from === 'map' ? t.quote.nodes || [] : []) got.set(id, [...got.get(id) || [], t.id]); return got; },
  open: (ids, was) => { const id = ids[(ids.indexOf(was) + 1) % ids.length], c = convs().find(x => x.turns.some(t => t.id === id)); if (c) openTurn(c, id); return id; },
  shown: on => { document.body.classList.toggle('mapping', on); $('bMap').setAttribute('aria-pressed', on); if (on) { mapBack = false; ret(); find.close(); closePop(); setMode(false); setPen(false); } else $('vp').focus({ preventScroll: true }); },
});
$('bMap').onclick = () => map.show(!map.on);

let listOn = false;
/** The question the reader is at: the last one that starts in the upper third of the panel. That line moves down with the last screenful, where the last questions cannot come up to it. */
function atTurn() { const e = $('pPaper'), p = e.getBoundingClientRect(), left = Math.min(1, (e.scrollHeight - e.scrollTop - e.clientHeight) / p.height), low = 1 - left * 2 / 3; let id = ''; for (const u of $('plog').querySelectorAll('.u[data-u]')) if (u.offsetParent && u.getBoundingClientRect().top < p.top + p.height * low) id = u.dataset.u; return id; }
function showList(on = true) {
  listOn = on; const b = $('chead').querySelector('[data-h=list]'), l = $('cq'); if (!l) return; b?.setAttribute('aria-expanded', on); l.hidden = !on || !b; if (l.hidden) return;
  l.innerHTML = questions($('plog'), chat.turns, atTurn(), chat.ed); const c = l.querySelector('[aria-current]'); if (c) l.scrollTop = c.offsetTop - l.clientHeight / 2;
}
/** Brings one question of the conversation to the top of the panel, opening the follow-ups it is in. */
function reveal(id) {
  const at = () => $('plog').querySelector(`.u[data-u="${CSS.escape(id)}"]`), e = at(); if (!e) return null; follows = false; let shut = false;
  for (let f = e.closest('.fu'); f; f = f.parentElement.closest('.fu')) if (!f.classList.contains('open')) { folds.set(f.dataset.f, true); shut = true; } if (shut) keepScroll(paper);
  const u = at(), p = $('pPaper'); p.scrollTop += u.getBoundingClientRect().top - p.getBoundingClientRect().top - $('chead').offsetHeight - 10; return u;
}
function openTurn(c, id) { if (chat !== c) toChat(c); else if (tab !== 'paper' || $('side').hidden) side(true, 'paper'); const u = reveal(id); if (u) u.animate([{ boxShadow: '0 0 0 3px var(--acc)' }, { boxShadow: '0 0 0 3px transparent' }], 900); }
/** The questions and answers that hold some words: this conversation first, then the others about the file. */
function holding(words) {
  const inChats = [chat,...convs().filter(c=>c!==chat)].filter(c=>c && modeOf(c)===mode)
    .flatMap(c=>c.turns.filter(t=>holds([t.question,t.quote?.text,String(t.answer).replace(/\[\[[^\]]*\]\]/g,' ')].join(' '),words)).map(t=>({c,id:t.id})));
  const inBoxes = rec.boxes.filter(b=>boxMode(b)===mode).flatMap(b=>b.turns.filter(t=>holds([t.question,t.quote?.text,boxText(t)].join(' '),words)).map(t=>({box:b.id,id:t.id})));
  return [...inChats,...inBoxes,...rec.marks.filter(m=>holds([m.text,m.note].join(' '),words)).map(m=>({highlight:m})),
    ...rec.slips.filter(s=>holds(slipText(s),words)).map(s=>({slip:s.id}))];
}
/** Colours the words in the conversation on screen, those of the question that is meant more strongly. */
function paintWords(words, hit) {
  if (!CSS.highlights) return; const all = [], now = [], log = $('plog');
  if (words.trim()) for (const e of log.querySelectorAll('.u[data-u],.a[data-t]>.md')) { const id = e.dataset.u || e.parentElement.dataset.t; (hit && hit.id === id && hit.c === chat ? now : all).push(...wordsIn(letters(e), words)); }
  CSS.highlights.set('kgr-find', new Highlight(...all)); CSS.highlights.set('kgr-find-now', new Highlight(...now)); return now[0];
}
function openWords({ c, id, box, highlight, slip }, words) {
  if (box) { const d=doc; openBox(box).then(()=>{ if (d===doc && cur?.id===box) showTurn(id); }); return; }
  if (slip) return slips.seen(slip);
  if (highlight) {
    if (highlight.rects?.length) { mark={page:highlight.page,rects:highlight.rects}; jump(()=>view.show(highlight.page,highlight.rects[0])).then(controls); }
    else showSource(highlight.page,highlight.text);
    drawer(true); navTab('mk'); return;
  }
  openTurn(c, id); const r = paintWords(words, { c, id }), p = $('pPaper').getBoundingClientRect(), b = r?.getBoundingClientRect(); if (b && (b.bottom > p.bottom - 40 || b.top < p.top + 40)) $('pPaper').scrollTop += b.top - p.top - p.height / 3;
}
$('chead').onclick = e => { const to = e.target.closest('[data-to]')?.dataset.to; if (to) { showList(false); return openTurn(chat, to); } if (e.target.closest('[data-h=list]')) return showList(!listOn); if (e.target.closest('[data-h=copy]')) copy(chatText(), `已複製 ${chat.turns.length} 個問答。`); if (e.target.closest('#newc')) { newChat(); panel(); $('q').focus(); } };
/** Go to a cited page and mark the quoted words. */
let sourceJump=0;
async function showSource(n, q) {
  const entering=doc,request=++sourceJump;
  if(!entering||view.doc!==entering||n<1||n>entering.pages)return;
  const own = q && checkQuote(texts, keys, n, q, doc.pages).state === 'missing' && slips.quoted(n, q); if (own) { await jump(() => slips.seen(own)); return controls(); }
  let rects=[];
  try{if(q)rects=await placeOf(await entering.page(n),q);}
  catch{
    if(request!==sourceJump||doc!==entering||view.doc!==entering)return;
    toast(discussText('無法定位文字，先回到引用頁。','Text unavailable. Showing the cited page.'));
  }
  if(request!==sourceJump||doc!==entering||view.doc!==entering)return;
  mark = { page: n, rects }; await jump(() => (rects.length ? view.show(n, rects[0]) : go(n))); controls(); drawBoxes();
}
function discussText(zh,en){return document.documentElement.lang.startsWith('en')?en:zh;}
function discussionContext(about){
  const q=about.block;
  return restricted()||mode==='private'
    ? discussText(q?'只送題幹與這次提問':'只送選文與這次提問','Passage and current question only')
    : discussText(q?'只談題幹與本次追問':'只談選文與本次追問','Passage and its follow-ups only');
}
function discussionAllowed(about){
  if(projects.active()){toast(discussText('請先停用專案資料，再單獨討論原文。','Turn off the project to discuss the passage on its own.'));return false;}
  if(about.sha&&about.sha!==doc?.sha256||about.revision&&about.revision!==doc?.data?.ver||about.page>doc?.pages||about.segments?.some(p=>p.n>doc?.pages)){
    toast(discussText('文件版本已變更，請重新選取原文。','The document changed. Select the passage again.'));return false;
  }
  const covered=(about.segments||[{n:about.page}]).find(p=>deskReader.covered(p.n));
  if(covered){
    toast(discussText('第 '+covered.n+' 頁有遮答，請先自行揭開或移除。','Reveal or remove the covers on page '+covered.n+' first.'));return false;
  }
  return true;
}
function discuss(about){
  if(!discussionAllowed(about))return;
  quote={...about,sha:doc.sha256,discussion:uid(),...(isLes()&&{revision:doc.data.ver})};
  side(true,'paper');saveDraft();$('q').focus({preventScroll:true});
}
async function returnToPassage(about){
  if(about.block&&isLes()){
    const loc=doc.find(about.block);
    if(loc)return jump(()=>view.back({n:loc.n,y:Math.max(0,loc.y-.05)})).then(controls);
  }
  return showSource(about.page,about.segments?.[0].text??about.text);
}
$('att').onclick=e=>{
  const b=e.target.closest('button');if(!b)return;
  if(tab==='paper'&&quote){
    if(b.dataset.excerpt){
      const part=quote.segments?.find(p=>p.n===Number(b.dataset.excerpt));
      if(part)return showSource(part.n,part.text);
      return;
    }
    if(b.dataset.discuss==='focus')return discuss(quote);
    if(b.dataset.discuss==='source')return returnToPassage(quote);
  }
  if(tab==='paper')quote=null;else if(cur)cur.quote=null;
  composer();saveDraft();
};

/* ---------- where an answer goes ---------- */
/** The server's copy of a conversation after something was done with one of its answers. */
function answered(saved, c = chat) { const x = rec.chats.find(v => v.id === saved.id) || c; if (x) { Object.assign(x, saved); if (!saved.unsaved) delete x.unsaved; } if (tab === 'paper') keepScroll(paper); }
const dialogs = setupDialogs($('dlg'), { toast, saved: (b, box, turnId) => { if (!box.rect) return answered(box, b); put(b, box); if (cur === b) { keepScroll(panel); $('log').querySelector(`[data-t="${turnId}"] .sug`)?.scrollIntoView({ block: 'nearest' }); } } });
// the start page: its lists, and what each of them shows on the right
const LISTS = [['recent', '首頁'], ['wsp', '工作區'], ['papers', '論文'], ['collection', '我的收藏']];
const knownPdfs=new Map();
const readerContext = {
  model:()=>({id:model,name:label(model)}),limits:()=>limits,
  remember:(sha,f)=>{knownPdfs.set(sha,f); if(knownPdfs.size>10)knownPdfs.delete(knownPdfs.keys().next().value);},
  doc:()=>doc, page, open, toast, allowed:()=>mode==='normal',
  async locate(n,guide) {
    if(doc?.sha256!==n.sha) {
      const old=await files.find(n.sha);
      if (old?.path && host) {
        const f=await fileAt(old.path);
        if(f.handle) await open(f.handle.getFile(),f.handle,f.path,n.sha);
      } else if (old?.handle && await files.allowed(old,true)==='granted') await open(old.handle.getFile(),old.handle,'',n.sha);
      else if(knownPdfs.has(n.sha))await open(knownPdfs.get(n.sha),null,'',n.sha);
      else if(guide && n.name===guideFile(guide).name) await open(guideFile(guide),null,'',n.sha);
    }
    if(doc?.sha256!==n.sha || doc.pages<n.page) return toast('請重新開啟原始 PDF，再從圖譜回到來源。');
    startPage(false); map.show(false);
    if(n.rect) return glimpse(n);
    await showSource(n.page,n.quote);
  }
};
const discovery=setupDiscovery({...readerContext,studio:(to,x)=>studio.open(to,x)});
const studio=setupStudio({...readerContext,edition:id=>LS.get('ed',{})[id] || 'textbook',
  lessonSet:kind=>({kind,lang:LS.get('lang','zh'),notes:LS.get('notes',true),off:prefs.lessonOff}),
  discover:args=>discovery.open(args),changed:()=>discovery.sidebar.changed()});
let landing;
const hub = setupHome(LISTS); hub.look('wsp', r => shelves.look(r));
hub.turned = id => {
  if (id === 'wsp') shelves.enter();
  desk.workspaceChanged(id === 'wsp' ? shelves.current() : null);
};
const shelves = setupShelves({
  workspaceChanged: workspace => desk.workspaceChanged(hub.tab === 'wsp' ? workspace : null),
  doc: () => doc, host, choose: (x, e) => choose(x, e), last: id => LS.get('ed', {})[id] || 'textbook', limits: () => limits, kinds: PICK, pick, row: fileRow, look: fileLook, at: placed, lessons: () => les.list(), count: countsOf, again: () => start(false), teach: () => has.lessons, toast, did, get: LS.get, set: LS.set, home: () => { startPage(true); hub.to('wsp'); }, tab: () => hub.to('wsp'), painted: n => hub.has({ wsp: n }), mark: r => hub.show(r), model: () => model, quiet: () => mode === 'private',
});
const desk = setupDesk({
  workspace: () => hub.tab === 'wsp' ? shelves.current() : null,
  reading:id=>doc?.id===id&&$('empty').hidden,
  canTeach:()=>mode==='normal'&&!restricted()&&!projects.active(),
  async present(id){
    has.lessons=true;
    await shelves.fresh();
    await openLes(id,'textbook');
    if(doc?.id!==id||!$('empty').hidden||document.hidden)return null;
    const leaf=$('pages').querySelector('.pg[data-ready] .leaf');
    if(!leaf?.getClientRects().length)return null;
    return {pages:doc.pages,discussionAvailable:!!leaf.querySelector('[data-exercise]'),
      practiceVisible:!!leaf.querySelector('[data-practice]')?.getClientRects().length};
  },
  model: () => model, label, who, soft: id => vendor(id) !== 'codex' && prefs[vendor(id) + 'Ask'] === 'ask', allowed: l => remember({ [vendor(model) + 'Ask']: l }), quiet: () => mode === 'private', seen: () => !!$('desk').offsetWidth && !(host ? !document.hasFocus() : document.hidden),
  near: async () => !recentOK()?[]:once(await files.recent()).filter(f => !f.quiet && !f.lesson).slice(0, 12).map(f => ({ name: f.name, path: f.path || '' })), lesson: (id, kind) => openLes(id, kind), copy, day, enters: e => enters(e), toast, did, flag, home: () => { startPage(true); hub.talk(); },
  file: host && (async path => { const f = await fileAt(path); if (f.elsewhere) return; return f.handle ? open(f.handle.getFile(), f.handle, f.path) : toast('找不到這個檔案，可能搬走或改名了。'); }),
  draft: { get: () => LS.get('desk', ''), set: v => LS.set('desk', v) },
  hint: '直接問問題、找檔案，或描述你想要的教材…',
  made: () => { if (!$('empty').hidden) start(false); }, changed: () => { $('bHome').classList.toggle('run', desk?.busy); }, ended() { if (closing) setTimeout(() => { if (closing && !working1()) bye(); }, 400); } });
/** What was done on another computer comes in while the page is open. */
const sync = setupSync({
  files: () => [...(doc ? [{ d: doc, r: rec }] : []), ...[...held.values()].map(h => ({ d: h.doc, r: h.rec }))],
  fetch: async d => (await api('doc', { sha256: d.sha256, ...(d.kind === 'lesson' && { lesson: d.id }) })).doc,
  came(d, r, now) {
    const was = r.slips || [], kept = stamp(r.marks) === r.passed, did = renew(r, now, (k, id) => (k === 'slips' ? slips.writing(id) : pop?.kind === 'note' && pop.mark.id === id)); if (did.marks) { if (pop?.kind === 'mark') closePop(); if (kept) r.passed = stamp(r.marks); if (d.kind === 'lesson') for (const m of r.marks) d.spot(m); }
    if (doc !== d || !Object.keys(did).length) return; if (cur && !r.boxes.includes(cur) && !cur.draft && !cur.job && !cur.err) cur = null; if (chat && !r.chats.includes(chat) && !chat.job && !chat.err && chat.turns.length) chat = convs().find(c => modeOf(c) === mode) || null;
    if (did.slips) slips.renewed(was); drawBoxes(); marksTab(); if (did.map) map.draw(); keepScroll(() => { if (tab === 'log') logTab(); else if (!$('plog').querySelector('.ed textarea')) panel(); }); count(); toast('另一台電腦的更新已經合併進來了。');
  },
  shelves: () => shelves.fresh(), lessons: () => shelves.fresh(), home: () => { if (!$('empty').hidden) start(false); },
});
async function resizeLesson(n){
  const d=doc;if(!n)return;
  await view.regrow(n);if(doc!==d)return;
  for(const m of rec.marks)if(m.page===n)d.spot(m);
  find.forget();asks.forget();deskReader.reflow(n);drawBoxes(n);contents();
}
const les = setupLesson({
  doc: () => doc, where: () => view.where(), open: openLes, relaid, show: (n, y) => jump(() => view.back({ n, y: y - 0.02 })).then(controls), last: id => LS.get('ed', {})[id] || 'textbook', outdated: () => outdated,
  /** An answer inside the page was opened or closed. */
  toggled:resizeLesson,
  ask(about) { quote = about; side(true, 'paper'); saveDraft(); $('q').focus(); },
  /** Opens a PDF a lesson names, at the quoted words, with a way back. */
  async pdf(s, p, q) {
    const back = { id: doc.id, kind: doc.set.kind, at: view.where() }, was = doc;
    if (host && s.path) { const f = await fileAt(s.path); if (f.elsewhere) return; if (!f.handle) return toast('找不到這個檔案，可能搬走或改名了。'); await open(f.handle.getFile(), f.handle, f.path); }
    else { const known = s.sha256 && (await files.recent()).find(o => o.sha === s.sha256 && o.handle); if (known) await reopen(known); else if (s.path) await open(new File([await blobOf(`lesson/${s.id}/source/${s.key}`)], s.path.split(/[\\/]/).pop(), { type: 'application/pdf' })); else return toast('這份教材沒有記下檔案在哪裡。請自己打開它。'); }
    if (!doc || doc === was || doc.kind !== 'pdf') return; if (p) await showSource(+p, q || ''); trail.length = 0; home = back; ret();
  },
  answered, dialogs, toast, did, order: text => { if ($('empty').hidden) startPage(true); hub.talk(); desk.say(text); }, model: () => model, who: () => who(), peek: () => peek, busy: () => !!($('dlg').open || $('prefs').open || pop || drag || !getSelection().isCollapsed),
});
/** Keeps an answer as a note. The first time it asks where notes go. */
async function keepNote(key, t, text, put) {
  if (t.dest?.note) return toast(`這個回答已經存成筆記了：${t.dest.note.file}`);
  const go = () => keepNote(key, t, text, put), took = n => { plans.notes = n; composer(); }; if (!plans.notes) return dialogs.notes(go, took);
  try { const r = await api('note', { ...key, text }); put(r); toast(`已存成筆記：${r.file}`); } catch (e) { if (e.code === 'notes') dialogs.notes(go, took, e.message); else toast(e.message); }
}
const openPaper = async f => {
  if (!host) return open(new File([await blobOf('papers/file/' + f.arxiv)], f.name, { type: 'application/pdf' }));
  const h = await host.file(f.path); if (h.elsewhere) return; return h.handle ? open(h.handle.getFile(), h.handle, f.path) : toast('找不到這個檔案，可能搬走或改名了。');
};
/** Papers that plugins propose: where the whole list stands, and a few of them above the recent files. */
let proposed = { paint() { papers.paint($('papers')); hub.has({ papers: papers.any ? 1 : false }); }, to: () => hub.to('papers') };
const papers = setupPapers({
  open: openPaper, toast, did, model: () => model, settings: () => settings.open('plug'), all: () => { if ($('empty').hidden) startPage(true); proposed.to(); },
  changed() { proposed.paint(); const e = $('pkr'); if (e) { const on = e.contains(document.activeElement) && document.activeElement.dataset.pk; e.innerHTML = papers.few(); if (on) e.querySelector(`[data-pk="${on}"]`)?.focus({ preventScroll: true }); } hub.fresh(); },
});
hub.look('papers', r => papers.look(r));
$('log').addEventListener('click', async e => {
  if (e.target.closest('[data-c=retry]')) return retry(cur);
  const btn = e.target.closest('[data-d]'), el = e.target.closest('.a[data-t]'); if (!btn || !el || !cur) return;
  const k = btn.dataset.d, b = cur, t = b.turns.find(x => x.id === el.dataset.t), key = { sha: doc.sha256, boxId: b.id, turnId: t.id, model };
  if (k === 'copy') return copy(boxText(t), '已複製這個回答。');
  if (k === 'wrong') return correctionForm(el, t);
  if (k === 'note') return keepNote(key, t, boxText(t), r => { put(b, r.box); if (cur === b) keepScroll(panel); });
  try {
    if (k === 'understood') put(b, (await api('dest', { ...key, understood: !t.dest?.understood })).box);
  } catch (x) { toast(x.message); }
  if (cur === b) keepScroll(panel);
});
function correctionForm(el, t) {
  const old = el.querySelector('.fix textarea'), b = cur; if (old) return old.focus();
  const d = document.createElement('div'); d.className = 'fix';
  d.innerHTML = '<h4>哪裡讀錯了？寫下正確的內容</h4><textarea rows="3" maxlength="2000" aria-label="正確的內容" placeholder="例如：分母的極點是 ωp1，不是 ωz"></textarea><div class="acts"><button class="pri">用更正重答</button><button class="ln">取消</button></div>';
  el.append(d); d.scrollIntoView({ block: 'nearest' });
  const x = d.querySelector('textarea'), [yes, no] = d.querySelectorAll('button'); x.focus();
  yes.onclick = () => (!x.value.trim() ? x.focus() : ask(b, t.question, x.value));
  no.onclick = () => d.remove();
}

/* ---------- controls ---------- */
$('bOpen2').onclick = pick; $('bHome').onclick = () => startPage($('empty').hidden); $('bTalk').onclick = () => { hub.talk(); desk.anew(); };
$('bOpen').onclick = async () => {
  const m = $('openm'); if (!m.hidden) { m.hidden = true; return; } const all = once(await files.recent()).filter(o => o.sha !== doc.sha256 && (!isLes() || o.lesson?.id !== doc.id)), groups = await shelves.groups(itemOf(doc).sha), list = all.slice(0, groups.length ? 3 : 8); let more = '';
  if (!list.length && !groups.length && !more) return pick(); m.innerHTML = `<button type="button" role="menuitem" data-pick>${icon('open')}<span>選檔…</span></button>${more}${list.length ? `<p class="oh">最近</p>${list.map(rowHtml).join('')}` : ''}${groups.length ? `<p class="oh">工作區</p>${groups.map(g => `<button type="button" data-sec="${esc(g.id)}" aria-expanded="false">${icon(g.id === '-' ? 'inbox' : 'shelf')}<span>${esc(g.name)}</span><small>${g.items.length}</small>${icon('next')}</button><div class="os" hidden>${g.items.slice(0, 12).map(x => `<button type="button" role="menuitem" data-it="${esc(JSON.stringify(x))}">${icon(x.kind === 'lesson' ? 'book' : 'doc')}<span>${esc(x.title || x.name)}</span></button>`).join('')}${g.items.length > 12 ? `<button type="button" role="menuitem" data-all="${esc(g.id)}">${icon('home')}<span>在首頁看全部 ${g.items.length} 份</span></button>` : ''}</div>`).join('')}` : ''}`;
  const r = $('bOpen').getBoundingClientRect(); m.hidden = false; m.style.left = Math.max(6, Math.min(r.left, innerWidth - m.offsetWidth - 6)) + 'px'; m.style.top = r.bottom + 4 + 'px'; m.recent = list; m.querySelector('button').focus();
};
const rowHtml = o => { const p = LS.get('pos', {})[o.sha], n = p?.n || p || 1; return `<button type="button" role="menuitem" data-sha="${esc(o.sha)}">${icon(o.lesson ? 'book' : 'doc')}<span>${esc(o.name)}<small>${o.lesson ? '教材，' : ''}${o.pages > 1 ? `第 ${esc(n)} 頁，共 ${esc(o.pages)} 頁，` : ''}${day(o.at)}</small></span></button>`; };
$('openm').onclick = e => {
  const b = e.target.closest('button'); if (!b) return; if ('pick' in b.dataset) return pick();
  if ('sec' in b.dataset) { const on = b.getAttribute('aria-expanded') !== 'true'; for (const x of $('openm').querySelectorAll('[data-sec]')) { const mine = on && x === b; x.setAttribute('aria-expanded', mine); x.nextElementSibling.hidden = !mine; } return b.nextElementSibling.scrollIntoView({ block: 'nearest' }); }
  if ('all' in b.dataset) { startPage(true, 'wsp'); return shelves.show(b.dataset.all); }
  if ('it' in b.dataset) { $('openm').hidden = true; return shelves.open(JSON.parse(b.dataset.it), e, b.parentElement.previousElementSibling.dataset.sec); }
  const o = $('openm').recent.find(x => x.sha === b.dataset.sha); if (o) choose(o, e);
};
/** Ctrl and a click opens it in another window, where there can be one. */
const choose = (o, e) => { if (host && o.path && (e.ctrlKey || e.metaKey)) { $('openm').hidden = true; host.tell({ do: 'elsewhere', path: o.path }); } else reopen(o); };
$('openm').onkeydown = e => { const l = [...$('openm').querySelectorAll('button')].filter(x => x.offsetParent), i = l.indexOf(document.activeElement), d = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (d) { e.preventDefault(); l[(i + d + l.length) % l.length].focus(); } if (e.key === 'Escape') { e.stopPropagation(); $('openm').hidden = true; $('bOpen').focus(); } };
$('file').onchange = e => { const f = e.target.files[0]; e.target.value = ''; open(f); };
let depth = 0; const hasFile = e => [...e.dataTransfer?.types || []].includes('Files');
const over = on => { $('drop').hidden = !on || !$('empty').hidden; $('empty').classList.toggle('over', on); }; // on the start page its frame is the target, or the side with the picture
addEventListener('dragenter', e => { if (hasFile(e)) { depth++; over(true); } });
addEventListener('dragleave', e => { if (hasFile(e) && --depth <= 0) { depth = 0; over(false); } });
addEventListener('dragover', e => { if (hasFile(e)) { e.preventDefault(); $('empty').classList.toggle('over', !shelves.over(e)); } });
addEventListener('drop', async e => {
  if (!hasFile(e)) return; e.preventDefault(); depth = 0; over(false); if (shelves.dropped(e)) return;
  const f = e.dataTransfer.files[0], h = e.dataTransfer.items[0]?.getAsFileSystemHandle?.(); let handle; try { handle = await h; } catch { }
  if (host) { const path = f && await host.pathOf(f), g = path && await host.file(path); if (g?.elsewhere) return; if (g?.handle) return open(g.handle.getFile(), g.handle, path); }
  open(f, handle?.kind === 'file' ? handle : undefined);
});
/** A picture on the clipboard opens like a file. */
addEventListener('paste', e => {
  const f = [...e.clipboardData?.files || []].find(x => /^image\/(png|jpeg|webp)$|(pdf|presentation|slideshow|ms-powerpoint)$/.test(x.type)); if (!f || $('dlg').open || $('prefs').open) return; e.preventDefault();
  const t = new Date(), two = n => String(n).padStart(2, '0'); open(f.type.startsWith('image/') ? new File([f], `截圖 ${t.getMonth() + 1}-${two(t.getDate())} ${two(t.getHours())}${two(t.getMinutes())}.${f.type.slice(6)}`, { type: f.type }) : f);
});

$('bSel').onclick = () => setMode(!selMode); $('bPen').onclick = () => setPen(!penMode); $('bFind').onclick = () => find.open();
$('bPop').onclick = () => setPop(!prefs.selTool);
$('zIn').onclick = () => zoomBy(1); $('zOut').onclick = () => zoomBy(-1); $('zVal').onclick = () => setZoom(1); $('zFit').onclick = () => setZoom(view.zoom === 'fit' ? 'page' : 'fit');
$('pv').onclick = () => turn(-1); $('nx').onclick = () => turn(1);
$('pn').onchange = e => { const n = parseInt(e.target.value, 10); e.target.blur(); if (n) jump(() => go(n)); controls(); };
$('bAsk').onclick = () => side($('side').hidden); $('sx').onclick = () => side(false);
$('tPaper').onclick = () => side(true, 'paper'); $('tAsk').onclick = () => side(true, 'ask'); $('tLog').onclick = () => side(true, 'log'); $('tKnowledge').onclick=()=>side(true,'knowledge');
$('cur').onclick = async e => {
  const c = e.target.closest('[data-c]')?.dataset.c; if (!c) return; if (c === 'where') return glimpse(cur);
  if(c==='caption')return showSource(cur.page,cur.ctx.caption);
  if(c==='copyTable')return copy(tableTSV(cur.grid,true),discussText('已複製，可直接貼到試算表。','Copied. Paste into a spreadsheet.'));
  if (c==='discover') return discovery.open({page:cur.page,rect:cur.rect});
  if (c === 'pin' || c === 'collect') {
    const b=cur; await research?.box(doc,b,c==='collect');
    if (c==='pin' && b===cur && b.draft && !b.job && !b.turns.length && research?.pinned(b)) setCur(null);
    return;
  }
  if (c === 'drop') { if (cur.job) return toast('這一題還在回答，先停止。'); return setCur(null); }
  const o = cur; await view.show(o.page, o.rect, 'nearest'); controls(); if (cur !== o) return; // 重框: a new box that starts from the old frame; the old answers stay
  if (o.draft) { o.edit = true; drawBoxes(o.page); return keepScroll(boxPanel); }
  cur = { id: uid(), page: o.page, rect: [...o.rect], draft: true, edit: true, turns: [] }; capture(cur);
};
const send = q => (tab === 'paper' ? askPaper(q) : ask(cur, q));
$('chips').onclick = e => { const p = e.target.dataset.p; if (p) send(p); };
function grow() { const q = $('q'); if (!q.offsetParent) return; q.style.height = 'auto'; q.style.height = q.scrollHeight + 2 + 'px'; }
let draftTimer = 0;
/** What is typed goes along to the other editions of a lesson; the passage it is about stays in the edition it was selected in. */
const draftKey = d => (d.kind === 'lesson' ? 'lesson ' + d.id : d.sha256);
const practice = setupPractice({
  selected: () => $('mdl').value,
  tracks: () => doc?.data?.eds?.[doc.set.kind]?.listening?.tracks || [],
  input: $('q'), open: () => side(true, 'paper'),
  activePage: () => doc ? page() : 0,
  excerpt: () => mode === 'normal' && $('empty').hidden && isLes() && doc.data.eds[doc.set.kind]?.listening?.version === 1
    ? [doc.name, texts.get(page()), doc.listeningGuide(page())].filter(Boolean).join('\n') : '',
  latest: () => chat?.turns.at(-1)?.answer,
  active: () => isLes() && tab === 'paper' && !$('side').hidden && $('empty').hidden,
});
/** What is typed in 匿名 is not written down; it stays with the tab. */
const secret = () => mode === 'private' && !prefs.keepPrivate;
/** `over`: the draft of 一般 that takes its place in the box. */
function keepSecret(over) { const t = docTabs.saved(doc), q = $('q').value, old = t?.secret?.q; if (t) t.secret = q.trim() || quote || old ? { q: [q, old].filter((x, i, l) => x?.trim() && l.indexOf(x) === i).join('\n'), quote, over } : null; }
/** Once it is back in the box, the box is the only place it is in. */
function takeSecret() { const t = doc && docTabs.saved(doc), s = t?.secret; if (t) t.secret = null; return s; }
function saveDraft() { clearTimeout(draftTimer); if (doc && !secret()) { const q = $('q').value; LS.put('draft', draftKey(doc), q.trim() || quote ? { q, quote, ...(mode==='normal'&&tab==='ask'&&cur?.draft&&cur.rect&&{region:{page:cur.page,rect:cur.rect,...(selectedLinks(cur)&&{cropOnly:true})}}), ...(quote && isLes() && { ed: doc.set.kind }) } : undefined, 40); } }
$('q').oninput = () => { grow(); if (target()?.job) composer(); clearTimeout(draftTimer); draftTimer = setTimeout(saveDraft, 300); };
const enters = e => e.key === 'Enter' && (e.ctrlKey || e.metaKey || (prefs.enter === 'send' && !e.shiftKey)) && !e.isComposing && e.keyCode !== 229;
$('q').onkeydown = e => { if (enters(e)) { e.preventDefault(); if ($('q').value.trim()) $('ask').requestSubmit(); } };
$('ask').onsubmit = e => {
  e.preventDefault(); const q = $('q').value, t = target();
  if (!q.trim()) { t?.job?.ctl.abort(); return; }
  if(projects.active()){
    if(tab!=='paper')return toast(document.documentElement.lang.startsWith('en')?'Use Whole document for project questions.':'專案提問請切換到整篇。');
    return projects.ask(q.trim());
  }
  if(tab==='paper'&&quote?.discussion&&!discussionAllowed(quote))return;
  if(tab==='ask'&&cur){
    const err=selectionError(selectedLinks(cur),mode,cur.page,deskReader.covered);
    if(err)return toast(err);
  }
  const k = doc && draftKey(doc); if (secret() && LS.get('draft', {})[k]?.q?.trim() === q.trim()) LS.put('draft', k, undefined); // written before 匿名 was switched on, and asked now
  $('q').value = ''; grow(); send(q); saveDraft();
};

let wheelZoom = 0, wheelTo = 0;
function zoomAt(z, { clientX: x, clientY: y }) { wheelTo = Math.max(0.25, Math.min(5, z)); wheelZoom ||= requestAnimationFrame(() => { wheelZoom = 0; const z = wheelTo; wheelTo = 0; setZoom(z, x, y); }); }
$('vp').addEventListener('wheel', e => { // Ctrl+wheel zooms at the pointer
  if (!doc || !(e.ctrlKey || e.metaKey)) return; e.preventDefault(); zoomAt((wheelTo || view.scale) * Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * 0.0025), e);
}, { passive: false });
let pinched = 1; // two fingers on the trackpad of a Mac: WebKit has events of its own for that
$('vp').addEventListener('gesturestart', e => { e.preventDefault(); if (doc) pinched = view.scale; });
$('vp').addEventListener('gesturechange', e => { e.preventDefault(); if (doc) zoomAt(pinched * e.scale, e); });

const find = setupFind($('find'), { doc: () => doc, private:()=>mode==='private', scan:()=>kit.open('scan'), page, repaint: () => { if (doc) drawBoxes(); }, chats: holding, open: openWords, paint: paintWords, show: (n, rects) => jump(() => rects[0]?view.show(n, rects[0], 'nearest'):go(n)).then(controls) }); ready1 = true;
/** After a question the text box still has the keyboard, so holding B, H or S types. Once the mouse then presses on the page or an answer, it was meant as the tool: take the letters back. */
let typed = null;
addEventListener('pointerdown', e => {
  if (!typed || e.button || !e.target.closest?.('#pages,.a')) return; const { code, was } = typed, q = $('q'), put = () => { q.value = was; grow(); saveDraft(); };
  typed = null; q.blur(); put(); setTimeout(put); spring.down({ code });
}, true);
let reloading = 0; // F5 closes nothing: the same file comes back
addEventListener('keydown', e => {
  if ($('artifactStudio')?.open) return;
  if (e.key === 'F5' || ((e.ctrlKey || e.metaKey) && e.code === 'KeyR')) reloading = Date.now();
  if (host && docTabs.shortcut(e)) { e.preventDefault(); return; }
  const keep = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.code === 'KeyS'; if (keep) e.preventDefault();
  const ctrl = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && !e.repeat;
  if (host && (e.key === 'F11' || (ctrl && /^Key[WN]$/.test(e.code)))) { e.preventDefault(); return host.tell({ do: e.key === 'F11' ? 'full' : e.code === 'KeyW' ? 'close' : 'new' }); }
  if ($('bookLibrary')?.open) return;
  if ($('studioFrame')||kit.active()||$('rkPreview')||$('dlg').open || $('prefs').open || discovery.active() || studio.active() || research?.active()) return;
  if (mode==='normal' && (e.ctrlKey || e.metaKey) && e.shiftKey && e.code==='KeyF') { e.preventDefault(); return research?research.enter('search'):studio.open('compare'); }
  if (ctrl && e.code === 'KeyO') { e.preventDefault(); return pick(); }
  if (keep) { if (doc && !e.repeat) savePdf(); return; }
  if (!e.repeat) typed = e.target === $('q') && /^Key[BHS]$/.test(e.code) && !(e.ctrlKey || e.metaKey || e.altKey) && !e.target.readOnly ? { code: e.code, was: e.target.value } : null;
  if ($('fileInfo').offsetWidth || $('readerTools')?.matches(':popover-open')) return;
  if (doc && $('empty').hidden && (e.ctrlKey || e.metaKey) && !e.altKey && e.code === 'KeyF') { e.preventDefault(); map.show(false); const s = pageSelection(view, $('pages'))?.text || answerSelection()?.text; return find.open(s?.length < 80 ? s : ''); }
  if (doc && $('empty').hidden && find.on && e.key === 'F3') { e.preventDefault(); return find.next(e.shiftKey ? -1 : 1); }
  if (doc && $('empty').hidden && e.altKey && e.key === 'ArrowLeft' && !(has.mac && e.target.closest?.('textarea,input'))) { e.preventDefault(); return goBack(); }
  if (doc && $('empty').hidden && !map.on && e.altKey && !e.ctrlKey && !e.metaKey && e.key==='ArrowRight' && !e.target.closest?.('textarea,input,select')) {
    e.preventDefault();if(!mapBack)navigateTrail(true);return;
  }
  const typing = e.target.closest?.('textarea,input,select');
  if (doc && !typing && $('empty').hidden && !e.isComposing && !e.repeat && e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.code === 'KeyR') {
    e.preventDefault(); return deskReader.toggle();
  }
  if (deskReader.picking && !typing && /^Key[BHS]$/.test(e.code)) deskReader.stop();
  if (map.on && !typing && !listOn && !peek.on && map.key(e)) return e.preventDefault();
  if (e.key === 'Escape') {
    if (peek.on) peek.close(); else if (hub.shows && !$('empty').hidden) hub.talk(); else if (listOn && doc && !$('chead').hidden) showList(false); else if (doc && !$('empty').hidden) startPage(false); else if (drag) endDrag(true); else if (typing && !(e.target === $('q') && !e.target.value && tab === 'ask' && cur?.edit)) e.target.blur();
    else if (pop) closePop(); else if (selMode) setMode(false); else if (penMode) setPen(false); else if (find.on) find.close(); else if (mark) { mark = null; drawBoxes(); } else if (cur?.edit) setCur(null); else if (full) host.tell({ do: 'full' });
    return;
  }
  if (!typing && (e.ctrlKey || e.metaKey) && e.code === 'KeyZ' && !e.shiftKey) { const i = undoAt(); if (i >= 0) { e.preventDefault(); return undos.splice(i, 1)[0].fn(); } }
  if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
  const key = /^[\u3105-\u312f]$/.test(e.key) ? { Comma: ',', KeyP: 'p', KeyT: 't', Digit0: '0', Minus: '-', Equal: '=' }[e.code] : e.key; // a Zhuyin layout on a Mac
  if (key === ',') { e.preventDefault(); return settings.open(); }
  if (!doc || !$('empty').hidden) return;
  if (penMode && /^Digit[1-6]$/.test(e.code)) { e.preventDefault(); return setColor(Object.keys(PENS)[e.code.at(-1) - 1]); }
  if (spring.down(e)) return e.preventDefault();
  const v = $('vp'), by = k => view.by(k * (v.clientHeight - 60)), act = { p: photos, P: photos, t: () => drawer($('nav').hidden), T: () => drawer($('nav').hidden), ArrowRight: () => turn(1), ArrowLeft: () => turn(-1), ArrowDown: () => view.by(60), ArrowUp: () => view.by(-60), PageDown: () => by(1), PageUp: () => by(-1), Home: () => jump(() => go(1)), End: () => jump(() => go(doc.pages)), '+': () => zoomBy(1), '=': () => zoomBy(1), '-': () => zoomBy(-1), 0: () => setZoom('fit') }[key];
  if (e.key === ' ' && !e.target.closest?.('button,a,summary')) { e.preventDefault(); return by(e.shiftKey ? -1 : 1); }
  if (act) { e.preventDefault(); act(); }
});
addEventListener('keyup', e => { if (typed?.code === e.code) typed = null; spring.up(e); });

/* panel width */
/** `w`: pixels drawn by hand, or the name of a width that follows the window. */
const sideWidth = w => { if (WIDTHS[w]) $('side').style.setProperty('--side', WIDTHS[w]); else if (+w) $('side').style.setProperty('--side', Math.round(Math.max(320, Math.min(innerWidth * 0.7, w))) + 'px'); else $('side').style.removeProperty('--side'); };
$('grip').onpointerdown = e => { $('grip').setPointerCapture(e.pointerId); $('grip').classList.add('on'); e.preventDefault(); };
$('grip').onpointermove = e => { if ($('grip').classList.contains('on')) sideWidth(prefs.panel === 'left' ? e.clientX : innerWidth - e.clientX); };
$('grip').onpointerup = $('grip').onpointercancel = () => { $('grip').classList.remove('on'); LS.set('side', $('side').offsetWidth); };
$('grip').ondblclick = () => { sideWidth(0); LS.set('side', 0); };
sideWidth(LS.get('side', 0));
const lay = setupLayout($('bLay'), $('laym'), { parts: () => (isLes() && doc.set.kind !== 'base' && 'lessonOff' in prefs ? doc.parts() : []), width: () => LS.get('side', 0), setWidth: w => { sideWidth(w); LS.set('side', w === 'slim' ? 0 : w); if ($('side').hidden && doc) side(true); }, failed: e => toast('設定沒有存下來：' + e.message) });

/* settings */
const settings = setupSettings($('prefs'), {
  plans: () => plans, inMenu, reload: status, accountClick, day, restored: () => start(), synced: () => sync.now(), noted: () => composer(), plugged: () => { if (!$('empty').hidden) start(false); },
  /** The page comes again in another language, unless something is still being answered. */
  async language(ui) { if (working1()) { toast('還有題目在回答，答完再換語言。'); return false; } await setPrefs({ ui }); reloading = Date.now(); location.reload(); return true; },
});
$('bSet').onclick = () => settings.open();
onPrefs(keys => {
  if (keys.includes('defaultModel') && prefs.defaultModel) { model = prefs.defaultModel; practice.endCall(); warn(); }
  if (keys.includes('mode') && !chat && !boxMode(cur)) { aside = null; turnTo(prefs.mode); }
  if (keys.includes('askMarks') && doc) drawBoxes();
  if (keys.includes('lessonOff') && isLes()) relaid({ off: prefs.lessonOff });
  if (keys.some(k => ['spread', 'cover', 'flow'].includes(k))) { // a whole page at a time is what turning sideways is for
    const to = pageLook(), z = view.zoom, turned = keys.includes('flow') && typeof z !== 'number' && doc; view.arrange(to, turned ? (to.across ? 'page' : 'fit') : z); if (doc) { if (turned) LS.set(zoomKey(), view.zoom); closePop(); peek.close(); controls(); }
  }
  looks(); if (keys.every(k => ['selTool', 'pen'].includes(k))) return;
  menu(); composer(); fitTex($('log')); fitTex($('plog')); if (keys.includes('mode') || keys.includes('keepPrivate')) keepScroll(panel); if (keys.some(k => k.endsWith('Ask')) && target()?.job) fillJob(target());
});
{ // theme and model used to be kept in the browser
  const old = Object.fromEntries(['theme', 'model'].map(k => [k, LS.get(k)]).filter(([, v]) => v)), forget = () => { for (const k of Object.keys(old)) localStorage.removeItem('kgr.' + k); };
  if (Object.keys(old).length) { model = old.model || model; setPrefs(old).then(forget, () => { }); }
}
new ResizeObserver(() => { if (doc) controls(); fitTex($('log')); fitTex($('plog')); }).observe($('stage'));
onLetters(() => { for (const k of ['log', 'plog', 'dlg']) fitTex($(k)); });
addEventListener('pagehide', e => {
  savePlace();
  // Refreshing a home draft should leave it visible. A refresh in the document
  // still reopens the file, and the desktop host handles its own restore.
  if (!host && !e.persisted && doc && !$('empty').hidden && !$('desk').hidden && $('dq').value.trim()) {
    try { sessionStorage.removeItem('kgr.open'); } catch { }
  }
});
addEventListener('beforeunload', e => {
  closePop(); savePlace(); saveDraft(); if (host) return; // the program asks before it closes a window
  const ask = (nag() || prefs.askSave && docTabs.unsaved().length) && Date.now() - reloading > 1500; if (working1() || ask) e.preventDefault();
  if (ask) setTimeout(() => { if (nag() && !$('dlg').open) ask4pdf('close'); }, 300); // reached only when the reader chose to stay
});

/* ---------- inside the Windows program ---------- */
let full = false, closing = false;
let artifacts=null;
/** Private questions are dropped here, because the program may be gone before the page is told to leave. */
/** `idle`: a window that was only waiting for an answer. The program closes it then, unless it has been opened again meanwhile. */
async function bye() { const how = closing ? 'idle' : 'bye'; await Promise.race([leaving(), new Promise(ok => setTimeout(ok, 1000))]); host.tell({ do: how, busy: false }); }
async function mayClose() {
  host.tell({ do: 'heard' }); closing = false; closePop(); $('prefs').close(); savePlace(); saveDraft(); if (doc) LS.set('last', doc.sha256); // the window closed last is the one that comes back
  if (artifacts?.preventClose()) return host.tell({ do: 'stay' });
  if ($('dlg').open && !save.busy) { host.tell({ do: 'stay' }); return toast('先處理完這個視窗，再關閉閱讀器。'); }
  if (nag() && await ask4pdf('close') === 'cancel') return host.tell({ do: 'stay' });
  const rest = prefs.askSave ? docTabs.unsaved() : [];
  if (rest.length && !await save.others(rest.map(t => t.title))) { host.tell({ do: 'stay' }); return docTabs.visit(rest[0]); }
  if (!working1()) return bye(); closing = true; host.tell({ do: 'bye', busy: true });
}
const bar = () => { const s = getComputedStyle(document.documentElement), v = k => s.getPropertyValue(k).trim(); host.tell({ do: 'look', bar: v('--panel'), desk: v('--desk'), ink: v('--ink'), dark: document.documentElement.dataset.t === 'night' }); };
if (host) {
  document.documentElement.dataset.app = ''; new MutationObserver(bar).observe(document.documentElement, { attributeFilter: ['data-t'] }); bar();
  host.ready({
    open: async (m, handle) => { if (doc?.path === m.path) return; const my = opening + 1; await open(handle.getFile(), handle, m.path); if (my === opening) shown(); },
    say: m => (doc ? toast(m.text) : ($('emsg').textContent = m.text, $('emsg').hidden = false)),
    resume: async () => { const o = prefs.resume && !doc && (await files.recent()).find(x => x.sha === LS.get('last')); if (o) reopen(o); },
    restore: m => restoreSession(m.session),
    updateFailed: m => updates?.failed(m.reason),
    closing: mayClose, back: () => { closing = false; }, full: m => { full = m.on; },
  });
}

/* ---------- start page ---------- */
const firstHint=document.createElement('p');firstHint.className='start-note';
firstHint.textContent=discussText('不用登入。框住範例的橘色波形，找出引用它的段落。','No sign-in needed. Frame the orange plot to find the passages that cite it.');
document.querySelector('.start-file').after(firstHint);
// Use the same plot and page numbers as the offline exercise.
$('spec').innerHTML = `<div class="sheet"><small>FIELD NOTES　/　01</small>
 <strong>${discussText('取樣與混疊','Sampling and aliasing')}</strong>
 <s></s><s class="w8"></s>
 <div class="fr"><i class="nw"></i><i class="ne"></i><i class="sw"></i><i class="se"></i><img alt="" src="/samples/wave.svg"></div>
 <s></s><s></s><s class="w6"></s></div>
 <div class="say"><b>${discussText('圖 1 · 正文與引用','Fig. 1 · Passages & references')}</b>
 <p>${discussText('為什麼看起來變慢了？','Why does the wave look slower?')} <span class="ct">p. 2</span></p></div>`;
/** Of the editions of a lesson only the one that was read last. */
const once = list => list.filter((o, i) => !o.lesson || list.findIndex(x => x.lesson?.id === o.lesson.id) === i);
function placed(sha) { const p = LS.get('pos', {})[sha]; return p?.n || p || 1; }
/** How far a file was read, in words. */
const farOf = (o, n) => (o.pages > 1 ? `第 ${n} 頁，共 ${o.pages} 頁` : o.kind === 'image' || /\.(png|jpe?g|webp)$/i.test(o.name) ? '圖片' : '共 1 頁');
const isBook = o => !!o.lesson || o.kind === 'lesson';
/** The first page of a file, small; lines on white until there is a picture. */
const coverHtml = o => `<span class="hcov${isBook(o) ? ' bk0' : ''}">${pics.cover(o.sha) ? `<img src="${pics.cover(o.sha)}" alt="">` : ''}</span>`;
/** What was done with each file of a list, by its `sha`. */
async function countsOf(l) {
  const all = {}; for (let i = 0; i < l.length; i += 30) Object.assign(all, (await api('counts', { list: l.slice(i, i + 30).map(o => (isBook(o) && !stale ? { sha: o.sha, lesson: lessonOf(o) } : o.sha)) }).catch(() => ({ counts: {} }))).counts); return all;
}
const lessonOf = o => o.lesson?.id || o.sha.slice(7);
/** One file in a list: how far it was read, and what was done with it. */
function fileRow(o, c = {}) {
  const n = Math.min(placed(o.sha), o.pages), done = [c.marks && `${c.marks} 條畫線`, c.asks && `${c.asks} 題`, isBook(o) && esc(les.about(lessonOf(o))?.note || '')].filter(Boolean).join('，');
  return `<button type="button" data-sha="${esc(o.sha)}" title="${esc(o.path || o.name)}">${coverHtml(o)}<span><b>${esc(o.name)}</b><small>${o.kind === 'lesson' ? '教材' : farOf(o, n)}${done ? '，' + done : ''}</small>${o.pages > 1 ? `<i class="pr"><i style="width:${n / o.pages * 100}%"></i></i>` : ''}</span><time>${o.at ? day(o.at) : ''}</time></button>`;
}
/** The file on the right of the start page: the page it was left at, with what was drawn on it, how far that is, and the last question. */
async function fileLook(o, c = {}, go = e => choose(o, e)) {
  const book = isBook(o) && les.about(lessonOf(o)), p = isBook(o) ? null : await pics.page(o.sha), many = o.pages > 1, n = many ? Math.min(placed(o.sha), o.pages) : 1, q = c.last?.q, done = [c.marks && `${c.marks} 條畫線`, c.asks && `${c.asks} 題`].filter(Boolean).join('，'); if (!p) drawLater(o);
  const at = ([x, y, w, h]) => `left:${x * 100}%;top:${y * 100}%;width:${w * 100}%;height:${h * 100}%`, name = o.title || book?.title || p?.title || pics.heading('', o.name), open = many && n > 1 ? `從第 ${n} 頁接著讀` : '打開';
  const preview = isBook(o) && lessonPreview(name);
  const original = preview ? o.name.replace(/（[^（）]+）$/, (tail) => Object.values(NAMES).includes(tail.slice(1, -1)) ? '' : tail) : o.name;
  const same = preview ? name.replace(/\s+/g, '') === original.replace(/\s+/g, '') : name === pics.heading('', o.name);
  const heading = preview ? preview.heading : `<h2>${esc(name)}</h2>`;
  return {
    open, press: e => { if (!(book && book.press(e)) && e.target.closest('[data-open]')) go(e); },
    leaf: preview ? preview.leaf : p ? `<span class="pgi" style="aspect-ratio:${p.w}/${p.h};--r:${p.w / p.h}"><img src="${p.src}" alt="">${p.marks.map(([k, ...r]) => `<s class="mk c-${esc(k)}" style="${at(r)}"></s>`).join('')}${p.boxes.map(r => `<i class="hbx" style="${at(r)}"></i>`).join('')}</span>` : '<span class="pgi none" style="aspect-ratio:210/297;--r:.707"></span>',
    tell: `${heading}${same ? '' : `<p class="fn">${esc(original)}</p>`}${book?.lede ? `<p>${esc(book.lede)}</p>` : ''}${book?.note ? `<p>${esc(book.note)}</p>` : ''}<p>${isBook(o) ? '教材' : farOf(o, n)}${done ? '，' + done : ''}</p>${many ? `<i class="pr"><i style="width:${n / o.pages * 100}%"></i></i>` : ''}${q ? `<div class="hq"><span>${c.last.page ? `上次框第 ${c.last.page} 頁問` : '上次問'}</span><p>${esc(q)}</p></div>` : ''}<div class="ws" data-it="${esc(JSON.stringify(itemOf(o)))}"><button type="button" class="pri" data-open>${open}</button>${shelves.on ? `<button type="button" class="ln" data-put>${icon('shelf')}放進工作區</button>` : ''}</div>${book?.eds ? `<div class="ws ek">${book.eds}</div>` : ''}`,
  };
}
/**
 * Files from before there were pictures get theirs while nobody waits for anything: one at a time, and only when they can be read without asking.
 * Never while 匿名 is on, nor for a file that was only read in it. An older version did not write that down: there, something kept from a normal conversation has to show it.
 */
const openly = r => !!(r?.chats?.some(c => c.turns.length && modeOf(c) === 'normal') || r?.boxes?.some(b => boxMode(b) === 'normal'));
const waiting = [], tried = new Set(); let filling = false;
function drawLater(o) { if (isBook(o) || tried.has(o.sha)) return; tried.add(o.sha); waiting.push(o); if (!filling) drawAll(); }
async function drawAll() {
  filling = true; await pics.ready();
  while (waiting.length && !$('empty').hidden) {
    const o = waiting.shift(), was = await files.find(o.sha); if (mode === 'private' || was?.quiet) { tried.delete(o.sha); continue; } await new Promise(ok => (window.requestIdleCallback || setTimeout)(ok, { timeout: 1000 }));
    try {
      const { doc: r } = await api('doc', { sha256: o.sha }); if (was?.quiet === undefined && (was?.at || LS.get('pos', {})[o.sha]) && !openly(r)) { tried.delete(o.sha); continue; }
      const known = o.handle ? o : was, h = host && o.path ? (await host.peek(o.path)).handle : known?.handle && await files.allowed(known) === 'granted' ? known.handle : null, f = await h?.getFile(); if (!f || f.size > 8e7 || $('empty').hidden) continue;
      const d = await openFile(f, limits, { quiet: true }); try { if (d.sha256 !== o.sha || mode === 'private') continue; await pics.take(d, Math.min(placed(o.sha), d.pages), { boxes: (r?.boxes || []).filter(b => boxMode(b) === 'normal'), marks: r?.marks || [] }); } finally { d.close(); }
      for (const e of document.querySelectorAll(`#home [data-sha="${CSS.escape(o.sha)}"] .hcov`)) e.outerHTML = coverHtml(o); hub.fresh();
    } catch (e) { console.warn(e); }
  }
  filling = false;
}
/** Use the live page when returning home, even before the debounced position has been saved. */
function resumeButton(last) {
  const b = $('bBack'), current = doc || last;
  b.hidden = !current || mode === 'private' || !!current.quiet;
  if (b.hidden) { b.replaceChildren(); b.removeAttribute('title'); b.onclick = null; return; }
  const sha = doc ? doc.sha256 : last.sha;
  b.dataset.sha=sha;
  const n = Math.min(current.pages, doc ? view.page || 1 : placed(sha));
  const thumb = coverHtml({ sha, kind: current.kind, lesson: current.lesson });
  const { topic, series } = doc ? readingLabel(doc) : { topic: last.name };
  const detail = [series, doc?.kind === 'lesson' && NAMES[doc.set.kind], farOf(current, n)].filter(Boolean).join(' · ');
  b.title = current.name;
  b.innerHTML = `${thumb}<span class="resume-copy"><small>繼續閱讀</small><strong dir="auto">${esc(topic)}</strong>
    <span>${esc(detail)}</span></span>${icon('next')}`;
  b.onclick = doc ? () => startPage(false) : () => reopen(last);
  // Pasted images and bundled PDFs have no persistent file handle. Use only
  // the visible canvas, in memory, for the return button in this session.
  const canvas=doc && !doc.handle && view.doc===doc && view.live.get(n)?.el.querySelector('canvas');
  if(canvas?.width && canvas.height && !b.querySelector('.hcov img')){
    const preview=document.createElement('canvas');
    preview.width=320;preview.height=Math.min(480,Math.ceil(320*canvas.height/canvas.width));
    preview.getContext('2d')?.drawImage(canvas,0,0,320,320*canvas.height/canvas.width);
    b.querySelector('.hcov').append(preview);
  }
}
async function start(back = true) {
  const [all] = await Promise.all([files.recent(), shelves.load(), pics.ready()]), seen = once(all), list = seen.slice(0, shelves.on ? 5 : 12), e = $('recent'); shelves.paint(); if (hub.tab === 'wsp') shelves.enter();
  const counts = await countsOf(list);
  const later = papers.load(); await Promise.race([later, new Promise(ok => setTimeout(ok, 500))]); // a slow plugin does not keep the files waiting
  e.innerHTML = `<div class="rl">${list.map(o => `<div class="ri" data-v="${esc(o.sha)}" ${carry(o)}>${fileRow(o, counts[o.sha])}${shelves.on ? putBtn.replace('sq put', 'sq b2') : ''}<button type="button" class="sq" data-rm="${esc(o.sha)}" aria-label="從清單拿掉" title="從清單拿掉，不會刪檔案">${icon('close')}</button></div>`).join('')}</div>${seen.length > list.length ? `<button type="button" class="nx" data-rest>其他 ${seen.length - list.length} 份在「工作區」</button>` : ''}`;
  e.insertAdjacentHTML('afterbegin', `<section id="pkr" aria-label="換點有意思的">${papers.few()}</section>`); later.then(on => { if (on || $('pkr')?.firstChild || !$('papers').hidden) papers.changed(); });
  e.onclick = async x => { const b = x.target.closest('button'); if (!b) return;
    if (papers.press(b)) return;
    if ('rest' in b.dataset) return hub.to('wsp'); if (b.dataset.rm) { await files.drop(b.dataset.rm); return start(); } const o = list.find(v => v.sha === b.dataset.sha); if (o) choose(o, x); };
  resumeButton(list[0]);
  hub.look('recent', r => { const o = list.find(v => v.sha === r.dataset.v); return o && fileLook(o, counts[o.sha]); });
  hub.has({ recent:list.length, collection:0, live:!$('bBack').hidden });
  landing.update(list, mode === 'private');
  desk.shown(); for (const o of list) if (!pics.cover(o.sha)) drawLater(o);
  let was; try { was = sessionStorage.getItem('kgr.open'); } catch { } const o = seen.find(x => x.sha === was);
  if (back && o && !doc && !opening && !host) reopen(o, false); // the page was only reloaded
}
function readerSource() {
  if (!doc || !$('empty').hidden) return null;
  const b=tab==='ask'?cur:null, selected=pageSelection(view,$('pages'))||quote;
  const n=b?.page||selected?.page||selected?.pages?.[0]?.n||page();
  return {sha:doc.sha256,name:doc.name,page:n,origin:doc.kind,
    ...(isLes()&&{lesson:doc.id,edition:doc.set.kind}),
    ...(b?.rect&&{rect:[...b.rect]}),text:b?.ctx?.boxText||selected?.text||'',
    question:$('q').value.trim()||b?.turns?.at(-1)?.question||''};
}
async function fillDraft(text,source) {
  if(doc&&source?.sha===doc.sha256&&source.rect&&(!cur||cur.page!==source.page||cur.rect.join()!==source.rect.join())){
    cur={page:source.page,rect:[...source.rect],id:uid(),draft:true,edit:true,turns:[]};
    await glimpse(cur);await capture(cur);
  }
  if(!doc||!$('empty').hidden||source?.sha&&source.sha!==doc.sha256){
    return kit.open('excerpt',{source:{...source,question:text}});
  }
  if(source?.page&&!source.rect&&source.page!==page()&&source.page<=doc.pages)await showSource(source.page,source.text||'');
  if(!source?.rect){quote=source?.text?{page:source.page,text:source.text.slice(0,6000)}:null;side(true,'paper');}
  else side(true,'ask');
  $('q').value=text.slice(0,2000);$('q').dispatchEvent(new Event('input'));$('q').focus();
}
function refreshLinks(){
  if(tab==='ask'&&cur?.ctx&&doc?.kind==='pdf')keepScroll(panel);
}
document.addEventListener('kgr-scope-change',refreshLinks);
const deskReader = readingDesk({
  refreshLinks,
  readMarks: async sha256 => (await api('doc', { sha256 })).doc?.marks || [],
  view, toast, openOther: file => openFile(file, limits),
  async fromTab(t){
    // Never activate a different window or reuse its live renderer.
    const handle=host&&t.path?(await host.peek(t.path)).handle:t.handle;
    const file=handle?await handle.getFile():t.file;
    if(!file)throw Error(discussText('找不到這份檔案，請重新開啟。','Reopen the missing file.'));
    const other=await openFile(file,limits);
    if(other.sha256!==t.sha){
      other.close();throw Error(discussText('對照的檔案已換版，請先重新開啟。','The reference changed. Reopen it first.'));
    }
    return other;
  },
  sendMark: (action,source) => kit.fromDesk(action,source),
  prepare() { map.show(false); peek.close(); closePop(); setMode(false); setPen(false); getSelection().removeAllRanges(); },
  jump: b => b.rect ? glimpse(b) : jump(() => go(b.page)),
});
const steps=learningSteps({
  doc:()=>doc,model:()=>model,quiet:()=>mode==='private',toast,
  resize:(d,id)=>resizeLesson(d.resizeStep(id)),covered:n=>deskReader.covered(n),
  keep:s=>kit.keep(s),mobile:s=>kit.open('companion',{practice:s,source:s})
});
$('pages').addEventListener('click',e=>{
  const button=e.target.closest('button[data-practice],button[data-exercise]');
  if(!button)return;
  if(button.dataset.practice)return steps.show(button).catch(err=>toast(err.message));
  const passage=steps.passage(button);
  if(passage)discuss({page:passage.page,text:passage.question,block:passage.block,look:[passage.block]});
});
// Reading a document should not initialize the design renderer, its model
// observer or its cross-window channel.
async function openArtifacts(){
  try{
    const {setupArtifacts}=await import('./artifacts.js');
    artifacts??=setupArtifacts({workspace:()=>hub.tab==='wsp'?shelves.current():null,privateMode:()=>mode==='private',model:()=>model,toast});
    artifacts.show();
  }catch(e){toast(e.message);}
}
const kit=readingKit({
  menu:footer=>{if(has.glasses)footer.append(glassesButton);},
  artifacts:openArtifacts,
  steps,doc:()=>doc,page:()=>doc?page():1,private:()=>mode==='private',limits:()=>limits,source:readerSource,
  studio:has.glasses?()=>launchGlasses(true):null,model:()=>model,refreshSearch:()=>find.forget(),scope:mountScope,pick,reopen,open,toast,draft:fillDraft,
  async locate(s){
    if(s.lesson&&s.sha!==doc?.sha256)await openLes(s.lesson,s.edition||'textbook');
    if(s.sha!==doc?.sha256)await readerContext.locate({...s,quote:s.text});
    if(doc?.sha256!==s.sha||s.page>doc.pages)return false;
    startPage(false);map.show(false);
    if(s.exercise&&doc.kind==='lesson'){
      const at=doc.find(s.exercise);if(!at)return false;
      await jump(()=>view.back({n:at.n,y:Math.max(0,at.y-.06)}));
      const button=$('pages').querySelector('button[data-practice="'+CSS.escape(s.exercise)+'"]');
      if(!button)return false;
      await steps.show(button,s);return true;
    }
    if(s.deskMark)return deskReader.locateMark(s);
    if(s.rect){
      const b=cur={page:s.page,rect:[...s.rect],id:uid(),draft:true,edit:true,turns:[]};
      await glimpse(b);await capture(b);
    }else await showSource(s.page,s.text||'');
    return true;
  }
});
const projects=projectReading({
  doc:()=>doc,model:()=>model,quiet:()=>mode==='private',toast,
  contextChanged:()=>{if(doc&&tab==='paper')composer();},
  locate:source=>kit.jump(source)
});
const workspaceStart=document.createElement('button');
workspaceStart.type='button'; workspaceStart.id='workspaceStart';
workspaceStart.textContent=document.documentElement.lang.startsWith('en')?'New study workspace':'建立學習工作區';
workspaceStart.onclick=async()=>{
  await shelves.load();
  if(!shelves.on) return toast(document.documentElement.lang.startsWith('en')?'Workspaces unavailable.':'現在無法載入工作區。');
  hub.has({teaching:1,wsp:0});hub.to('wsp');hub.talk();shelves.create();
};
$('rkStart').prepend(workspaceStart);
const homeScope=document.createElement('button');homeScope.type='button';homeScope.id='rkDeskScope';
homeScope.onclick=()=>kit.open('scope');$('deskOptions').prepend(homeScope);
for(const [where,id] of [['rkStart','artStart'],['deskOptions','artHome']]){
  const button=document.createElement('button');button.id=id;button.type='button';
  button.innerHTML=icon('grid')+(document.documentElement.lang.startsWith('en')?'Design studio':'設計成品');
  button.onclick=openArtifacts;$(where).prepend(button);
}
for(const b of [homeScope,$('rkRail').lastChild])b.dataset.aiScope='';
paintScope();

const docTabs = documentTabs({host, select:selectDocument, last:closeLastDocument, leaving:async()=>!$('dlg').open&&!(nag()&&await ask4pdf('close')==='cancel'), gone:t=>save.gone(t.title), home:()=>startPage(true), back:()=>startPage(false),references:deskReader.tabs});
looks(); $('stage').dataset.pen = prefs.pen;
const asked = new URLSearchParams(location.search);
if (asked.get('print')) printLesson(asked); else {
  annotationTools(LS, icon);
  landing = setupLanding({hub,desk,shelves,kit,studio,discovery,openArtifacts,choose,placed,coverHtml,fileRow,
    toast,privateMode:()=>mode==='private'});
  menu(); panel(); status();
  updates=setupUpdates({api,host,has,settings,toast,prepare:prepareUpdate,restore:restoreSession,freshness,privateMode:()=>mode==='private'});
  freshness();
  api('backup/late').then(({ days }) => { const today = new Date().toDateString(); if (days < 3 || LS.get('bkTold', '') === today) return; LS.set('bkTold', today); toast(`備份已經 ${days} 天沒有更新。`, '看原因', () => settings.open('backup')); }, () => { }); // an older server has none
  if (/^[a-f0-9]{64}$/.test(asked.get('scan') || '')) {
    const sha = asked.get('scan');
    history.replaceState(null, '', '/');
    files.find(sha).then(async o => {
      if(!o?.handle) return toast('請回到影片書架重新連結文件。');
      await open(o.handle.getFile(),o.handle,'',sha);
      const n=Number(asked.get('p'));if(doc?.sha256===sha&&Number.isInteger(n)&&n>0&&n<=doc.pages)go(n);
    })
      .catch(e => toast(e.message)).finally(() => { if (!doc) start(); });
  } else if (asked.get('lesson')) { history.replaceState(null, '', '/'); openLes(asked.get('lesson'), asked.get('kind') || 'textbook').then(() => { if (!doc) start(); }); }
  else if(!host && updates.resume()) { /* restored by this browser tab */ }
  else start();
}

function prepareUpdate(restore=true){
  if(restoring||working1()||save.busy||calls.open||closing||document.querySelector('dialog[open]')||doc&&view.doc!==doc)return {blocked:'busy'};
  if(mode==='private')return {blocked:'private'};
  if(nag()||docTabs.unsaved().length)return {blocked:'marks'};
  const conversation=desk.snapshot();
  if(!conversation)return {blocked:'temporary'};
  savePlace();saveDraft();
  const state=docTabs.snapshot(view,k=>LS.get('draft',{})[k]);
  if(state.blocked)return state;
  if(!restore && (state.tabs.length||conversation.draft))return {blocked:'restore'};
  reloading=Date.now();
  return { ...state,conversation };
}
async function restoreSession(state){
  restoring=true;
  const en=document.documentElement.lang.startsWith('en');
  try{
    await start(false);
    if(!state)return true;
    const missing=await docTabs.restore(state,async t=>{
      if(t.sample==='zh'||t.sample==='en'){
        const r=await fetch('/samples/sampling-'+t.sample+'.pdf');if(!r.ok)return false;
        t.file=new File([await r.blob()],t.name,{type:'application/pdf'});t.file.sample=t.sample;
      }else if(!t.lesson){
        if(host && t.path){if(!(await host.peek(t.path)).handle)return false;}
        else{
          const record=await files.find(t.sha);
          if(!record?.handle || await files.allowed(record,false)!=='granted')return false;
          t.handle=record.handle;
        }
      }
      if(t.draft)LS.put('draft',t.key,t.draft,Math.max(40,state.tabs.length));
      return true;
    });
    await desk.restore(state.conversation);
    if(missing)toast(en?`Could not reopen ${missing} file(s). Check their location and access.`:`有 ${missing} 份檔案無法重新開啟，請確認位置與權限。`);
    // A tab can still fail to open after a successful path check (changed
    // file, missing permission, or a read error). Don't confirm that launch.
    const selected=state.tabs.find(t=>t.key===state.active);
    return missing===0 && (!selected || (selected.lesson ? doc?.id===selected.lesson.id : doc?.sha256===selected.sha));
  }catch{toast(en?'Some tabs could not be restored.':'部分分頁無法還原。');return false;}
  finally{restoring=false;}
}
