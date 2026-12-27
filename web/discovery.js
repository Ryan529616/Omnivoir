import {mountAtlas,label,opts} from './atlas.js';
import {roles,verbs} from './knowledge.js';
import {extraction,proof} from './extract-graph.js';
import {knowledgeSide} from './knowledge-side.js';
import { api, paperPdf } from './api.js';
import { esc, icon } from './render.js';
import { boxContext } from './doc.js';
import { trail, rank, infer, split, tokens, urlOf, byRef, isArchive, pack } from './discovery-model.js';
import {recommend,paper} from './scholar.js';
import { guideFile } from './reading-guide.js';

const word = (zh,en) => document.documentElement.lang.startsWith('zh') ? zh : en;
const local = ({zh,en})=>word(zh,en);
const short = (s,n=28) => s.length>n ? s.slice(0,n-1)+'…' : s;
const name = n => byRef(n.ref)?.title || n.title || n.name || n.ref || n.topics.join(' · ');
const reason = p => p.ask.length ? [word('對應你的問題','Question'),p.ask]
  : p.shared.length ? [word('共同概念','In common'),p.shared]
  : p.path.length ? [word('圖譜相鄰概念','Related concepts'),p.path]
  : p.questions.length ? [word('待解問題','Open questions'),p.questions]
  : p.past.length ? [word('圖譜中的概念','In your map'),p.past] : [word('書目搜尋','Search result'),[]];
function btn(op,text,cls='',attrs='') { return `<button type="button" class="${cls}" data-do="${op}" ${attrs}>${text}</button>`; }
const link = (ref,text) => `<a target="_blank" rel="noopener noreferrer" href="${esc(urlOf(ref))}">${text} ↗</a>`;
function suggested(p) {
  const hints={
    '2205.14135': local({zh:'如何把區塊分散到多個 GPU？',en:p.ask}),
    '2310.01889': local({zh:'因果注意力為何會造成負載不均？',en:p.ask}),
    '2307.08691': local({zh:'新一代 GPU 如何利用非同步運算？',en:p.ask}),
    '2311.09431': local({zh:'裝置間如何交換 KV blocks？',en:p.ask}),
    '2407.08608': local({zh:'如何分配 warp 的工作？',en:p.ask}),
    '1706.03762': local({zh:'分塊能減少記憶體頻寬需求嗎？',en:p.ask})
  };
  return hints[p.ref] || '';
}
function describe(p) {
  return ({
    '2205.14135': local({zh:'把小區塊搬進快速記憶體，逐塊更新結果，避免把整張注意力矩陣寫進 HBM。',en:p.note}),
    '2307.08691': local({zh:'比較 GPU 內各 warp 的分工。改為切分查詢列後，可減少前向計算的資料交換。',en:p.note}),
    '2310.01889': local({zh:'在多個裝置之間環狀傳遞鍵和值。區塊運算時間夠長時，可與通訊重疊。',en:p.note}),
    '2311.09431': local({zh:'因果遮罩讓後面的查詢需要更多計算。交錯分配 token，可以改善裝置間的負載不均。',en:p.note}),
    '2407.08608': local({zh:'利用 Hopper 的非同步運算與低精度，分析吞吐量與數值誤差。',en:p.note}),
    '1706.03762': local({zh:'查詢與鍵決定權重，再用權重組合值。從多頭注意力的基礎開始。',en:p.note})
  })[p.ref] || '';
}
function draft(p,parent) {
  const topics=p.note?p.topics:[...new Set([...infer(p.title),...p.topics])].slice(0,6);
  return {ref:p.ref,title:p.title,year:p.year,topics,question:suggested(byRef(p.ref)||p),done:false,parent};
}
const blank = () => ({ref:'',topics:[],question:'',done:false});
const toFile = p => new File([p.blob],`${p.ref}.pdf`,{type:'application/pdf'});

export function setupDiscovery(o) {
  const d=document.createElement('dialog'), top=document.getElementById('bDiscover');
  d.id='discovery'; d.setAttribute('aria-label',word('探索論文','Discover papers')); document.body.append(d);
  const $ = key=>d.querySelector('#ds'+key);
  let lab,ranking='best';
  let graph, focus, results=[], remote=[], provider='', ticket=0, task, dirty=false;
  const followed=new WeakMap();
  const current = run=>d.open && run===ticket && o.allowed();
  const say = (s,error=false)=>{ $('Status').textContent=s; $('Status').classList.toggle('fg',error); };
  const fail = e=>say(e.code==='conflict'?word('先處理同步衝突。','Resolve sync conflicts first.'):e.code==='stale'?word('另一個視窗已更新圖譜，請重開探索。','Map changed in another window. Reopen Discover.'):word('未能完成，請檢查資料後再試。','Could not complete this action. Check the data and try again.'),true);
  const sidebar=knowledgeSide(o,open);
  let unmount, origin, direct=false;
  function returnToOrigin(){
    const from=origin;
    origin=null;
    d.close();
    if(o.allowed())from?.back();
  }
  function closeTool(){
    if(direct)return returnToOrigin();
    back();
  }
  function back(){
    unmount?.();unmount=null;direct=false;
    if(!$('Tool'))return;
    $('Tool').hidden=true;
    d.querySelector('.ds-main').hidden=false;
    d.querySelector('.ds-head').hidden=false;
  }
  function tool(fn,fromOrigin){
    stop();back();$('Tool').hidden=false;
    d.querySelector('.ds-main').hidden=true;d.querySelector('.ds-head').hidden=true;
    direct=!!(origin && fromOrigin);
    unmount=fn($('Tool'),direct?origin.label:undefined);
    $('Tool').querySelector('button')?.focus({preventScroll:true});
  }
  function atlas(fromOrigin=false){
    tool((el,backLabel)=>mountAtlas(el,{records:graph.nodes,focus,suggestions:results,close:closeTool,backLabel,
      pick:n=>{back();if(n.id!=='current')select(n);},
      locate:n=>{d.close();o.locate(n,byRef(n.ref)).catch(e=>o.toast(e.message));},
      follow:p=>{back();select(draft(p,focus.id),'',true);}
    }),fromOrigin);
  }
  function extract(fromOrigin=false){
    const doc=o.doc(), run=graph.rev;
    tool((el,backLabel)=>extraction(el,{current:doc,focus,model:o.model(),page:doc?o.page():1,limits:o.limits(),findRef,close:closeTool,backLabel,remember:o.remember,
      allowed:()=>d.open && o.allowed() && doc===o.doc(),
      commit:async nodes=>{
        if(writing || !d.open || !o.allowed() || o.doc()!==doc)return;
        writing=true;
        try{
          const next=await api('discover/map',{op:'batch',rev:run,nodes});
          sidebar.changed();
          if(!d.open||!graph||!o.allowed())return;
          const added=next.nodes.length-graph.nodes.length;
          graph={...next,local:graph.local};back();
          select(graph.nodes[0]||focus,word('加入本機圖譜','Added to map')+' · '+added);
        }finally{writing=false;}
      }
    }),fromOrigin);
  }
  function stop() { ticket++; task?.abort(); task=null; }
  function mode() { sidebar.changed(); top.hidden=!o.allowed(); if(top.hidden && d.open) d.close(); }
  d.addEventListener('close',()=>{ if(d.open) return; stop(); back(); origin=null; incoming=null; d.replaceChildren(); graph=focus=null; results=[]; remote=[]; });
  d.addEventListener('keydown', e=>{
    e.stopPropagation();
    if(e.defaultPrevented || e.isComposing || !(e.key==='Escape' || e.altKey && e.key==='ArrowLeft'))return;
    if(unmount){e.preventDefault();return closeTool();}
    if(!$('Review').hidden){e.preventDefault();$('Review').hidden=true;incoming=null;return;}
    if(origin){e.preventDefault();returnToOrigin();}
  });
  const findRef = async doc=>{
    const first=(await (await doc.page(1)).text()).items.map(i=>i.s).join(' ');
    return /arxiv\s*[: ]\s*(\d{4}\.\d{4,5}(?:v\d+)?)/i.exec(first)?.[1] ||
      /^(\d{4}\.\d{4,5}(?:v\d+)?)(?:\.pdf| )/i.exec(doc.name)?.[1] ||
      /(?:doi[: ]\s*|doi\.org\/)(10\.\d{4,9}\/[-._;()/:a-z0-9+]+)/i.exec(first)?.[1]?.replace(/[.;]$/,'').slice(0,200) || '';
  };
  async function open(sel,from=null) {
    if(!o.allowed() || d.open) return;
    origin=from;
    const doc=o.doc(), run=++ticket;
    d.innerHTML=`<div class="ds-head">${origin?btn('return',icon('prev')+esc(origin.label),'ln'):icon('map')+'<strong>'+word('研究探索','Discover')+'</strong>'}
      ${btn('atlas',icon('map')+word('互動圖譜','Graph'),'ln')}${btn('extract',word('AI 建圖','Build with AI'),'pri')}
      <span id="dsStatus" role="status"></span>${btn('share',word('分享圖譜','Share map'),'ln')}${btn('import',word('匯入','Import'),'ln')}
      <input id="dsFile" type="file" accept=".json,application/json" hidden>
      ${btn('close',icon('close'),'sq',`aria-label="${word('關閉','Close')}"`)}</div>
      <div class="ds-main"><aside class="ds-index" id="dsIndex"></aside><section id="dsFocus"></section><section id="dsResults"></section></div>
      <div id="dsTool" hidden></div><div id="dsReview" hidden></div>`;
    d.showModal(); say(word('讀取中…','Loading…'));
    try {
      const [g,l]=await Promise.all([api('discover'),api('lab')]);
      if(!current(run)) return;
      graph=g;lab=l;ranking=sel?.ranking||'best';
      $('File').onchange=readPack;
      let node=graph.nodes[0] || draft(trail[0]);
      if(doc?.kind==='pdf') {
        const found=graph.nodes.find(n=>n.sha===doc.sha256);
        if (!sel && found) node=found;
        else {
          const ref=await findRef(doc), p=byRef(ref);
          if(!current(run)) return;
          const page=sel?.page || o.page(), rect=sel?.rect;
          const ctx=rect && boxContext(await (await doc.page(page)).text(),rect);
          const quote=(sel?.text || (ctx && [ctx.caption,ctx.boxText].filter(Boolean).join(' ')) || '')
            .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'\uFFFD').trim().slice(0,2000);
          const ideas=infer(quote || (rect?'':(await (await doc.page(1)).text()).items.slice(0,24).map(i=>i.s).join(' ')));
          node={...blank(),ref,page,parent:graph.nodes.find(n=>n.id===followed.get(doc))?.id,sha:doc.sha256,name:doc.name,rect,quote,
            year:p?.year||'',topics:p ? [...new Set([...p.topics,...(sel?ideas.slice(0,2):[])])].slice(0,6) : ideas,
            question:p && !sel?suggested(p):''};
        }
      }
      if(current(run)){
        if(sel?.entry)node=graph.nodes.find(n=>n.id===sel.entry)||node;
        if(sel?.paper)node=draft(sel.paper);
        if(sel?.terms?.length)node={...node,topics:sel.terms.slice(0,8)};
        select(node);
        if(sel?.search)$('Search').value=sel.search.slice(0,150);
        if(sel?.atlas)atlas(true);else if(sel?.extract)extract(true);
      }
    } catch(e) { if(current(run)) fail(e); }
  }
  function select(node,notice='',keepResults=false) {
    stop(); dirty=false; focus={...node};
    if(!keepResults) {remote=[];provider='';}
    $('Review').hidden=true; $('Review').replaceChildren();
    paintIndex(); paintFocus(); paintResults(); say(notice);
    $('Focus').scrollTop=$('Results').scrollTop=0;
  }
  function paintIndex() {
    const nodes=graph.nodes;
    const conflicts=graph.conflicts||[];
    $('Index').innerHTML=`${conflicts.length?btn('conflict',word('處理同步衝突','Resolve conflicts')+' · '+conflicts.length,'ds-conflict'):''}${btn('new',icon('plus')+word('新增研究問題','New question'),'ln')}
      <h3>${word('我的圖譜','My map')} <span>${nodes.length}</span></h3>
      <div class="ds-list">${nodes.map((n,i)=>btn('node',`<b>${esc(name(n))}</b><small>${n.done?'✓ ':''}${esc(n.question||n.topics.join(' · '))}</small>`,'',`data-at="${i}" aria-current="${n.id===focus.id}"`)).join('') ||
        `<p>${word('從文件選字、框圖，或試讀下方導覽。按「加入圖譜」才會保留。','Select text, draw a box or try the guide below. Choose Add to map to keep a connection.')}</p>`}</div>
      <h3>${word('離線導覽','Offline guide')}</h3>
      ${btn('demo',`<b>FlashAttention</b><small>${word('六篇導讀 · 不需要帳號','6 reading notes · No login')}</small>`,'ds-demo')}
      <small>${word('可在設定的備份頁開啟圖譜同步。','Enable map sync in Settings → Backup.')}</small>`;
  }
  function paintFocus() {
    const n=focus, p=byRef(n.ref);
    const path=[], seen=new Set();
    for(let id=n.parent;id && !seen.has(id) && path.length<4;) {
      const i=graph.nodes.findIndex(x=>x.id===id);
      if(i===-1) break;
      const prev=graph.nodes[i];
      path.unshift(btn('node',esc(short(name(prev),23))+' →','ds-path','data-at="'+i+'"'));
      seen.add(id);id=prev.parent;
    }
    $('Focus').innerHTML=`<div class="ds-kicker">${n.sha?word('原始位置','Source'):n.imported?word('匯入的連結','Imported link'):p?word('論文導讀','Reading note'):word('研究問題','Research question')}</div>
      ${path.length?'<div class="ds-row">'+path.join('')+'</div>':''}
      <h2>${esc(name(n) || word('想弄懂什麼？','What are you exploring?'))}</h2>
      <div class="ds-row">${n.sha?btn('locate',icon('doc')+`p. ${n.page}`,'ln'):''}
      ${p?btn('guide',word('開啟離線導讀','Open offline guide'),'ln'):''}
      ${isArchive(n.ref)?btn('pdf',word('讀 arXiv 全文','Open arXiv PDF'),'ln'):''}
      ${n.ref?link(n.ref,word('原文','Source')):''}</div>
      ${n.quote?`<blockquote>${esc(short(n.quote,250))}</blockquote>`:n.rect?`<blockquote>${word('已定位框選範圍。請補上圖中的概念。','Region located. Enter concepts from the figure.')}</blockquote>`:p?`<p>${esc(describe(p))} <small>${esc(p.where)}</small></p>`:''}
      <label>${word('概念','Concepts')}<small>${word('逗號分隔，最多 8 個','Up to 8, separated by commas')}</small>
      <input id="dsTags" maxlength="528" value="${esc(n.topics.join(', '))}" placeholder="Attention, Tiling"></label>
      <label>${word('要追蹤的問題','Question to follow')}
      <textarea rows="2" maxlength="500" id="dsQuestion" placeholder="${word('例如，如何降低資料搬移成本？','What would reduce data movement?')}">${esc(n.question)}</textarea></label>
      ${p?.ref==='2205.14135'?`<div class="ds-row">${btn('single',word('單卡平行化','Within a GPU'),'ds-chip')}${btn('multi',word('跨卡分工','Across GPUs'),'ds-chip')}</div>`:''}
      <details class="ds-types" ${n.summary||n.relation&&n.relation!=='mentions'?'open':''}><summary>${word('關係、說明與專案','Relationship, notes & project')}</summary>
        <div class="ds-row"><select id="dsKind" aria-label="${word('分類','Type')}">${opts(roles,n.kind)}</select>
        <select id="dsVerb" aria-label="${word('關係','Relation')}">${opts(verbs,n.relation)}</select></div>
        <small>${word('關係方向依概念順序，由第一個指向第二個。','The first concept points to the second.')}</small>
        <textarea rows="2" maxlength="1200" id="dsSummary" placeholder="${word('說明、條件或筆記','Explanation, conditions or notes')}">${esc(n.summary||'')}</textarea>
        <input id="dsProject" maxlength="80" placeholder="${word('專案','Project')}" value="${esc(n.project||'')}">
        <input id="dsYear" maxlength="4" inputmode="numeric" placeholder="${word('發表年份','Publication year')}" value="${esc(n.year||'')}">
        ${n.model?`<small>${esc(n.model)} · ${proof(n.check)}</small>`:''}
      </details>
      <div class="ds-row ds-save">${btn('save',n.id?word('儲存變更','Save changes'):word('加入圖譜','Add to map'),'pri')}
        ${n.id && n.question?btn('done',n.done?word('重新追蹤','Reopen'):word('已解決','Resolve'),'ln'):''}
        ${n.id?btn('remove',word('移除','Remove')):''}</div>
      <div id="dsGraph"></div>`;
    for(const [field,id] of Object.entries({kind:'Kind',relation:'Verb',project:'Project',year:'Year',summary:'Summary'})){
      $(id).oninput=()=>{focus[field]=$(id).value;dirty=true;say(word('預覽中，尚未儲存','Preview · Unsaved'));};
    }
    $('Question').oninput=$('Tags').oninput=()=>{
      dirty=true; focus.topics=split($('Tags').value); focus.question=$('Question').value.trim();
      if(focus.done) {
        focus.done=false;
        const done=$('Focus').querySelector('[data-do="done"]');
        if(done) done.textContent=word('已解決','Resolve');
      }
      paintRanks(); say(word('預覽中，尚未儲存','Preview · Unsaved'));
    };
  }

  function paintResults() {
    $('Results').innerHTML=`<div class="ds-kicker">${word('探索下一篇','Read next')}</div>
      <div class="ds-row ds-search"><input id="dsSearch" aria-label="${word('書目關鍵字','Bibliographic keywords')}" maxlength="150" placeholder="${word('輸入要搜尋的公開關鍵字','Public search keywords')}" value="${esc([...new Set(focus.topics.slice(0,2).join(' ').split(/\s+/))].join(' ').slice(0,150))}">
      ${graph.local?btn('local',word('本機索引','Local index'),'ln'):''}
      ${btn('all',icon('find')+word('搜尋三個來源','Search all three'),'pri')}</div>
      <div class="ds-row ka-providers">${btn('search','Crossref')}${btn('alex','OpenAlex')}${btn('arxiv','arXiv')}${btn('watch',word('追蹤主題','Watch'),'ln')}
      <select id="dsRank" aria-label="${word('推薦排序','Rank by')}">${[['best',word('綜合推薦','Best match')],['questions',word('未解問題','Questions')],['bridge',word('概念橋接','Connections')],['basics',word('入門','Foundations')],['recent',word('最新','Newest')],['outside',word('跨領域','Cross-domain')],['counter',word('反例線索','Counterpoints')]].map(([k,v])=>`<option value="${k}" ${ranking===k?'selected':''}>${v}</option>`).join('')}</select></div>
      <small>${word('只將上方關鍵字傳送給選定的書目服務。引用查詢僅傳 OpenAlex 編號。','Only these keywords go to the selected services. Citation lookup sends just the OpenAlex ID.')}</small>
      <div id="dsHead"></div><div id="dsCards"></div>`;
    $('Rank').onchange=e=>{ranking=e.target.value;paintRanks();};
    $('Search').onkeydown=e=>{if(e.key==='Enter' && !e.isComposing)lookup('all');};
    paintRanks();
  }
  function paintRanks() {
    results=provider||ranking!=='best'?recommend({focus,nodes:graph.nodes,items:provider?remote:trail,votes:lab.papers,mode:ranking}):rank(focus,graph.nodes);
    $('Head').innerHTML=`<b>${provider||word('離線導覽','Offline guide')} · ${results.length}</b> ${provider?btn('reset',word('返回導覽','Back to guide')):''}`;
    const savedKeys=new Set(lab.papers.map(x=>x.key));
    const langFeedback=word('回饋相關','From your feedback');
    $('Cards').innerHTML=results.slice(0,60).map((p,i)=>{
      const [why,words]=reason(p), at=`data-at="${i}"`;
      return `<article data-ref="${esc(p.ref)}"><small>${esc(p.year)} · ${p.note?'arXiv':esc((p.origins||[]).join(' · ')+' / '+p.ref)}</small>
        <h3>${esc(p.title)}</h3><div class="ds-why">${esc(why)}${words.length?' · '+esc(words.join(' / ')):''}${p.feedback?.length?'<br>'+langFeedback+' · '+esc(p.feedback.join(' / ')):''}</div>
        ${p.note?`<p>${esc(describe(p))} <small>${esc(p.where)}</small></p>`:''}
        <div class="ds-row">${btn('next',word('沿這篇探索','Explore this paper')+' →',i?'ln':'pri',at)}
          ${savedKeys.has(paper(p).key)?btn('library',word('已在文獻庫','In library'),'ln',at):btn('keep',word('加入文獻庫','Save'),'ln',at)}
          ${p.note?btn('guide',word('導讀','Guide'),'',at):''}
          ${isArchive(p.ref)?btn('pdf',word('讀全文','Read PDF'),'',at):''}${link(p.ref,word('原文','Source'))}${p.oa?btn('cites',word('誰引用了這篇','Citing works')+' · OpenAlex','',at):''}</div></article>`;
    }).join('') || `<p>${word('沒有符合的新論文。可改關鍵字搜尋，或匯入其他主題。','No new matches. Try a keyword search or import another topic.')}</p>`;
    // A neighbourhood, rather than a fixed demo tree. Links on the left revisit saved sources.
    const active=new Set(tokens(focus.topics.join(' ')));
    const related=graph.nodes.map((n,i)=>({n,i,overlap:tokens(n.topics.join(' ')).filter(w=>active.has(w))}))
      .filter(x=>x.n.id!==focus.id && (x.overlap.length || (focus.id && x.n.parent===focus.id))).sort((a,b)=>b.overlap.length-a.overlap.length).slice(0,4);
    const topics=focus.topics.slice(0,4);
    $('Graph').innerHTML=`<h3>${word('知識連結','Connections')}</h3>
      <div class="ds-net"><div>${esc(short(name(focus)||word('研究問題','Question'),45))}</div>
      <div class="ds-branches">${topics.map(t=>`<span>${esc(short(t,24))}</span>`).join('')}</div></div>
      ${related.length?`<small>${word('已存的相關來源','Related saved sources')}</small>`:''}
      ${related.map(({n,i,overlap})=>btn('node',`${esc(short(name(n),31))} <small>${esc(focus.id && n.parent===focus.id?word('後續閱讀','Read next'):overlap.slice(0,2).join(', '))}</small>`,'ds-related',`data-at="${i}"`)).join('')}`;
  }
  async function lookup(op,seed) {
    const query=seed?'':$('Search').value.trim();
    if(!seed&&!query)return $('Search').focus();
    stop(); const run=ticket; task=new AbortController();
    const sources=op==='all'?['Crossref','OpenAlex','arXiv']:[op==='arxiv'?'arXiv':'OpenAlex'];
    const failed=[],completed=[];
    remote=[];provider=sources.join(' · ');say(word('搜尋中…','Searching…'));paintRanks();
    await Promise.all(sources.map(async source=>{
      try {
        const {papers}=await api('discover/catalog',{query,source,seed},task.signal);
        if(!current(run))return;
        completed.push(source);
        remote.push(...papers.map(p=>({...p,origins:[source]})));
        provider=completed.join(' · ');paintRanks();
      } catch {if(current(run))failed.push(source);}
    }));
    if(current(run))say(failed.length?word('暫時無法取得','Unavailable')+' · '+failed.join(', '):'',!!failed.length);
  }
  async function look(local) {
    const query=$('Search').value.trim();
    if (!query) return $('Search').focus();
    stop(); const run=ticket; task=new AbortController();
    say(word('搜尋中…','Searching…'));
    try {
      const resp=await api('discover/'+(local?'local':'search'),{query},task.signal);
      if(!current(run)) return;
      remote=resp.papers.map(p=>({...p,origins:[local?word('本機索引','Local index'):'Crossref']})); provider=local?word('本機索引','Local index'):'Crossref'; paintRanks(); say('');
    } catch { if(current(run)) say(word('查詢失敗，請稍後再試。','Search unavailable. Please try again.'),true); }
  }
  // Sharing is opt-in per link. Only the fields displayed here are exported.
  let incoming=null;
  function resolve(){
    const c=graph.conflicts[0];if(!c)return;
    $('Review').hidden=false;
    $('Review').innerHTML=`<section><h2>${word('選擇保留的版本','Choose a version')}</h2><p>${word('同一筆資料在不同裝置上被改動。保留的版本會在下次同步時傳給其他裝置。','This entry changed on two devices. The chosen version will sync to both.')}</p>
      <div>${c.choices.map((v,i)=>`<article>${v?`<b>${esc(name(v))}</b><p>${esc([v.topics.join(' · '),label(v.relation),v.summary,v.question,v.project,v.done?'✓':''].filter(Boolean).join(' / '))}</p>`:word('刪除','Deleted')}${btn('resolve',word('保留此版本','Keep this version'),'ln','data-at="'+i+'"')}</article>`).join('')}</div>
      <footer>${btn('cancel',word('稍後決定','Decide later'))}</footer></section>`;
  }
  function review(data) {
    incoming=data;
    const items=data?.links || graph.nodes;
    if(!items.length) return say(word('先儲存一筆連結。','Save a connection first.'));
    $('Review').hidden=false;
    $('Review').innerHTML=`<section><h2>${data?word('匯入連結','Import links'):word('分享圖譜','Share map')}</h2>
      <p>${word('只分享勾選的概念、分類、關係、書目編號與閱讀路徑。請核對概念是否含私人內容。問題、節錄、檔名和圖片不會匯出。','Selected concepts, types, relationships, identifiers and paths are shared. Check the terms for private details. Questions, quotes, filenames and images are excluded.')}</p>
      <div>${items.map((n,i)=>`<label><input type="checkbox" data-check="${i}" ${data?'checked':''}><span>#${i+1} · ${esc(n.topics.join(' · '))} <small>${esc(label(n.kind||'note'))} · ${esc(label(n.relation||'mentions'))}</small>${n.parent && items.some(x=>x.id===n.parent)?'<small>↳ #'+(1+items.findIndex(x=>x.id===n.parent))+'</small>':''}${n.ref?`<small>${esc(n.ref)}</small>`:''}</span></label>`).join('')}</div>
      <footer>${btn('cancel',word('取消','Cancel'),'ln')}${btn('confirm',data?word('加入圖譜','Add to map'):word('下載 JSON','Download JSON'),'pri')}</footer></section>`;
  }
  async function readPack() {
    const f=$('File').files[0], run=ticket; $('File').value='';
    if(!f) return;
    try {
      if(f.size>512*1024) throw Error();
      const data=JSON.parse(await f.text());
      if(!current(run)) return;
      if(data?.schema!=='reading-map/1' || !Array.isArray(data.links) || !data.links.length || data.links.length>200 ||
        data.links.some(n=>!Array.isArray(n?.topics) || !n.topics.length || n.topics.length>8 || n.topics.some(t=>typeof t!=='string'||!t.trim()||t.length>64) || typeof n.ref!=='string' || n.ref.length>200)) throw Error();
      review({links:data.links.map((n,i)=>({topics:n.topics,ref:n.ref,kind:roles.includes(n.kind)?n.kind:'note',relation:verbs.includes(n.relation)?n.relation:'mentions',id:i+1,
        parent:Number.isInteger(n.from) && n.from>=0 && n.from!==i && n.from<data.links.length ? n.from+1 : undefined}))});
    } catch { if(current(run)) say(word('無法匯入此圖譜檔。','Invalid map file.'),true); }
  }
  let writing=false;
  async function change(data) {
    if(writing) return;
    stop(); writing=true; const run=ticket;
    try {
      const next=await api('discover/map',{rev:graph.rev,...data}); sidebar.changed();
      if(!current(run)) return;
      const old=graph.nodes.length,before=new Set(graph.nodes.map(n=>n.id));
      graph={...next,local:graph.local};
      const saved=graph.nodes.find(n=>n.id===data.id);
      const added=graph.nodes.length-old;
      const node=data.op==='import'?graph.nodes.find(n=>!before.has(n.id)):saved;
      select(node||graph.nodes[0]||draft(trail[0]),data.op==='import'?word('新增連結','Links added')+' · '+added:
        data.op==='remove'?word('已移除','Removed'):word('已存入本機圖譜','Saved to your map'),data.op==='save');
    } catch(e) { if(current(run)) { $('Review').hidden=true; fail(e); } }
    finally { writing=false; }
  }
  async function confirmPack() {
    const items=incoming?.links || graph.nodes;
    const chosen=[...$('Review').querySelectorAll('input:checked')].map(e=>items[e.dataset.check]);
    if(!chosen.length || chosen.length>200) return say(word('請選取 1 到 200 筆。','Choose 1–200 links.'),true);
    const data=pack(chosen);
    if(incoming) return change({op:'import',pack:data});
    const a=document.createElement('a'), url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
    a.href=url; a.download='reading-map.json'; a.click(); setTimeout(()=>URL.revokeObjectURL(url),30000);
    $('Review').hidden=true;
  }
  async function read(p,guide) {
    stop(); const run=ticket; task=new AbortController();
    say(guide?word('開啟導讀…','Opening guide…'):word('從 arXiv 讀取中…','Fetching from arXiv…'));
    try {
      const file=guide ? guideFile(byRef(p.ref)) : toFile({ref:p.ref,blob:await paperPdf(p.ref,task.signal)});
      if(current(run)) {
        const prev=o.doc(), parent=focus.id||focus.parent;
        d.close(); await o.open(file);
        if(parent && o.doc() && prev!==o.doc()) followed.set(o.doc(),parent);
        if(p.sha && p.sha===o.doc()?.sha256 && o.allowed()) await o.locate(p);
      }
    } catch { if(current(run)) say(word('無法讀取全文，可改按原文。','PDF unavailable. Try Source.'),true); }
  }
  d.onclick=async e=>{
    const b=e.target.closest('button[data-do]');
    if(!b || !d.open || !o.allowed()) return;
    const op=b.dataset.do, i=b.dataset.at;
    if(op==='close') return d.close();
    if(op==='return')return returnToOrigin();
    if(!graph || writing) return;
    if(!$('Review').hidden && !['cancel','confirm','resolve'].includes(op)) return;
    if(dirty && ['extract','node','next','demo','new','guide','pdf','import','locate'].includes(op) && !confirm(word('放棄尚未儲存的變更？','Discard unsaved edits?'))) return;
    const p=i==null?focus:results[i];
    try {
      switch(op) {
        case 'watch':{const watch={query:$('Search').value,question:focus.question};d.close();return o.studio('today',watch);}
        case 'library':d.close();return o.studio('library');
        case 'keep':lab=await api('lab',{rev:lab.rev,op:'put',collection:'papers',item:paper(p)});sidebar.changed();if(d.open)paintRanks();return;
        case 'atlas':return atlas();
        case 'extract':return extract();
        case 'conflict':return resolve();
        case 'resolve':return change({op:'resolve',id:graph.conflicts[0].id,choice:+i});
        case 'new': select(blank()); return $('Tags').focus();
        case 'node': return select(graph.nodes[i]);
        case 'demo': return select(draft(trail[0]));
        case 'single':
        case 'multi':
          $('Question').value=op==='single'?word('一張 GPU 內，如何改善 warp 平行分工？','How can warp parallelism improve within one GPU?'):suggested(trail[0]);
          return $('Question').oninput();
        case 'guide': return read(p,true);
        case 'pdf': return read(p,false);
        case 'next': return select(draft(p,focus.id), '',true);
        case 'locate': d.close(); return await o.locate(focus,byRef(focus.ref));
        case 'reset': stop(); provider=''; remote=[]; paintRanks(); return say('');
        case 'alex':case 'arxiv':case 'all':return lookup(op);
        case 'cites':return lookup('alex',p.oa);
        case 'search': case 'local': return look(op==='local');
        case 'remove': if(confirm(word('從圖譜移除此連結？','Remove this connection?'))) return change({op,id:focus.id}); break;
        case 'save': case 'done':
          if(!focus.topics.length) focus.topics=infer(focus.question);
          if(!focus.topics.length || focus.topics.length>8 || focus.topics.some(s=>s.length>64)) return say(word('請填 1 到 8 個概念，每個最多 64 字。','Use 1–8 concepts, up to 64 characters each.'),true);
          if(focus.year&&!/^\d{4}$/.test(focus.year))return say(word('請填四位數年份。','Enter a four-digit year.'),true);
          if(focus.relation && focus.relation!=='mentions' && new Set(focus.topics).size<2)return say(word('請輸入兩個不同的概念。','Enter two distinct concepts.'),true);
          return change({op:'save',node:{...focus,done:op==='done'?!focus.done:focus.done},id:focus.id});
        case 'share': return review(null);
        case 'import': return $('File').click();
        case 'cancel': $('Review').hidden=true; incoming=null; return;
        case 'confirm': return confirmPack();
      }
    } catch(e) { if(d.open) fail(e); else o.toast(e.message); }
  };
  top.onclick=()=>open(); mode();
  return {open,mode,sidebar,active:()=>d.open};
}
