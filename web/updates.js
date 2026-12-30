import {esc} from './render.js';

const $=id=>document.getElementById(id);
const en=document.documentElement.lang.startsWith('en'),t=(zh,english)=>en?english:zh;
const messages={
  busy:t('有視窗正在處理工作或開著對話框。請等完成後再套用。','Finish active work and close dialogs in all windows first.'),
  private:t('請先結束匿名閱讀，更新不會保存匿名內容。','Finish private reading first. Private content is not saved.'),
  marks:t('有分頁的畫線還沒存入 PDF，請先儲存。','Save pending PDF highlights before updating.'),
  temporary:t('請先處理暫存文件或教材草稿，避免重開後遺失。','Finish temporary files or lesson drafts before updating.'),
  restore:t('請先關閉分頁並處理草稿，或開啟更新後還原。','Close your tabs and finish drafts or enable session restore.'),
  verify:t('無法確認安裝檔與正式版相符。已保留目前的視窗。','Could not verify the installer. Your windows are still open.'),
  location:t('無法替換這份 App。請先將它放到可寫入的「應用程式」資料夾。','Move the app to a writable Applications folder before updating.'),
  rollback:t('新版未能啟動，已回復先前版本。','The update could not start. Your previous version was restored.'),
  recovery:t('未能完整還原視窗，請檢查檔案位置和存取權限。','Some windows could not be restored. Check file locations and permissions.'),
  offline:t('目前環境已停用連線檢查。','Online checks are disabled in this environment.'),
  check:t('無法從 GitHub 確認版本，請稍後再試。','Could not check GitHub. Try again later.'),
  download:t('下載未完成，請重新下載。','Download interrupted. Try again.'),
  integrity:t('檔案大小或 SHA-256 不符，已捨棄下載。','Size or SHA-256 did not match. Download discarded.')
};

// Replace styles only after every new sheet loads. Leave the previous sheets
// intact if a local build is between writes.
async function styles(id){
  const swaps=[...document.querySelectorAll('link[rel=stylesheet]')].filter(link=>new URL(link.href).origin===location.origin)
    .map(old=>({old,copy:old.cloneNode()}));
  try{
    await Promise.all(swaps.map(({old,copy})=>new Promise((ok,fail)=>{
      const url=new URL(old.href);url.searchParams.set('rev',id);
      copy.media='not all';copy.onload=ok;copy.onerror=fail;copy.href=url;old.after(copy);
    })));
    for(const {old,copy} of swaps){copy.media=old.media;old.remove();}
  }catch(e){for(const {copy} of swaps)copy.remove();throw e;}
}

export function setupUpdates({api,host,has,settings,toast,prepare,restore,freshness,privateMode}){
  const prompt=document.createElement('aside');
  prompt.id='updatePrompt';prompt.hidden=true;prompt.role='status';document.body.append(prompt);
  const sessionKey='omnivoir.reload',policyDefault={auto:true,download:false,restore:true};
  let state={policy:policyDefault},css=has.revision?.css,swapping=false,change='',token='',lastPaint='',snooze='',pending=false,monitor;
  let installing=false;
  const failed=reason=>{
    installing=false;
    if(has.mac && reason==='verify' && state.release)send('invalidate',{version:state.release.version});
    paint();
    if(reason!=='cancel')toast(messages[reason]||messages.busy);
  };
  if(has.updateHost)window.omnivoirPrepare=prepare;
  if(has.mac&&host)window.omnivoirRestore=restore;
  function apply(action){
    if(installing)return;
    $('prefs').close();
    if(host && has.updateHost){
      if(has.mac){installing=true;toast(t('正在準備更新，請稍候…','Preparing the update…'));}
      host.tell({do:'applyUpdate',action,restore:state.policy.restore,version:state.release?.version});
    }else if(!host && action==='reload'){
      try{
        const snapshot=prepare(state.policy.restore);
        if(snapshot.blocked)return failed(snapshot.blocked);
        sessionStorage.setItem(sessionKey,JSON.stringify(snapshot));
        location.reload();
      }catch{failed('temporary');}
    }
  }
  const btn=(action,label,primary=false)=>`<button type="button" class="${primary?'pri':'ln'}" data-update="${action}">${label}</button>`;
  function paint(){
    const root=$('updateSettings');if(!root)return;
    const {policy,release:r,checked,error,installed,downloading,received,checking}=state;
    const signature=JSON.stringify([change,state,pending,installing]);
    if(signature===lastPaint && root.childElementCount)return;
    lastPaint=signature;
    const toggle=(key,label,info)=>`<label><span><b>${label}</b><small>${info}</small></span><input class="tog" role="switch" type="checkbox" data-update-pref="${key}" ${policy[key]?'checked':''}></label>`;
    const title=checking||pending?t('正在檢查…','Checking…'):r?t('有新版本 ','New version ')+r.version:
      error?messages[error]:checked?t('已是最新版本','Up to date'):t('尚未檢查','Not checked yet');
    const action=change==='restart'?t('重新啟動','Restart'):t('重新載入介面','Reload interface');
    const showNotes=root.querySelector('details')?.open;
    const focus=document.activeElement?.dataset.updatePref;
    root.innerHTML=`<h3>Omnivoir ${esc(has.version||'')} · ${t('正式版','Stable')}</h3>
      ${change?`<div class="update-row"><span>${t('本機程式已更新','Local changes available')}</span>${has.updateHost&&!has.mac||!host&&change==='reload'?btn(change,action,true):t('請結束並重新開啟程式','Quit and reopen the app')}</div>`:''}
      <div class="update-row"><span role="status">${esc(title)}<small>${checked?t('上次檢查 ','Last checked ')+new Date(checked).toLocaleString():''}</small></span>
      ${checking||pending||downloading?'':btn('check',t('檢查更新','Check for updates'))}</div>
      ${r?`<div class="release">${r.notes?`<details ${showNotes?'open':''}><summary>${t('更新內容','Release notes')}</summary><p>${esc(r.notes)}</p></details>`:''}
        <a href="${esc(r.link)}" target="_blank" rel="noopener noreferrer">GitHub ↗</a>
        ${error?`<small role="alert">${messages[error]}</small>`:''}
        ${downloading?`<progress max="${r.size}" value="${received}"></progress> ${Math.floor(received*100/r.size)}% ${btn('cancel',t('取消下載','Cancel download'))}`:
          installing?`<small role="status">${t('正在準備更新，請稍候…','Preparing the update…')}</small>`:
          r.ready?btn('install',t('安裝並重新啟動','Install and restart'),true):
          r.canDownload?btn('download',t('下載並驗證','Download and verify')+' · '+Math.ceil(r.size/1048576)+' MB',true):
          has.mac?`<small>${t('這個版本需要手動更新。請從 GitHub 下載符合機型的映像檔，結束程式後再替換。','Manual update required. Download the compatible disk image from GitHub, then quit and replace the app.')}</small>`:
          `<small>${t('請到 GitHub 查看適用的版本。本機開發目錄不會被覆蓋。','See GitHub for compatible files. Local source folders will not be overwritten.')}</small>`}</div>`:''}
      ${toggle('auto',t('自動檢查更新','Check for updates automatically'),t('啟動後每天向 GitHub 查詢正式版，不附文件或對話。','Check GitHub for stable releases daily. No documents or conversations are sent.'))}
      ${installed?toggle('download',t('在背景下載','Download in the background'),t('自動檢查開啟時下載，安裝前會再詢問。','Requires automatic checks. Ask before installing.')):''}
      ${has.updateHost||!host?toggle('restore',t('更新後還原分頁與草稿','Restore tabs and drafts'),has.updateHost?t('保留各視窗的文件、閱讀位置與縮放。','Keep documents, positions and zoom for each window.'):t('重新載入時還原這個瀏覽器分頁。','Restore this browser tab when reloading.')):''}`;
    if(focus)root.querySelector('[data-update-pref="'+focus+'"]')?.focus({preventScroll:true});
  }
  function show(){
    paint();
    const r=state.release;
    const next=change||((r&&state.policy.auto&&!privateMode())?'v'+r.version+(r.ready?'-ready':''):'');
    $('bSet').classList.toggle('update-available',!!next);
    if(next===token)return;
    token=next;
    prompt.hidden=!next||snooze===next;
    if(prompt.hidden)return;
    const label=change?t('本機程式已更新','Local changes available'):r.ready?t('更新已下載','Update ready'):t('有新版本 ','New release ')+r.version;
    prompt.innerHTML=`<strong>${esc(label)}</strong>${btn('open',t('查看更新','Review'),true)}${btn('later',t('稍後','Later'))}`;
  }
  function sync(value){
    if(!value)return;
    state=value;show();
    clearTimeout(monitor);
    if(state.downloading||state.checking)monitor=setTimeout(freshness,800);
  }
  async function send(action,options={}){
    if(action==='check'){pending=true;paint();}
    try{sync(await api('updates',{action,...options}));}
    catch{toast(messages.check);}
    finally{pending=false;paint();}
  }
  $('prefs').addEventListener('update-settings',()=>{lastPaint='';paint();freshness();});
  $('prefs').addEventListener('change',e=>{
    const key=e.target.dataset.updatePref;if(!key)return;
    e.stopImmediatePropagation();send('preferences',{[key]:e.target.checked});
  },true);
  function press(e){
    const action=e.target.closest('[data-update]')?.dataset.update;if(!action)return;
    e.stopPropagation();
    if(action==='later'||action==='open'){
      snooze=token;prompt.hidden=true;if(action==='open')settings.open('updates');
    }else if(['restart','reload','install'].includes(action))apply(action);
    else send(action,{version:state.release?.version});
  }
  prompt.onclick=press;
  $('prefs').addEventListener('click',press,true);
  const auto=()=>{if(!privateMode()&&state.policy.auto)send('auto');};
  setTimeout(auto,6000);setInterval(auto,3600000);
  setInterval(()=>{if(!document.hidden)freshness();},10000);
  return {failed,local(data){
    const revision=data.revision;
    change=data.outdated?'restart':revision&&has.revision&&revision.code!==has.revision.code?'reload':'';
    if(!change && revision && css!==revision.css && !swapping){
      swapping=true;
      styles(revision.css).then(()=>css=revision.css).catch(()=>{change='reload';show();}).finally(()=>swapping=false);
    }
    sync(data.updates);
  },resume(){
    try{
      const raw=sessionStorage.getItem(sessionKey);if(!raw)return false;
      sessionStorage.removeItem(sessionKey);restore(JSON.parse(raw));return true;
    }catch{return false;}
  }};
}
