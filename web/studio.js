import {api} from './api.js';
import {esc,icon} from './render.js';
import {word,label} from './atlas.js';
import {key} from './knowledge.js';
import {trail,identity,byRef,urlOf,pack,tokens,split} from './discovery-model.js';
import {paper,reference,paperName,bibliography,bibtex,csl,markdown,wikiNotes,readPack,combinePacks,signature,recommend,gaps,learningPath} from './scholar.js';
import {allKinds,originalKind,documents,passage,selectPassages,csv} from './research-data.js';
import {analyze,batches,audit,splitPage} from './research-proof.js';

const btn=(op,title,i='',cls='ln',more='')=>`<button type="button" class="${cls}" data-lab="${op}" data-idx="${esc(i)}" ${more}>${title}</button>`;
const input=(id,value,placeholder,max=150)=>`<input id="lb${id}" aria-label="${esc(placeholder)}" placeholder="${esc(placeholder)}" maxlength="${max}" value="${esc(value||'')}">`;
const select=(id,values,chosen)=>`<select id="lb${id}" aria-label="${id}">${values.map(([k,t])=>`<option value="${esc(k)}" ${String(k)===String(chosen)?'selected':''}>${esc(t)}</option>`).join('')}</select>`;
const clip=(s='',n=116)=>s.length>n?s.slice(0,n-1)+'…':s;
const arr=(v,fn)=>v.map(fn).join('');
const when=t=>t?new Date(t).toLocaleString():'—';
const strip=s=>String(s||'').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,' ');
const marker=s=>s.normalize('NFKC').replace(/\s+/g,' ').trim();
const go=(ref)=>ref?`<a href="${esc(urlOf(ref))}" target="_blank" rel="noopener noreferrer">${esc(ref)} ↗</a>`:'';
const anchorOf=({lesson,ed,chat,turn,box,slip,rect})=>({lesson,ed,chat,turn,box,slip,rect});
const fieldNames=()=>word('方法,資料集,精度,吞吐量,驗證方式,限制','Method,Dataset,Accuracy,Throughput,Validation,Limitations');
const defaults=()=>({title:word('文獻比較','Literature review'),fields:split(fieldNames()),project:'',entries:[]});
const copy=x=>JSON.parse(JSON.stringify(x));
function download(name,data,type){
 const blob=new Blob([typeof data==='string'?data:JSON.stringify(data,null,2)],{type:type||'application/json'});
 const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.click();
 setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}
const views=[
 ['today',word('研究動態','Briefing')],['library',word('文獻庫','Library')],['compare',word('跨檔研究','Compare')],
 ['tables',word('比較表與缺口','Tables & gaps')],['hypotheses',word('假說與證據','Hypotheses')],
 ['learn',word('學習路徑','Learn')],['packs',word('知識包','Packs')]
];
const examples=[
  {title:'Attention · from tiles to devices',version:'1',license:'CC0-1.0',parent:'',links:[
   [0,'FlashAttention','Tiling','uses'],[0,'FlashAttention','Memory bandwidth','addresses'],
   [0,'Tiling','SRAM','uses'],[1,'FlashAttention-2','FlashAttention','extends',0],
   [1,'FlashAttention-2','Warp partitioning','uses'],[5,'Transformer','Self-attention','uses'],
   [2,'Ring Attention','Distributed attention','uses',0],[2,'Ring Attention','KV blocks','uses'],
   [3,'Striped Attention','Ring Attention','extends',6],[3,'Striped Attention','Load imbalance','addresses'],
   [4,'FlashAttention-3','FlashAttention-2','extends',3],[4,'FlashAttention-3','Asynchronous execution','uses']
  ].map(([i,a,b,relation,from])=>({ref:trail[i].ref,topics:[a,b],kind:'method',relation,...(from!=null&&{from})}))},
  {title:'Learning · vectors to attention',version:'1',license:'CC0-1.0',parent:'',links:[
   ['Transformer','Self-attention'],['Self-attention','Softmax'],['Self-attention','Matrix multiplication'],['Matrix multiplication','Vectors'],['Softmax','Exponentials']
  ].map(topics=>({ref:'1706.03762',topics,kind:'concept',relation:'requires'}))}
];
export function setupStudio(o) {
 const embedded=!!o.present;
 const d=document.createElement(embedded?'section':'dialog');
 d.id='studio';d.setAttribute('aria-label',word('研究工具','Research tools'));
 if(embedded)d.hidden=true;else document.body.append(d);
 const active=()=>embedded?!d.hidden&&!!d.closest('dialog[open]'):d.open;
 const close=()=>{if(embedded){d.hidden=true;o.dismiss();}else d.close();};
 const top=document.getElementById('bStudio'),docs=documents(o);
 const $=id=>d.querySelector('#lb'+id),val=id=>$(id)?.value.trim()||'';
 let data,graph,tab,ctx={},page=0,libraryQ='',material=[],items=[],selected=new Set(),found=[],answer,question='',fields=fieldNames(),review=[],hypo,table,topic='',bundle,other,waiting=false,seq=0,controller;
 let libraryImport=[],feedPage=0,period=7,activeWatch='',lesson,learnQ,sourceList=[];
 const stale=()=>!active()||!o.allowed(),status=(text,err=false)=>{if($('Status')){$('Status').textContent=text;$('Status').classList.toggle('fg',err);}};
 const nav=()=>{if(embedded)o.present(tab);for(const b of d.querySelectorAll('nav [data-lab=nav]'))b.setAttribute('aria-current',String(b.dataset.idx===tab));};
 const main=html=>{$('Body').innerHTML=html;$('Body').scrollTop=0;};
 const empty=s=>`<div class="lb-empty">${s}</div>`;
 const title=(s,a='')=>`<div class="lb-row lb-title"><h2>${s}</h2>${a}</div>`;
 const sub=s=>`<h3>${s}</h3>`;
 const row=(...items)=>`<div class="lb-row">${items.join('')}</div>`;
 const primary=(op,s,i='')=>btn(op,s,i,'pri');
 const remove=(kind,i)=>btn('remove',word('移除','Remove'),i,'lb-quiet',`data-type="${kind}"`);
 const allowed=()=>active() && o.allowed();
 const home=()=>{top.hidden=embedded||!o.allowed();if(!o.allowed()&&active())close();};
 const previews=new Map();
 const releasePreviews=()=>{for(const url of previews.values())URL.revokeObjectURL(url);previews.clear();};
 const imagePreview=m=>{
   if(!m.blob)return '';
   if(!previews.has(m.blob))previews.set(m.blob,URL.createObjectURL(m.blob));
   return `<img class="lb-preview" loading="lazy" alt="${esc(m.name)} · p. ${m.page}" src="${previews.get(m.blob)}">`;
 };
 const clear=()=>{releasePreviews();seq++;controller?.abort();waiting=false;data=graph=answer=table=hypo=bundle=other=null;material=[];libraryImport=[];items=[];found=[];review=[];ctx={};sourceList=[];topic='';lesson=learnQ=null;question='';selected.clear();d.replaceChildren();};
 if(!embedded)d.addEventListener('close',()=>{if(!d.open)clear();});
 d.addEventListener('keydown',e=>e.stopPropagation());
 function signal(){controller?.abort();controller=new AbortController();return controller.signal;}
 async function save(collection,item,op='put'){
   if(stale())throw Error('Closed');
   const s=await api('lab',{rev:data.rev,collection,op,id:item?.id,...(op==='import'?{items:item}:{item})});
   if(stale())return;
   data=s;if(collection==='papers'||collection==='watches')o.changed();status(word('已儲存在這台電腦','Saved on this computer'));
 }
 async function refresh(){
   const turn=++seq;
   const [s,g]=await Promise.all([api('lab'),api('discover')]);
   if(stale()||seq!==turn)return false;
   data=s;graph=g;return true;
 }
 async function open(to='today',incoming={}) {
   if(!o.allowed()||(!embedded && d.open))return;
   if(embedded && data && !Object.keys(incoming).length){
     if(waiting)return;
     d.hidden=false;
     return work(()=>show(to));
   }
   clear();ctx=incoming;tab=to;page=0;libraryQ='';activeWatch='';feedPage=0;period=7;
   if(incoming.citation)libraryImport=[incoming.citation];
   if(incoming.result || incoming.rows){
     answer=incoming.result;
     material=(answer?.sources||incoming.rows).map(r=>({...r,use:true}));
     selected=new Set(material.map(m=>m.sha));
     fields=answer?.fields.join(', ')||incoming.columns||fieldNames();
     question=incoming.question||'';
   }
   const menu=embedded?'':`<nav><strong>${icon('shelf')}${word('研究室','Research studio')}</strong>${arr(views,([id,t])=>btn('nav',t,id,''))}
    <div class="lb-navend">${o.workspace?btn('workspace',word('研究工作區','Research workspace'),'search')+btn('workspace',word('證據收藏','Saved evidence'),'saved')+btn('workspace',word('本機知識頁','Local notes'),'kg'):''}${o.hasFeed?.()?btn('feed',word('論文動態','Paper feed')):''}${btn('explore',icon('find')+word('搜尋論文','Find papers'))}${btn('graph',icon('map')+word('知識圖譜','Graph'))}</div></nav>
    `;
   d.innerHTML=`<div class="lb-shell">${menu}<div class="lb-page"><div class="lb-toolbar"><span id="lbStatus" role="status"></span>${btn('stop',word('停止','Stop'),'','ln','hidden')}${btn('reload',word('重新整理','Refresh'))}${embedded?'':btn('close',icon('close'),'','sq',`aria-label="${word('關閉','Close')}"`)}</div>
    <div id="lbBody"></div></div></div>`;
   if(embedded){d.hidden=false;o.present(to);}else d.showModal();
   home();status(word('正在開啟…','Opening…'));
   try{if(await refresh()){
     status('');await show(to);
     if(allowed() && tab==='compare' && incoming.result){
       $('Answer').scrollIntoView({block:'start'});
       status(word('可另存新表或合併。','Save or merge the table.'));
     }
   }}catch(e){status(e.message,true);}
 }
 function explore(args){close();o.discover(args);}
 function locate(s){
   if(!s.sha && s.ref)return explore({paper:paper(s)});
   if(!s.sha)return status(word('這筆資料沒有可回訪的文件或公開編號。','This entry has no document or public identifier.'),true);
   if(o.personalSource && (s.lesson||s.chat||s.slip||s.box||s.rect)){
     close();o.personalSource(s).catch(e=>o.toast(e.message));return;
   }
   close();o.locate(s,byRef(s.ref||'')).catch(e=>o.toast(e.message));
 }
 function remember(){
   if($('Fields'))fields=val('Fields');if($('Ask'))question=val('Ask');
   if($('TableName')&&table){table.title=val('TableName');table.project=val('Project');}
   if($('HName')&&hypo){hypo.title=val('HName');hypo.test=val('Test');hypo.status=val('HStatus');hypo.project=val('Project');}
 }
 async function show(to) {
   remember();tab=to;nav();
   if(to==='hypotheses'){const result=await api('research/library',{});if(stale())return;review=result.items;}
   if(to==='compare')await compare();
   else ({today,library,tables,hypotheses,learn,packs})[to]();
 }
 function recommendations(w,feed){
   const focus={topics:split(w.query),question:w.question||w.query};
   const updates=new Set(feed.items.filter(p=>p.previous).map(p=>identity(p.ref)));
   const nodes=updates.size?graph.nodes.map(n=>n.ref&&updates.has(identity(n.ref))?{...n,imported:true}:n):graph.nodes;
   return recommend({focus,nodes,items:feed.items,votes:data.papers,mode:'questions',limit:180});
 }
 function today(){
   const opts=[['manual',word('只手動檢查','Manual only')],['daily',word('每日','Daily')],['weekly',word('每週','Weekly')]];
   const queries=data.watches,open=graph.nodes.filter(n=>n.question&&!n.done);
   const w=queries.find(x=>x.id===activeWatch)||queries[0];
   const values=queries.map(x=>({w:x,f:data.feeds[x.id]}));
   found=values.flatMap(({w:x,f})=>f?recommendations(x,f).map(p=>({...p,watch:x.query})):[])
     .filter(p=>(!activeWatch||p.watch===w?.query)&&(!period||Date.now()-p.at<period*86400000))
     .sort((a,b)=>b.score-a.score||b.at-a.at);
   const unique=new Map();for(const p of found)if(!unique.has(identity(p.ref)))unique.set(identity(p.ref),p);found=[...unique.values()];
   const pages=Math.ceil(found.length/30)||1;feedPage=Math.min(pages-1,Math.max(0,feedPage));
   const edit=ctx.edit;
   const pre=edit||ctx;
   main(title(word('追蹤主題','Research briefing'),row(o.hasFeed?.()?btn('feed',word('回到論文清單','Back to feed')):'',select('Period',[[1,word('今天','Last day')],[7,word('本週','Last week')],[0,word('全部','All')]],period)))+
    `<div class="lb-stats"><span><b>${found.length}</b>${word('待探索','To explore')}</span><span><b>${found.filter(p=>p.previous).length}</b>${word('版本更新','Revisions')}</span><span><b>${open.length}</b>${word('未解問題','Open questions')}</span></div>
    <details ${!queries.length||pre.query||edit?'open':''}><summary>${word('設定研究追蹤','Set up a watch')}</summary>
    ${row(input('Query',pre.query,word('公開搜尋關鍵字','Public keywords')),select('Cadence',opts,pre.frequency||'manual'))}
    ${row(input('WatchQuestion',pre.question,word('本機問題，不傳給搜尋服務','Local question, kept off search services'),500),input('WatchProject',pre.project,word('專案','Project'),80))}
    ${row(...['Crossref','OpenAlex','arXiv'].map(p=>`<label><input type="checkbox" data-provider value="${p}" ${!pre.providers||pre.providers.includes(p)?'checked':''}>${p}</label>`),primary('watch',edit?word('更新追蹤','Update watch'):word('加入追蹤','Add watch')))}
    <p>${word('手動檢查或排程會把上方關鍵字送到勾選的來源。週期檢查僅在本機服務運行時進行。更改查詢會重新開始追蹤。','The selected services receive only the keywords. Scheduled checks require the local server to be running. Changing a watch restarts its history.')}</p></details>
    <div class="lb-watch-grid"><div>${sub(word('追蹤主題','Watches'))}
    ${btn('showWatch',word('全部主題','All topics'))}
    ${arr(queries,(x,i)=>`<article class="lb-watch ${x.id===activeWatch?'selected':''}">
      <button data-lab="showWatch" data-idx="${esc(x.id)}"><b>${esc(x.query)}</b></button>
      <p>${esc(x.question)} ${esc(x.project)}</p><small>${opts.find(([k])=>k===x.frequency)[1]} · ${when(data.feeds[x.id]?.checked)}</small>
      ${data.feeds[x.id]?.failed?.length?`<p class="fg">${esc(data.feeds[x.id].failed.join(' / '))} · ${word('查詢未成功','Check failed')}</p>`:''}
      ${row(btn('check',word('檢查','Check'),i),btn('editWatch',word('編輯','Edit'),i),remove('watches',i))}</article>`)}
    ${open.length?sub(word('未解問題','Open questions'))+arr(open.slice(0,12),n=>btn('followQuestion',esc(n.question),graph.nodes.indexOf(n),'lb-link')):''}</div>
    <div>${sub(word('依問題與圖譜排序','Ranked against your questions and map'))}
    ${found.length?(pages>1?row(btn('prevFeed','←'),(feedPage+1)+' / '+pages,btn('nextFeed','→')):'')+arr(found.slice(feedPage*30,feedPage*30+30),(p,k)=>{const i=k+feedPage*30;return `<article class="lb-paper"><small>${esc(p.watch)} · ${esc(p.origins.join(' · '))} · ${when(p.at)}</small>
      <h3>${esc(p.title)}</h3><p>${p.previous?`${esc(p.previous)} → ${esc(p.ref)} · `:''}${esc([...new Set([...p.ask,...p.questions,...p.bridge])].slice(0,8).join(' · '))}</p>
      ${row(btn('read',word('探索','Discover'),i),btn('keep',word('加入文獻庫','Save paper'),i),btn('exclude',word('少推薦','Show less'),i),go(p.ref))}</article>`;}):empty((queries.length?word('按「檢查」取得新論文，或切換時間範圍。','Check a watch for new papers or change the time range.'):word('先試離線範例。從導讀選一篇論文，或預覽 Transformer 知識包，匯入後就能產生學習路徑。','Try it offline. Explore a reading guide or preview the Transformer pack and import it to plan a learning path.'))+row(primary('explore',word('探索導讀','Try the guide')),btn('learnDemo',word('預覽知識包','Preview pack'))))}</div></div>`);
 }

function library(){
   const list=data.papers.map((p,i)=>({p,i})).filter(({p})=>key([p.title,p.authors,p.ref,p.venue,p.year,...p.topics].join(' ')).includes(key(libraryQ)));
   const count=Math.ceil(list.length/40)||1;page=Math.min(Math.max(page,0),count-1);
   main(title(word('文獻庫','Paper library'),row(`${list.length} / ${data.papers.length}`,o.hasFeed?.()?btn('feed',word('回到論文清單','Back to feed')):''))+
    row(input('Search',libraryQ,word('標題、作者、識別碼','Title, author or identifier')),btn('searchPapers',word('篩選','Filter')),btn('fromGraph',word('從圖譜加入','From map')))+
    `<input type="file" id="lbBibliography" accept=".bib,.json" hidden>`+
    `<details class="lb-exchange"><summary>${word('書目匯入與匯出','Import and export')}</summary>`+
    row(btn('bibOpen',word('匯入 BibTeX / Zotero JSON','Import BibTeX / Zotero JSON')),btn('bib','BibTeX ↓'),btn('csl','CSL JSON ↓'),btn('related',word('文獻回顧草稿 ↓','Review outline ↓')))+
    `<p>${word('可從 Zotero 匯出 CSL JSON 再匯入這裡。書目與「有幫助／少推薦」的回饋留在本機。匯出範圍是目前篩選結果。','Exchange CSL JSON with Zotero. Feedback stays here. Exports include the current filtered list.')}</p></details>`+
    (libraryImport.length?`<details open><summary>${libraryImport.length} ${word('筆待匯入','records to import')}</summary>
    ${arr(libraryImport.slice(0,8),p=>`<p>${esc(p.title)} · ${esc(p.year)}</p>`)}${primary('bibSave',word('確認加入並去重','Import and deduplicate'))}${btn('discard',word('取消','Cancel'))}</details>`:'')+
    (count>1?row(btn('prev','←'),`${page+1} / ${count}`,btn('next','→')):'')+
    (list.length?arr(list.slice(page*40,page*40+40),({p,i})=>`<article class="lb-paper">
      <small>${esc([p.authors,p.year,p.venue].filter(Boolean).join(' · '))}</small>
      <h3>${esc(p.title)}</h3>${go(p.ref)}
      ${row(btn('inspect',word('探索','Discover'),i),btn('like',word('有幫助','Useful'),i,p.vote===1?'pri':'ln'),btn('dislike',word('少推薦','Show less'),i,p.vote===-1?'pri':'ln'),
      btn('appendPaper',word('加入比較表','Add to table'),i),remove('papers',i))}</article>`):empty(word('從探索加入書目、匯入文獻或載入現有圖譜。','Save from Discover, import references or load your map.'))));
   $('Body')._papers=list.map(x=>x.p);
 }
 async function compare() {
   await docs.load();
   if(stale()||tab!=='compare')return;
   const folder=ctx.folder;
   items=docs.list(folder?.id).filter(x=>!x.lesson);
   if(folder){
     // Only files explicitly added via this dialog can extend the folder.
     const added=ctx.extra||[];
     for(const x of added)if(!items.some(i=>i.sha===x.sha))items.push(x);
   }else if(!selected.size && o.doc()?.kind==='pdf')selected.add(o.doc().sha256);
   const heading=word('跨檔問答','Ask across files')+(folder?' · '+esc(folder.name):'');
   main(title(heading,btn('addDocs',icon('plus')+word('加入 PDF','Add PDFs')))+`
   <input type="file" id="lbFiles" accept="application/pdf,.pdf" multiple hidden>
   <div class="lb-docs">${arr(items,(x,i)=>`<label><input type="checkbox" data-doc="${i}" ${selected.has(x.sha)?'checked':''}>${esc(x.name)}</label>`)||
     empty(word('打開 PDF 或加入要比較的檔案。','Open a PDF or add papers for comparison.'))}</div>
   ${row(input('Term','',word('跨檔搜尋文字或筆記','Search text and notes')),btn('scan',word('搜尋','Search')))}
   ${row(input('Fields',fields,word('要比較的欄位，以逗號分隔','Fields, separated by commas'),720),btn('select',word('擷取比較段落','Select passages')),btn('full',word('全文選材','Full text')))}
   <div id="lbResults"></div>
   ${sub(word('送出前核對選材','Review sources before sending'))}<div id="lbBasket"></div>
   <textarea id="lbAsk" rows="2" maxlength="2000" placeholder="${word('輸入要問的問題','Ask about these sources')}">${esc(question)}</textarea>
   ${row(primary('ask',word('一起問','Ask together')),btn('matrix',word('建立比較表','Compare')),btn('clear',word('清空選材','Clear')),o.workspace?btn('toBasket',word('加入選材','Add to selection')):'',`<span id="lbCost"></span>`)}
   <div id="lbAnswer"></div>
   ${sub(word('證據收藏','Saved evidence'))}<div id="lbEvidence"></div>`);
   $('Term').value=ctx.term||'';paintSelection();paintAnswer();await evidence();
   if(!stale() && tab==='compare' && material.length && !answer)$('Basket').scrollIntoView({block:'nearest'});
 }
 async function evidence(){
   const result=await api('research/library',{});
   if(!$('Evidence'))return;
   review=result.items;
   $('Evidence').innerHTML=arr(review.slice(0,200),(x,i)=>`<article><b>${esc(x.title)}</b> <small>${esc(x.source.name)} · p. ${x.source.page}</small>
     <p>${esc(clip(x.source.text,420))}</p>${row(btn('evidenceGo',word('回原文','Locate'),i),btn('evidenceAdd',word('選取','Select'),i),btn('evidenceDelete',word('移除','Remove'),i))}</article>`);
 }
 function paintSelection(){
   const chosen=material.filter(m=>m.use),num=batches(chosen).length;
   $('Basket').innerHTML=arr(material,(m,i)=>`<article><label><input type="checkbox" data-use="${i}" ${m.use?'checked':''}>[${i+1}] ${esc(m.name)} · p. ${m.page}</label>
     ${imagePreview(m)}<p>${esc(clip(m.text||(m.rect?word('框選圖片','Selected region'):word('掃描頁圖片','Scanned page')),450))}</p>${row(btn('locate',word('回原文','Locate'),i),btn('saveSource',word('收藏證據','Save evidence'),i),btn('mapSource',word('加入圖譜','Map this'),i))}</article>`);
   $('Cost').textContent=`${o.model().name} · ${chosen.length} ${word('段','selections')} · ${num+(num>1?1:0)} ${word('次模型請求上限','calls at most')}`;
 }
 function paintAnswer(){
   if(!answer){$('Answer').innerHTML='';return;}
   const txt=esc(answer.answer).replace(/\[(?:S)?(\d+)\]/g,(s,n)=>answer.sources[n-1]?btn('source','['+n+']',n-1,'lb-citation'):s);
   $('Answer').innerHTML=`<h3>${esc(answer.model)}</h3><div class="lb-prose">${txt}</div>`+
    (answer.fields.length?row(primary('storeMatrix',word('儲存為比較表','Save comparison')),
      data.tables.length?select('MergeTable',data.tables.map(x=>[x.id,clip(x.title,55)+(x.project?' · '+x.project:'')]),table?.id||data.tables[0].id):'',
      data.tables.length?btn('extendMatrix',word('併入選定表格','Merge into selected table')):''):'')+
    arr(answer.cells,(c,i)=>`<article><b>${esc(c.field)} · ${esc(c.value)}</b><p>${esc(c.condition)}</p>
     <blockquote>${esc(c.quote)}</blockquote>
     ${row(btn('source',esc(answer.sources[c.source-1]?.name)+' · p. '+answer.sources[c.source-1]?.page,c.source-1),btn('auditCell',word('核對主張','Check claim'),i))}
     <p id="lbVerdict${i}"></p></article>`);
 }
 async function scan(op){
   remember();const q=val('Term'),fs=split(fields).slice(0,16),list=items.filter(x=>selected.has(x.sha));
   if(!list.length||list.length>10)throw Error(word('請選取 1 至 10 份文件。','Select 1–10 documents.'));
   if(op==='scan'&&!q)return $('Term').focus();
   const msg=[],output=[],sig=signal();
   for(const x of list){
     status(x.name);
     const rows=[];
     const stat=await docs.read(x,sig,r=>{
       if(op==='full')rows.push(...(r.blob?[r]:splitPage(r)));
       else if(rows.length<600){const hit=passage(r,q,op==='scan'?null:fs);if(hit)rows.push(hit);}
     },op==='scan'?allKinds:originalKind,[],op==='full');
     if(stat.problem)msg.push(x.name+' · '+stat.problem);
     if(stat.blank&&op!=='full')msg.push(x.name+' · '+stat.blank+' '+word('頁無文字','pages without text'));
     output.push(...(op==='select'?selectPassages(rows,10):op==='scan'?rows.slice(0,35):rows));
   }
   if(sig.aborted||stale())return;
   if(output.length>500||output.reduce((n,r)=>n+(r.blob?.size||0)+r.text.length,0)>96000000)throw Error(word('選材太多，請減少文件。','Too many sources. Choose fewer files.'));
   releasePreviews();material=output.map(r=>({...r,use:op!=='scan'}));answer=null;
   $('Results').textContent=`${output.length} ${word('段選材','selections')} · ${msg.join(' / ')}`;
   paintSelection();paintAnswer();status(word('請核對選材','Review your selection'));
 }
 async function ask(matrix){
   remember();const rows=material.filter(x=>x.use),fs=matrix?split(fields):[];
   if(!rows.length||fs.length>16||matrix&&(!fs.length||new Set(rows.map(r=>r.sha)).size<2))throw Error(word('請勾選來源。比較需兩份文件、1 至 16 欄。','Select sources. A comparison needs two papers and 1–16 fields.'));
   const q=question||(matrix?word('比較這些論文，標出不可直接比較的條件。','Compare these papers. Describe differences in conditions.'):'');
   if(!q)return $('Ask').focus();
   const sig=signal(),job={model:o.model().id,question:q,fields:fs,sources:rows,done:[]};
   const result=await analyze(job,sig,status,allowed);
   if(stale()||sig.aborted)return;
   answer={...result,sources:rows,fields:fs};
   paintAnswer();$('Answer').scrollIntoView({block:'start'});status(word('請回原文核對結果。','Check the original evidence.'));
 }
 function captureMatrix(extend){
   const target=extend?data.tables.find(x=>x.id===val('MergeTable')):null;
   if(extend&&!target)throw Error(word('請選擇已有的比較表。','Choose an existing table.'));
   const t=target?copy(target):{...defaults(),fields:[]};
   t.fields=[...new Set([...t.fields,...answer.fields])];
   if(t.fields.length>16)throw Error('16 fields');
   for(const s of answer.sources)if(!t.entries.some(e=>e.sha===s.sha))t.entries.push({key:s.sha,sha:s.sha,title:s.name,ref:'',cells:[]});
   for(const c of answer.cells){
     const r=answer.sources[c.source-1];if(!r)continue;
     const e=t.entries.find(p=>p.sha===r.sha);
     if(e.cells.some(x=>x.field===c.field&&x.value))continue;
     const source={...anchorOf(r),name:r.name,sha:r.sha,kind:r.kind,quote:c.quote.slice(0,3000),page:r.page};
     e.cells=e.cells.filter(v=>v.field!==c.field);
     e.cells.push({field:c.field,value:c.value,condition:c.condition,source,checked:false});
   }
   return t;
 }

function chooseTable(){
   table??=copy(data.tables[0]||defaults());
   return select('Tables',[[null,word('新比較表','New table')],...data.tables.map(t=>[t.id,t.title])],table.id||null);
 }
 function tables(){
   const chooser=chooseTable(),t=table;
   const rows=arr(t.entries,(r,i)=>`<tr><th>${esc(r.title)} ${go(r.ref)}${btn('dropRow','×',i,'lb-quiet')}</th>
    ${arr(t.fields,(field,j)=>{
      const c=r.cells.find(s=>s.field===field);
      return `<td><button data-lab="cell" data-idx="${i}" data-field="${j}" class="lb-cell ${c?.checked?'confirmed':''}">${esc(c?.value||'NR')}<small>${c?.checked?'✓ ':''}${esc(c?.condition||'')}</small></button>
      ${c?.source?btn('cellSource','↗ p. '+c.source.page,i,'lb-quiet',`data-field="${j}"`):''}</td>`;
    })}</tr>`);
   const related=data.papers.filter(p=>!t.entries.some(e=>e.key===p.key));
   const terms=new Set(tokens(t.entries.map(e=>e.title).join(' ')+' '+t.project));
   const candidates=related.map(p=>({p,match:tokens(p.title).filter(t=>terms.has(t)).length})).sort((a,b)=>b.match-a.match).slice(0,30);
   main(title(word('比較表與缺口','Tables and gaps'),row(chooser,btn('newTable',word('新建','New')),btn('tableCSV','CSV ↓')))+
    `<details class="lb-table-config" ${!t.id?'open':''}><summary>${word('表名、專案與欄位','Table name, project and columns')}</summary>`+
    row(input('TableName',t.title,word('表名','Name'),180),input('Project',t.project,word('專案','Project'),80),primary('saveTable',word('儲存','Save')),t.id?remove('tables',data.tables.findIndex(x=>x.id===t.id)):'')+
    row(input('Headers',t.fields.join(', '),word('欄位，以逗號分隔','Comma-separated fields'),800),btn('applyFields',word('更新欄位','Set columns')))+'</details>'+
    row(candidates.length?select('Entry',candidates.map(({p,match})=>[data.papers.indexOf(p),(match?'· ':'')+clip(p.title,54)]),null):'',candidates.length?btn('append',word('加一列','Add row')):'',btn('toCompare',word('從 PDF 擷取','Compare PDFs')))+
    `<p>${word('點儲存格編輯數值與出處。NR 表示尚無數值。','Select a cell to edit its value and evidence. NR means no value yet.')}</p>
    <div class="lb-scroll"><table><thead><tr><th>${word('文獻','Paper')}</th>${arr(t.fields,f=>`<th>${esc(f)}</th>`)}</tr></thead><tbody>${rows}</tbody></table></div><div id="lbEditor"></div>
    ${sub(word('研究缺口 · 限本表證據','Research gaps · This table only'))}

    ${arr(gaps(t),(g,j)=>`<article class="lb-gap"><b>${esc(g.field)}</b>${row(
      `<span>${word('已核對','Verified')} ${g.present.length}/${t.entries.length}</span><span>${word('待核對','Check')} ${g.unverified.length}</span><span>NR ${g.missing.length}</span>`,
      `<span>${word('不同條件','Conditions')} ${g.conditions.length}</span>`,btn('gap',word('追查','Follow up'),j),btn('gapIdea',word('建立假說','Hypothesis'),j))}
      <small>${esc(g.missing.map(p=>p.title).slice(0,6).join(' · '))}</small></article>`)}`);
 }
 function cellEditor(i,j){
   const f=table.fields[j],r=table.entries[i],c=r.cells.find(x=>x.field===f)||{};
   const s=c.source||{};
   $('Editor').innerHTML=`<h3>${esc(r.title)} · ${esc(f)}</h3>
    ${row(input('CellValue',c.value,word('數值或說明','Value'),2000),input('Condition',c.condition,word('平台、基準與條件','Platform, baseline and conditions'),2000))}
    ${row(input('CellRef',s.ref||r.ref,'DOI / arXiv'),input('CellPage',s.page||1,word('頁碼','Page'),6))}
    <textarea id="lbQuote" maxlength="3000" placeholder="${word('引文','Source excerpt')}">${esc(s.quote||'')}</textarea>
    ${row(`<label><input id="lbChecked" type="checkbox" ${c.checked?'checked':''}>${word('已核對原文及條件','I checked the source and conditions')}</label>`,btn('applyCell',word('套用並儲存','Apply and save'),i,'pri',`data-field="${j}"`))}`;
   $('Editor').scrollIntoView({block:'nearest'});
 }
 function hypotheses(){
   hypo??=copy(data.hypotheses[0]||{title:'',test:'',project:'',status:'open',evidence:[]});
   const h=hypo;
   sourceList=graph.nodes.filter(n=>n.quote||n.summary).map(n=>({...anchorOf(n),name:paperName(n),sha:n.sha||'',ref:n.ref,page:n.page||1,quote:n.quote||n.summary,kind:n.kind}));
   for(const t of data.tables)for(const p of t.entries)for(const c of p.cells)if(c.source)sourceList.push(c.source);
   for(const e of review)sourceList.push({...e.source,quote:e.source.quote||clip(e.source.text||e.title,3000)});
   main(title(word('研究假說','Hypotheses'),select('Hypotheses',[[null,word('新假說','New hypothesis')],...data.hypotheses.map(x=>[x.id,clip(x.title,65)])],h.id||null))+
    row(input('HName',h.title,word('待驗證的主張','Claim to test'),500),select('HStatus',[['open',word('待驗證','Open')],['tested',word('已測試','Tested')],['rejected',word('已否證','Rejected')]],h.status))+
    `<textarea id="lbTest" maxlength="1800" rows="3" placeholder="${word('要控制哪些條件？什麼觀察可以否證？','What must be controlled? What would falsify the claim?')}">${esc(h.test)}</textarea>`+
    row(input('Project',h.project,word('專案','Project'),80),primary('saveHypo',word('儲存','Save')),btn('newHypo',word('新建','New')),btn('counter',word('搜尋反例','Find counterevidence')),h.id?remove('hypotheses',data.hypotheses.findIndex(x=>x.id===h.id)):'')+
    sub(word('連結圖譜、比較表或收藏的證據','Link evidence from your map, tables and saved excerpts'))+
    row(select('Proof',sourceList.map((s,i)=>[i,clip(s.name,30)+' · '+clip(s.quote,66)]),null),select('Side',[['for',word('支持','Supports')],['against',word('反對','Challenges')],['context',word('背景','Context')]],'for'))+
    row(input('ProofNote','',word('適用條件或質疑','Conditions or concerns'),1600),btn('addProof',word('連結並儲存','Link and save')))+
    arr(['for','against','context'],(k,i)=>sub([word('支持','Supporting'),word('反對','Contrary'),word('背景','Context')][i])+
     arr(h.evidence,(e,j)=>e.side!==k?'':`<article><b>${esc(e.source.name)}</b><p>${esc(e.source.quote)}</p><small>${esc(e.note)}</small>
       ${row(btn('proofSource',word('查看來源','Open source'),j),btn('dropProof',word('解除連結','Unlink'),j))}</article>`)));
 }
 function learn(){
   const concepts=[...new Set(graph.nodes.flatMap(n=>n.topics))];
   topic||=concepts[0]||'';
   const plan=learningPath(graph.nodes,topic,data.lessons);
   const levels=[word('未知','New'),word('接觸過','Seen'),word('學習中','Learning'),word('已理解','Understood'),word('已應用','Applied')];
   const next=plan.find(x=>x.stage<3);
   main(title(word('學習路徑','Learning paths'),btn('learnDemo',word('載入入門知識包','Try a starter pack')))+
    row(input('Topic',topic,word('要學的概念或別名','Concept or alias'),120),primary('plan',word('產生路徑','Plan')),btn('bridge',word('跨領域探索','Bridge fields')))+
    `<datalist id="lbTerms">${arr(concepts.slice(0,1500),s=>`<option value="${esc(s)}"></option>`)}</datalist>
     <p>${word('依照圖譜中的需要、使用與延伸關係排列。學習程度由你設定，已理解的概念會跳過。','Uses prerequisites, methods and extensions in your map. Set your level to skip concepts you already know.')}</p>
     ${plan.length?`<div class="lb-path">${arr(plan,(step,i)=>btn('step',(i+1)+' · '+esc(step.topic),i,step===next?'pri':step.stage>=3?'lb-known':'ln'))}</div>`:empty(word('圖譜中找不到此概念。可先匯入入門知識包或建立連結。','No match in your map. Import a starter pack or add a connection.'))}
     <div id="lbLesson"></div>`);
   $('Topic').setAttribute('list','lbTerms');$('Lesson')._plan=plan;
   if(plan.length)step(plan.indexOf(next)>=0?plan.indexOf(next):plan.length-1,levels);
   $('Lesson')._levels=levels;
 }
 function step(i,levels=$('Lesson')._levels){
   const s=$('Lesson')._plan[i],known=data.lessons.find(x=>key(x.topic)===key(s.topic));
   lesson=s;learnQ=null;
   const quotes=s.evidence.filter(n=>n.summary||n.quote);
   $('Lesson').innerHTML=title(esc(s.topic),select('Stage',levels.map((l,i)=>[i,l]),s.stage))+
    `<p>${word('先用自己的話解釋，再展開來源核對。','Explain the concept first, then check the sources.')}</p>
    ${arr(s.evidence.slice(0,12),(n,j)=>`<details><summary>${esc(n.topics.join(' → '))} · ${esc(label(n.relation))}</summary><p>${esc(n.summary||n.quote||paperName(n))}</p>${btn('lessonSource',word('回看紀錄','Review entry'),j)}</details>`)}
    <textarea rows="3" maxlength="1800" id="lbLearnNote" placeholder="${word('寫下你的理解','Your explanation')}">${esc(known?.note||'')}</textarea>
    ${row(primary('progress',word('保存程度並繼續','Save and continue')),btn('prereq',word('找入門資料','Find introductions')),quotes.length?btn('teach',word('AI 整理教材','AI study guide')):'',btn('quiz',word('小測驗','Practice')))}
    <div id="lbExercise"></div>`;
 }
 function practice(){
   const n=lesson.evidence.find(x=>x.topics.length>1);
   const question=n?`${n.topics[0]} · ${label(n.relation)} · ?`:word('哪一份來源提及這個概念？','Which source mentions this concept?');
   const target=n?n.topics[1]:paperName(lesson.evidence[0]);
   learnQ={target};
   $('Exercise').innerHTML=`<h3>${esc(question)}</h3>${row(input('Guess','',word('輸入答案','Your answer')),btn('grade',word('核對','Check')))}<p id="lbGrade"></p>`;
 }

function packs(){
   const all=[...examples,...data.bundles];
   main(title(word('知識包與整合','Packs and integrations'),btn('makePack',word('從圖譜製作','From my map')))+
    row(btn('packOpen',word('讀取 JSON','Open JSON')),btn('wikiOpen',word('讀取 Obsidian 筆記','Open Obsidian notes')),input('Remote','','https://raw.githubusercontent.com/…/map.json',500),btn('remote',word('抓取公開檔','Fetch public file')))+
    `<input type="file" id="lbPack" accept=".json" hidden><input type="file" id="lbWiki" accept=".md" multiple hidden>
     <p>${word('只讀公開 raw JSON。匯入或合併之前先預覽。筆記匯入只取檔名與雙向連結，請核對私人字詞。','Preview before merging. Public downloads accept raw JSON only. Markdown import reads note names and wiki links. Check terms for private details.')}</p>
     ${embedded?`<details id="lbConnections"><summary>${word('Zotero、Obsidian 和外部工具','Zotero, Obsidian and external tools')}</summary>
      <p>${word('文獻庫可交換 BibTeX 和 CSL JSON。選取 Markdown 筆記匯入雙向連結，或預覽知識包再匯出到 Obsidian。','Use the library for BibTeX and CSL JSON. Import wiki links from Markdown or export a pack to Obsidian.')}</p>
      ${row(btn('nav',word('開啟文獻庫','Open library'),'library'),btn('wikiOpen',word('選取筆記','Choose notes')))}
      <p>${word('Reader Companion 的 MCP 與 Python 介面只讀取你指定的資料夾。連線方式見專案中的 public/COMPANION.md。','The MCP and Python interfaces read only the selected folder. See public/COMPANION.md for setup.')}</p></details>`:''}
     <div class="lb-collections">${arr(all,(x,i)=>`<article><small>${i<examples.length?word('內建','Built in'):word('本機','Local')} · ${esc(x.version)} · ${x.links.length} ${word('筆','links')}</small><h3>${esc(x.title)}</h3>
     ${row(btn('preview',word('預覽','Preview'),i),btn('fork','Fork',i),i>=examples.length?remove('bundles',i-examples.length):'')}</article>`)}</div>
     <div id="lbPackView"></div>`);
   if(bundle)preview(bundle);
 }
 function preview(b){
   bundle=readPack(b);const all=[...examples,...data.bundles],known=new Set(graph.nodes.map(signature));
   const existing=new Set(bundle.links.map(signature));
   const changes=other?other.links.filter(x=>!existing.has(signature(x))):[];
   $('PackView').innerHTML=`<div class="lb-rule"></div>${row(input('PackName',bundle.title,word('名稱','Name'),120),input('Version',bundle.version,word('版本','Version'),48),input('License',bundle.license,word('授權','License'),100))}
   <p>${esc(bundle.parent)} · ${word('只保留選取的概念、類別、關係、公開編號與路徑。','Only selected concepts, types, relations, identifiers and paths are included.')}</p>
   ${row(select('Merge',all.map((x,i)=>[i,clip(x.title,42)+' · '+x.version]),null),btn('diff',word('看差異','Compare')),other?btn('merge',word('合併新增項目','Merge additions')):'')}
   ${other?`<p>${esc(other.title)} · +${changes.length} · ${word('原有項目保留','Original entries retained')}</p>${arr(changes.slice(0,10),x=>`<small>+ ${esc(x.topics.join(' → '))}</small><br>`)}`:''}
   <div class="lb-choices">${arr(bundle.links,(n,i)=>`<label><input data-link="${i}" type="checkbox" checked> ${known.has(signature(n))?'✓':'+'} ${esc(n.topics.join(' → '))} <small>${esc(label(n.kind))} · ${esc(label(n.relation))} · ${esc(n.ref)}</small></label>`)}</div>
   ${row(primary('install',word('加入我的圖譜','Add to map')),btn('savePack',word('另存本機版本','Save local version')),btn('downloadPack','JSON ↓'),btn('obsidian','Obsidian ↓'))}`;
   $('PackView').scrollIntoView({block:'nearest'});
 }
 function selectedPack(){
   const indexes=[...d.querySelectorAll('[data-link]:checked')].map(e=>+e.dataset.link);
   if(!indexes.length)throw Error(word('請選擇要保留的連結。','Select links first.'));
   const links=indexes.map(i=>{const {from,...n}=bundle.links[i];return {...n,...(indexes.includes(from)&&{from:indexes.indexOf(from)})};});
   return readPack({...bundle,title:val('PackName'),version:val('Version'),license:val('License'),links});
 }
 function newIdea(part={}){
   hypo={title:'',test:'',status:'open',project:'',evidence:[],...part};tab='hypotheses';nav();hypotheses();
 }
 async function saveTable(){
   if(!table.title)throw Error(word('請輸入比較表名稱。','Enter a table name.'));
   await save('tables',table);table=copy(data.tables.find(x=>x.id===table.id)||data.tables[0]);
   tab='tables';nav();tables();
 }
 async function append(p){
   if(!p)return;
   table??=copy(data.tables[0]||defaults());
   if(!table.entries.some(e=>e.key===p.key))table.entries.push({key:p.key,title:p.title,ref:p.ref,sha:p.sha,cells:[]});
   await saveTable();
 }
 async function saveHypo(){
   if(!hypo.title)throw Error(word('請輸入假說。','Enter a claim.'));
   await save('hypotheses',hypo);hypo=copy(data.hypotheses.find(x=>x.id===hypo.id)||data.hypotheses[0]);hypotheses();
 }
 const watchFor=(q,local='')=>{ctx={query:q.slice(0,150),question:local.slice(0,500)};tab='today';nav();today();};
 async function action(op,i,el) {
   const n=+i,j=+el.dataset.field;
   remember();
   switch(op){
    case 'nav':return show(i);
    case 'reload':if(await refresh()){table=hypo=bundle=null;return show(tab);}break;
    case 'workspace':return o.workspace(i);
    case 'feed':close();return o.homeList('ris');
    case 'toBasket':{
      const rows=material.filter(m=>m.use);
      if(!rows.length)throw Error(word('請先勾選來源。','Select sources first.'));
      return o.workspace('basket',{rows,question,columns:fields});
    }
    case 'graph':return explore({atlas:true});
    case 'explore':return explore({});
    case 'remove':{
     const collection=el.dataset.type;
     if(!confirm(word('移除這一筆本機紀錄？','Remove this local record?')))return;
     await save(collection,data[collection][n],'remove');
     if(collection==='tables')table=null;
     if(collection==='hypotheses')hypo=null;
     if(collection==='watches'){ctx={};activeWatch='';}
     if(collection==='bundles')bundle=null;
     return show(tab);
    }
    case 'watch':{
     const providers=[...d.querySelectorAll('[data-provider]:checked')].map(e=>e.value);
     if(!val('Query')||!providers.length)throw Error(word('需要關鍵字和至少一個來源。','Choose keywords and a source.'));
     await save('watches',{id:ctx.edit?.id,query:val('Query'),project:val('WatchProject'),question:val('WatchQuestion'),frequency:val('Cadence'),providers});
     ctx={};activeWatch='';return today();
    }
    case 'check':feedPage=0;data=await api('lab/check',{id:data.watches[n].id},signal());o.changed();today();return status(word('已檢查，請留意來源狀態。','Checked. Review source status.'));
    case 'showWatch':activeWatch=i;feedPage=0;return today();
    case 'prevFeed':case 'nextFeed':feedPage+=op==='prevFeed'?-1:1;return today();
    case 'editWatch':ctx={edit:data.watches[n]};return today();
    case 'followQuestion':{const n=graph.nodes[+i];return watchFor(n.topics.join(' '),n.question);}
    case 'read':return explore({paper:found[n]});
    case 'keep':case 'exclude':{
      const item=paper(found[n]),saved=data.papers.find(x=>x.key===item.key);
      await save('papers',{...(saved||item),vote:op==='keep'?1:-1});return today();
    }
    case 'searchPapers':libraryQ=val('Search');page=0;return library();
    case 'prev':case 'next':page+=op==='prev'?-1:1;return library();
    case 'bibOpen':return $('Bibliography').click();
    case 'discard':libraryImport=[];return library();
    case 'fromGraph':libraryImport=graph.nodes.filter(n=>n.ref||n.sha).map(paper).slice(0,2000);return library();
    case 'bibSave':await save('papers',libraryImport,'import');libraryImport=[];return library();
    case 'bib':return download('references.bib',bibtex($('Body')._papers),'text/plain');
    case 'csl':return download('references.json',csl($('Body')._papers));
    case 'related':{
     const notes=$('Body')._papers.map(p=>{
       const matches=graph.nodes.filter(n=>p.sha&&n.sha===p.sha||p.ref&&n.ref&&identity(p.ref)===identity(n.ref));
       return `## ${p.title}\n${p.authors} (${p.year}) ${p.venue}\n${p.ref?urlOf(p.ref):''}\n\n`+
          matches.map(x=>`- ${label(x.kind)} · ${x.summary||x.topics.join(' / ')} ${x.page?'(p. '+x.page+')':''}`).join('\n');
     });
     return download('literature-review.md',notes.join('\n\n'),'text/markdown');
    }
    case 'like':case 'dislike':{const p=data.papers[n],v=op==='like'?1:-1;await save('papers',{...p,vote:p.vote===v?0:v});return library();}
    case 'inspect':return explore({paper:data.papers[n]});
    case 'appendPaper':return append(data.papers[n]);
    case 'addDocs':return $('Files').click();
    case 'scan':case 'select':case 'full':return scan(op);
    case 'clear':releasePreviews();material=[];answer=null;paintSelection();return paintAnswer();
    case 'ask':case 'matrix':return ask(op==='matrix');
    case 'locate':return locate(material[n]);
    case 'source':return locate(answer.sources[n]);
    case 'saveSource':{
      const m=material[n];
      if(!m.text&&!m.rect)throw Error(word('這是掃描頁，請在閱讀器框選後建圖。','Use a region in the reader for scanned pages.'));
      await api('research/library',{op:'save',source:{...m,quote:m.quote||m.text},title:clip(m.text||m.name+' · p. '+m.page,90),group:table?.project||''});
      await evidence();return status(word('已收藏','Saved'));
    }
    case 'mapSource':{
      const m=material[n];await o.locate(m,byRef(m.ref||''));
      if(o.doc()?.sha256!==m.sha)throw Error(word('請重新開啟同一份文件。','Reopen the same file.'));
      return explore({page:m.page,text:m.quote||m.text,rect:m.rect});
    }
    case 'evidenceGo':return locate(review[n].source);
    case 'evidenceAdd':{
      const r=review[n].source;
      if(!r.text && r.rect && o.workspace){
        const blob=await docs.withDoc(r,async d=>(await (await d.page(r.page)).crop(r.rect)).blob);
        if(!stale())material.push({...r,blob,use:true});
      }else if(r.text)material.push({...r,use:true});
      else throw Error(word('請回原文重新選取圖片。','Select the image again in its source.'));
      if(!stale())paintSelection();return;
    }
    case 'evidenceDelete':await api('research/library',{op:'remove',id:review[n].id,at:review[n].at});return evidence();
    case 'auditCell':{
      const c=answer.cells[n];
      if(!confirm(word('送出這個數值和所引來源，請模型核對？','Send this value and cited sources for review?')))return;
      const a=await audit([{text:[c.field,c.value,c.condition].join(' '),refs:[c.source,...(c.contextSources||[])]}],answer.sources,o.model().id,signal());
      if(allowed())$('Verdict'+i).textContent=a.items[0].status+' · '+a.items[0].reason;
      return;
    }
    case 'storeMatrix':case 'extendMatrix':table=captureMatrix(op==='extendMatrix');return saveTable();
    case 'newTable':table=defaults();return tables();
    case 'saveTable':return saveTable();
    case 'applyFields':{
      const cols=split(val('Headers'));if(!cols.length||cols.length>16||cols.some(x=>x.length>64))throw Error('1–16 fields');
      const drops=table.entries.some(e=>e.cells.some(c=>!cols.includes(c.field)));
      if(drops&&!confirm(word('移除欄位會清除其中的資料，確定繼續？','Removing columns discards their cells. Continue?')))return;
      for(const e of table.entries)e.cells=e.cells.filter(c=>cols.includes(c.field));
      table.fields=cols;tables();d.querySelector('.lb-table-config').open=true;return;
    }
    case 'append':if(val('Entry')!=='')return append(data.papers[+val('Entry')]);break;
    case 'toCompare':fields=table.fields.join(', ');return show('compare');
    case 'dropRow':if(confirm(word('移除這列並儲存？','Remove this row and save?'))){table.entries.splice(n,1);return saveTable();}break;
    case 'cell':return cellEditor(n,j);
    case 'cellSource':return locate(table.entries[n].cells.find(c=>c.field===table.fields[j]).source);
    case 'applyCell':{
      const e=table.entries[n],field=table.fields[j],ref=reference(val('CellRef')),old=e.cells.find(c=>c.field===field);
      if(val('CellRef')&&!ref)throw Error('DOI / arXiv');
      const page=Number(val('CellPage'));
      const source={...(page===old?.source?.page?anchorOf(old.source):{}),name:e.title,sha:e.sha||'',ref,page,quote:val('Quote'),kind:'note'};
      const checked=$('Checked').checked;
      if(checked&&(!source.quote||!(ref||e.sha)))throw Error(word('已核對的格子需有文件或識別碼及引文。','Provide a source and quote before marking a cell verified.'));
      const c={field,value:val('CellValue'),condition:val('Condition'),source,checked};
      if(old)Object.assign(old,c);else e.cells.push(c);
      return saveTable();
    }
    case 'tableCSV':return download('comparison.csv',csv([['Paper','ID','Field','Value','Conditions','Source','Page','Quote','Reviewed'],
      ...table.entries.flatMap(p=>table.fields.map(f=>{const c=p.cells.find(c=>c.field===f);return [p.title,p.ref,f,c?.value||'NR',c?.condition,c?.source?.ref,c?.source?.page,c?.source?.quote,c?.checked?'yes':'no'];}))]),'text/csv');
    case 'gap':return watchFor(table.project+' '+table.fields[n],table.title+' / '+table.fields[n]);
    case 'gapIdea':return newIdea({title:table.title+' · '+table.fields[n]+'?',project:table.project});
    case 'newHypo':return newIdea();
    case 'saveHypo':return saveHypo();
    case 'counter':return explore({terms:tokens(hypo.title).slice(0,5),search:tokens(hypo.title).slice(0,5).join(' ')+' limitations replication',ranking:'counter'});
    case 'addProof':{
      const s=sourceList[+val('Proof')];if(!s)throw Error(word('先收藏一筆證據。','Save evidence first.'));
      hypo.evidence.push({side:val('Side'),note:val('ProofNote'),source:s});return saveHypo();
    }
    case 'dropProof':hypo.evidence.splice(n,1);return saveHypo();
    case 'proofSource':return locate(hypo.evidence[n].source);
   }

switch(op){
    case 'learnDemo':other=null;tab='packs';nav();bundle=examples[1];return packs();
    case 'plan':topic=val('Topic');return learn();
    case 'step':return step(n);
    case 'progress':{
      const old=data.lessons.find(x=>key(x.topic)===key(lesson.topic));
      await save('lessons',{id:old?.id,topic:lesson.topic,stage:+val('Stage'),note:val('LearnNote')});return learn();
    }
    case 'prereq':return explore({terms:[lesson.topic],search:lesson.topic+' tutorial survey',ranking:'basics'});
    case 'bridge':return explore({terms:split(val('Topic')),search:val('Topic'),ranking:'bridge'});
    case 'lessonSource':return explore({entry:lesson.evidence[n].id});
    case 'quiz':return practice();
    case 'grade':$('Grade').textContent=(key(val('Guess'))===key(learnQ.target)?'✓ ':'→ ')+learnQ.target;return;
    case 'teach':{
      const sources=lesson.evidence.filter(x=>x.summary||x.quote).slice(0,12).map(x=>({name:paperName(x),sha:x.sha||x.ref||x.id,page:x.page||1,kind:'note',text:[x.quote,x.summary].filter(Boolean).join('\n')}));
      if(!confirm(word('將本概念的引文、摘要與來源名稱交給選定模型，生成一份短教材？','Send the concept excerpts, summaries and source names to your selected model for a short lesson?')))return;
      const q=word('用初學者能懂的例子解釋，列出前置知識、容易誤解的地方與練習，標出來源。','Teach with an example, prerequisites, pitfalls, an exercise and citations.')+' '+lesson.topic;
      const lessonText=await analyze({question:q,fields:[],sources,model:o.model().id,done:[]},signal(),status,allowed);
      if(!stale())$('Exercise').innerHTML=`<div class="lb-prose">${esc(lessonText.answer)}</div>`+arr(sources,(x,i)=>`<small>[${i+1}] ${esc(x.name)} · p. ${x.page}</small><br>`);
      return;
    }
    case 'preview':case 'fork':{
      const x=copy([...examples,...data.bundles][n]);other=null;
      if(op==='fork'){x.parent=(x.title+' @ '+x.version).slice(0,180);x.title=clip(x.title,105)+' · Fork';x.version='1';}
      return preview(x);
    }
    case 'makePack':{
      if(!graph.nodes.length)throw Error(word('圖譜尚無紀錄。','Save a map entry first.'));
      other=null;return preview({...pack(graph.nodes.slice(0,200)),title:word('我的知識包','My collection'),version:'1'});
    }
    case 'diff':{
      const base=selectedPack();other=[...examples,...data.bundles][+val('Merge')];return preview(base);
    }
    case 'merge':{
      const base=selectedPack(),links=combinePacks(base,other);
      base.parent=(base.title+' + '+other.title).slice(0,180);other=null;return preview({...base,version:clip(base.version,36)+'-merge',links});
    }
    case 'packOpen':return $('Pack').click();
    case 'wikiOpen':return $('Wiki').click();
    case 'remote':{
      const result=await api('lab/pack',{url:val('Remote')},signal());if(stale())return;other=null;return preview(result.bundle);
    }
    case 'savePack':{
      const v=selectedPack();
      if(data.bundles.some(p=>p.title===v.title&&p.version===v.version))throw Error(word('此名稱與版本已存在，請換版本。','Choose a new version.'));
      await save('bundles',v);other=null;bundle=v;return packs();
    }
    case 'downloadPack':{const {links,...manifest}=selectedPack();return download('knowledge-pack.json',{schema:'reading-map/1',manifest,links});}
    case 'obsidian':return download('concepts.md',markdown(selectedPack().links),'text/markdown');
    case 'install':{
      const {links}=selectedPack(),old=graph.nodes.length;
      graph=await api('discover/map',{op:'import',rev:graph.rev,pack:{schema:'reading-map/1',links}});
      o.changed();preview(bundle);return status(word('加入圖譜','Added to map')+' · '+(graph.nodes.length-old));
    }
   }
 }
 async function fileInput(el){
   if(el.id==='lbFiles'){
     if(el.files.length>10)throw Error('10 PDFs');
     for(const f of el.files){
       if(!/\.pdf$/i.test(f.name))throw Error('PDF only');
       const x=await docs.attach(f);if(stale())return;o.remember(x.sha,f);selected.add(x.sha);
       if(ctx.folder)(ctx.extra??=[]).push(x);
     }
     return compare();
   }
   const l=[...el.files];if(!l.length)return;
   if(l.reduce((t,f)=>t+f.size,0)>6000000)throw Error('6 MB');
   if(el.id==='lbBibliography'){
     libraryImport=bibliography(await l[0].text());
     if(!libraryImport.length||libraryImport.length>2000){libraryImport=[];throw Error('1–2000 records');}
     if(!stale())library();
   } else if(el.id==='lbPack'){
     const data=JSON.parse(await l[0].text());other=null;if(!stale())preview(data);
   } else if(el.id==='lbWiki'){
     const files=await Promise.all(l.map(async f=>({name:f.name,text:await f.text()})));
     other=null;if(!stale())preview({links:wikiNotes(files),title:'Obsidian',version:'1'});
   }
 }
 async function work(fn){
   if(waiting||stale())return;
   waiting=true;
   const stop=d.querySelector('[data-lab=stop]');stop.hidden=false;
   try{status('');await fn();}
   catch(e){if(!stale())status(e.name==='AbortError'?word('已停止','Stopped'):e.message,true);}
   finally{if(d.contains(stop)){waiting=false;stop.hidden=true;}}
 }
 d.onclick=e=>{
   const b=e.target.closest('[data-lab]');if(!b)return;
   const op=b.dataset.lab;
   if(op==='close')return close();
   if(op==='stop')return controller?.abort();
   if(!data)return;
   work(()=>action(op,b.dataset.idx,b));
 };
 d.onchange=e=>{
   const t=e.target;
   if(t.type==='file')return work(()=>fileInput(t));
   if(t.dataset.doc!==undefined){const sha=items[+t.dataset.doc].sha;return t.checked?selected.add(sha):selected.delete(sha);}
   if(t.dataset.use!==undefined){material[+t.dataset.use].use=t.checked;return paintSelection();}
   if(t.id==='lbTables'){table=copy(data.tables.find(x=>x.id===t.value)||defaults());tables();}
   if(t.id==='lbHypotheses'){hypo=copy(data.hypotheses.find(x=>x.id===t.value)||null);hypotheses();}
   if(t.id==='lbPeriod'){period=+t.value;feedPage=0;today();}
 };
 top.onclick=()=>open();home();
 return {open,mode:home,active,sources:docs,pane:d,busy:()=>waiting,
   suspend(){if(active())remember();seq++;d.hidden=true;},
   reset(){d.hidden=true;clear();}
 };
}
