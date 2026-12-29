// Portable reading material. File bytes, screenshots and the OCR cache never go in preferences.
import {readRecords} from './desk-records.js';
const localKeys = ['kgr.flow.v1', 'kgr.study.v1', 'kgr.companion.v1', 'kgr.shelf.v1'];
const stores = ['items', 'files', 'ocr'];
let conn;
function db() {
  if (!conn) conn = new Promise((resolve, reject) => {
    const r = indexedDB.open('kgr-library', 1);
    r.onupgradeneeded = () => { for (const name of stores) r.result.createObjectStore(name, { keyPath: 'id' }); };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => { conn = null; reject(r.error); };
  });
  return conn;
}
export async function library(store, op = 'getAll', value) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const tx = d.transaction(store, op.startsWith('get') ? 'readonly' : 'readwrite');
    const r = tx.objectStore(store)[op](value);
    tx.oncomplete = () => resolve(r.result);
    tx.onabort = () => reject(tx.error);
  });
}
export const shaOf = async f => [...new Uint8Array(await crypto.subtle.digest('SHA-256', await f.arrayBuffer()))].map(v => v.toString(16).padStart(2,'0')).join('');
export const asData = blob => new Promise((ok,no) => {
  const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(r.error); r.readAsDataURL(blob);
});
export function dataFile(data,name) {
  const i = data.indexOf(','), type = data.slice(5,i).split(';')[0];
  return new File([Uint8Array.from(atob(data.slice(i+1)), c => c.charCodeAt(0))], name, {type});
}
const shaPattern = /^[a-f0-9]{64}$/;
const clean = (s,n) => typeof s === 'string' ? s.slice(0,n) : '';
const fail = () => { throw Error('Invalid reading record'); };
export function cleanItem(s) {
  if (!s || typeof s !== 'object') fail();
  const id = s.id || crypto.randomUUID(), page = Number(s.page || 1);
  if (!/^[a-zA-Z0-9_-]{4,100}$/.test(id) || !Number.isSafeInteger(page) || page < 1 || page>1000000) fail();
  if (s.sha && !shaPattern.test(s.sha)) fail();
  if (s.image && (typeof s.image!=='string'||s.image.length>6000000||!/^data:image\/(png|jpeg|webp);base64,[a-zA-Z0-9+/]+=*$/.test(s.image))) fail();
  const row = {id, page, sha:s.sha||'', name:clean(s.name,300), text:clean(s.text,16000), question:clean(s.question,4000),
    note:clean(s.note,12000), tag:clean(s.tag,80), done:!!s.done, at:Number.isSafeInteger(s.at)?s.at:Date.now()};
  for (const key of ['image','flow','flowIndex','time','origin','lesson','edition','frame','sourceName','linkedPage','linkedSha','ocr','confidence']) {
    const val=s[key]; if(val==null)continue;
    if(key==='image') row.image=val;
    else if (key==='flow') row.flow=!!val;
    else if (['flowIndex','time','linkedPage','confidence'].includes(key)) {if(Number.isFinite(val)&&val>=0)row[key]=val;}
    else row[key]=clean(val,key==='ocr'?50000:400);
  }
  if(s.exercise!=null){
    if(typeof s.exercise!=='string'||!/^\w[\w-]{0,40}$/.test(s.exercise)||!row.lesson||!row.sha)fail();
    row.exercise=s.exercise;
  }
  if(s.deskMark!=null){
    if(typeof s.deskMark!=='string'||!/^[a-zA-Z0-9-]{1,64}$/.test(s.deskMark)||!row.sha)fail();
    row.deskMark=s.deskMark;
  }
  if(s.rect) {
    if (!Array.isArray(s.rect)||s.rect.length!==4||!s.rect.every(x=>Number.isFinite(x)&&Math.abs(x)<1e7)||s.rect[2]<=s.rect[0]||s.rect[3]<=s.rect[1]) fail();
    row.rect=[...s.rect];
  }
  if(!row.sha&&!row.image&&!row.text&&!row.question)fail();
  return row;
}
export async function keepItem(source) {
  const row=cleanItem(source);
  await library('items','put',row); return row;
}
export async function keepBook(file) {
  if(!file.size||file.size>200*1024*1024)throw Error('1 B – 200 MB');
  const id=await shaOf(file);
  await library('files','put',{id, file, name:file.name,at:Date.now()});
  return id;
}
const deskPrefix='kgr.readingDesk.v1.';
function deskEntry(key,rows,versions={}) {
  if(!key.startsWith(deskPrefix)||key.length>2048||!Array.isArray(rows)||rows.length>50000)fail();
  const rest=key.slice(deskPrefix.length), sha=rest.slice(0,64), suffix=rest.slice(65);
  if(!shaPattern.test(sha)||(rest.length>64&&(rest[64]!=='.'||!suffix)))fail();
  if(suffix&&!shaPattern.test(suffix)){
    const layout=JSON.parse(suffix);
    if(!Array.isArray(layout)||layout.length!==5||!/^[a-f0-9]{12}$/.test(layout[0])||
      !['textbook','paper','slides','base'].includes(layout[1])||!['zh','en','both'].includes(layout[2])||
      typeof layout[3]!=='boolean'||!Array.isArray(layout[4])||!layout[4].every(p=>typeof p==='string'&&p.length<=80))fail();
    // Only an edition installed from this very archive may receive a new file timestamp.
    if(versions[sha]&&/^[a-f0-9]{12}$/.test(versions[sha])) {
      layout[0]=versions[sha];
      key=deskPrefix+sha+'.'+JSON.stringify(layout);
    }
  }
  return [key,readRecords(JSON.stringify(rows),1000000)];
}
export async function getLocal({originals=false,desk=false,quiet=new Set(),lessonVersions={}}={}) {
  const out={version:1,items:await library('items'),ocr:await library('ocr'),files:[],prefs:{}};
  for(const k of localKeys){const s=localStorage.getItem(k);if(s)out.prefs[k]=JSON.parse(s);}
  if(desk){
    out.desk={};
    for(const k of Object.keys(localStorage)){
      if(!k.startsWith(deskPrefix))continue;
      const sha=k.slice(deskPrefix.length,deskPrefix.length+64);
      if(quiet.has(sha))continue;
      const [key,rows]=deskEntry(k,JSON.parse(localStorage.getItem(k)));
      // Keep old layouts separate. Only the current revision can be remapped during restore.
      const live=lessonVersions[sha];
      out.desk[key]={rows,...(live && key.startsWith(deskPrefix+sha+'.["'+live+'"') && {revision:live})};
    }
  }
  if(originals)for(const {file,id,at,name} of await library('files'))out.files.push({id,at,name,data:await asData(file)});
  else out.omittedFiles=(await library('files','getAllKeys')).length;
  return out;
}
export async function putLocal(data,{preview=false,lessonVersions={}}={}) {
  if (data?.version!==1 || stores.some(k=>!Array.isArray(data[k])||data[k].length>50000))fail();
  let added=0,skipped=0;
  const waiting=[],prefs=[];
  for(const k of localKeys){
    if(!Object.hasOwn(data.prefs||{},k))continue;
    if(localStorage.getItem(k)!=null){skipped++;continue;}
    const json=JSON.stringify(data.prefs[k]);
    if(!data.prefs[k]||typeof data.prefs[k]!=='object'||json.length>5000000||/["](?:__proto__|prototype|constructor)["]\s*:/.test(json))fail();
    if(k==='kgr.study.v1')(await import('./study-kit.js')).readDeck({getItem:()=>json});
    if(k==='kgr.companion.v1'){
      const {readCourse,readReply}=await import('./companion-kit.js'),books=data.prefs[k];
      if(!Array.isArray(books)||new Set(books.map(b=>b.id)).size!==books.length)fail();
      for(const b of books){readCourse({...b,title:b.title?.trim()||'Untitled'});if(!Array.isArray(b.replies))fail();b.replies.forEach(readReply);}
    }
    prefs.push([k,json]);added++;
  }
  if(data.desk!==undefined){
    if(!data.desk||typeof data.desk!=='object'||Array.isArray(data.desk)||Object.keys(data.desk).length>50000)fail();
    // Reimporting a lesson changes neither its version nor its existing annotations.
    // Match its edition and layout independently of the source machine's timestamp.
    const layoutId = k => k.replace(/\.\["[a-f0-9]{12}",/,'.[');
    const existing = new Set(Object.keys(localStorage).filter(k=>k.startsWith(deskPrefix)).map(layoutId));
    const seen=new Set();
    for(const [k,entry] of Object.entries(data.desk)){
      const revision=entry?.revision;
      if(revision!=null && (typeof revision!=='string'||!/^[a-f0-9]{12}$/.test(revision)||!k.slice(deskPrefix.length+64).startsWith('.["'+revision+'"')))fail();
      const [key,rows]=deskEntry(k,entry?.rows,revision?lessonVersions:{});
      if((revision&&existing.has(layoutId(key)))||seen.has(key)||localStorage.getItem(k)!==null||localStorage.getItem(key)!==null){skipped++;continue;}
      seen.add(key);
      prefs.push([key,JSON.stringify(rows)]);added++;
    }
  }
  for(const store of stores) {
    const ids=new Set(await library(store,'getAllKeys'));
    for(const r of data[store]) {
      if(!r||typeof r.id!=='string')fail();
      if(ids.has(r.id)){skipped++;continue;}
      let row;
      if(store==='items') row=cleanItem(r);
      if(store==='files'){
        if(!shaPattern.test(r.id)||!r.data?.startsWith('data:')||!/^data:[^,]{0,160};base64,/.test(r.data)||r.data.length>285000000)fail();
        const file=dataFile(r.data,clean(r.name,300));
        if(await shaOf(file)!==r.id)fail();
        row={id:r.id,file,name:file.name,at:Number(r.at)||0};
      }
      if(store==='ocr'){
        if(!/^[a-f0-9]{64}:\d{1,7}$/.test(r.id)||typeof r.text!=='string')fail();
        if(r.words&&(!Array.isArray(r.words)||r.words.length>50000||!r.words.every(w=>typeof w.s==='string'&&w.s.length<10000&&Array.isArray(w.box)&&w.box.length===4&&w.box.every(x=>Number.isFinite(x)&&Math.abs(x)<1e7))))fail();
        row={id:r.id,words:r.words,text:clean(r.text,100000),confidence:Number(r.confidence)||0,manual:!!r.manual,original:clean(r.original,100000)};
      }
      waiting.push([store,row]);ids.add(row.id);added++;
    }
  }
  if(!preview){
    const d=await db(), changed=[];
    try {
      for(const [k,v] of prefs){if(localStorage.getItem(k)===null){localStorage.setItem(k,v);changed.push(k);}}
      await new Promise((ok,no)=>{
        const tx=d.transaction(stores,'readwrite');tx.oncomplete=ok;tx.onabort=()=>no(tx.error);
        for(const [store,row] of waiting)tx.objectStore(store).add(row);
      });
    }catch(e){for(const k of changed)localStorage.removeItem(k);throw e;}
  }
  return {added,skipped};
}
