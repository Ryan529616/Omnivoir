// Papers that plugins propose. What is surprising in one comes first and large, its title after it: a few on the start page above the recent files,
// all of them in a list. The plugins only give the words, everything here is drawn by the reader. Choosing a new list goes on in the server.
import { api } from './api.js';
import { esc, icon } from './render.js';
import { dayOf } from './lang.js';

const FEW = 3, MARKS = { read: '讀過', liked: '多來點這種', dismissed: '不感興趣' };
const when = d => { const at = new Date(d + 'T00:00'), ago = Math.round((new Date().setHours(0, 0, 0, 0) - at) / 864e5); return ago === 0 ? '今天挑的' : ago === 1 ? '昨天挑的' : `${dayOf(at)}挑的`; };
/** @param {object} o  from app.js: open(file) for {arxiv, name, path}, all() to see the whole list, settings(), model() in the menu now, changed(), toast, did */
export function setupPapers(o) {
  let l = [], from = [], job = null, first = 0, busy = '', loading = null, timer = 0;
  const me = { load: () => load(), look, pane, paint, few, press, changed: () => o.changed(), get any() { return from.length > 0; } };
  const live = () => l.filter(p => p.mark !== 'dismissed'), fresh = () => live().filter(p => p.mark !== 'read'), running = () => job?.state === 'busy';

  const load = () => loading ??= get().finally(() => { loading = null; });
  async function get() { try { const r = await api('papers'); l = r.rows; from = r.from; job = r.job; watch(); } catch (e) { console.warn(e); } return me.any; } // when it does not answer, what was there stays

  /* ---------- the list ---------- */
  const row = p => `<div class="ri pk" data-v="${esc(p.id)}" data-look="papers"><button type="button" data-pk="show"><span><b>${esc(p.hook)}</b><small><i lang="en">${esc(p.title)}</i>${esc(p.venue)}</small></span>${p.mark === 'read' ? '<time>讀過</time>' : ''}</button></div>`;
  /** What is on, or how far it is, for each plugin. */
  function bar(f) {
    const mine = job?.from === f.id && job, name = from.length > 1 ? `<b>${esc(f.name)}</b>` : '', set = f.settings ? `<button type="button" class="sq" data-pk="set" aria-label="${esc(f.name)} 的設定" title="${esc(f.name)} 的設定">${icon('set')}</button>` : '';
    if (f.error) return `<div class="pkb">${name}<span class="fg" role="alert">${esc(f.error)}</span><button type="button" class="ln" data-pk="again">再試一次</button></div>`;
    if (mine?.state === 'busy') return `<div class="pkb" data-job>${name}<span role="status">${esc(mine.text) || '準備中…'}</span><button type="button" class="ln" data-pk="stop">停止</button><progress max="1" value="${mine.part || 0}" aria-label="挑論文的進度"></progress></div>`;
    if (f.needs) return `<div class="pkb">${name}<p>先告訴它你追哪些領域，才知道要挑什麼。</p><button type="button" class="pri" data-pk="set">去設定</button></div>`;
    return `<div class="pkb">${name}<button type="button" class="ln" data-pk="more" data-from="${esc(f.id)}"${running() ? ' disabled' : ''}>${l.some(p => p.id.startsWith(f.id + ':')) ? '再挑一批' : '挑第一批'}</button>${set}${mine?.state === 'failed' ? `<span class="fg" role="alert">上次沒有挑完：${esc(mine.error)}</span>` : f.note ? `<small>${esc(f.note)}</small>` : ''}</div>`;
  }
  /** The whole list, the latest first; what was read goes to the end. */
  function pane() {
    const now = fresh(), days = new Set(now.map(p => p.day)).size > 1; let day = null;
    return from.map(bar).join('') + now.map(p => { const head = days && p.day && p.day !== day ? `<h3 class="pkd">${when(p.day)}</h3>` : ''; day = p.day; return head + row(p); }).join('') + live().filter(p => p.mark === 'read').map(row).join('') + (l.length && !live().length ? '<p class="by none">這些都看過了。</p>' : '');
  }
  function paint(el) { const f = el.contains(document.activeElement) && document.activeElement, was = f && [f.dataset.pk, f.closest('[data-v]')?.dataset.v].join(); el.innerHTML = pane(); el.onclick = e => { press(e.target.closest('button')); }; if (f) [...el.querySelectorAll('button')].find(b => [b.dataset.pk, b.closest('[data-v]')?.dataset.v].join() === was)?.focus({ preventScroll: true }); }
  /** The few above the recent files. None once all of them were read or put away. */
  function few() {
    const f = fresh(); if (!f.length) return ''; if (first >= f.length) first = 0;
    return `<div class="rh"><h2>換點有意思的</h2>${f.length > FEW ? '<button type="button" class="ln" data-pk="next">換一批</button>' : ''}</div><div class="rl">${f.slice(first, first + FEW).map(row).join('')}</div><button type="button" class="nx" data-pk="all">看全部</button>`;
  }
  function look(e) {
    const p = l.find(x => x.id === e.dataset.v); if (!p) return null;
    const get = p.arxiv ? `<button type="button" class="pri" data-pk="open" title="從 arXiv 下載，存在閱讀器的資料夾"${busy ? ' disabled' : ''}>${busy === p.id ? '下載中…' : '讀全文'}</button>` : p.url ? `<button type="button" class="pri" data-pk="site" title="下載後把 PDF 拖進來讀">${p.place ? `到 ${esc(p.place)} 讀全文` : '到出版社讀全文'}</button>` : '';
    return { press: x => { press(x.target.closest('button'), p); }, tell: `<div data-v="${esc(p.id)}"><p>${esc(p.venue)}</p><h2>${esc(p.hook)}</h2><p class="why">${esc(p.why)}</p><div class="ws">${get}${Object.entries(MARKS).map(([k, t]) => `<button type="button" class="ln" data-pk="${k}" aria-pressed="${p.mark === k}">${t}</button>`).join('')}</div>${p.arxiv || !p.url ? '' : `<p class="fn">${p.free ? '出版社免費提供。' : '可能要用學校或公司的權限下載。'}下載後把 PDF 拖進來就能讀。</p>`}<div class="org"><b lang="en">${esc(p.title)}</b><p>${esc(p.authors)}</p>${p.abstract ? `<details><summary>原文摘要</summary><p class="abs" lang="en">${esc(p.abstract)}</p></details>` : ''}</div></div>` };
  }

  /* ---------- what is pressed ---------- */
  /** A button of a list, of the few, or of the paper on the right. True when it was one of these. The first press on a row only shows it and never comes here, see home.js; the second one opens what can be read here. */
  function press(b, p) {
    const what = b?.dataset.pk; if (!what) return false;
    if (what === 'show') { const q = l.find(x => x.id === b.closest('[data-v]').dataset.v); if (q?.arxiv) act('open', q, b); } else if (what === 'all') o.all(); else if (what === 'next') { first += FEW; o.changed(); } else if (what === 'set') o.settings(); else if (what === 'again') { b.disabled = true; load().then(o.changed); } else act(what, p, b);
    return true;
  }
  async function act(what, p, b) {
    try {
      if (what === 'more') { b.disabled = true; job = (await api('papers/more', { from: b.dataset.from, model: o.model() })).job; o.changed(); return watch(); }
      if (what === 'stop') { b.disabled = true; await api('papers/stop', {}); return; }
      if (what === 'site') { window.open(p.url, '_blank', 'noopener,noreferrer'); return void await api('papers/opened', { id: p.id }); }
      if (what === 'open') { if (busy) return; busy = p.id; o.changed(); try { await o.open(await api('papers/pdf', { id: p.id })); } finally { busy = ''; o.changed(); } return; }
      b.disabled = true; const was = p.mark, now = was === what ? null : what; await put(p, now);
      o.did(now ? `已標為「${MARKS[now]}」。` : `已取消「${MARKS[was]}」。`, () => put(p, was).catch(x => o.toast(x.message)));
    } catch (x) { b.disabled = false; o.toast(x.message); }
  }
  async function put(p, mark) { await api('papers/mark', { id: p.id, mark }); await loading; await load(); o.changed(); }

  /* ---------- a new list on its way ---------- */
  function watch() { if (running() && !timer) timer = setTimeout(ask, 1200); }
  async function ask() {
    timer = 0; const was = job; try { job = (await api('papers/job')).job; } catch { return watch(); }
    if (running()) { for (const e of document.querySelectorAll('[data-job]')) { const s = e.querySelector('[role=status]'); if (job.text && s.textContent !== job.text) s.textContent = job.text; e.querySelector('progress').value = job.part || 0; } return watch(); }
    await loading; await load(); o.changed(); if (!job || job.n !== was?.n) return;
    if (job.state === 'done') { if (job.added) o.toast(`挑好了，有 ${job.added} 篇新的。`, '去看', o.all); else o.toast('這次沒有挑到讓人意外的。'); } else o.toast(job.state === 'stopped' ? '已停止，這一次沒有留下結果。' : `沒有挑完：${job.error}`);
  }
  return me;
}
