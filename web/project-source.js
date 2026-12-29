// A read-only adapter for kg-pack/1. The UI only consumes identity, search and locators.
// A provider must return an immutable revision with every set of results.
import {shaOf} from './read-store.js';
const invalid=()=>{throw Error('Invalid kg-pack/1');};
const check=b=>{if(!b)invalid();};
const text=(x,limit)=>{check(typeof x==='string'&&x.trim()&&x.length<=limit);return x;};
const key=x=>{check(typeof x==='string'&&/^[a-z][a-z0-9-]{0,95}$/.test(x));return x;};
const norm=x=>x.normalize('NFKC').toLowerCase().trim();
function source(s){
  const id=key(s.id),title=text(s.title,300),locator=s.locator==null?'':text(s.locator,250);
  // A title or a page number alone is not a file identity. Never dereference an arbitrary path.
  const hash=/^sha256:([a-f0-9]{64})$/.exec(s.ref||'')?.[1];
  const page=/^(?:p(?:age)?\.?\s*|第\s*)([1-9]\d{0,5})(?:\s*頁)?$/i.exec(locator.trim())?.[1];
  return {id,title,locator,...(hash&&page&&{link:{sha:hash,page:Number(page),name:title}})};
}
export async function openPack(file){
  check(file?.size>0&&file.size<=4194304);
  const pack=JSON.parse((await file.text()).replace(/^\uFEFF/,''));
  check(pack?.schema==='kg-pack/1'&&Array.isArray(pack.sources)&&Array.isArray(pack.concepts));
  const id=key(pack.id), version=text(pack.version,48), title=text(pack.title,160), revision=await shaOf(file);
  check(/^[a-zA-Z0-9][\w.-]{0,47}$/.test(version));
  const sources=new Map(),ids=new Set(),rows=[];
  for(const item of pack.sources){
    const s=source(item);check(!sources.has(s.id));sources.set(s.id,s);
  }
  for(const item of pack.concepts){
    const concept=key(item.id),label=text(item.label,120);
    check(!ids.has(concept)&&Array.isArray(item.claims));ids.add(concept);
    const aliases=[label,...(item.aliases||[]).map(s=>text(s,120))].map(norm);
    const used=new Set();
    for(const claim of item.claims){
      const record=key(claim.id);
      check(!used.has(record)&&Array.isArray(claim.sourceIds)&&claim.sourceIds.length<=50);
      used.add(record);
      const refs=claim.sourceIds.map(k=>{check(sources.has(k));return sources.get(k);});
      rows.push({concept,label,record,aliases,text:text(claim.text,4000),
        condition:claim.condition==null?'':text(claim.condition,1000),sources:refs});
    }
  }
  const identity={id,version,title,revision};
  return {identity,async search(question){
    const query=norm(question);
    const hits=rows.filter(r=>r.aliases.some(a=>query.includes(a))&&r.sources.length);
    return {identity,records:hits.slice(0,5).map(({aliases,...r})=>r)};
  }};
}

// Saved readings are kept separately from document chats and from the source itself.
export async function projectRecords(store,id,value){
  const db=await new Promise((ok,no)=>{
    const r=indexedDB.open('kgr-project-reading',1);
    r.onupgradeneeded=()=>{r.result.createObjectStore('sources');r.result.createObjectStore('notes');};
    r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);
  });
  try{
    return await new Promise((ok,no)=>{
      const tx=db.transaction(store,value===undefined?'readonly':'readwrite'),s=tx.objectStore(store);
      const r=value!==undefined?s.put(value,id):id===undefined?s.getAll():s.get(id);
      tx.oncomplete=()=>ok(r.result);tx.onabort=()=>no(tx.error);
    });
  }finally{db.close();}
}
