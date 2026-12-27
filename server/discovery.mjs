// Public catalogue access is explicit. User notes and document text stay out of requests.
import { InputError } from './store.mjs';
export { load, change } from './graph-store.mjs';
const doi = /^10\.\d{4,9}\/[-._;()/:a-z0-9+]+$/i;
const archive = /^\d{4}\.\d{4,5}(?:v[1-9]\d{0,3})?$/;
const bad = () => { throw new InputError('Invalid request.'); };
const field=(s,max)=>typeof s==='string' && s.length<=max ? s.trim() : bad();
async function receive(url, max, accept, timeout) {
  if (process.env.KGR_TEST === '1') throw new InputError('Offline test.');
  const res = await fetch(url, { headers: { Accept: accept }, redirect: 'error', signal: AbortSignal.timeout(timeout) });
  if (!res.ok || !res.body || Number(res.headers.get('content-length')) > max) { await res.body?.cancel(); bad(); }
  const chunks = [];
  let length = 0;
  for await (const chunk of res.body) {
    if ((length += chunk.length) > max) bad();
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
// Only the explicitly edited search string leaves the device. No filename, notes or graph.
export async function search({ query }) {
  const q = field(query, 150);
  if (!q) bad();
  const url = new URL('https://api.crossref.org/works');
  url.search = new URLSearchParams({ 'query.bibliographic': q, rows: 16, select: 'DOI,title,published,subject' });
  try {
    const { message } = JSON.parse(await receive(url, 1024 * 1024, 'application/json', 15000));
    return { papers: message.items.filter(z => typeof z.title?.[0] === 'string' && typeof z.DOI === 'string' && z.DOI.length <= 200 && doi.test(z.DOI))
      .map(z => ({ ref: z.DOI, title: z.title[0].slice(0, 300), topics: (Array.isArray(z.subject) ? z.subject : []).filter(x => typeof x === 'string').slice(0, 6).map(x => x.slice(0, 64)), year: +z.published?.['date-parts']?.[0]?.[0] || '' })) };
  } catch { throw new InputError('Crossref unavailable.', 'network'); }
}
export async function pdf(ref) {
  if (typeof ref !== 'string' || !archive.test(ref)) bad();
  try {
    const buf = await receive('https://arxiv.org/pdf/' + ref, 48 * 1024 * 1024, 'application/pdf', 45000);
    if (!buf.subarray(0, 8).toString().startsWith('%PDF-')) bad();
    return buf;
  } catch { throw new InputError('Cannot open the arXiv PDF.', 'network'); }
}
const asDoi = u => {
  const s=String(u||'').replace(/^https?:\/\/(?:dx\.)?doi\.org\//i,'');
  return s.length<=200 && doi.test(s)?s:'';
};
const alexId=u=>/^W\d{6,15}$/i.test(u?.split('/').at(-1))?u.split('/').at(-1):'';
export function alexPapers(rows) {
  return rows.flatMap(z=>{
    const oa=alexId(z.id);
    const arx=String(z.doi||'').match(/10\.48550\/arxiv\.(\d{4}\.\d{4,5}(?:v\d+)?)/i)?.[1];
    const ref=arx||asDoi(z.doi)||oa;
    if(!ref || typeof z.title!=='string')return [];
    const topics=(z.topics||[]).map(t=>t.display_name).filter(Boolean).slice(0,5).map(x=>x.slice(0,64));
    return [{ref,oa,title:z.title.trim().slice(0,300),topics,year:+z.publication_year||'',cited:+z.cited_by_count||0}];
  });
}
async function alex(query,seed){
  const url=new URL('https://api.openalex.org/works');
  url.search=new URLSearchParams({...(seed?{filter:'cites:'+seed}:{search:query}),per_page:20,select:'id,doi,title,publication_year,topics,cited_by_count'});
  return alexPapers(JSON.parse(await receive(url,3*1024*1024,'application/json',14000)).results);
}
const cleanXml=s=>s.replace(/<[^>]+>/g,' ').replace(/&(amp|apos|quot|lt|gt);/g,(_,x)=>({amp:'&',apos:"'",quot:'"',lt:'<',gt:'>'})[x]).replace(/\s+/g,' ').trim();
export function arxivPapers(xml) {
  if(!/<feed\b/.test(xml))bad();
  return [...xml.matchAll(/<entry\b[^>]*>([\s\S]*?)<\/entry>/g)].flatMap(([,entry])=>{
    const value=k=>cleanXml(new RegExp('<'+k+'\\b[^>]*>([\\s\\S]*?)</'+k+'>').exec(entry)?.[1]||'');
    const ref=value('id').split('/abs/')[1], title=value('title').slice(0,300);
    if(!title||!archive.test(ref))return [];
    const topics=[...entry.matchAll(/<category\b[^>]*\bterm=["']([^"']+)["']/g)].map(x=>x[1].slice(0,64)).slice(0,5);
    return [{ref,title,topics,year:+value('published').slice(0,4)||'',abstract:value('summary').slice(0,1500)}];
  });
}
let arxivGate=0;
async function arxiv(query) {
  if(Date.now()<arxivGate)throw new Error('rate');
  arxivGate=Date.now()+3200;
  const terms=query.match(/[\p{L}\p{N}.-]+/gu)?.slice(0,12);
  if(!terms?.length)bad();
  const url=new URL('https://export.arxiv.org/api/query');
  url.search=new URLSearchParams({search_query:terms.map(t=>'all:'+t).join(' AND '),start:0,max_results:18});
  return arxivPapers((await receive(url,2*1024*1024,'application/atom+xml',14000)).toString('utf8'));
}
// Separate requests fail independently. This endpoint never accepts a URL or arbitrary request headers.
export async function catalog({query,source,seed}) {
  const q=field(query||'',150);
  if(seed && (source!=='OpenAlex'||typeof seed!=='string'||!/^W\d{6,15}$/.test(seed)))bad();
  if(!q&&!seed)bad();
  if(source==='Crossref')return search({query:q});
  if(!['arXiv','OpenAlex'].includes(source))bad();
  try {return {papers:source==='arXiv'?await arxiv(q):await alex(q,seed)};}
  catch(e) {throw new InputError('Source unavailable.','network');}
}
const cleanText=(s,max)=>String(s||'').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,' ').trim().slice(0,max);
const norm=s=>s.replace(/\s+/g,' ').trim();
export async function extract(b,decode,agent,signal) {
  if (!Array.isArray(b.pages)||!b.pages.length||b.pages.length>60||typeof b.model!=='string'||!b.model||b.mode!=='normal')bad();
  let size=0,pics=0;
  const seen=new Set();
  const sources=b.pages.map(p=>{
    if(!Number.isSafeInteger(p?.page)||p.page<1||p.page>100000||seen.has(p.page))bad();
    seen.add(p.page);
    const text=field(p.text??'',60000);
    if((size+=text.length)>60000)bad();
    if(p.data){
      if(++pics>3)bad();
      const {mime}=decode(p.data);
      return {text,page:p.page,data:p.data,mime};
    }
    if(!text)bad();
    return {text,page:p.page};
  });
  const result=await agent({sources,model:b.model,signal});
  const entries=[];
  for(const t of result.entries){
    const src=sources.find(s=>s.page===t.page);
    const subject=cleanText(t.subject,64),object=cleanText(t.object,64);
    if(!src||!subject)continue;
    const quote=cleanText(t.quote,1200),topics=[...new Set([subject,object].filter(Boolean))];
    const check=src.data?'visual':quote && norm(quote).length>=4 && norm(src.text).includes(norm(quote))?'literal':'unverified';
    entries.push({topics,kind:t.kind,relation:topics.length>1?t.relation:'mentions',summary:cleanText(t.summary,1000),
      quote,page:t.page,check,model:cleanText(result.model||b.model,128)});
  }
  return {entries,skipped:result.entries.length-entries.length};
}
