import {infer,tokens,rank,identity,byRef,isArchive,urlOf} from './discovery-model.js';
import {key,project,roles,verbs} from './knowledge.js';
const tidy=(s,n=300)=>String(s??'').replace(/\s+/g,' ').trim().slice(0,n);
export const paperName=p=>p.title||byRef(p.ref||'')?.title||p.name||p.ref||p.topics?.[0]||'';
export function reference(value) {
 const s=tidy(value,200).replace(/^https?:\/\/(?:dx\.)?doi\.org\//i,'').replace(/^(?:https?:\/\/arxiv\.org\/(?:abs|pdf)\/|arxiv:\s*|10\.48550\/arxiv\.)/i,'').replace(/\.pdf$/i,'');
 return isArchive(s)||/^W\d{6,15}$/.test(s)||/^10\.\d{4,9}\/[-._;()/:a-z0-9+]+$/i.test(s)?s:'';
}
export function paper(x) {
 const title=tidy(paperName(x),500),ref=reference(x.ref),year=tidy(x.year,12);
 return {title,ref,key:(ref?identity(ref):x.sha||key(title)+'|'+year).slice(0,320),
   year,authors:tidy(x.authors,1800),venue:tidy(x.venue,320),sha:x.sha||'',vote:x.vote||0,
   topics:[...new Set([...(x.topics||[]),...infer(title)])].map(t=>tidy(t,80)).filter(Boolean).slice(0,12)};
}
const authors=a=>Array.isArray(a)?a.map(n=>n.literal||n.name||[n.family||n.lastName,n.given||n.firstName].filter(Boolean).join(', ')).join(' and '):a;
function readBib(s){
 const rows=[],head=/@([a-z]+)\s*[({]\s*([^,{}]+),/ig;
 for(let h;(h=head.exec(s));){
   const fields={};let i=head.lastIndex;
   const attr=/\s*,?\s*([a-z][a-z0-9_-]*)\s*=\s{0,200}/iy;
   while(i<s.length){
     attr.lastIndex=i;const m=attr.exec(s);if(!m)break;
     i=attr.lastIndex;const start=s[i],enclosed=start==='{'||start==='"';let val='',level=0;
     if(enclosed)i++;
     for(;i<s.length;i++){
       const c=s[i];
       if(c==='\\'&&i+1<s.length){val+=s[++i];continue;}
       if(!enclosed && /[,)}]/.test(c))break;
       if(enclosed&&level===0&&c===(start==='{'?'}':'"')){i++;break;}
       if(c==='{')level++;else if(c==='}')level--;else val+=c;
     }
     fields[m[1].toLowerCase()]=tidy(val,1800);
   }
   head.lastIndex=i;
   if(fields.title)rows.push(paper({title:fields.title,ref:fields.doi||fields.eprint||fields.url,authors:fields.author,year:fields.year,venue:fields.journal||fields.booktitle}));
 }
 return rows;
}
export function bibliography(input) {
 const s=input.trim();
 if(s.length>6000000)throw Error('6 MB');
 if(s.startsWith('@'))return readBib(s);
 const raw=JSON.parse(s);
 const entries=Array.isArray(raw)?raw:raw.items||[raw];
 return entries.map(x=>paper({title:x.title,year:x.issued?.['date-parts']?.[0]?.[0]||x.date?.match(/\d{4}/)?.[0]||x.year,
   ref:x.DOI||x.doi||x.URL||x.url||x.eprint,authors:authors(x.author||x.creators),venue:x['container-title']||x.publicationTitle,topics:(x.tags||[]).map(t=>t.tag||t)})).filter(p=>p.title);
}
const bibText=v=>String(v).replace(/[\\{}]/g,'').replace(/[%&#_$]/g,'\\$&');
export function bibtex(records) {
 return records.map((p,i)=>{
   const fields={title:p.title,author:p.authors,year:p.year,journal:p.venue,doi:p.ref.startsWith('10.')?p.ref:'',eprint:isArchive(p.ref)?p.ref:'',url:p.ref?urlOf(p.ref):''};
   return '@'+(p.venue?'article':'misc')+'{reader'+(i+1)+',\n'+Object.entries(fields).filter(([,v])=>!!v).map(([k,v])=>'  '+k+' = {'+bibText(v)+'}').join(',\n')+'\n}';
 }).join('\n\n');
}
export function csl(records) {
 return records.map((p,i)=>({id:'reader'+i,type:p.venue?'article-journal':'document',title:p.title,
   author:p.authors?p.authors.split(' and ').map(literal=>({literal})):[],
   ...(p.year&&/^\d{4}$/.test(p.year)?{issued:{'date-parts':[[Number(p.year)]]}}:{}),
   ...(p.venue?{'container-title':p.venue}:{}),...(p.ref?{URL:urlOf(p.ref)}:{})}));
}
const plain=s=>tidy(s,240).replace(/[[\]<>`|!#^]/g,'');
export function markdown(nodes){
 return nodes.map(n=>`## ${plain(paperName(n))}\n\n`+
   n.topics.map(t=>`[[${plain(t)}]]`).join(' · ')+`\n\n${n.relation||'mentions'}${n.ref?` · [Source](${urlOf(n.ref).replace(/\)/g,'%29')})`:''}`).join('\n\n');
}
export function wikiNotes(files) {
 const links=[];
 for(const f of files){
   const topic=f.name.replace(/\.md$/i,'').slice(0,64);
   for(const m of f.text.matchAll(/\[\[([^\]|#\n]+)(?:[|#][^\]\n]*)?\]\]/g)){
     const other=m[1].split('/').at(-1).trim().slice(0,64);
     if(other&&other!==topic)links.push({topics:[topic,other],kind:'note',relation:'mentions',ref:''});
     if(links.length===200)return links;
   }
 }
 return links;
}

export const packed=n=>({topics:n.topics,kind:n.kind||'note',relation:n.relation||'mentions',ref:n.ref||'',...(Number.isInteger(n.from)?{from:n.from}:{})});
export const signature=l=>JSON.stringify([l.ref,l.kind||'note',l.relation||'mentions',l.topics.map(key)]);
export function readPack(raw){
 const x=raw.manifest?{...raw.manifest,links:raw.links}:raw;
 if(!Array.isArray(x.links)||!x.links.length||x.links.length>200)throw Error('1–200 links');
 return {title:tidy(x.title||'Reading map',120),version:tidy(x.version||'1',48),license:tidy(x.license,100),parent:tidy(x.parent,180),links:x.links.map((n,i)=>{
   if(!Array.isArray(n.topics)||!n.topics.length||n.topics.length>8||n.topics.some(t=>typeof t!=='string'||!t.trim()||t.length>64)||
     !roles.includes(n.kind||'note')||!verbs.includes(n.relation||'mentions')||n.ref&&reference(n.ref)!==n.ref||
     (n.relation&&n.relation!=='mentions'&&new Set(n.topics.map(key)).size<2)||
     (n.from!==undefined&&(!Number.isInteger(n.from)||n.from===i||!x.links[n.from])))throw Error('Invalid link #'+(i+1));
   return packed(n);
 })};
}
export function combinePacks(a,b) {
 const out=[],ids=new Map();
 for(const links of [a.links,b.links]) {
   const fresh=new Set();
   const index=links.map(n=>{
     const k=signature(n);
     if(!ids.has(k)){ids.set(k,out.length);fresh.add(out.length);const {from,...item}=packed(n);out.push(item);}
     return ids.get(k);
   });
   links.forEach((n,i)=>{if(fresh.has(index[i])&&index[n.from]!=null&&index[n.from]!==index[i])out[index[i]].from=index[n.from];});
 }
 if(out.length>200)throw Error('200 link limit');
 return out;
}
export function recommend({focus,nodes,items,votes=[],mode='best',limit=60}){
 const ballot=new Map(votes.map(p=>[p.key,p.vote]));
 const recs=rank(focus,nodes,items.filter(p=>ballot.get(identity(p.ref))!==-1),true);
 const known=new Set(nodes.flatMap(n=>tokens(n.topics.join(' '))));
 const weights=new Map(),freq=new Map();
 for(const p of votes)if(p.vote)for(const w of tokens(p.topics.join(' ')))weights.set(w,(weights.get(w)||0)+p.vote);
 for(const p of recs){
   p.vocab=tokens([p.title,...p.topics,p.abstract||''].join(' '));
   for(const w of p.vocab)freq.set(w,1+(freq.get(w)||0));
 }
 const query=new Set(tokens([focus.done?'':focus.question,...focus.topics].join(' ')));
 const idf=w=>1+Math.log((recs.length+1)/(1+(freq.get(w)||0)));
 const size=terms=>Math.sqrt([...terms].reduce((n,w)=>n+idf(w)**2,0))||1;
 const length=size(query);
 for(const p of recs) {
   const overlap=p.vocab.filter(w=>query.has(w));
   p.similarity=overlap.reduce((n,w)=>n+idf(w)**2,0)/(length*size(p.vocab));
   p.feedback=p.vocab.filter(w=>(weights.get(w)||0)>0).slice(0,4);
   const boost=p.vocab.reduce((s,w)=>s+(weights.get(w)||0),0);
   p.bridge=p.vocab.filter(w=>known.has(w)&&!query.has(w)).slice(0,4);
   p.score+=p.similarity*16+Math.max(-8,Math.min(boost,8));
   if(mode==='bridge')p.score+=p.bridge.length*6;
   if(mode==='questions')p.score+=p.questions.length*12+p.ask.length*4;
   if(mode==='basics'&&/tutorial|introduction|survey|review|overview/i.test(p.title))p.score+=25;
   if(mode==='outside')p.score+=12*(1-p.vocab.filter(w=>known.has(w)).length/Math.max(p.vocab.length,1));
   if(mode==='counter'&&/critique|limitation|revisit|replicat|negative|fail|trade.?off|counterexample/i.test(p.title))p.score+=20;
 }
 return sorted(recs,mode).slice(0,limit);
}
function sorted(recs,mode){return recs.sort((a,b)=>(mode==='recent'?Number(b.year)-Number(a.year):0)||b.score-a.score);}
export function gaps(table){
 return table.fields.map(field=>{
   const present=[],missing=[],unverified=[],conditions=new Set();
   for(const p of table.entries){
     const c=p.cells.find(c=>c.field===field);
     if(!c?.value||/^NR$/i.test(c.value))missing.push(p);
     else {
       if(c.condition)conditions.add(c.condition);
       if(c.checked && (c.source?.sha || c.source?.ref))present.push(p);else unverified.push(p);
     }
   }
   return {field,present,missing,unverified,conditions:[...conditions]};
 });
}
export function learningPath(records,topic,stages=[]) {
 const g=project(records),start=g.resolve(topic),seen=new Set(),plan=[],state=new Map(stages.map(n=>[key(n.topic),n.stage]));
 if(!start)return [];
 const requirements=new Map();
 for(const e of g.edges)if(['uses','requires','extends'].includes(e.verb)){
   if(!requirements.has(e.a))requirements.set(e.a,[]);
   requirements.get(e.a).push(e.b);
 }
 function visit(v){
   if(seen.has(v)||seen.size>=120)return;seen.add(v);
   for(const target of requirements.get(v)||[])visit(target);
   plan.push({topic:v.label,stage:state.get(key(v.label))||0,evidence:[...v.records]});
 }
 visit(start);return plan;
}
