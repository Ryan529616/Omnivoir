// Provenance and batching for the private research view. A source keeps its
// original page number even when its text is divided over multiple requests.
import { api,toBase64 } from './api.js';
import { precise,exactAt } from './doc.js';
import { esc } from './render.js';

export function splitPage(r) {
  const rows=[];
  for (let start=0;start<r.text.length;) {
    let end=Math.min(start+11000,r.text.length);
    if (end<r.text.length) {
      const cut=r.text.lastIndexOf(' ',end-1);
      if (cut>start+9000) end=cut+1;
      if (/[\uD800-\uDBFF]/.test(r.text[end-1])) end--;
    }
    rows.push({...r,text:r.text.slice(start,end),start,end,fullLength:r.text.length});
    start=end;
  }
  return rows;
}
export function batches(rows) {
  const groups=[]; let group=[], chars=0, imgs=0, size=0;
  for(const r of rows) {
    const bytes=r.blob?.size || 0;
    if (r.text.length>12000 || bytes>5*1024*1024) throw Error('單一來源太大，請減少文字或縮小框選。');
    if(group.length && (group.length>=100 || chars+r.text.length>150000 || size+bytes>13000000 || imgs+Number(!!r.blob)>6)) {
      groups.push(group); group=[]; chars=imgs=size=0;
    }
    group.push(r); chars+=r.text.length; imgs+=Number(!!r.blob); size+=bytes;
  }
  if(group.length) groups.push(group);
  return groups;
}
const range = numbers => {
  const groups=[];
  for(const n of numbers) { const last=groups.at(-1); if (last && last[1]+1===n) last[1]=n; else groups.push([n,n]); }
  return groups.map(([a,b])=>a===b?a:a+'–'+b).join('、');
};
export function coverage(rows,inventory,done=false) {
  if(!inventory.length) return '';
  const sources=new Map();
  for(const r of rows) {
    const key=r.sha+'/'+r.page;
    if(!sources.has(key)) sources.set(key,[]);
    sources.get(key).push(r);
  }
  return inventory.map(d=>{
    const full=[],partial=[],pictures=[],missing=[];
    for(let n=1;n<=d.pages;n++){
      const l=sources.get(d.sha+'/'+n) || [];
      const text=l.filter(r=>r.fullLength && r.kind==='原文').sort((a,b)=>a.start-b.start);
      let end=0;
      for(const r of text) if(r.start<=end && r.end-r.start===r.text.length) end=Math.max(end,r.end);
      if(text.length && end===text[0].fullLength) full.push(n);
      else if(l.some(r=>r.wholeImage && r.blob)) pictures.push(n);
      else if(l.length) partial.push(n);
      else missing.push(n);
    }
    const evidence=[['完整文字',full],['整頁圖片',pictures],['僅節錄',partial],['未含',missing],['讀取失敗',d.failed || []]];
    return `<details class="rs-cover"><summary>${esc(d.name)} · ${done?'已送':'預計'}完整文字 ${full.length}／${d.pages} 頁 · 整頁圖 ${pictures.length} · 節錄 ${partial.length} · 未含 ${missing.length}</summary>${evidence.filter(([,a])=>a.length).map(([k,a])=>`<div>${k}　${range(a)}</div>`).join('')}${d.problem?`<div class="rs-alert">${esc(d.problem)}</div>`:''}</details>`;
  }).join('')+'<small>完整文字以可抽取的文字層計算，未涵蓋圖內細節。圖表請另按「讀表」核對。</small>';
}
export const sourceData = async (rows,docs=new Map())=>Promise.all(rows.map(async r=>{
  if(!docs.has(r.sha)) docs.set(r.sha,docs.size+1);
  return {kind:r.kind,name:r.name,doc:docs.get(r.sha),page:r.page,text:r.text,...(r.blob && {image:await toBase64(r.blob)})};
}));
const cites = text=> [...new Set([...text.matchAll(/\[(?:S)?(\d+)\]/g)].map(m=>+m[1]))];

export function visibleCells(cells,sources) {
  const chosen=new Map();
  for (const c of cells) {
    const r=sources[c.source-1]; if (!r) continue;
    const key=JSON.stringify([r.sha,c.field]);
    if (!chosen.has(key)) chosen.set(key,c);
  }
  return [...chosen.values()];
}

// Batch replies can disagree, so keep all candidates. The last call only
// selects existing cells. It cannot manufacture a value or change its source.
export async function analyze(job,signal,say,allowed) {
  const {sources,fields,model,question,done}=job, parts=batches(sources);
  let offset=0;
  const docs=new Map();
  for (let i=0;i<parts.length;i++) {
    const rows=parts[i];
    if(!done[i]) {
      signal.throwIfAborted();
      say(`分析第 ${i+1}／${parts.length} 批 · 已完成 ${offset}／${sources.length} 段`);
      const data=await sourceData(rows,docs);
      if(!allowed()) throw Error('匿名閱讀時不傳送研究資料。');
      done[i]=await api('research/ask',{sources:data,fields,question,offset,model},signal);
    } else for(const r of rows) if(!docs.has(r.sha)) docs.set(r.sha,docs.size+1);
    offset+=rows.length;
  }
  if(parts.length===1) return {...done[0],cells:visibleCells(done[0].cells,sources)};
  say('所有分批均已完成，正在整合並保留各批出處…');
  const candidates=[];
  const packets=done.map(d=>({summary:d.answer,cells:d.cells.map(c=>({
    ...c,index:candidates.push(c),doc:docs.get(sources[c.source-1].sha),name:sources[c.source-1].name,page:sources[c.source-1].page
  }))}));
  if (!allowed()) throw Error('匿名閱讀時不傳送研究資料。');
  let merge;
  if (JSON.stringify(packets).length<=160000) merge=await api('research/ask',{task:'combine',question,batches:packets,model},signal);
  const order=[...new Set([...(merge?.picks || []),...candidates.map((_,i)=>i+1)])];
  const cells=visibleCells(order.map(i=>candidates[i-1]).filter(Boolean),sources);
  return {model:merge?.model || done[0].model,cells,answer:merge?.summary || '分批結果較長，未自動整合。請逐批查閱。',parts:done};
}

export function answerClaims(result) {
  return result.answer.split(/\n+/).map(text=>({text:text.trim(),refs:cites(text)})).filter(x=>x.text && x.refs.length);
}
export function cellClaim(c) {
  return {text:[c.field,c.value,c.condition].filter(Boolean).join(' · ').replace(/\s+/g,' ').replace(/\[(\d+)\]/g,'（文獻 $1）'),refs:[c.source,...(c.contextSources || [])]};
}
export function judge(claims,sources,verdicts) {
  return claims.map((claim,i)=>{
    const hits=verdicts.filter(v=>v.id===i+1), v=hits.length===1?hits[0]:null;
    if (!v) return {...claim,status:'insufficient',reason:'模型未給唯一裁決。',evidence:[]};
    const evidence=v.evidence.filter(e=>claim.refs.includes(e.source) && sources[e.source-1]).map(e=>{
      const r=sources[e.source-1];
      const literal=r.kind==='原文' && precise(e.quote).length>=4 && exactAt(precise(r.text),precise(e.quote));
      const visual=!!r.blob && !!e.location.trim();
      return {...e,literal,visual};
    });
    // Missing or out-of-scope citations must not earn an affirmative verdict.
    const valid=evidence.length>0 && evidence.length===v.evidence.length && evidence.every(e=>e.literal || e.visual);
    const status=valid?v.status:'insufficient';
    return {...claim,status,evidence,reason:(!valid && v.status!=='insufficient'?'無法在指定原文或圖片定位依據，已降為不足。':'')+v.reason};
  });
}
// Claims use the original result's global reference numbers. Only referenced
// material leaves the reader. Re-number locally, then restore the original IDs.
export async function audit(claims,sources,model,signal) {
  if (!claims.length || claims.length>16) throw Error('請選擇或輸入 1–16 個主張，每行一項。');
  const ids=[...new Set(claims.flatMap(c=>c.refs))];
  if (!ids.length || ids.some(n=>!sources[n-1])) throw Error('來源編號不在本次選材內，請核對。');
  const rows=ids.map(n=>sources[n-1]);
  if(batches(rows).length!==1) throw Error('核對資料超過一批，請以 [編號] 指定必要來源或分次核對。');
  const local=n=>ids.indexOf(n)+1;
  const data=claims.map(c=>({text:c.text.replace(/\[(?:S)?(\d+)\]/g,(_,n)=>'['+local(+n)+']'),refs:c.refs.map(local)}));
  const response=await api('research/ask',{task:'audit',sources:await sourceData(rows),claims:data,model,question:'查核每項主張與所指定來源的關係。'},signal);
  const verdicts=response.verdicts.map(v=>({...v,evidence:v.evidence.map(e=>({...e,source:ids[e.source-1]}))}));
  return {model:response.model,items:judge(claims,sources,verdicts)};
}
// Offer same-document evidence for terms not present on the cited pages.
// Editing the numbered selection is local. Nothing is sent until verification.
export function supplement(claim,sources) {
  const originals=claim.refs.map(n=>sources[n-1]).filter(Boolean);
  const docs=new Set(originals.map(r=>r.sha));
  const known=originals.map(r=>r.text).join('\n').toLowerCase();
  const tokens=[...new Set(claim.text.replace(/\[\d+\]/g,'').match(/\b[A-Za-z][A-Za-z0-9-]{1,24}\b|[\u4e00-\u9fff]{2,8}/g) || [])]
    .filter(t=>!(/^(?:for|and|of|the|by|in|is|to|on|at|as|with|from|of|or|than|are)$/i.test(t))).map(t=>t.toLowerCase());
  const missing=new Set(tokens.filter(t=>!known.includes(t)));
  const pages=sources.map((r,i)=>({r,n:i+1})).filter(({r,n})=>docs.has(r.sha) && !claim.refs.includes(n) && r.kind==='原文')
    .map(({r,n})=>{const text=r.text.toLowerCase();return {n,text,hits:tokens.filter(t=>text.includes(t))};});
  const extra=[];
  // A glossary or setup page can mention every acronym in passing. Find
  // the best local context independently for each missing term.
  const scores=new Map();
  for (const term of missing) {
    let winner,score=0;
    for (const page of pages) {
      if (!page.hits.includes(term)) continue;
      let at=page.text.indexOf(term), near=0, count=0;
      while (at!==-1 && count<20) {
        const window=page.text.slice(Math.max(0,at-250),at+250);
        near=Math.max(near,page.hits.filter(t=>window.includes(t)).length);
        count++; at=page.text.indexOf(term,at+term.length);
      }
      const weight=near*5+Math.min(count,4)+page.hits.length*0.2;
      if(weight>score){winner=page;score=weight;}
    }
    if (winner) scores.set(winner.n,(scores.get(winner.n)||0)+score);
  }
  for (const [n] of [...scores].sort((a,b)=>b[1]-a[1]).slice(0,3)) extra.push(n);
  return extra;
}
export function parseClaims(input,sources) {
  return input.split(/\n+/).map(s=>s.trim()).filter(Boolean).map(text=>{
    const refs=cites(text); return {text,refs:refs.length?refs:sources.map((_,i)=>i+1)};
  });
}

// A rectangular table keeps the complete path of each column. Never shift
// values when the model returns rows of unequal width.
export function checkGrid(t) {
  const n=t.columns.length;
  if (!n || !t.rows.length || t.columns.some(c=>!c.path.length || !c.path.some(x=>x.trim()))) throw Error('沒有可定位的表頭或資料列，請重框標題、表頭和數據。');
  if (t.rows.some(r=>r.values.length!==n || r.uncertain.some(i=>i<1 || i>n)))
    throw Error('模型傳回的列寬或存疑欄位不一致，已停止排列。請縮小範圍再讀。');
  return t;
}
function extraUnit(c) {
  const unit=c.unit.trim();
  if (!unit) return '';
  const name=c.path.join(' ').replace(/[()（）↑↓]/gu,' ').split(/\s+/);
  return name.includes(unit)?'':' ('+unit+')';
}
const columnName = c=>c.path.join(' › ')+extraUnit(c);
export function gridRows(t) {
  return [['表名',t.rowHeader || '列名',...t.columns.map(columnName),'列註','存疑欄位','表註','完整性'],
    ...t.rows.map(r=>[t.caption,r.label,...r.values,r.note,r.uncertain.join(', '),t.footnotes.join(' | '),[t.complete?'模型判讀完整':'可能不完整',t.warning].join(' ')])];
}
export function gridHtml(t) {
  const cols=t.columns, h=Math.max(...cols.map(c=>c.path.length));
  const paths=cols.map(c=>[...c.path.slice(0,-1),...Array(h-c.path.length).fill(''),c.path.at(-1)]);
  let head='';
  for(let k=0;k<h;k++){
    let line=k===0?`<th rowspan="${h}">${esc(t.rowHeader || '列名')}</th>`:'';
    for(let j=0;j<cols.length;){
      const group=JSON.stringify(paths[j].slice(0,k+1));
      let end=j+1;
      while(k<h-1 && end<cols.length && JSON.stringify(paths[end].slice(0,k+1))===group) end++;
      line+=`<th colspan="${end-j}">${esc(paths[j][k])}${k===h-1 ? esc(extraUnit(cols[j])):''}</th>`;
      j=end;
    }
    head+='<tr>'+line+'</tr>';
  }
  const body=t.rows.map(r=>`<tr><th>${esc(r.label)}${r.note?`<small> ${esc(r.note)}</small>`:''}</th>${r.values.map((v,j)=>`<td class="${r.uncertain.includes(j+1)?'rs-doubt':''}" title="${esc(r.label+' · '+columnName(cols[j]))}">${esc(v)}${r.uncertain.includes(j+1)?' ⚠':''}</td>`).join('')}</tr>`).join('');
  return `<h3>${esc(t.caption)}</h3><p>${esc(t.model)} · ${t.rows.length} 列 × ${cols.length} 欄 · ${t.complete?'模型回報完整，仍須對照原圖':'可能不完整'}${t.warning?' · '+esc(t.warning):''}</p><div class="rs-scroll rs-grid"><table><thead>${head}</thead><tbody>${body}</tbody></table></div>${t.footnotes.map(x=>`<p>${esc(x)}</p>`).join('')}`;
}
