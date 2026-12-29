// Selections stay in the desktop library. Files for other people use an explicit, smaller schema.
const STORE = 'kgr.companion.v1';
const COURSE = 'kg-reader.course.v1', REPLY = 'kg-reader.reply.v1';
const id = () => crypto.randomUUID();
const escape = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
const check = condition => { if (!condition) throw new Error('invalid'); };
function str(s, limit, required = false) {
  check(typeof s === 'string' && s.length <= limit && (!required || s.trim()));
  return s;
}
function code(s) {
  check(typeof s === 'string' && /^[a-f0-9-]{36}$/.test(s));
  return s;
}
function photo(data = '') {
  check(typeof data === 'string' && data.length < 1500000 && (!data || /^data:image\/jpeg;base64,\/9j\/[a-zA-Z0-9+/]+={0,2}$/.test(data)));
  return data;
}
function unique(items) {
  check(new Set(items.map(x => x.id)).size === items.length);
  return items;
}
function readPart(s) {
  return {
    id: code(s.id), title: str(s.title, 180), body: str(s.body, 24000), citation: str(s.citation, 300),
    question: str(s.question, 2000), explanation: str(s.explanation, 5000), image: photo(s.image),
  };
}
export function readCourse(input) {
  check(input.type === COURSE && Array.isArray(input.parts) && input.parts.length > 0 && input.parts.length <= 60);
  return {
    type: COURSE, id: code(input.id), edition: code(input.edition), title: str(input.title, 180, true),
    author: str(input.author, 80), parts: unique(input.parts.map(readPart)),
  };
}
export function readReply(input) {
  check(input.type === REPLY && Array.isArray(input.notes) && input.notes.length > 0 && input.notes.length <= 60);
  return {
    type: REPLY, id: code(input.id), course: code(input.course), edition: code(input.edition),
    title: str(input.title, 180), alias: str(input.alias, 80), ...(input.resume?{resume:code(input.resume)}:{}),
    notes: unique(input.notes.map(n => ({
      id: code(n.id), heading: str(n.heading, 180), prompt: str(n.prompt, 2000), answer: str(n.answer, 4000), comment: str(n.comment, 4000), image: photo(n.image),
    }))),
  };
}
// Deliberately drop local locators, prompts, record IDs, replies and unselected captures.
export function shareCourse(course, selected) {
  const parts = course.parts.filter(p => selected.has(p.id));
  check(parts.length && parts.every(p => p.title.trim() || p.body.trim() || p.image || p.question.trim()));
  return readCourse({ ...course, parts });
}
function fresh() {
  return { id: id(), title: '', body: '', question: '', explanation: '', citation: '', image: '' };
}
function download(name, text, type) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([text], { type }));
  link.download = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_');
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

async function resize(file) {
  const bitmap = await createImageBitmap(file);
  try {
    const cv = document.createElement('canvas'), scale = Math.min(1, 1280 / Math.max(bitmap.width, bitmap.height));
    cv.width = Math.max(1, Math.round(bitmap.width * scale));
    cv.height = Math.max(1, Math.round(bitmap.height * scale));
    const g = cv.getContext('2d');
    g.fillStyle = 'white';
    g.fillRect(0, 0, cv.width, cv.height);
    g.drawImage(bitmap, 0, 0, cv.width, cv.height);
    return photo(cv.toDataURL('image/jpeg', .85));
  } finally { bitmap.close(); }
}
function localSource(s) {
  const source = { name: String(s.name || '').split(/[\\/]/).pop().slice(0, 220), page: Math.max(1, Math.trunc(s.page) || 1) };
  if (s.sha) source.sha = s.sha;
  if (s.id) source.id = s.id;
  for(const k of ['lesson','edition','exercise','deskMark','frame','linkedSha','linkedPage'])if(s[k]!=null)source[k]=s[k];
  if (s.flow) Object.assign(source, { flow: true, flowIndex: s.flowIndex });
  if (Array.isArray(s.rect)) source.rect = s.rect.slice(0, 4);
  if (s.time != null) source.time = s.time;
  return source;
}
const label = s => [s.name, s.page && 'p. ' + s.page, s.time != null && Number(s.time).toFixed(1) + ' s'].filter(Boolean).join(' · ');
const titleOf = (p, index) => p.title || p.body.slice(0, 45) || p.question.slice(0, 45) || p.citation || '#' + (index + 1);

export function mountCompanion(root, o) {
  const word = (zh, en) => o.english ? en : zh;
  const el = (tag, text, parent, cls = '') => {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    node.className = cls;
    parent.append(node);
    return node;
  };
  const button = (parent, name, action, cls = '') => {
    const b = el('button', name, parent, cls);
    b.type = 'button';
    b.onclick = async () => {
      b.disabled = true;
      try { await action(); }
      catch (err) {
        o.toast(err.message === 'invalid' ? word('請核對檔案格式、欄位長度與圖片大小。', 'Check the file format, field lengths and image size.') : err.message);
      } finally { b.disabled = false; }
    };
    return b;
  };
  const key = STORE;
  let books, stored;
  try {
    stored = localStorage.getItem(key);
    books = JSON.parse(stored ?? '[]');
    check(Array.isArray(books));
    unique(books);
    for (const book of books) {
      readCourse({ ...book, title: book.title?.trim() || 'Untitled' });
      check(Array.isArray(book.replies));
      unique(book.replies.map(readReply));
    }
  } catch {
    root.textContent = word('無法開啟本機教材庫，請先檢查儲存空間與備份。', 'Check the local library and its backup.');
    return;
  }
  let active = 0, index = 0, tab = 'edit', disposed = false, dirty = false;
  let pending, timer;
  const course = () => books[active], section = () => course().parts[index];
  const message = word('儲存空間不足。先匯出教材，或移除大圖。', 'Storage is full. Export your lesson or remove large images.');
  const app = el('div', '', root, 'ck-kit');
  const status = el('div', '', app, 'ck-status');
  status.setAttribute('role', 'status');
  const body = el('div', '', app);
  const viewport = root.closest('.rk-surface')?.parentElement || root;
  function commit() {
    clearTimeout(timer);
    if (!dirty) return true;
    try {
      if (localStorage.getItem(key) !== stored) {
        status.textContent = word('教材已在別處更新。請先下載本次編輯，再重新開啟。', 'Library changed in another window. Download your edits and reopen.');
        return false;
      }
      const next = JSON.stringify(books);
      localStorage.setItem(key, next);
      stored = next;
      dirty = false;
      status.textContent = word('已儲存在此瀏覽器', 'Saved in this browser');
      return true;
    } catch {
      status.textContent = message;
      return false;
    }
  }
  function change(revise = true) {
    if (revise) course().edition = id();
    dirty = true;
    status.textContent = word('儲存中…', 'Saving…');
    clearTimeout(timer);
    timer = setTimeout(commit, 250);
  }
  function add(book) {
    if (!commit()) return;
    const previous = { active, index, tab };
    books.unshift(book);
    active = index = 0;
    tab = 'edit';
    change(false);
    if (!commit()) {
      books.shift();
      ({ active, index, tab } = previous);
      dirty = false;
      return;
    }
    paint();
  }
  function newBook() {
    add({ type: COURSE, id: id(), edition: id(), title: word('我的教材', 'My lesson'), author: '', parts: [fresh()], replies: [] });
  }
  function field(host, obj, k, name, limit, rows = 0, onChange = () => change()) {
    const hint = el('label', name, host, 'ck-field');
    const input = el(rows ? 'textarea' : 'input', null, hint);
    if (rows) input.rows = rows;
    input.maxLength = limit;
    input.value = obj[k];
    input.oninput = () => { obj[k] = input.value; onChange(); };
    return input;
  }
  function picture(host, url, alt) {
    const img = el('img', '', host);
    img.alt = alt;
    img.src = photo(url);
  }
  function addPart(p) {
    const c = course();
    check(c.parts.length < 60);
    const was = section();
    if (c.parts.length === 1 && !was.title && !was.body && !was.question && !was.image && !was.explanation && !was.citation) c.parts[0] = p;
    else index = c.parts.push(p) - 1;
    change();
    commit();
    paint();
  }
  async function capture(s, image, fullPage) {
    if (!s) return;
    const target = course(), part = fresh();
    part.source = localSource(s);
    part.citation = label(part.source).slice(0, 300);
    part.question = String(s.question || '').slice(0, 2000);
    let excerpt = s.text || '';
    if (fullPage) {
      const current = o.doc();
      if (!current || current.sha256 !== s.sha) throw Error(word('請先開啟來源文件。', 'Open the source document first.'));
      const p = await current.page(s.page);
      const content = await p.text();
      excerpt = content.lines.map(line => line.s).join('\n');
      if (image) part.image = await resize((await p.picture()).blob);
    } else if (image && s.image) {
      check(/^data:image\/(png|jpeg|webp);base64,/.test(s.image) && s.image.length <= 6000000);
      part.image = await resize(dataBlob(s.image));
    }
    if (disposed || target !== course()) return;
    if (excerpt.length > 24000) throw Error(word('這段太長，請分段加入。', 'Select shorter passages.'));
    if (!excerpt.trim() && !part.image && !part.question) throw Error(word('這裡沒有文字，請勾選附圖或選取一段文字。', 'No text here. Include an image or select a passage.'));
    part.body = excerpt;
    part.title = (excerpt.split(/\r?\n/).find(line => line.trim()) || part.question || part.citation).slice(0, 65);
    addPart(part);
  }
  function sources(host) {
    const bar = el('div', '', host, 'ck-row');
    const src = o.source(), doc = o.doc();
    const list = o.inbox();
    const selection = el('select', '', bar, 'pick');
    selection.setAttribute('aria-label', word('教材來源', 'Source'));
    const available = [];
    function choice(name, source, fullPage = false) {
      const entry = el('option', name, selection);
      entry.value = available.length;
      available.push({ source, fullPage });
    }
    if (src && (src.text || src.question || src.image)) choice(word('目前選取', 'Current selection'), src);
    if (doc && doc.sha256) choice(word('目前整頁', 'Current page') + ' · ' + o.page(), { sha: doc.sha256, name: doc.name, page: o.page() }, true);
    for (const item of list) choice((item.question || item.text || item.name || '').slice(0, 40) + ' · ' + label(item), item);
    if (!available.length) {
      bar.textContent = word('開啟文件或將摘錄存到收件匣，就能在這裡加入來源。', 'Open a document or save an excerpt to attach a source.');
      return;
    }
    const imageLabel = el('label', '', bar), img = el('input', '', imageLabel);
    img.type = 'checkbox';
    imageLabel.append(word('附原圖', 'Include image'));
    function availableImage() {
      const entry = available[selection.selectedIndex];
      img.disabled = !entry.fullPage && !entry.source.image;
      if (img.disabled) img.checked = false;
    }
    selection.onchange = availableImage;
    availableImage();
    button(bar, word('從來源新增', 'Add excerpt'), () => {
      const entry = available[selection.selectedIndex];
      return capture(entry.source, img.checked, entry.fullPage);
    }, 'ln');
  }
  function editor() {
    const c = course(), p = section();
    const info = el('div', '', body, 'ck-pair');
    field(info, c, 'title', word('教材名稱', 'Course title'), 180);
    field(info, c, 'author', word('作者或班級（選填）', 'Author or class (optional)'), 80);
    sources(body);
    const split = el('div', '', body, 'ck-split');
    const rail = el('div', '', split, 'ck-rail');
    const parts = c.parts.map((s, i) => {
      const b = button(rail, titleOf(s, i), () => { index = i; paint(); });
      b.setAttribute('aria-current', String(i === index));
      return b;
    });
    button(rail, word('＋ 空白小節', '+ Blank section'), () => addPart(fresh()), 'ln').disabled = c.parts.length === 60;
    const page = el('div', '', split);
    const row = el('div', '', page, 'ck-row');
    el('strong', (index + 1) + ' / ' + c.parts.length, row);
    for (const [delta, name] of [[-1, word('上移', 'Move up')], [1, word('下移', 'Move down')]]) {
      button(row, name, () => {
        c.parts.splice(index, 1);
        index += delta;
        c.parts.splice(index, 0, p);
        change();
        paint();
      }).disabled = !c.parts[index + delta];
    }
    button(row, word('刪除此節', 'Delete section'), () => {
      if (!confirm(word('刪除這節教材？', 'Delete this section?'))) return;
      c.parts.splice(index, 1);
      if (!c.parts.length) c.parts.push(fresh());
      index = Math.min(index, c.parts.length - 1);
      change();
      paint();
    });
    field(page, p, 'title', word('小節標題', 'Section title'), 180, 0, () => { parts[index].textContent = titleOf(p, index); change(); });
    field(page, p, 'body', word('閱讀內容', 'Reading'), 24000, 6);
    field(page, p, 'citation', word('公開來源說明', 'Shared citation'), 300);
    if (p.source) button(page, word('回到原文', 'Open source'), () => o.jump(p.source), 'ln');
    if (p.image) {
      picture(page, p.image, p.citation);
      button(page, word('移除附圖', 'Remove image'), () => { p.image = ''; change(); paint(); });
    }
    field(page, p, 'question', word('自測題目', 'Question'), 2000, 2);
    field(page, p, 'explanation', word('作答後的講解', 'Explanation after answering'), 5000, 3);
    const actions = el('div', '', page, 'ck-row');
    button(actions, word('儲存', 'Save'), commit, 'pri');
    const ask = button(actions, word('帶入提問', 'Draft a question'), () => o.draft(p.question || p.title || '',{...p.source,text:p.body||p.title||p.question}), 'ln');
    const refresh = () => { ask.disabled = !(p.body.trim() || p.question.trim()); };
    page.oninput = refresh;
    refresh();
    button(actions, word('預覽與分享', 'Preview & share'), () => { tab = 'share'; paint(); });
  }

  // A static catalogue can travel by USB or be served as plain files. Never upload on export.
  function catalogue() {
    const section=el('section','',body,'ck-catalog');
    el('h2',word('共讀書展','Shared reading shelf'),section);
    el('p',word('勾選要放上書架的完整教材。僅匯出小節、已寫入的來源文字、圖片、問題與講解。請確認授權。讀者可離線閱讀、交回作答或下載可編輯的教材。','Select full courses. This exports their sections, citations, pictures, questions and explanations. Check rights first. Readers can use the lessons offline, return answers or download editable copies.'),section,'ck-help');
    const picked=new Set();
    for(const c of books){
      const row=el('label','',section,'ck-row'),box=el('input','',row);box.type='checkbox';
      const count=c.parts.length;
      row.append(c.title+' · '+count+' '+word('節','sections'));
      box.onchange=()=>{if(box.checked)picked.add(c.id);else picked.delete(c.id);generate.disabled=!picked.size;};
      const preview=el('details','',section);
      el('summary',word('預覽收錄內容','Preview included content'),preview);
      for(const p of c.parts){
        el('strong',p.title,preview);
        for(const k of ['citation','body','question','explanation'])if(p[k])el('p',p[k],preview);
        if(p.image)picture(preview,p.image,p.citation);
      }
    }
    const generate=button(section,word('下載書展 ZIP','Download shelf ZIP'),async()=>{
      if(!picked.size)return;
      const {zipSync,strToU8}=await import('/vendor/fflate/browser.js');
      const payload={},entries=[];
      for(const c of books.filter(c=>picked.has(c.id))){
        const item=shareCourse(c,new Set(c.parts.map(p=>p.id))),slug='course-'+(entries.length+1);
        payload[slug+'.html']=strToU8(pocketHTML(item,o.english));
        payload[slug+'.json']=strToU8(JSON.stringify(item));
        entries.push('<article><a href="'+slug+'.html">'+escape(item.title)+'</a><p>'+escape(item.author)+' · '+item.parts.length+' '+word('節','sections')+'</p><p>'+escape(titleOf(item.parts[0],0).slice(0,120))+'</p><a download href="'+slug+'.json">'+word('匯入 Reader 的教材檔','Editable lesson JSON')+'</a></article>');
      }
      const name=word('共讀書展','Reading shelf');
      payload['index.html']=strToU8('<!doctype html><html lang="'+(o.english?'en':'zh-Hant')+'"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+name+'</title><style>body{margin:4vh auto;max-width:50em;padding:0 6vw;color:#1e3045;font:18px/1.6 system-ui;background:#f9f8f3}h1{font:2.2em Georgia,serif}article{padding:1.3em 0;border-top:1px solid #cdd5d3}a{color:#145349;overflow-wrap:anywhere}article>a:first-child{font-size:1.3em;font-weight:600}p{margin:.25em 0}article>a:last-child{font-size:.85em}</style><main><h1>'+name+'</h1><p>'+word('選一份開始閱讀。作答及手寫內容保存在你的裝置，需要分享時再交回檔案。','Choose a lesson. Responses and sketches stay on your device until you share a response file.')+'</p>'+entries.join('')+'</main></html>');
      download('Reading-shelf.zip',zipSync(payload,{level:3}),'application/zip');
    },'pri');
    generate.disabled=true;
  }
  function sendPages() {
    const d=o.doc(), tools=el('div','',body,'ck-row');
    if(!d)return;
    el('p',word('從目前頁開始，輸出指定範圍供離線聽讀、拍照與手寫。原檔仍留在電腦。','Select pages to read, listen to and annotate offline. Your original stays here.'),body,'ck-help');
    const field=(name,n)=>{
      const l=el('label',name,tools),a=el('input','',l);a.type='number';a.step='1';a.min='1';a.max=d.pages;a.value=n;a.style.width='6em';return a;
    };
    const first=field(word('從頁碼','Start'),o.page()),last=field(word('到頁碼','End'),Math.min(d.pages,o.page()+4));
    const l=el('label',word('保留頁面圖片','Include page images'),tools),pic=el('input','',l);pic.type='checkbox';
    button(tools,word('建立手機閱讀包','Create mobile reading pack'),async()=>{
      const a=Number(first.value),z=Number(last.value);
      if(!Number.isInteger(a)||!Number.isInteger(z)||a<1||z>d.pages||a>z||z-a>=60)throw Error(word('一次選 1 到 60 頁。','Select from 1 to 60 pages.'));
      const parts=[];
      for(let i=a;i<=z;i++){
        if(disposed||o.doc()?.sha256!==d.sha256)return;
        status.textContent=i+' / '+z;
        const p=await d.page(i),t=await p.text(),part=fresh();
        part.title='p. '+i;part.source=localSource({name:d.name,page:i,sha:d.sha256});
        part.citation=label(part.source).slice(0,300);
        part.body=t.lines.map(l=>l.s).join('\n');
        if(pic.checked||!part.body.trim())part.image=await resize((await p.picture()).blob);
        if(part.body.length>24000)throw Error(word('單頁超過 24000 字，請分段加入。','Split pages longer than 24,000 characters.'));
        parts.push(part);
      }
      const bundle={type:COURSE,id:id(),edition:id(),title:d.name.slice(0,150)+' · '+a+'–'+z,author:'',parts,replies:[]};
      if(JSON.stringify(bundle).length>3900000)throw Error(word('請減少頁數，或取消附圖。','Choose fewer pages or remove images.'));
      add(bundle);if(course()===bundle){tab='share';paint();}
    },'pri');
  }
  function sharing() {
    const c = course(), selected = new Set(c.parts.filter(p => p.body.trim() || p.image || p.question.trim() || p.title.trim()).map(p => p.id));
    const row = el('div', '', body, 'ck-row');
    const count = el('strong', '', row);
    const pack = () => {
      const copy = shareCourse(c, selected);
      if (JSON.stringify(copy).length > 4000000) throw Error(word('這個閱讀包太大，請減少勾選小節或附圖。', 'Choose fewer sections or images for this package.'));
      return copy;
    };
    button(row, word('下載手機版 HTML', 'Download mobile HTML'), () => {
      const copy = pack();
      download(copy.title + '.html', pocketHTML(copy, o.english), 'text/html;charset=utf-8');
    }, 'pri');
    button(row, word('分享教材 JSON', 'Share course JSON'), () => {
      const copy = pack();
      download(copy.title + '.course.json', JSON.stringify(copy), 'application/json');
    }, 'ln');
    el('p', word('只匯出勾選的小節，含下方顯示的來源、圖片及講解。請確認可分享。將 HTML 存到裝置後用瀏覽器開啟。學員用「交回」匯出回答檔，在這裡匯入即可。', 'Only checked sections, including visible citations, images and explanations, are exported. Check sharing rights. Open the HTML in a browser on the device. Use “Return” there, then import the response here.'), body, 'ck-help');
    const summary = () => {
      count.textContent = c.title + ' · ' + selected.size + ' / ' + c.parts.length;
      row.querySelectorAll('button').forEach(b => b.disabled = !selected.size || !c.title.trim());
    };
    summary();
    const line = el('div', '', body, 'ck-preview');
    if (c.author) el('p', c.author, line);
    for (const [i, p] of c.parts.entries()) {
      const view = el('article', '', line), lab = el('label', '', view), toggle = el('input', '', lab);
      toggle.type = 'checkbox';
      toggle.checked = selected.has(p.id);
      lab.append(titleOf(p, i));
      toggle.onchange = () => {
        if (toggle.checked) selected.add(p.id);
        else selected.delete(p.id);
        view.classList.toggle('ck-skip', !toggle.checked);
        summary();
      };
      if (p.citation) el('small', p.citation, view);
      if (p.image) picture(view, p.image, p.citation);
      for (const k of ['body', 'question', 'explanation']) if (p[k]) el(k === 'question' ? 'strong' : 'p', p[k], view);
    }
  }
  function replies() {
    const c = course();
    if (!c.replies.length) el('p', word('匯入學員交回的 JSON 後，可在這裡查看作答、手寫和課堂照片。', 'Import a response JSON to read answers, handwriting and photos.'), body, 'ck-help');
    for (const r of c.replies) {
      const card = el('article', '', body, 'ck-report');
      const line = el('div', '', card, 'ck-row');
      el('strong', r.alias || word('未署名', 'Unnamed'), line);
      if (r.edition !== c.edition) el('small', word('不同教材版本', 'Different edition'), line);
      button(line, word('移除回傳', 'Delete response'), () => {
        if (!confirm(word('移除這次共讀回傳？', 'Remove this response?'))) return;
        c.replies = c.replies.filter(item => item !== r);
        change(false);
        paint();
      });
      const resume=c.parts.find(p=>p.id===r.resume);
      if(resume?.source&&r.edition===c.edition)button(line,word('從手機讀到的位置繼續','Resume from phone'),()=>o.jump(resume.source),'pri');
      r.notes.forEach(n => {
        const p = c.parts.find(s => s.id === n.id);
        el('h3', n.heading, card);
        if (n.prompt) el('blockquote', n.prompt, card);
        if (n.answer) el('p', word('回答　', 'Answer · ') + n.answer, card);
        if (n.comment) el('p', word('旁註　', 'Note · ') + n.comment, card);
        if (n.image) picture(card, n.image, n.heading);
        const actions = el('div', '', card, 'ck-row');
        if (p?.source && r.edition === c.edition) {
          button(actions, word('回到來源', 'Open source'), () => o.jump(p.source));
          if(p.source.frame&&p.source.linkedSha&&p.source.linkedPage&&o.linked)
            button(actions,word('回重建頁','Linked page')+' · '+p.source.linkedPage,()=>o.linked(p.source));
          if(p.source.exercise&&n.answer&&n.prompt===p.question)
            button(actions,word('回原題檢視作答','Review at question'),()=>o.jump({...p.source,question:p.question,text:n.answer}),'pri');
        }
        button(actions, word('存到收件匣', 'Save to inbox'), async () => {
          const text = [r.title, n.heading, n.answer, n.comment].filter(Boolean).join('\n');
          const origin = !n.image && p?.source && r.edition === c.edition ? p.source : { name: n.heading || r.title, page: 1 };
          await o.save({ ...origin, text, question: n.prompt, ...(n.image && { image: n.image }) });
        }, 'ln');
      });
    }
  }
  function inspect() {
    const data = pending, isBook = data.type === COURSE;
    const c = books.find(x => x.id === (isBook ? data.id : data.course));
    el('h2', data.title, body);
    el('p', isBook ? data.author : data.alias, body);
    for (const part of isBook ? data.parts : data.notes) {
      const item = el('article', '', body, 'ck-report');
      el('strong', isBook ? part.title : part.heading, item);
      for (const k of isBook ? ['citation', 'body', 'question', 'explanation'] : ['prompt', 'answer', 'comment']) if (part[k]) el('p', part[k], item);
      if (part.image) picture(item, part.image, word('附圖', 'Image'));
    }
    const actions = el('div', '', body, 'ck-row');
    if (isBook) {
      button(actions, c ? word('保留兩份', 'Add as a copy') : word('加入本機教材庫', 'Add to library'), () => {
        // Imported IDs never replace a local lesson or its replies.
        pending = null;
        add({ ...data, id: c ? id() : data.id, replies: [] });
      }, 'pri');
    } else if (!c) el('p', word('找不到當時的教材。請先匯入老師分享的教材 JSON。', 'Import the matching course JSON first.'), actions);
    else if (c.replies.some(r => r.id === data.id)) el('p', word('這筆回傳已在教材庫。', 'This response was already imported.'), actions);
    else {
      if (c.edition !== data.edition) el('p', word('原教材已改版，回傳會保留作答時的題目。', 'This edition has changed. The original question is preserved.'), actions);
      button(actions, word('收下回傳', 'Import response'), () => {
        if (!commit()) return;
        c.replies.unshift(data);
        change(false);
        if (!commit()) { c.replies.shift(); dirty = false; return; }
        active = books.indexOf(c);
        index = 0;
        tab = 'replies';
        pending = null;
        paint();
      }, 'pri');
    }
    button(actions, word('取消', 'Cancel'), () => { pending = null; paint(); }, 'ln');
  }
  function paint() {
    commit();
    body.replaceChildren();
    viewport.scrollTop = 0;
    if (pending) return inspect();
    const toolbar = el('div', '', body, 'ck-row ck-head');
    if (course()) {
      const picker = el('select', '', toolbar, 'pick');
      picker.setAttribute('aria-label', word('本機教材庫', 'Local course library'));
      books.forEach(c => el('option', c.title || word('未命名', 'Untitled'), picker));
      picker.selectedIndex = active;
      picker.onchange = () => { active = picker.selectedIndex; index = 0; tab = 'edit'; paint(); };
    }
    button(toolbar, word('新增教材', 'New lesson'), newBook, course() ? 'ln' : 'pri');
    button(toolbar, word('建立手機擷取本', 'New mobile notebook'), () => {
      const page = { ...fresh(), title: word('閱讀現場', 'On the page'), body: word('在下方加入照片或手寫，寫下問題。可在桌面版的共讀回傳將每筆記錄存到收件匣。', 'Add a photo, a sketch or your question. Import the response on your desktop to save it in your inbox.') };
      add({ type: COURSE, id: id(), edition: id(), title: word('手機擷取本', 'Mobile notebook'), author: '', parts: Array.from({ length: 8 }, (_, i) => ({ ...page, id: id(), title: page.title + ' ' + (i + 1) })), replies: [] });
      tab = 'share';
      paint();
    }, 'ln');
    if(o.doc())button(toolbar,word('文件帶著走','Take pages with you'),()=>{tab='mobile';paint();},'ln');
    if(books.length)button(toolbar,word('共讀書展','Shared reading shelf'),()=>{tab='catalogue';paint();},'ln');
    const file = el('input', '', toolbar);
    file.hidden = true;
    file.type = 'file';
    file.accept = '.json,application/json';
    button(toolbar, word('匯入教材或回答', 'Import lesson or reply'), () => file.click(), 'ln');
    file.onchange = async () => {
      const item = file.files[0];
      if (!item) return;
      file.value = '';
      try {
        check(item.size < 12000000);
        const data = JSON.parse(await item.text());
        if (disposed) return;
        pending = data.type === REPLY ? readReply(data) : readCourse(data);
        paint();
      } catch { o.toast(word('無法讀取這份教材或回傳檔。請選 KG Reader 的 JSON 檔（小於 12 MB）。', 'Choose a valid KG Reader JSON file under 12 MB.')); }
    };
    if(tab==='mobile'||tab==='catalogue'){
      button(toolbar,word('回教材庫','Back to courses'),()=>{tab='edit';paint();},'ln');
      return tab==='mobile'?sendPages():catalogue();
    }
    if (!course()) {
      el('p', word('把選取的段落、收件匣或書頁編成教材。下載後可在手機離線閱讀、聽讀、寫答案和畫筆記。', 'Create a lesson from passages, inbox items or pages. Read, listen, answer and draw offline on a phone.'), body, 'ck-help');
      return;
    }
    button(toolbar, word('移除教材', 'Delete course'), () => {
      if (!confirm(word('移除這份教材與收到的作答？', 'Delete the course and its responses?'))) return;
      books.splice(active, 1);
      active = index = 0;
      tab = 'edit';
      change(false);
      paint();
    });
    const nav = el('div', '', body, 'ck-row ck-nav');
    for (const [k, name] of [['edit', word('編輯', 'Edit')], ['share', word('預覽與分享', 'Preview & share')], ['replies', word('共讀回傳', 'Responses') + ' · ' + course().replies.length]]) {
      const b = button(nav, name, () => { tab = k; paint(); });
      b.setAttribute('aria-pressed', String(tab === k));
    }
    if (tab === 'edit') editor();
    if (tab === 'share') sharing();
    if (tab === 'replies') replies();
  }
  if(o.practice){
    const s=o.practice;
    add({type:COURSE,id:id(),edition:id(),title:s.name.slice(0,180),author:'',replies:[],
      parts:[{...fresh(),source:localSource(s),question:s.question,citation:label(s).slice(0,300)}]});
    tab='share';
  }
  paint();
  addEventListener('pagehide', commit);
  return () => {
    disposed = true;
    removeEventListener('pagehide', commit);
    if (!commit()) o.toast(status.textContent);
    app.remove();
  };
}

function dataBlob(data) {
  return new Blob([Uint8Array.from(atob(data.split(',')[1]), ch => ch.charCodeAt(0))], { type: data.split(';')[0].slice(5) });
}

// A tiny standalone reader. All imported text below is inserted as text, never markup.
function mobile(course, english, replyType) {
  const word = (zh, en) => english ? en : zh;
  const $ = key => document.getElementById(key);
  const create = (tag, label, parent) => {
    const el = document.createElement(tag);
    el.textContent = label;
    parent.append(el);
    return el;
  };
  const newId = () => crypto.randomUUID();
  const store = 'kg-reader.pocket.' + course.id + '.' + course.edition + '.' + course.parts.map(p => p.id).join('.');
  const notes = {};
  let current = 0, alias = '', voice, drawing = false, pending = false;
  let font = 20;
  const prompt = $('msg');
  const buttons = (key, label, handler) => {
    const b = $(key);
    b.textContent = label;
    b.onclick = handler;
    return b;
  };
  function load() {
    try {
      const saved = JSON.parse(localStorage.getItem(store) || 'null');
      if (!saved) return;
      current = Math.min(course.parts.length - 1, Math.max(0, Number(saved.current) | 0));
      font = Math.min(34, Math.max(16, Number(saved.font) || 20));
      alias = String(saved.alias || '').slice(0, 80);
      for (const p of course.parts) {
        const entry = saved.notes[p.id];
        if (!entry) continue;
        notes[p.id] = { answer: String(entry.answer || '').slice(0, 4000), comment: String(entry.comment || '').slice(0, 4000),
          seen: !!entry.seen, checked: !!entry.checked, image: /^data:image\/jpeg;base64,\/9j\//.test(entry.image) ? entry.image : '' };
      }
    } catch { prompt.textContent = word('瀏覽器無法續讀。離開前請交回檔案。', 'Storage unavailable. Download your reply before leaving.'); }
  }
  function save() {
    try {
      localStorage.setItem(store, JSON.stringify({ current, alias, font, notes }));
      prompt.textContent = word('進度保存在此瀏覽器。換裝置前請交回檔案。', 'Progress saved in this browser. Download your reply before switching devices.');
    } catch {
      prompt.textContent = word('瀏覽器無法儲存。離開前請交回檔案。', 'Could not save. Download your reply before leaving.');
    }
  }
  function note() {
    return notes[course.parts[current].id] ??= { answer: '', comment: '', seen: false, image: '', checked: false };
  }
  function stop() {
    if (voice) window.speechSynthesis.cancel();
    voice = null;
    $('talk').textContent = word('朗讀', 'Listen');
  }
  function listen() {
    if (voice) return stop();
    const engine = window.speechSynthesis, local = engine?.getVoices().filter(v => v.localService);
    const v = local?.find(v => v.lang.startsWith(english ? 'en' : 'zh')) || local?.[0];
    if (!v) {
      prompt.textContent = word('找不到裝置上的離線語音。', 'No offline voice available on this device.');
      return;
    }
    const p = course.parts[current];
    const speech = new SpeechSynthesisUtterance([p.title, p.body, p.question].join('\n'));
    speech.voice = v;
    speech.lang = v.lang;
    speech.onend = speech.onerror = () => { if (voice === speech) stop(); };
    voice = speech;
    $('talk').textContent = word('停止', 'Stop');
    engine.speak(speech);
  }
  function render() {
    stop();
    const p = course.parts[current], n = note();
    document.documentElement.style.setProperty('--read', font + 'px');
    $('chapter').value = current;
    $('progress').value = current + 1;
    $('part').textContent = p.title;
    $('reading').textContent = p.body;
    $('citation').textContent = p.citation;
    $('ask').textContent = p.question;
    $('answer').value = n.answer;
    $('answerBox').hidden = !p.question && !p.explanation;
    $('answer').hidden = !p.question;
    $('photo').hidden = !p.image;
    if (p.image) $('photo').src = p.image;
    else $('photo').removeAttribute('src');
    $('reveal').disabled = !!p.question && !n.answer.trim();
    $('reveal').hidden = !p.explanation;
    $('why').textContent = p.explanation;
    $('why').hidden = !n.checked || !p.explanation;
    $('comment').value = n.comment;
    $('prev').disabled = current === 0;
    $('next').disabled = current === course.parts.length - 1;
    $('reset').disabled = !n.image;
    $('done').textContent = word('已讀', 'Read') + ' ' + Object.values(notes).filter(x => x.seen).length + ' / ' + course.parts.length;
    $('mark').textContent = n.seen ? word('再複習', 'Review again') : word('標為已讀', 'Mark as read');
    $('drawing').checked = false;
    cv.classList.remove('active');
    $('pad').hidden = !n.image;
    if (n.image) restore(n.image);
  }
  function move(i) {
    if (pending || drawing) return;
    if (i < 0 || i >= course.parts.length) return;
    current = i;
    render();
    window.scrollTo(0, 0);
    save();
  }
  async function restore(url) {
    const part = current;
    const img = new Image();
    img.src = url;
    try { await img.decode(); } catch { prompt.textContent = word('手寫圖無法顯示。', 'Sketch failed to load.'); return; }
    if (current !== part || note().image !== url) return;
    const cv = $('canvas');
    cv.width = img.naturalWidth;
    cv.height = img.naturalHeight;
    cv.getContext('2d').drawImage(img, 0, 0);
  }
  function blank() {
    const cv = $('canvas');
    cv.width = 1080;
    cv.height = 560;
    const g = cv.getContext('2d');
    g.fillStyle = 'white';
    g.fillRect(0, 0, cv.width, cv.height);
  }
  function retain() {
    const n = note();
    n.image = cv.toDataURL('image/jpeg', .82);
    if (n.image.length >= 1500000) n.image = cv.toDataURL('image/jpeg', .62);
    $('reset').disabled = false;
    save();
  }
  const cv = $('canvas');
  let from;
  cv.onpointerdown = e => {
    if (!e.isPrimary || !e.buttons || pending) return;
    cv.setPointerCapture(e.pointerId);
    from = point(e);
    drawing = true;
  };
  function point(e) {
    const r = cv.getBoundingClientRect();
    return { x: (e.clientX - r.left) * cv.width / r.width, y: (e.clientY - r.top) * cv.height / r.height };
  }
  cv.onpointermove = e => {
    if (!drawing || !e.isPrimary || pending) return;
    const g = cv.getContext('2d'), to = point(e);
    g.lineWidth = Math.max(2, cv.width / 260);
    g.lineCap = 'round';
    g.strokeStyle = '#cb3219';
    g.beginPath();
    g.moveTo(from.x, from.y);
    g.lineTo(to.x, to.y);
    g.stroke();
    from = to;
  };
  cv.onpointerup = cv.onpointercancel = cv.onlostpointercapture = () => {
    if (!drawing) return;
    drawing = false;
    $('drawing').checked = true;
    retain();
  };

  $('caption').textContent = course.author;
  $('heading').textContent = course.title;
  $('progress').max = course.parts.length;
  $('chapter').setAttribute('aria-label', word('章節', 'Section'));
  course.parts.forEach((p, i) => {
    const option = create('option', (i + 1) + ' · ' + (p.title || p.citation || p.question || p.body).slice(0, 75), $('chapter'));
    option.value = i;
  });
  $('chapter').onchange = e => move(Number(e.target.value));
  buttons('prev', word('上一節', 'Previous'), () => move(current - 1));
  buttons('next', word('下一節', 'Next'), () => move(current + 1));
  buttons('talk', word('朗讀', 'Listen'), listen);
  for (const [k, step] of [['smaller', -2], ['bigger', 2]]) {
    $(k).onclick = () => {
      font = Math.max(16, Math.min(34, font + step));
      document.documentElement.style.setProperty('--read', font + 'px');
      save();
    };
  }
  $('answer').oninput = e => {
    note().answer = e.target.value;
    $('reveal').disabled = !!course.parts[current].question && !note().answer.trim();
    note().checked = false;
    $('why').hidden = true;
    save();
  };
  $('comment').oninput = e => { note().comment = e.target.value; save(); };
  $('alias').oninput = e => { alias = e.target.value; save(); };
  buttons('reveal', word('核對講解', 'Check explanation'), () => { note().checked = !note().checked; $('why').hidden = !note().checked; save(); });
  buttons('mark', word('標為已讀', 'Mark as read'), () => { note().seen = !note().seen; render(); save(); });
  buttons('take', word('拍照', 'Camera'), () => $('camera').click());
  buttons('pick', word('選圖', 'Choose image'), () => $('files').click());
  $('camera').onchange = $('files').onchange = async e => {
    const file = e.target.files[0];
    if (!file || pending) return;
    e.target.value = '';
    if (file.size > 25000000 || !/^image\/(jpeg|png|webp)$/.test(file.type)) {
      prompt.textContent = word('請用 25 MB 內的 JPEG、PNG 或 WebP。', 'Choose a JPEG, PNG or WebP under 25 MB.');
      return;
    }
    if (note().image && !confirm(word('用照片取代這節的手稿？', 'Replace this sketch with a photo?'))) return;
    pending = true;
    $('chapter').disabled = $('mark').disabled = $('send').disabled = $('take').disabled = $('pick').disabled = $('drawing').disabled = $('reset').disabled = true;
    try {
      const img = await createImageBitmap(file);
      try {
        const scale = Math.min(1, 1280 / Math.max(img.width, img.height));
        cv.width = Math.max(1, Math.round(img.width * scale));
        cv.height = Math.max(1, Math.round(img.height * scale));
        const g = cv.getContext('2d');
        g.fillStyle = '#fff';
        g.fillRect(0, 0, cv.width, cv.height);
        g.drawImage(img, 0, 0, cv.width, cv.height);
        retain();
        $('pad').hidden = false;
      } finally { img.close(); }
    } catch { prompt.textContent = word('圖片讀取失敗，請改用 JPEG。', 'Image failed to load. Try JPEG.'); }
    finally {
      pending = false;
      $('chapter').disabled = $('mark').disabled = $('send').disabled = $('take').disabled = $('pick').disabled = $('drawing').disabled = false;
      $('reset').disabled = !note().image;
    }
  };
  buttons('reset', word('移除手稿', 'Remove sketch'), () => {
    if (!confirm(word('刪除本節的手寫與照片？', 'Delete the photo and drawing for this section?'))) return;
    note().image = '';
    $('drawing').checked = false;
    cv.classList.remove('active');
    $('pad').hidden = $('reset').disabled = true;
    save();
  });
  $('drawing').onchange = () => {
    const active = $('drawing').checked;
    if (active && !note().image) blank();
    $('pad').hidden = !active && !note().image;
    cv.classList.toggle('active', active);
  };
  buttons('send', word('交回 JSON', 'Return JSON'), () => {
    if (pending) return;
    const results = course.parts.flatMap(p => {
      const n = notes[p.id];
      if (!n || !(n.answer.trim() || n.comment.trim() || n.image)) return [];
      return [{ id: p.id, heading: p.title, prompt: p.question, answer: n.answer, comment: n.comment, image: n.image }];
    });
    if (!results.length && course.parts[current]) {
      const p=course.parts[current];
      results.push({id:p.id,heading:p.title,prompt:p.question,answer:'',comment:word('讀到這裡','Reading position'),image:''});
    }
    if (!results.length) {
      prompt.textContent = word('先寫下回答、旁註或加入一張圖。', 'Add an answer, a note or a picture first.');
      return;
    }
    const data = JSON.stringify({ type: replyType, id: newId(), alias, course: course.id, edition: course.edition, title: course.title, resume:course.parts[current].id, notes: results });
    const blob = new Blob([data], { type: 'application/json' });
    if (blob.size >= 12000000) {
      prompt.textContent = word('超過 12 MB，請先減少附圖。', 'Over 12 MB. Remove some images before returning.');
      return;
    }
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'KG-Reader-' + course.id.slice(0, 8) + '.reply.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    prompt.textContent = word('將下載的 JSON 檔交給共讀夥伴，或帶回桌面版匯入。', 'Share the downloaded JSON with your group or import it on your desktop.');
  });
  load();
  $('alias').value = alias;
  render();
  addEventListener('pagehide', stop);
}

export function pocketHTML(input, english = false) {
  const word = (zh, en) => english ? en : zh;
  const safe = readCourse(input);
  const data = JSON.stringify(safe).replaceAll('<', '\\u003c').replaceAll('>', '\\u003e').replaceAll('&', '\\u0026');
  const nonce = crypto.randomUUID().replaceAll('-', '');
  return '<!doctype html><html lang="' + (english ? 'en' : 'zh-Hant') + '"><head>' +
    '<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; object-src \'none\'; script-src \'nonce-' + nonce + '\'; img-src data:; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'; connect-src \'none\'">' +
    '<title>' + escape(safe.title) + '</title><style>' + pocketStyle + '</style></head><body><main>' +
    '<small id="caption"></small><h1 id="heading"></h1><progress id="progress"></progress>' +
    '<nav><select id="chapter"></select><button id="smaller">A−</button><button id="bigger">A+</button><button id="talk"></button></nav>' +
    '<article><h2 id="part"></h2><small id="citation"></small><img id="photo" alt="' + word('附圖', 'Source image') + '" hidden><p id="reading"></p></article>' +
    '<section id="answerBox"><strong id="ask"></strong><textarea id="answer" rows="3" maxlength="4000" aria-label="' +
    word('你的回答', 'Your answer') + '"></textarea><button id="reveal"></button></section><p id="why" hidden></p>' +
    '<label>' + word('我的旁註', 'My note') + '<textarea id="comment" rows="3" maxlength="4000"></textarea></label>' +
    '<nav><button id="take"></button><input hidden id="camera" type="file" accept="image/jpeg,image/png,image/webp" capture="environment">' +
    '<button id="pick"></button><input hidden id="files" type="file" accept="image/jpeg,image/png,image/webp">' +
    '<label><input id="drawing" type="checkbox">' + word('手寫', 'Draw') + '</label><button id="reset"></button></nav>' +
    '<div id="pad" hidden><canvas id="canvas" aria-label="' + word('手寫筆記區', 'Drawing area') + '"></canvas></div>' +
    '<nav><button id="prev"></button><button id="mark"></button><button id="next"></button><small id="done"></small></nav>' +
    '<aside><label>' + word('署名（選填）', 'Name (optional)') + '<input id="alias" maxlength="80"></label>' +
    '<small>' + word('交回會打包本教材所有已填寫的答案、旁註、照片與手寫。', 'Returns all answers, notes, photos and sketches in this course.') + '</small>' +
    '<button id="send"></button><p role="status" id="msg"></p></aside></main>' +
    '<script nonce="' + nonce + '">(' + mobile.toString() + ')(' + data + ',' + Boolean(english) + ',"' + REPLY + '")</script></body></html>';
}

const pocketStyle = `:root{--acc:#2059b6;--desk:#f4f7fb;--paper:#fff;--ink:#1c293a;--dim:#53657c;--rule:#c9d4e0;color-scheme:light dark}
@media(prefers-color-scheme:dark){:root{--acc:#a7c7ff;--paper:#191e27;--ink:#ebedf3;--dim:#b5c2d4;--desk:#111620;--rule:#445066}}
*{box-sizing:border-box;min-width:0}body{margin:0;background:var(--paper);color:var(--ink);font:16px/1.6 system-ui,sans-serif;overflow-wrap:anywhere}
main{max-width:760px;margin:auto;padding:20px clamp(14px,5vw,42px) 48px}nav{display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin:14px 0}
h1,h2{line-height:1.35;margin:.45em 0;font-family:Georgia,serif}h1{font-size:1.35rem}h2{font-size:1.6rem}
small,#msg{color:var(--dim);display:block;font-size:14px}progress{width:100%;height:7px;accent-color:var(--acc)}
button,select,textarea,input{font:inherit;border:1px solid var(--rule);border-radius:9px;min-height:44px;background:var(--paper);color:inherit;padding:8px 12px;max-width:100%}
button{color:var(--acc);font-weight:600}button:disabled{opacity:.45}select{flex:1 1 150px}input[type=checkbox]{min-height:0;margin:0 6px;accent-color:var(--acc)}
textarea,input[type=text],input:not([type]){display:block;width:100%;margin:5px 0 12px}img,canvas{display:block;width:100%;height:auto;border-radius:6px;margin-top:14px}
article{border-block:1px solid var(--rule);margin:20px 0}article p,#why{font:var(--read,20px)/1.85 Georgia,serif;white-space:pre-wrap}
#ask{white-space:pre-wrap}section{margin:18px 0}button#send,button#next{background:#164ca4;color:white;border-color:#164ca4}
canvas{pointer-events:none;border:1px solid var(--rule)}canvas.active{touch-action:none;pointer-events:auto;outline:2px solid var(--acc)}
aside{background:var(--desk);padding:16px;border-radius:12px;margin-top:24px}aside button{margin-top:12px}#msg{margin:8px 0 0}[hidden]{display:none!important}`;
