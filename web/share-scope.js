const en=document.documentElement.lang.startsWith('en'),word=(z,e)=>en?e:z;
const names={normal:word('一般問答','Standard'),area:word('只送選區','Selection'),page:word('目前頁面','Current page'),custom:word('自訂內容','Custom'),local:word('停用 AI','AI off')};
const keys={boxText:word('框內文字','Inside crop'),nearText:word('附近文字','Nearby text'),caption:word('圖說','Caption'),pageText:word('本頁文字','Page text'),otherText:word('其他相關頁文字','Related pages')};
const first={mode:'normal',boxText:true,pageText:true,nearText:false,caption:false,otherText:false,preview:false,near:true};
// Every document has a scope of its own in this window; '' is the start page.
const KEPT='kgr.scopes',scopes=new Map();
const kept=()=>{try{return JSON.parse(sessionStorage.getItem(KEPT))||{};}catch{return {};}};
function scopeOf(k){
 if(!scopes.has(k)){const v=kept()[k];scopes.set(k,{...first,...(v&&Object.hasOwn(names,v.mode)&&v)});}
 return scopes.get(k);
}
const keyOf=d=>{const id=d&&(d.lesson||d.kind==='lesson'&&d.id);return !d?'':id?'lesson '+id:d.sha256;};
let key=location.pathname.startsWith('/glasses')?'glasses':'',choice=scopeOf(key);
function keep(k=key){try{sessionStorage.setItem(KEPT,JSON.stringify({...kept(),[k]:scopeOf(k)}));}catch{}}
/** The document in view, or none on the start page: from here on its scope is the one that is shown and changed. */
export function scopeFor(d){key=keyOf(d);choice=scopeOf(key);paintScope();}
/** The glasses page has one scope, whatever it looks at. A question goes by the scope of the document it is about, which may have been left meanwhile; the talks of the start page by that of the start page. */
const policyOf=(path,body)=>key==='glasses'?choice:/^desk\//.test(path)?scopeOf(''):body?.doc?.sha256?scopeOf(keyOf(body.doc)):choice;
export const currentScope=()=>choice.mode;
export const previewBeforeSend=()=>choice.preview;
export function applyScope(mode) {
 if(!Object.hasOwn(names,mode))return;
 choice.mode=mode;keep();paintScope();
 document.dispatchEvent(new Event('kgr-scope-change'));
}
export const restricted=d=>(d&&key!=='glasses'?scopeOf(keyOf(d)):choice).mode!=='normal';
export const aiOff=()=>choice.mode==='local';
export const recentOK=()=>choice.mode==='normal'&&scopeOf('').near;
export const scopeName=()=>names[choice.mode];
export function guard(path,body){
 const {mode}=policyOf(path,body),restricted=()=>mode!=='normal',aiOff=()=>mode==='local';
 if(path==='map'&&restricted()&&!aiOff())throw Error(word('心智圖會用到整份文件，請切回一般問答再畫。','A mind map uses the whole document. Use standard scope to draw it.'));
 if(path==='artifacts/ask' && restricted())throw Error(word('請切回一般問答，才能分享成品原始碼與選取內容。','Use standard scope to share artifact code and selection.'));
 if(restricted()&&/^teaching\/(feedback|project)$/.test(path))throw Error(word('此提問範圍不會分享專案或作答。','This scope does not share project data or attempts.'));
 if(aiOff()&&/^(ask|chat|map|kg\/draft|reading\/excerpt|teaching\/(feedback|project)|concepts\/link|slip\/write|voice\/(session|turn|transcribe|synthesize)|desk\/(ask|more)|concepts\/make|research\/ask|discover\/extract|lesson\/(draft|apply)|book\/draft)$/.test(path))throw Error(word('此分頁已停用 AI，請在「提問範圍」調整。','AI is off for this tab. Change AI context to continue.'));
}
export function mountScope(root,close){
 const form=document.createElement('form');form.className='rk-page rk-policy';root.append(form);
 const head=document.createElement('h2');head.textContent=key?word('這個分頁的問答範圍','Choose what to include in this tab'):word('首頁的問答範圍','Choose what Home includes');form.append(head);
 const p=text=>{const el=document.createElement('p');el.textContent=text;form.append(el);};
 p(word('選區、目前頁與自訂適用於文件問答。每次獨立提問，不帶檔名、先前問答、個人筆記或工具。問題與明確引用仍會送給所選模型。','Restricted document questions omit file names, tools, prior turns and notes. Your question and explicit quote still go to the model.'));
 const select=document.createElement('select');for(const [k,t] of Object.entries(names))select.add(new Option(t,k));
 select.value=choice.mode;select.ariaLabel=head.textContent;form.append(select);
 const checks={};
 function toggle(k,label){const l=document.createElement('label'),c=document.createElement('input');checks[k]=c;c.type='checkbox';c.checked=!!(k==='near'?scopeOf(''):choice)[k];l.append(c,document.createTextNode(label));form.append(l);}
 for(const [k,t] of Object.entries(keys))toggle(k,t);
 toggle('near',word('首頁提問附最近檔案名稱與位置（最多 12 筆）','Include up to 12 recent filenames and paths on Home'));
 toggle('preview',word('一般問答也先預覽文件內容','Preview standard document questions too'));
 const help=document.createElement('p');form.append(help);
 select.onchange=()=>{
  for(const [k,c] of Object.entries(checks))c.parentNode.hidden=select.value!== (Object.hasOwn(keys,k)?'custom':'normal');
  help.textContent=select.value==='normal'?word('一般模式可能使用相關頁面、檔名、工具、筆記與歷史。匿名限制工具及留存，仍會連線。','Standard mode can use other pages, filenames, tools, notes and history. Private chat is still online.'):
   select.value==='local'?word('停止本分頁發起新的 AI 問答。已有工作、備份、外部查詢、其他分頁及裝置服務不受影響。','Blocks new AI requests here. Running work, backups, external lookups, other tabs and device services are separate.'):
   word('框選會附選區圖片。整篇問答只送所選文字範圍，選區模式須先選字或框圖。送出前可核對。','Includes the crop for region questions. Select text or draw a box for selection mode. Preview before sending.');
 };select.onchange();
 const apply=document.createElement('button');apply.className='pri';apply.textContent=key?word('套用到這個分頁','Apply to this tab'):word('套用到首頁','Apply to Home');form.append(apply);
 form.onsubmit=e=>{e.preventDefault();choice.mode=select.value;for(const [k,c] of Object.entries(checks))(k==='near'?scopeOf(''):choice)[k]=c.checked;
  keep();keep('');
  close();paintScope();document.dispatchEvent(new Event('kgr-scope-change'));};
}
export function paintScope(){
 for(const b of document.querySelectorAll('[data-ai-scope]')){
  const focused=choice.mode==='normal'&&b.closest('#rkRail[data-focused]');
  const project=choice.mode==='normal'&&b.closest('#side[data-project] #rkRail');
  const excerpts=choice.mode==='normal'&&b.closest('#rkRail[data-excerpts]');
  const label=word('範圍 · ','Scope · ')+(excerpts?word('框圖與勾選','Crop + checked'):project?word('專案條目','Project entries'):focused?word('只談引用','Passage only'):scopeName());
  if(b.textContent!==label)b.textContent=label;
 }
}
export function restrict(path,body,policy=choice) {
 const b={...body},m=policy.mode;
 if(m==='normal'||m==='local')return b;
 b.isolated=true;
 if(path==='ask'){
  const c=b.ctx||{};b.ctx={};
  for(const k of Object.keys(keys)){
   if(m==='area'?k==='boxText':m==='page'?k!=='otherText':policy[k])b.ctx[k]=c[k]||'';
  }
  b.ctx.otherPages=b.ctx.otherText?c.otherPages:[];
 }else{
  const selected=b.quote?.text;
  b.images=m==='page'?b.images.filter(x=>x.page===b.page):[];
  b.pages=m==='area'?[]:b.pages.filter(p=>p.n===b.page?(m==='page'||policy.pageText):policy.otherText);
  if(!b.pages.length&&!b.images.length){
   if(!selected)throw Error(word('請先選字或框圖，或調整提問範圍。','Select text or a region, or change the scope.'));
   b.pages=b.quote.segments||[{n:b.quote.page||b.page,text:selected}];
  }
 }
 return b;
}
export async function reviewPayload(path,body,signal){
 const choice=policyOf(path,body),restricted=()=>choice.mode!=='normal';
 const selected=path==='ask'&&body.excerpts!==undefined;
 const allowed=()=>!selected||(!restricted()&&body.mode==='normal'&&body.checkSelection?.());
 if(!allowed())throw Object.assign(Error(word('選取範圍已變更。','Selection changed.')),{code:'cancelled'});
 guard(path,body);
 if(!['ask','chat'].includes(path))return body;
 const b=restrict(path,body,choice);
 if(selected){b.isolated=true;delete b.ctx;delete b.checkSelection;}
 if(path==='chat'&&b.quote?.discussion){
  // A passage is deliberately narrower than a page, even under the standard setting.
  b.isolated=true;b.pages=b.quote.segments||[{n:b.quote.page,text:b.quote.text}];b.images=[];
  b.continuePassage=!restricted()&&!choice.preview&&b.mode==='normal';
  if(!restricted()&&!choice.preview)return b;
 }
 if(!b.isolated&&!choice.preview)return b;
 if(signal?.aborted)throw new DOMException('Aborted','AbortError');
 const dlg=document.createElement('dialog');dlg.id='rkPreview';
 const line=(tag,txt)=>{const e=document.createElement(tag);e.textContent=txt;dlg.append(e);return e;};
 line('h2',(selected?word('框圖與勾選的文字','Crop and checked excerpts'):names[choice.mode])+' · '+b.model);
 if(key!=='glasses'&&keyOf(b.doc)!==key&&b.doc?.name){ // a question that waited while another document was opened
  line('p',b.isolated?word(`這題來自「${b.doc.name}」，檔名不會送出。`,`This question is about “${b.doc.name}”. The name is not sent.`):word(`這題來自「${b.doc.name}」。`,`This question is about “${b.doc.name}”.`)).className='about';
 }
 line('p',b.isolated?word('此回合不帶歷史、工具、筆記或檔名。留存設定不變。','No prior turns, tools, notes or file name. Storage settings still apply.'):word('下列是文件內容。模型亦可能取得檔名、歷史、工具與設定中的筆記。','Document preview. Filename, prior turns, tools and configured notes may also be included.'));
 line('h3',b.question||b.correction);if(b.quote?.text&&!b.quote.discussion)line('p',b.quote.text);
 for(const row of b.excerpts||[]){
  const kind={caption:word('圖說','Caption'),body:word('正文','Passage'),eq:word('公式','Equation'),table:word('表格摘錄','Table excerpt')};
  line('strong',kind[row.kind]+' · p.'+row.n);line('pre',row.text);
 }
 for(const [k,t] of Object.entries(keys))if(b.ctx?.[k]){line('strong',t);line('pre',b.ctx[k]);}
 for(const p of b.pages||[])line('pre','p.'+p.n+'\n'+p.text);
 for(const p of b.images||[]){line('small','p.'+p.page);line('img','').src='data:image/jpeg;base64,'+p.data;}
 if(path==='ask'){if(b.image)line('img','').src='data:image/'+(b.image.startsWith('iVB')?'png':'jpeg')+';base64,'+b.image;
 else line('p',word('沿用這個問題原本的裁圖。','Uses the original crop.'));}
 const cancel=line('button',word('取消','Cancel')),confirm=line('button',word('確認送出','Send'));confirm.className='pri';
 document.body.append(dlg);
 return new Promise((resolve,reject)=>{
  const stop=()=>dlg.close('cancel');cancel.onclick=stop;confirm.onclick=()=>dlg.close('send');
  dlg.onkeydown=e=>e.stopPropagation();
  dlg.onclose=()=>{signal?.removeEventListener('abort',stop);dlg.remove();if(dlg.returnValue==='send'&&allowed())resolve(b);else reject(Object.assign(Error(word('已取消','Cancelled')),{code:'cancelled'}));};
  signal?.addEventListener('abort',stop,{once:true});dlg.showModal();cancel.focus();
 });
}
