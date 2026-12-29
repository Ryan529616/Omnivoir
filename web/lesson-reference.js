import { openPack } from './project-source.js';

// A pack stays inside this composer. Attach one explicitly selected claim, never the file.
export function lessonReference(parent, input, word, toast) {
  let provider, selection, generation = 0, busy = false;
  function add(tag, label, where = field) {
    const node=document.createElement(tag);
    if (tag==='button') { node.type='button'; node.className='ln'; }
    if (label) node.textContent=label;
    where.append(node); return node;
  }
  const field=add('div','',parent);
  field.id='lessonEvidence';
  const choose=add('button',word('選用專案依據','Choose project evidence'));
  choose.title=word('從本機 kg-pack/1 挑選一條依據','Choose one record from a local kg-pack/1 file');
  const file=add('input');file.type='file';file.accept='.json';file.hidden=true;
  const term=add('input');term.type='search';term.maxLength=200;
  term.ariaLabel=term.placeholder=word('輸入觀念或別名','Term or alias');
  const search=add('button',word('查找','Find'));
  const clear=add('button',word('移除','Remove'));
  const info=add('div');info.role='status';
  function state(){
    choose.hidden=!!selection;
    term.hidden=search.hidden=!provider||!!selection;
    clear.hidden=!provider&&!busy&&!info.textContent;
    field.toggleAttribute('data-attached',!!selection);
  }
  function reset(){
    generation++; provider=selection=null;busy=false;
    file.value=term.value='';info.replaceChildren();state();
  }
  async function find(){
    if (!provider) return;
    const seq=++generation;
    const {identity,records}=await provider.search(term.value.trim());
    if (seq!==generation) return;
    info.replaceChildren();
    add('strong',identity.title+' · '+identity.version,info);
    if (!records.length) add('p',word('沒有符合的條目，請換一個名稱。','No matches. Try another term.'),info);
    for (const row of records) {
      const item=add('div','',info);
      add('p',[row.label,row.text,row.condition].filter(Boolean).join(' · '),item);
      const sources=row.sources.map(({id,title,locator})=>({id,title,locator}));
      add('small',sources.map(s=>s.title+' '+s.locator).join(' / '),item);
      const pick=add('button',word('附上這一條','Attach this record'),item);
      pick.onclick=()=>{
        selection={identity,concept:row.concept,record:row.record,label:row.label,text:row.text,condition:row.condition,sources};
        info.replaceChildren();
        add('strong',identity.title+' · '+identity.version+' / '+row.label,info);
        add('p',word('只提供此條與出處。引用時會隨教材保存。','Only this record and its sources are shared and saved if cited.'),info);
        state();
      };
    }
    state();
  }
  clear.onclick=reset;
  choose.onclick=()=>file.click();
  file.onchange=async()=>{
    const source=file.files[0];if (!source) return;
    reset();const seq=generation;
    busy=true;state();
    try{
      const pack=await openPack(source);
      if(seq!==generation)return;
      provider=pack;busy=false;term.value=input.value.slice(0,200);state();await find();
    }catch{
      if(seq!==generation)return;
      reset();toast(word('無法讀取專案檔，沒有附上資料。','Unable to open this pack. Nothing attached.'));
    }
  };
  search.onclick=find;
  term.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();e.stopPropagation();find();}};
  reset();
  return {reset, get pending(){return busy||!!provider&&!selection;}, take(){const value=selection;reset();return value;}};
}
