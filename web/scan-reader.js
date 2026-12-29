import {library} from './read-store.js';
const cache=new Map(), key=(doc,n)=>doc.sha256+':'+n;
export async function scanIndex(doc) {
 const prefix=doc.sha256+':';
 const rows=await library('ocr','getAll',IDBKeyRange.bound(prefix,prefix+'\uffff'));
 const byPage=new Map(rows.map(r=>[Number(r.id.slice(prefix.length)),r]));
 cache.set(doc.sha256,byPage);
 if(cache.size>5)cache.delete(cache.keys().next().value);
 return byPage;
}
export function scanText(r) {
 const items=r.words?.length&&!r.manual?r.words:[{s:r.text,box:[0,0,1,1],eol:true}];
 return {items,lines:items,has:!!r.text.trim(),ocr:true,approx:!r.words?.length||r.manual};
}
export function withScans(doc) {
 const m=cache.get(doc?.sha256);
 if(!m?.size)return doc;
 return {...doc,page:async n=>{
  const p=await doc.page(n),r=m.get(n);
  return r?.text?{...p,text:async()=>scanText(r)}:p;
 }};
}
export async function localWorker(progress) {
 const {default:T}=await import('/vendor/ocr/tesseract.esm.min.js');
 return T.createWorker(['eng','chi_tra'],1,{
  workerBlobURL:false,workerPath:location.origin+'/vendor/ocr/worker.min.js',
  corePath:location.origin+'/vendor/ocr-core/tesseract-core-lstm.wasm.js',
  langPath:location.origin+'/vendor/ocr-data',cacheMethod:'none',gzip:true,
  logger:m=>{if(m.status==='recognizing text')progress(Math.round(m.progress*100));}
 });
}
async function recognizePage(d,n,worker,zoom) {
 const p=await d.page(n),cv=document.createElement('canvas');
 // Rendering multiplies the CSS scale by the screen pixel ratio. OCR needs a fixed image size.
 const edge=Math.max(p.w,p.h);
 const target=zoom?Math.min(zoom,3200/edge):Math.min(d.kind==='image'?1:3,2350/edge);
 await p.render(cv,target/(window.devicePixelRatio||1)).done;
 const {data}=await worker.recognize(cv,{}, {text:true,blocks:true});
 const words=[];
 for(const b of data.blocks||[])for(const par of b.paragraphs||[])for(const l of par.lines||[]){
  for(const [i,w] of l.words.entries()){
   const {x0,y0,x1,y1}=w.bbox;
   if(!w.text.trim())continue;
   const box=p.toDoc({x:x0*p.w/cv.width,y:y0*p.h/cv.height,w:(x1-x0)*p.w/cv.width,h:(y1-y0)*p.h/cv.height},1);
   words.push({s:w.text+(i<l.words.length-1?' ':''),box,eol:i===l.words.length-1});
  }
 }
 cv.width=cv.height=1;
 const row={id:key(d,n),text:data.text.trim(),confidence:data.confidence,words,manual:false};
 const old=await library('ocr','get',row.id);
 if(old?.manual)return old;
 await library('ocr','put',row);return row;
}
export async function mountScan(root,o) {
 const d=o.doc(),word=(zh,en)=>o.english?en:zh;
 if(!d||d.kind==='lesson'){root.textContent=word('請先開啟 PDF 或圖片。','Open a PDF or an image first.');return;}
 let closed=false,cancel=false,at=o.page(),seq=0;
 const index=await scanIndex(d);
 root.innerHTML='<div class="rk-page rk-scan"><h2></h2><p></p><div class="rk-actions"></div><div role="status"></div><div class="rk-spread"><figure><canvas></canvas></figure><section><div class="rk-actions"></div><p></p><textarea rows="12"></textarea><div class="rk-actions"></div></section></div></div>';
 const el=s=>root.querySelector(s),status=el('[role=status]'),box=el('textarea'),cv=el('canvas'),info=el('section p');
 const actions=root.querySelectorAll('.rk-actions');
 el('h2').textContent=word('掃描頁文字辨識','Recognize scanned pages');
 el('p').textContent=word('繁中與英文在這台裝置辨識。原圖不會變更。文字供本機搜尋與聽讀，請特別核對數字和公式。','Local English and Traditional Chinese recognition. Check figures and formulas.');
 const btn=(i,label,fn)=>{const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=()=>Promise.resolve().then(fn).catch(e=>status.textContent=e.message);actions[i].append(b);return b;};
 const page=document.createElement('input');page.type='number';page.min=1;page.max=d.pages;page.value=at;page.setAttribute('aria-label',word('頁碼','Page'));
 const show=async n=>{
  at=Math.max(1,Math.min(d.pages,Math.trunc(n)||1));page.value=at;
  const id=++seq,r=index.get(at);
  box.value=r?.text||'';box.setAttribute('aria-label',word('辨識文字','OCR text'));
  info.textContent=r?(r.manual?word('已人工更正','Manually edited'):word('機器辨識信心 ','OCR confidence ')+r.confidence+' / 100'):word('未辨識，可直接手動輸入。','Not recognized yet. You may type the text.');
  const p=await d.page(at),tmp=document.createElement('canvas');await p.render(tmp,Math.min(2,1250/Math.max(p.w,p.h))).done;
  if(id!==seq||closed)return;
  cv.width=tmp.width;cv.height=tmp.height;cv.getContext('2d').drawImage(tmp,0,0);
 };
 const zoom=document.createElement('select');
 zoom.ariaLabel=word('辨識縮放','Recognition scale');
 for(const [v,title] of [[0,word('自動縮放','Auto scale')],[.75,'75%'],[1,'100%'],[1.5,'150%'],[2,'200%']])zoom.add(new Option(title,String(v)));
 actions[0].append(zoom);
 const run=async all=>{
  one.disabled=batch.disabled=zoom.disabled=true;stop.disabled=false;let n=at,done=0,worker;
  try{
   status.textContent=word('正在載入本機辨識工具…','Loading local OCR…');
   worker=await localWorker(p=>{if(!closed)status.textContent=n+' / '+d.pages+' · '+p+'%';});
   const last=all?d.pages:n;
   for(n=all?1:n;n<=last;n++){
    if(closed||cancel)break;
    if(all&&(index.get(n)?.text||(await (await d.page(n)).text()).has))continue;
    if(index.get(n)?.manual){if(!all)status.textContent=word('保留人工更正，未覆蓋。','Kept your correction.');continue;}
    const r=await recognizePage(d,n,worker,Number(zoom.value));
    index.set(n,r);done++;o.refreshSearch();
    if(n===at&&!closed)await show(at);
   }
   if(!closed&&(done||all))status.textContent=(cancel?word('已停止','Stopped'):word('已完成','Done'))+' · '+done+' / '+d.pages+word(' 頁新辨識',' pages processed');
  }finally{await worker?.terminate();cancel=false;one.disabled=batch.disabled=zoom.disabled=false;stop.disabled=true;}
 };
 const one=btn(0,word('辨識這一頁','Recognize page'),()=>run(false)),batch=btn(0,word('補辨識缺文字頁','Recognize missing pages'),()=>run(true)),stop=btn(0,word('完成本頁後停止','Stop after page'),()=>cancel=true);
 stop.disabled=true;one.className='pri';
 btn(1,'‹',()=>show(at-1));actions[1].append(page,document.createTextNode(' / '+d.pages));btn(1,'›',()=>show(at+1));page.onchange=()=>show(+page.value);
 btn(2,word('儲存更正','Save correction'),async()=>{
  if(!box.value.trim())return;
  const n=at,prev=index.get(n),r={id:key(d,n),text:box.value.slice(0,100000),original:prev?.original??prev?.text??'',confidence:prev?.confidence||0,manual:true};
  await library('ocr','put',r);index.set(n,r);o.refreshSearch();await show(n);status.textContent=word('已存入本機搜尋。','Saved to local search.');
 });
 btn(2,word('看原辨識','Original OCR'),()=>{box.value=index.get(at)?.original??index.get(at)?.text??'';});
 btn(2,word('加入收件匣','Save to inbox'),()=>o.save({sha:d.sha256,name:d.name,page:at,text:box.value,ocr:box.value,origin:'OCR'}));
 btn(2,word('移除這頁辨識','Clear OCR'),async()=>{const n=at;if(!confirm(word('移除這頁的辨識與更正？','Clear recognition and edits on this page?')))return;await library('ocr','delete',key(d,n));index.delete(n);o.refreshSearch();await show(n);});
 await show(at);return ()=>{closed=true;cancel=true;};
}
