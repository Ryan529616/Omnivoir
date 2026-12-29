import { icon } from './render.js';

// This pane borrows the open document. Its page, scale and scroll position are independent.
export function referencePane(root, { english, toast, jump, canJump = () => true, annotations = () => [] }) {
  const word = (zh, en) => english ? en : zh;
  const el = (tag, cls, parent, text) => {
    const node = document.createElement(tag);
    node.className = cls;
    if (text != null) node.textContent = text;
    parent.append(node);
    return node;
  };
  root.classList.add('desk-reference');
  const bar = el('div', 'dr-tools', root);
  const nav = el('div', 'dr-group', bar);
  const zoom = el('div', 'dr-group', bar);
  const link = el('div', 'dr-group', bar);
  function button(group, cls, label, action, glyph) {
    const b = el('button', 'dr-' + cls, group);
    b.type = 'button';
    b.title = b.ariaLabel = label;
    if (glyph) b.innerHTML = icon(glyph);
    else b.textContent = label;
    b.onclick = action;
    return b;
  }
  const prev = button(nav, 'prev', word('對照上一頁', 'Previous reference page'), () => turn(-1), 'prev');
  const page = el('input', 'dr-page', nav);
  page.type = 'number';
  page.min = 1;
  page.ariaLabel = word('對照頁碼', 'Reference page');
  const total = el('span', 'dr-total', nav);
  const next = button(nav, 'next', word('對照下一頁', 'Next reference page'), () => turn(1), 'next');
  const minus = button(zoom, 'minus', word('縮小對照', 'Zoom reference out'), () => resizeBy(-1), 'minus');
  const fit = button(zoom, 'fit', word('符合欄寬', 'Fit width'), () => resizeBy(0));
  const plus = button(zoom, 'plus', word('放大對照', 'Zoom reference in'), () => resizeBy(1), 'plus');
  const whole = button(link, 'whole', word('整頁', 'Full page'), () => move(current.n));
  const back = button(link, 'jump', word('回原文', 'Go to source'), () => {
    if (current && canJump(current.doc)) jump({ page: current.n, rect: current.rect });
  });
  const scroll = el('div', 'dr-scroll', root);
  scroll.tabIndex = 0;
  scroll.setAttribute('role', 'region');
  scroll.ariaLabel = word('對照閱讀', 'Reference view');
  const status = el('div', 'dr-status', scroll);
  status.setAttribute('role', 'status');
  const sheet = el('div', 'dr-sheet', scroll);
  const covers = el('div', 'dr-covers', sheet);
  const note = el('div', 'dr-note', root);
  note.hidden = true;
  const hideNote = () => { note.hidden=true; note.textContent=''; };
  scroll.addEventListener('scroll',hideNote,{passive:true});
  let current = null;

  function clear() {
    hideNote();
    observer.disconnect();
    root.removeAttribute('data-cut');
    current?.job?.cancel();
    current = null;
    sheet.replaceChildren(covers);
    covers.replaceChildren();
    sheet.hidden = status.hidden = true;
    scroll.scrollTo(0, 0);
  }

  function refresh() {
    const s = current;
    if (!s) return;
    hideNote();
    back.hidden = !canJump(s.doc);
    if (!s.box) return;
    const box = s.box;
    covers.replaceChildren();
    const masks = s.covers(s.n);
    function overlay(rect, cls) {
      const r = s.pg.toView(rect, 1);
      if (r.x >= box.x + box.w || r.y >= box.y + box.h || r.x + r.w <= box.x || r.y + r.h <= box.y) return;
      const cover = el('div', cls, covers);
      cover.style.left = (r.x - box.x) / box.w * 100 + '%';
      cover.style.top = (r.y - box.y) / box.h * 100 + '%';
      cover.style.width = r.w / box.w * 100 + '%';
      cover.style.height = r.h / box.h * 100 + '%';
      return cover;
    }
    for (const mark of annotations(s.doc,s.n)) {
      const covered = mark.rects.some(([l,b,r,t]) => masks.some(m => m[0]<r && m[2]>l && m[1]<t && m[3]>b));
      if (covered) continue;
      for (const rect of mark.rects) {
        const node=overlay(rect,mark.kind?'rd-range':'dr-highlight');
        if (!node) continue;
        if (mark.kind) node.dataset.kind=mark.kind;
        else node.classList.add('c-'+mark.color);
        if (mark.note) {
          node.ariaLabel = mark.note;
          node.classList.add('dr-has-note');
          node.tabIndex = 0;
          node.onpointerenter = node.onfocus = () => {
            note.textContent=mark.note; note.hidden=false;
          };
          node.onpointerleave = node.onblur = hideNote;
        }
      }
    }
    for (const rect of masks) overlay(rect,'dr-cover');
  }

  // Use one render per page, even while the user drags the divider.
  function layout() {
    const s = current;
    if (!s?.box || !scroll.clientWidth) return;
    const width = Math.max(1, scroll.clientWidth - 24) * s.zoom;
    const scale = width / s.box.w;
    const ratio = s.scale ? scale / s.scale : 1;
    const x = (scroll.scrollLeft + scroll.clientWidth / 2 - sheet.offsetLeft) * ratio;
    const y = (scroll.scrollTop - sheet.offsetTop) * ratio;
    sheet.style.width = width + 'px';
    sheet.style.height = s.box.h * scale + 'px';
    if (s.rect) root.style.setProperty('--dr-crop-height', Math.ceil(s.box.h * scale + bar.offsetHeight + 32) + 'px');
    if (s.leaf) s.leaf.style.transform = `scale(${scale}) translate(${-s.box.x}px,${-s.box.y}px)`;
    if (s.scale && ratio !== 1) scroll.scrollTo(x + sheet.offsetLeft - scroll.clientWidth / 2, y + sheet.offsetTop);
    s.scale = scale;
  }
  const observer = new ResizeObserver(layout);

  async function show(doc, n, rect = null, masks = () => [], at = null) {
    clear();
    n = Math.max(1, Math.min(doc.pages, Math.trunc(n) || 1));
    const s = current = { doc, n, rect, covers: masks, zoom: at?.zoom??1 };
    page.value = n;
    page.max = doc.pages;
    total.textContent = '/ ' + doc.pages;
    prev.disabled = n === 1;
    next.disabled = n === doc.pages;
    whole.hidden = !rect;
    back.hidden = !canJump(doc);
    sheet.dataset.doc = doc.kind;
    sheet.dataset.ed = doc.set?.kind || '';
    status.textContent = word('正在載入…', 'Loading…');
    status.hidden = false;
    resizeBy(0,s.zoom);
    try {
      const pg = await doc.page(n);
      if (s !== current) return;
      s.pg = pg;
      s.box = rect ? pg.toView(rect, 1) : { x: 0, y: 0, w: pg.w, h: pg.h };
      const { w, h } = s.box;
      if (!(w > 0 && h > 0 && Number.isFinite(w + h))) throw Error('Invalid reference area');
      let paper;
      if (doc.kind === 'lesson') {
        // A lesson owns one live element per page. Moving or scaling it here changes the main reader.
        const source = await pg.textLayer();
        if (s !== current) return;
        paper = s.leaf = source.cloneNode(true);
        paper.inert = true;
        for (const frame of paper.querySelectorAll('iframe')) frame.replaceWith(word('互動內容請回原文查看', 'Open the source for the interactive figure.'));
      } else {
        paper = document.createElement('canvas');
        paper.ariaLabel = doc.name + ' · ' + n;
        const pixels = Math.min(3200, Math.max(1600, scroll.clientWidth * (devicePixelRatio || 1) * 2));
        if (rect) {
          const { blob } = await pg.crop(rect, pixels);
          if (s !== current) return;
          const bitmap = await createImageBitmap(blob);
          try {
            if (s !== current) return;
            paper.width = bitmap.width;
            paper.height = bitmap.height;
            paper.getContext('2d').drawImage(bitmap, 0, 0);
          } finally { bitmap.close(); }
        } else {
          s.job = pg.render(paper, pixels / Math.max(w, h) / (devicePixelRatio || 1));
          await s.job.done;
          if (s !== current) return;
          s.job = null;
        }
      }
      refresh();
      sheet.prepend(paper);
      status.hidden = true;
      sheet.hidden = false;
      layout();
      root.toggleAttribute('data-cut', !!rect);
      observer.observe(scroll);
      if(at?.position){
        // The reference can return at a new width or display scaling.
        const {x,y}=at.position;
        scroll.scrollTo(x*Math.max(0,scroll.scrollWidth-scroll.clientWidth),y*Math.max(0,scroll.scrollHeight-scroll.clientHeight));
      }else scroll.scrollTo(0,at?.y>0?at.y*s.box.h*s.scale:0);
    } catch {
      if (s !== current) return;
      s.job = null;
      status.textContent = word('無法顯示這一頁，請重新釘選或翻頁。', 'Unable to display this page. Pin it again or change pages.');
      toast?.(status.textContent);
    }
  }

  function move(n) {
    if (!current) return;
    return show(current.doc, n, null, current.covers,{zoom:current.zoom});
  }
  function turn(step) {
    if (current && current.n + step >= 1 && current.n + step <= current.doc.pages) move(current.n + step);
  }
  function resizeBy(step,initial=1) {
    if (!current) return;
    const z = current.zoom = step ? Math.min(4, Math.max(.5, current.zoom * (1.25 ** step))) : initial;
    fit.textContent = Math.round(z * 100) + '%';
    minus.disabled = z <= .5;
    plus.disabled = z >= 4;
    layout();
  }
  page.onchange = () => {
    if (!current) return;
    const n = Math.max(1, Math.min(current.doc.pages, Math.trunc(page.valueAsNumber) || current.n));
    page.value = n;
    if (n !== current.n) move(n);
  };
  root.addEventListener('keydown', e => {
    if (!current || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
    if (e.target === page && e.key === 'Enter') {
      page.onchange();
      scroll.focus({ preventScroll: true });
    } else if (e.target === page || ['ArrowUp', 'ArrowDown', 'Home', 'End', 'PageDown', 'PageUp', ' '].includes(e.key)) {
      if (e.key !== 'Escape') e.stopPropagation();
      return;
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') turn(e.key === 'ArrowLeft' ? -1 : 1);
    else if (['+', '=', '-', '0'].includes(e.key)) resizeBy(e.key === '0' ? 0 : e.key === '-' ? -1 : 1);
    else return;
    e.preventDefault();
    e.stopPropagation();
  });
  function where(){
    if(!current?.box||sheet.hidden)return null;
    const fraction=(value,range)=>range>0?Math.max(0,Math.min(1,value/range)):0;
    return {n:current.n,zoom:current.zoom,cropped:!!current.rect,position:{
      x:fraction(scroll.scrollLeft,scroll.scrollWidth-scroll.clientWidth),
      y:fraction(scroll.scrollTop,scroll.scrollHeight-scroll.clientHeight)
    }};
  }
  return { show, clear, refresh, where };
}
