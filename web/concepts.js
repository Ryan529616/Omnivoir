// The lessons of a workspace by concept: which of them speak about it, and what each says, in its own words. The list stands in the place of
// the files of the workspace; the passages stand on the right, and each of them opens its lesson at that place.
import { api } from './api.js';
import { esc, icon, math, txt } from './render.js';

const ROLE = { is: '定義', says: '性質', limits: '限制', example: '例子', uses: '用到', asks: '問題' }, FEW = 12, LINES = 3;

/** @param {object} o  from shelves.js: model(), quiet() in 匿名, lang(), open(lesson, fact), again() to write the list anew, toast */
export function setupConcepts(o) {
  let key = '', docs = [], list = null, apart = false, failed = '', single = false, most = FEW, wide = FEW, run = null; // `list`: null until it has been read. `run`: the lesson that is being read
  const nameOf = d => (o.lang() === 'en' ? d.title?.en : d.title?.zh) || d.title?.zh || d.id, title = id => nameOf(docs.find(d => d.id === id) || { id });
  async function load(ids) {
    const k = ids.join(' '); if (k !== key) { key = k; list = null; docs = []; single = false; most = wide = FEW; }
    try { const r = await api('concepts', { ids }); if (key !== k) return; ({ docs, list, apart } = r); failed = ''; } catch (e) { if (key !== k) return; failed = e.message; } o.again();
  }
  /** One lesson after the other, so that each knows the names the earlier ones have used; at the end all are asked about the names of the others. What is done stays when it is stopped. */
  async function make(ids) {
    if (run) return; if (o.quiet()) return o.toast('匿名時不整理概念。先切回一般。'); const todo = docs.filter(d => !d.at || d.old), ctl = new AbortController(); run = { n: todo.length, i: 0, name: '', ctl };
    try { for (const d of todo) { run.i++; run.name = nameOf(d); o.again(); await api('concepts/make', { id: d.id, ids, model: o.model() }, ctl.signal); if (key === ids.join(' ')) await load(ids); } run.i = 0; o.again(); await api('concepts/link', { ids, model: o.model() }, ctl.signal); if (key === ids.join(' ')) await load(ids); } catch (e) { if (e.code !== 'cancelled') o.toast(e.message); } finally { run = null; o.again(); }
  }

  const row = (c, i) => `<div class="ri ci" data-v="${esc(`c ${c.name} ${c.en}`)}" data-c="${i}"><button type="button"><span><b>${esc(c.name)}</b>${c.en && c.en !== c.name ? `<small>${esc(c.en)}</small>` : ''}</span><time>${c.docs.length > 1 ? `${c.docs.length} 份` : ''}</time></button></div>`;
  /** `ids`: the lessons of the workspace. `others`: how many files in it are none. */
  function html(ids, others) {
    if (key !== ids.join(' ')) { load(ids); return '<p class="by">讀取中…</p>'; } if (failed) return `<p class="by">${esc(failed)}</p>`; if (!list) return '<p class="by">讀取中…</p>';
    const todo = docs.filter(d => !d.at || d.old), done = docs.length - todo.length, both = list.map((c, i) => [c, i]).filter(([c]) => c.docs.length > 1), one = list.map((c, i) => [c, i]).filter(([c]) => c.docs.length === 1);
    const go = run ? `<p class="cx"><span>${run.i ? `整理中 ${run.i} / ${run.n}：${esc(run.name)}` : '正在互相對照…'}</span><button type="button" class="ln" data-cstop>停止</button></p>`
      : !todo.length ? (apart ? '<p class="cx"><span>這幾份還沒互相對照</span><button type="button" class="ln" data-cmake>對照</button></p>' : '') : done || list.length ? `<p class="cx"><span>${todo.some(d => d.old) ? `有 ${todo.length} 份是新的或改過` : `還有 ${todo.length} 份沒整理`}</span><button type="button" class="ln" data-cmake>整理這 ${todo.length} 份</button></p>`
        : `<div class="nil">${icon('map')}<h3>還沒整理概念</h3><p>AI 會讀這 ${todo.length} 份教材，列出裡面的概念，以及每一份怎麼說。顯示的句子都是教材原文。</p><button type="button" class="pri" data-cmake>整理 ${todo.length} 份教材</button></div>`;
    const part = (h, l) => (l.length ? `<h3 class="ch">${h}</h3><div class="rl">${l.map(([c, i]) => row(c, i)).join('')}</div>` : '');
    const rest = !one.length ? '' : both.length && !single ? `<button type="button" class="nx" data-cone>只在一份教材裡的概念，共 ${one.length} 個</button>` : part('只在一份教材裡', one.slice(0, most)) + (one.length > most ? `<button type="button" class="nx" data-cmore>再看一些，還有 ${one.length - most} 個</button>` : '');
    return go + part(`兩份以上都提到，共 ${both.length} 個`, both.slice(0, wide)) + (both.length > wide ? `<button type="button" class="nx" data-cwide>再看一些，還有 ${both.length - wide} 個</button>` : '') + rest + (others ? `<p class="by">這裡還有 ${others} 份不是教材，目前只整理教材。</p>` : '');
  }

  const rich = s => txt(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>'); // the bold words of a lesson
  const inLang = x => (o.lang() === 'en' ? x.en : x.zh);
  const says = (id, x) => `<button type="button" class="cp" data-l="${esc(id)}" data-f="${esc(x.f)}" title="打開教材，跳到這一段"><i>${ROLE[x.role] || ''}</i>${x.tex ? `<span class="tex">${math(x.tex, true)}</span>` : `<span>${rich(inLang(x))}</span>`}${x.if ? `<small>條件：${rich(inLang(x.if))}</small>` : ''}</button>`;
  /** What stands on the right for one concept. */
  function look(r) {
    const c = list?.[+r.dataset.c]; if (!c) return null; const more = [c.en !== c.name && c.en, ...c.also].filter(Boolean);
    return {
      press: e => { const b = e.target.closest('button'); if (!b) return; if ('cm' in b.dataset) { const next = b.nextElementSibling; next.hidden = false; b.remove(); return next.querySelector('button').focus({ preventScroll: true }); } if (b.dataset.f) o.open(b.dataset.l, b.dataset.f, e); },
      tell: `<h2>${esc(c.name)}</h2>${more.length ? `<p class="fn">${esc(more.join('、'))}</p>` : ''}${c.docs.map(d => `<section class="cs"><h3>${esc(title(d.id))}</h3>${d.says.slice(0, LINES).map(x => says(d.id, x)).join('')}${d.says.length > LINES ? `<button type="button" class="ln" data-cm>還有 ${d.says.length - LINES} 段</button><div hidden>${d.says.slice(LINES).map(x => says(d.id, x)).join('')}</div>` : ''}</section>`).join('')}`,
    };
  }
  /** True when the button that was pressed is one of these. */
  function click(b, ids) {
    const s = b.dataset; if ('cmake' in s) make(ids); else if ('cstop' in s) run?.ctl.abort(); else if ('cone' in s) { single = true; o.again(); } else if ('cmore' in s) { most += FEW; o.again(); } else if ('cwide' in s) { wide += FEW; o.again(); } else return false; return true;
  }
  return { html, look, click, stale: () => { key = ''; } };
}
