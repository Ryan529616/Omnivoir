import {api} from './api.js';
import {esc,icon} from './render.js';
import {restricted,previewBeforeSend} from './share-scope.js';
import {example} from './artifact-example.js';
import {previewVision} from './artifact-vision.js';

const en=document.documentElement.lang.startsWith('en'), word=(zh,english)=>en?english:zh;
const $=id=>document.getElementById(id);
const design=word('設計成品','Design studio'), sample=word('範例','Example');
const draft=word('修改提案','Proposal'), here=word('目前版本','Current');
const local=word('我的成品','My designs'), create=word('新增成品','New design');
const discuss=word('討論','Discuss'), edit=word('修改','Edit');
const styleOnly=word('只改樣式','CSS only');
const pick=word('選取元件','Select element'), codeLabel=word('原始碼','Code');
const cancel=word('取消','Cancel'), save=word('接受提案','Accept');
const manage=word('重新命名或刪除','Rename or delete'), earlier=word('先前草稿','Earlier drafts');
const status={accept:word('已接受','Accepted'),discard:word('已捨棄','Discarded'),replaced:word('已更新','Revised')};
const blank=()=>({html:'',css:'',js:''});
const demo=()=>({id:'',title:example.title,workspace:'',versions:[{n:1,source:example.source}],turns:[]});

function layout(){
  return `<div class="art-top">
    <button id="artClose">${icon('prev')}<span>Reader</span></button>
    <div class="art-title">${icon('grid')}<select id="artList" aria-label="${local}"></select>
      <button class="sq" id="artManage" title="${manage}" aria-label="${manage}">${icon('more')}</button></div>
    <button id="artNew" title="${create}" aria-label="${create}">${icon('plus')}<span>${create}</span></button>
    <div class="art-grow"></div><button id="artSave">${word('儲存範例','Save example')}</button>
    <select id="artVersion" aria-label="${word('版本紀錄','Version history')}"></select>
    <button id="artCode">${icon('edit')}${codeLabel}</button>
  </div>
  <div class="art-body">
    <div class="art-main">
      <div class="art-bar">
        <button id="artInspect" aria-pressed="false">${icon('inspect')}${pick}</button>
        <button id="artBox" aria-pressed="false" title="${word('暫停預覽，拖曳框選討論範圍','Freeze the preview and drag to discuss an area')}">${icon('frame')}${word('框選','Select area')}</button>
        <select id="artSize" aria-label="${word('預覽尺寸','Preview size')}">
          <option value="0">${word('符合視窗','Fit')}</option><option value="390">${word('手機','Phone')} · 390</option>
          <option value="768">${word('平板','Tablet')} · 768</option><option value="1280">${word('桌面','Desktop')} · 1280</option>
        </select>
        <button class="sq" id="artReset" title="${word('重新執行預覽','Restart preview')}" aria-label="${word('重新執行預覽','Restart preview')}">${icon('again')}</button>
        <div class="art-grow"></div>
        <button id="artCompare" aria-pressed="false">${icon('two')}${word('並排比較','Compare')}</button>
        <button id="artRestore" class="ln">${word('用這版建立提案','Propose restore')}</button>
        <button id="artDiscard">${word('捨棄','Discard')}</button>
        <button id="artAccept" class="pri">${icon('check')}${save}</button>
      </div>
      <div id="artNotice" role="status" hidden><span></span><button id="artRefresh">${word('載入新版','Reload')}</button><button class="sq" id="artDismiss" aria-label="${word('關閉提示','Dismiss')}">${icon('close')}</button></div>
      <div id="artPair" hidden>
        <span id="artChanged"></span>
        <button id="artSync" aria-pressed="true">${icon('check')}${word('同步捲動','Sync scroll')}</button>
      </div>
      <div id="artCanvas"></div>
      <div id="artEditor" hidden>
        <div class="art-bar"><button data-lang="html">HTML</button><button data-lang="css">CSS</button><button data-lang="js">JavaScript</button>
          <div class="art-grow"></div><button id="artCancelCode">${cancel}</button><button class="pri" id="artStage">${word('預覽修改','Preview edits')}</button></div>
        <textarea id="artSource" spellcheck="false" autocapitalize="off" wrap="off" aria-label="${codeLabel}"></textarea>
        <div class="art-meta">${word('HTML 只填頁面內容。樣式與事件分開撰寫，預覽無法連網。','Use body content only. Put styles and scripts in separate tabs. Preview runs offline.')}</div>
      </div>
    </div>
    <div class="art-side">
      <div class="art-chathead"><b>${word('設計對話','Design chat')}</b><span id="artContext"></span></div>
      <div id="artLog" role="log"></div>
      <div id="artCompose">
        <div id="artSelection" hidden><details><summary></summary><div></div></details>
          <button class="sq" id="artClear" aria-label="${word('移除選取','Clear selection')}">${icon('close')}</button></div>
        <div id="artRegion" hidden><img alt=""><span></span><button class="sq" id="artUnbox" aria-label="${word('移除框選，恢復操作','Clear crop and resume')}">${icon('close')}</button></div>
        <div class="art-modes"><button id="artDiscuss">${discuss}</button><button id="artEdit">${edit}</button>
          <button id="artStyle" title="${word('只修改 CSS，保留 HTML 和 JavaScript','Change CSS and keep HTML and JavaScript intact')}">${styleOnly}</button>
          <button id="artVisual" title="${word('送出時附上成品目前可見的畫面','Include the visible design when sending')}">${icon('photo')}${word('附畫面','Image')}</button></div>
        <textarea id="artPrompt" rows="3" maxlength="5000" aria-label="${word('傳給設計 Agent 的訊息','Message the design agent')}"></textarea>
        <div class="art-controls"><select id="artModel" aria-label="${word('模型','Model')}"></select><button class="pri" id="artSend"></button></div>
      </div>
      <div class="art-meta" id="artSharing"></div>
    </div>
  </div>
  <dialog id="artCreateBox"><form id="artCreateForm"><h2>${create}</h2>
    <label>${word('名稱','Name')}<input id="artName" required maxlength="100" autocomplete="off" placeholder="${word('例如，閱讀器首頁','Reader home')}"></label>
    <label>${word('儲存位置','Save to')}<select class="pick" id="artWorkspace"></select></label>
    <label>${word('從哪裡開始','Start with')}<select class="pick" id="artTemplate"><option value="">${word('空白畫面','Empty canvas')}</option><option value="example">${example.title}</option></select></label>
    <div><button type="button" id="artCancelNew">${cancel}</button><button class="pri" id="artCreate">${word('建立','Create')}</button></div>
  </form></dialog>
  <dialog id="artManageBox"><form id="artManageForm"><h2>${manage}</h2>
    <label>${word('名稱','Name')}<input id="artRename" required maxlength="100" autocomplete="off"></label>
    <div><button type="button" id="artDelete">${icon('del')}${word('刪除成品…','Delete design…')}</button><span class="art-grow"></span>
      <button type="button" id="artCancelManage">${cancel}</button><button class="pri">${word('儲存','Save')}</button></div>
  </form></dialog>
  <dialog id="artDeleteBox"><form><h2></h2><p>${word('所有版本、草稿和設計對話都會刪除，無法復原。','All versions, drafts and the design chat are deleted. This cannot be undone.')}</p>
    <div><button type="button" id="artKeep">${cancel}</button><button type="button" class="pri" id="artDeleteNow">${word('刪除','Delete')}</button></div>
  </form></dialog>`;
}

// Only exchange preview data on this frame's private port. Never listen for
// window messages from generated code or let it invoke a Reader command.
function preview(container,source,label,interactive,onEvent){
  const pane=document.createElement('div');pane.className='art-pane';
  const caption=document.createElement('div');caption.className='art-caption';caption.textContent=label;
  const area=document.createElement('div');area.className='art-screen';
  const frame=document.createElement('iframe'),ch=new MessageChannel();
  frame.id=interactive?'artFrame':'artBefore';frame.title=label;
  frame.setAttribute('sandbox','allow-scripts');frame.referrerPolicy='no-referrer';
  frame.addEventListener('load',()=>{
    if(!frame.isConnected)return;
    frame.contentWindow.postMessage('reader-artifact','*',[ch.port2]);
    ch.port1.postMessage({kind:'load',source});
  },{once:true});
  ch.port1.onmessage=e=>{if(frame.isConnected)onEvent(e.data,interactive);};
  frame.src='/artifact-frame';area.append(frame);pane.append(caption,area);
  if(interactive)container.append(pane);else container.prepend(pane);
  return ch.port1;
}

export function setupArtifacts(o){
  const root=document.createElement('dialog');root.id='artifactStudio';root.ariaLabel=design;
  root.innerHTML=layout();document.body.append(root);
  let record=demo(),library={items:[],workspaces:[]},selected=null,picking=false,ports=[];
  let old=0,comparing=false,editing=false,mode='discuss',busy=false,request=null,language='html',buffer=null;
  const prompt=$('artPrompt'),drafts=new Map(),canvas=$('artCanvas'),list=$('artList'),models=$('artModel');
  const channel=typeof BroadcastChannel==='function'?new BroadcastChannel('kgr-artifacts'):null;
  const latest=()=>record.versions.at(-1);
  // old: 0 for what is current, the number of a version, or the id of an earlier draft
  const early=()=>typeof old==='string'?record.drafts.find(d=>d.id===old):null;
  const source=()=>(early()||record.versions[old-1]||record.pending||latest())?.source;
  const ref=()=>({id:record.id,revision:record.revision});
  const isNew=()=>!record.id;
  const sendToFrame=data=>ports.at(-1)?.postMessage(data);
  const vision=previewVision({port:()=>ports.at(-1),changed:controls,notice});
  const workspaceName=id=>library.workspaces.find(w=>w.id===id)?.name||local;

  function notice(message='',refresh=false){
    const box=$('artNotice');box.hidden=!message;box.firstChild.textContent=message;
    $('artRefresh').hidden=!refresh;
  }
  if(channel)channel.onmessage=({data})=>{
    if(!root.open || data.id!==record.id)return;
    if(data.deleted)notice(word('這件成品已在另一個視窗刪除。','Deleted in another window.'));
    else if(data.revision>record.revision)
      notice(word('另一個視窗有新版本。','Updated in another window.'),true);
  };
  function controls(){
    const active=busy||editing,has=!!source(),pending=!!record.pending;
    for(const id of ['artNew','artList','artManage','artSave','artVersion','artCode','artRestore','artAccept','artDiscard','artRefresh'])$(id).disabled=active;
    const aside=!!record.drafts?.length;
    $('artVersion').disabled=active||(!aside&&(record.versions.length<2||pending));
    $('artCode').disabled=active||!!old;
    $('artSave').hidden=!isNew();$('artManage').hidden=isNew();$('artVersion').hidden=!latest()&&!aside;
    $('artRestore').hidden=!old;$('artRestore').textContent=typeof old==='string'?word('找回這份草稿','Bring back this draft'):word('用這版建立提案','Propose restore');
    $('artCompare').hidden=!(pending||old)||!latest();
    $('artAccept').hidden=$('artDiscard').hidden=!pending||!!old;
    $('artCompare').ariaPressed=String(comparing);
    $('artPair').hidden=!comparing||editing;
    $('artSync').disabled=active;
    $('artInspect').ariaPressed=String(picking);
    $('artInspect').disabled=!has||active||!!old;
    vision.paint({disabled:!has||active||!!old||restricted(),busy,has:has&&!old&&!editing&&!restricted()});
    $('artSize').disabled=$('artReset').disabled=$('artCompare').disabled=active||!has;
    $('artStage').disabled=$('artCancelCode').disabled=$('artCreate').disabled=busy;
    $('artSource').readOnly=busy;
    if(!has&&mode==='style')mode='edit';
    $('artEdit').ariaPressed=String(mode==='edit');$('artDiscuss').ariaPressed=String(mode==='discuss');
    $('artStyle').hidden=!has;$('artStyle').ariaPressed=String(mode==='style');
    $('artStyle').disabled=$('artEdit').disabled=$('artDiscuss').disabled=busy;
    prompt.placeholder=mode==='discuss'?word('想討論哪個設計決定？','Ask about the design…'):
      mode==='style'?word('調整字級、顏色或間距，保留結構和程式…','Adjust type, color or spacing. Keep markup and scripts…'):
      !has?word('描述想做的成品…','Describe a design…'):selected?word('這個元件要怎麼改？','What should change here?'):word('描述想改的地方…','Describe a change…');
    const why=restricted()?word('請切回一般問答才能使用 Agent。','Use Standard AI context to send.'):
      old?word('回到目前版本後才能提問。','Return to the current version to chat.'):
      editing?word('請先預覽修改或取消編輯。','Preview or cancel your code edits first.'):
      vision.drawing?word('請在成品上拖曳框選，按 Esc 可取消。','Drag on the design to select an area. Esc cancels.'):
      !models.value?word('沒有可用的模型，仍可編輯原始碼。','No model available. You can still edit code.'):null;
    prompt.readOnly=busy;models.disabled=busy;
    $('artSend').disabled=!request && (busy||!!why||!prompt.value.trim());
    const action=request?word('停止','Stop'):mode==='discuss'?word('提問','Ask'):has?word('提出修改','Propose'):word('生成','Generate');
    $('artSend').innerHTML=icon(request?'stop':'send')+action;
    const image=vision.kind==='region'?word('框內圖片','selected crop'):vision.kind?word('可見畫面','visible preview'):word('不附圖片','no image');
    $('artSharing').textContent=why||(!has?word('送出會分享需求、預覽尺寸與最近 6 輪設計對話。','Sends your request, preview size and up to six recent turns.'):
      (isNew()?word('送出會儲存範例。','Sending saves the example. '):'')+image+' · '+word('另附成品程式碼、尺寸、選取資訊與最近 6 輪設計對話。','Includes design code, size, selection and up to six recent turns.'));
  }
  function modelMenu(){
    if(!root.open)return;
    const choice=models.value||o.model();
    models.replaceChildren(...Array.from($('dmdl').children,x=>x.cloneNode(true)));
    for(const opt of [...models.options])if(!opt.getAttribute('value')||opt.disabled)opt.remove();
    for(const group of models.querySelectorAll('optgroup:empty'))group.remove();
    if([...models.options].some(opt=>opt.value===choice))models.value=choice;
    if(!models.length)models.add(new Option(word('無模型','No model'),''));
    controls();
  }
  new MutationObserver(modelMenu).observe($('dmdl'),{childList:true});

  function menus(){
    list.replaceChildren(new Option(sample+' · '+example.title,''));
    const groups=new Map();
    for(const item of library.items){
      if(!groups.has(item.workspace)){
        const group=document.createElement('optgroup');group.label=workspaceName(item.workspace);
        groups.set(item.workspace,group);list.append(group);
      }
      groups.get(item.workspace).append(new Option(item.title+(item.pending?' · '+draft:''),item.id));
    }
    list.value=record.id;
    const v=$('artVersion');v.replaceChildren();
    if(record.pending||!latest())v.add(new Option(record.pending?draft:word('空白畫面','Empty canvas'),''));
    for(const item of [...record.versions].reverse()){
      const opt=new Option('v'+item.n+(item===latest()?' · '+here:''),item.n);
      opt.title=item.summary||record.title;opt.disabled=!!record.pending;v.add(opt);
    }
    if(record.drafts?.length){
      const group=document.createElement('optgroup');group.label=earlier;v.append(group);
      for(const item of [...record.drafts].reverse()){
        const at=new Date(item.at).toLocaleString(en?'en':'zh-TW',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false});
        const opt=new Option(at+' · '+item.summary.replace(/\s+/g,' ').slice(0,30),item.id);
        opt.title=item.summary;group.append(opt);
      }
    }
    v.value=String(old||(record.pending||!latest()?'':latest().n));
    $('artContext').textContent=isNew()?sample:workspaceName(record.workspace);
  }
  function log(){
    const box=$('artLog');
    if(!record.turns.length){
      const has=!!source(),starter=isNew()||record.title===example.title;
      const tip=has?word('可以直接問現在的畫面，也可以用「框選」圈出一塊，或用「選取元件」指定按鈕和文字。','Ask about the preview, drag to select an area or pick an element.'):
        word('描述畫面和操作方式，或從原始碼開始。第一版會先讓你試用。','Describe how it should look and work, or start with code. You can try it before accepting.');
      const examples=has?[
        starter?word('把縮放和收藏放到第二排','Move zoom and bookmarks to a second row'):word('改成適合單手操作的手機版','Adapt this for one-handed mobile use'),
        word('哪些操作不容易被發現？','Which actions are hard to discover?')
      ]:[word('做一個能翻面的單字卡','Make a flashcard that flips'),word('幫我構思閱讀器首頁','Explore a reader home page')];
      box.innerHTML=`<div class="art-intro"><h2>${has?word('一起調整這個設計','Refine this design'):word('想做點什麼？','What should we make?')}</h2><p>${tip}</p>
        ${examples.map((s,i)=>`<button data-suggest="${i?'discuss':'edit'}">${icon(i?'ask':'edit')}${s}</button>`).join('')}</div>`;
    } else {
      const context=t=>[t.visual?.kind==='region'?word('框選','Region')+' '+t.visual.rect.slice(2).join(' × '):t.visual?word('可見畫面','Preview'):'',t.selected?.path].filter(Boolean).join(' · ');
      box.innerHTML=record.turns.map(t=>`<div class="art-question">${context(t)?`<small>${esc(context(t))}</small>`:''}${esc(t.question)}</div>
        <div class="art-reply"><small>Agent　·　${t.styleOnly?styleOnly+' · ':''}${t.mode==='edit'?(status[t.decision]||draft):discuss}</small>${esc(t.reply)}</div>`).join('');
    }
    if(request)box.insertAdjacentHTML('beforeend',`<p class="art-wait">${mode!=='discuss'?word('正在準備提案…','Preparing a proposal…'):word('正在思考…','Thinking…')}</p>`);
    box.scrollTop=record.turns.length||request?box.scrollHeight:0;
  }
  function selection(target=null){
    selected=target;picking=false;
    const box=$('artSelection');box.hidden=!target;
    if(target){
      box.querySelector('summary').textContent=target.tag+' · '+(target.text||target.path);
      box.querySelector('details div').textContent=[target.path,target.state,target.bounds,target.style].filter(Boolean).join('\n');
      box.querySelector('details').open=false;
    }
    controls();
  }
  function linkPreviews(){
    const on=comparing&&$('artSync').ariaPressed==='true';
    for(const p of ports)p.postMessage({kind:'link',on,report:p===ports.at(-1)});
  }
  function event(data,interactive){
    if(data.kind==='rendered'&&comparing)return linkPreviews();
    if(data.kind==='scroll'){
      if(comparing&&!editing&&!vision.active&&$('artSync').ariaPressed==='true'&&Number.isFinite(data.fraction))
        ports[interactive?0:1].postMessage({kind:'scroll',fraction:Math.max(0,Math.min(1,data.fraction))});
      return;
    }
    if(!interactive)return;
    if(data.kind==='error')notice(word('預覽錯誤','Preview error')+' · '+data.message);
    if(data.kind==='clear')selection();
    if(data.kind==='selected'){selection(data.target);prompt.focus({preventScroll:true});}
  }
  function release(){
    vision.clear();
    for(const port of ports)port.close();
    ports=[];canvas.replaceChildren();
  }
  function render(){
    release();selection();
    canvas.classList.toggle('compare',comparing);
    if(!source()){
      canvas.innerHTML=`<div class="art-blank">${icon('grid')}<b>${esc(record.title)}</b><span>${word('在設計對話中描述第一版，或直接編輯原始碼。','Describe the first version in chat or edit code.')}</span></div>`;
      return;
    }
    if(comparing)ports.push(preview(canvas,latest().source,here+' · v'+latest().n,false,event));
    const label=early()?earlier:old?'v'+old:record.pending?draft:isNew()?sample:here+' · v'+latest().n;
    ports.push(preview(canvas,source(),label,true,event));
  }
  function update(next,{reset=true,notify=true}={}){
    record=next;
    if(next.id){
      const {id,title,workspace,pending}=next;
      library.items=[{id,title,workspace,pending:!!pending},...library.items.filter(x=>x.id!==id)];
      if(notify)channel?.postMessage(ref());
    }
    if(reset){old=0;comparing=false;render();}
    menus();log();controls();
  }
  function switchTo(next,notify=false){
    drafts.set(record.id,prompt.value);prompt.value=drafts.get(next.id)||'';
    mode=next.pending||next.versions.length?'discuss':'edit';update(next,{notify});
  }
  async function work(fn){
    if(busy)return;
    busy=true;notice();controls();
    try{await fn();}
    catch(e){notice(e.message,e.code==='stale');}
    finally{busy=false;request=null;controls();}
  }
  async function keepExample(){
    if(!isNew())return;
    const workspace=o.workspace()?.id||'';
    const next=await api('artifacts/create',{...example,workspace,example:true});
    drafts.delete('');update(next,{reset:false});
  }
  async function change(op,extra={}){
    await keepExample();
    const next=await api('artifacts/change',{...ref(),op,...extra});
    closeCode();update(next);
  }
  async function remove(){
    const gone=ref(),{workspace}=record;
    await api('artifacts/delete',gone);
    channel?.postMessage({...gone,deleted:true});
    library.items=library.items.filter(x=>x.id!==gone.id);
    const near=library.items.find(x=>x.workspace===workspace);
    switchTo(near&&await api('artifacts/get',{id:near.id}).catch(()=>null)||demo());
    drafts.delete(gone.id);
  }
  // Honor the document composer's preview preference before saving the
  // example or contacting the model.
  async function confirmShare(input){
    if(!previewBeforeSend())return true;
    const dialog=document.createElement('dialog');dialog.id='rkPreview';
    const line=(tag,text)=>{const node=document.createElement(tag);node.textContent=text;dialog.append(node);return node;};
    line('h2',design+' · '+input.model);
    line('p',(input.styleOnly?styleOnly:input.mode==='edit'?edit:discuss)+' · '+input.viewport);
    line('h3',input.question);
    if(input.shot){
      line('p',input.shot.kind==='region'?word('只附框內圖片','Selected region only'):word('成品可見畫面','Visible design'));
      const image=document.createElement('img');image.src='data:image/png;base64,'+input.shot.data;
      image.alt=word('本次送出的圖片','Image for this turn');dialog.append(image);
    }
    if(input.selected)line('pre',JSON.stringify(input.selected,null,2));
    if(source())line('pre',Object.values(source()).join('\n\n'));
    for(const t of record.turns.slice(-6))line('pre',[t.selected?.path,t.question.slice(0,1200),t.reply.slice(0,1600),status[t.decision]].filter(Boolean).join('\n'));
    const no=line('button',cancel),yes=line('button',word('確認送出','Send'));yes.className='pri';
    document.body.append(dialog);
    return new Promise(resolve=>{
      dialog.onkeydown=e=>e.stopPropagation();
      dialog.onclose=()=>{dialog.remove();resolve(dialog.returnValue==='send');};
      no.onclick=()=>dialog.close();yes.onclick=()=>dialog.close('send');
      dialog.showModal();no.focus();
    });
  }
  function ask(){
    if(request){request.abort();return;}
    if($('artSend').disabled)return;
    const frame=$('artFrame')||canvas;
    const input={question:prompt.value,mode:mode==='style'?'edit':mode,styleOnly:mode==='style',model:models.value,selected,viewport:frame.clientWidth+' × '+frame.clientHeight};
    work(async()=>{
      if(restricted()||o.privateMode())throw Error(word('目前的分享設定不允許傳送成品。','Current settings prevent design sharing.'));
      if(source())input.shot=await vision.shot();
      if(!await confirmShare(input))return;
      await keepExample();
      request=new AbortController();log();controls();
      try{
        const next=await api('artifacts/ask',{...ref(),...input},request.signal);
        prompt.value='';drafts.delete(next.id);update(next,{reset:input.mode==='edit'});
      } finally {request=null;log();}
    });
  }
  function chooseLanguage(key){
    language=key;$('artSource').value=buffer[key];
    for(const b of root.querySelectorAll('[data-lang]'))b.ariaPressed=String(b.dataset.lang===key);
    $('artSource').focus();
  }
  function closeCode(){
    editing=false;buffer=null;$('artEditor').hidden=true;canvas.hidden=false;controls();
  }
  function preventClose(){
    if(!root.open||(!busy&&!editing))return false;
    notice(busy?word('請等操作結束，或先停止 Agent。','Wait for completion or stop the agent first.'):word('請先預覽程式碼修改或取消編輯。','Preview or cancel your edits first.'));
    return true;
  }
  function close(){
    if(preventClose())return;
    drafts.set(record.id,prompt.value);release();root.close();
  }
  function show(){
    if(o.privateMode())return o.toast(word('成品會儲存在本機，請先離開私人模式。','Designs are saved locally. Leave private mode first.'));
    if(root.open)return;
    root.showModal();modelMenu();
    work(async()=>{
      library=await api('artifacts');
      const workspace=o.workspace()?.id||'';
      const shown=library.items.filter(x=>!workspace||x.workspace===workspace);
      const id=(shown.find(x=>x.id===record.id)||shown[0])?.id;
      switchTo(id?await api('artifacts/get',{id}):demo());
    });
  }
  root.onkeydown=e=>{
    e.stopPropagation();
    if((e.ctrlKey||e.metaKey)&&e.code==='KeyS'){e.preventDefault();if(editing)$('artStage').click();}
  };
  addEventListener('beforeunload',e=>{if(root.open&&(busy||editing))e.preventDefault();});
  root.oncancel=e=>{e.preventDefault();if(vision.active)vision.remove();else if(picking||selected)$('artClear').click();else close();};
  $('artClose').onclick=close;$('artDismiss').onclick=()=>notice();
  $('artSave').onclick=()=>work(keepExample);
  $('artRefresh').onclick=()=>work(async()=>switchTo(await api('artifacts/get',{id:record.id})));
  list.onchange=()=>{
    const id=list.value;list.value=record.id;
    work(async()=>switchTo(id?await api('artifacts/get',{id}):demo()));
  };
  $('artNew').onclick=()=>work(async()=>{
    library=await api('artifacts');menus();
    const select=$('artWorkspace');select.replaceChildren(new Option(local,''));
    for(const w of library.workspaces)select.add(new Option(w.name,w.id));
    select.value=o.workspace()?.id||'';$('artName').value='';$('artTemplate').value='';
    $('artCreateBox').showModal();$('artName').focus();
  });
  $('artCancelNew').onclick=()=>$('artCreateBox').close();
  $('artCreateForm').onsubmit=e=>{
    e.preventDefault();
    if(!$('artName').value.trim())return $('artName').focus();
    const data={title:$('artName').value,workspace:$('artWorkspace').value,source:$('artTemplate').value?example.source:null};
    $('artCreateBox').close();
    work(async()=>{switchTo(await api('artifacts/create',data),true);prompt.focus();});
  };
  $('artManage').onclick=()=>{$('artRename').value=record.title;$('artManageBox').showModal();$('artRename').select();};
  $('artCancelManage').onclick=()=>$('artManageBox').close();
  $('artManageForm').onsubmit=e=>{
    e.preventDefault();
    const title=$('artRename').value.trim();
    if(!title)return $('artRename').focus();
    $('artManageBox').close();
    if(title!==record.title)work(async()=>update(await api('artifacts/change',{...ref(),op:'rename',title}),{reset:!source()}));
  };
  $('artDelete').onclick=()=>{
    $('artManageBox').close();
    $('artDeleteBox').querySelector('h2').textContent=word(`刪除「${record.title}」？`,`Delete “${record.title}”?`);
    $('artDeleteBox').showModal();$('artKeep').focus();
  };
  $('artKeep').onclick=()=>$('artDeleteBox').close();
  $('artDeleteNow').onclick=()=>{$('artDeleteBox').close();work(remove);};
  $('artVersion').onchange=e=>{
    const v=e.target.value;
    old=record.drafts?.some(d=>d.id===v)?v:!v||Number(v)===latest().n?0:Number(v);comparing=false;notice();render();
  };
  $('artRestore').onclick=()=>work(()=>early()?change('redraft',{draft:old}):change('restore',{n:old}));
  $('artCompare').onclick=()=>{
    // Preserve the live proposal (form values, JS state, scroll and selection)
    // while attaching or removing its comparison pane.
    vision.clear();comparing=!comparing;canvas.classList.toggle('compare',comparing);
    if(comparing){
      const changed=['html','css','js'].filter(k=>latest().source[k]!==source()[k]);
      $('artChanged').textContent=word('變更項目','Changed')+' · '+changed.map(k=>k==='js'?'JavaScript':k.toUpperCase()).join('、');
      ports.unshift(preview(canvas,latest().source,here+' · v'+latest().n,false,event));
    }else{
      ports.shift().close();$('artBefore').closest('.art-pane').remove();linkPreviews();
    }
    controls();
  };
  $('artSync').onclick=()=>{
    const b=$('artSync');b.ariaPressed=String(b.ariaPressed!=='true');linkPreviews();
  };
  $('artAccept').onclick=()=>work(()=>change('accept',{proposal:record.pending.id}));
  $('artDiscard').onclick=()=>work(async()=>{
    const {id}=record.pending;
    await change('discard',{proposal:id});
    if(record.drafts.some(d=>d.id===id))notice(word('已捨棄。要找回來，請在版本選單選「先前草稿」。','Discarded. To bring it back, pick it under Earlier drafts in the version menu.'));
  });
  $('artBox').onclick=()=>{
    if(vision.active)return vision.remove();
    $('artClear').click();mode='discuss';
    work(()=>vision.begin());
  };
  $('artInspect').onclick=()=>{vision.clear();picking=!picking;sendToFrame({kind:'pick',on:picking});controls();};
  $('artClear').onclick=()=>{vision.clear();selection();sendToFrame({kind:'clear'});};
  $('artSize').onchange=e=>{canvas.style.setProperty('--art-width',Number(e.target.value)?e.target.value+'px':'100%');$('artClear').click();};
  $('artReset').onclick=()=>{notice();render();};
  $('artCode').onclick=()=>{
    editing=true;buffer={...(source()||blank())};$('artClear').click();
    $('artEditor').hidden=false;canvas.hidden=true;chooseLanguage('html');
  };
  $('artSource').oninput=e=>buffer[language]=e.target.value;
  for(const b of root.querySelectorAll('[data-lang]'))b.onclick=()=>chooseLanguage(b.dataset.lang);
  $('artCancelCode').onclick=()=>{notice();closeCode();};
  $('artStage').onclick=()=>work(()=>change('edit',{source:buffer,summary:word('編輯原始碼','Code edit')}));
  $('artLog').onclick=e=>{
    const b=e.target.closest('[data-suggest]');if(!b||busy)return;
    mode=b.dataset.suggest;prompt.value=b.textContent;controls();prompt.focus();
  };
  $('artDiscuss').onclick=()=>{mode='discuss';controls();prompt.focus();};
  $('artEdit').onclick=()=>{mode='edit';controls();prompt.focus();};
  $('artStyle').onclick=()=>{mode='style';controls();prompt.focus();};
  prompt.oninput=controls;
  prompt.onkeydown=e=>{if(!e.isComposing&&e.key==='Enter'&&!e.shiftKey){e.preventDefault();if(!busy)ask();}};
  $('artSend').onclick=ask;
  return {show,preventClose};
}
