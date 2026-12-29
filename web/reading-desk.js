import { deskRecords, anchorRegion, realign } from './desk-records.js';
import { areaPicker } from './desk-area.js';
import { referencePane } from './desk-reference.js';
import { icon } from './render.js';

const $ = id => document.getElementById(id);
const english = document.documentElement.lang.startsWith('en');
const t = (zh, en) => english ? en : zh;
const labels = { pin: t('釘選','Pin'), mask: t('遮答','Cover'), question: t('疑問','Question'), review: t('重讀','Revisit') };
function el(parent, tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  parent?.append(e);
  return e;
}
function button(parent, label, run, id, glyph, compact = false) {
  const b = el(parent, 'button', compact ? 'sq' : '');
  b.type = 'button';
  if (glyph) b.innerHTML = icon(glyph);
  if (!compact) b.append(document.createTextNode(label));
  else b.title = b.ariaLabel = label;
  if (id) b.id = id;
  b.onclick = run;
  return b;
}

export function readingDesk({ view, jump, prepare, toast, openOther, fromTab, sendMark, readMarks, refreshLinks }) {
  let doc, records, other = null, opening = 0;
  let otherRecords, highlights = [], revision = 0;
  // Announce only a committed change. Each window reads the current record
  // for its own reference, never a draft or a copy of the other window's UI.
  const changes = typeof BroadcastChannel === 'function' ? new BroadcastChannel('kgr-reference-marks') : null;
  async function refreshMarks(sha) {
    if (!other || other.sha256 !== sha || !otherRecords?.key) return;
    const request = ++revision;
    try {
      const marks = await readMarks(sha);
      if (request !== revision) return;
      highlights = marks;
      reference.refresh();
    } catch {
      if (request === revision) toast(t('未能更新對照檔案的畫線。','Could not refresh highlights in the reference.'));
    }
  }
  if (changes) changes.onmessage = e => refreshMarks(e.data);
  window.addEventListener('focus', () => { if (other) refreshMarks(other.sha256); });
  let active = null, pending = null;
  const revealed = new Set();
  const opener = button(null, t('精讀','Reading desk'), toggle, 'rdOpen', 'study', true);
  opener.title += '  ·  Alt + R';
  el(opener, 'span', '', t('精讀', 'Study view'));
  opener.setAttribute('aria-controls','readingDesk');
  opener.setAttribute('aria-expanded','false');
  opener.setAttribute('aria-keyshortcuts','Alt+R');
  opener.hidden = true;
  $('bOpen').after(opener);
  const panel = el(null, 'aside');
  panel.id = 'readingDesk';
  panel.hidden = true;
  panel.ariaLabel = t('精讀','Reading desk');
  // Only the reading viewport changes. Chat, draft text and calls keep their own lifecycle.
  $('stage').prepend(panel);
  const header = el(panel,'div','rd-head');
  el(header,'h2','',t('精讀','Reading desk'));
  const tip = el(header,'span','rd-status');
  tip.setAttribute('role','status');
  button(header, t('收起精讀','Close reading tools'), () => close(), 'rdClose', 'close', true);
  const tools = el(panel,'div','rd-tools');
  const actions = new Map();
  for (const [kind, label] of Object.entries(labels)) {
    const glyph = {pin:'frame', mask:'look', question:'ask', review:'again'}[kind];
    const b = button(tools, label, () => choose(kind), 'rd' + kind[0].toUpperCase() + kind.slice(1), glyph);
    b.setAttribute('aria-pressed','false');
    actions.set(kind,b);
  }
  const info = el(panel,'div','rd-info');
  const book = el(panel,'section','rd-book');
  const bar = el(book,'div','rd-bar');
  const lastPin = button(bar,t('對照釘選','View pin'),() => {
    const r = records.items.find(r => r.kind === 'pin' && r.rect);
    if (r) { pin(r); list(); }
  },'rdShowPin');
  button(bar, t('對照本頁','Compare page'), () => add('pin',view.page,null), 'rdPinPage');
  const tabsMenu=el(bar,'select');tabsMenu.id='rdTabs';tabsMenu.hidden=true;
  tabsMenu.ariaLabel=t('對照其他分頁','Compare an open tab');
  let available=[],origin=null;
  function tabs(items){
    available=items;
    tabsMenu.replaceChildren(new Option(t('對照分頁','Compare tab'),''));
    for(const tab of items){
      const n=tab.at?.n||1;
      tabsMenu.add(new Option(tab.title+t('　·　第 '+n+' 頁',' · p. '+n),tab.key));
    }
    tabsMenu.hidden=!items.length;
  }
  tabsMenu.onchange=()=>{
    const tab=available.find(t=>t.key===tabsMenu.value);tabsMenu.value='';
    if(tab)openReference(()=>fromTab(tab),tab);
  };
  button(bar, t('對照檔案','Compare file'), () => file.click(), 'rdOther').title = t('對照另一份 PDF 或圖片','Compare with another PDF or image');
  const file = el(bar,'input');
  file.type = 'file';
  file.accept = '.pdf,.png,.jpeg,.jpg,.webp';
  file.hidden = true;
  file.id = 'rdFile';
  file.onchange = () => {
    const source = file.files[0];
    file.value = '';
    if (!source || !/\.(pdf|png|jpe?g|webp)$/i.test(source.name)) return;
    openReference(()=>openOther(source),null,null,source);
  };
  async function openReference(read,tab,resume=null,localFile=null) {
    const seq = ++opening;
    try {
      const d = await read();
      if (seq !== opening || panel.hidden || (tab&&!available.includes(tab))) return d.close();
      if(resume && resume.sha!==d.sha256){
        d.close();toast(t('對照檔案已變更，請重新選取。','The reference changed. Select it again.'));return;
      }
      clearReference();
      other = d;
      origin=tab?{tab:tab.key}:{file:localFile};
      otherRecords = deskRecords(d, !records?.key, () => toast(t('無法讀取對照檔案的精讀標記。','Could not read marks for the reference.')));
      const at=resume?.at||tab?.at;
      show(d,at?.n||1,null,at);
      refreshMarks(d.sha256);
    } catch (err) { if (seq === opening) toast(err.message); }
  }
  const name = el(bar,'span','rd-name');
  const removeRef = button(bar, t('收起對照','Close reference'), clearReference, 'rdClear', 'close', true);
  const ref = el(book,'div');
  ref.id = 'rdRef';
  const reference = referencePane(ref, {
    english, jump, toast, canJump: d => d === doc,
    annotations(d,n) {
      if (d !== other || !otherRecords?.key) return [];
      return [
        ...highlights.filter(m=>m.page===n),
        ...otherRecords.items.filter(r=>r.page===n && !r.done && r.rect && r.kind!=='mask')
          .map(r=>({rects:[r.rect],kind:r.kind,note:r.label}))
      ];
    }
  });
  const rows = el(panel,'section','rd-rows');
  rows.id = 'rdMarksPanel';
  const marksButton = button(panel,'',() => marksMenu(!panel.classList.contains('browsing')),'rdMarks');
  marksButton.setAttribute('aria-controls',rows.id);
  function marksMenu(visible) {
    panel.classList.toggle('browsing',visible);
    marksButton.setAttribute('aria-expanded',String(visible));
  }
  const rowHead = el(rows,'div','rd-row-head');
  const filter = el(rowHead,'select');
  filter.id = 'rdFilter';
  filter.ariaLabel = t('篩選本書標記','Filter marks in this book');
  const filters = { all:t('本書標記','All marks'), ...labels, done:t('已理解','Resolved') };
  for (const [v, s] of Object.entries(filters)) filter.add(new Option(s,v));
  filter.onchange = list;
  const progress = el(rowHead,'span','rd-progress');
  const step = button(rowHead, t('逐步揭開','Reveal next'), async () => {
    const owner = records;
    const left = masks().filter(r => !revealed.has(r.id));
    if (!left.length) return;
    const page = Math.min(...left.map(r => r.page));
    const pg = await doc.page(page);
    if (owner !== records || panel.hidden) return;
    const next = left.filter(r => r.page === page).map(r => ({ r, ...pg.toView(r.rect,1) }))
      .sort((a,b) => a.y - b.y || a.x - b.x)[0].r;
    if (records.items.includes(next) && !revealed.has(next.id)) { toggleMask(next); jump(next); }
  }, 'rdStep');
  const every = button(rowHead, '', () => {
    const hide = masks().some(r => revealed.has(r.id));
    for (const r of masks()) if (hide) revealed.delete(r.id); else revealed.add(r.id);
    repaint();
  }, 'rdEvery');
  const entries = el(rows,'div');
  entries.id = 'rdList';
  const split = el(panel,'div','rd-split');
  book.after(split);
  split.tabIndex = 0; split.role = 'separator';
  split.setAttribute('aria-orientation','horizontal');
  split.ariaLabel = t('調整標記清單高度','Resize the list of marks');
  split.title = t('拖曳或按上下鍵調整高度，雙擊復原','Drag or use the arrow keys to resize. Double-click to reset.');
  const heighten = h => {
    const height = Math.round(Math.max(76, Math.min(h,panel.offsetHeight - 260)));
    panel.style.setProperty('--rd-rows',height + 'px');
    split.setAttribute('aria-valuenow',height);
  };
  split.onpointerdown = e => { if (!e.button) { e.preventDefault(); split.setPointerCapture(e.pointerId); } };
  split.onpointermove = e => { if (split.hasPointerCapture(e.pointerId)) heighten(panel.getBoundingClientRect().bottom - e.clientY); };
  split.ondblclick = () => { panel.style.removeProperty('--rd-rows'); split.setAttribute('aria-valuenow',rows.offsetHeight); };
  split.onkeydown = e => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.stopPropagation(); e.preventDefault(); heighten(rows.offsetHeight + (e.key === 'ArrowUp' ? 24 : -24));
  };
  const grip = el(panel,'div','rd-grip');
  grip.tabIndex = 0;
  grip.role = 'separator';
  grip.setAttribute('aria-orientation','vertical');
  grip.ariaLabel = t('調整精讀欄寬度','Resize the reading desk');
  grip.title = t('拖曳或按左右鍵調整欄寬，雙擊復原','Drag or use the arrow keys to resize. Double-click to reset.');
  const resize = w => {
    const width = Math.round(Math.max(300, Math.min(w,innerWidth * .65)));
    panel.style.setProperty('--rd-width',width + 'px');
    grip.setAttribute('aria-valuenow',width);
  };
  grip.onpointerdown = e => {
    if (e.button) return;
    e.preventDefault();
    grip.setPointerCapture(e.pointerId);
  };
  grip.onpointermove = e => { if (grip.hasPointerCapture(e.pointerId)) resize(panel.getBoundingClientRect().right - e.clientX); };
  grip.ondblclick = () => { panel.style.removeProperty('--rd-width'); grip.setAttribute('aria-valuenow',panel.offsetWidth); };
  grip.onkeydown = e => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.stopPropagation(); e.preventDefault(); resize(panel.offsetWidth + (e.key === 'ArrowLeft' ? 24 : -24));
  };
  const picker = areaPicker({
    pages:$('pages'), view, english,
    done({kind,page,rect}) { stop(); add(kind,page,rect); },
    cancel:stop,
  });
  function stop() {
    picker.stop();
    pending = null;
    for (const b of actions.values()) b.setAttribute('aria-pressed','false');
    info.textContent = t('選工具後框選原文，或選字按 S 釘選對照。','Drag with a tool, or select text and press S to pin it.');
  }
  function choose(kind) {
    const prev = pending;
    stop();
    marksMenu(false);
    if (prev === kind || !doc) return;
    prepare();
    pending = kind;
    actions.get(kind).setAttribute('aria-pressed','true');
    info.textContent = t('拖曳框選，或用方向鍵移動、Shift 調整大小。','Drag or use arrows to move, Shift to resize.');
    picker.start(kind);
  }
  function clearReference() {
    ++opening;
    ++revision;
    otherRecords = null; highlights = [];
    reference.clear();
    other?.close();
    active = other = origin = null;
    ref.hidden = removeRef.hidden = true;
    name.textContent = name.title = '';
    book.classList.remove('showing');
    panel.classList.remove('comparing');
    entries.querySelector('[data-current]')?.removeAttribute('data-current');
  }
  function show(d, page, rect = null, at = null) {
    marksMenu(false);
    panel.classList.add('comparing');
    ref.hidden = removeRef.hidden = false;
    name.textContent = name.title = d.name;
    book.classList.add('showing');
    reference.show(d, page, rect, n => d === other
      ? otherRecords.items.filter(r => r.kind==='mask' && !r.done && r.page===n).map(r=>r.rect)
      : masks(n).filter(r => !revealed.has(r.id)).map(r => r.rect),at);
  }
  function pin(r) {
    clearReference();
    active = r.id;
    show(doc, r.page, r.rect);
  }
  function masks(n) { return records.items.filter(r => r.kind === 'mask' && (!n || r.page === n)); }
  function toggleMask(r) {
    if (revealed.has(r.id)) revealed.delete(r.id); else revealed.add(r.id);
    repaint(r.page);
  }
  function add(kind, page, rect, label = '') {
    if (!doc || !records || view.doc !== doc) return;
    filter.value = 'all';
    let r = records.items.find(x => x.page === page && x.kind === kind && String(rect) === String(x.rect));
    if (!r) {
      r = {id: crypto.randomUUID(), kind, page, rect, label: label.slice(0,200), done:false};
      anchorRegion(doc, r);
      records.items.unshift(r);
      records.save();
    }
    if (kind === 'pin' && (!rect || panel.classList.contains('comparing'))) pin(r);
    else if (kind === 'pin') {
      const owner = records;
      toast(t('已釘選，翻頁後仍可對照。','Pinned for later reference.'), t('分欄對照','Compare'), () => {
        if (owner !== records || !records.items.includes(r)) return;
        open(); if (!panel.hidden) { pin(r); list(); }
      });
    }
    if (kind === 'mask') revealed.delete(r.id);
    repaint(page);
    if (panel.classList.contains('comparing')) entries.querySelector('[data-id="' + r.id + '"]')?.scrollIntoView({block:'nearest'});
    else if (kind === 'question' || kind === 'review') editInPlace(r);
  }
  function remove(r) {
    const i = records.items.indexOf(r);
    if (i < 0) return;
    records.items.splice(i,1);
    if (active === r.id) clearReference();
    revealed.delete(r.id);
    records.save();
    repaint(r.page);
    const owner = records;
    toast(t('已移除標記。','Mark removed.'), t('復原','Undo'), () => {
      if (records !== owner || records.items.some(x => x.id === r.id)) return;
      records.items.splice(i,0,r); records.save(); repaint(r.page);
    });
  }
  function mountDeskLinks(line, r) {
    if (!records.key || r.kind === 'mask' || !sendMark) return;
    const owner = records;
    const links = el(line,'div','rd-links');
    const send = async action => {
      if (owner !== records || !owner.items.includes(r) || view.doc !== doc) return;
      // Transfer only the reader's own note and a pointer. Never capture a covered page.
      const source = { sha:doc.sha256, page:r.page, name:doc.name, deskMark:r.id,
        origin:t('精讀','Reading desk'), tag:labels[r.kind], question:r.label,
        ...(doc.kind === 'lesson' && {lesson:doc.id, edition:doc.set.kind}) };
      try { await sendMark(action,source); }
      catch (error) { toast(error.message); }
    };
    button(links,t('存入收件匣','Save to inbox'),() => send('inbox')).dataset.act = 'inbox';
    button(links,t('加入複習','Study'),() => send('study')).dataset.act = 'study';
  }
  function list() {
    entries.replaceChildren();
    if (!records) return;
    const all = records.items, f = filter.value;
    panel.classList.toggle('bare',!all.length); // beside another page, an empty list takes no room
    marksButton.textContent = t('標記','Marks') + ' ' + all.length + ' ▾';
    lastPin.hidden = !all.some(r => r.kind === 'pin' && r.rect);
    const items = all.filter(r => f === 'all' || (f === 'done' ? r.done : r.kind === f && !r.done));
    progress.textContent = items.length + ' / ' + all.length;
    every.hidden = !masks().length;
    step.hidden = masks().length < 2;
    step.disabled = !masks().some(r => !revealed.has(r.id));
    every.textContent = masks().some(r => revealed.has(r.id)) ? t('全部蓋回','Cover all') : t('全部揭開','Reveal all');
    if (!items.length) {
      el(entries,'p','rd-empty',all.length ? t('這個分類還沒有標記。','No marks in this category.') :
        t('釘住題目再翻到詳解，或遮住答案自己試。疑問和重讀標記會列在這裡。','Pin a question alongside the solution, or cover an answer and try it yourself. Your marks will appear here.'));
    }
    for (const r of items) {
      const line = el(entries,'div','rd-item');
      line.dataset.kind = r.kind;
      line.dataset.id = r.id;
      line.toggleAttribute('data-current',active === r.id);
      line.toggleAttribute('data-done',r.done);
      const locate = button(line, (r.done ? filters.done : labels[r.kind]) + ' · ' + (english ? 'p. ' + r.page : '第 ' + r.page + ' 頁'), () => {
        marksMenu(false); jump(r);
      });
      locate.dataset.act = 'jump';
      locate.title = t('回到原文（Alt + ← 返回）','Jump to source (Alt + ← to return)');
      const input = el(line,'input','rd-label');
      input.maxLength = 200;
      input.placeholder = r.kind === 'question' ? t('記下你的問題','Write your question') : t('加註記','Add a note');
      input.ariaLabel = locate.textContent + ' · ' + input.placeholder;
      input.value = input.title = r.label;
      input.oninput = () => { r.label = input.title = input.value; records.save(); };
      input.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) input.blur(); };
      const action = r.kind === 'mask'
        ? button(line, revealed.has(r.id) ? t('蓋回','Cover') : t('揭開','Reveal'), () => toggleMask(r))
        : r.kind === 'pin'
        ? button(line, t('對照','View'), () => { pin(r); list(); })
        : button(line, r.done ? t('再讀','Reopen') : t('懂了','Got it'), () => { r.done = !r.done; records.save(); repaint(r.page); });
      action.dataset.act = 'toggle';
      button(line, t('移除標記','Remove mark'), () => remove(r), null,'del',true).dataset.act = 'remove';
      mountDeskLinks(line,r);
    }
  }

  // Short notes sit next to the marked passage. They never borrow the chat input.
  const editor = el($('stage'),'div','rd-editor');
  editor.hidden = true;
  const note = el(editor,'input');
  note.maxLength = 200;
  let editing;
  const commit = () => { finishEdit(); $('vp').focus({preventScroll:true}); };
  button(editor,t('完成','Done'),commit);
  function finishEdit() {
    if (!editing) return;
    editing = null;
    editor.hidden = true;
    note.value = '';
    list();
  }
  note.oninput = () => {
    if (!editing || !records.items.includes(editing)) return;
    editing.label = note.value;
    records.save();
  };
  editor.addEventListener('keydown', e => {
    if (!e.isComposing && (e.key === 'Escape' || (e.key === 'Enter' && e.target === note))) {
      e.preventDefault(); e.stopPropagation(); commit();
    }
  });
  function editInPlace(r) {
    const p = view.live.get(r.page);
    if (!p?.pg || !records.items.includes(r)) return;
    const v = p.pg.toView(r.rect, view.scaleOf(r.page));
    const host = $('stage').getBoundingClientRect(), paper = p.el.getBoundingClientRect();
    const vp = $('vp').getBoundingClientRect();
    editing = r;
    note.value = r.label;
    note.ariaLabel = note.placeholder = r.kind === 'question' ? t('記下你的問題','Note your question') : t('重讀時想注意什麼？','What should you revisit?');
    editor.hidden = false;
    const top = paper.top + v.y, below = top + v.h + 6;
    const left = Math.max(vp.left + 6,Math.min(paper.left + v.x,vp.right - editor.offsetWidth - 8));
    editor.style.left = left - host.left + 'px';
    editor.style.top = Math.max(vp.top + 4, below + editor.offsetHeight < vp.bottom ? below : top-editor.offsetHeight-6) - host.top + 'px';
    note.focus({preventScroll:true});
  }
  $('vp').addEventListener('scroll',finishEdit,{passive:true});
  window.addEventListener('resize',finishEdit);
  panel.addEventListener('keydown',e => {
    if (e.key !== 'Escape' || e.isComposing || e.target.matches('input,select')) return;
    e.stopPropagation();
    if (panel.classList.contains('browsing')) { marksMenu(false); marksButton.focus(); }
    else if (panel.classList.contains('comparing')) { clearReference(); $('vp').focus(); }
    else { close(); opener.focus(); }
  });
  // Keep text selectable around the covers and the small margin buttons.
  function paint(n,p) {
    if (doc && view.doc === doc && opener.disabled) opener.disabled = false;
    let layer = p.el.querySelector(':scope > .rd-layer');
    const here = doc && doc === view.doc ? records.items.filter(r => r.page === n && r.rect && !r.done) : [];
    if (!here.length) { layer?.remove(); return; }
    layer ??= el(p.el,'div','rd-layer');
    const scale = view.scaleOf(n);
    const children = [];
    for (const r of here) {
      const v = p.pg.toView(r.rect,scale);
      const mask = r.kind === 'mask';
      const a = mask ? el(null,'button','rd-cover') : el(null,'i','rd-range');
      a.dataset.kind = r.kind;
      Object.assign(a.style,{left:v.x+'px',top:v.y+'px',width:v.w+'px',height:v.h+'px'});
      if (mask) {
        const on = revealed.has(r.id);
        a.type = 'button';
        a.classList.toggle('open',on);
        a.ariaLabel = a.title = on ? t('蓋回答案','Cover answer') : t('揭開答案','Reveal answer');
        a.setAttribute('aria-expanded',on);
        a.dataset.id = r.id;
        if (!on && v.w > 82 && v.h > 21) a.textContent = t('揭開答案','Reveal');
        a.onpointerdown = e => e.stopPropagation();
        a.onclick = e => {
          e.stopPropagation();
          toggleMask(r);
          if (e.detail === 0) layer.querySelector('[data-id="' + r.id + '"]')?.focus({preventScroll:true});
        };
      }
      children.push(a);
      if (!mask && !panel.hidden && (r.kind === 'question' || r.kind === 'review')) {
        const edit = button(null,labels[r.kind],e => {
          e.stopPropagation();
          editInPlace(r);
        },null,r.kind === 'question' ? 'ask' : 'again',true);
        edit.className = 'rd-edge';
        edit.onpointerdown = e => e.stopPropagation();
        edit.style.left = Math.max(0,v.x - 27) + 'px';
        edit.style.top = Math.max(0,v.y) + 'px';
        children.push(edit);
      }
    }
    layer.replaceChildren(...children);
  }
  function repaint(n) {
    view.repaint(n);
    reference.refresh();
    list();
    refreshLinks?.();
  }
  function close() {
    if (panel.hidden) return;
    finishEdit();
    marksMenu(false);
    stop();
    panel.hidden = true;
    opener.setAttribute('aria-expanded','false');
    clearReference();
    view.repaint();
  }
  function open() {
    if (!doc || !panel.hidden || !$('empty').hidden || view.doc !== doc) return;
    prepare();
    stop();
    panel.hidden = false;
    opener.setAttribute('aria-expanded','true');
    grip.setAttribute('aria-valuenow',panel.offsetWidth);
    repaint();
  }
  function toggle() { if (panel.hidden) open(); else close(); }
  function load(d, quiet) {
    close();
    doc = d;
    revealed.clear();
    records = null;
    entries.replaceChildren();
    filter.value = 'all';
    opener.hidden = !d;
    opener.disabled = !d || view.doc !== d;
    if (!doc) return;
    tip.textContent = quiet ? t('匿名 · 只在這次閱讀保留','Private · this session only') : t('標記存在此瀏覽器','Stored in this browser');
    records = deskRecords(doc, quiet, reason => {
      tip.textContent = t('暫存中 · 未寫入','Session only · not saved');
      toast(reason === 'conflict' ? t('另一個視窗已更改標記。請重新開檔。','Another window changed your marks. Reopen the file.') :
        t('無法讀寫精讀標記，這次變更只保留在記憶體。','Marks are unavailable. This session will not be saved.'));
    });
    if (view.doc === doc) view.repaint();
  }
  window.addEventListener('storage', e => {
    if (otherRecords?.key && (!e.key || e.key === otherRecords.key)) {
      otherRecords.reload();
      reference.refresh();
    }
    if (!records?.key || (e.key && e.key !== records.key)) return;
    records.reload();
    if (active && !records.items.some(r => r.id === active)) clearReference();
    repaint();
  });
  document.addEventListener('pointerdown', e => {
    if (panel.classList.contains('browsing') && !e.target.closest('#rdMarks,#rdMarksPanel')) marksMenu(false);
    if (!e.target.closest('.rd-editor')) finishEdit();
    if (pending && !e.target.closest('#vp,.desk-area-hint,.rd-tools')) stop();
  },true);
  clearReference();
  stop();
  function reflow(n) {
    if (doc?.kind !== 'lesson') return;
    for (const r of records.items) if (r.page === n) realign(doc, r);
    const current = records.items.find(r => r.id === active);
    if (current?.page === n) pin(current);
  }
  // Owned by this window's document tab only. No paths, files or pairings
  // are serialized to the profile or included in a model request.
  function snapshot(){
    if(panel.hidden||!records?.key||!panel.classList.contains('comparing'))return null;
    const at=reference.where();
    if(!at)return null;
    if(other&&origin)return {...origin,sha:other.sha256,at};
    return active?{pin:active,sha:doc.sha256,at}:null;
  }
  function restore(saved){
    if(!saved||!records?.key||!panel.hidden||!doc||view.doc!==doc)return;
    if(saved.pin){
      const pin=records.items.find(r=>r.id===saved.pin&&r.kind==='pin');
      if(!pin||saved.sha!==doc.sha256)return;
      open();if(panel.hidden)return;
      active=pin.id;
      show(doc,saved.at.cropped?pin.page:saved.at.n,saved.at.cropped?pin.rect:null,saved.at);
      list();return;
    }
    const tab=available.find(t=>t.key===saved.tab&&t.sha===saved.sha);
    if(!tab&&!saved.file)return;
    open();if(panel.hidden)return;
    openReference(()=>tab?fromTab(tab):openOther(saved.file),tab,saved,saved.file);
  }
  return { paint, load, close, toggle, stop, reflow, tabs, snapshot, restore,
    markChanged(sha) {
      changes?.postMessage(sha);
      refreshMarks(sha);
    },
    async locateMark(s) {
      if (doc?.sha256 !== s.sha || !records?.key || view.doc !== doc) return false;
      const record = records.items.find(r => r.id === s.deskMark && r.kind !== 'mask');
      marksMenu(false);
      await jump(record || {page:s.page});
      if (!record) toast(t('此版本找不到原標記，已回到當時頁碼。','Mark unavailable in this layout. Showing the original page.'));
      return true;
    },
    covered(n) { return !!records && masks(n).some(r=>!r.done&&!revealed.has(r.id)); },
    get picking() { return picker.active; },
    pinSelection(page,rect) { open(); if (!panel.hidden) add('pin',page,rect); },
  };
}
