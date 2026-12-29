// A page can move or change scale while the reader scrolls. Keep the draft
// relative to that page and let its own adapter handle rotation and origin.
export function areaPicker({ pages, view, done, cancel, english }) {
  const vp = pages.parentElement;
  const word = (zh, en) => english ? en : zh;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(v, hi));
  const min = 8;
  const box = document.createElement('div');
  box.className = 'desk-area-box';
  box.setAttribute('aria-hidden', 'true');
  const hint = document.createElement('div');
  hint.className = 'desk-area-hint';
  const status = document.createElement('span');
  status.setAttribute('role', 'status');
  const dismiss = document.createElement('button');
  dismiss.type = 'button';
  dismiss.textContent = word('取消', 'Cancel') + ' (Esc)';
  hint.append(status, dismiss);
  let listeners, kind, area, pointer;

  function clearBox() {
    box.remove();
    area = null;
    if (pointer != null && pages.hasPointerCapture(pointer)) pages.releasePointerCapture(pointer);
    pointer = null;
  }
  function stop() {
    listeners?.abort();
    listeners = null;
    clearBox();
    pages.classList.remove('desk-area-picking');
    hint.remove();
    kind = null;
  }
  function abort() {
    stop();
    cancel();
  }
  dismiss.onclick = abort;

  function draw() {
    const { page, x, y, w, h } = area;
    if (box.parentElement !== page.el) page.el.append(box);
    Object.assign(box.style, {
      left: x * 100 + '%', top: y * 100 + '%', width: w * 100 + '%', height: h * 100 + '%',
    });
  }
  function commit() {
    const { page, x, y, w, h } = area;
    if (view.live.get(page.n) !== page || !page.pg) return clearBox();
    const scale = view.scaleOf(page.n);
    const width = page.pg.w * scale, height = page.pg.h * scale;
    const region = { x: x * width, y: y * height, w: w * width, h: h * height };
    if (region.w < min || region.h < min) {
      clearBox();
      status.textContent = word('範圍太小，請重新拖曳框選。', 'Drag a larger area to try again.');
      return;
    }
    const result = { kind, page: page.n, rect: page.pg.toDoc(region, scale) };
    stop();
    done(result);
  }
  function point(e, page) {
    const r = page.el.getBoundingClientRect();
    return [clamp((e.clientX - r.left) / r.width, 0, 1), clamp((e.clientY - r.top) / r.height, 0, 1)];
  }
  function down(e) {
    if (e.button || !e.isPrimary) return;
    e.preventDefault();
    e.stopPropagation();
    const page = view.at(e.target);
    if (pointer != null || !page?.pg) return;
    clearBox();
    view.touch(page.n);
    vp.focus({ preventScroll: true });
    const [ax, ay] = point(e, page);
    area = { page, ax, ay };
    pointer = e.pointerId;
    pages.setPointerCapture(pointer);
  }
  function move(e) {
    e.stopPropagation();
    if (pointer !== e.pointerId) return;
    const { page, ax, ay } = area;
    if (view.live.get(page.n) !== page) return clearBox();
    const [x, y] = point(e, page);
    Object.assign(area, {
      x: Math.min(x, ax), y: Math.min(y, ay), w: Math.abs(x - ax), h: Math.abs(y - ay),
    });
    draw();
  }
  function up(e) {
    if (pointer !== e.pointerId) return;
    move(e);
    if (area) commit();
  }
  function lost(e) {
    if (pointer === e.pointerId) clearBox();
  }

  // The reader keeps several pages mounted outside the viewport.
  function visiblePage() {
    const frame = vp.getBoundingClientRect();
    let best = 0, result;
    for (const page of view.live.values()) {
      if (!page.pg) continue;
      const r = page.el.getBoundingClientRect();
      const left = Math.max(0, frame.left - r.left), top = Math.max(0, frame.top - r.top);
      const width = Math.min(r.right, frame.left + vp.clientWidth) - r.left - left;
      const height = Math.min(r.bottom, frame.top + vp.clientHeight) - r.top - top;
      if (width < min * 2 || height < min * 2 || width * height <= best) continue;
      best = width * height;
      const w = Math.min(220, width / 2), h = Math.min(76, height / 2);
      result = {
        page, x: (left + (width - w) / 2) / r.width, y: (top + (height - h) / 2) / r.height,
        w: w / r.width, h: h / r.height,
      };
    }
    return result;
  }
  function key(e) {
    if (e.isComposing || e.altKey || e.metaKey || e.ctrlKey) return;
    if (e.target !== vp && e.target !== dismiss) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      abort();
      return;
    }
    if (pointer != null || e.target !== vp) return;
    const arrow = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key);
    if (!arrow && e.key !== 'Enter') return;
    e.preventDefault();
    e.stopPropagation();
    if (area && (view.live.get(area.page.n) !== area.page || !box.isConnected)) clearBox();
    if (area && e.key === 'Enter') return commit();
    area ??= visiblePage();
    if (!area) return;
    const r = area.page.el.getBoundingClientRect();
    const horizontal = e.key === 'ArrowLeft' || e.key === 'ArrowRight';
    const start = horizontal ? 'x' : 'y', length = horizontal ? 'w' : 'h';
    const size = horizontal ? r.width : r.height;
    const delta = (e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -8 : 8) / size;
    if (arrow && e.shiftKey) area[length] = clamp(area[length] + delta, min / size, 1 - area[start]);
    else if (arrow) area[start] = clamp(area[start] + delta, 0, 1 - area[length]);
    draw();
    box.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
  }

  function start(action) {
    stop();
    kind = action;
    const names = {
      pin: word('釘選對照', 'Pin a reference'), mask: word('遮住答案', 'Cover an answer'),
      question: word('標記疑問', 'Mark a question'), review: word('標記複習', 'Mark for review'),
    };
    status.textContent = names[kind] + word(' · 拖曳框選，或用方向鍵移動、Shift ＋ 方向鍵調整大小，Enter 確定。',
      ' · Drag to select or use arrows to move, Shift + arrows to resize, Enter to confirm.');
    vp.parentElement.append(hint);
    pages.classList.add('desk-area-picking');
    getSelection()?.removeAllRanges();
    vp.focus({ preventScroll: true });
    listeners = new AbortController();
    const options = { capture: true, signal: listeners.signal };
    pages.addEventListener('pointerdown', down, options);
    pages.addEventListener('pointermove', move, options);
    pages.addEventListener('pointerup', up, options);
    pages.addEventListener('pointercancel', lost, options);
    pages.addEventListener('lostpointercapture', lost, options);
    vp.addEventListener('keydown', key, options);
    dismiss.addEventListener('keydown', key, options);
  }

  return { start, stop, get active() { return !!kind; } };
}
