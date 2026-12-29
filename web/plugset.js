// 設定 › 插件: what is installed, the small form of each, and taking a new one in. All words of a plugin are text here, never markup.
import { api } from './api.js';
import { esc } from './render.js';

/** @param {object} o  from settings.js: q(selector), on() whether the page shows this, paint, say(problem), told(text), place and row to draw with; changed() for the lists */
export function setupPlugs(o) {
  let list = null; const forms = new Map();
  const me = { html, click, change, reset() { list = null; forms.clear(); } };
  const show = () => { if (o.on()) o.paint(); }, one = id => list.find(x => x.id === id);
  async function load() { try { list = (await api('plugins')).list; } catch (e) { list = []; o.say(e.message); } show(); for (const p of list) form(p); }
  async function form(p) { if (!p.on || p.broken || !p.gives.includes('settings')) return; try { forms.set(p.id, (await api('plugins/form', { id: p.id })).form); } catch (e) { p.trouble = e.message; } show(); }

  const field = (p, f) => {
    const at = `data-pf="${esc(p.id)} ${esc(f.key)}"`, help = f.help && esc(f.help);
    if (f.kind === 'text') return o.row(esc(f.label), help, `<textarea rows="3" ${at} maxlength="${f.most}" aria-label="${esc(f.label)}">${esc(f.value)}</textarea>`, 'wide');
    if (f.kind === 'choice') return o.row(esc(f.label), help, `<select class="pick" ${at} aria-label="${esc(f.label)}">${f.options.map(x => `<option value="${esc(x.id)}"${f.value === x.id ? ' selected' : ''}>${esc(x.label)}</option>`).join('')}</select>`);
    return o.row(esc(f.label), help, `<div class="mg">${f.options.map(x => `<label class="mi"><input type="checkbox" ${at} value="${esc(x.id)}"${f.value.includes(x.id) ? ' checked' : ''}><span><b>${esc(x.label)}</b></span></label>`).join('')}</div>`, 'wide');
  };
  const plugin = p => `<section class="plg"><h3>${esc(p.name)}${p.version ? `<span class="tg">${esc(p.version)}</span>` : ''}<input type="checkbox" role="switch" class="tog" data-pon="${esc(p.id)}" aria-label="${esc(p.name)}"${p.on ? ' checked' : ''}></h3>
    ${p.about ? `<p class="lead2">${esc(p.about)}</p>` : ''}${p.trouble ? `<p class="fg" role="alert">${esc(p.trouble)}</p>` : ''}${p.on ? (forms.get(p.id) || []).map(f => field(p, f)).join('') : ''}
    <details data-o="${esc(p.id)}"><summary>它會送出什麼、放在哪裡</summary>${p.sends ? `<p class="lead2">${esc(p.sends)}</p>` : ''}<dl class="dirs"><dt>插件</dt><dd>${esc(p.folder)}</dd><dt>它存的資料</dt><dd>${esc(p.data)}</dd></dl><button type="button" class="ln" data-act="pl-off" data-id="${esc(p.id)}">移除</button></details></section>`;
  function html() {
    if (!list) { load(); return '<p class="lead2">讀取中…</p>'; }
    return `<p class="lead2">插件是另外裝的程式，跟著 KG Reader 啟動和結束。它在你的電腦上執行，也能連網，所以只裝你信得過的。它只有在你按下按鈕時，才能用你選的模型。</p>${list.map(plugin).join('')}
      ${o.row(list.length ? '再裝一個' : '裝一個插件', '選插件的資料夾，裡面有 kgr-plugin.json。', o.place('plf', '插件資料夾', '例如 D:\\Plugins\\papers', '', 'pl-add', '裝上'), 'wide')}`;
  }
  /** True when the button was one of these. */
  async function click(b) {
    const what = b.dataset.act;
    if (what === 'pl-add') { const f = o.q('#plf'), v = f.value.trim(); if (!v) { f.focus(); return true; } b.disabled = true; b.textContent = '啟動中…'; try { const r = await api('plugins/add', { folder: v }); list = r.list; show(); o.told(`${one(r.added).name} 裝上了。`); o.changed(); await form(one(r.added)); } catch (e) { b.disabled = false; b.textContent = '裝上'; o.say(e.message); } return true; }
    if (what === 'pl-off') {
      if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = '確定移除'; b.classList.add('fg'); return true; } const { name } = one(b.dataset.id);
      try { list = (await api('plugins/remove', { id: b.dataset.id })).list; forms.delete(b.dataset.id); show(); o.told(`${name} 移除了，它存的資料還在原處。`); o.changed(); } catch (e) { o.say(e.message); } return true;
    }
    return false;
  }
  /** True when what was changed belongs to a plugin. */
  async function change(el) {
    if (el.dataset.pon) { const id = el.dataset.pon; el.disabled = true; try { list = (await api('plugins/change', { id, on: el.checked })).list; show(); o.changed(); form(one(id)); } catch (e) { el.checked = !el.checked; el.disabled = false; o.say(e.message); } return true; }
    if (!el.dataset.pf) return false; const [id, key] = el.dataset.pf.split(' ');
    const value = el.type === 'checkbox' ? [...o.q('.pb').querySelectorAll(`[data-pf="${el.dataset.pf}"]`)].filter(x => x.checked).map(x => x.value) : el.value;
    try { forms.set(id, (await api('plugins/fill', { id, key, value })).form); o.say(''); o.changed(); } catch (e) { o.say('沒有存下來：' + e.message); } return true;
  }
  return me;
}
