// The agent supplies teaching material, never file names, scripts or native record ids.
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { InputError } from './store.mjs';
import { raw, version, check } from './lessons.mjs';
import * as shelves from './shelves.mjs';
import { compile, scope } from '../web/expr.js';

const fail = message => { throw new InputError(message); };
const allowed = (v, keys, at) => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) fail(at + ' must be an object.');
  const extra = Object.keys(v).find(k => !keys.includes(k));
  if (extra) fail(at + ': unknown field ' + extra.slice(0,60));
};
function text(v, limit, at) {
  if (typeof v !== 'string' || !v.trim() || v.length > limit || /\{\{|<\/?[a-z][^>]*>/i.test(v.replace(/\$[^$]+\$/g,'')))
    fail(at + ': use nonempty plain text, no HTML or templates (max ' + limit + ').');
  return v.trim();
}
const pair = (v, n, at) => {
  allowed(v,['zh','en'],at);
  return {zh:text(v.zh,n,at+'.zh'),en:text(v.en,n,at+'.en')};
};

// Use the same bounded arithmetic interpreter as Reader's diagrams, not JavaScript.
function arithmetic(src) {
  if (typeof src !== 'string' || !src.trim() || src.length > 180 || /\bsum\s*\(|[\[\]]/.test(src))
    fail('Use a short arithmetic expression in x, without arrays or sums.');
  try {
    const f = compile(src);
    if ([...f.names].some(k => k !== 'x')) fail('Only the variable x is available.');
    return x => {
      const y = f.run(scope({x}));
      if (!Number.isFinite(y) || Math.abs(y) > 1e12) fail('Value is undefined or outside the plotting range at x=' + x);
      return y;
    };
  } catch (err) { fail('Expression: ' + err.message); }
}
export function sampleFunction(input) {
  allowed(input,['expression','points'],'sample_function');
  if (!Array.isArray(input.points) || !input.points.length || input.points.length > 32 ||
      input.points.some(x => !Number.isFinite(x) || Math.abs(x)>1e8)) fail('Provide 1 to 32 finite input values.');
  const f = arithmetic(input.expression);
  return {samples:input.points.map(x=>({x,y:f(x)})), scope:'Numerical samples only. Not a proof or an answer key.'};
}

function curve(g, at) {
  allowed(g,['expression','from','to','probe','caption'],at);
  const {expression,from,to,probe} = g;
  if (![from,to,probe].every(x=>Number.isFinite(x) && Math.abs(x)<=1e8) ||
      !(to-from >= 0.0001 && probe>=from && probe<=to)) fail(at + ': choose from < to and a probe inside the interval.');
  const f = arithmetic(expression);
  const step=10**Math.floor(Math.log10((to-from)/80));
  const values = Array.from({length:101},(_,i)=>f(from+(to-from)*i/100));
  // The plot samples n+1 points, and the slider can also land in between them.
  for(let i=0;i<=Math.floor((to-from)/step);i++)values.push(f(from+i*step));
  const lo = Math.min(...values,f(probe)), hi = Math.max(...values,f(probe));
  const padding = Math.max((hi-lo)*.1, 1e-6, Math.abs(hi)*1e-6);
  const pos = expression.replace(/\bx\b/g,'probe');
  return {
    t:'plot',src:[{s:'author'}],
    params:[{id:'probe',zh:'移動觀察點 x',en:'Move the point x',min:from,max:to,step,value:probe}],
    panels:[{t:'lines',x:{id:'x',from,to,n:101,zh:'$x$',en:'$x$'},
      y:{zh:'f(x)',en:'f(x)',from:lo-padding,to:hi+padding},
      lines:[{y:expression,zh:'$f(x)$',en:'$f(x)$'}],marks:[{x:'probe',y:pos}]}],
    show:[{zh:'f(x)',en:'f(x)',y:pos,d:3}]
  };
}

// Only the Reader can supply a source. A model may cite it, never invent a locator.
export function referenceOf(v) {
  if (v==null) return;
  const key=k=>{ if(typeof k!=='string'||!/^[a-z][a-z0-9-]{0,95}$/.test(k))fail('Invalid project source.');return k; };
  const pack=v.identity;
  if (typeof pack?.revision!=='string'||!/^[a-f0-9]{64}$/.test(pack.revision) ||
      !Array.isArray(v.sources)||!v.sources.length||v.sources.length>50) fail('Invalid project revision or source list.');
  const field=(s,n)=>text(s,n,'reference');
  return {identity:{id:key(pack.id),version:field(pack.version,48),revision:pack.revision,title:field(pack.title,160)},
    concept:key(v.concept),record:key(v.record),label:field(v.label,120),text:field(v.text,4000),
    condition:v.condition?field(v.condition,1000):'',
    sources:v.sources.map(s=>({id:key(s?.id),title:field(s.title,300),locator:s.locator?field(s.locator,250):''}))};
}
export function nativeLesson(plan, workspace, id='learn-'+randomUUID(), parent, reference) {
  allowed(plan,['title','goal','steps'],'lesson');
  if (!Array.isArray(plan.steps) || !plan.steps.length || plan.steps.length>8) fail('Use 1 to 8 steps.');
  const base = {id,title:pair(plan.title,150,'title'),lede:pair(plan.goal,400,'goal'),sources:{author:{kind:'syn'}},facts:[]};
  if (workspace) base.readerAuthor = {v:1,workspace:workspace.id,...(parent && {parent})};
  const blocks = [], fact = (id,t,part,extra={}) => base.facts.push({id,t,...part,...extra,src:[{s:'author'}]});
  for (const [i,s] of plan.steps.entries()) {
    const key='s'+(i+1), at='steps['+i+']';
    allowed(s,['heading','explanation','formula','example','pitfall','graph','question','solution','cite'],at);
    const heading=pair(s.heading,160,at+'.heading'), part=pair(s.explanation,1800,at+'.explanation');
    fact(key,'claim',{zh:heading.zh+' '+part.zh,en:heading.en+' '+part.en});
    if (s.cite!=null && typeof s.cite!=='boolean') fail('cite must be true or false.');
    if (s.cite) {
      if (!reference || !workspace) fail('There is no approved project reference for this lesson.');
      const {identity,concept,record,label,condition,sources}=reference;
      base.sources.material={kind:'ext',title:identity.title+' · '+identity.version+' / '+label,short:label.slice(0,14),
        note:[condition,...sources.map(s=>[s.title,s.locator].filter(Boolean).join(' · ')),
          identity.id+' / '+concept+' / '+record+' · '+identity.revision.slice(0,12)].filter(Boolean).join(' · '),reference};
      base.facts.at(-1).src=[{s:'material',q:reference.text}];
    }
    blocks.push({id:key+'h',t:'h',...heading,use:[key]},{id:key+'p',t:'p',...part,use:[key]});
    if (s.formula!=null) {
      const tex=text(s.formula,500,at+'.formula');
      if (tex.includes('$')) fail(at+'.formula: provide TeX without dollar signs.');
      fact(key+'f','eq',heading,{tex});
      blocks.push({id:key+'f',t:'eq',use:[key+'f']});
    }
    if (s.graph!=null) {
      const fig=key+'g', caption=pair(s.graph.caption,250,at+'.graph.caption');
      (base.figs??={})[fig]=curve(s.graph,at+'.graph');
      fact(fig,'claim',caption);
      blocks.push({id:fig,t:'fig',fig,...caption,use:[fig]});
    }
    for (const [field,t] of [['example','ex'],['pitfall','care']]) if (s[field]!=null) {
      const p=pair(s[field],1100,at+'.'+field), ref=key+t;
      fact(ref,t==='ex'?'ex':'claim',p);
      blocks.push({id:ref,t,...p,use:[ref]});
    }
    if (s.question!=null || s.solution!=null) {
      const q=pair(s.question,900,at+'.question'), a=pair(s.solution,1300,at+'.solution'), ref=key+'q';
      fact(ref,'q',{zh:q.zh+' '+a.zh,en:q.en+' '+a.en});
      blocks.push({id:ref,t:'q',use:[ref],...q,azh:a.zh,aen:a.en});
    }
  }
  return {base,ed:{kind:'textbook',blocks}};
}

// A selected workspace is a direct collection, never its neighbours or children.
export function workspaceOf(id) {
  if (typeof id!=='string' || !/^[a-z0-9]{6,40}$/.test(id)) fail('Invalid workspace.');
  const ws = shelves.list().find(w=>w.id===id);
  if (!ws) fail('Workspace unavailable. Select it again.');
  return ws;
}
const title = v => ({zh:v.zh,en:v.en});
function editable(ws,id) {
  if (typeof id!=='string' || !/^learn-[a-f0-9-]{36}$/.test(id) ||
      !ws.items.some(it=>it.sha==='lesson '+id)) fail('Lesson unavailable in this workspace.');
  const {base,eds} = raw(id), ed=eds.textbook;
  if (base.readerAuthor?.workspace!==ws.id || base.readerAuthor.v!==1 || !ed) fail('This lesson was not created here.');
  const steps=[];
  for (const b of ed.blocks) {
    if (b.t==='h') steps.push({heading:title(b)});
    const step=steps.at(-1);
    if (b.t==='p') {
      step.explanation=title(b);
      if (base.facts.find(f=>f.id===b.use[0])?.src?.[0]?.s==='material') step.cite=true;
    }
    if (b.t==='eq') step.formula=base.facts.find(f=>f.id===b.id)?.tex;
    if (b.t==='fig') {
      const g=base.figs[b.fig], {min:from,max:to,value:probe}=g.params[0];
      step.graph={from,to,probe,expression:g.panels[0].lines[0].y,caption:title(b)};
    }
    if (b.t==='ex') step.example=title(b);
    if (b.t==='care') step.pitfall=title(b);
    if (b.t==='q') { step.question=title(b); step.solution={zh:b.azh,en:b.aen}; }
  }
  const plan={title:base.title,goal:base.lede,steps};
  // Never reconstruct an edited author's lesson by dropping unrecognised blocks.
  const reference=referenceOf(base.sources.material?.reference);
  if (!isDeepStrictEqual({base,ed}, nativeLesson(plan,ws,id,base.readerAuthor.parent,reference))) fail('This lesson was edited outside the workspace tools. Create a new lesson instead.');
  return {plan,version:version(id),reference};
}

export function contextFor(id, args={}) {
  const ws=workspaceOf(id);
  allowed(args,['lesson','offset'],'workspace_context');
  if (args.lesson!==undefined) {
    const {plan,version:rev}=editable(ws,args.lesson);
    return {lesson:args.lesson,version:rev,title:plan.title,goal:plan.goal,
      steps:plan.steps.map(({solution,...step},i)=>({section:i+1,...step}))};
  }
  const offset=args.offset??0;
  if (!Number.isSafeInteger(offset) || offset<0) fail('Invalid offset.');
  const source=ws.items.filter(it=>it.sha.startsWith('lesson learn-')).reverse();
  const lessons=[];
  for (const it of source.slice(offset,offset+20)) {
    try {
      const lesson=it.sha.slice(7), {plan,version:rev}=editable(ws,lesson);
      lessons.push({lesson,version:rev,title:plan.title,sections:plan.steps.map(s=>s.heading)});
    } catch { /* Unavailable and unrelated documents are never part of the tool response. */ }
  }
  return {name:ws.name,lessons,...(source.length>offset+20 && {nextOffset:offset+20})};
}

export function prepareRevision(workspace, args, attached) {
  allowed(args,['lesson','version','section','replacement','title'],'revision');
  const {plan,version:rev,reference}=editable(workspaceOf(workspace.id),args.lesson);
  if (rev!==args.version) fail('Lesson has changed. Read its latest workspace_context before revising.');
  if (!Number.isInteger(args.section) || args.section<1 || args.section>plan.steps.length) fail('Invalid section number.');
  plan.steps[args.section-1]=args.replacement;
  plan.title=args.title;
  if (args.replacement?.cite && !attached) fail('Attach the source again before citing it in a rewritten section.');
  if (args.replacement?.cite && reference && !isDeepStrictEqual(reference,attached) &&
      plan.steps.some((s,i)=>i!==args.section-1 && s.cite)) fail('A new source cannot replace citations in other sections.');
  return nativeLesson(plan,workspace,undefined,{lesson:args.lesson,version:rev,section:args.section},args.replacement?.cite?attached:reference);
}

export async function preflight({base,ed}) {
  const {problems}=await check(base.id,{prepared:{base,eds:{textbook:ed},stamp:{}}});
  const errors=problems.filter(p=>p.level==='error').map(({at,text})=>({at,text}));
  return {ok:!errors.length,errors:errors.slice(0,8),sections:ed.blocks.filter(b=>b.t==='h').length,
    graphs:Object.keys(base.figs||{}).length,questions:ed.blocks.filter(b=>b.t==='q').length,
    checked:'Structure, bilingual numbers, TeX and finite graph samples. This does not certify mathematical correctness.'};
}

export function attach(workspace,base) {
  const ws=workspaceOf(workspace.id), parent=base.readerAuthor?.parent;
  if (ws.name!==workspace.name) fail('Workspace changed. Select the destination again.');
  if (parent && editable(ws,parent.lesson).version!==parent.version) fail('Original lesson changed during review.');
  shelves.change({op:'add',id:ws.id,items:[{sha:'lesson '+base.id,name:base.title.zh}]});
}
