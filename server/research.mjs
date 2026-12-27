// Local, explicitly saved references. Keep this independent of document sync
// and private review. A rectangle refers to the original file, never a cached image.
import path from 'node:path';
import { config } from './config.mjs';
import { checkSha, checkId, getDoc, cleanRect, InputError, newId, readJson, writeJson } from './store.mjs';
import * as notes from './notes.mjs';
import { research, evidenceTask } from './agent/index.mjs';

const line = (s, n) => String(s ?? '').trim().slice(0, n);
const number = n => Number.isSafeInteger(n) && n > 0 ? n : 1;
const file = () => path.join(config.dataDir, 'research.json');
const kinds = ['原文','畫線','便利貼','問答','框選','回答','圖表','比較','掃描頁','表格辨識'];
function anchor(x) {
  const a = { sha: checkSha(x.sha), name: line(x.name,260), page: number(x.page),
    kind: kinds.includes(x.kind) ? x.kind : '原文', text: line(x.text,6000), quote: line(x.quote,1500) };
  if (x.rect) a.rect = cleanRect(x.rect);
  if (x.lesson && /^[a-z0-9-]{2,61}$/.test(x.lesson)) { a.lesson = x.lesson; a.ed = line(x.ed,20); }
  for (const k of ['chat','box','turn','slip']) if (x[k]) a[k] = checkId(x[k]);
  if (!a.text && !a.rect) throw new InputError('請先選取原文或框一張圖。');
  return a;
}
export function library(b) {
  const data = readJson(file()) || { v: 1, items: [] };
  if (data.v !== 1 || !Array.isArray(data.items)) throw new InputError('讀不到收藏，已保留原檔。');
  if (!b.op) return data;
  const i = b.id ? data.items.findIndex(x => x.id === checkId(b.id)) : -1;
  if (b.id && (i < 0 || data.items[i].at !== b.at)) throw new InputError('收藏已在別處更新，請重新開啟。');
  if (b.op === 'remove' && i >= 0) data.items.splice(i,1);
  else if (b.op === 'save') {
    const x = { id: b.id || newId(), at: new Date().toISOString(), source: i < 0 ? anchor(b.source || {}) : data.items[i].source,
      title: line(b.title,160), group: line(b.group,80), tag: line(b.tag,100), note: line(b.note,4000) };
    if (!x.title) throw new InputError('請填寫標題。');
    if (i < 0) data.items.unshift(x); else data.items[i] = x;
  } else throw new InputError('不支援這個操作。');
  writeJson(file(),data); return data;
}

// Only the requested file. Never use private conversations, even those kept on disk.
export function records({ sha }) {
  const d = getDoc(checkSha(sha)), rows = [];
  if (!d) return { rows };
  for (const m of d.marks || []) rows.push({kind:'畫線',page:m.page,text:[m.text,m.note].filter(Boolean).join('\n'),quote:m.text,rect:m.rects?.[0]});
  for (const s of d.slips || []) rows.push({kind:'便利貼',page:s.page,slip:s.id,text:[s.title,...s.blocks.map(b=>b.md)].filter(Boolean).join('\n')});
  for (const c of d.chats || []) if (c.mode !== 'private') for (const t of c.turns) {
    if (t.mode !== 'normal') continue;
    rows.push({kind:'問答',page:t.quote?.page || t.page || 1,chat:c.id,turn:t.id,text:[t.question,t.quote?.text,t.answer].filter(Boolean).join('\n')});
  }
  for (const x of d.boxes || []) if (x.turns[0]?.mode === 'normal') for (const t of x.turns) {
    if (t.mode !== 'normal') continue;
    const a = t.answer || {}, r = a.read || {};
    rows.push({kind:'框選',box:x.id,turn:t.id,page:x.page,rect:x.rect,text:[t.question,r.text,...(r.latex || []),...(r.labels || []),
      ...(r.values || []).map(v => [v.name,v.value,v.unit].join(' ')),...(a.explain || []).map(v => v.text)].filter(Boolean).join('\n')});
  }
  return { rows };
}

export function ask(b, decode, signal) {
  if (b.task==='combine') {
    if (!Array.isArray(b.batches) || !b.batches.length || JSON.stringify(b.batches).length>160000) throw new InputError('分批結果超過整合上限，請縮小比較範圍。');
    return evidenceTask('combine',{question:line(b.question,2000),batches:b.batches},[],b.model,signal);
  }
  const question = line(b.question,2000), fields = Array.isArray(b.fields) ? [...new Set(b.fields.map(s=>line(s,64)).filter(Boolean))] : [];
  if (!question || fields.length > 16 || !Array.isArray(b.sources) || !b.sources.length || b.sources.length > 100) throw new InputError('請確認問題、比較欄位和來源數量。');
  let chars = 0, pictures = 0;
  const sources = b.sources.map((s,i) => {
    if (typeof s.text!=='string' || s.text.length>12000) throw new InputError('來源過長，請重新分段。');
    const text = s.text; chars += text.length;
    const item = { id:Number.isSafeInteger(b.offset) && b.offset>0 ? b.offset+i+1 : i+1, doc:number(s.doc), name:line(s.name,260), page:number(s.page), kind:line(s.kind,40), text };
    if (s.image) { item.picture = ++pictures; item.mime = decode(s.image).mime; item.data = s.image; }
    if (!text && !item.data) throw new InputError('來源沒有內容。');
    return item;
  });
  if (chars > 160000 || pictures > 6) throw new InputError('請減少來源，最多 16 萬字、6 張圖。');
  if (b.task==='table') {
    if (sources.length!==1 || pictures!==1) throw new InputError('請提供一張包含表頭與列名的圖。');
    return evidenceTask('table',{target:question},sources,b.model,signal);
  }
  if (b.task==='audit') {
    if (!Array.isArray(b.claims) || !b.claims.length || b.claims.length>16) throw new InputError('每次核對 1–16 項主張。');
    const claims=b.claims.map(({text,refs},i)=>{
      if (!text?.trim() || text.length>4000 || !Array.isArray(refs) || !refs.length || refs.some(n=>!sources.some(s=>s.id===n))) throw new InputError('主張或來源編號不正確。');
      return {id:i+1,text,refs};
    });
    return evidenceTask('audit',{claims},sources,b.model,signal);
  }
  return research({ sources, fields, question, model:b.model, signal });
}
