import {api,toBase64} from './api.js';
import {openFile} from './doc.js';
import {esc} from './render.js';
import {word,label,opts} from './atlas.js';
import {roles,verbs} from './knowledge.js';
import {byRef,split} from './discovery-model.js';

const button=(act,name,cls='ln')=>`<button type="button" class="${cls}" data-ext="${act}">${name}</button>`;
const clean=s=>s.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'\uFFFD').trim();
export const proof=t=>t==='literal'?word('引文已定位','Quote located'):t==='visual'?word('圖像待核對','Check image'):word('未定位引文','Quote not found');

export function extraction(root,{current,page,focus,model,limits,findRef,close,backLabel,commit,allowed,remember}) {
  const can=current?.kind==='pdf', region=can&&current.sha256===focus.sha && !!(focus.quote||focus.rect);
  const $=sel=>root.querySelector(sel);
  let fileList=[],jobs=[],drafts=[],pass=0,ctl,complete=false,disposed=false,made=0;
  const valid=n=>!disposed&&allowed()&&n===pass;
  const report=s=>{if(!disposed)$('.kx-status').textContent=s;};
  const reset=()=>{pass++;ctl?.abort();jobs=[];drafts=[];complete=false;made=0;};
  root.innerHTML=`<section class="kx">
    <div class="kx-bar">${button('back',esc(backLabel||word('返回探索','Back')))}<h2>${word('AI 建立知識圖譜','Build with AI')}</h2><small>${esc(model.name)}</small></div>
    <div class="kx-scroll"><div class="kx-source">
      <label>${word('來源範圍','Source')}
      <select id="kxScope">${region?`<option value="region">${focus.rect?word('框選圖片','Selected image'):word('選取文字','Selected text')}</option>`:''}
      ${can?`<option value="whole">${word('整篇 PDF','Whole PDF')}</option><option value="page">${word('目前頁面','Current page')}</option>`:''}
      <option value="files">${word('多份 PDF','Multiple PDFs')}</option></select></label>
      <label>${word('專案','Project')}<input id="kxGroup" maxlength="80" value="${esc(focus.project||'')}"></label>
      <input id="kxFiles" type="file" accept="application/pdf,.pdf" multiple hidden>
      <div id="kxList"></div><p>${word('先在本機分頁。按「開始擷取」後，文字、頁碼與框選圖會交給上方模型。沒有文字的頁面改送整頁圖片。','Pages are prepared locally. Start extraction sends text, page numbers and selected images to the model above. Pages without text are sent as images.')}</p>
      <div class="ds-row">${button('pick',word('選擇 PDF','Choose PDFs'))}${button('prepare',word('準備資料','Prepare locally'),'pri')}${button('run',word('開始擷取','Start extraction'),'pri')}${button('stop',word('停止','Stop'))}</div></div>
      <div id="kxRows"></div></div>
    <div class="kx-bar"><span class="kx-status" role="status"></span>${button('everything',word('全選','Select all'))}${button('save',word('確認加入','Add reviewed'),'pri')}</div>
  </section>`;
  const scope=$('#kxScope'),group=$('#kxGroup'),rows=$('#kxRows');
  const toggle=(op,on)=>{ $(`[data-ext="${op}"]`).hidden=!on; };
  function controls(busy=false) {
    scope.disabled=busy;toggle('pick',!busy&&scope.value==='files');
    toggle('prepare',!busy&&!jobs.length);
    toggle('run',!busy&&jobs.length&&!complete);toggle('stop',busy);
    toggle('save',!busy&&drafts.length);toggle('everything',!busy&&drafts.length);
  }
  function select(){
    reset();rows.replaceChildren();controls();report('');
    $('#kxList').textContent=scope.value==='files'?fileList.map(f=>f.name).join(' · '):current.name;
  }
  scope.onchange=select;
  $('#kxFiles').onchange=e=>{fileList=[...e.target.files];select();};
  async function prepare(){
    reset();const run=pass;
    const list=scope.value==='files'?fileList:[null];
    if(!list.length||list.length>10)return report(word('請選擇 1 到 10 份 PDF。','Choose 1–10 PDFs.'));
    controls(true);
    let count=0,pics=0,total=0;
    try {
      for(const f of list){
        if(!valid(run))return;
        if(f&&!f.name.toLowerCase().endsWith('.pdf'))throw Error('PDF only');
        const doc=f?await openFile(f,limits):current;
        try{
          if(doc.kind!=='pdf')throw Error('PDF only');
          if(f)remember(doc.sha256,f);
          const meta={sha:doc.sha256,name:doc.name,ref:await findRef(doc)};
          meta.year=byRef(meta.ref)?.year||'';
          const cropped=scope.value==='region',whole=['whole','files'].includes(scope.value);
          const start=whole?1:cropped?focus.page:page;
          const end=whole?doc.pages:start;
          let job;
          for(let i=start;i<=end;i++){
            if(!valid(run))return;
            report(`${doc.name} · ${i} / ${end}`);
            const p=await doc.page(i);
            const text=cropped?focus.quote:clean((await p.text()).items.map(t=>t.s+(t.eol?'\n':' ')).join(''));
            const rect=cropped?focus.rect:null;
            const image=rect?await p.crop(rect,1500):!text?await p.picture():null;
            const data=image?await toBase64(image.blob):null;
            total+=text.length+(data?.length||0);
            if(total>95*1024*1024)throw Error(word('請分批選擇文件。','Please split the selection.'));
            if(data)pics++;count++;
            for(let at=0;at<Math.max(1,text.length);at+=48000) {
              const piece=text.slice(at,at+48000);
              if(!job||job.chars+piece.length>55000||job.pages.length>=55||job.pages.at(-1)?.page===i||(data&&job.images>=2)) {
                job={meta,rect,pages:[],images:0,chars:0};jobs.push(job);
              }
              job.pages.push({page:i,text:piece,...(data&&{data})});
              job.chars+=piece.length;if(data)job.images++;
            }
          }
        } finally {if(f)doc.close();}
      }
      if(valid(run))report(`${count} ${word('頁','pages')} · ${pics} ${word('張圖','images')} · ${jobs.length} ${word('次模型請求','model requests')}`);
    } catch(e) {if(valid(run)){jobs=[];report(e.message);}}
    finally {if(valid(run))controls();}
  }
  function render(){
    rows.innerHTML=drafts.map((n,i)=>`<article class="kx-row" data-entry="${i}">
      <label><input type="checkbox" data-use ${n.use?'checked':''}>${esc(n.name)} · p. ${n.page}
      <small class="${n.check==='literal'?'':'fg'}">${proof(n.check)}</small></label>
      <div class="ds-row"><select data-field="kind" aria-label="${word('分類','Type')}">${opts(roles,n.kind)}</select>
      <input data-field="topics" aria-label="${word('概念','Concepts')}" value="${esc(n.topics.join(', '))}">
      <select data-field="relation" aria-label="${word('關係','Relationship')}">${opts(verbs,n.relation)}</select></div>
      <small>${word('第一個概念 → 第二個概念','First concept → second concept')}</small>
      <textarea data-field="summary" maxlength="1200" rows="2">${esc(n.summary)}</textarea>
      <blockquote>${esc(n.quote || '—')}</blockquote></article>`).join('');
  }
  rows.oninput=e=>{
    const n=drafts[e.target.closest('[data-entry]')?.dataset.entry];if(!n)return;
    if(e.target.hasAttribute('data-use'))n.use=e.target.checked;
    else {const k=e.target.dataset.field;if(k)n[k]=k==='topics'?split(e.target.value):e.target.value;}
  };
  async function run(){
    const id=++pass;ctl=new AbortController();controls(true);
    try {
      while(made<jobs.length){
        const job=jobs[made];
        report(`${word('擷取中','Extracting')} ${made+1} / ${jobs.length} · ${job.meta.name}`);
        const r=await api('discover/extract',{mode:'normal',model:model.id,pages:job.pages},ctl.signal);
        if(!valid(id))return;
        for(const e of r.entries)drafts.push({...job.meta,...e,rect:job.rect,use:e.check==='literal'});
        made++;render();
      }
      complete=true;
      report(drafts.length?`${drafts.length} ${word('筆草稿，請逐項核對。引文定位僅比對文字。','drafts. Review each. Located quotes only confirm a text match.')}`:word('模型沒有提出可用的條目。','No usable entries returned.'));
    } catch(e) {if(valid(id))report(e.message);}
    finally{if(valid(id))controls();}
  }
  root.onclick=async e=>{
    const op=e.target.closest('[data-ext]')?.dataset.ext;
    if(op==='back')return close();
    if(op==='pick')$('#kxFiles').click();
    if(op==='prepare')return prepare();
    if(op==='run')return run();
    if(op==='stop'){pass++;ctl?.abort();jobs=[];controls();report(word('已停止，保留已取得的草稿。','Stopped. Completed drafts remain available.'));}
    if(op==='everything'){const on=drafts.some(n=>!n.use);drafts.forEach(n=>n.use=on);rows.querySelectorAll('[data-use]').forEach(el=>el.checked=on);}
    if(op==='save'){
      const chosen=drafts.filter(n=>n.use).map(n=>({...n,project:group.value.trim()}));
      if(!chosen.length||chosen.length>250||chosen.some(n=>n.topics.length>8||n.topics.length<(n.relation==='mentions'?1:2)||n.topics.some(t=>t.length>64)))
        return report(word('選取 1–250 筆。每個概念最多 64 字，有方向的關係需填兩個概念。','Choose 1–250 entries. Keep each concept within 64 characters. A directed link requires two concepts.'));
      try {await commit(chosen);}catch(e){report(e.message);}
    }
  };
  select();
  return ()=>{disposed=true;reset();root.onclick=null;root.replaceChildren();};
}
