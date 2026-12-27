// Research is opt-in. Resolve existing handles or explicitly picked files and
// read one document at a time. No permanent text cache, paths sent to models,
// or silent substitution when a file at the same location has changed.
import { api } from './api.js';
import * as files from './recent.js';
import { openFile } from './doc.js';
import { openLesson } from './lessonui.js';
import { host } from './host.js';

export const allKinds='全部',originalKind='原文';
export const identity = d => ({ sha:d.sha256, name:d.name, ...(d.kind === 'lesson' && {lesson:d.id, ed:d.set.kind}) });
export const norm = s => String(s || '').normalize('NFKC').toLowerCase().replace(/\s+/gu,' ').trim();
const simple = x => ({sha:x.sha, name:x.title || x.name, pages:x.pages, path:x.path, handle:x.handle, ...x.lesson && {lesson:x.lesson.id,ed:x.lesson.kind}});

export function documents(o) {
  const manual = new Map(), remembered = new Map();
  let groups = [], recent = [];
  function fromShelf(x) {
    if (x.kind !== 'lesson') return simple(x);
    const lesson = x.sha.slice(7);
    return {sha:x.sha, lesson, name:x.title || x.name, ed:o.edition(lesson)};
  }
  function track(x) {
    const old = remembered.get(x.sha);
    const item = { ...old, ...x, path:x.path || old?.path, handle:x.handle || old?.handle, file:manual.get(x.sha)?.file };
    remembered.set(x.sha,item); return item;
  }
  async function load() {
    const [data,l] = await Promise.all([api('shelves',{}),files.recent()]);
    groups = data.list; recent = l.filter(x=>!x.quiet).map(simple);
    for (const x of recent) track(x);
    for (const s of groups) for (const x of s.items) track(fromShelf(x));
    return groups;
  }
  function list(scope) {
    const l = [], d = o.doc(), seen = new Set();
    const add = x => { const k = x.lesson ? 'lesson '+x.lesson : x.sha; if (seen.has(k)) return; seen.add(k); l.push(track(x)); };
    const below = id => { for (const s of groups.filter(s=>s.up === id)) { s.items.map(fromShelf).forEach(add); below(s.id); } };
    if (!scope && d) add({...identity(d),path:d.path,handle:d.handle});
    if (!scope) { [...manual.values(),...recent].forEach(add); for (const s of groups) s.items.map(fromShelf).forEach(add); }
    else { groups.find(s=>s.id===scope)?.items.map(fromShelf).forEach(add); below(scope); }
    return l;
  }
  async function attach(file) {
    const d = await openFile(file,o.limits(),{quiet:true});
    try { const item = {...identity(d),file}; manual.set(item.sha,item); track(item); return item; }
    finally { d.close(); }
  }
  async function resolve(x) {
    const k = remembered.get(x.sha), stored = await files.find(x.sha);
    const file = manual.get(x.sha)?.file, path = k?.path || stored?.path;
    if (file) return {file};
    const handle = host && path ? (await host.peek(path))?.handle : k?.handle || stored?.handle;
    if (!handle || (!host && await files.allowed({handle}) !== 'granted')) throw Error('找不到檔案或未獲讀取權限，請重新加入。');
    return {file:await handle.getFile(),handle,path};
  }
  async function withDoc(x,fn) {
    const current = o.doc();
    if (current && (x.sha===current.sha256 || (x.lesson===current.id && x.lesson && x.ed===current.set.kind))) return fn(current);
    const d = x.lesson ? await openLesson(x.lesson,o.lessonSet(x.ed)) : await openFile((await resolve(x)).file,o.limits(),{quiet:true});
    try {
      if (x.sha !== d.sha256 && x.sha !== 'lesson '+d.id) throw Error('檔案內容已變更，請重新加入。');
      return await fn(d);
    } finally { d.close(); }
  }
  const abort = signal => { if (signal.aborted) throw new DOMException('已停止','AbortError'); };
  async function read(x,signal,visit,type='全部',inventory=null,images=false) {
    let count=0, blank=0, failed=0, problem='', a=x.lesson?null:{sha:x.sha,name:x.name};
    const track=inventory && {sha:x.sha,name:x.name,pages:x.pages || 0,failed:[]};
    if(track) inventory.push(track);
    // Previously saved questions and annotations still work if the PDF moved.
    if (!a || type==='原文' || type==='全部') try {
      await withDoc(x,async d=>{
        a=identity(d);
        if(track) Object.assign(track,a,{pages:d.pages});
        if (type!=='原文' && type!=='全部') return;
        for (let n=1;n<=d.pages;n++) {
          abort(signal);
          let text=d.texts?.get(n);
          if (text===undefined || (inventory && !text)) {
            try {
              const t=await (await d.page(n)).text();
              text=t.has?t.items.map(i=>i.s+(i.eol?'\n':'')).join(''):'';
            } catch { if (!images) { track?.failed.push(n); failed++; continue; } text=''; }
          }
          if (text.trim()) visit({...a,page:n,text,kind:'原文'});
          else {
            blank++;
            if (images) try {
              const {blob}=await (await d.page(n)).picture();
              if(!blob || blob.size>5*1024*1024) throw Error('圖片過大');
              abort(signal); visit({...a,page:n,kind:'掃描頁',text:'',blob,wholeImage:true});
            } catch { abort(signal); track?.failed.push(n); failed++; }
          }
          count++;
          if (n%25===0) await new Promise(ok=>setTimeout(ok));
        }
      });
    } catch(e) { if (signal.aborted) throw e; problem=e.message; if(track) track.problem=problem; if(!a) throw e; }
    abort(signal);
    if (type!=='原文') {
      const {rows}=await api('research/records',{sha:a.sha},signal);
      for (const r of rows) visit({...a,...r});
    }
    if (failed) problem=failed+' 頁讀取失敗';
    return {count,blank,problem};
  }
  return {load,list,attach,resolve,read,withDoc,remember:track};
}

// A search hit is a source the reader can inspect before sending. Comparison
// automatically chooses passages across fields, giving each document a budget.
const terms = {
  '製程':'technology process cmos nm fabrication', '頻率':'frequency mhz ghz clock',
  '面積':'area mm2 die size', '精度':'precision bit int8 fp16 quantization',
  '功耗':'power mw consumption', '吞吐量':'throughput tops gops fps gb/s',
  '能效':'efficiency tops/w pj/ energy', '記憶體':'memory sram dram cache',
  '驗證方式':'silicon measured fabricated simulation layout prototype',
  '限制':'limitation overhead tradeoff drawback',
};
// Field names are often Chinese and the papers English. Match the concepts
// inside custom headings too. Prefer measured results over a list of references.
const concepts = [
  [/硬體|平台|設備|晶片|hardware|platform/i,'gpu cpu nvidia tpu fpga asic silicon hardware platform processor'],
  [/工作負載|模型|資料集|批次|workload|batch|dataset/i,'model dataset batch workload benchmark context imagenet token'],
  [/基準|對照|baseline/i,'baseline compared versus relative dense reference over'],
  [/效益|效能|加速|吞吐|延遲|性能|速度|speedup|latency|performance/i,'speedup throughput latency faster runtime reduction reduces improvement ttft decoding'],
  [/品質|代價|精度|準確|準確率|accuracy|quality/i,'accuracy quality perplexity fid loss degradation error agreement'],
  [/方法|技術|演算法|架構|method|architecture/i,'propose introduce approach method algorithm architecture'],
  [/面積|area/i,'area mm2 die fabrication synthesized'],
  [/記憶|頻寬|memory|bandwidth/i,'memory bandwidth storage sram dram cache traffic transfer'],
  [/功耗|能耗|功率|power|energy/i,'power energy watt joule mw tdp'],
  [/條件|設定|驗證|實驗|evaluation|setup/i,'setup evaluation experimental measured configuration implementation'],
];
const keywords = f => [...new Set([norm(f),...(terms[f] || '').split(' '),
  ...(f.toLowerCase().match(/[a-z][a-z0-9/-]+/g) || []),
  ...concepts.filter(([pattern])=>pattern.test(f)).flatMap(([,words])=>words.split(' '))].filter(Boolean))];
function evidenceScore(s) {
  const numbers = (s.match(/\d(?:\.\d+)?\s*(?:%|×|ms\b|nm\b|mhz\b|ghz\b|tops\b|mm2\b)/g) || []).length;
  const results = /\b(?:table|figure|fig\.)\s*[\divx]/.test(s) && numbers>0;
  const platform = /\b(?:nvidia|amd|intel|xilinx|tsmc|samsung|[ahbl]\d{2,3}\w*)\b/.test(s);
  const refs = (s.match(/\b(?:doi:|arxiv:|proceedings of|https?:\/\/)/g) || []).length;
  return Math.min(numbers,6)*0.45 + Number(results)*2 + Number(platform)*1.5 - (refs>=5 ? 8 : 0);
}
export function passage(r,q,fields) {
  const text = r.text.replace(/\s+/gu,' ').trim(), low = norm(text);
  if (!fields) {
    const i = low.indexOf(norm(q)); if (i<0) return null;
    const offset = Math.max(0,i-190), quote = text.slice(offset,Math.min(text.length,i+q.length+340));
    return {...r,text:quote,quote:r.kind==='原文'?quote:r.quote};
  }
  if (r.kind!=='原文') return null;
  const weights = fields.map(keywords);
  // Windows overlap, so figures and their captions can appear in one passage.
  let best;
  for (let start=0;start<text.length;start+=2200) {
    const part = low.slice(start,start+3000);
    const scores = weights.map(ws=>ws.reduce((s,w)=>s+(part.includes(w)?1:0),0));
    const score = scores.reduce((s,n)=>s+Math.min(3,n),0)+evidenceScore(part)+(r.page===1 && start===0?5:0);
    if (!best || score>best.score) best = {...r,score,scores,text:text.slice(start,start+3000)};
  }
  return best;
}
export function selectPassages(rows,limit) {
  const chosen = new Set(), sorted = [...rows].sort((a,b)=>b.score-a.score);
  const abstract=rows.find(r=>r.page===1);
  if (abstract && limit>0) chosen.add(abstract);
  for (let i=0;i<(sorted[0]?.scores.length || 0) && chosen.size<limit;i++) {
    const best = sorted.reduce((a,x)=>x.scores[i]>(a?.scores[i] || 0)?x:a,null);
    if (best) chosen.add(best);
  }
  for (const x of sorted) { if (chosen.size>=limit) break; chosen.add(x); }
  return [...chosen].sort((a,b)=>a.page-b.page);
}
const safeCell = v => { let s=String(v ?? ''); if (/^[\s]*[=+@\-\t\r]/.test(s)) s="'"+s; return '"'+s.replaceAll('"','""')+'"'; };
export const csv = rows => '\uFEFF'+rows.map(r=>r.map(safeCell).join(',')).join('\r\n');
