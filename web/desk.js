// The start page: one big box, and behind it the user's own agent. It answers, finds files and writes lessons, and shows on the way what it does.
// The work goes on in the server (server/desk.mjs): the reader may open another file meanwhile, or load the page again.
import { api, stream } from './api.js';
import { md, plain } from './md.js';
import { esc, icon, stepsHtml, askHtml, didHtml, toolNow, modelName, fitTex } from './render.js';
import { begin, hear } from './desk-job.js';
import { offerLesson } from './teach.js';
import { lessonReference } from './lesson-reference.js';

const $ = i => document.getElementById(i), FEW = 4, LAST = 6; // of what was asked before and of the steps of a long piece of work, how many are in view
const EDS = { textbook: '課本版', paper: '論文版', slides: '投影片版', base: '底稿' };
const span = ms => (ms < 90000 ? `${Math.max(0, Math.round(ms / 1000))} 秒` : ms < 5400000 ? `${Math.round(ms / 60000)} 分鐘` : `${(ms / 3600000).toFixed(1)} 小時`);

/**
 * @param {object} o  from app.js: model(), label(id), who(id), soft(id) whether the agent could be told to judge by itself, allowed(level), near() files opened lately, lesson(id, kind), file(path) or null, toast, did, flag,
 *                    copy, day, enters(e), draft: {get,set}, hint, quiet() is 匿名 on, seen() is the start page in view, home() goes there, made() a lesson was written, changed() something began or ended, ended()
 */
export function setupDesk(o) {
  const root = $('desk'), log = $('dlog'), box = $('dq'), form = $('dask'), old = $('dold');
  const talks = new Map(); let now = null, past = [], all = false, follows = true, drawn = 0, later = 0;
  const me = { shown, open, anew: () => { show(null); box.focus({ preventScroll: true }); refresh(); }, fresh: composer, say, get busy() { return [...talks.values()].some(t => t.job); } };
  me.snapshot=()=>now?.workspace && (box.value || evidence.pending) ? null : {id:now?.turns.length?now.id:undefined,draft:box.value};
  me.restore=async state=>{
    if(state.id)await open(state.id);
    box.value=state.draft;composer();grow();
  };

  const en=document.documentElement.lang.startsWith('en'), word=(zh,english)=>en?english:zh;
  const target=document.createElement('section');
  target.id='lessonTarget';target.hidden=true;
  const caption=document.createElement('strong'), notice=document.createElement('small'), exit=document.createElement('button');
  exit.type='button';exit.className='ln';exit.textContent=word('退出編教材','Exit lesson mode');
  exit.onclick=()=>me.anew();
  target.append(caption,exit,notice);
  const evidence=lessonReference(target,box,word,o.toast);
  $('dhi').after(target);
  const valid=t=>{
    if (!t?.workspace) return true;
    const current=o.workspace?.();
    return !!o.canTeach() && current?.id===t.workspace.id && current.name===t.workspace.name;
  };
  const scopeWarning=word('請回到原工作區並使用一般問答，或退出編教材。','Return to the selected workspace in standard mode, or exit lesson mode.');
  const newId=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,8);
  const options=document.createElement('div'), author=document.createElement('button');
  options.id='deskOptions';form.append(options);
  author.type='button';author.dataset.author='';options.append(author);
  author.onclick=()=>{
    const workspace=o.workspace?.();
    if (!workspace) return;
    if (!o.canTeach()) return o.toast(word('請先切回一般問答並停用其他專案來源。','Return to standard mode and turn off other project sources first.'));
    show({id:newId(),workspace,turns:[]});
    box.focus({preventScroll:true});
  };
  me.workspaceChanged=current=>{
    if (now?.workspace && (now.workspace.id!==current?.id || now.workspace.name!==current?.name)) show(null);
    else updateDestination();
  };
  function updateDestination(){
    const ws=o.workspace?.();
    author.hidden=!ws||!!now?.workspace;
    if (author.hidden) return;
    const label=word(`在「${ws.name}」編教材`,`Create a lesson in “${ws.name}”`);
    author.title=word('另開教材對話，一般對話的草稿會保留。','Start a separate lesson chat. Your current draft stays here.');
    if (author.textContent!==label) author.innerHTML=icon('shelf')+'<span>'+esc(label)+'</span>';
  }
  function saveDraft(){
    if (now?.workspace) now.localDraft=box.value;
    else o.draft.set(box.value);
  }

  /* ---------- what is on screen ---------- */
  function lessonHtml(l) {
    const eds = Object.keys(EDS).filter(k => l.kinds?.[k] !== undefined), list = eds.length ? eds : ['base'];
    return `<div class="lc"><span class="hcov bk0" aria-hidden="true"></span><div><b>${esc(l.title?.zh || l.id)}</b><small>${l.fresh ? '新的教材' : '改過的教材'}，底稿有 ${l.facts} 條${l.errors ? `，<span class="fg">還有 ${l.errors} 處沒通過檢查</span>` : ''}</small>
      <p>${list.map((k, i) => `<button type="button" class="${i ? 'ln' : 'pri'}" data-les="${esc(l.id)}" data-kind="${k}">打開${EDS[k]}</button>`).join('')}</p></div></div>`;
  }
  const filesHtml = l => (l?.length ? `<p class="dfs">${l.map(f => (o.file ? `<button type="button" class="ln" data-file="${esc(f.path)}" title="${esc(f.path)}">${icon('doc')}<span>${esc(f.name)}</span></button>` : `<span class="tg" title="${esc(f.path)}">${esc(f.name)}</span>`)).join('')}</p>` : '');
  const ends = { you: '已停止。做到這裡的都還在，要它接著做就說「繼續」。', closed: 'Omnivoir 在它做完之前關掉了。要它接著做就說「繼續」。' };
  const turnHtml = t => `<div class="u">${esc(t.question)}</div><div class="a" data-t="${esc(t.id)}">${didHtml(t)}<div class="md">${md(t.answer, () => '', true)}</div>${(t.lessons || []).map(lessonHtml).join('')}${filesHtml(t.files)}${t.stopped ? `<div class="er">${icon('warn')}<p>${t.stopped === 'failed' ? esc(t.error) : ends[t.stopped]}</p><button type="button" class="ln" data-go="${esc(t.id)}">${t.stopped === 'failed' ? '重試' : '繼續'}</button></div>` : ''}
    <p class="df">${t.answer ? `<button type="button" class="sq" data-copy aria-label="複製" title="複製">${icon('copy')}</button>` : ''}<span>${esc(t.stopped ? o.label(t.model) : modelName(t.model))}${t.ms ? `，${span(t.ms)}` : ''}</span></p></div>`;
  const jobHtml = j => `<div class="u">${esc(j.q)}</div><div class="a job"><div class="dst"></div><div class="md live"></div><div class="asks"></div><div class="dls"></div><p class="wait"><span>${esc(o.label(j.model))} <span class="stage"></span>… <span class="since" data-t0="${j.t0}">${span(Date.now() - j.t0)}</span></span></p></div>${j.wait.map(q => `<div class="u q">${esc(q)}</div>`).join('')}`;
  function pastHtml() {
    const l = past.filter(t => t.id !== now?.id), few = all ? l : l.slice(0, FEW); if (!l.length) return '';
    return `<h2>先前的對話</h2>${few.map(t => `<div class="dr"><button type="button" data-talk="${t.id}">${t.running || talks.get(t.id)?.job ? '<i class="spin"></i>' : icon('ask')}<span>${esc(t.title)}</span><time>${esc(o.day(Date.parse(t.at)))}</time></button><button type="button" class="sq" data-del="${t.id}" aria-label="刪除這段對話" title="刪除這段對話">${icon('close')}</button></div>`).join('')}${l.length > few.length ? `<button type="button" class="nx" data-all>其他 ${l.length - few.length} 段</button>` : ''}`;
  }
  function paint() {
    const t = now, on = !!t && !!(t.turns.length || t.job || t.err); root.classList.toggle('on', on); $('dhi').hidden = on; old.hidden = on; if (!on) old.innerHTML = pastHtml();
    $('bTalk').hidden = !on;
    const seen = [...log.querySelectorAll('details.did')].map(d => d.open), y = log.scrollTop;
    log.innerHTML = on ? `<div class="din">${t.turns.map(turnHtml).join('')}${t.job ? jobHtml(t.job) : ''}${t.err ? `<div class="er" role="alert">${icon('warn')}<p>${esc(t.err)}</p><button type="button" class="ln" data-again>再接上</button></div>` : ''}</div>` : '';
    [...log.querySelectorAll('details.did')].forEach((d, i) => { if (seen[i]) d.open = true; }); fitTex(log); log.scrollTop = y; fill(); composer(); grow();
  }
  const doing = j => { const s = j.steps.findLast(x => x.tool && x.ok === undefined); return j.asks.length ? '在等你允許' : j.text ? '正在回答' : s ? toolNow(s.tool) : j.steps.length ? '正在做' : '正在想'; };
  /** Steps, permission questions, the lesson so far and the text of the running answer. A button that is there already is not taken away under the mouse. */
  function fill() {
    const j = now?.job, e = log.querySelector('.job'); if (!j || !e) return;
    const put = (c, h) => { const x = e.querySelector(c); if (x.was !== h) { const open = x.querySelector('details')?.open; x.innerHTML = h; x.was = h; if (open) x.querySelector('details').open = true; } };
    const n = Math.max(0, j.steps.length - LAST); put('.dst', `${n ? `<details class="did"><summary>前面 ${n} 步</summary><ol class="steps">${stepsHtml(j.steps.slice(0, n))}</ol></details>` : ''}<ol class="steps">${stepsHtml(j.steps.slice(n))}</ol>`);
    put('.asks', j.asks.map(a => askHtml(a, o.who(j.model), o.soft(j.model))).join(''));
    put('.dls', j.lessons.map(l => `<p class="lp">${icon('book')}<span><b>${esc(l.title?.zh || l.id)}</b>：${[l.facts && `底稿 ${l.facts} 條`, ...Object.entries(l.kinds).map(([k, n]) => `${EDS[k]} ${n} 段`)].filter(Boolean).join('，') || '剛開始寫'}</span></p>`).join(''));
    e.querySelector('.stage').textContent = doing(j); text();
  }
  /** The text so far, at most eight times a second. */
  function text() {
    const j = now?.job, e = log.querySelector('.job .live'), wait = 120 - (Date.now() - drawn); if (!j || !e) return; if (wait > 0) { clearTimeout(later); later = setTimeout(text, wait); return; }
    drawn = Date.now(); e.innerHTML = md(j.text, () => '', true); fitTex(e); if (follows) log.scrollTop = 1e7;
  }
  log.addEventListener('scroll', () => { follows = log.scrollHeight - log.scrollTop - log.clientHeight < 60; }, { passive: true });
  setInterval(() => { for (const e of root.querySelectorAll('.since')) e.textContent = span(Date.now() - e.dataset.t0); }, 1000);
  function composer() {
    updateDestination();
    target.hidden=!now?.workspace;
    if (!target.hidden) {
      caption.textContent=word('教材工作區 · ','Lesson workspace · ')+now.workspace.name;
      notice.textContent=word('Agent 可查閱此處由它編寫的教材，不附最近檔案與作答。保存前可預覽章節。','The agent can inspect lessons created here. No recent files or attempts. Review the outline before saving.');
    }
    const j = now?.job, full = !!box.value.trim(), act = j && !full ? '停止' : j ? '排在後面' : '送出'; $('dgo').innerHTML = icon(j && !full ? 'stop' : 'send') + `<span class="vh">${act}</span>`; $('dgo').title = act;
    box.placeholder = j && now.workspace ? word('正在編教材，完成後可要求修改某一節','Preparing a lesson. You can revise a section when it is ready.') :
      j ? '先寫下一件事，會排在後面' : now?.turns.length ? '接著說' : now?.workspace ? word('想學什麼？例如「用圖解釋二次函數的區間最值，再讓我練一題」','Describe a topic or a section to revise…') : o.hint; $('dnote').hidden = !o.quiet();
    if(now?.workspace && j){ $('dgo').title = word('停止','Stop'); $('dgo').innerHTML=icon('stop'); $('dgo').ariaLabel=$('dgo').title; }
    else $('dgo').removeAttribute('aria-label');
    $('lessonEvidence').hidden=!!j;
  }
  function grow() { if (!box.offsetParent) return; box.style.height = 'auto'; box.style.height = box.scrollHeight + 2 + 'px'; }

  /** Words that a button elsewhere has for the agent: into the box of a new conversation, to be read and sent by the user. */
  function say(text) { show(null); box.value = [box.value.trim(), text].filter(Boolean).join('\n'); o.draft.set(box.value); composer(); grow(); box.focus({ preventScroll: true }); box.setSelectionRange(box.value.length, box.value.length); refresh(); }

  /* ---------- a conversation ---------- */
  const show = t => {
    if (t!==now && now?.workspace) {
      // An offer cannot follow the reader into a different project or conversation.
      const offer=log.querySelector('.teach-offer[data-offer]');
      if (offer && !offer.querySelector('.pri')?.disabled)
        void api('teaching/respond',{offer:offer.dataset.offer,action:'decline'}).catch(()=>{});
    }
    if (t!==now) evidence.reset();
    if (t?.workspace || now?.workspace) {
      saveDraft();
      box.value = t?.workspace ? t.localDraft || '' : o.draft.get();
    }
    now = t; follows = true; paint(); log.scrollTop = 1e7; };
  /** What waits behind the running answer: what the server knows of, and what is still on its way there. */
  const lined = t => { const known = [t.job.q, ...t.job.wait]; return [...t.job.wait, ...(t.sent || []).filter(q => { const i = known.indexOf(q); if (i >= 0) known.splice(i, 1); return i < 0; })]; };
  /** One line of a running answer. Those of a conversation that is not on screen are kept as well. */
  function take(t, j) {
    if(j.teaching) {
      const target=log.querySelector('.job');
      if(!target||!inView(t)||!valid(t))return void api('teaching/respond',{offer:j.teaching.offer,action:'decline'}).catch(()=>{});
      offerLesson(target,j.teaching,o,()=>inView(t)&&target.isConnected&&valid(t));
      log.scrollTop=1e7;return;
    }
    if(j.teachingClosed){log.querySelector('[data-offer="'+CSS.escape(j.teachingClosed)+'"]')?.remove();return;}
    if (j.talk) return ended(t, j.talk); if (j.turn) { t.turns.push(j.turn); return told(t, j.turn); }
    if (!t.job) t.job = begin('', '', ''); hear(t.job, j); if (j.job) t.job.t0 = Date.parse(j.job.at); if (j.job || j.wait) t.job.wait = lined(t);
    if (j.ask) { o.flag(); if (!inView(t)) o.toast(`${o.who(t.job.model)} 要你允許才能繼續。`, '去看', () => goTo(t)); }
    if (now !== t) return; if (j.job || j.wait) { const f = follows; paint(); if (f) log.scrollTop = 1e7; } else if (j.delta) { if (t.job.text.length === j.delta.length) fill(); else text(); } else { fill(); if (follows) log.scrollTop = 1e7; }
  }
  const inView = t => now === t && o.seen(), goTo = t => { o.home(); show(t); };
  /** An answer is there. Whoever reads something else meanwhile hears of it, and gets to the new lesson at once. */
  function told(t, turn) {
    const l = turn.lessons?.[0], good = !turn.stopped; if (turn.lessons?.length) o.made(); if (turn.stopped === 'you') return; const name = l?.title?.zh || l?.id;
    o.flag(); if (inView(t)||good&&l&&!l.errors&&o.reading?.(l.id)) return;
    if (good && l) o.toast(l.errors ? `「${name}」寫好了，還有 ${l.errors} 處沒通過檢查。` : `「${name}」寫好了。`, '打開', () => o.lesson(l.id, Object.keys(EDS).find(k => l.kinds[k] !== undefined) || 'base')); else o.toast(good ? '首頁的對話答好了。' : '首頁交代的事沒有做完。', '去看', () => goTo(t));
  }
  function ended(t, talk) {
    const last = talk.turns.at(-1), was = t.turns.length, had = !!t.job; t.turns = talk.turns; t.job = null; t.err = ''; if (had && talk.turns.length > was) told(t, last);
    if (now === t) { const f = follows; paint(); if (f) log.scrollTop = 1e7; } o.changed(); refresh(); o.ended();
  }
  /** Listens to what runs in a conversation until it is done. `body`: what to send, or what gets it. `back`: the words to put back into the box should it not even begin. */
  async function listen(t, path, body, back) {
    let heard = false, go, end; t.begun = new Promise(ok => { go = ok; }); t.over = new Promise(ok => { end = ok; }); o.changed();
    try { await stream(path, typeof body === 'function' ? await body() : body, undefined, j => { heard = true; take(t, j); go(); }); if (t.job) throw new Error('回答中斷了。'); }
    catch (e) { t.job = null; if (!heard && back) { if (now === t && !box.value) { box.value = back; grow(); } if (!t.turns.length && !t.workspace) { talks.delete(t.id); if (now === t) now = null; } o.toast(e.message); } else t.err = e.message; if (now === t || !now) paint(); o.changed(); o.ended(); }
    finally { go(); end(); }
  }
  async function send(q) {
    if (!valid(now)) return o.toast(scopeWarning);
    q = q.trim(); if (!q) return; const t = now || { id:newId(), turns: [] }; now = t; talks.set(t.id, t); follows = true; t.err = '';
    if (t.job) return behind(t, q);
    const model = o.model(); t.job = Object.assign(begin(q, new Date().toISOString(), model), { t0: Date.now() }); paint(); log.scrollTop = 1e7;
    const reference = t.workspace ? evidence.take() : undefined;
    return listen(t, 'desk/ask', async () => ({ id: t.id, question: q, model, teach:o.canTeach(), workspace:t.workspace, reference, near:t.workspace?[]:await o.near() }), q);
  }
  /** Said while the agent is at work. It is sent only once the server has what was said before, so that the order stays; should that have been answered meanwhile, it begins at once. */
  async function behind(t, q) {
    t.job.wait = [...t.job.wait, q]; t.sent = [...(t.sent || []), q]; paint(); log.scrollTop = 1e7; const back = () => { box.value = [box.value.trim(), q].filter(Boolean).join('\n'); saveDraft(); composer(); grow(); }, before = t.begun, model = o.model(); let go; t.begun = new Promise(ok => { go = ok; });
    try { await before; if (t.job) { const over = t.over; if ((await api('desk/more', { id:t.id, question:q, model, workspace:t.workspace, teach:o.canTeach() })).began) { await over; t.job = Object.assign(begin(q, '', model), { t0: Date.now() }); listen(t, 'desk/follow', { id: t.id }); if (now === t) paint(); } } else if (now === t) send(q); else back(); }
    catch (e) { o.toast(e.message); if (t.job) { t.job.wait = t.job.wait.filter(x => x !== q); if (now === t) paint(); } back(); }
    finally { t.sent.splice(t.sent.indexOf(q), 1); go(); }
  }
  async function open(id) {
    let t = talks.get(id); if (t && !t.err) return show(t);
    try { const { talk } = await api('desk/open', { id }); t = { id, turns: talk.turns, workspace:talk.workspace }; talks.set(id, t); if (talk.running) { t.job = Object.assign(begin(talk.turns.at(-1)?.question || '', '', o.model()), { t0: Date.now() }); listen(t, 'desk/follow', { id }); } show(t); } catch (e) { o.toast(e.message); refresh(); }
  }
  async function refresh() { try { past = (await api('desk')).list; } catch { return; } if (!root.classList.contains('on')) old.innerHTML = pastHtml(); }
  let first = true;
  /** The start page comes into view. What still runs from before the page was loaded is listened to again. */
  async function shown() {
    composer(); grow(); if ([document.body, $('bHome')].includes(document.activeElement)) box.focus({ preventScroll: true }); await refresh(); if (!first) return; first = false;
    for (const x of past.filter(t => t.running && !talks.has(t.id))) { const t = { id: x.id, turns: [] }; talks.set(x.id, t); try { const {talk}=await api('desk/open',{id:x.id}); t.turns=talk.turns; t.workspace=talk.workspace; } catch { continue; } t.job = Object.assign(begin('', '', o.model()), { t0: Date.now() }); listen(t, 'desk/follow', { id: x.id }); if (!now) show(t); }
  }

  /* ---------- pressing ---------- */
  form.onsubmit = e => {
    e.preventDefault(); const q = box.value;
    if (!q.trim() || now?.workspace && now.job) {
      if (now?.job) api('desk/stop', { id: now.id }).catch(x => o.toast(x.message)); return;
    }
    if(!valid(now))return o.toast(scopeWarning);
    if(now?.workspace && evidence.pending)return o.toast(word('請附上一條依據或移除專案檔。','Choose a record or remove the pack first.'));
    box.value = ''; grow(); saveDraft(); send(q);
  };
  box.oninput = () => { grow(); composer(); saveDraft(); };
  box.onkeydown = e => { if (o.enters(e)) { e.preventDefault(); if (box.value.trim() && !(now?.workspace && now.job)) form.requestSubmit(); } };
  root.addEventListener('click', async e => {
    const b = e.target.closest('button'), d = b?.dataset; if (!b) return;
    if (d.allow) { for (const x of b.parentElement.children) x.disabled = true; try { await api('allow', { id: d.id, answer: d.allow }); } catch (x) { o.toast(x.message); } return; }
    if (d.level) return o.allowed(d.level); if (d.les) return o.lesson(d.les, d.kind); if (d.file) return o.file(d.file);
    if (d.go) { const t = now.turns.find(x => x.id === d.go); return send(t.stopped !== 'failed' || t.steps || t.answer ? '繼續' : t.question); } if ('again' in d) return open(now.id); if ('all' in d) { all = true; old.innerHTML = pastHtml(); return; }
    if ('copy' in d) { const t = now.turns.find(x => x.id === b.closest('[data-t]').dataset.t); return o.copy(plain(t.answer), '已複製。'); }
    if (d.talk) return open(d.talk);
    if (d.del) { const id = d.del; try { await api('desk/remove', { id }); talks.delete(id); await refresh(); o.did('對話刪掉了。', async () => { try { await api('desk/restore', { id }); } catch (x) { o.toast(x.message); } refresh(); }); } catch (x) { o.toast(x.message); } }
  });
  box.value = o.draft.get(); paint(); return me;
}
