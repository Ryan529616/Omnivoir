// Only the live document owns a renderer. A tab keeps its source and reading
// position in this window, and re-enters through the usual guarded file opener.
import { icon } from './render.js';
const $ = id => document.getElementById(id);
const word = (zh,en) => document.documentElement.lang.startsWith('en') ? en : zh;
const key = d => d.kind === 'lesson' ? 'lesson ' + d.id : d.sha256;
function button(id, glyph, label) {
  const b = document.createElement('button');
  if (id) b.id = id;
  b.type = 'button'; b.className = 'sq'; b.title = b.ariaLabel = label;
  b.innerHTML = icon(glyph);
  return b;
}

/** @param {object} o  leaving() asks what has to be asked before the open document is closed; false: it stays. last() closes it and shows the start page.
 * gone(t) asks whether a tab goes although its document does not open any more, so that its highlights cannot be put in the PDF. */
export function documentTabs({ host, select, last, leaving, gone, home, back, references }) {
  const items = new Map(), strip = document.createElement('nav'), where = $('where');
  let current, atHome = true, switching = false;
  strip.id = 'docTabs'; strip.ariaLabel = word('文件分頁','Document tabs'); strip.hidden = true;
  const add = button('newTab','plus',word('新增分頁，選擇文件或教材','New tab — choose a document or lesson'));
  add.hidden = true; add.onclick = () => home();
  where.before(strip, add);
  if (host || window.top===window) {
    const win = button('newWindow','win',host?word('新視窗（Ctrl N）','New window (Ctrl N)'):word('另開 Reader 視窗','Open a separate Reader window'));
    const label = document.createElement('span'); label.textContent = word('新視窗','New window');
    win.append(label); win.onclick = () => {
      if(host)return host.tell({do:'new'});
      window.open('/', '_blank', 'popup,noopener,noreferrer,width=1160,height=820');
    };
    add.after(win);
  }
  const reveal = () => strip.querySelector('[aria-current]')?.parentElement.scrollIntoView({block:'nearest',inline:'nearest'});
  new ResizeObserver(reveal).observe(strip);
  function paint() {
    strip.hidden = !items.size;
    add.hidden = atHome;
    const list = document.createDocumentFragment();
    for (const t of items.values()) {
      const active = t === current && !atHome, cell = document.createElement('div');
      cell.className = 'doc-tab';
      const name = active ? where : document.createElement('button');
      if (active) name.setAttribute('aria-current','page');
      else {
        name.type = 'button'; name.textContent = t.title; name.title = t.path || t.name;
        if (t.series) {
          const subtitle = document.createElement('small');
          subtitle.textContent = t.series; name.append(subtitle);
        }
        name.onclick = () => visit(t);
      }
      cell.append(name);
      const close = button('', 'close', word(`關閉分頁「${t.title}」`,`Close tab “${t.title}”`));
      close.classList.add('tab-close'); close.onclick = () => remove(t);
      cell.append(close); list.append(cell);
    }
    // Keep the original title button and its full-title popover alive on Home.
    if (atHome) list.append(where);
    strip.replaceChildren(list);
    references?.([...items.values()].filter(t=>t!==current&&!t.lesson&&!t.slides&&(t.path||t.handle||t.file)));
    reveal();
  }
  async function visit(t, closing) {
    if (switching || !t) return;
    if (current === t) return back();
    switching = true;
    try {
      await select(t);
      // A missing source or another window owning the file leaves the outgoing
      // tab where it is.
      if (closing && current === t) { items.delete(closing.key); paint(); }
    } finally { switching = false; }
  }
  async function remove(t) {
    if (!t || switching) return;
    let from = null;
    if (t !== current) {
      if (!t.left?.unsaved) { items.delete(t.key); paint(); return; }
      from = current; await visit(t); // what is asked about its highlights needs the document
      if (t !== current) { if (items.get(t.key) === t && await gone(t)) { items.delete(t.key); paint(); } return; }
    }
    const all = [...items.values()], i = all.indexOf(t);
    const next = [...new Set([from, all[i + 1], all[i - 1]])].filter(x => x && x !== t);
    if (next.length && !await leaving()) return;
    for (const n of next) { await visit(n, t); if (t !== current) return; }
    // No other one opens: the start page, with the tabs that are left.
    switching = true;
    try {
      if (await last()) { items.delete(t.key); current = null; atHome = true; paint(); }
    } finally { switching = false; }
  }
  return {
    // Never serialize handles, document bytes, private tabs, or navigation objects.
    snapshot(view, draft) {
      const tabs=[];
      for(const t of items.values()){
        if(t.secret || t.left?.mode==='private')return {blocked:'private'};
        if(!t.lesson && !t.path && !t.handle && !t.file?.sample)return {blocked:'temporary'};
        const {key,sha,title,series,name,lesson,path,slides}=t;
        const live=t===current && view.doc?.sha256===sha;
        tabs.push({key,sha,title,series,name,lesson,path,slides,sample:t.file?.sample,
          at:live?view.where():t.at,zoom:live?view.zoom:t.zoom,draft:draft(key)});
      }
      return {tabs,active:current?.key,home:atHome};
    },
    async restore(state,resolve) {
      if(items.size)return;
      let missing=0;
      for(const t of state.tabs){
        if(!await resolve(t)){missing++;continue;}
        items.set(t.key,t);
      }
      paint();
      const target=items.get(state.active)||items.values().next().value;
      if(target)await visit(target);
      if(state.home && current)home();
      return missing;
    },
    show(d, title, series, home) {
      const id = key(d), t = items.get(id) || { key:id };
      if (t.sha !== d.sha256) { delete t.at; delete t.zoom; delete t.navigation; delete t.metrics; delete t.left; }
      Object.assign(t, { sha:d.sha256, name:d.name, title, series, path:d.path, handle:d.handle,
        lesson:d.kind === 'lesson' ? { id:d.id, kind:d.set.kind } : null,slides:!!d.slides,
        file:d.handle || d.path ? null : d.tabFile });
      items.set(id,t); current=t; atHome=home; paint();
    },
    /** `left`: how the panel and the highlights were, kept in this window only. */
    remember(d, view, navigation, left) {
      if (current?.key !== key(d)) return;
      current.left = left;
      if (view.doc !== d) return;
      current.at = view.where(); current.zoom = view.zoom;
      current.navigation=navigation;current.metrics=view.metrics;
    },
    saved(d) { const t = items.get(key(d)); return t?.sha === d.sha256 ? t : null; },
    /** Tabs that are not open, with highlights that are not in their PDF. */
    unsaved: () => [...items.values()].filter(t => t !== current && t.left?.unsaved),
    visit,
    shortcut(e) {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.repeat || !items.size || document.querySelector('dialog[open]')) return false;
      if (e.code === 'KeyT' && !e.shiftKey) home();
      else if (e.code === 'KeyW' && !e.shiftKey && atHome) current ? back() : visit([...items.values()].at(-1)); // only this page: the documents stay open
      else if (e.code === 'KeyW' && !e.shiftKey && items.size > 1) remove(current);
      else if (e.key === 'Tab' && (items.size > 1 || !current)) {
        const all = [...items.values()];
        visit(all[(all.indexOf(current) + (e.shiftKey ? -1 : 1) + all.length) % all.length]);
      } else return false;
      return true;
    }
  };
}
