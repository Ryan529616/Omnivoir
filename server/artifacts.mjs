// Local, revision-checked snapshots. A model response may stage a proposal.
// Only a separate decision from the Reader can advance the accepted version.
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { config } from './config.mjs';
import { InputError, readJson, writeJson } from './store.mjs';
import { list as shelves } from './shelves.mjs';

const root = () => path.join(config.dataDir,'artifacts');
const idPattern = /^[a-f0-9]{32}$/;
const DRAFTS = 5; // earlier drafts that nobody accepted and that can still be brought back
const uid = () => randomUUID().replaceAll('-','');
const now = () => new Date().toISOString();
const same = (a,b) => JSON.stringify(a)===JSON.stringify(b);
function fail(message) { throw new InputError(message); }
function text(s, limit, required = false) {
  if (typeof s !== 'string' || s.length > limit || (required && !s.trim())) fail('成品內容空白、過長或格式不正確。');
  return s;
}
function source(s) {
  const html = text(s?.html, 60000, true), css = text(s.css, 40000), js = text(s.js, 30000);
  if (/<\/?(html|head|body|base|meta|link|style|script|iframe|object|embed|frame|form)\b/i.test(html) ||
      /\s(?:on\w+|srcdoc|action|formaction)\s*=/i.test(html) || /<\/style\b/i.test(css) || /<\/script\b/i.test(js))
    fail('HTML 請只放頁面內容。樣式和互動程式請分別填入 CSS、JavaScript。');
  return {html,css,js};
}
function location(id) {
  if (typeof id!=='string' || !idPattern.test(id)) fail('找不到這件成品。');
  return path.join(root(),id+'.json');
}
export function get(id) {
  const record=readJson(location(id));
  if (!record || record.id!==id || record.format!==1) fail('這件成品無法開啟。');
  return record;
}
function latest(b) {
  const d=get(b.id);
  if (b.revision!==d.revision) throw new InputError('另一個視窗已更新成品，請重新載入再試。','stale');
  return d;
}
function save(d) {
  d.revision++; d.at=now();
  writeJson(location(d.id),d);
  return d;
}
/** A record that comes from a backup or another computer is held to what this module writes itself. */
export function valid(d,id) {
  try {
    if (!idPattern.test(id) || d?.id!==id || d.format!==1 || !Number.isSafeInteger(d.revision) ||
        !Array.isArray(d.versions) || !Array.isArray(d.turns) || !Array.isArray(d.drafts || [])) return false;
    text(d.title,100,true); text(d.at,40,true); text(d.workspace,60);
    if (!d.versions.every((v,i)=>v?.n===i+1) || !d.turns.every(t=>typeof t?.question==='string' && typeof t.reply==='string')) return false;
    const staged=[...(d.drafts || []),...(d.pending?[d.pending]:[])];
    if (!staged.every(p=>idPattern.test(p?.id) && typeof p.summary==='string' && typeof p.at==='string')) return false;
    for (const v of [...d.versions,...staged]) source(v.source);
    return true;
  } catch (e) { if (e instanceof InputError) return false; throw e; }
}
export function list() {
  const items=[];
  if (fs.existsSync(root())) for(const file of fs.readdirSync(root())) {
    if(!/^[a-f0-9]{32}\.json$/.test(file)) continue;
    try {
      const {id,title,workspace,at,versions,pending}=get(file.slice(0,-5));
      items.push({id,title,workspace,at,version:versions.length,pending:!!pending});
    } catch (e) { if (!(e instanceof InputError)) throw e; }
  }
  return { items:items.sort((a,b)=>b.at.localeCompare(a.at)), workspaces:shelves().map(({id,name})=>({id,name})) };
}
export function create(b) {
  const title=text(b.title,100,true).trim(), workspace=b.workspace || '';
  if(workspace && !shelves().some(s=>s.id===workspace)) fail('工作區已變更，請重新選擇。');
  const versions=b.source ? [{n:1,at:now(),summary:title,source:source(b.source)}] : [];
  if (b.example) {
    // The example is kept once. A copy nobody has changed yet is taken up again, in the workspace that asks for it.
    const copies=list().items.filter(x=>x.title===title && x.version===1 && !x.pending).map(x=>get(x.id))
      .filter(d=>!d.turns.length && !d.drafts?.length && same(d.versions[0].source,versions[0]?.source));
    const d=copies.find(x=>x.workspace===workspace) || copies[0];
    if (d) return !workspace || d.workspace===workspace ? d : save({...d,workspace});
  }
  return save({format:1,id:uid(),revision:0,title,workspace,versions,pending:null,turns:[]});
}
export function remove(b) {
  const {id,title}=latest(b);
  fs.rmSync(location(id));
  return {id,title};
}
// A draft that makes room for the next one, or is discarded, is put aside instead of being lost.
// One that only repeats an accepted version is still there as that version.
function putAside(d,decision) {
  const p=d.pending, others=(d.drafts || []).filter(x=>!same(x.source,p.source));
  for (const t of d.turns) if(t.proposal===p.id)t.decision=decision;
  d.drafts=d.versions.some(v=>same(v.source,p.source)) ? others : [...others,p].slice(-DRAFTS);
  d.pending=null;
}
function proposal(d,s,summary) {
  const code=source(s);
  if(same(code,d.versions.at(-1)?.source)) fail('內容與目前版本相同。');
  if(d.pending) {
    if (same(code,d.pending.source)) fail('內容與預覽中的提案相同。');
    putAside(d,'replaced');
  }
  d.pending={id:uid(),at:now(),base:d.versions.length,summary:summary.slice(0,400),source:code};
}
export function change(b) {
  const d=latest(b);
  if (b.op==='edit') proposal(d,b.source,text(b.summary,200,true));
  else if (b.op==='restore') {
    const v=Number.isInteger(b.n) && d.versions[b.n-1];
    if (!v || d.pending) fail('請先處理現有提案，再選擇舊版。');
    proposal(d,v.source,'↶ v'+v.n);
  } else if (b.op==='accept' || b.op==='discard') {
    const p=d.pending;
    if (!p || b.proposal!==p.id || p.base!==d.versions.length) fail('提案已變更，請重新載入。');
    if (b.op==='accept') {
      d.versions.push({n:p.base+1,at:now(),summary:p.summary,source:p.source});
      for(const t of d.turns) if(t.proposal===p.id)t.decision=b.op;
      d.pending=null;
    } else putAside(d,b.op);
  } else if (b.op==='redraft') {
    const p=d.drafts?.find(x=>x.id===b.draft);
    if (!p) fail('找不到這份草稿，請重新載入。');
    if (same(p.source,d.versions.at(-1)?.source)) fail('內容與目前版本相同。');
    d.drafts=d.drafts.filter(x=>x!==p);
    if (d.pending) putAside(d,'replaced');
    for(const t of d.turns) if(t.proposal===p.id)delete t.decision;
    d.pending={...p,base:d.versions.length};
  } else if (b.op==='rename') d.title=text(b.title,100,true).trim();
  else fail('不支援的成品操作。');
  return save(d);
}
function selection(s) {
  if (!s) return null;
  const result={};
  for(const [key,n] of Object.entries({tag:36,path:450,text:240,style:560,state:220,bounds:80}))
    result[key]=text(s[key],n);
  return result;
}
// Image bytes belong to a single model call. Neither the record nor the
// follow-up history stores screenshots or re-sends them.
function previewImage(shot,viewport,decode) {
  if(!shot)return null;
  const {kind,via,rect,scroll,data}=shot;
  const size=/^(\d+) × (\d+)$/.exec(viewport);
  if(!size || !['screen','region'].includes(kind) || !['webview','snapshot'].includes(via) ||
    !Array.isArray(rect) || rect.length!==4 || !rect.every(Number.isSafeInteger) ||
    !Array.isArray(scroll) || scroll.length!==2 || !scroll.every(Number.isSafeInteger))fail('預覽位置不正確，請重新擷取。');
  const [x,y,w,h]=rect;
  if(x<0||y<0||w<1||h<1||x+w>Number(size[1])||y+h>Number(size[2]))fail('框選超出成品。');
  const {buf,mime}=decode(data);
  if(mime!=='image/png'||buf.length<33||buf.toString('ascii',12,16)!=='IHDR')fail('成品畫面必須是 PNG。');
  const pixels=[buf.readUInt32BE(16),buf.readUInt32BE(20)];
  if(pixels.some(n=>!n||n>2048)||Math.abs(w*pixels[1]-h*pixels[0])>2*(w+h))fail('畫面尺寸與框選不符。');
  return {meta:{kind,via,rect,scroll,pixels},image:{mime,data:buf.toString('base64')}};
}
export async function ask(b,run,signal,decodeImage) {
  const d=latest(b), question=text(b.question,5000,true).trim(), edit=b.mode==='edit';
  if(!edit && b.mode!=='discuss') fail('請選擇討論或修改。');
  const styleOnly=b.styleOnly===true,base=d.pending?.source||d.versions.at(-1)?.source||null;
  if(styleOnly&&(!edit||!base))fail('需要有預覽內容才能只改樣式。');
  const selected=selection(b.selected), size=text(b.viewport,60);
  const shot=previewImage(b.shot,size,decodeImage);
  if(shot && (!d.pending && !d.versions.length || (shot.meta.kind==='region' && selected))) fail('請重新選取成品畫面。');
  const payload={question,viewport:size,selected,source:base,...(styleOnly&&{styleOnly:true}),
    ...(shot && {visual:shot.meta}),
    version:d.versions.length,previewingDraft:!!d.pending,
    history:d.turns.slice(-6).map(t=>({question:t.question.slice(0,1200),reply:t.reply.slice(0,1600),target:t.selected?.path,decision:t.decision}))};
  const result=await run({payload,edit,model:text(b.model,80,true),signal,image:shot?.image});
  signal.throwIfAborted();
  // Re-read after the asynchronous call. Never replace a newer draft or decision.
  const current=latest(b), reply=text(result.reply,12000,true).trim();
  // Enforce this on the saved proposal as well as in the model schema.
  if (edit) proposal(current,styleOnly?{...base,css:result.css}:result,reply);
  current.turns.push({at:now(),question,reply,mode:b.mode,selected,viewport:size,model:b.model,
    ...(styleOnly&&{styleOnly:true}),
    ...(shot && {visual:shot.meta}),
    version:d.versions.length,...(edit && {proposal:current.pending.id})});
  return save(current);
}
