import {cropKey,findLinks} from './figure-links.js';
import {currentScope} from './share-scope.js';

const state=new WeakMap();
const t=(zh,en)=>document.documentElement.lang.startsWith('en')?en:zh;
const name=id=>{
  const [kind,n]=id.split(':');
  if(kind==='eq')return t('式（'+n+'）','Eq. ('+n+')');
  return (kind==='fig'?t('圖 ','Fig. '):t('表 ','Table '))+n;
};
const label=row=>row.kind==='body'?t('正文','Passage'):row.kind==='caption'?t('圖說','Caption'):name(row.id);
const canSelect=(mode)=>mode==='normal'&&currentScope()==='normal';
export function resetLinks(b,limited=false){
  state.delete(b);
  if(limited)state.set(b,{rows:[],checked:new Set(),limited:true});
}
export function selectedLinks(b){
  const s=state.get(b);
  if(!s?.limited)return;
  return [...s.checked].map(({n,kind,text})=>({n,kind,text}));
}
export function selectionError(rows,mode,page,covered){
  if(!rows)return;
  if(!canSelect(mode))return t('請先恢復一般問答，或在「正文與引用」取消附加。','Restore standard scope or remove the attachments first.');
  if(covered(page)||rows.some(row=>covered(row.n)))return t('選取的頁面有遮罩，請先揭開或取消附加。','Uncover the selected pages or remove the attachments first.');
}
function add(parent,tag,cls,text){
  const el=document.createElement(tag);
  if(cls)el.className=cls;
  if(text)el.textContent=text;
  if(tag==='button')el.type='button';
  parent.append(el);return el;
}

export function figurePanel(parent,b,doc,{mode,covered,active,show,caption,changed,refresh,toast}){
  const key=cropKey(b.ctx.caption,b.ctx.boxText);
  let s=state.get(b);
  if(!key&&!s?.limited)return;
  if(!s||s.key!==key){
    s={key,rows:[],checked:new Set(),open:false,limited:!!s?.limited,limit:12};
    state.set(b,s);
  }
  const alive=()=>state.get(b)===s&&active();
  const root=add(parent,'section','figure-links');
  const head=add(root,'button','fl-head');
  add(head,'b','',t('正文與引用','Passages & references'));
  const count=add(head,'span');
  const hint=add(root,'div','fl-hint');
  const message=add(hint,'span');
  const reset=add(hint,'button');
  const body=add(root,'div','fl-body');
  reset.onclick=()=>{s.checked.clear();s.limited=!s.limited;paint();changed();};
  function summary(){
    const total=s.rows.filter(x=>x.kind!=='caption'&&!covered(x.n)).length;
    count.textContent=key?name(key)+(s.ready?' · '+total+t(' 處',' links'):''):'';
    head.hidden=!key;
    head.setAttribute('aria-expanded',String(s.open));
    body.hidden=!s.open;hint.hidden=!s.limited&&!s.open;
    reset.hidden=!s.limited&&!canSelect(mode);
    reset.textContent=s.limited?(canSelect(mode)?t('恢復一般問答','Use standard scope'):t('取消附加','Remove attachments')):t('只附框圖','Crop only');
    message.textContent=s.limited?
      selectionError(selectedLinks(b),mode,b.page,covered)||(s.checked.size?t('僅附框圖與勾選的 '+s.checked.size+' 則文字','Crop + '+s.checked.size+' checked excerpts only'):t('只附框圖，送出前可核對。','Crop only. Preview before sending.')):
      canSelect(mode)?t('勾選後只附框圖與所選文字，送出前可核對。','Check excerpts to share only these and the crop. Preview before sending.'):
      t('目前可在本機查閱。一般問答可勾選附加。','Browse locally. Standard scope enables attachments.');
    hint.toggleAttribute('data-limited',s.limited);
  }
  function paint(){
    body.replaceChildren();summary();
    if(!s.open)return;
    if(s.error||!s.ready){
      add(body,'p','',s.error?t('無法讀取，收合後可再試。','Could not read the text. Reopen to retry.'):t('正在本機比對編號…','Finding references locally…'));return;
    }
    let visible=0;
    for(const row of s.rows){
      if(covered(row.n))continue;
      if(++visible>s.limit){
        const more=add(body,'button','fl-more',t('顯示更多引用','Show more references'));
        more.onclick=()=>{s.limit+=12;paint();};break;
      }
      const line=add(body,'div','fl-row');line.dataset.kind=row.kind;
      const check=add(line,'input');check.type='checkbox';check.checked=s.checked.has(row);
      check.disabled=!canSelect(mode);check.ariaLabel=t('附加','Include ')+label(row)+' · p.'+row.n+' '+row.text.slice(0,48);
      check.onchange=()=>{
        if(!alive()||!canSelect(mode)||covered(row.n)){check.checked=s.checked.has(row);return;}
        if(check.checked){
          if(s.checked.size>=8||[...s.checked,row].reduce((a,r)=>a+r.text.length,0)>2700){
            check.checked=false;return toast(t('一次最多選 8 則，共 2,700 字。','Select up to 8 excerpts and 2,700 characters.'));
          }
          s.checked.add(row);s.limited=true;
        }else s.checked.delete(row); // Do not widen the scope on the final uncheck.
        summary();changed();
      };
      const item=add(line,'div');
      const go=add(item,'button','fl-go');
      add(go,'b','',label(row));
      if(row.from)add(go,'small','',t('引自 p.','Cited on p.')+row.from);
      add(go,'span','','p.'+row.n+' ↗');
      go.title=t('前往原文，Alt + ← 返回','Go to source. Alt + ← to return');
      go.onclick=()=>{if(alive()&&!covered(row.n))return row.kind==='caption'?caption():show(row);};
      const text=add(item,'div','fl-text',row.text);
      if(row.text.length>110){
        text.classList.add('fl-short');
        const more=add(item,'button','fl-more',t('展開','Expand'));
        more.onclick=()=>{more.textContent=text.classList.toggle('fl-short')?t('展開','Expand'):t('收合','Collapse');};
      }
    }
    if(!s.rows.some(x=>x.kind!=='caption'&&!covered(x.n)))add(body,'p','',t('未在可讀文字中找到其他明確引用。','No other explicit references found in readable text.'));
    if(s.missing.length)add(body,'p','',t('未定位到原文 · ','Not located · ')+s.missing.map(name).join('、'));
    if(s.incomplete)add(body,'p','',t('只比對前 3,000 頁中可讀、未遮蓋的文字。','Only readable, uncovered text within the first 3,000 pages was searched.'));
  }
  async function scan(){
    const source={key,page:b.page,caption:key.startsWith('eq:')?'':b.ctx.caption};
    s.loading=true;s.error=false;
    try{
      const result=await findLinks(doc,source,covered,alive);
      if(!result||!alive())return;
      Object.assign(s,result,{ready:true});
      if(source.caption)s.rows.unshift({n:b.page,kind:'caption',text:source.caption.slice(0,1000)});
    }catch{s.error=true;}
    finally{s.loading=false;if(alive())refresh();}
  }
  head.onclick=()=>{s.open=!s.open;if(s.open)s.error=false;paint();if(s.open&&!s.ready&&!s.loading)void scan();};
  paint();
  if(s.open&&!s.ready&&!s.error&&!s.loading)void scan();
}
