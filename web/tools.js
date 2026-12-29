// Move the original controls, so pointer tools and keyboard shortcuts share
// one pressed state, one palette and the document's existing visibility rules.
export function annotationTools(storage, icon) {
  const $ = id => document.getElementById(id);
  const word = (zh, en) => document.documentElement.lang.startsWith('en') ? en : zh;
  const stage = $('stage'), vp = $('vp'), pens = $('pens'), side = $('side');
  const buttons = [$('bPop'), $('bPen'), $('bSel')];
  const saved = storage.get('annotationTools', {});
  // Older positions were picked when the only other option was the title bar.
  let floating = saved.location === 'floating', folded = !!saved.location && !!saved.folded, drag;
  const unit = n => Math.max(0, Math.min(1, n));
  let x = Number.isFinite(saved.x) ? unit(saved.x) : 1, y = Number.isFinite(saved.y) ? unit(saved.y) : 1;
  const save = () => storage.set('annotationTools', { location:floating ? 'floating' : 'row', folded, x, y });
  const bar = document.createElement('div');
  bar.id = 'readerRow'; bar.role = 'group'; bar.ariaLabel = word('閱讀工具','Reading tools');
  $('bar').before(bar);
  function group(id, ...ids) {
    const el = document.createElement('div'); el.id = id;
    el.append(...ids.map($).filter(Boolean)); bar.append(el);
    return el;
  }
  group('readerPages','pager','zoom');
  const slot = group('annotationSlot');
  group('readerEditions','eds','bWhy','bNote','bLang');
  group('readerActions','rdOpen','bookOpen','noText','bFind','bMap','bPic');
  const globalTools = document.querySelector('#app>header>.hr');
  globalTools.id = 'globalTools';
  function control(id, label, glyph) {
    const b = document.createElement('button');
    b.id = id; b.type = 'button'; b.className = 'sq';
    b.title = b.ariaLabel = label; b.innerHTML = icon(glyph);
    return b;
  }
  const detach = control('floatTools', word('浮動標註工具','Float annotation tools'), 'float');
  const card = document.createElement('div'), row = document.createElement('div'), tools = document.createElement('div');
  card.id = 'annotationTools'; row.className = 'annotation-row'; tools.id = 'annotationButtons';
  card.role = 'group'; card.ariaLabel = word('標註工具','Annotation tools');
  const handle = control('moveTools', word('拖曳或用方向鍵移動，Home 鍵歸位','Drag or use arrow keys to move. Home to reset'), 'move');
  const dock = control('dockTools', word('固定到第二排','Dock in reading toolbar'), 'dock');
  const fold = control('foldTools', '', 'minus');
  fold.setAttribute('aria-controls', 'annotationButtons pens');
  tools.append(...buttons);
  row.append(handle, tools, dock, detach, fold); card.append(row);

  // Use the visible page, excluding the reference pane and the mobile chat.
  // Fractions of the remaining space keep both edges reachable on resize.
  function bounds() {
    const paper = vp.getBoundingClientRect(), outer = stage.getBoundingClientRect();
    const bottom = !side.hidden && getComputedStyle(side).position === 'fixed'
      ? Math.min(paper.bottom, side.getBoundingClientRect().top) : paper.bottom;
    const width = Math.max(0, paper.width - 28), height = Math.max(0, bottom - paper.top - 24);
    card.classList.toggle('compact', width < 355);
    card.style.maxWidth = width + 'px';
    return { left: paper.left - outer.left + 12, top: paper.top - outer.top + 12,
      dx: Math.max(0, width - card.offsetWidth), dy: Math.max(0, height - card.offsetHeight) };
  }
  function place() {
    if (!floating || !card.offsetParent) return;
    const b = bounds();
    card.style.left = Math.round(b.left + x * b.dx) + 'px';
    card.style.top = Math.round(b.top + y * b.dy) + 'px';
  }
  function layout() {
    card.classList.toggle('floating',floating);
    detach.hidden = floating; dock.hidden = handle.hidden = !floating;
    if (floating) {
      $('find').before(card);
      card.prepend(pens);
    } else {
      card.classList.remove('compact');
      card.removeAttribute('style');
      slot.append(card);
      tools.after(pens);
    }
    collapse();
  }
  function collapse() {
    card.classList.toggle('folded', folded);
    fold.setAttribute('aria-expanded', String(!folded));
    fold.title = fold.ariaLabel = folded ? word('展開標註工具','Expand annotation tools') : word('收起標註工具','Collapse annotation tools');
    fold.innerHTML = folded ? icon('pen') + icon('up') : icon('minus');
    place();
  }
  detach.onclick = () => { floating = true; folded = false; layout(); save(); dock.focus({ preventScroll: true }); };
  dock.onclick = () => { floating = false; layout(); save(); detach.focus({ preventScroll: true }); };
  fold.onclick = () => { folded = !folded; collapse(); save(); };
  handle.onpointerdown = e => {
    if (e.button || drag) return;
    handle.setPointerCapture(e.pointerId);
    const { dx, dy } = bounds();
    drag = { id: e.pointerId, left: e.clientX, top: e.clientY, x, y, dx, dy };
    card.classList.add('moving'); e.preventDefault();
  };
  handle.onpointermove = e => {
    if (e.pointerId !== drag?.id) return;
    if (drag.dx) x = unit(drag.x + (e.clientX - drag.left) / drag.dx);
    if (drag.dy) y = unit(drag.y + (e.clientY - drag.top) / drag.dy);
    place();
  };
  handle.onlostpointercapture = e => {
    if (e.pointerId !== drag?.id) return;
    drag = null; card.classList.remove('moving'); save();
  };
  handle.onkeydown = e => {
    const step = { ArrowLeft: [-1,0], ArrowRight: [1,0], ArrowUp: [0,-1], ArrowDown: [0,1] }[e.key];
    if ((!step && e.key !== 'Home') || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault(); e.stopPropagation();
    const { dx, dy } = bounds();
    x = step ? unit(x + step[0] * 24 / (dx || 1)) : 1;
    y = step ? unit(y + step[1] * 24 / (dy || 1)) : 1;
    place(); save();
  };
  layout();
  const resize = new ResizeObserver(place);
  for (const el of [vp, card, side]) resize.observe(el);
}

// B, H and S work the same way: hold the key for one use, tap it to leave the tool on or off.
/**
 * @param {Record<string,{on:()=>boolean, set:(on:boolean)=>void, hold:(on:boolean)=>void, down?:()=>boolean, tap?:()=>boolean}>} tools by KeyboardEvent.code.
 * `set` is for good, `hold` only while the key is down. `down` and `tap` may use what is selected already, when the key goes down or after a short press; they say whether they did.
 */
export function springKeys(tools) {
  let held = null, then = null;
  const free = () => { const fn = then; then = null; fn?.(); };
  function finish(h, short) {
    if (h.used) { if (!h.was) h.t.hold(false); return; }           // something was drawn or selected meanwhile
    if (h.did || (short && h.t.tap?.()) || (!short && !h.was)) { if (!h.was) h.t.hold(false); return; }
    if (short) h.t.set(!h.was);
  }
  return {
    down(e) {
      const t = tools[e.code]; if (!t) return false; if (e.repeat || held) return true;
      held = { code: e.code, t, was: t.on(), at: Date.now() }; if (!held.was) t.hold(true); held.did = !!t.down?.(); return true;
    },
    up(e) {
      if (!held || held.code !== e.code) return; if (held.busy) { held.late = true; return; }
      const h = held; held = null; finish(h, Date.now() - h.at < 450); free();
    },
    /** A drag began or ended while the key was down. */
    begin() { if (held) held.used = held.busy = true; },
    end() { if (!held?.busy) return; held.busy = false; if (held.late) { const h = held; held = null; finish(h); free(); } },
    /** Now, or when the key is let go: until then it would type into whatever gets the keyboard. */
    after(fn) { if (held) then = fn; else fn(); },
    /** The window lost the keyboard, so the key's release will not be seen. */
    lost() { if (held && !held.was) held.t.hold(false); held = null; then = null; },
  };
}
