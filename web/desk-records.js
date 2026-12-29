// Only positions and reader-authored labels belong here. Never store the page image or an answer.
const kinds = new Set(['question', 'review', 'pin', 'mask']);
const coords = r => Array.isArray(r) && r.length === 4 && r.every(Number.isFinite) && r[2] > r[0] && r[3] > r[1];

export function deskKey(d) {
  // Language, edition and visible sections affect layout. Expanded answers use row anchors.
  const layout = d.kind === 'lesson' ? JSON.stringify([d.data.ver, d.set.kind, d.set.lang, d.set.notes, d.set.off]) : d.slides || '';
  return 'kgr.readingDesk.v1.' + d.sha256 + (layout ? '.' + layout : '');
}

export function readRecords(raw, count) {
  if (raw === null) return [];
  const list = JSON.parse(raw);
  if (!Array.isArray(list)) throw new Error('records');
  const seen = new Set();
  return list.map(item => {
    const { id, page, kind, rect, label, done } = item;
    if (typeof id !== 'string' || !/^[a-zA-Z0-9-]{1,64}$/.test(id) || seen.has(id) ||
      !Number.isInteger(page) || page < 1 || page > count || !kinds.has(kind) ||
      !(coords(rect) || (kind === 'pin' && rect === null)) ||
      typeof label !== 'string' || label.length > 200 || typeof done !== 'boolean') throw new Error('record');
    seen.add(id);
    const row = { id, page, kind, rect, label, done };
    if (item.anchor && rect && typeof item.anchor.block === 'string' && Number.isFinite(item.anchor.offset)) {
      row.anchor = { block: item.anchor.block, offset: item.anchor.offset };
    }
    return row;
  });
}

// Native pages grow downwards when revealing an answer, while rect uses a bottom-left origin.
export function anchorRegion(d, r) {
  if (d.kind !== 'lesson' || !r.rect) return;
  const h = d.sizes[r.page - 1][1], top = h - r.rect[3];
  const block = d.blockAt(r.page, top / h) || '';
  const at = block && d.find(block);
  r.anchor = { block, offset: top - (at?.n === r.page ? at.y * h : 0) };
}
export function realign(d, r) {
  if (d.kind !== 'lesson' || !r.anchor) return;
  const h = d.sizes[r.page - 1][1], at = r.anchor.block && d.find(r.anchor.block);
  const top = (at?.n === r.page ? at.y * h : 0) + r.anchor.offset;
  const [x, y, right, high] = r.rect;
  r.rect = [x, h - top - (high - y), right, h - top];
}

// Never overwrite an unreadable record or a newer edit in another Reader window.
export function deskRecords(d, quiet, warn, storage = () => localStorage) {
  const key = quiet ? null : deskKey(d);
  let stored = null, protectedData = false, items = [];
  function load() {
    if (!key) return;
    try {
      stored = storage().getItem(key);
      items = readRecords(stored, d.pages);
      for (const r of items) realign(d, r);
    } catch { protectedData = true; warn('read'); }
  }
  load();
  return {
    get key() { return key; },
    get items() { return items; },
    reload() { if (!protectedData) load(); },
    save() {
      if (!key || protectedData) return;
      try {
        const db = storage();
        if (db.getItem(key) !== stored) { protectedData = true; warn('conflict'); return; }
        const next = items.length ? JSON.stringify(items) : null;
        if (next === null) db.removeItem(key);
        else db.setItem(key, next);
        stored = next;
      } catch { protectedData = true; warn('write'); }
    },
  };
}
