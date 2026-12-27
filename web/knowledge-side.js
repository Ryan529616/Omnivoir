import {api} from './api.js';
import {esc} from './render.js';
import {infer,byRef,rank} from './discovery-model.js';
import {recommend} from './scholar.js';
import {project,key} from './knowledge.js';
import {word,label} from './atlas.js';

export function knowledgeSide(o,explore) {
  const pane=document.getElementById('pKnowledge'), tab=document.getElementById('tKnowledge');
  let generation=0,timer,graph,library,active='';
  const available=()=>o.allowed()&&o.doc()?.kind==='pdf';
  const visible=()=>available()&&!pane.hidden&&!pane.parentElement.hidden;
  const name=n=>n.title||byRef(n.ref)?.title||n.name||n.ref||n.topics[0];
  function refresh(force=false) {
    tab.hidden=!available();
    if(!visible()){
      clearTimeout(timer);generation++;active='';pane.replaceChildren();pane.onclick=null;
      if(tab.hidden)graph=library=null;
      return;
    }
    const doc=o.doc(),page=o.page(),sig=doc.sha256+'#'+page;
    if(!force && sig===active)return;
    active=sig; const run=++generation;clearTimeout(timer);
    const valid=()=>run===generation&&visible()&&o.doc()===doc&&page===o.page();
    pane.onclick=null;pane.textContent=word('正在比對本頁…','Matching this page…');
    timer=setTimeout(async()=>{
      try {
        const [g,t,l]=await Promise.all([graph&&!force?graph:api('discover'),doc.page(page).then(p=>p.text()),
          library&&!force?library:api('lab').catch(()=>null)]);
        if(!valid())return;
        graph=g;library=l;
        const records=g.nodes, map=project(records);
        const here=records.filter(n=>n.sha===doc.sha256&&n.page===page);
        const plain=t.items.map(x=>x.s).join(' '), text=' '+key(plain)+' ';
        const matched=new Set(here.flatMap(n=>n.topics));
        for(const v of map.vertices.values()) if(v.id.startsWith('c:')) {
          for(const s of v.names) {
            const a=key(s);
            if(a.length>=2 && text.includes(a) && (/[^\x00-\x7f]/.test(a)||text.split(a).some((x,i,all)=>i+1<all.length&&!/[a-z0-9]$/.test(x)&&!/^[a-z0-9]/.test(all[i+1]))))matched.add(v.label);
          }
        }
        const topics=[...matched].slice(0,12), hits=[...new Set(topics.flatMap(s=>[...(map.resolve(s)?.records||[])]))].filter(n=>!here.includes(n));
        const fresh=infer(plain).filter(s=>!map.resolve(s)).slice(0,4);
        const focus={topics:topics.length?topics:fresh,question:'',ref:here[0]?.ref||''};
        const sources=l?[...l.papers,...Object.values(l.feeds).flatMap(f=>f.items)]:[];
        const related=sources.length?recommend({focus,nodes:records,items:sources,votes:l.papers,limit:12})
          .filter(p=>p.sha!==doc.sha256&&(p.shared.length||p.path.length)).slice(0,3):[];
        const next=related.length?related:rank(focus,records).slice(0,3);
        const list=(items)=>items.slice(0,10).map(n=>`<article>
          <small>${esc(label(n.kind))}${n.project?' · '+esc(n.project):''}</small>
          <b>${esc(name(n))}</b><p>${esc((n.summary||n.quote||n.question||n.topics.join(' · ')).slice(0,180))}</p>
          ${n.sha?`<button data-jump="${records.indexOf(n)}" class="ln">↗ p. ${n.page}</button>`:''}
          <button data-note="${records.indexOf(n)}">${word('檢視連結','Inspect')}</button></article>`).join('');
        let doors=`<div class="ds-row"><button data-open>${word('探索這一頁','Explore page')}</button><button data-atlas>${word('互動圖譜','Graph')}</button><button data-extract>${word('AI 建圖','Build with AI')}</button></div>`,
          none=word('還沒有相關來源。選取文字或框圖後按「探索」。','No related entries yet. Select text or draw a box, then choose Discover.');
        pane.innerHTML=`<div class="ks-head"><strong>${word('這一頁','On this page')} · ${page}</strong><button data-refresh>${word('重新比對','Refresh')}</button></div>
          <div class="ds-row">${[...topics,...fresh].map((s,i)=>`<button data-term="${i}" class="ds-chip ${i>=topics.length?'hint':''}">${esc(s)}</button>`).join('')}</div>

          ${doors}
          ${here.length?`<h3>${word('本頁紀錄','Saved here')}</h3>${list(here)}`:''}
          <h3>${word('曾讀過的相關內容','From your map')} · ${hits.length}</h3>
          ${list(hits)||`<p>${none}</p>`}
          ${next.length?`<h3>${related.length?word('推薦下一篇','Read next'):word('延伸閱讀 · 離線導覽','Read next · Offline guides')}</h3>${next.map((p,i)=>`<button class="ks-rec" data-guide="${i}">${esc(p.title)} →</button>`).join('')}`:''}`;
        pane.scrollTop=0;
        pane.onclick=e=>{
          const b=e.target.closest('button')?.dataset;
          if(!b||!valid())return;
          if('refresh' in b)return refresh(true);
          if('jump' in b){const n=records[b.jump];return o.locate(n,byRef(n.ref)).catch(e=>o.toast(e.message));}
          if('note' in b)return explore({entry:records[b.note].id});
          if('guide' in b)return explore({paper:next[b.guide]});
          const terms='term' in b?[[...topics,...fresh][b.term]]:focus.topics;
          explore({page,terms,atlas:'atlas' in b,extract:'extract' in b});
        };
      } catch(e){if(valid()){pane.textContent=e.message;active='';}}
    },force?0:160);
  }
  window.addEventListener('focus',()=>{if(visible())refresh(true);});
  return {refresh,changed(){graph=library=null;if(visible())refresh(true);}};
}
