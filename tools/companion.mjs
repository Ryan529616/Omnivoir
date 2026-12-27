#!/usr/bin/env node
// Explicit directory, read-only stdio. No automatic discovery of a user's profile.
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import {parseArgs} from 'node:util';
import {recommend,learningPath,gaps} from '../web/scholar.js';
import {project,key} from '../web/knowledge.js';
import {trail,split} from '../web/discovery-model.js';
const {values:args}=parseArgs({options:{data:{type:'string'},network:{type:'boolean'},call:{type:'string'}}});
if(!args.data||!fs.statSync(args.data,{throwIfNoEntry:false})?.isDirectory()){
 console.error('Usage: node tools/companion.mjs --data <existing folder> [--network] [--call tool]');process.exit(2);
}
const dir=fs.realpathSync(args.data);
process.env.KGR_DATA_DIR=dir;process.env.KGR_OWN='0';process.env.KGR_NOTES='';
const {load}=await import('../server/graph-store.mjs');
const {read}=await import('../server/lab.mjs');
const {catalog}=await import('../server/discovery.mjs');
const {config}=await import('../server/config.mjs');
const modes=['best','recent','bridge','outside','counter','questions','basics'];
const providers=['arXiv','OpenAlex','Crossref'];
const tools=[];
function define(name,description,required=false,options={}) {
 tools.push({name,description,inputSchema:{type:'object',additionalProperties:false,
  properties:{query:{type:'string',maxLength:150},limit:{type:'integer',minimum:1,maximum:50},...options},
  required:required?['query']:[]},annotations:{readOnlyHint:true,openWorldHint:name==='search_catalog'}});
}
define('search_papers','Find matching titles, references, topics or authors in the local library.');
define('get_open_questions','List unresolved reading questions and their source identifiers.');
define('recommend_papers','Rank saved results and built-in guides against a topic and local graph.',true,{mode:{type:'string',enum:modes}});
define('get_related_concepts','Find neighbours of a concept or alias in the local map.',true);
define('get_paper_evidence','Read matching saved excerpts by title, topic, reference or excerpt.',true);
define('find_research_gaps','Summarize missing and unreviewed evidence in local tables. This cannot establish novelty.');
define('learning_path','Follow prerequisite relations and report the saved stage of each concept.',true);
if(args.network)define('search_catalog','Send the given keywords to the selected public catalogue.',true,{source:{type:'string',enum:providers}});
async function run(name,a={}){
 const spec=tools.find(x=>x.name===name);
 if(!spec||!a||typeof a!=='object'||Array.isArray(a)||Object.keys(a).some(k=>!Object.hasOwn(spec.inputSchema.properties,k)))throw Error('Invalid tool or arguments');
 const {limit=15,query='',mode='best',source='Crossref'}=a;
 if(!Number.isInteger(limit)||limit<1||limit>50||typeof query!=='string'||query.length>150||(!query.trim()&&spec.inputSchema.required.length)||!modes.includes(mode)||!providers.includes(source))throw Error('Invalid arguments');
 if(name==='search_catalog')return (await catalog({query,source})).papers.slice(0,limit);
 for(const f of ['studio.json','radar.json','discovery.json','research.json']){
   const at=path.join(dir,f),s=fs.lstatSync(at,{throwIfNoEntry:false});
   if(s&&(!s.isFile()||s.isSymbolicLink()))throw Error('Unexpected data file');
 }
 const match=(...parts)=>key(parts.flat().join(' ')).includes(key(query));
 const {nodes}=load(),lab=read();
 if(name==='search_papers')return lab.papers.filter(p=>match(p.title,p.topics,p.authors,p.ref)).slice(0,limit).map(({ref,title,topics,year,authors,venue})=>({ref,title,topics,year,authors,venue}));
 if(name==='get_open_questions')return nodes.filter(n=>!n.done&&n.question&&match(n.topics,n.question,n.ref)).slice(0,limit).map(({ref,topics,question,page})=>({ref,topics,question,page}));
 if(name==='recommend_papers'){
   const items=[...Object.values(lab.feeds).flatMap(f=>f.items),...lab.papers,...trail];
   return recommend({focus:{topics:split(query),question:query},nodes,items,votes:lab.papers,mode,limit})
    .map(({title,ref,year,shared,questions,bridge,feedback,score})=>({title,ref,year,shared,questions,bridge,feedback,score}));
 }
 if(name==='get_related_concepts'){
   const v=project(nodes).resolve(query);
   return [...v?.near||[]].filter(x=>x.id.startsWith('c:')).slice(0,limit).map(x=>x.label);
 }
 if(name==='learning_path')return learningPath(nodes,query,lab.lessons).slice(0,limit).map(({topic,stage})=>({topic,stage}));
 if(name==='find_research_gaps')return lab.tables.filter(t=>match(t.title,t.fields,t.project)).slice(0,limit)
  .map(t=>({table:t.title,fields:gaps(t).map(g=>({field:g.field,verified:g.present.length,missing:g.missing.length,unverified:g.unverified.length,conditions:g.conditions.length}))}));
 if(name==='get_paper_evidence'){
   const f=path.join(dir,'research.json');
   const saved=fs.existsSync(f)?JSON.parse(fs.readFileSync(f,'utf8')).items.map(x=>({...x.source,title:x.title})):[];
   return [...saved,...nodes].filter(x=>(x.quote||x.text)&&match(x.title,x.name,x.ref,x.topics,x.quote,x.text)).slice(0,limit)
    .map(x=>({title:x.title||x.name,ref:x.ref,page:x.page,excerpt:(x.quote||x.text).slice(0,1800)}));
 }
}
const versions=['2025-11-25','2025-06-18','2025-03-26','2024-11-05'];
const output=v=>process.stdout.write(JSON.stringify(v)+'\n');
let initialized=false;
async function dispatch(m){
 const id=m?.id??null;
 const reply=result=>output({jsonrpc:'2.0',id,result});
 const error=(code,message)=>output({jsonrpc:'2.0',id,error:{code,message}});
 if(m?.jsonrpc!=='2.0'||typeof m.method!=='string'||!['number','string'].includes(typeof id)&&id!==null)return error(-32600,'Invalid request');
 if(id===null)return;
 const p=m.params||{};
 switch(m.method){
  case 'initialize':
   initialized=true;
   return reply({protocolVersion:versions.includes(p.protocolVersion)?p.protocolVersion:versions[0],capabilities:{tools:{}},serverInfo:{name:'reader-companion',version:config.version}});
  case 'ping':return reply({});
 }
 if(!initialized)return error(-32600,'Initialize first');
 if(m.method==='tools/list')return reply({tools});
 if(m.method!=='tools/call')return error(-32601,'Method not found');
 if(!tools.some(t=>t.name===p.name))return error(-32602,'Unknown tool');
 try{return reply({content:[{type:'text',text:JSON.stringify(await run(p.name,p.arguments))}]});}
 catch{return reply({isError:true,content:[{type:'text',text:'Cannot complete this query. Check the inputs, data files or source availability.'}]});}
}
for await (const line of readline.createInterface({input:process.stdin,crlfDelay:Infinity})){
 if(args.call){output(await run(args.call,JSON.parse(line)));break;}
 let m;
 try{m=JSON.parse(line);}catch{output({jsonrpc:'2.0',id:null,error:{code:-32700,message:'Parse error'}});continue;}
 await dispatch(m);
}
