// Backlinks from a numbered crop. The page index contains strings only. Ask
// PDF.js for geometry on matching pages, never for a rendered page or glyphs.
const number = String.raw`(?:[A-Z]\.?)?\d{1,5}(?:\.\d{1,5})*(?:\([a-z]\)|[a-z])?|[IVXL]{1,8}`;
const identifier = String.raw`\(?(${number})\)?(?![a-z0-9]|\.\d)`;
const start = new RegExp(String.raw`(\bfig(?:ure)?s?\.?|\btab(?:le)?s?\.?|\beq(?:uation)?s?\.?|圖|图|表|公式|式)\s*${identifier}`,'gi');
const next = new RegExp(String.raw`\s*(,?\s*\band\b|,|、|與|和|至|[–—-]|\bto\b)\s*${identifier}`,'iy');
const endEquation = new RegExp(String.raw`\((${number})\)\s*[.,。]?\s*$`,'i');
const heading = /^\s*(?:[IVX\d]+\.?\s*)?(?:references|bibliography|參考文獻|參考資料|引用文獻)\s*$/im;
const normalize = s => s.normalize('NFKC').replace(/\bT\s+A\s+B\s+L\s+E\b/g,'TABLE');
const key = (kind,id) => kind+':'+(kind==='fig'?id.replace(/(\d)(?:\([a-z]\)|[a-z])$/i,'$1'):id).toUpperCase();

export function citations(text){
  const s=normalize(text), hits=[];
  for(const m of s.matchAll(start)){
    const kind=/^(?:fig|圖|图)/i.test(m[1])?'fig':/^(?:tab|表)/i.test(m[1])?'table':'eq';
    let id=m[2], end=m.index+m[0].length;
    hits.push({key:key(kind,id),index:m.index,end});
    // Accept lists and short, explicit ranges without expanding arbitrary numbers.
    for(let i=0;i<24;i++){
      next.lastIndex=end;
      const part=next.exec(s);
      if(!part)break;
      end=next.lastIndex;
      if(/^(?:至|[–—-]|to)$/i.test(part[1])&&+part[2]-id<=30)
        for(let v=+id+1;v<+part[2];v++)hits.push({key:key(kind,String(v)),index:m.index,end});
      id=part[2];hits.push({key:key(kind,id),index:m.index,end});
    }
  }
  return hits;
}
function equation(s){
  const m=endEquation.exec(normalize(s));
  if(!m)return;
  const left=s.slice(0,m.index).trim();
  if(!left||/[=≈≡∑∫≤≥±→∝×√∂∇]/.test(left))return key('eq',m[1]);
}
export function cropKey(caption,boxText){
  const eq=boxText?.trim().split('\n').map(equation).filter(Boolean) || [];
  if(eq.length===1&&(!caption||/[=≈≡∑∫≤≥]/.test(boxText)))return eq[0];
  const hit=citations(caption||'')[0];
  return hit?.index===0?hit.key:null;
}
const height = l => Math.max(1,l.box[3]-l.box[1]);
function adjacent(a,b){
  const dy=a.box[1]-b.box[1], h=height(a);
  return dy>.4*h && dy<1.68*h && Math.abs(height(b)-h)<.25*h &&
    Math.abs(a.box[0]-b.box[0])<2*h && a.box[2]>b.box[0] && b.box[2]>a.box[0];
}
function title(s){
  const hit=citations(s)[0];
  if(!hit||hit.index||hit.key.startsWith('eq:'))return;
  const tail=normalize(s).slice(hit.end).trim();
  if(!tail||/^[.:|–—-]/.test(tail)||/^[A-Z][A-Z ]{3}/.test(tail))return hit.key;
  if(hit.key.startsWith('table:')&&/^\s+(?:[A-Z][a-z]|[\u3400-\u9fff])/.test(normalize(s).slice(hit.end))&&
    !/[.。!?]$/.test(tail)&&!/^(?:顯示|列出|所示|呈現|說明|中的|為)/.test(tail))return hit.key;
}
function continuation(lines,i){
  return i>0&&adjacent(lines[i-1],lines[i])&&!/[.!?。:]\s*$/.test(lines[i-1].s);
}
function excerpt(lines,n,kind,id,from){
  const text=lines.map(l=>l.s.trim()).join(kind==='body'?' ':'\n');
  return {n,kind,id,from,text:text.length>1000?text.slice(0,999)+'…':text,rects:lines.map(l=>l.box)};
}
function passages(lines,n,anchor,source){
  const out=[];
  for(let i=0;i<lines.length;){
    const first=lines[i++];
    if(equation(first.s)||title(first.s)||(n===source.page&&source.caption?.startsWith(first.s.trim())&&
      citations(first.s).some(h=>h.key===anchor)))continue;
    const group=[first];
    while(i<lines.length&&adjacent(group.at(-1),lines[i])){
      const prev=group.at(-1),l=lines[i];
      // At the right margin "Eq." and "(3)" can be separate lines. A bare
      // number following a citation prefix belongs to the paragraph.
      if(equation(l.s)&&!/(?:\beq(?:uation)?s?\.?|式)\s*$/i.test(prev.s))break;
      if(title(l.s)&&!continuation(lines,i))break;
      if(l.box[0]>prev.box[0]+height(l)&&/[.!?。]\s*$/.test(prev.s))break;
      group.push(l);i++;
    }
    // A wrapped reference can be split between the prefix and the number.
    const words=group.map(l=>normalize(l.s.trim())),text=words.join(' ');
    let consumed=0;
    for(const hit of citations(text)){
      if(hit.key!==anchor||hit.index<consumed)continue;
      let a=0,pos=0;
      while(a<words.length-1&&pos+words[a].length+1<=hit.index){pos+=words[a].length+1;a++;}
      while(a>0&&hit.index-pos+words[a-1].length<380)pos-=words[--a].length+1;
      let b=a+1,length=words[a].length;
      while(b<words.length&&length+1+words[b].length<=980)length+=1+words[b++].length;
      const row=excerpt(group.slice(a,b),n,'body',anchor);
      if(row.text.length>=1000)row.text=text.slice(Math.max(pos,hit.index-380),Math.max(pos,hit.index-380)+999)+'…';
      out.push(row);consumed=pos+row.text.length;
    }
  }
  return out;
}
function table(lines,i){
  const rows=[lines[i]], h=height(lines[i]),box=lines[i].box;
  let data=false;
  for(const l of lines.slice(i+1,i+12)){
    const prev=rows.at(-1), dy=prev.box[1]-l.box[1];
    // Centered IEEE table labels can be much narrower than the numeric rows.
    // Keep rows overlapping the title column, but stop at the post-table gap.
    // Widely padded tables can have three line heights between rows. Accept
    // that gap only for aligned numeric rows or their immediately adjacent header.
    const numeric=s=>/^\s*[-+−]?\d+(?:\.\d+)?(?:\s+[-+−]?\d+(?:\.\d+)?){2,}\s*$/.test(s);
    const next=lines[i+rows.length+1];
    const aligned=numeric(l.s)&&Math.abs(l.box[0]-prev.box[0])<h*1.5;
    const header=rows.length===1&&next&&numeric(next.s)&&Math.abs(l.box[0]-next.box[0])<h&&
      Math.abs(l.box[2]-next.box[2])<3*h&&l.box[1]-next.box[1]<3.5*h;
    if(title(l.s)||equation(l.s)||dy<-.35*h||dy>(aligned||header?3.5:data?2.25:2.7)*h||height(l)>1.5*h)break;
    if(dy>.4*h&&(l.box[2]<box[0]-h||l.box[0]>box[2]+h))break;
    if(rows.length>1&&dy>.4*h&&(l.s.length>55&&!/\d/.test(l.s)||data&&/[.。]\s*$/.test(l.s)))break;
    if(/\d[\d.]*\s+[\d.]+/.test(l.s))data=true;
    rows.push(l);
  }
  return rows;
}

export async function findLinks(doc,source,covered=()=>false,alive=()=>true){
  await doc.textsReady;
  const rows=[], wanted=new Map(), found=new Map(), pages=[];
  let incomplete=doc.pages>3000, refs=false;
  function collect(text,n){
    for(const hit of citations(text))if(hit.key!==source.key&&!hit.key.startsWith('fig:')&&!wanted.has(hit.key))wanted.set(hit.key,n);
  }
  collect(source.caption||'',source.page);
  const load=async n=>{
    try{return (await (await doc.page(n)).text()).lines.filter(l=>l.s.trim());}
    catch{incomplete=true;return [];}
  };
  const pause=()=>new Promise(resolve=>setTimeout(resolve,0));
  for(const [n,raw] of doc.texts){
    if(n%40===0)await pause();
    if(!alive())return;
    if(!raw||covered(n)){incomplete=true;continue;}
    if(refs&&/^\s*(?:appendix|supplementary material|附錄)/im.test(raw))refs=false;
    if(refs)continue;
    const stop=raw.search(heading);
    if(stop>=0)refs=true;
    const text=stop<0?raw:raw.slice(0,stop);
    const hits=citations(text);
    const tables=hits.filter(h=>h.key.startsWith('table:')).map(h=>h.key);
    if(tables.length||/[)）]\s*[.,。]?\s*$/m.test(text))pages.push({n,tables,text});
    if(!hits.some(h=>h.key===source.key))continue;
    let lines=await load(n);
    if(stop>=0){const i=lines.findIndex(l=>heading.test(l.s));lines=i<0?[]:lines.slice(0,i);}
    for(const row of passages(lines,n,source.key,source)){
      rows.push(row);collect(row.text,n);
    }
  }
  // Only follow explicit table/equation references in the caption and hits.
  // Never recursively grow the selection or send the surrounding pages.
  for(const {n,tables,text} of pages){
    if(!alive())return;
    if(!wanted.size||found.size===wanted.size)break;
    if(!tables.some(k=>wanted.has(k))&&!text.split('\n').some(s=>wanted.has(equation(s))))continue;
    const lines=await load(n);
    for(let i=0;i<lines.length;i++){
      const l=lines[i];
      if(heading.test(l.s))break;
      const eq=equation(l.s),id=eq||(!continuation(lines,i)&&title(l.s));
      if(!wanted.has(id)||found.has(id))continue;
      const parts=eq?[l]:table(lines,i);
      if(eq&&/^\s*[(（]/.test(l.s)&&!/[=≈≡]/.test(l.s)){
        const prev=lines[i-1];
        if(!prev||Math.abs(prev.box[1]-l.box[1])>height(l)||prev.box[2]>l.box[0])continue;
        parts.unshift(prev);
      }
      found.set(id,excerpt(parts,n,eq?'eq':'table',id,wanted.get(id)));
    }
  }
  return {rows:[...rows,...found.values()],incomplete,missing:[...wanted.keys()].filter(k=>!found.has(k))};
}
