import {api,stream} from './api.js';
import {restricted} from './share-scope.js';
import {library} from './read-store.js';
const en=document.documentElement.lang.startsWith('en'), t=(zh,english)=>en?english:zh;
function add(host,tag,text,cls) {
  const e=document.createElement(tag);
  if(text)e.textContent=text;
  if(cls)e.className=cls;
  if(tag==='button')e.type='button';
  host.append(e);return e;
}

// Only the initiating page can approve a new textbook. A saved file is not a render receipt.
export function offerLesson(host,proposal,o,visible) {
  const {offer,title,goal,steps,questions}=proposal, lang=en?'en':'zh';
  const box=add(host,'section','','teach-offer');
  box.dataset.offer=offer;
  add(box,'strong',title[lang]);add(box,'p',goal[lang]);
  if(proposal.workspace) {
    const target = add(box,'p','', 'lesson-destination');
    target.textContent = t('存入工作區「','Save to “')+proposal.workspace+t('」','”');
    if(proposal.revision) target.append(t(' · 第 '+proposal.revision+' 節另存新版，保留原教材',' · Section '+proposal.revision+' as a new copy. Original kept.'));
  }
  if(proposal.headings?.length){
    const outline=add(box,'ol');
    for(const section of proposal.headings)add(outline,'li',section[lang]);
  }
  if(proposal.graphs)add(box,'small',t('互動圖形 '+proposal.graphs+' 張 · ',proposal.graphs+' interactive graphs · '));
  if(proposal.source)add(box,'p',t('引用依據 · ','Reference · ')+proposal.source);
  add(box,'small',en?steps+' sections · '+questions+' questions · Saved on this device':steps+' 節 · '+questions+' 題 · 保存於這台電腦');
  const actions=add(box,'div','','rk-actions');
  const accept=add(actions,'button',t('保存並開啟課本','Save and open textbook'),'pri');
  const decline=add(actions,'button',t('這次不用','Decline'),'ln');
  async function decide(yes){
    accept.disabled=decline.disabled=true;
    try {
      const save=yes&&visible()&&o.canTeach();
      const {id}=await api('teaching/respond',{action:save?'save':'decline',offer});
      if(!id)return;
      let display;
      try { if(visible()&&o.canTeach())display=await o.present(id); }
      finally { await api('teaching/respond',{action:'receipt',offer,id,visible:!!display,...display}); }
    } catch(error){ o.toast(error.message); }
    finally{box.remove();}
  }
  accept.onclick=()=>decide(true);decline.onclick=()=>decide(false);
  if(!visible()||!o.canTeach())decide(false);
}

// Lives under the question in the original page. No chat composition or voice state is borrowed.
export function learningSteps(o) {
  let current;
  function close(){
    if(!current)return;
    const {form,button,doc,block,controller}=current;
    current=null;controller?.abort();form.remove();button.setAttribute('aria-expanded','false');
    if(doc===o.doc()&&button.isConnected)o.resize(doc,block);
  }
  const pages=document.getElementById('pages');
  function enable(on) {
    if(!on)close();
    pages.classList.toggle('with-practice',!!on&&!o.quiet());
  }
  function passage(button){
    const doc=o.doc(),block=button.dataset.exercise||button.dataset.practice;
    if(!doc||doc.kind!=='lesson'||!button.closest('#pages .leaf'))return;
    const page=+button.closest('.pg').dataset.n;
    if(o.covered(page)){o.toast(t('本頁有遮答。請先自行揭開或移除遮答。','Reveal or remove the covers on this page before quoting.'));return;}
    // Never select from the solution, captions or the optional answer editor, even when expanded.
    const question=doc.questionText(button.closest('[data-b]'),block);
    if(!question||question.length>2000){o.toast(t('這題請選取要問的文字。','Select the passage to discuss.'));return;}
    return {doc,block,page,question};
  }
  async function show(button,saved){
    const toggle=current?.button===button&&!saved;
    close();
    if(toggle)return;
    if(o.quiet())return o.toast(t('匿名模式請直接在右欄提問。','In private mode use the chat pane.'));
    const sourceRow=passage(button);
    if(!sourceRow)return;
    const {doc,block,page,question}=sourceRow;
    if(saved?.question&&saved.question!==question)return o.toast(t('題目文字已變更，已保留原作答。','Question changed. The original response was kept separately.'));
    enable(true);
    const form=add(button.parentElement,'section','','x learn-step');
    const live=current={button,form,doc,block};
    const valid=()=>current===live&&doc===o.doc()&&!o.quiet()&&form.isConnected;
    const resize=()=>{if(valid())o.resize(doc,block);};
    button.setAttribute('aria-expanded','true');
    const source={lesson:doc.id,edition:doc.set.kind,sha:doc.sha256,name:doc.name,page,exercise:block,question};
    const answer=add(form,'textarea');answer.rows=2;answer.maxLength=4000;
    answer.ariaLabel=answer.placeholder=t('寫下你怎麼想，或卡住的那一步','Write your reasoning or the step you got stuck on');
    const preview=add(form,'details');
    add(preview,'summary',t('查看這次會送出的題目','Preview the question to share'));
    add(preview,'p',question);
    preview.ontoggle=resize;
    const info=add(form,'small');
    const actions=add(form,'div','','rk-actions');
    const send=add(actions,'button',t('送出這一步','Share this step'),'pri');
    const keep=add(actions,'button',t('存入收件匣','Save to inbox'));
    const mobile=add(actions,'button',t('帶到手機練習','Practice on phone'));
    const feedback=add(form,'div','','learn-feedback');feedback.role='status';
    let chosen;
    const describe=()=>{chosen=o.model();info.textContent=t('只送題目與你的作答給 ','Only the question and your response go to ')+chosen+t('。不附答案、圖片或聊天。','. No solution, pictures or chat history.');};
    describe();
    const restore=s=>{
      if(!s||s.exercise!==block||s.sha!==doc.sha256||s.question!==question)return;
      answer.value=s.text||'';feedback.textContent=s.note||'';resize();
    };
    resize();answer.focus({preventScroll:true});
    if(saved)restore(saved);
    else try{
      const rows=(await library('items')).filter(x=>x.sha===doc.sha256&&x.exercise===block&&x.question===question).sort((a,b)=>b.at-a.at);
      if(valid()&&!answer.value&&!live.controller)restore(rows[0]);
    }catch{}
    answer.oninput=()=>{feedback.textContent='';resize();};
    const problem=msg=>{o.toast(msg);resize();};
    keep.onclick=async()=>{
      if(!valid()||!answer.value.trim())return answer.focus();
      keep.disabled=true;
      try{await o.keep({...source,text:answer.value,note:feedback.textContent,origin:t('課本練習','Practice')});}
      catch(e){problem(e.message);}finally{keep.disabled=false;}
    };
    mobile.onclick=()=>{if(valid()&&!o.covered(page))o.mobile(source);};
    send.onclick=async()=>{
      if(!valid()||!answer.value.trim())return answer.focus();
      if(restricted()||o.covered(page))return problem(t('請先回到一般問答並確認本頁沒有遮答。','Use standard context and check for covers first.'));
      const model=o.model();
      if(chosen!==model){describe();return problem(t('已切換模型，請確認後再送出。','Model changed. Review it before sending.'));}
      send.disabled=answer.disabled=keep.disabled=true;
      const ctrl=live.controller=new AbortController();
      feedback.textContent=t('正在讀你的作答…','Reading your response…');resize();
      let result='';
      try{
        await stream('teaching/feedback',{model,question,response:answer.value},ctrl.signal,j=>{if(j.answer)result=j.answer;});
        if(valid())feedback.textContent=result;
      }catch(e){if(valid()){feedback.textContent='';problem(e.message);}}
      finally{live.controller=null;send.disabled=answer.disabled=keep.disabled=false;resize();}
    };
  }
  return {show,close,passage,enable,enabled:()=>pages.classList.contains('with-practice')};
}
