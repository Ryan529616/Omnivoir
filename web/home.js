// The start page once there is something to go back to: lists on the left, one at a time, and on the right the conversation with the agent (desk.js).
// Pressing a file shows it there in place of the conversation; pressing it again, or its button, opens it. Before the first file there is only the frame to drop one in (`.st` in index.html).
import { esc } from './render.js';

const $ = i => document.getElementById(i);
/** @param {[string,string][]} tabs  id of the section that holds a list, and its name; those that `has` was told about are shown */
export function setupHome(tabs) {
  const page = $('empty'), home = $('home'), list = $('hlist'), bar = $('htabs'), pre = $('pre'), show = $('show'), has = {}, looks = {};
  let tab = tabs[0][0], want = '', key = '', at = 0, seq = 0, press = null, html = '', held = '';
 
  const me = { has: tell, look: (id, fn) => { looks[id] = fn; }, to, fresh, show: r => choose(r), talk, anew, get shows() { return !pre.hidden; }, get tab() { return tab; }, get on() { return page.classList.contains('back'); } };
  const rows = () => [...$(tab).querySelectorAll('[data-v]')].filter(r => r.offsetParent), hit = r => r.querySelector('button:not([data-fold])');

  /** `what`: which lists there are, by id. A list that is not enough to leave the first page for has the value 0. */
  function tell(what) {
    Object.assign(has, what); const back = Object.values(has).some(v => v), was = me.on; page.classList.toggle('back', back); home.hidden = !back; page.querySelector('.st').hidden = back;
    if (back !== was) { // the same button, message and card, at their place in either page
      const lead = page.querySelector('.lead'), st = page.querySelector('.st'); (back ? $('hopen') : lead).append($('bOpen2'), $('emsg')); (back ? $('desk') : st).prepend($('ready')); }
    const l = tabs.filter(([id]) => has[id] !== undefined && has[id] !== false); if (l.length) tab = (l.find(([id]) => id === want) || l.find(([id]) => has[id]) || l[0])[0]; // the lists arrive one after another
    const names = l.map(([id, t]) => `<button type="button" role="tab" data-h="${id}" aria-controls="${id}" aria-selected="${id === tab}">${esc(t)}</button>`).join(''); if (bar.innerHTML !== names) { const f = bar.contains(document.activeElement); bar.innerHTML = names; if (f) bar.querySelector('[aria-selected=true]').focus(); }
    bar.hidden = l.length < 2; for (const [id] of tabs) $(id).hidden = !(back && id === tab && has[id] !== undefined && has[id] !== false); fresh();
  }
  function to(id) { want = id; if (has[id] === undefined || has[id] === false || id === tab) return; talk(); at = 0; list.scrollTop = 0; tell({}); me.turned?.(id); }
  /** The start page is opened again, with the conversation; only what several lessons say about one thing stays, to go on from. The lists stay where they were, the recent files start from the top. */
  function anew() { if (!show.querySelector('.cs')) talk(); if (tab === 'recent') { at = 0; list.scrollTop = 0; } }
  list.addEventListener('click', () => { want = tab; }); // what was used last is what the page comes back to, also when it was the only list and had no tab
  bar.onclick = e => { const b = e.target.closest('[data-h]'); if (b) to(b.dataset.h); };
  bar.onkeydown = e => { const l = [...bar.children], d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!d) return; const b = l[(l.indexOf(document.activeElement) + d + l.length) % l.length]; to(b.dataset.h); bar.querySelector('[aria-selected=true]').focus(); };

  /* ---------- the file on the right ---------- */
  const mark = row => { for (const r of list.querySelectorAll('.now')) if (r !== row) r.classList.remove('now'); row?.classList.add('now'); };
  async function put(row) {
    const my = ++seq, v = await looks[row.dataset.look || tab]?.(row); if (my !== seq) return; const next = v ? `${v.leaf ? `<button type="button" class="hpic" data-open tabindex="-1" aria-label="${esc(v.open)}">${v.leaf}</button>` : ''}<div class="habt">${v.tell}</div>` : ''; press = v?.press; show.className = v?.leaf ? 'has' : ''; show.hidden = !v;
    if (next === html) return; html = next; const f = (show.contains(document.activeElement) || document.activeElement === document.body) && held; show.innerHTML = next; pre.scrollTop = 0; if (f) (show.querySelector(f) || show.querySelector('button'))?.focus({ preventScroll: true });
  }
  function settle(row) { key = row.dataset.v; at = rows().indexOf(row); mark(row); return put(row); }
  function choose(row) { pre.hidden = false; $('desk').hidden = true; return settle(row); }
  /** Back to the conversation. */
  function talk() { key = ''; mark(null); seq++; html = ''; show.innerHTML = ''; pre.hidden = show.hidden = true; $('desk').hidden = false; }
  /** The list was written again. What was shown stays; when it has gone, the one that took its place is next. */
  function fresh() { if (!me.on || page.hidden || pre.hidden) return; const l = rows(), r = l.find(x => x.dataset.v === key) || l[Math.min(at, l.length - 1)]; if (r) return settle(r); talk(); }
  show.onclick = e => press?.(e);
  // the button that was pressed last: one that is off for a moment loses the focus, and gets it back in what is shown next
  document.addEventListener('focusin', e => { held = show.contains(e.target) ? Object.entries(e.target.dataset).map(([k, x]) => `[data-${k}="${CSS.escape(x)}"]`).join('') : ''; });

  /* ---------- the lists ---------- */
  // the first press shows, and goes no further; the second one is left to the list, which opens the file
  list.addEventListener('click', e => { const r = e.target.closest('[data-v]'); if (!r || r.dataset.v === key || e.ctrlKey || e.metaKey || e.target.closest('button') !== hit(r)) return; e.stopImmediatePropagation(); e.stopPropagation(); want = tab; choose(r); }, true);
  list.addEventListener('keydown', e => {
    const d = { ArrowDown: 1, ArrowUp: -1 }[e.key], r = d && !e.target.matches('input,select') && e.target.closest('[data-v]'); if (!r) return; e.preventDefault(); const l = rows(), n = l[l.indexOf(r) + d]; if (n) { hit(n).focus({ preventScroll: true }); n.scrollIntoView({ block: 'nearest' }); choose(n); }
  });
  return me;
}
