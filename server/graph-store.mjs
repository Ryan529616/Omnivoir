import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';
import { config } from './config.mjs';
import { newId, readJson, writeJson, checkSha, cleanRect, InputError } from './store.mjs';

const file = path.join(config.dataDir, 'discovery.json');
const bad = () => { throw new InputError('Invalid reading map.'); };
const field = (s,n) => typeof s==='string' && s.length<=n && !/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(s) ? s.trim() : bad();
const key = s => typeof s==='string' && /^[a-z0-9]{6,40}$/.test(s) && !Object.hasOwn(Object.prototype,s) ? s : bad();
const pos = x => Number.isSafeInteger(x) && x>0 && x<=100000 ? x : bad();
const publicId = s => typeof s==='string' && s.length<=200 && /^(?:\d{4}\.\d{4,5}(?:v[1-9]\d{0,3})?|10\.\d{4,9}\/[-._;()/:a-z0-9+]+|W\d{6,15})$/i.test(s) ? s : bad();

export const kinds = ['note','concept','method','claim','evidence','limitation','problem','question','equation','dataset','hardware'];
export const relations = ['mentions','uses','addresses','supports','contradicts','extends','compares','requires','alias','limits','cites'];
function link(x) {
  if (!Array.isArray(x?.topics) || x.topics.length<1 || x.topics.length>8) bad();
  const topics=[...new Set(x.topics.map(t=>field(t,64)||bad()))];
  const kind=x.kind??'note', relation=x.relation??'mentions';
  if (!kinds.includes(kind) || !relations.includes(relation) || (relation!=='mentions' && topics.length<2)) bad();
  return {topics, ref:x.ref?publicId(x.ref):'', kind, relation};
}
function anchor(x) {
  const y={...link(x), title:field(x.title??'',300), question:field(x.question??'',500), done:x.done===true,
    summary:field(x.summary??'',1200), project:field(x.project??'',80), year:field(x.year==null?'':String(x.year),12)};
  if(x.parent) y.parent=key(x.parent);
  if(x.imported) y.imported=true;
  if(!x.sha) return y;
  if(typeof x.sha!=='string') bad();
  const rect=x.rect==null?null:cleanRect(x.rect);
  if(rect && (rect[0]>=rect[2] || rect[1]>=rect[3] || rect.some(n=>Math.abs(n)>1e6))) bad();
  if(x.model) y.model=field(x.model,128);
  if(x.check) y.check=['literal','visual','unverified'].includes(x.check)?x.check:bad();
  return {...y,sha:checkSha(x.sha),name:field(x.name,300),page:pos(x.page),quote:field(x.quote??'',2000),rect};
}

// Multi-value registers, one per reading anchor. A concurrent edit is kept until a
// reader chooses between the versions. A deletion is also a version.
const writer=createHash('sha256').update(os.hostname()+'|'+path.resolve(config.dataDir)).digest('hex').slice(0,24);
const empty=()=>({v:2,rev:0,entries:{}});
const vec=clock=>{
  const pairs=Object.entries(clock??{}).sort(([a],[b])=>a.localeCompare(b));
  if(!pairs.length||pairs.length>512)bad();
  return Object.fromEntries(pairs.map(([k,v])=>[key(k),Number.isSafeInteger(v)&&v>0?v:bad()]));
};
const covers=(a,b)=>Object.entries(b).every(([k,n])=>(a[k]||0)>=n);
function merge(left,right) {
  let out=[...left];
  for(const v of right) {
    if(out.some(x=>covers(x.clock,v.clock))) continue;
    out=out.filter(x=>!covers(v.clock,x.clock));
    out.push(v);
  }
  if(out.length>32) bad();
  return out.sort((a,b)=>Number(!!b.value)-Number(!!a.value)||JSON.stringify(a.clock).localeCompare(JSON.stringify(b.clock)));
}
function decode(raw) {
  if(!raw || !Number.isSafeInteger(raw.rev) || raw.rev<0) bad();
  const g=empty();g.rev=raw.rev;
  if(raw.v===1 && Array.isArray(raw.nodes)) {
    let at=raw.nodes.length;
    for(const n of raw.nodes) {
      const id=key(n?.id);
      if(g.entries[id]) bad();
      g.entries[id]=[{clock:{legacy:1},value:anchor(n),at:at--}];
    }
  } else if(raw.v===2 && raw.entries && typeof raw.entries==='object' && !Array.isArray(raw.entries)) {
    for(const [id,vs] of Object.entries(raw.entries)) {
      if(!Array.isArray(vs)||!vs.length||vs.length>32)bad();
      g.entries[key(id)]=merge([],vs.map(x=>({clock:vec(x?.clock),value:x.value===null?null:anchor(x.value),at:Number.isSafeInteger(x.at)?x.at:0})));
    }
  } else bad();
  if(Object.keys(g.entries).length>20000)bad();
  return g;
}
const read=()=>fs.existsSync(file)?decode(readJson(file)):empty();
function expose(g) {
  const nodes=[], conflicts=[];
  for(const [id,vs] of Object.entries(g.entries)) {
    if(vs[0].value) nodes.push({...vs[0].value,id,at:vs[0].at});
    if(vs.length>1) conflicts.push({id,choices:vs.map(v=>v.value)});
  }
  nodes.sort((a,b)=>b.at-a.at || a.id.localeCompare(b.id));
  for (const n of nodes) if(n.parent && !g.entries[n.parent]?.[0].value) delete n.parent;
  return {v:2,rev:g.rev,nodes,conflicts};
}
function put(g,id,value) {
  const clock={};
  for(const v of g.entries[id]||[]) for(const [k,n] of Object.entries(v.clock)) clock[k]=Math.max(clock[k]||0,n);
  clock[writer]=(clock[writer]||0)+1;
  g.entries[id]=[{clock:vec(clock),value,at:Date.now()}];
}
function commit(g) {
  const r=expose(g);
  if(r.nodes.length>4000 || Object.keys(g.entries).length>20000 || Buffer.byteLength(JSON.stringify(g,null,1))>32*1024*1024) bad();
  g.rev++;writeJson(file,g);
  return {...r,rev:g.rev};
}
export function load(){return expose(read());}
export function snapshot(){return fs.existsSync(file)?read():null;}
export function ingest(raw, restore=false) {
  const other=decode(raw), g=read();
  let count=0;
  for (const [id,vs] of Object.entries(other.entries)) {
    const old=g.entries[id]||[];
    if(restore && (old.length || !vs[0].value))continue;
    const joined=merge(old,vs);
    if(JSON.stringify(old)!==JSON.stringify(joined)){g.entries[id]=joined;count++;}
  }
  if(count)commit(g);
  return count;
}
const fingerprint=n=>JSON.stringify([n.ref,n.sha||'',n.page,n.rect,n.quote,n.kind,n.relation,n.topics.map(t=>t.toLowerCase()),n.summary||'',n.question||'']);
export function change(b) {
  const g=read(), {nodes,conflicts}=expose(g);
  if(g.rev!==b.rev)throw new InputError('Reading map changed. Reopen Discover.','stale');
  const n=nodes.find(x=>x.id===b.id), conflict=conflicts.find(x=>x.id===b.id);
  if(b.op==='resolve'){
    if(!conflict||!Number.isInteger(b.choice)||!Object.hasOwn(conflict.choices,b.choice))bad();
    put(g,b.id,conflict.choices[b.choice]);
  } else if(conflict) throw new InputError('Resolve the conflicting versions first.','conflict');
  else if(b.op==='save') {
    const v=anchor(b.node);
    if(b.id){
      if(!n)bad();
      const old=g.entries[b.id][0].value;
      put(g,b.id,{...old,...link(v),summary:v.summary,year:v.year,project:v.project,question:v.question,done:v.done});
    } else {
      if(v.parent && !nodes.some(x=>x.id===v.parent))bad();
      put(g,newId(),v);
    }
  } else if(b.op==='remove'&&n)put(g,b.id,null);
  else if(b.op==='batch'){
    if(!Array.isArray(b.nodes)||!b.nodes.length||b.nodes.length>250)bad();
    const known=new Set(nodes.map(fingerprint));
    for(const v of b.nodes.map(anchor)){
      if(!v.sha||v.parent||!v.model)bad();
      const k=fingerprint(v);
      if(!known.has(k)){put(g,newId(),v);known.add(k);}
    }
  } else if(b.op==='import'){
    const p=b.pack;
    if(p?.schema!=='reading-map/1'||!Array.isArray(p.links)||!p.links.length||p.links.length>200)bad();
    const signature=x=>JSON.stringify([x.ref,x.kind,x.relation,x.topics.map(t=>t.toLowerCase())]);
    const known=new Map(nodes.map(x=>[signature(x),x.id]));
    const items=p.links.map(link), ids=[];
    for(let i=0;i<items.length;i++){
      const k=signature(items[i]);
      ids[i]=known.get(k)||newId();known.set(k,ids[i]);
    }
    for(let i=0;i<items.length;i++) {
      if(g.entries[ids[i]])continue;
      const parent=p.links[i].from;
      const v=anchor({...items[i],imported:true});
      if(Number.isInteger(parent)&&parent>=0&&parent<ids.length&&ids[parent]!==ids[i])v.parent=ids[parent];
      put(g,ids[i],v);
      g.entries[ids[i]][0].at=-nodes.length-i;
    }
  } else bad();
  return commit(g);
}
