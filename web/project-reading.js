import {openPack,projectRecords} from './project-source.js';
import {stream} from './api.js';
import {restricted} from './share-scope.js';
const $=id=>document.getElementById(id);
const en=document.documentElement.lang.startsWith('en'),t=(z,e)=>en?e:z;
const label=p=>p.title+' · '+p.id+' / '+p.version+' · '+p.revision.slice(0,8);
function add(el,tag,txt,cls){
  const item=document.createElement(tag);el.append(item);
  if(txt)item.textContent=txt;if(cls)item.className=cls;
  if(tag==='button')item.type='button';return item;
}
export function projectReading(o){
  let provider,version=0,current,failed=false;
  const rail=$('rkRail'),scope=rail.lastElementChild;
  const launch=add(rail,'button');launch.id='projectToggle';launch.setAttribute('aria-controls','projectReading');
  rail.insertBefore(launch,scope);
  const panel=document.createElement('section');panel.id='projectReading';panel.hidden=true;$('ask').before(panel);
  const line=add(panel,'div','','rk-actions');
  const select=add(line,'select');select.ariaLabel=t('選擇專案來源','Project source');
  select.add(new Option(t('停用專案資料','No project'),''));select.id='projectSource';
  const file=add(panel,'input');file.type='file';file.accept='.json';file.hidden=true;
  const load=add(line,'button',t('匯入本機','Import locally'));load.onclick=()=>file.click();
  const close=add(line,'button',t('收起','Collapse'));
  const status=add(panel,'div','','pr-context');status.role='status';
  const view=add(panel,'div','','pr-answer');
  const note=t('選用 kg-pack/1 後，以右欄問題搜尋名詞與別名。送出前可查看依據，不附聊天或頁面。','Choose kg-pack/1. Enter a term or alias in chat. Review evidence before sending. No history or page content.');
  const unavailable=t('這份資料無法使用，未查詢其他來源。請重新選擇或停用。','Unavailable. No fallback sources were used. Select again or turn off.');
  const visible=()=>!o.quiet()&&o.doc();
  const toggle=on=>{panel.hidden=!on;launch.setAttribute('aria-expanded',String(on));};
  const state=()=>{
    launch.textContent=failed?t('專案不可用','Unavailable'):provider?t('專案 · ','Project · ')+provider.identity.title:t('專案','Project');
    launch.title=provider?label(provider.identity):note;
    if(!provider&&!failed)$('side').removeAttribute('data-project');else $('side').setAttribute('data-project','');
    launch.setAttribute('aria-pressed',String(!!provider||failed));
    o.contextChanged?.();
  };
  const reset=()=>{version++;current?.abort();current=null;view.replaceChildren();};
  const no=()=>{
    reset();failed=true;provider=null;
    if(![...select.options].some(x=>x.value==='invalid'))select.add(new Option(t('無法使用','Unavailable'),'invalid'));
    select.value='invalid';state();status.textContent=unavailable;
  };
  const noteKey=()=>provider.identity.revision+'/'+o.doc().sha256;
  async function list(){
    const seq=version;
    try{
      for(const {identity} of await projectRecords('sources')){
        if(seq!==version||!visible())return;
        if(![...select.options].some(x=>x.value===identity.revision))select.add(new Option(label(identity),identity.revision));
      }
    }catch{status.textContent=unavailable;}
  }
  launch.onclick=()=>{
    if(!visible())return o.toast(t('請在一般模式選擇專案。','Use standard reading mode.'));
    toggle(panel.hidden);
    if(!panel.hidden)list();
  };
  close.onclick=()=>toggle(false);
  function sourceLine(host,s){
    const text=s.title+' · '+(s.locator||s.id);
    if(!s.link)return add(host,'p',text);
    const back=add(host,'button',text,'ln');
    back.title=s.id+' · '+s.link.sha;
    back.onclick=async()=>{
      if(!visible()||!view.contains(back))return;
      try{await o.locate(s.link);}catch(e){o.toast(e.message);}
    };
  }
  function show(result,saved){
    view.replaceChildren();
    add(view,'strong',result.question);
    add(view,'p',result.answer,'pr-text');
    add(view,'small',t('本次提供的依據','Evidence supplied')+' · '+label(result.identity));
    for(const item of result.records){
      const entry=add(view,'details');add(entry,'summary','['+(result.records.indexOf(item)+1)+'] '+item.label+' · '+item.record);
      add(entry,'p',[item.text,item.condition].filter(Boolean).join('\n'));
      for(const s of item.sources)sourceLine(entry,s);
    }
    if(saved){add(view,'small',t('已儲存在此裝置','Saved locally'));return;}
    const keep=add(view,'button',t('保存這次問答','Save this exchange'),'ln');
    keep.onclick=async()=>{
      if(!view.contains(keep)||!visible()||provider?.identity.revision!==result.identity.revision)return;
      const key=noteKey(),seq=version;
      try{
        const notes=await projectRecords('notes',key)||[];
        if(seq!==version)return;
        keep.disabled=true;
        await projectRecords('notes',key,[result,...notes]);
        if(seq===version)show(result,true);
      }catch{keep.disabled=false;o.toast(t('儲存失敗，請檢查本機空間。','Could not save locally.'));}
    };
  }
  async function choose(revision,upload){
    reset();provider=null;failed=!!revision;state();
    if(!revision){status.textContent=note;return;}
    const seq=version;
    status.textContent=t('正在核對版本…','Checking version…');
    try{
      const source=upload||(await projectRecords('sources',revision))?.file;
      const next=await openPack(source);
      if(seq!==version||!visible())return;
      if(!upload&&next.identity.revision!==revision)throw Error();
      if(upload){
        await projectRecords('sources',next.identity.revision,{identity:next.identity,file:source});
        await list();
        if(seq!==version||!visible())return;
      }
      provider=next;failed=false;select.value=next.identity.revision;
      state();status.textContent=label(next.identity)+' · '+t('僅使用本專案符合的條目，提問後可先預覽。','Matching entries only. Preview before sharing.');
      const notes=await projectRecords('notes',noteKey());
      if(seq!==version||!notes?.length)return;
      for(const reading of notes){
        if(reading.identity.revision!==next.identity.revision)continue;
        const reopen=add(view,'button',reading.question,'ln');reopen.onclick=()=>show(reading,true);
      }
    }catch{if(seq===version)no();}
  }
  select.onchange=()=>choose(select.value);
  file.onchange=()=>{const f=file.files?.[0];file.value='';if(f)choose('import',f);};
  async function ask(question){
    toggle(true);
    if(!provider||failed||!visible()){status.textContent=unavailable;return;}
    reset();const seq=version,doc=o.doc(),selected=provider,model=o.model();
    const matches=()=>seq===version&&visible()&&doc===o.doc()&&provider===selected;
    const allowed=()=>!restricted()&&model===o.model();
    if(!allowed()){status.textContent=t('此範圍不會送出專案資料。','Project sharing is disabled by AI context.');return;}
    try {
      const result=await selected.search(question);
      if(!matches())return;
      if(result.identity.revision!==provider.identity.revision)throw Error();
      if(!result.records.length){
        status.textContent=t('此專案沒有符合的名詞或有來源的主張，沒有送出或改查其他資料。','No sourced definition found. Nothing sent and no fallback.');return;
      }
      const {identity,records}=result;
      status.textContent=label(identity)+' · '+model;
      add(view,'strong',question);
      const picks=records.map((item,i)=>{
        const line=add(view,'label',null,'pr-choice');
        const box=add(line,'input');box.type='checkbox';box.checked=i===0;
        add(line,'span',[item.label,item.text,item.condition].filter(Boolean).join(' · '));
        return box;
      });
      add(view,'small',t('只送上述問題和勾選的條目。原檔、檔名、圖片和歷史不會送出。','Only the question and checked entries. No file, file name, image or history.'));
      const confirm=add(view,'button',t('確認送出','Send'),'pri');
      for(const box of picks)box.onchange=()=>{confirm.disabled=!picks.some(b=>b.checked);};
      confirm.onclick=async()=>{
        if(!matches())return;
        if(!allowed()){reset();status.textContent=t('模型或分享範圍已變更，請重新提問。','Model or scope changed. Ask again.');return;}
        const chosen=records.filter((_,i)=>picks[i].checked);
        if(!chosen.length)return;
        const evidence=chosen.map((r,i)=>({reference:i+1,label:r.label,text:r.text,condition:r.condition}));
        for(const box of picks)box.disabled=true;
        current=new AbortController();confirm.disabled=true;confirm.textContent=t('正在回答…','Answering…');
        try{
          let answer='';
          await stream('teaching/project',{question,evidence,model},current.signal,j=>{if(j.answer)answer=j.answer;});
          if(matches()&&allowed()&&answer)show({identity,records:chosen,question,answer},false);
          else if(matches()){reset();status.textContent=t('回覆未完成或範圍已變更，請再試一次。','Incomplete response or context changed. Ask again.');}
        }catch(e){if(matches()){for(const box of picks)box.disabled=false;confirm.disabled=false;confirm.textContent=t('再試一次','Retry');status.textContent=e.message;}}
        finally{if(matches())current=null;}
      };
    }catch{if(matches())no();}
  }
  function clear(){
    reset();provider=null;failed=false;select.value='';select.length=1;status.textContent=note;toggle(false);state();
  }
  clear();
  function changeDocument(){
    if(o.quiet())return clear();
    reset();
    if(provider)status.textContent=label(provider.identity)+' · '+t('只查此專案，未附上文件。','This project only. No document attached.');
    else if(failed)no();
  }
  return {active:()=>!!provider||failed,ask,clear,changeDocument};
}
