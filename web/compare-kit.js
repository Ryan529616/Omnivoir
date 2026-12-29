// Keep source fragments with page numbers and document coordinates throughout.
// Nothing here needs a model or sends either file to the server.
const clean = s => s.replace(/\s+/gu, ' ').trim();
const wordPart = c => c && /[\p{Script=Latin}\p{Script=Greek}\d_]/u.test(c);
const isDefinition = /(?:代表|定義|表示|意指|稱為|其中|簡稱|縮寫|記作|記為|參數|\b(?:where|denotes?|defined|means?|refers to|stands for|abbreviated|represents?|is the)\b|[=≡≜≔]|[（(][A-ZΑ-Ω][\w-]{1,12}[)）])/iu;

export function pageLines(layer) {
  // OCR exposes words in both arrays. Join them at the original line breaks.
  if (!layer.ocr && layer.lines?.length) return layer.lines.filter(l => l.s.trim());
  const lines = [];
  let line;
  for (const {s, box, eol, aside} of layer.items || layer.lines || []) {
    if (aside) continue;
    if (s.trim()) {
      line ??= {s: '', box: !layer.approx && box ? [...box] : undefined};
      if (layer.ocr) line.ocr=true;
      if (line.box && box) {
        for (let i = 0; i < 4; i++) line.box[i] = (i < 2 ? Math.min : Math.max)(line.box[i], box[i]);
      }
    }
    if (line) line.s += s;
    if (eol && line) { lines.push(line); line = null; }
  }
  if (line) lines.push(line);
  return lines;
}

export function terms(lines) {
  const found = new Map();
  for (const {s} of lines) {
    for (const [term] of s.matchAll(/[Α-Ωα-ωϕϵϑ∇][₀-₉0-9]*|\b[A-Z][A-Z\d-]{1,11}\b|\b[a-zA-Z][_₀-₉][\d\w₀-₉]*|\b[a-zA-Z]\b(?=\s*[≜≡=])/gu)) {
      found.set(term, (found.get(term) || 0) + 1);
    }
  }
  return [...found].sort((a,b) => b[1] - a[1]).slice(0, 14).map(([term]) => term);
}

/** Search literal, case-sensitive terms. Never merge mW and MW or flatten exponents. */
export function occurrences(lines, term, page) {
  const hits = [];
  term = clean(term);
  if (!term) return hits;
  for (const [i,line] of lines.entries()) {
    const s = clean(line.s);
    for (let at = s.indexOf(term); at >= 0; at = s.indexOf(term, at + 1)) {
      if (wordPart(term[0]) && wordPart(s[at - 1]) || wordPart(term.at(-1)) && wordPart(s[at + term.length])) continue;
      const start = Math.max(0, at - 90), end = Math.min(s.length, at + term.length + 120);
      const before = (start ? '…' : '') + s.slice(start, at);
      const after = s.slice(at + term.length, end) + (end < s.length ? '…' : '');
      const excerpt = before + term + after;
      const prev = clean(lines[i - 1]?.s || '').slice(-95), next = clean(lines[i + 1]?.s || '').slice(0,95);
      hits.push({page, rect:line.box, ocr:line.ocr, before, after, prev, next, text:excerpt, candidate:isDefinition.test(excerpt)});
      break; // one result per line
    }
  }
  return hits;
}

// Longest common subsequence yields anchors across insertions. Bound the matrix
// for unusual PDFs with thousands of text fragments on one page.
function pairRows(a, b) {
  const pairs = [];
  let i = 0, j = 0, m = a.length, n = b.length;
  const same = (x,y) => a[x] && a[x] === b[y];
  while (i < m && j < n && same(i,j)) pairs.push([i++,j++]);
  while (i < m && j < n && same(m-1,n-1)) { m--; n--; }
  const approximate = (m - i) * (n - j) > 1_000_000 || m - i > 10_000;
  if (!approximate && i < m && j < n) {
    const dp = Array.from({length:m-i+1}, () => new Uint32Array(n-j+1));
    const x0 = i, y0 = j;
    for (let x=m-1; x>=i; x--) for (let y=n-1; y>=j; y--) {
      const u=x-x0, v=y-y0;
      dp[u][v] = same(x,y) ? 1 + dp[u+1][v+1] : Math.max(dp[u+1][v], dp[u][v+1]);
    }
    while (i < m && j < n) {
      if (same(i,j)) pairs.push([i++,j++]);
      else if (dp[i-x0+1][j-y0] >= dp[i-x0][j-y0+1]) i++;
      else j++;
    }
  }
  while (m < a.length) pairs.push([m++,n++]);
  const rows = [];
  i = j = 0;
  for (const [x,y] of [...pairs,[a.length,b.length]]) {
    while (i < x || j < y) rows.push([i < x ? i++ : null, j < y ? j++ : null]);
    if (x < a.length) rows.push([i++,j++]);
  }
  return {rows, approximate};
}

const quantities = s => s.match(/[+−-]?(?:\d+(?:[.,]\d+)*|\.\d+)(?:[eE][+−-]?\d+)?(?:\s*(?:°[CF]|[a-zA-ZΩµμ%‰²³/]+))?/gu) || [];
export function changes(a,b) {
  const left = a.map(l => clean(l.s)), right = b.map(l => clean(l.s));
  const {rows, approximate} = pairRows(left,right), edits=[];
  for (const [i,j] of rows) {
    const before = left[i] || '', after = right[j] || '';
    if (before === after) continue;
    const oldValues = quantities(before), newValues = quantities(after);
    edits.push({type: i == null ? 'add' : j == null ? 'remove' : 'edit', before, after,
      numeric: oldValues.join('\n') !== newValues.join('\n'), oldValues, newValues, rect:a[i]?.box});
  }
  return {edits, approximate};
}

export function alignPages(oldPages, newPages) {
  const fingerprint = lines => lines.map(l => clean(l.s)).join('\n');
  const {rows,approximate} = pairRows(oldPages.map(fingerprint), newPages.map(fingerprint));
  return {approximate, pages:rows.map(([i,j]) => {
    const a = oldPages[i] || [], b = newPages[j] || [];
    return {left:i == null ? null : i+1, right:j == null ? null : j+1,
      noLayer: i != null && !a.length || j != null && !b.length, ocr:a.some(l=>l.ocr)||b.some(l=>l.ocr),
      ...(i!=null && j!=null && (!a.length || !b.length) ? {edits:[],approximate:false} : changes(a,b))};
  })};
}

/** Retain a faint view of the source and colour pixels that changed. */
export function difference(left,right) {
  if (left.length !== right.length) throw new RangeError('Mismatched samples');
  const pixels = new Uint8ClampedArray(left.length);
  let count = 0;
  for (let i=0; i<left.length; i+=4) {
    const delta = Math.max(Math.abs(left[i]-right[i]), Math.abs(left[i+1]-right[i+1]), Math.abs(left[i+2]-right[i+2]));
    const grey = Math.round(191 + (left[i]+left[i+1]+left[i+2])/12);
    if (delta > 35) { count++; pixels[i]=206; pixels[i+1]=66; pixels[i+2]=20; }
    else pixels[i]=pixels[i+1]=pixels[i+2]=grey;
    pixels[i+3]=255;
  }
  return {pixels,count};
}

/** Owns only the second document. The reader keeps the first alive. */
export function mountCompare(root,o) {
  const word = (zh,en) => o.english ? en : zh;
  const doc = o.doc(), source = o.source();
  const el = (tag,cls,...kids) => {
    const node = document.createElement(tag);
    node.className = cls;
    node.append(...kids);
    return node;
  };
  const row = (...kids) => el('div','cmp-row', ...kids);
  const hint = s => el('p','cmp-hint',s);
  const button = (label,click,cls='ln') => {
    const b=el('button',cls,label);
    b.type='button';
    b.onclick=async () => {
      try { await click(); }
      catch(e) { if (!closed) o.toast(e.message); }
    };
    return b;
  };
  let closed=false, other=null, request=0, activity=0, renderId=0;
  const renderers=new Set();
  const host=el('section','compare-kit');
  root.replaceChildren(host);
  if (!doc) {
    host.append(hint(word('請先開啟一份文件，再查符號或選擇另一份文件。','Open a document first to look up terms or compare versions.')));
    return;
  }
  const here = Math.min(doc.pages,Math.max(1,source?.page || o.page() || 1));
  const point = (page,rect,text,question) => ({sha:doc.sha256,name:doc.name,page,rect,text,question,origin:doc.kind,
    ...(doc.kind==='lesson' && {lesson:doc.id,edition:doc.set.kind})});
  const words=el('div','cmp-lookup'), compare=el('div','cmp-revisions');
  const lookupTab = button(word('符號與縮寫','Terms & symbols'),()=>tab(false));
  const compareTab = button(word('文件比對','Compare versions'),()=>tab(true));
  const tabs=row(lookupTab,compareTab,el('small','cmp-filename',doc.name));
  tabs.classList.add('cmp-tabs');
  host.append(tabs,words,compare);
  function tab(version) {
    words.hidden=version;
    compare.hidden=!version;
    lookupTab.setAttribute('aria-pressed',!version);
    compareTab.setAttribute('aria-pressed',version);
  }

  const query=el('input','');
  query.type='search';
  query.placeholder=word('輸入符號或縮寫，例如 λ、ADC','Symbol or acronym, e.g. λ, ADC');
  query.setAttribute('aria-label',query.placeholder);
  query.maxLength=120;
  query.value=clean(source?.text || '').slice(0,120);
  const search=button(word('查出處','Look up'),trace,'pri');
  const status=hint(''), results=el('div','cmp-hits'), suggestions=row();
  status.setAttribute('role','status');
  query.onkeydown=e=>{ if (e.key==='Enter' && !e.isComposing) { e.preventDefault(); search.click(); } };
  const cancelSearch=button(word('停止','Stop'),()=>{ activity++; cancelSearch.hidden=true; status.textContent=word('已停止查找。','Search stopped.'); });
  cancelSearch.hidden=true;
  words.append(row(query,search,cancelSearch), suggestions, status, results);

  function showHit(hit,term) {
    const tag = hit.candidate ? word('可能的定義','Possible definition') : word('出處','Occurrence');
    const q = word('請根據原文核對這裡的定義與使用條件。','Check the definition and conditions in the original text.');
    const saved=point(hit.page,hit.rect,hit.text,term + ' · ' + q);
    const line=el('div','cmp-quote',hit.before,el('mark','',term),hit.after);
    const actions=row(el('b','',tag+(hit.ocr?' · OCR':'')),button('p. '+hit.page+' ↗',()=>o.jump(saved)),
      button(word('留待核對','Save for review'),()=>o.save(saved)),
      button(word('擬一個問題','Draft a question'),()=>o.draft(`${q}\np. ${hit.page} · ${term}\n${hit.text}`,saved),''));
    const article=el('article','cmp-hit',actions);
    if (hit.prev) article.append(hint(hit.prev));
    article.append(line);
    if (hit.next) article.append(hint(hit.next));
    results.append(article);
  }
  async function trace() {
    const term=clean(query.value), id=++activity, hits=[], skipped=[],failed=[],ocr=[];
    results.replaceChildren();
    if (!term) { cancelSearch.hidden=true; status.textContent=word('請輸入要查的符號或縮寫。','Enter a term to look up.'); return; }
    cancelSearch.hidden=false;
    status.textContent=word('正在查找…','Searching…');
    let first, nearest, count=0, candidates=0;
    for (let n=1; n<=doc.pages; n++) {
      let lines;
      try { lines=pageLines(await (await doc.page(n)).text()); }
      catch { failed.push(n); }
      if (id!==activity) return;
      if (lines && !lines.length) skipped.push(n);
      if (lines?.[0]?.ocr) ocr.push(n);
      if (lines?.length) {
        const list=occurrences(lines,term,n);
        first ??= list[0];
        for (const hit of list) {
          count++;
          if (hit.candidate) {
            candidates++;
            if (!nearest || hit.page<=here) nearest=hit;
          }
          if (hits.length<500) hits.push(hit);
          else if (hit.candidate && hit===nearest) hits[499]=hit;
        }
      }
      if (n%10===0) { status.textContent=word('已查閱 ','Checked ')+n+' / '+doc.pages; await new Promise(done=>setTimeout(done,0)); }
    }
    if (id!==activity) return;
    cancelSearch.hidden=true;
    status.textContent=[
      word('符合行數 ','Matching lines ')+count, word('定義候選 ','Possible definitions ')+candidates,
      ocr.length && 'OCR · '+ocr.join(', '),
      skipped.length && word('無可搜尋文字的頁碼 ','No searchable text on pp. ')+skipped.join(', '),
      failed.length && word('讀取失敗的頁碼 ','Could not read pp. ')+failed.join(', '),
      count>hits.length && word('最多顯示 500 筆','Showing up to 500 results')
    ].filter(Boolean).join(' · ');
    if (!count) return;
    // Continuing after the display cap still finds definitions near the active page.
    const shortcuts = row(button(word('首次出現','First use')+' · p. '+first.page,()=>o.jump(point(first.page,first.rect,first.text))));
    if (nearest) shortcuts.append(button(word('附近定義候選','Nearby candidate')+' · p. '+nearest.page,()=>o.jump(point(nearest.page,nearest.rect,nearest.text))));
    results.append(shortcuts,hint(word('依文字線索列出候選，請回原頁確認符號和上下標。','Matches are case-sensitive. Check each candidate and subscript against the source.')));
    let shown=0;
    const more=button(word('顯示更多','Show more'),()=>{
      more.remove();
      for (const hit of hits.slice(shown,shown+25)) showHit(hit,term);
      shown+=25;
      if (shown<hits.length) results.append(more);
    });
    more.click();
  }

  const file=el('input','');
  file.type='file';
  file.hidden=true;
  file.accept='.pdf,.png,.jpeg,.jpg,.webp';
  const pick=button(word('選第二份 PDF 或圖片','Choose another PDF or image'),()=>file.click(),'pri');
  const loading=hint(word('請在本機選擇要對照的新版。','Select a new version from this computer.'));
  loading.setAttribute('role','status');
  const pair=el('div','cmp-pair'), details=el('div','cmp-details'), report=el('div','cmp-report');
  const together=el('input','');
  together.type='checkbox'; together.checked=true;
  const link=el('label','',together,word('同步翻頁','Link pages'));
  const scan=button(word('比對全文','Compare all text'),scanAll);
  const stop=button(word('停止','Stop'),()=>{ scanId++; scan.hidden=false; stop.hidden=true; report.replaceChildren(hint(word('已停止比對。','Comparison stopped.'))); });
  let scanId=0;
  const stage=el('div','cmp-stage',row(link,scan,stop),pair,details,report);
  stage.hidden=stop.hidden=true;
  compare.append(row(file,pick,loading),stage);
  const entries = () => (o.inbox?.() || []).filter(x=>x.sha===doc.sha256);
  const nav=(name,n) => {
    const input=el('input','');
    input.type='number'; input.min=1; input.value=n; input.setAttribute('aria-label',name);
    const back=button('‹',()=>move(+input.value-1)), forward=button('›',()=>move(+input.value+1));
    back.setAttribute('aria-label',name+word(' 上一頁',' previous'));
    forward.setAttribute('aria-label',name+word(' 下一頁',' next'));
    const total=el('span',''), title=el('strong','cmp-filename');
    const preview=el('div','cmp-preview');
    const pane=el('section','cmp-pane',row(title,back,input,total,forward),preview);
    const obj={n,preview,set(d,page) {
      obj.n=page; title.textContent=d.name; title.title=d.name;
      input.value=page; input.max=d.pages; total.textContent='/ '+d.pages;
      back.disabled=page<=1; forward.disabled=page>=d.pages;
    }};
    function move(value) {
      if (!other) return;
      const own=obj===a?doc:other, peer=obj===a?b:a;
      const page=Math.max(1,Math.min(own.pages,Math.trunc(value)||obj.n));
      const delta=page-obj.n;
      obj.set(own,page);
      if (together.checked) peer.set(peer===a?doc:other,Math.min(+peer.input.max,Math.max(1,peer.n+delta)));
      draw();
    }
    input.onchange=()=>move(+input.value);
    obj.input=input;
    pair.append(pane);
    return obj;
  };
  const a=nav(word('原版頁碼','Original page'),here), b=nav(word('新版頁碼','Revised page'),1);
  function stopRender() {
    renderId++;
    for (const r of renderers) r.cancel();
    renderers.clear();
  }
  file.onchange=async()=>{
    const f=file.files[0]; file.value='';
    if (!f) return;
    const id=++request;
    pick.disabled=true;
    loading.textContent=word('開啟中…','Opening…');
    try {
      if (!/\.(pdf|png|jpe?g|webp)$/i.test(f.name)) throw Error(word('請選 PDF 或圖片。','Choose a PDF or image.'));
      const {openFile}=await import('./doc.js');
      const next=await openFile(f,o.limits());
      if (closed || request!==id) return next.close();
      stopRender(); scanId++; report.replaceChildren();
      other?.close(); other=next;
      a.set(doc,a.n); b.set(other,Math.min(a.n,other.pages));
      stage.hidden=scan.hidden=false; stop.hidden=true;
      loading.textContent=doc.sha256===other.sha256 ? word('兩份文件的指紋相同。','Both files have the same fingerprint.') :
        word('依頁碼配對。可取消同步，分別定位。','Pages are paired by number. Unlink to adjust either side.');
      draw();
    } catch(e) { if (!closed) loading.textContent=e.message; }
    finally { pick.disabled=false; }
  };
  async function preview(pane,d,id) {
    const page=await d.page(pane.n);
    if (id!==renderId) return;
    if (d.kind==='lesson') {
      const lines=pageLines(await page.text());
      if (id!==renderId) return;
      pane.preview.replaceChildren(el('p','cmp-transcript',lines.map(l=>l.s).join('\n')));
      return {lines};
    }
    const cv=el('canvas','');
    cv.setAttribute('aria-label',d.name+' · p. '+pane.n);
    const task=page.render(cv,Math.min(1152/Math.max(page.w,page.h),3));
    renderers.add(task);
    try { await task.done; } finally { renderers.delete(task); }
    if (id!==renderId) return;
    pane.preview.replaceChildren(cv);
    return {cv, lines:pageLines(await page.text())};
  }
  function drawPixels(left,right) {
    const width=640, height=Math.max(1,Math.min(1200,Math.round(width * left.height / left.width)));
    const cv=el('canvas','');
    cv.width=width; cv.height=height;
    const g=cv.getContext('2d',{willReadFrequently:true});
    const sample=c=>{ g.drawImage(c,0,0,width,height); return g.getImageData(0,0,width,height); };
    const old=sample(left), fresh=sample(right);
    const {pixels,count}=difference(old.data,fresh.data);
    old.data.set(pixels); g.putImageData(old,0,0);
    return {cv,percent:+(count*100/(width*height)).toFixed(3)};
  }
  function output(data) {
    const a=el('a','');
    a.download='reader-comparison.json';
    a.href=URL.createObjectURL(new Blob([JSON.stringify({
      original:{name:doc.name,sha:doc.sha256}, revision:{name:other.name,sha:other.sha256},
      ...data
    },null,2)],{type:'application/json'}));
    a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  }
  async function draw() {
    stopRender();
    const id=renderId;
    a.preview.replaceChildren(); b.preview.replaceChildren();
    details.replaceChildren(hint(word('比對中…','Comparing…')));
    try {
      const [left,right]=await Promise.all([preview(a,doc,id),preview(b,other,id)]);
      if (id!==renderId) return;
      const page={left:a.n,right:b.n,ocr:[left.lines[0]?.ocr&&'A',right.lines[0]?.ocr&&'B'].filter(Boolean)}, flagged=entries().filter(x=>x.page===a.n);
      const {cv,percent}=left.cv ? drawPixels(left.cv,right.cv) : {cv:null,percent:null};
      const {edits,approximate}=left.lines.length && right.lines.length ? changes(left.lines,right.lines) : {edits:[],approximate:false};
      const numerical=edits.filter(e=>e.numeric).length;
      const summary=row(el('strong','',word('文字變動 ','Text changes ')+edits.length+' · '+word('含數值或單位 ','Numeric or unit ')+numerical),
        button(word('匯出本頁 JSON','Export page JSON'),()=>output({...page,edits,approximate,pixelDifferencePercent:percent,
          pagesWithoutText:[!left.lines.length&&'A',!right.lines.length&&'B'].filter(Boolean),inboxToReview:flagged.length})));
      const overlay=cv ? el('details','cmp-image',el('summary','',word('影像差異','Image difference')+' · '+percent+'%'),
        hint(word('橙色標出縮圖的像素差異。版面移動、比例與掃描誤差也會影響結果。','Orange marks changed pixels in scaled previews. Layout, scale and scanning can affect the result.')),cv) : hint(word('左側以本文文字呈現，無可供比較的原圖。','The original is shown as text. Image comparison is unavailable.'));
      if (percent && (!left.lines.length || !right.lines.length)) overlay.open=true;
      details.replaceChildren(summary);
      if (left.lines[0]?.ocr || right.lines[0]?.ocr) details.append(hint(word('包含 OCR 文字，數字與公式請回原圖核對。','Includes OCR. Check numbers and equations against the image.')));
      if (!left.lines.length || !right.lines.length) {
        details.append(hint(word('其中一頁缺少文字層，請核對影像或先做文字辨識。','At least one page has no text layer. Check the images or run OCR first.')),overlay);
      } else {
        if (approximate) details.append(hint(word('文字行過多，部分依序配對。','Dense page. Some lines are paired by position.')));
        if (edits.length) {
          const list=el('div','cmp-edits');
          details.append(list);
          let pos=0;
          const next=button(word('更多變動','More changes'),()=>{
            next.remove();
            for (const change of edits.slice(pos,pos+30)) {
              const type={edit:word('修改','Changed'),remove:word('刪除','Removed'),add:word('新增','Added')}[change.type];
              const label=type+(change.numeric?' · '+word('核對數值／單位','Check numbers / units'):'');
              const leftLine=el('del','',change.before), rightLine=el('ins','',change.after);
              const line=el('article','cmp-change',row(el('b','',label)));
              if (change.before) line.append(leftLine);
              if (change.after) line.append(rightLine);
              if (change.before) line.firstChild.append(button(word('原文','Source'),()=>o.jump(point(page.left,change.rect,change.before))),
                button(word('留待核對','Save for review'),()=>o.save(point(page.left,change.rect,change.before,
                  `${other.name} · p. ${page.right}\n${change.after || word('此行可能已刪除','Line may have been removed')}`))));
              list.append(line);
            }
            pos+=30;
            if (pos<edits.length) list.append(next);
          });
          next.click();
        }
        details.append(overlay);
      }
      if (flagged.length && (edits.length || percent || !left.lines.length || !right.lines.length)) {
        const pending=el('details','',el('summary','',word('這一頁的收件匣待核對項目','Inbox items to check on this page')+' · '+flagged.length));
        for (const item of flagged) pending.append(button(item.question||item.text||'p. '+item.page,()=>o.jump(item)));
        details.prepend(pending);
      }
    } catch(e) { if (id===renderId) details.textContent=e.message; }
  }

  async function scanAll() {
    const id=++scanId, docs=[doc,other], total=doc.pages+other.pages;
    scan.hidden=true; stop.hidden=false;
    const progress=hint(''); progress.setAttribute('role','status'); report.replaceChildren(progress);
    try {
      const lists=[[],[]];
      let count=0;
      for (const [i,d] of docs.entries()) {
        for (let p=1;p<=d.pages;p++) {
          if (id!==scanId) return;
          const lines=pageLines(await (await d.page(p)).text());
          if (id!==scanId) return;
          lists[i].push(lines);
          progress.textContent=word('已讀取 ','Read ')+(++count)+' / '+total;
          if (count%10===0) await new Promise(ok=>setTimeout(ok,0));
        }
      }
      const result=alignPages(...lists), pending=entries();
      const rows=result.pages.filter(p=>p.noLayer || p.edits.length || !p.left || !p.right);
      progress.textContent=word('需核對的頁面組合 ','Page pairs to check ')+rows.length+' / '+result.pages.length;
      report.append(hint(word('只依文字層自動配對。原圖、頁碼錯位與公式請逐頁核對。','Aligned by extracted text. Check images, page shifts and equations separately.')),
        button(word('匯出全文 JSON','Export text report'),()=>output({scope:'text',...result})));
      if (result.pages.some(p=>p.ocr)) report.append(hint(word('含 OCR 頁面，請核對原圖。','Includes OCR pages. Check the originals.')));
      if (result.approximate) report.append(hint(word('文件過長，部分頁面按順序配對。','Long document. Some pages paired by position.')));
      for (const p of rows) {
        const review=pending.filter(x=>x.page===p.left).length;
        const flags=[p.ocr&&'OCR', p.noLayer&&word('無文字','No text'), !p.left&&word('新增','Added'), !p.right&&word('刪除','Removed'),
          p.edits.length&&word('變動 ','Edits ')+p.edits.length,p.edits.some(x=>x.numeric)&&word('數值／單位','Number / unit'),
          review&&word('收件匣 ','Inbox ')+review].filter(Boolean);
        const label=`A ${p.left || '–'} → B ${p.right || '–'} · ${flags.join(' · ')}`;
        if (!p.left || !p.right) report.append(el('p','',label));
        else report.append(button(label,()=>{ a.set(doc,p.left); b.set(other,p.right); draw(); pair.scrollIntoView({block:'nearest'}); }));
      }
    } catch(e) { if (id===scanId) report.textContent=e.message; }
    finally { if (id===scanId) { scan.hidden=false; stop.hidden=true; } }
  }

  tab(false);
  async function suggest() {
    status.textContent=word('正在讀取本頁…','Reading this page…');
    try {
      const lines=pageLines(await (await doc.page(here)).text());
      if (closed) return;
      const chips=terms(lines);
      if (chips.length) suggestions.append(el('span','',word('本頁','This page')), ...chips.map(t=>button(t,()=>{query.value=t;return trace();})));
      if (!activity && query.value && query.value===clean(source?.text || '').slice(0,120)) await trace();
      else if (!activity) status.textContent=lines.length?word('區分大小寫，按下查出處會搜尋整份文件。','Case-sensitive. Look up a term across this document.'):
        word('本頁沒有可搜尋的文字。可先做文字辨識，或使用文件比對查看影像。','No searchable text here. Run OCR or compare page images.');
    } catch(e) { if (!closed && !activity) status.textContent=e.message; }
  }
  suggest();
  return ()=>{ closed=true; request++; activity++; scanId++; stopRender(); other?.close(); };
}
