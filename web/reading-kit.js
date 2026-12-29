import {asData, dataFile, library, keepItem, keepBook, getLocal, putLocal} from './read-store.js';
import {scanIndex,withScans,mountScan} from './scan-reader.js';
import {stream} from './api.js';
import {icon} from './render.js';
import * as recent from './recent.js';

const $=id=>document.getElementById(id);
const english=document.documentElement.lang.startsWith('en'), word=(zh,en)=>english?en:zh;
const words={
  library:word('我的閱讀','My reading'),inbox:word('收件匣','Inbox'),flow:word('聽讀與排版','Read & listen'),
  scan:word('文字辨識','Scan text'),study:word('單字與複習','Study'),compare:word('查符號與比對','Compare'),
  companion:word('課程與共讀','Courses'),transfer:word('移轉資料','Transfer'),scope:word('提問範圍','AI context')
};
const make=(tag,txt,cls)=>{const e=document.createElement(tag);if(txt!=null)e.textContent=txt;if(cls)e.className=cls;return e;};
function button(label,fn,cls) {
 const b=make('button',label,cls);b.type='button';b.onclick=()=>Promise.resolve().then(fn).catch(report);return b;
}
function report(e){const b=$('rkNotice');b.textContent=e.message||String(e);b.hidden=false;}
const pane=(e,label,cls)=>{const x=make('div',label,cls);e.append(x);return x;};
const formats=/\.(epub|txt|md|markdown|html?)$/i;
const samples=[
 ['A city after sunset','Cities hold heat after dark','Stone and asphalt store energy during the day. After sunset, they release it into the cooler air. Trees shade pavement and cool the street as water evaporates from their leaves.\n\nIf two streets receive the same amount of sunlight, where would you put a thermometer to compare their evening temperatures fairly?'],
 ['A circuit in one minute','Why does a capacitor take time to charge?','A resistor limits current. As the capacitor charges, the voltage across the resistor decreases, so the current falls.\n\nV(t) = Vs (1 - exp(-t / RC))\n\nAt t = RC the capacitor has reached about 63% of its final voltage. What fraction is still missing?'],
 ['English in context','One phrase, two meanings','Buses account for a third of these trips.\n\nThe change in the timetable may account for the increase.\n\nIn which sentence does account for give a reason? Try substituting explain in both sentences.']
];
export function readingKit(o) {
 const dialog=make('dialog');dialog.id='readingKit';dialog.setAttribute('aria-labelledby','rkTitle');
 dialog.innerHTML='<div id="rkTop"><strong id="rkTitle"></strong><button type="button" id="rkClose">×</button></div><div id="rkLayout"><nav id="rkMenu"></nav><div id="rkBody"><div id="rkNotice" role="status" hidden></div><div id="rkContent"></div></div></div>';
 document.body.append(dialog);
 let cleanup,seq=0,items=[],snapshot,activeKey,lastEdit;
 const clean=()=>{seq++;if(typeof cleanup==='function')cleanup();cleanup=null;};
 const close=()=>{clean();if(dialog.open)dialog.close();$('rkContent').replaceChildren();snapshot=null;};
 $('rkClose').onclick=close;$('rkClose').ariaLabel=word('關閉','Close');
 dialog.oncancel=e=>{e.preventDefault();close();};
 dialog.addEventListener('keydown',e=>e.stopPropagation());
 const quiet=()=>o.private();
 const updateCount=()=>{const n=items.filter(i=>!i.done).length;$('rkCount').textContent=n&&!quiet()?String(n):'';};
 async function refresh() {
  items=quiet()?[]:(await library('items')).sort((a,b)=>b.at-a.at);updateCount();
 }
 const refreshIfOpen=()=>{if(quiet()){items=[];updateCount();return;} refresh().catch(()=>{});};
 window.addEventListener('focus',refreshIfOpen);
 const channel=typeof BroadcastChannel==='function'?new BroadcastChannel('kgr-inbox'):null;
 if(channel)channel.onmessage=()=>{refreshIfOpen();if(dialog.open&&activeKey==='inbox'&&!lastEdit)show('inbox');};
 async function save(s,update=false) {
  if(quiet())throw Error(word('請先離開匿名模式。','Leave private mode first.'));
  const row=await keepItem({...s,id:update?s.id:undefined,at:update?s.at:Date.now()});
  await refresh();channel?.postMessage('refresh');
  if(dialog.open)report(word('已存入本機收件匣。','Saved to inbox on this device.'));
  else o.toast(word('已存入收件匣','Saved to inbox'),words.inbox,()=>open('inbox'));
  return row;
 }
 async function fromDesk(action,source) {
  if(quiet()||!source?.deskMark||source.sha!==o.doc()?.sha256)return;
  if(action==='study')return open('study',{source,start:'new'});
  if(action!=='inbox')return;
  await refresh();
  if(items.some(i=>i.deskMark===source.deskMark&&i.sha===source.sha&&i.question===source.question&&!i.done)){
   return o.toast(word('這筆標記已在收件匣。','Already in your inbox.'),words.inbox,()=>open('inbox'));
  }
  await save(source);
 }
 async function openBook(file,anchor) {
  if(!file)return;
  if(!formats.test(file.name)){close();return o.open(file);}
  if(quiet())throw Error(word('匯入書庫前，請離開匿名。','Leave private mode before importing a book.'));
  const id=await keepBook(file);await open('flow',{file,fileSha:id,anchor});
 }
 async function jump(s) {
  if(!s)return false;
  const stored=s.sha&&await library('files','get',s.sha);
  if(stored&&formats.test(stored.name)){
    await open('flow',{file:stored.file,fileSha:s.sha,anchor:s});return true;
  }
  close();
  if(stored&&o.doc()?.sha256!==s.sha)await o.open(stored.file,null,'',s.sha);
  if(s.sha&&await o.locate(s)){
    if(s.flow)await open('flow',{anchor:s});return true;
  }
  if(s.image){
    const f=dataFile(s.image,'Capture.'+s.image.slice(11,s.image.indexOf(';')));
    await o.open(f);o.toast(word('顯示當時保存的原始選區。','Showing the saved crop.'));return true;
  }
  o.toast(word('請重新開啟相同的原始檔。','Reopen the original file.'));return false;
 }
 async function clip(override) {
  const d=o.doc(),src=override||o.source();
  if(!src||!d)return open('library');
  if(quiet())return o.toast(word('匿名模式不會加入收件匣。','Private reading is excluded from the inbox.'));
  try{
   const s={...src};
   if(s.rect&&!s.image)s.image=await asData((await (await d.page(s.page)).crop(s.rect)).blob);
   else if(!s.text&&!s.image)s.text=(await (await d.page(s.page)).text()).items.map(i=>i.s).join(' ').slice(0,800);
   if(!s.image&&d.kind!=='lesson'&&(!s.text||!d.handle))s.image=await asData((await (await d.page(s.page)).picture()).blob);
   if(d.kind==='image'&&!d.handle&&d.glassFile&&d.glassFile.size<12000000)await keepBook(d.glassFile);
   await save(s);
  }catch(e){o.toast(e.message);}
 }
 function choose(accept,cb,camera=false) {
  const f=make('input');f.type='file';f.accept=accept;
  if(camera)f.setAttribute('capture','environment');
  f.onchange=()=>{if(f.files[0])Promise.resolve(cb(f.files[0])).catch(report);};f.click();
 }
 const loadImage=async file=>{
   if(!['image/jpeg','image/webp','image/png'].includes(file.type)||file.size>40000000)throw Error(word('請選 40 MB 內的圖片。','Choose a picture under 40 MB.'));
   const bm=await createImageBitmap(file),k=Math.min(1,1800/Math.max(bm.width,bm.height)),cv=make('canvas');
   cv.width=Math.round(bm.width*k);cv.height=Math.round(bm.height*k);cv.getContext('2d').drawImage(bm,0,0,cv.width,cv.height);bm.close();
   const image=cv.toDataURL('image/jpeg',.9),shot=dataFile(image,file.name.replace(/\.[^.]+$/,'')+'.jpg');
   const sha=await keepBook(shot);
   await save({name:shot.name,page:1,image,sha,origin:'camera'});await show('inbox');
 };
 const bookPicker=()=>choose('.epub,.txt,.md,.markdown,.html,.htm',f=>openBook(f));
 const photo=()=>choose('image/jpeg,image/png,image/webp',loadImage,true);
 function details(root,s) {
   const section=pane(root,null,'rk-row');section.dataset.item=s.id;
   const meta=pane(section,null,'rk-rowmeta');
   if(s.image){const img=make('img');img.src=s.image;img.alt=s.name;img.loading='lazy';meta.append(img);}
   const area=pane(meta,null,'rk-desc');
   area.append(make('small',[s.origin,s.name,'p.'+s.page,s.time!=null?s.time.toFixed(2)+' s':'',new Date(s.at).toLocaleDateString()].filter(Boolean).join(' · ')),
    make('h3',s.question||s.text?.slice(0,95)||s.name),make('p',s.question?s.text?.slice(0,380):s.text?.slice(95,420)));
   if(s.note)area.append(make('p',s.note,'rk-note'));
   if(s.tag)area.append(make('small',s.tag));
   const actions=pane(section,null,'rk-actions');
   if(s.frame&&s.time!=null)actions.append(button(word('找重建頁','Reconstructed pages'),()=>showCandidates(s,section)));
   if(s.linkedSha&&s.linkedPage)actions.append(button(word('回重建頁','Linked page')+' · '+s.linkedPage,()=>linked(s)));
   actions.append(button(word('回到來源','Source'),()=>jump(s)),button(word('帶入提問','Ask later'),async()=>{
    if(s.exercise||s.deskMark||s.flow||!s.sha)return open('excerpt',{source:s});
    if(await jump(s))o.draft(s.question||s.text||'',s);
   }),button(word('加入複習','Study'),()=>show('study',{source:s,start:'new'})),button(word('編輯','Edit'),()=>edit(section,s)),
   button(s.done?word('重開','Reopen'):word('完成','Done'),async()=>{await save({...s,done:!s.done},true);await show('inbox');}),
   button(word('移除','Remove'),async()=>{if(confirm(word('只移除這筆收件匣紀錄？','Remove this inbox entry?'))){await library('items','delete',s.id);channel?.postMessage('refresh');await show('inbox');}}));
 }
 async function reconstructions(s){
  const {volumes}=await import('./glasses/books.js');
  return (await volumes()).filter(b=>s.frame&&b.session===s.frame&&b.time==null&&/\.pdf$/i.test(b.name)&&Array.isArray(b.pages));
 }
 async function linked(s){
  const book=(await reconstructions(s)).find(b=>b.sha===s.linkedSha);
  if(!book||!Number.isInteger(s.linkedPage)||s.linkedPage<1||s.linkedPage>book.pages.length){
    report(word('連結的版本已不在書架，請核對原圖。','Linked edition unavailable. Check the original capture.'));return;
  }
  await openReconstruction(book,s.linkedPage);
 }
 async function openReconstruction(book,page){
  if(quiet())return;
  const file=await book.handle.getFile();
  if(quiet())return;
  close();
  if(o.doc()?.sha256!==book.sha)await o.open(file,book.handle,'',book.sha);
  if(o.doc()?.sha256===book.sha)await o.locate({sha:book.sha,page});
 }
 async function showCandidates(s,parent) {
  const {nearest}=await import('./glasses/link.js'),books=await reconstructions(s);
  if(!books.length)return report(word('同一瀏覽器尚未找到重建書，請先看原圖。','Reconstruction not found in this browser. Use the original crop.'));
  parent.querySelector('.rk-candidates')?.remove();
  const area=pane(parent,word('依時間推估，請對照原圖再決定。','Time-based suggestions. Check the original crop.'),'rk-candidates');
  for(const book of books)for(const p of nearest(book.pages,s.time)){
    const row=pane(area,null,'rk-actions');
    const name=book.name+' · p. '+p.n+' '+(p.side||'')+' · '+p.time.toFixed(2)+'s';
    row.append(button(name,()=>openReconstruction(book,p.n)),
      button(word('確認連結並開啟','Link and open'),async()=>{
        if(quiet())return;
        const original=await library('items','get',s.id);
        if(!original||original.frame!==s.frame||original.time!==s.time)throw Error(word('來源已變更。','Source changed.'));
        await save({...original,linkedSha:book.sha,linkedPage:p.n},true);
        await openReconstruction(book,p.n);
      }));
  }
 }
 function edit(el,s) {
  lastEdit=s;el.replaceChildren();
  const field=(title,value,type='textarea')=>{const label=make('label',title),t=make(type);label.append(t);el.append(label);t.value=value||'';return t;};
  const q=field(word('疑問','Question'),s.question),note=field(word('我的筆記','Notes'),s.note),tag=field(word('分類','Tag'),s.tag,'input');
  q.maxLength=4000;note.maxLength=12000;tag.maxLength=80;
  pane(el,null,'rk-actions').append(button(word('儲存','Save'),async()=>{await save({...s,question:q.value,note:note.value,tag:tag.value},true);await show('inbox');},'pri'),button(word('取消','Cancel'),()=>show('inbox')));q.focus();
 }
 function inbox(root) {
  const p=pane(root,null,'rk-page');p.append(make('h2',word('留到有空再看','For later')));
  const a=pane(p,null,'rk-actions'),q=make('input'),which=make('select');
  q.type='search';q.placeholder=word('找原文、疑問、筆記或分類','Text, question, note or tag');q.ariaLabel=q.placeholder;
  for(const s of [word('待處理','Open'),word('已完成','Done'),word('全部','All')])which.add(new Option(s));
  which.ariaLabel=word('狀態','Status');a.append(q,which,button(word('拍照或匯入圖片','Add photo'),photo));
  if(o.doc())a.append(button(word('留下目前位置','Save current spot'),async()=>{await clip(snapshot);draw();}));
  const list=pane(p);
  const draw=()=>{
   list.replaceChildren();let n=0;
   for(const r of items)if((which.selectedIndex===2||Number(r.done)===which.selectedIndex)&&[r.name,r.question,r.note,r.text,r.tag,r.ocr].join(' ').toLowerCase().includes(q.value.trim().toLowerCase())){details(list,r);n++;}
   if(!n)list.append(make('p',word('目前沒有符合的紀錄。可選取文字、框圖或拍照，再按「稍後看」。','No entries. Save a passage, crop or photo for later.')));
  };
  q.oninput=which.onchange=draw;draw();
 }
 async function shelf(root) {
  const p=pane(root,null,'rk-page');
  p.append(make('h2',word('從上次停下的地方繼續','Pick up where you left off')));
  const actions=pane(p,null,'rk-actions');
  actions.append(button(word('開啟文件','Open file'),()=>{close();o.pick();},'pri'),button(word('匯入 EPUB、網頁或文字','Import EPUB, HTML or text'),bookPicker),button(word('照片或相機','Add photo'),photo));
  // The public build has the library dialog instead of the combined menu.
  if(!o.research&&o.artifacts){
    const design=button(word('設計成品','Design studio'),()=>{close();return o.artifacts();});
    design.dataset.task='artifacts';actions.append(design);
  }
  if(o.studio)actions.append(button('Glasses Studio',()=>{close();o.studio();}));
  if(o.doc()?.set?.kind==='textbook'&&o.doc().data.eds.textbook.blocks.some(b=>b.t==='q')&&!o.doc().set.off?.includes('q')){
    const toggle=button(o.steps.enabled()?word('收起作答工具','Hide practice tools'):word('顯示作答工具','Show practice tools'),()=>{
      o.steps.enable(!o.steps.enabled());close();
    });
    toggle.id='rkPractice';toggle.setAttribute('aria-pressed',String(o.steps.enabled()));actions.append(toggle);
  }
  if(o.doc()&&o.doc().kind!=='lesson')actions.append(button(word('鍵盤框選','Keyboard crop'),()=>show('region')));
  if(o.doc())actions.append(button(word('稍後看','Save for later'),()=>clip(snapshot)),button(word('引導練習','Tutor'),()=>show('study',{start:'tutor'})));
  p.append(make('p',word('電子書與相片存放在此裝置。一般 PDF 保留原檔連結。可在「移轉資料」另存備份。','Books and photos live on this device. PDFs link to their originals. Export a backup under Transfer.')));
  const mode=make('select'),modes=[['inbox',word('稍後閱讀','Read later')],['study',word('學生與語言','Study & languages')],['compare',word('研究與工程','Research')],['flow',word('聽讀','Listen')],['companion',word('課程與共讀','Courses')],['scan',word('紙本閱讀','Print')]];
  for(const [k,t] of modes)mode.add(new Option(t,k));mode.value=localStorage.getItem('kgr.readerShortcut')||'inbox';
  mode.ariaLabel=word('常用入口','Shortcut');mode.onchange=()=>{localStorage.setItem('kgr.readerShortcut',mode.value);shortcut();};
  const quick=pane(p,null,'rk-actions');quick.append(make('small',word('我常用','Shortcut')),mode,button(word('開啟','Go'),()=>show(mode.value)));
  const latest=items.filter(i=>!i.done);
  if(latest.length){p.append(make('h3',words.inbox+' · '+latest.length));for(const row of latest.slice(0,2))details(p,row);}
  p.append(make('h3',word('書庫與最近檔案','Library & recent files')));
  const q=make('input');q.type='search';q.placeholder=word('依名稱搜尋','Search by name');q.ariaLabel=q.placeholder;p.append(q);
  const files=await library('files'), known=await recent.known(), list=pane(p);
  const draw=()=>{
   list.replaceChildren();
   const sorted=[...files.map(f=>({...f,stored:true})),...known.filter(r=>!r.quiet&&!files.some(f=>f.id===r.sha))].sort((a,b)=>b.at-a.at);
   for(const f of sorted.filter(f=>f.name?.toLowerCase().includes(q.value.toLowerCase()))){
    const line=pane(list,null,'rk-book');
    line.append(button(f.name,async()=>{if(f.stored)await openBook(f.file);else{close();await o.reopen(f);}}));
    if(f.stored)line.append(button(word('移除副本','Remove copy'),async()=>{if(confirm(word('移除裝置上的副本？原檔不受影響。','Remove the local copy?'))){await library('files','delete',f.id);await show('library');}}));
   }
  };
  q.oninput=draw;draw();
  p.append(make('h3',word('不用登入，讀一篇看看','Try a sample without signing in')));
  const ex=pane(p,null,'rk-actions');
  ex.append(button(word('取樣與混疊 · PDF','Sampling and aliasing · PDF'),samplePDF));
  samples.forEach(([name,h,txt],i)=>ex.append(button(word(['城市與溫度','充電曲線','英文片語'][i],name),()=>openBook(new File([h+'\n\n'+txt],name+'.txt',{type:'text/plain'})))));
 }
 function excerpt(root,s) {
  const p=pane(root,null,'rk-page rk-policy'),ctrl=new AbortController();
  p.append(make('h2',word('只問這段','Ask about an excerpt')),make('p',word('確認兩個欄位後才會送給模型，不附檔名、歷史、筆記或工具。回答只顯示在此視窗。','Only the two fields below go to the model. No filename, history, notes or tools. Replies are temporary.')));
  const original=make('textarea'),question=make('textarea'),answer=make('p');
  original.rows=7;original.maxLength=16000;original.value=s?.text||'';original.ariaLabel=original.placeholder=word('要送出的原文','Source text');
  question.rows=4;question.maxLength=2000;question.value=(s?.question||'').replace(original.value,'').trim()||word('請解釋這段文字。','Explain this excerpt.');question.ariaLabel=question.placeholder=word('問題','Question');
  answer.style.whiteSpace='pre-wrap';answer.setAttribute('role','status');
  const ask=button(word('送給 ','Send to ')+o.model(),async()=>{
    if(!original.value.trim()||!question.value.trim()){report(word('請填入兩個欄位。','Fill both fields first.'));return;}
    ask.disabled=true;answer.textContent='';
    try{await stream('reading/excerpt',{text:original.value,question:question.value,model:o.model()},ctrl.signal,j=>{if(j.delta)answer.textContent+=j.delta;if(j.answer)answer.textContent=j.answer;});}
    finally{ask.disabled=false;}
  },'pri');
  p.append(original,question,ask,button(word('留在收件匣','Save locally'),()=>save({...s,question:question.value,text:original.value,note:answer.textContent})),answer);
  return ()=>ctrl.abort();
 }
 async function show(k,args={}) {
  clean();const mine=seq;lastEdit=null;activeKey=k;
  const entry=make('div');entry.className='rk-surface';$('rkContent').replaceChildren(entry);$('rkNotice').hidden=true;
  $('rkTitle').textContent=words[k]||(k==='region'?word('鍵盤框選','Keyboard crop'):word('選文問答','Excerpt'));for(const b of $('rkMenu').children)b.setAttribute('aria-current',String(k===b.dataset.k));
  if(quiet()&&!['flow','scope'].includes(k)){entry.append(make('p',word('這裡是一般模式的個人紀錄。請先離開匿名。','Leave private mode to access saved reading data.'),'rk-page'));return;}
  try{
   await refresh();
   if(mine!==seq)return;
   const d=o.doc();if(d&&!quiet()&&['flow','compare'].includes(k))await scanIndex(d);
   if(mine!==seq)return;
   const opts={...o,toast:msg=>dialog.open?report(msg):o.toast(msg),study:source=>open('study',{source,start:'new'}),doc:()=>quiet()?d:withScans(d),inbox:()=>items,source:()=>args.source||snapshot,english,close,jump,linked,save:s=>save(s),getLocal,putLocal,private:quiet(),draft:(text,ref)=>{const s=ref||args.source||snapshot;
      if(k==='companion'||s?.exercise||s?.deskMark||s?.flow||!s?.sha||s.sha!==d?.sha256)return open('excerpt',{source:{...s,question:text}});
      close();return o.draft(text,s);},...args};
   opts.source=()=>args.source||snapshot;
   const mount={region:async(r,a)=>(await import('./region-picker.js')).regionPicker(r,a),excerpt:()=>excerpt(entry,opts.source()),library:()=>shelf(entry),inbox:()=>inbox(entry),scan:mountScan,
    scope:()=>o.scope(entry,close),
    flow:async(r,a)=>{if(!a.file&&!a.doc()){const p=pane(r,null,'rk-page');p.append(make('h2',word('選一份內容開始聽讀','Choose a book')),button(word('選擇電子書或文字','Choose EPUB or text'),bookPicker,'pri'),button(words.library,()=>show('library')));return;}
       return (await import('./flow-reader.js')).mountFlow(r,a);},
    study:async(r,a)=>(await import('./study-kit.js')).mountStudy(r,a),
    compare:async(r,a)=>(await import('./compare-kit.js')).mountCompare(r,a),
    transfer:async(r,a)=>(await import('./transfer-kit.js')).mountTransfer(r,a),
    companion:async(r,a)=>(await import('./companion-kit.js')).mountCompanion(r,a)
   }[k];
   const dispose=await mount(entry,opts);
   if(mine===seq)cleanup=dispose;else if(typeof dispose==='function')dispose();
  }catch(e){if(mine===seq)report(e);}
 }
 async function open(k='library',args={}) {
  snapshot=args.source||o.source();if(!dialog.open)dialog.showModal();await show(k,args);
 }
 for(const [k,t] of Object.entries(words)){
  const b=button(t,()=>show(k));b.dataset.k=k;$('rkMenu').append(b);
 }
 const read=button(words.library,()=>open());read.id='rkOpen';read.setAttribute('aria-haspopup','dialog');
 const count=make('span');count.id='rkCount';read.append(count);$('bSet').before(read);
 const shortcut=()=>{const val=localStorage.getItem('kgr.readerShortcut')||'inbox';$('rkQuick').textContent=words[val]||words.inbox;};
 const quick=button('',()=>open(localStorage.getItem('kgr.readerShortcut')||'inbox'));quick.id='rkQuick';$('hopen').append(quick);shortcut();
 async function samplePDF(){
  if(sample.disabled)return;
  sample.disabled=true;
  try{
   const res=await fetch('/samples/sampling-'+(english?'en':'zh')+'.pdf');
   if(!res.ok)throw Error('sample unavailable');
   const file=new File([await res.blob()],word('取樣與混疊.pdf','Sampling and aliasing.pdf'),{type:'application/pdf'});
   file.sample=english?'en':'zh';
   close();await o.open(file);
  }catch{o.toast(word('範例 PDF 無法開啟，請檢查安裝檔。','The sample PDF could not be opened. Check the installation.'));}
  finally{sample.disabled=false;}
 }
 const sample=button(word('試讀範例 PDF','Try a sample PDF'),samplePDF);sample.id='samplePDF';
 document.querySelector('.start-file').append(sample);
 const start=pane(document.querySelector('.lead'),null,'rk-actions');start.id='rkStart';
 start.append(button(word('匯入電子書','Import book'),bookPicker),button(word('拍照','Photo'),photo));
 const rail=make('div',null,'rk-actions');rail.id='rkRail';$('ask').prepend(rail);
 rail.append(button(word('稍後看','For later'),()=>clip()),button(words.scope,()=>open('scope')));
 const noText=$('noText');
 noText.onclick=()=>open('scan');noText.title=noText.ariaLabel=noText.textContent+' · '+words.scan;
 noText.replaceChildren(make('span',noText.textContent),'OCR');
 const menu=button(word('頁面工具','Page tools'),()=>{const h=document.querySelector('header');h.classList.toggle('rk-more');menu.setAttribute('aria-expanded',String(h.classList.contains('rk-more')));});
 menu.id='rkMore';menu.setAttribute('aria-expanded','false');$('bSet').before(menu);
 refreshIfOpen();
 return {open,clip,jump,fromDesk,keep:save,close,refresh:refreshIfOpen,book:openBook,isBook:file=>formats.test(file?.name||''),active:()=>dialog.open};
}
