// One page or chapter at a time. Imported markup contributes text only.
const MB = 1024 * 1024;
const textOf = bytes => new TextDecoder().decode(bytes);
const clamp = (n, low, high) => Math.min(high, Math.max(low, Math.trunc(Number(n)) || low));
const cut = (s, limit) => s.length > limit ? s.slice(0, limit - 1) + '…' : s;
const prefsKey = 'kgr.flow.v1';

function member(dir, href) {
  const parts = dir ? dir.split('/') : [];
  const path = decodeURIComponent(href.split(/[?#]/, 1)[0]);
  if (/^[\\/]|[:\\\0]/.test(path)) throw Error('Invalid EPUB path');
  for (const part of path.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (!parts.length) throw Error('Invalid EPUB path');
      parts.pop();
    } else parts.push(part);
  }
  return parts.join('/');
}
function metadata(bytes) {
  if (!bytes || bytes.length > MB) throw Error('Invalid EPUB metadata');
  const xml = textOf(bytes);
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw Error('Unsupported EPUB metadata');
  const tree = new DOMParser().parseFromString(xml, 'application/xml');
  if (tree.querySelector('parsererror')) throw Error('Invalid EPUB metadata');
  return tree;
}

/** Read only the spine, in order. Skip images, web fonts and out-of-book content. */
async function epub(data) {
  const { unzipSync } = await import('/vendor/fflate/browser.js');
  const bytes = new Uint8Array(data);
  let remaining = 32 * MB;
  function entries(want, limit) {
    return unzipSync(bytes, { filter(e) {
      if (!want.has(e.name)) return false;
      if (e.originalSize > limit || e.size > limit || !Number.isSafeInteger(e.originalSize)
          || (remaining -= e.originalSize) < 0) throw Error('EPUB exceeds text limits');
      return true;
    } });
  }
  const container = 'META-INF/container.xml';
  const index = metadata(entries(new Set([container]), MB)[container]);
  const opf = member('', index.getElementsByTagNameNS('*', 'rootfile')[0].getAttribute('full-path'));
  const book = metadata(entries(new Set([opf]), MB)[opf]);
  const dir = opf.slice(0, Math.max(0, opf.lastIndexOf('/')));
  const files = new Map();
  for (const item of book.getElementsByTagNameNS('*', 'item')) {
    if (['application/xhtml+xml', 'text/html'].includes(item.getAttribute('media-type'))) {
      files.set(item.getAttribute('id'), member(dir, item.getAttribute('href')));
    }
  }
  const spine = [...book.getElementsByTagNameNS('*', 'itemref')].map(node => files.get(node.getAttribute('idref'))).filter(Boolean);
  if (!spine.length || spine.length > 3000) throw Error('Invalid EPUB spine');
  const chapters = entries(new Set(spine), 4 * MB);
  let total = 0;
  return spine.map(path => {
    const chunk = chapters[path];
    if (!chunk || (total += chunk.length) > 32 * MB) throw Error('Missing or excessive EPUB text');
    const blocks = markup(textOf(chunk));
    return { title: blocks.find(b => b.heading)?.text || '', blocks };
  });
}

function markup(html) {
  // A detached template keeps resource-loading elements inert during parsing.
  const container = document.createElement('template');
  container.innerHTML = html;
  const blocks = [];
  let line = '';
  function flush(heading = false) {
    const text = line.replace(/\s+/gu, ' ').trim();
    if (text) blocks.push({ text, heading });
    line = '';
  }
  function read(node, depth) {
    if (node.nodeType === 3) { line += node.data; return; }
    if (node.nodeType !== 1 || depth > 100) return;
    const tag = node.localName;
    if (/^(script|style|head|title|noscript|iframe|template|object|embed|svg|canvas|audio|video|nav|form|rt)$/.test(tag)
        || node.hasAttribute('hidden') || node.getAttribute('aria-hidden') === 'true') return;
    const heading = /^h[1-6]$/.test(tag);
    const boundary = heading || /^(p|blockquote|li|ul|ol|div|pre|section|article|aside|br|main|header|footer|tr|hr|figcaption|dt|dd)$/.test(tag);
    if (boundary) flush();
    if (tag === 'img') line += ' ' + (node.getAttribute('alt') || '') + ' ';
    if (tag === 'td' || tag === 'th') line += '  ';
    for (const child of node.childNodes) read(child, depth + 1);
    if (boundary) flush(heading);
  }
  for (const child of container.content.childNodes) read(child, 0);
  flush();
  return blocks;
}

function plainText(s, markdown) {
  const blocks = [];
  let fence = '';
  for (let text of s.split(/\r\n?|\n/)) {
    text = text.trim();
    if (!text) continue;
    if (markdown && /^(\x60{3,}|~{3,})/.test(text)) { fence = fence ? '' : text[0]; continue; }
    const heading = markdown && !fence && /^#{1,6}\s/.test(text);
    if (markdown && !fence) {
      text = text.replace(/^#{1,6}\s+|^>\s?/g, '').replace(/^[-+*]\s+/, '• ')
        .replace(/!?\[([^\]]{1,1024})\]\([^)]*\)/g, '$1')
        .replace(/(\*\*|__|\x60)(.+?)\1/g, '$2');
    }
    if (text.trim()) blocks.push({ text, heading });
  }
  return blocks;
}

// Join lines in extraction order, preserving lists, larger gaps and column changes.
// Keep the original page available for tables, math and unusual reading order.
function paragraphs(t) {
  const lines = t.lines?.length ? t.lines : (t.items || []);
  const out = [];
  let previous;
  for (const line of lines) {
    const s = line.s.trim();
    if (!s) continue;
    const prev = previous?.box, box = line.box;
    const gap = prev && box && (prev[1] - box[3] > .6 * (prev[3] - prev[1]) || box[1] > prev[3] || box[0] > prev[2]);
    const last = out.at(-1);
    if (!last || gap || /^(?:[•●■◦]|[0-9]+[.)]\s)/.test(s) || last.text.length > 900 ||
        (previous.eol !== false && /[.!?。！？：:]$/.test(last.text))) out.push({ text:s, box });
    else if (/-$/.test(last.text) && /^[a-z]/.test(s)) last.text = last.text.slice(0, -1) + s;
    else last.text += (previous.eol === false || /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]$/u.test(last.text) ? '' : ' ') + s;
    previous = line;
  }
  return out;
}

async function bookOf(o, word) {
  if (o.file) {
    const file = o.file;
    if (file.size > 64 * MB) throw Error(word('檔案超過 64 MB，請分冊再開啟。', 'This file exceeds 64 MB. Split it into smaller volumes.'));
    const extension = file.name.split('.').pop().toLowerCase();
    let chapters;
    if (extension === 'epub') {
      try { chapters = await epub(await file.arrayBuffer()); }
      catch { throw Error(word('此 EPUB 無法讀取。請檢查章節與加密狀態。每章上限 4 MB，全文 32 MB。', 'Cannot read this EPUB. Check its spine and DRM. Text limits are 4 MB per chapter and 32 MB in total.')); }
    } else {
      if (file.size > 8 * MB) throw Error(word('文字檔上限 8 MB。', 'Text files are limited to 8 MB.'));
      const raw = await file.text();
      const blocks = /^(?:html?|xhtml)$/.test(extension) ? markup(raw) : plainText(raw, /^(md|markdown)$/.test(extension));
      chapters = [{ blocks }];
    }
    if (chapters.some(c => c.blocks.length > 30000))
      throw Error(word('單章段落超過三萬，請分冊再開啟。','Over 30,000 paragraphs in one chapter. Split the file into sections.'));
    if (!chapters.some(c => c.blocks.length)) throw Error(word('找不到可閱讀的文字。', 'No readable text found.'));
    return { sha: o.fileSha, name: file.name, pages: chapters.length, at: async n => chapters[n - 1].blocks,
      titles: chapters.map(c => c.title), file: true };
  }
  const doc = o.doc();
  if (!doc) throw Error(word('請先開啟一份文件。','Open a document first.'));
  return { sha: doc.sha256, name: doc.name, pages: doc.pages, titles: [], outline: () => doc.outline?.(),
    lesson: doc.kind === 'lesson' ? { lesson:doc.id, edition:doc.set.kind } : {},
    at: async n => paragraphs(await (await doc.page(n)).text()) };
}

const defaults = { size: 20, leading: 1.9, spacing: 0, width: 34, tone: 'auto', font: 'book', focus: false, lang: 'auto', rate: 1 };
function preferences() {
  try {
    const { prefs, spots } = JSON.parse(localStorage.getItem(prefsKey) || '{}');
    const style = { ...defaults };
    for (const [k, min, max] of [['size',14,44],['leading',1.25,2.8],['spacing',0,.24],['width',16,58],['rate',.5,2]]) {
      if (Number.isFinite(prefs?.[k])) style[k] = Math.min(max,Math.max(min,prefs[k]));
    }
    if (prefs?.focus === true) style.focus = true;
    if (['ui','book'].includes(prefs?.font)) style.font = prefs.font;
    if (['auto','cream','night','white'].includes(prefs?.tone)) style.tone = prefs.tone;
    if (['auto','zh-TW','en-US','ja-JP','ko-KR','fr-FR','de-DE','es-ES'].includes(prefs?.lang)) style.lang = prefs.lang;
    return { prefs: style, spots: Array.isArray(spots) ? spots : [] };
  } catch { return { prefs: { ...defaults }, spots: [] }; }
}

function speechParts(text, lang) {
  const auto = s => /[가-힣]/.test(s) ? 'ko-KR' : /[\u3040-\u30ff]/.test(s) ? 'ja-JP' :
    /\p{Script=Han}/u.test(s) ? 'zh-TW' : 'en-US';
  const chunks = [];
  for (const sentence of text.match(/[^。！？!?\n.]+[。！？!?\n.]*|[。！？!?\n.]+/gu) || []) {
    const code = lang === 'auto' ? auto(sentence) : lang;
    // Keep utterances short enough for the OS voice to finish on long paragraphs.
    for (const s of sentence.match(/.{1,180}(?:\s|$)|.{1,180}/gu) || []) if (s.trim()) chunks.push({ text:s.trim(), code });
  }
  return chunks;
}

/** o.anchor uses 1-based page / spine item and a 0-based flowIndex within it.
 * No excerpts go to storage here. The parent saves explicit selections in its inbox. */
export async function mountFlow(root, o) {
  const word = (zh, en) => o.english ? en : zh;
  const shell = document.createElement('section');
  shell.className = 'flow-reader';
  root.replaceChildren(shell);
  const create = (parent, tag, content = '', cls = '') => {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    el.textContent = content;
    parent.append(el);
    return el;
  };
  const status = create(shell, 'div', word('讀取文字中…','Reading text…'), 'fr-status');
  status.setAttribute('role','status');
  let book;
  try { book = await bookOf(o, word); }
  catch (e) { status.textContent = e.message; return; }
  if (!root.contains(shell)) return;
  shell.setAttribute('aria-label',book.name);

  const { prefs, spots } = preferences();
  const last = !o.private && spots.find(s => s?.sha === book.sha);
  const start = o.anchor || last || { page: book.file ? 1 : o.page() };
  const synth = window.speechSynthesis;
  let page, index = 0, blocks = [], marked, quoted, cursor = 0, generation = 0, disposed = false;
  let speech, paused = false, parts = [], part = 0, raf = 0;
  const active = () => !disposed && root.contains(shell);
  function store() {
    try {
      const rest = preferences().spots.filter(s => o.private || s?.sha !== book.sha);
      if (book.sha && page && !o.private) rest.unshift({ sha:book.sha, page, flowIndex:index });
      localStorage.setItem(prefsKey, JSON.stringify({ prefs, spots:rest.slice(0, 120) }));
    } catch { status.textContent = word('無法儲存閱讀位置。','Could not save reading position.'); }
  }
  function button(bar, name, click, cls) {
    const b = create(bar,'button',name,cls);
    b.type = 'button'; b.onclick = click;
    return b;
  }
  function select(bar, name, values, current, change) {
    const s = create(bar, 'select');
    s.setAttribute('aria-label', name); s.title = name;
    for (const [value, label] of values) s.add(new Option(label, value));
    s.value = current;
    s.onchange = () => change(s.value);
    return s;
  }
  const nav = create(shell, 'div', '', 'fr-bar');
  const stepLabel = book.file ? word('章節', 'Chapter') : word('頁碼', 'Page');
  const previous = button(nav, '‹', () => go(page - 1));
  previous.setAttribute('aria-label',word('上一頁或上一章','Previous page or chapter'));
  const num = create(nav, 'input');
  num.type = 'number'; num.min = 1; num.max = book.pages;
  num.setAttribute('aria-label', stepLabel);
  num.onchange = () => go(clamp(num.value, 1, book.pages));
  num.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); num.blur(); } };
  create(nav, 'span', '/ ' + book.pages);
  const next = button(nav, '›', () => go(page + 1));
  next.setAttribute('aria-label',word('下一頁或下一章','Next page or chapter'));
  const toc = select(nav, word('章節目錄','Contents'), [], '', path => {
    if (!path) return;
    const [p, i] = path.split('/').map(Number);
    if (p === page) { stop(); locate(i); } else go(p, i);
  });
  toc.classList.add('fr-toc');
  const customize = button(nav, word('版面','Layout'), () => {
    settings.hidden = !settings.hidden;
    customize.setAttribute('aria-expanded', String(!settings.hidden));
  });
  customize.setAttribute('aria-expanded','false');
  const settings = create(shell, 'div', '', 'fr-options');
  settings.hidden = true;
  function range(key, name, min, max, step, unit) {
    const label = create(settings, 'label', name);
    const input = create(label, 'input');
    Object.assign(input, { type:'range', min, max, step, value:prefs[key] });
    input.setAttribute('aria-label', name);
    const value = create(label, 'output', input.value + unit);
    input.oninput = () => {
      value.textContent = input.value + unit;
      prefs[key] = +input.value; paint(); store();
    };
  }
  range('size',word('字級','Size'),14,44,1,'px');
  range('leading',word('行距','Line height'),1.25,2.8,.05,'');
  range('spacing',word('字距','Spacing'),0,.24,.02,'em');
  range('width',word('行寬','Width'),16,58,1,'em');
  function choice(key, name, options, bar = settings) {
    return select(bar,name,options,prefs[key],v => {
      prefs[key] = v; paint(); store();
      if (key === 'lang' || key === 'rate') stop();
    });
  }
  choice('font',word('字型','Font'), [['book',word('襯線','Serif')],['ui',word('無襯線','Sans serif')]]);
  choice('tone',word('紙色','Paper'), [['auto',word('跟隨系統','Default')],['cream',word('暖紙','Sepia')],['night',word('夜間','Night')],['white',word('白紙','White')]]);
  const focus = button(settings,word('行焦點','Focus line'), () => { prefs.focus = !prefs.focus; paint(); store(); });
  const screen = create(shell, 'div', '', 'fr-screen');
  screen.tabIndex = 0; screen.setAttribute('role','region');
  screen.setAttribute('aria-label',word('內文，按上下鍵切換閱讀位置','Reading text. Use Up and Down to move.'));
  const rule = create(screen,'div','','fr-ruler');
  rule.setAttribute('aria-hidden','true');
  const paper = create(screen, 'article');
  const controls = create(shell, 'div', '', 'fr-bar fr-actions');
  const read = word('朗讀','Read aloud'), pause = word('暫停','Pause'), resume = word('繼續','Resume');
  const play = button(controls, read, speak, 'pri');
  const end = button(controls, word('停止','Stop'), () => stop());
  choice('lang', word('朗讀語言','Speech language'), [
    ['auto',word('自動語言','Auto language')], ['zh-TW','繁中'], ['en-US','English'], ['ja-JP','日本語'], ['ko-KR','한국어'],
    ['fr-FR','Français'], ['de-DE','Deutsch'], ['es-ES','Español']
  ], controls);
  choice('rate', word('語速','Speed'), [.5,.75,1,1.25,1.5,1.75,2].map(rate => [rate,rate+'×']), controls);
  const save = button(controls,word('存到收件匣','Save excerpt'),async () => {
    const ref = source();
    if (!ref) return;
    if (ref.text.length > 16000) return o.toast(word('請選取一萬六千字以內的段落。','Select at most 16,000 characters.'));
    save.disabled = true;
    try { await o.save(ref); }
    catch (e) { o.toast(e.message); }
    finally { save.disabled = o.private || !blocks.length; }
  },'ln');
  if (o.private) save.title = word('請離開匿名模式再儲存。','Leave private mode to save excerpts.');
  const ask = button(controls,word('問這段','Ask about text'),() => {
    const ref = source();
    if (!ref) return;
    o.draft(word('請用白話解釋這段話，指出需要再核對的地方。','Explain this passage in plain language and flag anything to verify.') +
      '\n\n' + cut(ref.text, 1450), ref);
  });
  if(!o.private&&o.study)button(controls,word('查單字','Study text'),()=>{const ref=source();if(ref)o.study(ref);},'ln');
  if (!book.file) button(controls,word('回原頁','Original page'),() => o.jump({ ...book.lesson, sha:book.sha, name:book.name, page }));
  shell.append(status);
  const note = word('依文字層重排，圖表與公式請對照原頁。','Text view. Check figures and formulas on the original page.');
  const hint = book.file ? cut(book.name,48) + ' · ' + word('選取文字或點一下段落，再儲存或提問。','Select text or click a paragraph to save or ask.') : note;
  function paint() {
    shell.dataset.tone = prefs.tone;
    paper.style.fontFamily = prefs.font === 'ui' ? 'var(--ui)' : 'var(--book)';
    paper.style.fontSize = prefs.size + 'px';
    paper.style.lineHeight = String(prefs.leading);
    paper.style.letterSpacing = prefs.spacing + 'em';
    paper.style.maxWidth = prefs.width + 'em';
    focus.setAttribute('aria-pressed', String(!!prefs.focus));
    if (marked) locate(index);
  }
  function source() {
    if (!blocks[index]) return null;
    const i = quoted?.at ?? index;
    return { ...book.lesson, sha:book.sha, name:book.name, page, flow:true, flowIndex:i, text:quoted?.text || blocks[i].text };
  }
  function selectText() {
    const s = window.getSelection();
    if (!s || s.isCollapsed || !paper.contains(s.anchorNode) || !paper.contains(s.focusNode)) return;
    const start = s.getRangeAt(0).startContainer.parentElement?.closest('[data-par]');
    const text = s.toString().trim();
    if (!start || !text) return;
    stop(); choose(+start.dataset.par); store();
    quoted = { at:index, text };
    status.textContent = word('已選 ', 'Selected ') + text.length + word(' 字',' characters');
  }
  paper.addEventListener('pointerup', selectText);
  paper.addEventListener('keyup', selectText);
  paper.onclick = e => {
    if (!window.getSelection()?.isCollapsed) return;
    const item = e.target.closest('[data-par]');
    if (!item) return;
    stop(); choose(+item.dataset.par);
    cursor = Math.max(0, Math.floor((e.clientY - item.getBoundingClientRect().top) / parseFloat(getComputedStyle(item).lineHeight)));
    ruler(); store();
  };
  function ruler() {
    rule.hidden = !prefs.focus || !marked;
    if (rule.hidden) return;
    const h = parseFloat(getComputedStyle(marked).lineHeight);
    cursor = Math.min(cursor, Math.max(0, Math.round(marked.offsetHeight / h) - 1));
    rule.style.top = (paper.offsetTop + marked.offsetTop + cursor * h) + 'px';
    rule.style.height = h + 'px';
    rule.style.left = (paper.offsetLeft + marked.offsetLeft) + 'px';
    rule.style.width = marked.offsetWidth + 'px';
  }
  function choose(i) {
    quoted = null;
    if (i !== index) cursor = 0;
    index = i;
    marked?.removeAttribute('aria-current');
    marked = paper.children[i];
    marked?.setAttribute('aria-current','true');
    ruler();
  }
  function locate(i) {
    choose(clamp(i, 0, blocks.length - 1));
    if (!marked) return;
    screen.scrollTop = Math.max(0, paper.offsetTop + marked.offsetTop - 24);
  }
  screen.onkeydown = e => {
    if (e.shiftKey || e.ctrlKey || e.metaKey || !['ArrowUp','ArrowDown'].includes(e.key) || !marked) return;
    e.preventDefault(); stop();
    const delta = e.key === 'ArrowDown' ? 1 : -1;
    if (prefs.focus) {
      const height = parseFloat(getComputedStyle(marked).lineHeight);
      const count = Math.round(marked.offsetHeight / height);
      if (cursor + delta >= 0 && cursor + delta < count) { cursor += delta; ruler(); }
      else {
        choose(clamp(index + delta, 0, blocks.length - 1));
        if (delta < 0) { cursor = Number.MAX_SAFE_INTEGER; ruler(); }
      }
      rule.scrollIntoView({block:'nearest'});
    } else {
      choose(clamp(index + delta, 0, blocks.length - 1));
      marked.scrollIntoView({block:'nearest'});
    }
    store();
  };
  // Pick the first visible passage on scroll without disturbing a clicked selection.
  screen.onscroll = () => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => {
      if (!active() || !marked || speech || quoted || paused) return;
      const top = screen.scrollTop + 26 - paper.offsetTop;
      if (marked.offsetTop <= top && marked.offsetTop + marked.offsetHeight > screen.scrollTop - paper.offsetTop) return;
      if (marked.offsetTop > top && marked.offsetTop < screen.scrollTop + screen.clientHeight - paper.offsetTop) return;
      let left = 0, right = blocks.length - 1;
      while (left < right) {
        const mid = (left + right) >>> 1, p = paper.children[mid];
        if (p.offsetTop + p.offsetHeight < top) left = mid + 1;
        else right = mid;
      }
      choose(left); store();
    });
  };
  const resize = new ResizeObserver(ruler);
  resize.observe(paper);

  function contents() {
    toc.replaceChildren(new Option(word('章節目錄','Contents'), ''));
    for (const [n, title] of book.titles.entries()) if (title || book.file && book.pages > 1)
      toc.add(new Option((n + 1) + ' · ' + cut(title || word('章節', 'Chapter'), 72), (n + 1) + '/0'));
    for (const [i, b] of blocks.entries()) if (b.heading && (i || !book.titles[page - 1]))
      toc.add(new Option('  ' + cut(b.text, 72), page + '/' + i));
    toc.hidden = toc.length < 2;
    toc.value = book.titles[page - 1] || (book.file && book.pages > 1) ? page + '/0' : '';
  }
  function busy(wait) {
    previous.disabled = wait || page <= 1;
    next.disabled = wait || page >= book.pages;
    num.disabled = toc.disabled = wait;
    save.disabled = o.private || wait || !blocks.length;
    play.disabled = ask.disabled = wait || !blocks.length;
  }
  async function go(n, i = 0, autoplay = false) {
    const run = ++generation;
    stop();
    busy(true);
    status.textContent = word('讀取文字中…','Reading text…');
    let text;
    try { text = await book.at(n); }
    catch (e) {
      if (!active() || run !== generation) return;
      status.textContent = e.message || word('頁面讀取失敗。','Could not read this page.');
      num.value = page || n; busy(false); return;
    }
    if (!active() || run !== generation) return;
    page = n; num.value = page; blocks = text;
    cursor = 0; marked = quoted = null; rule.hidden = true;
    paper.replaceChildren(); screen.scrollTop = 0;
    const chunk = document.createDocumentFragment();
    for (const [at, item] of blocks.entries()) {
      const p = create(chunk, item.heading ? 'h3' : 'p', item.text);
      p.dataset.par = at; p.dir = 'auto';
    }
    paper.append(chunk); contents(); busy(false);
    if (!blocks.length) {
      status.textContent = '';
      create(paper,'p',book.file ? word('本章沒有可朗讀的文字。','This chapter has no readable text.') :
        word('此頁沒有可讀的文字層。請回原頁核對圖像或進行文字辨識。','This page has no readable text layer. Return to the original to check the image or run OCR.'),'fr-empty');
      if (!book.file) button(paper,word('查看原頁','View original'),() => o.jump({ ...book.lesson, sha:book.sha, name:book.name, page }),'ln');
      store(); return;
    }
    status.textContent = hint;
    locate(i); store();
    // On a source jump, highlight only a passage present verbatim in the saved
    // paragraph. An edited OCR excerpt still lands on its original paragraph.
    if (page === o.anchor?.page && index === o.anchor.flowIndex && o.anchor.text) {
      const at = blocks[index].text.indexOf(o.anchor.text);
      if (at >= 0) {
        const range = document.createRange();
        range.setStart(marked.firstChild, at);
        range.setEnd(marked.firstChild, at + o.anchor.text.length);
        range.surroundContents(document.createElement('mark'));
        marked.querySelector('mark').scrollIntoView({block:'nearest'});
      }
    }
    if (autoplay) speak();
  }

  // Only explicitly local voices are used. A paused utterance restarts at the
  // current short phrase, which also works on platforms without native resume.
  function stop(msg = hint) {
    const own = speech;
    speech = null; paused = false; part = 0; parts = [];
    if (own) synth.cancel();
    play.textContent = read; end.disabled = true;
    status.textContent = msg;
  }
  function speak() {
    if (speech) {
      speech = null; paused = true; synth.cancel();
      play.textContent = resume; status.textContent = word('已暫停','Paused'); return;
    }
    if (!synth || !window.SpeechSynthesisUtterance) return stop(word('此裝置沒有語音服務。','Speech is unavailable on this device.'));
    if (!paused) {
      const selected = quoted;
      if (selected) choose(selected.at);
      parts = speechParts(selected?.text || blocks[index].text, prefs.lang);
      part = 0;
      quoted = selected;
    }
    paused = false; play.textContent = pause; end.disabled = false;
    continueSpeech();
  }
  function continueSpeech() {
    if (!active()) return;
    while (part >= parts.length) {
      if (quoted) return stop(word('已讀完選取的文字。','Finished selection.'));
      if (index + 1 >= blocks.length) {
        if (page < book.pages) return go(page + 1, 0, true);
        return stop(word('已讀完。','Finished reading.'));
      }
      choose(index + 1); parts = speechParts(blocks[index].text, prefs.lang); part = 0;
    }
    const { text, code } = parts[part];
    const voices = synth.getVoices().filter(v => v.localService);
    const local = voices.find(v => v.lang.toLowerCase() === code.toLowerCase()) ||
      voices.find(v => v.lang.split(/[-_]/)[0].toLowerCase() === code.split('-')[0]);
    if (!local) return stop(word('找不到此語言的本機語音，請改選語言或安裝語音。','No local voice for this language. Choose another language or install a voice.'));
    const u = speech = new SpeechSynthesisUtterance(text);
    u.voice = local; u.lang = local.lang; u.rate = Number(prefs.rate);
    u.onend = () => { if (u === speech && active()) { speech = null; part++; continueSpeech(); } };
    u.onerror = () => { if (u === speech) stop(word('朗讀中斷，可從這段重試。','Speech stopped. Restart from this paragraph.')); };
    marked.scrollIntoView({ block:'nearest' });
    status.textContent = word('本機朗讀中 · ','Reading locally · ') + local.lang + ' · ' + (index+1) + ' / ' + blocks.length;
    store();
    try { synth.speak(u); }
    catch { stop(word('無法啟動本機朗讀。','Cannot start local read-aloud.')); }
  }

  function cleanup() {
    if (disposed) return;
    disposed = true; generation++;
    cancelAnimationFrame(raf);
    resize.disconnect();
    stop(); store();
    window.removeEventListener('pagehide', cleanup);
  }
  window.addEventListener('pagehide', cleanup);
  paint(); stop();
  synth?.getVoices();
  await go(clamp(start?.page, 1, book.pages), start?.flowIndex);
  if (book.outline && active()) Promise.resolve().then(book.outline).then(tree => {
    if (!active()) return;
    for (const item of tree || []) if (item?.page && !book.titles[item.page - 1]) book.titles[item.page - 1] = item.title;
    contents();
  }).catch(() => {});
  return cleanup;
}
