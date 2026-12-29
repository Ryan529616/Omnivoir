// One navigation surface for files, local collections, workspace materials and questions.
import {esc,icon} from './render.js';
import {library} from './read-store.js';
import * as files from './recent.js';
const $=id=>document.getElementById(id);
const en=document.documentElement.lang.startsWith('en'),word=(zh,english)=>en?english:zh;
export const brand='Omnivoir';
function control(id,glyph,label,action){
  const el=document.createElement('button');
  el.type='button'; el.id=id; el.title=el.ariaLabel=label;
  el.innerHTML=icon(glyph)+'<span>'+esc(label)+'</span>';
  el.onclick=action;return el;
}
export function setupLanding({hub,desk,shelves,kit,studio,discovery,openArtifacts,choose,placed,coverHtml,fileRow,toast,privateMode}){
  const empty=$('empty'),list=$('hlist'),home=$('home'),st=empty.querySelector('.st');
  const mark=$('mark');
  mark.replaceChildren(mark.querySelector('img'),document.createTextNode(brand));
  const rail=document.createElement('nav');rail.id='landNav';rail.ariaLabel=word('主選單','Navigation');
  empty.prepend(rail);
  const toggle=control('landToggle','side',word('切換側欄','Toggle navigation'),()=>{
    empty.classList.toggle('nav-open');toggle.setAttribute('aria-expanded',String(empty.classList.contains('nav-open')));
  });
  toggle.setAttribute('aria-expanded','false');toggle.setAttribute('aria-controls','landNav');mark.before(toggle);
  const dismiss=()=>{empty.classList.remove('nav-open');toggle.setAttribute('aria-expanded','false');};
  shelves.created=dismiss;
  const small=matchMedia('(max-width: 900px)');
  small.addEventListener('change',dismiss);
  empty.addEventListener('keydown',e=>{if(e.key==='Escape'&&empty.classList.contains('nav-open')){dismiss();toggle.focus();e.stopPropagation();}});
  empty.addEventListener('pointerdown',e=>{if(!rail.contains(e.target))dismiss();});
  const collection=document.createElement('section');collection.id='collection';collection.hidden=true;collection.role='tabpanel';
  list.append(collection);
  const openTab=id=>{
    if(!hub.on)hub.has({visiting:1,recent:0,collection:0});
    hub.talk();hub.to(id);dismiss();home.classList.remove('ask-open');desk.shown();
  };
  const start=control('landHome','home',word('首頁','Home'),()=>{
    if(hub.on){openTab('recent');hub.has({visiting:0,teaching:0});}
    dismiss();
  });
  const saved=control('landFiles','book',word('我的收藏','Collection'),()=>openTab('collection'));
  function showChat(){
    hub.talk();home.classList.add('ask-open');desk.shown();dismiss();$('dq').focus();
  }
  const create=control('landCreate','plus',word('新增工作區','New workspace'),()=>{
    if(!shelves.on)return toast(word('工作區尚未就緒。','Workspaces are not available yet.'));
    openTab('wsp');shelves.create();
    if(small.matches){empty.classList.add('nav-open');toggle.setAttribute('aria-expanded','true');$('wsn')?.focus();}
  });
  const workLabel=document.createElement('div');workLabel.className='land-section';
  const workspaceIndex=control('workspaceIndex','shelf',word('工作區','Workspaces'),()=>{
    if(!$('shelf').querySelector('.wn'))return create.click();
    openTab('wsp');
  });
  workLabel.append(workspaceIndex,create);
  const researchLabel=word('研究工具','Research tools');
  const designs=control('landDesign','grid',word('設計成品','Design studio'),openArtifacts);
  const railTools=document.createElement('div');railTools.id='landTools';
  const tabs=$('htabs');rail.append(start,saved,railTools,tabs,workLabel,$('shelf'));
  const foot=document.createElement('div');foot.id='landFoot';rail.append(foot);foot.append(designs);
  const lab=$('bStudio'),discover=$('bDiscover'),tools=$('rkOpen'),globals=$('globalTools');
  if(!tools.classList.contains('combined')){
    tools.title=tools.ariaLabel=word('閱讀工具','Reading tools');
    tools.replaceChildren(iconNode('tool'),document.createTextNode(tools.title),$('rkCount'));
  }
  const compact=control('landMore','more',word('更多工具','More tools'),null);
  const overflow=document.createElement('div');overflow.id='landMenu';overflow.popover='auto';
  compact.popoverTargetElement=overflow;document.body.append(overflow);
  globals.insertBefore(compact,$('bSet'));
  overflow.addEventListener('click',e=>{if(e.target.closest('button'))overflow.hidePopover();});
  overflow.ontoggle=()=>{if(overflow.matches(':popover-open'))overflow.style.top=(compact.getBoundingClientRect().bottom+6)+'px';};
  const homeTools=()=>{
    const on=!empty.hidden;
    dismiss();if(overflow.matches(':popover-open'))overflow.hidePopover();
    // The original commands keep their keyboard, permission and availability logic.
    if(on){
      if(discover)railTools.append(discover);
      if(lab){lab.querySelector('span').textContent=researchLabel;lab.title=lab.ariaLabel=researchLabel;railTools.append(lab);}
      railTools.append(tools);
      compact.hidden=true;
    }else{
      globals.insertBefore(tools,compact);
      for(const b of [discover,lab,designs])if(b)overflow.append(b);
      compact.hidden=false;
    }
    if(on)foot.append(designs);
  };
  new MutationObserver(homeTools).observe(empty,{attributes:true,attributeFilter:['hidden']});homeTools();
  const jump=control('landChat','ask',word('對話','Chat'),showChat);
  $('rkStart').prepend(jump);
  const resume=document.createElement('section');resume.id='resumeShelf';
  const title=document.createElement('h1');title.id='landTitle';
  const head=document.createElement('div');head.id='landHead';
  head.append(title,$('hopen'));list.prepend(head,resume);
  const chatHead=document.createElement('div');chatHead.id='landChatHead';
  const close=control('landClose','close',word('收起','Close'),()=>{hub.talk();home.classList.remove('ask-open');jump.focus();});
  chatHead.append(iconNode('ask'),word('對話','Conversation'),$('bTalk'),close);
  $('desk').prepend(chatHead);
  const toChat=control('toChat','back',word('回到對話','Back to chat'),showChat);
  $('pre').prepend(toChat);
  const goSample=()=>{dismiss();$('samplePDF').click();};
  const first=document.createElement('div');first.id='blankShelf';
  first.append(control('sampleAgain','book',word('試讀範例 PDF','Try a sample PDF'),goSample));
  list.append(first);
  const work=document.createElement('div');work.id='workspaceBar';
  const workspaceAsk=control('workspaceAsk','ask',word('討論','Discuss'),showChat);
  const compare=control('workspaceCompare','two',word('跨檔研究','Compare papers'),()=>studio.open('compare',{folder:shelves.current()}));
  const hypothesis=control('workspaceEvidence','flag',word('假說與證據','Hypotheses'),()=>studio.open('hypotheses'));
  const graph=control('workspaceMap','map',word('知識圖譜','Knowledge map'),()=>discovery.open());
  work.append(workspaceAsk,compare,hypothesis,graph);$('wsp').prepend(work);
  const source=control('collectionMore','inbox',word('稍後看與匯入','Inbox & imports'),()=>kit.open('library'));
  const search=document.createElement('input');search.type='search';search.placeholder=search.ariaLabel=word('搜尋文件、教材或電子書','Search documents, lessons and books');
  const filters=document.createElement('div');filters.id='fileFilters';filters.append(search,source);
  const results=document.createElement('div');results.className='rl';collection.append(filters,results);
  const more=document.createElement('button');more.type='button';more.className='ln';more.textContent=word('顯示更多','Show more');collection.append(more);
  let entries=[],limit=30,request=0;
  function draw(){
    const query=search.value.trim().toLocaleLowerCase();
    const found=entries.filter(x=>(x.title||x.name||'').toLocaleLowerCase().includes(query));
    more.hidden=limit>=found.length;
    results.innerHTML=found.slice(0,limit).map((x,i)=>`<div class="ri" data-file-index="${i}">${fileRow({...x,name:x.title||x.name,sha:x.sha||x.id})}</div>`).join('');
    if(!found.length)results.textContent=query?word('沒有符合的文件。','No matching documents.'):word('開啟過的文件和匯入的電子書會出現在這裡。','Files and imported books will appear here.');
    results.onclick=e=>{
      const row=e.target.closest('[data-file-index]');if(!row)return;
      const x=found[+row.dataset.fileIndex];
      if(x.stored)return kit.book(x.file);
      if(x.recent)return choose(x,e);
      return shelves.open(x,e,'');
    };
  }
  async function refreshFiles(){
    const id=++request;
    const [known,books]=await Promise.all([files.known(),library('files').catch(()=>[])]);
    if(id!==request||hub.tab!=='collection')return;
    const exclude=new Set(known.filter(x=>x.quiet).map(x=>x.sha));
    const combined=new Map(shelves.documents().filter(x=>!exclude.has(x.sha)).map(x=>[x.sha,x]));
    for(const x of known)if(!x.quiet)combined.set(x.lesson?'lesson '+x.lesson.id:x.sha,{...x,recent:true});
    for(const b of books)combined.set(b.id,{...b,stored:true});
    entries=[...combined.values()].sort((a,b)=>(+new Date(b.at||0))-(+new Date(a.at||0)));
    draw();
  }
  search.oninput=()=>{limit=30;draw();};more.onclick=()=>{limit+=30;draw();};
  const tabLabels={recent:word('繼續閱讀','Continue reading'),collection:saved.title,wsp:word('工作區','Workspace')};
  function updateView(tab,back){
    const chatBar=back?$('hopen'):$('rkStart');
    if(jump.parentElement!==chatBar)chatBar.prepend(jump);
    empty.dataset.view=tab;
    const current=back?tab:'recent';
    for(const [el,k] of [[start,'recent'],[saved,'collection']])el.setAttribute('aria-current',current===k?'page':'false');
    title.textContent=tabLabels[tab]||tabs.querySelector('[aria-selected=true]')?.textContent||'';
    group.hidden=tab!=='recent'||!$('recent').querySelector('.ri');
    resume.hidden=tab!=='recent'||$('bBack').hidden;
    first.hidden=tab!=='recent'||!resume.hidden||!!$('recent').querySelector('.ri');
    if(!first.hidden)title.textContent=word('開始閱讀','Start reading');
    if(tab==='collection')refreshFiles();
    work.hidden=privateMode()||!shelves.current();
    if(tab==='wsp'&&shelves.current())title.textContent=shelves.current().name;
    workLabel.hidden=!shelves.on;$('shelf').hidden=!shelves.on;
  }
  hub.changed=updateView;
  $('shelf').addEventListener('click',e=>{
    if(e.target.closest('[data-at]'))openTab('wsp');
    if(e.target.closest('[data-new]')){openTab('wsp');if(small.matches)toggle.click();}
  },true);
  $('workspaceStart').onclick=create.onclick;
  $('bTalk').addEventListener('click',()=>home.classList.add('ask-open'));
  const shortcut=$('rkQuick');shortcut.title=word('常用工具','Shortcut');
  const group=document.createElement('div');group.id='recentHeading';
  group.append(word('最近開啟','Recent'),control('viewAll','next',word('全部','See all'),saved.onclick));resume.after(group);
  const theme=st.querySelector('.lead');theme.querySelector('h1').textContent=word('想讀點什麼？','What are you reading?');
  theme.querySelector('p').textContent=word('拖入文件、貼上截圖，或從一件作品開始。','Drop a file, paste a screenshot or start with a design.');
  theme.querySelector('.formats').textContent=word('PDF、投影片、圖片、電子書與純文字','PDF, slides, images, ebooks and text');
  const spec=$('spec');spec.removeAttribute('aria-hidden');
  const demo=control('tryFigure','next',word('從圖 1 開始試讀','Start with Figure 1'),goSample);spec.append(demo);
  return {update(rows,quiet){
    resume.replaceChildren($('bBack'));
    if(!quiet)for(const x of rows.filter(r=>!r.quiet&&r.sha!==$('bBack').dataset.sha).slice(0,2)){
      const b=document.createElement('button');b.type='button';b.title=x.name;b.dataset.sha=x.sha;
      const pos=x.pages>1?word('第 '+placed(x.sha)+' 頁','Page '+placed(x.sha))+' / '+x.pages:word('開啟','Open');
      b.innerHTML=coverHtml(x)+'<span class="resume-copy"><strong dir="auto">'+esc(x.name)+'</strong><span>'+esc(pos)+'</span></span>'+icon('next');
      b.onclick=e=>choose(x,e);resume.append(b);
    }
    updateView(hub.tab,hub.on);group.hidden=hub.tab!=='recent'||!rows.length;
  }};
}
function iconNode(glyph){
  const span=document.createElement('span');span.innerHTML=icon(glyph);return span;
}
