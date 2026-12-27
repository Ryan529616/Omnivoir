import {graphTerms,key} from './knowledge.js';
// A small, authored reading trail for a first run. Online and local search results
// enter the same ranker. The short descriptions are reading notes, not paper text.
export const trail = [
  ['2205.14135','FlashAttention','2022','Tiling,Attention,Memory bandwidth','Figure 1 · p. 2',
    'Move small blocks into fast memory. Update the result for each block instead of storing a full matrix of attention scores in device memory.',
    'How could these blocks be distributed across devices?', 'HBM > Blocks > SRAM'],
  ['2307.08691','FlashAttention-2','2023','Attention,Tiling,Warp partitioning,Parallelism','Figure 3 · p. 9',
    'Within a GPU, changing which rows each warp owns can reduce communication. In the forward pass a warp can finish its own output rows.',
    'How do newer GPUs overlap computation and data movement?', 'Query rows > Warps > Outputs'],
  ['2310.01889','Ring Attention','2023','Attention,Distributed attention,Multi-GPU,KV blocks','Section 3 · p. 3',
    'Keep a block of queries on each device. Pass key and value blocks around a ring. Communication can be hidden when computation takes long enough.',
    'What causes load imbalance with causal attention?', 'Device A > Device B > Device C'],
  ['2311.09431','Striped Attention','2023','Attention,Distributed attention,Causal masking,Load imbalance','Figure 1 · p. 2',
    'A causal mask gives later queries more visible keys. Distributing interleaved tokens across devices spreads the work more evenly than contiguous slices.',
    'How do devices exchange KV blocks?', 'Tokens > Interleave > Devices'],
  ['2407.08608','FlashAttention-3','2024','Attention,GPU,Asynchrony,Low precision','Figure 5 · p. 10',
    'On Hopper GPUs, work can overlap between specialists. Look at how asynchronous operations and low precision affect throughput and accuracy.',
    'Where does warp partitioning help?', 'Load > Compute > Overlap'],
  ['1706.03762','Attention Is All You Need','2017','Attention,Transformer,Self-attention','Section 3.2',
    'Queries and keys determine a distribution of weights. Those weights combine the values. Different heads can learn different relationships.',
    'Can tiling reduce memory bandwidth?', 'Queries > Weights > Values']
].map(([ref,title,year,labels,where,note,ask,diagram]) => ({ref,title,year,topics:labels.split(','),where,note,ask,diagram}));
export const isArchive = id => /^\d{4}\.\d{4,5}(?:v[1-9]\d{0,3})?$/.test(id);
export const identity = ref => {
  const canonical=ref.replace(/^10\.48550\/arxiv\./i,'');
  return isArchive(canonical)?canonical.replace(/v\d+$/,''):ref.toLowerCase();
};
export const urlOf = ref => /^W\d{6,15}$/i.test(ref) ? 'https://openalex.org/'+ref : isArchive(ref) ? 'https://arxiv.org/abs/' + ref : 'https://doi.org/' + ref.split('/').map(encodeURIComponent).join('/');
export const byRef = ref => trail.find(t => t.ref === identity(ref));
export const split = s => [...new Set(s.split(/[,，;\n、]+/u).map(x=>x.trim()).filter(Boolean))];
const stop = new Set('a an be being been to on at for how in about across or and of that which can could what why is are was this do did our their these between there from have has use with the by new when paper more as it does would than not into we some what each many methods using first result figure table its method also if where work'.split(' '));
const synonyms = [
  [/分散|跨裝置|跨卡|多卡|多顆|多個\s*gpu|multi[- ]?gpu|multiple (?:devices|gpus)|across (?:devices|gpus)/iu, 'distributed multi'],
  [/負載|不均|不平衡|imbalance|balanc(?:e|ing)/iu,'imbalance load'],
  [/切塊|分塊|區塊化/u,'tiling'], [/並行|平行|單卡|單一\s*gpu|single gpu|warps?/iu,'parallelism warp'],
  [/因果/u,'causal'], [/注意力/u,'attention'], [/記憶體|頻寬/u,'memory bandwidth'],
  [/基礎|入門|原理|prerequisite|basics?/iu,'transformer'], [/低精度|非同步|hopper|asynchronous/iu,'asynchrony precision']
];
export function tokens(s) {
  let text = s.normalize('NFKC').toLowerCase();
  for (const [pattern, extra] of synonyms) if (pattern.test(text)) text += ' ' + extra;
  return [...new Set((text.match(/[\p{Script=Han}]{2,12}|[\p{L}\p{N}]{2,64}/gu) || [])
    .filter(w=> !stop.has(w) && !/^\d+$/.test(w)).map(w=>w.replace(/^(gpu|warp|transformer|block|device)s$/,'$1')))];
}
export function infer(text) {
  const keys = new Set(tokens(text.slice(0,2000)));
  const names = new Set(trail.flatMap(t => t.topics));
  const known = [...names].filter(name=>tokens(name).every(w=>keys.has(w)));
  for (const name of text.slice(0,2000).match(/[\p{L}][\p{L}\d-]{1,40}/gu) || []) {
    if (known.length >= 5) break;
    if (tokens(name).length && !known.some(x => x.toLowerCase().includes(name.toLowerCase()))) known.push(name);
  }
  return known.slice(0,5);
}
// Only confirmed links influence future rankings. A pending question is weighted more than past interests.
// Returning a match trace keeps the UI honest about why a result moved.
export function rank(focus, nodes, extra = [], sourceOnly = false) {
  const seen = new Set(nodes.filter(x=>!x.imported && x.ref).map(x=>identity(x.ref)));
  if (focus.ref) seen.add(identity(focus.ref));
  const q = tokens(focus.done ? '' : focus.question), now = tokens(focus.topics.join(' '));
  const history = new Set(), open = new Set(), via = tokens(graphTerms(nodes,focus.topics).join(' '));
  for (const n of nodes) {
    if (n.id && n.id === focus.id) continue;
    for (const w of tokens(n.topics.join(' '))) history.add(w);
    if (!n.done) for (const w of tokens(n.question)) open.add(w);
  }
  const all = new Map(), titles=new Map();
  for (const p of sourceOnly ? extra : [...extra,...trail]) {
    if (!p.ref || seen.has(identity(p.ref))) continue;
    const title=key(p.title).replace(/[^\p{L}\d]/gu,''), id=title.length>18 && titles.get(title) || identity(p.ref);
    if(title.length>18)titles.set(title,id);
    const old=all.get(id);
    if(!old)all.set(id,p);
    else {
      const prefer=isArchive(p.ref)?p:old;
      all.set(id,{...old,...prefer,oa:old.oa||p.oa,cited:old.cited||p.cited,abstract:old.abstract||p.abstract,
        topics:[...new Set([...old.topics,...p.topics])].slice(0,8),origins:[...new Set([...(old.origins||[]),...(p.origins||[])])]});
    }
  }
  return [...all.values()].map(p => {
    const has = new Set(tokens([p.title,...p.topics,p.note || p.abstract || ''].join(' ')));
    const matches = list => [...list].filter(w => has.has(w)).slice(0,5);
    const ask = matches(q), shared = matches(now), past = matches(history), questions = matches(open);
    // Use tags and titles for strong question matches; a mention in the reading note weighs less.
    const tags = new Set(tokens([p.title,...p.topics].join(' ')));
    const path=matches(via);
    const score = 2*path.length + ask.reduce((n,w)=>n+(tags.has(w)?10:4),0) + 3*shared.length + Math.min(3,past.length) + 3*questions.length;
    return {...p, score, ask, shared, past, questions, path};
  }).filter(p=>sourceOnly || p.score>0).sort((a,b)=>b.score-a.score);
}
export function pack(nodes) {
  // The only shared relationships are between records the user selected.
  return {schema:'reading-map/1',links:nodes.map((n,i)=>{
    const from=n.parent?nodes.findIndex(x=>x.id===n.parent):-1;
    return {topics:[...n.topics],ref:n.ref||'',...(n.kind && n.kind!=='note' && {kind:n.kind}),...(n.relation && n.relation!=='mentions' && {relation:n.relation}),...(from>=0 && from!==i && {from})};
  })};
}
