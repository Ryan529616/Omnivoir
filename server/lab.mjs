import fs from 'node:fs';
import path from 'node:path';
import {config} from './config.mjs';
import {readJson,writeJson,InputError,newId,checkSha,checkId,cleanRect} from './store.mjs';
import {catalog} from './discovery.mjs';

const file=path.join(config.dataDir,'studio.json'), radar=path.join(config.dataDir,'radar.json');
const bad=()=>{throw new InputError('Invalid research record.');};
const str=(v,n)=>typeof v==='string'&&v.length<=n?v.trim():bad();
const list=(v,max,fn)=>Array.isArray(v)&&v.length<=max?v.map(fn):bad();
const text=(v,n=300)=>str(v??'',n);
const plain=v=>String(v).replace(/[\x00-\x1f]/g,' ').trim();
const id=s=>/^[a-z0-9]{6,40}$/.test(s)||bad();
const ref=s=>!s?'':typeof s==='string'&&s.length<201&&/^(?:\d{4}\.\d{4,5}(?:v\d+)?|W\d{6,15}|10\.\d{4,9}\/[-._;()/:a-z0-9+]+)$/i.test(s)?s:bad();
const page=n=>Number.isInteger(n)&&n>0&&n<=100000?n:bad();
const one=(x,options)=>options.includes(x)?x:bad();
const row=x=>({key:str(x.key,320),title:str(x.title,500),ref:ref(x.ref),year:text(x.year,12),
  authors:text(x.authors,1800),venue:text(x.venue,320),topics:list(x.topics||[],20,t=>str(t,90)),
  vote:one(x.vote||0,[-1,0,1]),sha:x.sha?checkSha(x.sha):'',added:text(x.added,40)});
function source(x){
 const out={sha:x.sha?checkSha(x.sha):'',name:text(x.name,500),page:page(x.page),quote:text(x.quote,3000),ref:ref(x.ref),kind:text(x.kind,64)};
 // Keep local navigation identifiers only. Never save a file path, a handle or image bytes.
 if(out.sha){
   if(x.rect)out.rect=cleanRect(x.rect);
   if(x.lesson){
     if(typeof x.lesson!=='string'||!/^[a-z0-9-]{2,61}$/.test(x.lesson))bad();
     out.lesson=x.lesson;out.ed=one(x.ed,['textbook','paper','slides','base']);
   }
   for(const k of ['chat','turn','box','slip'])if(x[k])out[k]=checkId(x[k]);
 }
 return out;
}
const cell=x=>({field:str(x.field,70),value:text(x.value,2000),condition:text(x.condition,2000),source:x.source?source(x.source):null,checked:!!x.checked});
const clean={
  papers:row,
  watches:x=>({query:str(x.query,150)||bad(),frequency:one(x.frequency,['manual','daily','weekly']),
    providers:list(x.providers,3,p=>one(p,['arXiv','Crossref','OpenAlex'])),question:text(x.question,500),project:text(x.project,80)}),
  tables:x=>({title:str(x.title,180)||bad(),fields:list(x.fields,16,f=>str(f,64)||bad()),project:text(x.project,80),
    entries:list(x.entries,300,r=>({title:str(r.title,500),key:str(r.key,320),ref:ref(r.ref),sha:r.sha?checkSha(r.sha):'',cells:list(r.cells,16,cell)}))}),
  hypotheses:x=>({title:str(x.title,500)||bad(),test:text(x.test,1800),project:text(x.project,80),status:one(x.status,['open','tested','rejected']),
    evidence:list(x.evidence,150,e=>({side:one(e.side,['for','against','context']),note:text(e.note,1600),source:source(e.source)}))}),
  lessons:x=>({topic:str(x.topic,120)||bad(),stage:one(x.stage,[0,1,2,3,4]),note:text(x.note,1800)}),
  bundles:x=>({title:str(x.title,120)||bad(),version:str(x.version,48),parent:text(x.parent,180),license:text(x.license,100),
    links:list(x.links,200,n=>({ref:ref(n.ref),kind:text(n.kind,24),relation:text(n.relation,24),topics:list(n.topics,8,t=>str(t,64)),
      ...(Number.isInteger(n.from)&&n.from>=0&&n.from<200?{from:n.from}:{})}))})
};
const limits={papers:25000,watches:32,hypotheses:300,tables:100,lessons:6000,bundles:200};
function state(){
 const data=readJson(file);
 if(!data&&!fs.existsSync(file))return {v:1,rev:0,...Object.fromEntries(Object.keys(clean).map(k=>[k,[]]))};
 if(data?.v!==1||!Number.isSafeInteger(data.rev)||Object.keys(clean).some(k=>!Array.isArray(data[k])))bad();
 return data;
}
function cache(){
 const c=readJson(radar);
 if(!c&&!fs.existsSync(radar))return {v:1,feeds:{}};
 if(c?.v!==1||!c.feeds||typeof c.feeds!=='object'||Array.isArray(c.feeds))bad();
 return c;
}
export const read=()=>({...state(),feeds:cache().feeds});
export function change(b) {
 const s=state();
 if(s.rev!==b.rev)throw new InputError('Reopen the workspace to load the latest changes.','stale');
 const kind=b.collection;
 if(!Object.hasOwn(clean,kind))bad();
 const rows=s[kind], i=rows.findIndex(x=>x.id===b.id);
 if(b.op==='remove'){
   if(i<0)bad();rows.splice(i,1);
 } else if(b.op==='put'){
   if(b.id&&i<0)bad();
   const item=clean[kind](b.item);
   if(kind==='watches'&&!item.providers.length)bad();
   const target=i>=0?i:kind==='lessons'?rows.findIndex(x=>x.topic.toLowerCase()===item.topic.toLowerCase()):kind==='papers'?rows.findIndex(x=>x.key===item.key):-1;
   const id=target>=0?rows[target].id:newId();
   const replacement={...item,id,at:new Date(Math.max(Date.now(),(Date.parse(rows[target]?.at)||0)+1)).toISOString()};
   if(target<0)rows.unshift(replacement);else rows[target]=replacement;
 } else if(b.op==='import' && kind==='papers'){
   const known=new Set(rows.map(x=>x.key));
   const batch=list(b.items,2000,row);
   for(const p of batch)if(p.title&&p.key&&!known.has(p.key)){rows.push({...p,id:newId(),at:new Date().toISOString()});known.add(p.key);}
 } else bad();
 if(rows.length>limits[kind] || Buffer.byteLength(JSON.stringify(s))>40*1024*1024)bad();
 s.rev++;writeJson(file,s);
 if(kind==='watches'&&b.id){
   const c=cache();delete c.feeds[b.id];writeJson(radar,c);
 }
 return read();
}
export const baseId=s=>s.toLowerCase().replace(/^10\.48550\/arxiv\./,'').replace(/^(\d{4}\.\d{4,5})v\d+$/,'$1');
const version=s=>Number(/^(?:10\.48550\/arxiv\.)?\d{4}\.\d{4,5}v(\d+)$/i.exec(s)?.[1]||0);
export function digest(old,results,at) {
 // Compare against a previous poll, never against an alias seen in this poll.
 const baseline=new Map((old?.items||[]).map(x=>[baseId(x.ref),x]));
 const map=new Map(baseline);
 for(const [provider,papers] of results)for(const p of papers){
   const key=baseId(p.ref),last=map.get(key),upgrade=last&&version(p.ref)>version(last.ref);
   const prior=baseline.get(key), priorVersion=prior?version(prior.ref):0;
   const revision=priorVersion>0&&version(p.ref)>priorVersion;
   const fresh=last&&!upgrade?{...last}:{ref:p.ref,title:plain(p.title).slice(0,300),year:p.year,topics:p.topics||[],
     first:prior?.first||at,at:revision?at:prior?.at||at,previous:revision?prior.ref:''};
   fresh.origins=[...new Set([...(last?.origins||[]),provider])];
   map.set(key,fresh);
 }
 return [...map.values()].sort((a,b)=>b.at-a.at).slice(0,180);
}
const pending=new Set();
export async function refresh(watchId,fetcher=catalog){
 if(typeof watchId!=='string'||!id(watchId))bad();
 const w=state().watches.find(x=>x.id===watchId);if(!w)bad();
 if(pending.has(w.id))throw new InputError('Already checking this topic.','busy');
 pending.add(w.id);
 try{
   const found=[],failed=[];
   for(const provider of w.providers){
     if(state().watches.find(x=>x.id===w.id)?.at!==w.at)return read();
     try{const {papers}=await fetcher({query:w.query,source:provider});found.push([provider,papers]);}
     catch{failed.push(provider);}
   }
   if(state().watches.find(x=>x.id===w.id)?.at!==w.at)return read();
   const c=cache(),now=Date.now(),old=c.feeds[w.id];
   c.feeds[w.id]={checked:now,lastGood:found.length?now:old?.lastGood||0,failed,items:digest(old,found,now)};
   writeJson(radar,c);return read();
 }finally { pending.delete(w.id); }
}
let active=false;
export async function due(now=Date.now(),fetcher=catalog){
 if(active || !fs.existsSync(file))return;
 const c=cache(),w=state().watches.find(x=>x.frequency!=='manual' && now-(c.feeds[x.id]?.checked||0)>=(x.frequency==='weekly'?7:1)*86400000);
 if(w){active=true;try{await refresh(w.id,fetcher);}finally{active=false;}}
}
export function begin(){
 const run=()=>due().catch(()=>console.warn('Research watch paused. Check the workspace.'));
 setTimeout(run,15000).unref();setInterval(run,60000).unref();
}
// No general network proxy. Only an explicit public raw JSON file, no credentials or redirects.
export async function fetchPack({url}){
 if(process.env.KGR_TEST==='1'||typeof url!=='string'||!/^https:\/\/raw\.githubusercontent\.com\/[\w.-]+\/[\w.-]+\/[\w./-]+\.json$/.test(url)||url.includes('..')||url.length>500)bad();
 const r=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(14000)});
 if(!r.ok||!r.body)bad();
 const chunks=[];let total=0;
 for await(const part of r.body){if((total+=part.length)>512*1024)bad();chunks.push(part);}
 try{return {bundle:JSON.parse(Buffer.concat(chunks))};}catch{bad();}
}
