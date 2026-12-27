import {esc,icon} from './render.js';
import {project,shortest,roles,verbs,key} from './knowledge.js';
export const word=(zh,en)=>document.documentElement.lang.startsWith('zh')?zh:en;
const pairs=[
  ...roles,...verbs,'paper','suggestion','asks','about','followed','suggested'
];
const localized={zh:['筆記','概念','方法','主張','證據','限制','問題','提問','公式','資料集','硬體','提及','使用','解決','支持','相抵觸','延伸','比較','需要','同義','限制了','引用','論文','推薦','提出','關於','接續閱讀','建議閱讀'],en:pairs}.zh;
export const label=t=>word(localized[pairs.indexOf(t)]||t,t);
export const opts=(l,v)=>l.map(x=>`<option value="${esc(x)}" ${x===v?'selected':''}>${esc(label(x))}</option>`).join('');
const clip=(s,k=20)=>Array.from(s).length>k?Array.from(s).slice(0,k-1).join('')+'…':s;
const tone=v=>v.type==='suggestion'?'rec':v.type==='paper'?'source':v.id.startsWith('c:')?'term':v.type==='question'?'query':'fact';
const text=(s,n=23)=>clip(s,/[\u3400-\u9fff]/.test(s)?Math.floor(n*.6):n);
const button=(act,title,cls='ln')=>`<button class="${cls}" data-view-act="${act}">${title}</button>`;
function filterOptions(l){
  return [...new Set(l.filter(Boolean))].sort().map(t=>`<option value="${esc(t)}">${esc(t)}</option>`).join('');
}
export function mountAtlas(root,{records,focus,suggestions,pick,locate,follow,close,backLabel}) {
  const preview=!focus.id && focus.topics.length;
  const rows=[...(preview?[{...focus,id:'current'}]:[]),...records];
  let mode='map',selected,source,route=[],net,visible=[],dx=0,dy=0,zoom=1,drag,hide=false;
  let positions={};
  const pointCache=new Map();
  const trail=[];
  const $=s=>root.querySelector(s);
  root.innerHTML=`<div class="ka-bar">
    ${button('close',icon('prev')+esc(backLabel||word('返回探索','Discover')))}
    <select id="kaView" aria-label="${word('檢視','View')}"><option value="map">${word('知識圖譜','Knowledge')}</option><option value="papers">${word('研究脈絡','Research')}</option><option value="discover">${word('延伸探索','Discovery')}</option></select>
    <input id="kaFind" type="search" placeholder="${word('搜尋節點或別名','Find nodes or aliases')}" aria-label="${word('搜尋圖譜','Find in graph')}">
    <select id="kaProject" aria-label="${word('專案','Project')}"><option value="">${word('所有專案','All projects')}</option>${filterOptions(rows.map(n=>n.project))}</select>
    <select id="kaYear" aria-label="${word('年份','Year')}"><option value="">${word('所有年份','All years')}</option>${filterOptions(rows.map(n=>n.year))}</select>
    <select id="kaDepth" aria-label="${word('關係層數','Depth')}"><option value="2">${word('兩層關係','Two hops')}</option><option value="1">${word('一層關係','One hop')}</option><option value="0">${word('全圖','All')}</option></select></div>
    <div class="ka-body"><section class="ka-stage">
      <svg id="kaSvg" tabindex="-1" role="group" aria-label="${word('可拖曳與縮放的知識圖譜','Pan and zoom knowledge graph')}"><defs><marker id="kaTip" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0L10 5L0 10Z"/></marker></defs><g class="ka-world"></g></svg>
      <div class="ka-corner"><span id="kaStats"></span><div>${button('out','−')}${button('fit',word('置中','Fit'))}${button('in','+')}${button('reset',word('重排','Reset'))}</div></div>
      <div id="kaHits" hidden></div>
    </section>
    <section id="kaDetail"></section></div>`;
  const svg=$('#kaSvg'), world=$('.ka-world'), details=$('#kaDetail'),search=$('#kaFind');
  const loc=v=>pointCache.get(v.id)||{x:0,y:0};
  function transform(){world.setAttribute('transform',`translate(${dx} ${dy}) scale(${zoom})`);}
  function fit(){
    if(!visible.length)return;
    const xs=visible.map(v=>loc(v).x),ys=visible.map(v=>loc(v).y);
    const x0=Math.min(...xs)-98, x1=Math.max(...xs)+98, y0=Math.min(...ys)-38,y1=Math.max(...ys)+38;
    zoom=Math.max(.1,Math.min(1.2,(svg.clientWidth-34)/(x1-x0),(svg.clientHeight-90)/(y1-y0)));
    dx=(svg.clientWidth-zoom*(x0+x1))/2;dy=(svg.clientHeight-40-zoom*(y0+y1))/2;transform();
  }
  function scale(k,x=svg.clientWidth/2,y=svg.clientHeight/2) {
    const next=Math.max(.08,Math.min(3,zoom*k));dx=x-(x-dx)*next/zoom;dy=y-(y-dy)*next/zoom;zoom=next;transform();
  }
  function build(){
    trail.length=0;
    const subset=rows.filter(n=>(!$('#kaProject').value||n.project===$('#kaProject').value)&&(!$('#kaYear').value||String(n.year)===$('#kaYear').value));
    mode=$('#kaView').value;
    net=project(subset,mode==='discover'?suggestions:[]);
    source=null;route=[];
    selected=net.sources.get(focus.id||'current')||net.vertices.values().next().value;
    focusOn(selected);
  }
  function focusOn(v) {
    selected=v;const depth=+$('#kaDepth').value;
    const q=v?[v]:[],seen=new Set(q), distances=new Map(q.map(n=>[n,0]));
    for(const n of q){
      if(depth && distances.get(n)>=depth)continue;
      for(const z of n.near)if(!seen.has(z)){
        seen.add(z);distances.set(z,distances.get(n)+1);q.push(z);
      }
    }
    let list=depth?q:[...net.vertices.values()];
    if(mode==='papers')list=list.filter(z=>z===v||z.type==='paper'||z.type==='question'||z.records.size>1);
    if(mode==='discover')list.push(...[...net.vertices.values()].filter(z=>z.paper));
    visible=[...new Set([...(v?[v]:[]),...route,...list])].slice(0,90);
    const left=[],right=[],suggested=[];
    for(const z of visible.slice(1)) {
      const side=z.paper?suggested:['source','query','fact'].includes(tone(z))?left:right;
      side.push(z);
    }
    const midY=(Math.max(Math.min(left.length,8),Math.min(right.length,8),Math.min(suggested.length,8))-1)*44;
    pointCache.clear();
    const place=(z,x,y)=>pointCache.set(z.id,positions[JSON.stringify([mode,v?.id,z.id])]||{x,y});
    if(v)place(v,0,midY);
    for(const [col,side] of [[left,-1],[right,1],[suggested,2]]) col.forEach((z,i)=>{
      const size=Math.min(8,col.length-Math.floor(i/8)*8);
      place(z,side===2?253+205*(Math.ceil(right.length/8)+Math.floor(i/8)):side*(253+200*Math.floor(i/8)),midY+((i%8)-(size-1)/2)*88);
    });
    const count=net.vertices.size;
    $('#kaStats').textContent=`${visible.length} / ${count} ${word('節點','nodes')} · ${net.edges.length} ${word('關係','links')}`;
    paint();fit();inspect();
  }
  function paint() {
    const on=new Set(visible);
    const line=net.edges.filter(e=>on.has(e.a)&&on.has(e.b)).map(({a,b,verb})=>{
      const u=loc(a),v=loc(b), x=v.x-u.x,y=v.y-u.y;
      const f=Math.min(.47,1/Math.max(Math.abs(x)/88,Math.abs(y)/27,.1));
      const highlight=route.includes(a)&&route.includes(b)&&Math.abs(route.indexOf(a)-route.indexOf(b))===1;
      const bend=Math.abs(x)<10 && Math.abs(y)>120;
      const curve=bend?`Q${u.x+(u.x<0?-1:1)*140} ${(u.y+v.y)/2} `:'L';
      return `<path d="M${u.x+x*f} ${u.y+y*f} ${curve}${v.x-x*f} ${v.y-y*f}" class="ka-line ${highlight?'path':a===selected||b===selected?'lit':''} ${verb==='suggested'?'dash':''}" marker-end="url(#kaTip)"><title>${esc(label(verb))}</title></path>`;
    }).join('');
    world.innerHTML=line+visible.map((v,i)=>{
      const {x,y}=loc(v),type=tone(v);
      return `<g class="ka-node ${type} ${selected===v?'chosen':''} ${route.includes(v)?'path':''}" transform="translate(${x},${y})" data-vertex="${i}" tabindex="0" role="button" aria-label="${esc(v.label)}">
        <title>${esc(v.label)}</title><rect x="-88" y="-27" width="176" height="54" rx="${type==='term'?25:10}"/>
        <text class="ka-type" y="-6">${esc(label(v.type))}${v.records.size>1?'  ·  '+v.records.size:''}</text>
        <text y="12">${esc(text(v.label,21))}</text></g>`;
    }).join('');
  }
  function inspect(){
    if(!selected){details.innerHTML=`<p>${word('這個範圍還沒有節點。回到探索新增概念，或調整篩選。','No matching nodes. Add concepts or adjust your filters.')}</p>`;return;}
    const v=selected;
    const notes=[...v.records], neighbours=net.edges.filter(e=>e.a===v||e.b===v);
    const previous=trail.length?button('previous',icon('prev')+word('上一個節點','Previous node')):'';
    details.innerHTML=`<div class="ka-tag ${tone(v)}">${esc(label(v.type))}${previous}</div><h2>${esc(v.label)}</h2>
      ${v.names.size>1?`<p>${esc([...v.names].slice(1).join(' · '))}</p>`:''}
      ${v.paper?button('follow',word('探索這篇','Explore paper'),'pri'):''}
      ${!v.paper?button('route',source?word('取消路徑','Clear path'):word('從這裡找路徑','Find a path from here')):''}
      ${source?`<p>${route.length?esc(route.map(t=>t.label).join(' → ')):selected===source?word('選另一個節點，或搜尋目標。','Select or search for the destination.'):word('兩者間沒有已存的路徑。','No saved path between these nodes.')}</p>`:''}
      <h3>${word('關係','Relationships')} · ${neighbours.length}</h3>
      ${neighbours.slice(0,60).map((e,i)=>`<button class="ka-link" data-near="${i}"><small>${e.a===v?'→':'←'} ${esc(label(e.verb))}</small>${esc(clip((e.a===v?e.b:e.a).label,37))}</button>`).join('')}
      <h3>${word('來源','Sources')} · ${notes.length}</h3>
      ${notes.slice(0,40).map((n,i)=>`<article><b>${esc(n.title||n.name||n.ref||n.topics[0])}</b>${n.quote||n.summary?`<p>${esc(clip(n.quote||n.summary,140))}</p>`:''}
        ${n.sha?`<button class="ln" data-at-source="${i}">${icon('doc')} p. ${n.page}</button>`:''}<button data-at-note="${i}">${word('檢視紀錄','View entry')}</button></article>`).join('')}`;
    details.scrollTop=0;
    details.onclick=e=>{
      const node=e.target.closest('button');if(!node)return;
      const t=node.dataset;
      if(t.atNote!=null)pick(notes[t.atNote]);
      if(t.atSource!=null)locate(notes[t.atSource]);
      if(t.near!=null){const edge=neighbours[t.near];go(edge.a===v?edge.b:edge.a);}
    };
  }

  function go(v) {
    if(!v)return;
    $('#kaHits').hidden=true;search.value='';
    if(v===selected)return;
    if(selected){
      trail.push({selected,source,route,dx,dy,zoom,scroll:details.scrollTop});
      if(trail.length>32)trail.shift();
    }
    route=source&&source!==v?shortest(source,v):[];
    focusOn(v);
    $('[data-view-act=previous]')?.focus({preventScroll:true});
  }
  function backNode(){
    const last=trail.pop();
    if(!last)return;
    $('#kaHits').hidden=true;search.value='';
    source=last.source;route=last.route;
    focusOn(last.selected);
    dx=last.dx;dy=last.dy;zoom=last.zoom;transform();
    details.scrollTop=last.scroll;
    ($('[data-view-act=previous]')||search).focus({preventScroll:true});
  }
  root.onkeydown=e=>{
    if(!e.isComposing && e.altKey && e.key==='ArrowLeft' && trail.length){
      e.preventDefault();
      if(!e.repeat)backNode();
    }
  };
  search.oninput=()=>{
    const q=key(search.value),hits=$('#kaHits');
    const vs=[...net.vertices.values()].filter(v=>[...v.names].some(t=>key(t).includes(q))).slice(0,30);
    hits.hidden=!q;
    hits.innerHTML=vs.map((v,i)=>`<button data-hit="${i}">${esc(clip(v.label,60))} <small>${esc(label(v.type))}</small></button>`).join('')||word('找不到節點','No results');
    hits.onclick=e=>go(vs[e.target.closest('button')?.dataset.hit]);
    search.onkeydown=e=>{if(e.key==='Enter')go(vs[0]);};
  };
  root.onchange=e=>{if(e.target.tagName!=='SELECT')return;search.value='';$('#kaHits').hidden=true;build();};
  root.onclick=e=>{
    const act=e.target.closest('[data-view-act]')?.dataset.viewAct;
    if(act==='close')close();
    if(act==='previous')backNode();
    if(act==='fit')fit();
    if(act==='in'||act==='out')scale(act==='in'?1.2:1/1.2);
    if(act==='reset'){positions={};focusOn(selected);}
    if(act==='route'){source=source?null:selected;route=[];paint();inspect();$('[data-view-act=route]').focus({preventScroll:true});}
  };
  svg.onkeydown=e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();go(visible[e.target.closest('[data-vertex]')?.dataset.vertex]);}};
  svg.onpointerdown=e=>{
    if(e.button)return;
    const v=visible[e.target.closest('[data-vertex]')?.dataset.vertex];
    drag={v,x:e.clientX,y:e.clientY,px:dx,py:dy,origin:v&&loc(v)};
    svg.setPointerCapture(e.pointerId);
  };
  svg.onpointermove=e=>{
    if(!drag)return;
    const x=e.clientX-drag.x,y=e.clientY-drag.y;
    if(!drag.moved && Math.hypot(x,y)<4)return;
    drag.moved=true;
    if(!drag.v){dx=drag.px+x;dy=drag.py+y;return transform();}
    const p={x:drag.origin.x+x/zoom,y:drag.origin.y+y/zoom};
    positions[JSON.stringify([mode,selected.id,drag.v.id])]=p;pointCache.set(drag.v.id,p);paint();
  };
  svg.onpointerup=()=>{
    // Dragging redraws the focused node. Keep keyboard navigation in the graph.
    if(drag && (drag.moved || !drag.v))svg.focus({preventScroll:true});
    else if(drag)go(drag.v);
    drag=null;
  };
  svg.onpointercancel=()=>{drag=null;};
  svg.onwheel=e=>{e.preventDefault();const box=svg.getBoundingClientRect();scale(e.deltaY<0?1.1:1/1.1,e.clientX-box.x,e.clientY-box.y);};
  const observer=new ResizeObserver(()=>{if(!hide)fit();});observer.observe(svg);build();
  return ()=>{hide=true;observer.disconnect();root.onchange=root.onclick=root.onkeydown=null;root.replaceChildren();};
}
