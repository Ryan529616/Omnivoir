// The graph is derived from the same reviewed records as the reader and the recommender.
// Document identity stays exact even when two versions share a bibliographic identifier.
export const roles = ['note','concept','method','claim','evidence','limitation','problem','question','equation','dataset','hardware'];
export const verbs = ['mentions','uses','addresses','supports','contradicts','extends','compares','requires','alias','limits','cites'];
export const key = s=>s.normalize('NFKC').toLowerCase().replace(/[\s‐‑–—-]+/g,' ').trim();
export const paperKey = n=>'p:'+(n.sha||n.ref?.toLowerCase()||n.id||'current');

export function project(records,suggestions=[]) {
  const vertices=new Map(), edges=new Map(), parents=new Map(), sources=new Map();
  const root=k=>{
    let t=k;
    while(parents.has(t))t=parents.get(t);
    if(k!==t)parents.set(k,t);
    return t;
  };
  for(const n of records) if(n.relation==='alias'&&n.topics.length>=2){
    const a=root(key(n.topics[0])),b=root(key(n.topics[1]));
    if(a!==b)parents.set(b,a);
  }
  const vertex=(id,label,type,n)=>{
    if(!vertices.has(id))vertices.set(id,{id,label,type,records:new Set(),names:new Set(),near:new Set()});
    const v=vertices.get(id);
    if(n)v.records.add(n);
    v.names.add(label);
    if(v.type==='concept' && type!=='concept')v.type=type;
    return v;
  };
  function add(a,b,verb,n) {
    if(!a||!b||a===b)return;
    const id=JSON.stringify([a.id,b.id,verb]);
    if(!edges.has(id))edges.set(id,{a,b,verb,records:new Set()});
    if(n) edges.get(id).records.add(n);
    a.near.add(b);b.near.add(a);
  }
  for(const n of records) {
    const hasPaper=n.sha||n.ref||n.title;
    const paper=vertex(paperKey(n),n.title||n.name||n.ref||n.question||n.topics[0],hasPaper?'paper':n.question?'question':'note',n);
    sources.set(n.id,paper);
    const terms=n.topics.map((label,i)=>{
      const kind=!i && ['method','problem','equation','dataset','hardware'].includes(n.kind)?n.kind:'concept';
      const term=vertex('c:'+root(key(label)),label,kind,n);
      add(paper,term,'mentions',n);
      return term;
    });
    if(n.relation && n.relation!=='mentions')add(terms[0],terms[1],n.relation,n);
    if(n.summary){
      const claim=vertex('s:'+n.id,n.summary,n.kind||'note',n);
      add(paper,claim,n.kind||'note',n);add(claim,terms[0],'about',n);
    }
    if(n.question && hasPaper) {
      const q=vertex('q:'+n.id,n.question,'question',n);
      add(paper,q,'asks',n);add(q,terms[0],'about',n);
    }
  }
  for(const n of records) if(n.parent)add(sources.get(n.parent),sources.get(n.id),'followed',n);
  // Candidate edges are suggestions only, never treated as evidence.
  for(const p of suggestions.slice(0,8)) {
    const v=vertex('r:'+p.ref,p.title,'suggestion');v.paper=p;
    const words=new Set([...(p.shared||[]),...(p.ask||[]),...(p.past||[]),...(p.questions||[])]);
    let count=0;
    for(const t of vertices.values())if(t.id.startsWith('c:') && [...t.names].some(s=>key(s).split(' ').some(w=>words.has(w)))) {
      add(t,v,'suggested');if(++count===3)break;
    }
    if(!count && records[0])add(sources.get(records[0].id),v,'suggested');
  }
  return {vertices,edges:[...edges.values()],resolve:s=>vertices.get('c:'+root(key(s))),sources};
}

export function shortest(start,target) {
  if(!start||!target)return [];
  const prev=new Map([[start,null]]),queue=[start];
  for(const v of queue) {
    if(v===target) {const path=[];for(let t=v;t;t=prev.get(t))path.unshift(t);return path;}
    for(const n of v.near)if(!prev.has(n) && n.type!=='suggestion'){prev.set(n,v);queue.push(n);}
  }
  return [];
}
export function graphTerms(records,topics) {
  const g=project(records), related=new Set();
  for(const label of topics) {
    const v=g.resolve(label);
    if(!v)continue;
    for(const alias of v.names)related.add(alias);
    for(const link of v.near)if(link.id.startsWith('c:'))related.add(link.label);
    for(const n of v.records) for(const term of n.topics)related.add(term);
  }
  return [...related].filter(t=>!topics.includes(t)).slice(0,40);
}
