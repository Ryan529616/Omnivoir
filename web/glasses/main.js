import {camera} from './live-camera.js'
import {localVoice} from './live-voice.js'
import {region} from './reading-map.js'
import {example} from './demo.js'
const $=id=>document.getElementById(id), scene=$('scene'), clamp=(x,a=0,b=1)=>Math.min(b,Math.max(a,x))
function warn(e){$('tip').textContent=e.message||String(e)}
window.addEventListener('unhandledrejection',e=>warn(e.reason))
const root=new DOMParser().parseFromString(await (await fetch('/')).text(),'text/html')
for(const key of ['token','settings']) document.head.append(root.querySelector('meta[name=kgr-'+key+']'))
const {applyScope,currentScope,aiOff}=await import('../share-scope.js')
const chooseScope=document.createElement('select');chooseScope.ariaLabel='提問範圍'
for(const [id,label] of [['normal','一般問答'],['area','只送選區'],['page','本頁'],['local','停用 AI']])chooseScope.add(new Option(label,id))
$('model').before(chooseScope)
function useScope(scope){
 chooseScope.value=scope==='custom'?'area':scope
 applyScope(chooseScope.value||'area');$('mic').disabled=aiOff();$('ask').disabled=aiOff()
}
chooseScope.onchange=()=>{voice.close();useScope(chooseScope.value)}
useScope(currentScope())
const {movies}=await import('./movie.js'),{archive}=await import('./books.js')
const {api,stream,toBase64}=await import('../api.js'), {openFile,boxContext}=await import('../doc.js')
const {prefs}=await import('../prefs.js'),{boxText}=await import('../render.js'),{md}=await import('../md.js')
$('model').add(new Option('正在連線 KG Reader…',''))
let limits={pdf:300e6,image:40e6}
api('status').then(s=>{
 limits=s.limits;$('model').replaceChildren()
 for(const m of s.models)$('model').add(new Option(m.label||m.id,m.id))
 const preferred=prefs.defaultModel||prefs.model
 const def=s.models.find(m=>m.id==='codex:gpt-6.3-astra')?.id||preferred
 if(s.models.some(m=>m.id===def))$('model').value=def
 if(!s.models.length)warn('可用「稍後看」存入本機，提問時再設定模型。')
}).catch(warn)
let doc,pg,text,lines=[],n=1,x=.5,y=.53,z=1.25,anchor=null,rect,boxes=[],scale,version=0,ready=false
let events=[],playing=false,ctl,originalFile,requestId=0
let liveMode=false,freezing=null,shot=null,lastPaint=-Infinity
const video=$('video')
let remoteId=null,isCapture=false,previous=null,lastCapture=null,restoring=false
let beforePreview=null,undo=null,marking=false,selection=null
const busy=()=>!!(ctl||playing||freezing||restoring||selection)
const answer=()=>boxes.find(b=>b.id===anchor?.id)?.turns.at(-1)?.answer?.explain?.map(a=>a.text).join(' ')||''
const voice=localVoice({api,aiOff,warn,answer})
const cam=camera({
 busy:()=>busy()||!ready||$('layout')?.disabled,
 warn,render:paintVideo,capture:freeze,
 begin(){
  cancelMark()
  beforePreview=liveMode?null:{pos:frame(),boxes,events,shot,remoteId,isCapture,doc}
  voice.close();movie.unlink();liveMode=false;lastPaint=-Infinity;panel('inspect')
  if(!aiOff())useScope('area')
 },
 point(){
  const [u,v]=aim()
  return {x:u/pg.w,y:v/pg.h,cx:x,cy:y,z}
 },
 follow(pos){
  const [u,v]=aim()
  move(x+pos.x-u/pg.w,y+pos.y-v/pg.h)
 },
 stop:restorePreview
})
function restorePreview(){
 liveMode=ready=false;lastPaint=-Infinity;scene.classList.remove('live')
 $('paper').width=1;$('crop').width=1;$('hud').getContext('2d').clearRect(0,0,640,480)
 $('play').disabled=$('seek').disabled=save.disabled=false
 $('name').textContent=doc.name;$('tip').textContent=''
 const prior=beforePreview;beforePreview=null
 if(prior&&prior.doc===doc){
  ;({boxes,events,shot,remoteId,isCapture}=prior)
  show(prior.pos.n,prior.pos).then(historyList).catch(warn)
 }else show(Math.min(n,doc.pages)).catch(warn)
}
function getCapture(){
 return isCapture&&anchor?{file:originalFile,pos:frame(),remoteId,q:$('q').value}:lastCapture
}
async function openCapture(file,device=null,pos=null,age=0){
 const draft=device?'':$('q').value,old=getCapture()
 await load(file)
 if(originalFile!==file||!ready)throw Error('相片已變更，請重新選取')
 if(!aiOff())useScope('area')
 if(old&&old.file!==file)previous=old
 $('backLock').hidden=!previous
 $('endSession').hidden=false
 remoteId=device;isCapture=true
 $('q').value=draft
 move(pos?.cx??.5,pos?.cy??.5,pos?.z??1)
 deviceEvent({v:1,type:'lock',locked:true,ms:performance.now()})
 lastCapture=getCapture()
 warn((device?'裝置相片':age?'回看 '+age.toFixed(1)+' 秒前':'已停格，相機已關')+' · 請核對選區')
}
const movie=movies({limits:()=>limits,live:paintVideo,freeze,open:load,busy:()=>!!(ctl||playing||freezing),warn})
function paintVideo(v){
 if(!v.videoWidth||v.readyState<2||ctl||freezing||playing)return
 if(liveMode&&!v.paused&&Math.abs(v.currentTime-lastPaint)<.05)return
 if(!liveMode||pg.w!==v.videoWidth||pg.h!==v.videoHeight){
  cancelMark();undo=null;$('undoArea').hidden=true
  if(isCapture&&anchor)lastCapture=getCapture()
  remoteId=null;isCapture=false
  ++version;++loadJob;liveMode=ready=true;anchor=null;shot=null;events=[];boxes=[];lines=[]
  $('play').disabled=$('seek').disabled=$('prev').disabled=$('next').disabled=save.disabled=true
  scene.classList.add('live');$('name').textContent=cam.active?(cam.remote?'手機鏡頭':'即時相機'):movie.source().name
  $('answers').textContent='移動視角，按 F 停格鎖定，或直接輸入問題。';$('tip').textContent=''
  $('past').textContent='按「影片書架」回看已提問的畫面。'
  x=y=.5;z=1;n=1
  const w=v.videoWidth,h=v.videoHeight
  pg={w,h,toDoc:({x,y,w,h})=>[x,y,x+w,y+h],toView:([a,b,c,d])=>({x:a,y:b,w:c-a,h:d-b})}
  const cv=$('paper'),ratio=Math.min(1,1600/Math.max(w,h))
  cv.width=Math.round(w*ratio);cv.height=Math.round(h*ratio)
 }
 lastPaint=v.currentTime
 $('paper').getContext('2d').drawImage(v,0,0,$('paper').width,$('paper').height)
 $('count').textContent=lastPaint.toFixed(1)+' s';draw()
}
async function freeze(past=false){
 if(freezing)return freezing
 if(cam.active){
  freezing=(async()=>{
   const {file,p,age}=await cam.snap(past)
   await openCapture(file,null,p,age)
  })()
  try{await freezing}catch(e){if(!cam.active&&liveMode)restorePreview();warn(e);return false}finally{freezing=null}
  return
 }
 if(!video.videoWidth||ctl||playing)return
 video.pause();paintVideo(video)
 if(!liveMode)return
 const draft=$('q').value,pos={x,y,z},time=video.currentTime,source=movie.source().name
 const cv=document.createElement('canvas');cv.width=video.videoWidth;cv.height=video.videoHeight
 cv.getContext('2d').drawImage(video,0,0)
 freezing=(async()=>{
  const file=new File([await new Promise(ok=>cv.toBlob(ok,'image/jpeg',.96))],'Frame-'+time.toFixed(3)+'.jpg',{type:'image/jpeg'})
  await load(file)
  $('q').value=draft
  shot={source,pages:[{time}],time,session:movie.session()}
  move(pos.x,pos.y,pos.z);deviceEvent({v:1,type:'lock',locked:true,ms:performance.now()})
  $('tip').textContent='已鎖定 '+time.toFixed(2)+' 秒 · 按繼續播放返回影片'
 })()
 try{await freezing}finally{freezing=null}
}
const id=()=>crypto.randomUUID().replaceAll('-','')
function panel(tab){
 for(const [b,p] of [['inspect','qa'],['history','past'],['opt','options']]){
 $(b).classList.toggle('on',tab===b);$(p).hidden=tab!==b
 }
}
for(const b of ['inspect','history','opt'])$(b).onclick=()=>panel(b)
function frame(){
 return {n,x,y,z,anchor:anchor&&{...anchor},tilt:$('tilt').value,dx:$('dx').value,dy:$('dy').value,size:$('size').value}
}
function record(type){
 if(!ready||playing||liveMode)return
 const now=performance.now(),last=events.at(-1)
 if(type==='move'&&last?.type==='move'&&now-last.now<40)events.pop()
 const prev=events.at(-1),t=prev?prev.t+Math.min(1600,now-prev.now):0
 events.push({...frame(),type,t,now})
 if(events.length>3000)events.shift()
 $('seek').max=events.length-1;$('seek').value=events.length-1
 $('clock').textContent=((t-events[0].t)/1000).toFixed(1)+' s'
}
// Invert the same perspective, X rotation and Y rotation used by the paper plane.
function aim(){
 const rad=Math.PI/180,A=+$('tilt').value*rad,B=(x-.5)*-16*rad
 const k=Math.min(scene.clientWidth,scene.clientHeight*4/3)/640
 const U=+$('dx').value*k,V=+$('dy').value*k
 const factor=1+(V*Math.tan(A)-U*Math.tan(B)/Math.cos(A))/1400
 return [clamp(x+U/(Math.cos(B)*factor*scale*pg.w))*pg.w,
 clamp(y+(V-U*Math.sin(A)*Math.tan(B))/(Math.cos(A)*factor*scale*pg.h))*pg.h]
}
function select(){
 if(anchor)return anchor.rect
 const [u,v]=aim()
 let w=pg.w*(+$('size').value||.42),h=w*.45,l=u-w/2,t=v-h/2
 if($('size').value==='auto'){
 const hit=lines.filter(a=>u>=a.x-10&&u<=a.x+a.w+10&&v>=a.y-6&&v<=a.y+a.h+6)
 .sort((a,b)=>Math.abs(a.y+a.h/2-v)-Math.abs(b.y+b.h/2-v))[0]
 if(hit){const pad=Math.max(6,hit.h*.45);l=hit.x-pad;t=hit.y-pad;w=hit.w+2*pad;h=hit.h+2*pad}
 }
 const left=Math.max(0,l),top=Math.max(0,t)
 return pg.toDoc({x:left,y:top,w:Math.min(pg.w,l+w)-left,h:Math.min(pg.h,t+h)-top},1)
}
function draw(){
 if(!ready)return
 const W=scene.clientWidth,H=scene.clientHeight,hw=Math.min(W,H*4/3)
 if(!hw)return
 scale=Math.min(W*.92/pg.w,H*.97/pg.h)*z
 const a=x*pg.w*scale,b=y*pg.h*scale,tilt=+$('tilt').value
 Object.assign($('plane').style,{width:pg.w*scale+'px',height:pg.h*scale+'px',transformOrigin:a+'px '+b+'px',transform:'translate('+(-a)+'px,'+(-b)+'px) perspective(1400px) rotateX('+tilt+'deg) rotateY('+((x-.5)*-16)+'deg)'})
 rect=select()
 const r=pg.toView(rect,1)
 Object.assign($('target').style,{left:r.x*scale+'px',top:r.y*scale+'px',width:r.w*scale+'px',height:r.h*scale+'px'})
 $('target').classList.toggle('fixed',!!anchor)
 const hud=$('hud'),g=hud.getContext('2d');hud.style.width=hw+'px'
 g.clearRect(0,0,640,480)
 const dx=+$('dx').value,dy=+$('dy').value
 g.strokeStyle=anchor?'#ffc05f':'#32ffca';g.lineWidth=2
 g.beginPath();g.arc(320+dx,240+dy,9,0,Math.PI*2);g.stroke();g.fillStyle='#063d39';g.fillRect(318+dx,238+dy,4,4)
 const saved=boxes.find(item=>item.id===anchor?.id)?.turns.at(-1)
 if(saved){
 const summary=saved.answer.explain[0]?.text?.replace(/[$*]/g,'').replace(/\\approx\s*/g,' ≈ ').replace(/\\(ln|log|sin|cos|tan|exp|%)/g,'$1').replace(/\\times/g,'×').replace(/\\cdot/g,'·')||'已保存回答'
 g.fillStyle='#081d20e8';g.fillRect(40,380,560,78);g.fillStyle='#baffdf';g.font='18px Microsoft JhengHei, sans-serif'
 let line='',row=0
 for(const ch of summary){
 if(g.measureText(line+ch).width>520){g.fillText(line+(row?'…':''),56,411+row*27);line='';if(++row===2)break}
 line+=ch
 }
 if(line&&row<2)g.fillText(line,56,411+row*27)
 }
 $('pose').textContent=Math.round(x*100)+'%  /  '+Math.round(y*100)+'%'
 $('mode').textContent=anchor?'◆ LOCKED':'◎ HEAD GAZE'
 $('scale').textContent=Math.round(z*100)+'%'
 $('lock').textContent=anchor?'解鎖 F':'鎖定目標 F'
 $('status').textContent=(anchor?'已鎖定':'即時預覽')+' · P.'+n
 if(liveMode){$('lock').textContent='停格鎖定 F';$('status').textContent='影片 · '+lastPaint.toFixed(2)+' s';$('mode').textContent='● VIDEO'}
 if(cam.active){$('mode').textContent=cam.remote?'● PHONE':'● CAMERA';$('status').textContent=cam.remote?'手機預覽':'本機預覽'}
 const cv=$('crop'),src=$('paper'),sx=src.width/pg.w,sy=src.height/pg.h
 cv.width=Math.min(720,Math.ceil(r.w*sx));cv.height=Math.max(1,Math.round(cv.width*r.h/r.w))
 cv.getContext('2d').drawImage(src,r.x*sx,r.y*sy,r.w*sx,r.h*sy,0,0,cv.width,cv.height)
 $('context').textContent=lines.filter(q=>q.x<r.x+r.w&&q.x+q.w>r.x&&q.y<r.y+r.h&&q.y+q.h>r.y).map(a=>a.s).join(' ').slice(0,130)||'影像區域 · 送出時由模型判讀'
}
new ResizeObserver(draw).observe(scene)
function lock(){
 if(!ready||playing||ctl)return
 if(marking){cancelMark();draw();return}
 if(liveMode)return freeze()
 deviceEvent({v:1,type:'lock',locked:!anchor,ms:performance.now()})
}
function deviceEvent(event){
 if(event.v!==1||event.type!=='lock'||typeof event.locked!=='boolean'||!Number.isFinite(event.ms))return
 if(event.locked===!!anchor)return
 anchor=event.locked?{id:id(),rect:[...rect]}:null
 $('answers').replaceChildren(anchor?'已固定頁面位置，可以移動視角後再提問。':'已解除鎖定')
 draw();record('lock')
}
$('lock').onclick=lock
async function show(page,state){
 cancelMark();undo=null;$('undoArea').hidden=true
 const stamp=++version;ready=false
 const d=doc,p=await d.page(page),cv=document.createElement('canvas')
 const [layer]=await Promise.all([p.text(),p.render(cv,Math.min(2200/Math.max(p.w,p.h),3)).done])
 if(stamp!==version)return
 cv.id='paper';$('paper').replaceWith(cv)
 pg=p;text=layer;n=page;lines=text.lines.map(l=>({...p.toView(l.box,1),s:l.s}))
 anchor=null;x=.5;y=.53;z=1.25
 $('count').textContent=n+' / '+d.pages;$('prev').disabled=n===1;$('next').disabled=n===d.pages
 $('answers').textContent='鎖定準星後提問，或從閱讀紀錄接續對話。'
 ready=true;if(state)restore(state);else draw()
 record('page')
}
async function load(file,page=1,book=null){
 if(!file||ctl||playing)return
 if(isCapture&&anchor)lastCapture=getCapture()
 if(cam.active)cam.close();else cam.close(false)
 voice.close();video.pause();beforePreview=null
 const job=++loadJob
 const d=await openFile(file,limits)
 const saved=await api('doc',{sha256:d.sha256})
 if(job!==loadJob||ctl||playing){d.close();return}
 liveMode=false;shot=null;remoteId=null;isCapture=false;scene.classList.remove('live')
 $('play').disabled=$('seek').disabled=save.disabled=false
 doc?.close();doc=d;originalFile=file;boxes=(saved.doc?.boxes||[]).filter(b=>b.turns.length&&b.turns.every(t=>t.mode!=='private'));events=[]
 $('name').textContent=d.name;$('tip').textContent='';$('q').value=''
 await show(clamp(page,1,d.pages));historyList();panel('inspect')
 if(book?.time!=null&&boxes.length)$('past').firstElementChild?.click()
}
let loadJob=0
function pick(f){
 if(!f||busy())return
 cam.close();voice.close()
 if(f.type.startsWith('video/')||/\.(mp4|mov|avi|mkv|webm|m4v)$/i.test(f.name))return movie.start(f)
 movie.unlink();return load(f)
}
$('file').onchange=e=>{pick(e.target.files[0]);e.target.value=''}
$('choose').onclick=()=>$('file').click();$('sample').onclick=()=>pick(example())
document.ondragover=e=>e.preventDefault();document.ondrop=e=>{e.preventDefault();pick(e.dataTransfer.files[0])}
function flip(delta){if(cam.active)return;if(liveMode){video.currentTime=clamp(video.currentTime+delta,0,video.duration);return}if(ready&&!playing&&!ctl&&n+delta>0&&n+delta<=doc.pages)show(n+delta)}
$('prev').onclick=()=>flip(-1);$('next').onclick=()=>flip(1)
function move(u,v,zoom=z){if(!ready||playing)return;x=clamp(u);y=clamp(v);z=clamp(zoom,.65,5);draw();record('move')}
$('home').onclick=()=>move(.5,.5,1);$('plus').onclick=()=>move(x,y,z*1.2);$('minus').onclick=()=>move(x,y,z/1.2)
$('full').onclick=()=>{document.body.classList.toggle('immersive');scene.focus()}
function cancelMark(){
 marking=false;selection=null;$('manual').textContent='手動框選'
 scene.classList.remove('marking')
}
function replaceArea(area,msg){
 voice.close()
 undo=frame();$('undoArea').hidden=false
 anchor={id:id(),rect:area}
 draw();record('lock');warn(msg)
 $('answers').textContent='請核對右側裁圖，確認後可提問或稍後看。'
}
$('undoArea').onclick=()=>{
 if(busy()||!undo||liveMode)return
 const old=undo;undo=null;$('undoArea').hidden=true;restore(old);record('lock');warn('已復原先前位置')
}
$('manual').onclick=async()=>{
 if(!ready||playing||ctl||freezing)return
 if(marking){cancelMark();warn('已取消');draw();return}
 if(liveMode&&(await freeze())===false)return
 marking=true;$('manual').textContent='取消框選'
 scene.classList.add('marking');warn('在書頁上拖出範圍 · Esc 取消')
}
$('endSession').onclick=async()=>{
 if(playing||freezing||restoring)return
 if(ctl){ctl.abort();warn('已停止提問，請再按一次結束本次');return}
 cancelMark();voice.close();cam.forget();movie.unlink()
 previous=lastCapture=beforePreview=remoteId=null;isCapture=false
 $('backLock').hidden=$('endSession').hidden=true
 await load(example())
 warn('已結束 · 已存入 Reader 和待收的照片仍保留')
}
function markPoint(e){
 return {x:clamp(e.offsetX/$('paper').clientWidth)*pg.w,y:clamp(e.offsetY/$('paper').clientHeight)*pg.h}
}
function markedArea(e){
 const p=markPoint(e)
 return {x:Math.min(p.x,selection.x),y:Math.min(p.y,selection.y),w:Math.abs(p.x-selection.x),h:Math.abs(p.y-selection.y)}
}
let drag
scene.onpointerdown=e=>{if(!ready||playing)return
 if(marking){
  if(e.target!==$('paper')||!e.isPrimary||e.button!==0)return
  e.preventDefault();e.target.setPointerCapture(e.pointerId);selection={...markPoint(e),pointer:e.pointerId}
  return
 }
 scene.setPointerCapture(e.pointerId);drag={u:e.clientX,v:e.clientY,x,y}}
scene.onpointermove=e=>{
 if(selection&&selection.pointer===e.pointerId){
  const {x,y,w,h}=markedArea(e)
  Object.assign($('target').style,{left:x*scale+'px',top:y*scale+'px',width:w*scale+'px',height:h*scale+'px'})
  return
 }
 if(!drag)return
 const du=e.clientX-drag.u,dv=e.clientY-drag.v
 if(Math.hypot(du,dv)>3)drag.moved=true
 if(drag.moved)move(drag.x-du/(pg.w*scale),drag.y-dv/(pg.h*scale))
}
scene.onpointerup=e=>{
 if(selection&&selection.pointer===e.pointerId){
  const r=markedArea(e);selection=null
  if(r.w*scale<8||r.h*scale<8){draw();warn('請拖出稍大的選區');return}
  cancelMark();replaceArea(pg.toDoc(r,1),'已手動框選 · 可復原');return
 }
 if(drag&&!drag.moved)lock()
 drag=null
}
scene.onpointercancel=()=>{drag=null;selection=null;draw()}
scene.onwheel=e=>{e.preventDefault();move(x,y,z*Math.exp(-e.deltaY*.0015))}
for(const key of ['tilt','dx','dy','size'])$(key).oninput=()=>{draw();record('settings')}
$('reset').onclick=()=>{$('tilt').value=8;$('dx').value=$('dy').value=0;draw();record('settings')}
window.onkeydown=e=>{
 if(e.key==='Escape'){
  document.body.classList.remove('immersive')
  if(marking){cancelMark();draw();warn('已取消框選')}
 }
 if(/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)||!ready||e.ctrlKey||e.metaKey)return
 const step=e.shiftKey ? .04 : .006
 const action={ArrowLeft:()=>move(x-step,y),ArrowRight:()=>move(x+step,y),ArrowUp:()=>move(x,y-step),ArrowDown:()=>move(x,y+step),PageUp:()=>flip(-1),PageDown:()=>flip(1),f:lock,F:lock,Enter:()=>{if(!anchor)lock();document.body.classList.remove('immersive');panel('inspect');$('q').focus()}}[e.key]
 if(action){e.preventDefault();action()}
}
function restore(s){
 ;({x,y,z,anchor}=s)
 for(const k of ['size','tilt','dx','dy'])$(k).value=s[k]
 draw()
 const box=boxes.find(b=>b.id===anchor?.id)
 if(box)answers(box);else $('answers').textContent=anchor?'已鎖定選取範圍。':'已還原視角，鎖定後可提問。'
}
async function seek(i){
 const e=events[i];if(!e)return
 $('seek').value=i;$('clock').textContent=((e.t-events[0].t)/1000).toFixed(1)+' s'
 if(n!==e.n||!ready)await show(e.n,e);else restore(e)
}
$('seek').onchange=async()=>{if(ctl||playing)return;playing=true;try{await seek(+$('seek').value)}finally{playing=false}}
$('clear').onclick=()=>{if(!playing){events=[];record('start')}}
$('play').onclick=async()=>{
 if(playing){requestId++;return}
 if(ctl||!ready)return
 const token=++requestId
 playing=true;$('play').textContent='停止'
 try{
 for(let i=0;i<events.length;i++){
 if(i)await new Promise(ok=>setTimeout(ok,events[i].t-events[i-1].t))
 if(token!==requestId)break
 await seek(i)
 }
 }finally{playing=false;$('play').textContent='▷ 重播'}
}
function answers(box){
 const out=$('answers');out.replaceChildren()
 for(const turn of box.turns){
 const h=document.createElement('h4');h.textContent=turn.question;out.append(h)
 const div=document.createElement('div');div.innerHTML=md(boxText(turn),num=>'p.'+num);out.append(div)
 }
 out.scrollTop=out.scrollHeight
}
function historyList(){
 $('past').textContent=boxes.length?'':'本文件還沒有保存的問答。'
 for(const b of [...boxes].reverse()){
 const btn=document.createElement('button');btn.textContent='P.'+b.page+'  '+b.turns.at(-1)?.question
 btn.onclick=async()=>{
 if(ctl||playing||!ready)return
 await show(b.page)
 const r=pg.toView(b.rect,1);x=(r.x+r.w/2)/pg.w;y=(r.y+r.h/2)/pg.h
 anchor={id:b.id,rect:b.rect};draw();record('recall');panel('inspect');answers(b)
 }
 $('past').append(btn)
 }
}
async function ask(){
 voice.close()
 if(ctl){ctl.abort();return}
 if(marking)return warn('請先完成或取消框選')
 if(!ready||playing||!$('model').value)return warn('請確認模型及頁面已載入')
 const question=$('q').value.trim();if(!question)return $('q').focus()
 if(liveMode&&(await freeze())===false)return
 if(liveMode||ctl||!ready)return
 if(!anchor)lock()
 const {id,rect}=anchor, d=doc, page=n, model=$('model').value
 const ctx=boxContext(text,rect),box={id,rect,page,noTextLayer:!text.has}
 const old=boxes.find(b=>b.id===id)
 $('tip').textContent='';$('answers').textContent='KG Reader 正在讀取框選內容…'
 $('ask').textContent='停止';ctl=new AbortController()
 try{
 const image=old?undefined:await toBase64((await pg.crop(rect)).blob)
 const info={sha256:d.sha256,name:d.name,size:d.size,pages:d.pages,kind:d.kind}
 await stream('ask',{doc:info,box,image,ctx,model,question,mode:'normal'},ctl.signal,j=>{
 if(j.ask){
 const a=j.ask
 api('allow',{id:a.id,answer:confirm([a.tool,a.why,a.detail,'只允許這一次？'].join('\n'))?'yes':'no'}).catch(warn)
 }
 if(j.box){
 if(shot)archive(originalFile,shot,limits).catch(warn)
 boxes=boxes.filter(b=>b.id!==id);boxes.push(j.box);historyList();draw()
 if(anchor?.id===id)answers(j.box);else warn('已保存答案，請看閱讀紀錄')
 if($('q').value.trim()===question)$('q').value=''
 record('answer')
 }
 })
 }catch(e){$('answers').textContent=e.message}finally{ctl=null;$('ask').textContent='詢問 KG Reader ↗'}
}
const later=document.createElement('button');later.id='glassLater';later.textContent='稍後看';
later.title='保存原始選區及問題到本機收件匣，不傳給 AI';
$('lock').after(later)
later.onclick=async()=>{
 if(!ready||ctl||playing||freezing||later.disabled||marking)return
 later.disabled=true
 const question=$('q').value.trim()
 try{
  if(liveMode&&(await freeze())===false)return
  if(!anchor)lock()
  if(!anchor||!pg?.crop)throw Error('先鎖定要保存的位置')
  const source={sha:doc.sha256,name:doc.name,page:n,rect:[...anchor.rect],question,
   text:boxContext(text,anchor.rect).boxText,origin:'Glasses Studio',
   ...(shot&&{time:shot.time,frame:shot.session,sourceName:shot.source})}
  const file=originalFile,meta=shot,device=remoteId,capture=isCapture
  const {asData,keepItem,keepBook,library}=await import('../read-store.js')
  if(doc.sha256!==source.sha||n!==source.page)throw Error('書頁已變更，請重新鎖定')
  source.image=await asData((await pg.crop(source.rect)).blob)
  if(meta)await archive(file,meta,limits)
  if(capture){
   if(await keepBook(file)!==source.sha)throw Error('原圖核對失敗，未送出回執')
   if(device)source.origin='Glasses Studio · 裝置'
  }
  await keepItem(source)
  const bus=new BroadcastChannel('kgr-inbox');bus.postMessage('refresh');bus.close()
  $('tip').textContent='已存入「我的閱讀 → 收件匣」 · 未送出問題'
 }catch(e){warn(e)}finally{later.disabled=false}
}
$('ask').onclick=ask
$('q').onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&!ctl){e.preventDefault();ask()}}
$('backLock').onclick=async()=>{
 if(!previous||busy()||liveMode)return
 const target=previous,old=getCapture()
 restoring=true
 try{
  movie.unlink();await load(target.file)
  if(originalFile!==target.file)return
  remoteId=target.remoteId;isCapture=true;restore(target.pos);$('q').value=target.q
  lastCapture=target;previous=old;$('backLock').hidden=!old
 }finally{restoring=false}
}
$('regionType').onchange=async e=>{
 const kind=e.target.value,label=e.target.selectedOptions[0].text
 e.target.value=''
 if(!kind||busy()||!ready)return
 if(liveMode&&(await freeze())===false)return
 if(!ready||liveMode)return
 const [u,v]=aim(),r=region($('paper'),u/pg.w,v/pg.h,kind)
 if(!r)return warn('找不到清楚的邊界，請改用手動選區')
 cancelMark()
 replaceArea(pg.toDoc({x:r.x*pg.w,y:r.y*pg.h,w:(r.right-r.x)*pg.w,h:(r.bottom-r.y)*pg.h},1),label+'候選 · 請核對裁圖，按 F 可解鎖')
}
$('intent').onchange=e=>{
 const prompts={
  derive:'請先核對公式符號，再逐步推導，列出用到的假設。',
  translate:'請把選區翻成繁體中文，保留公式、單位和原文技術名詞。',
  lab:'請依可見接線分析這段電路的功能與訊號路徑，標出看不清楚的節點。',
  lecture:'請整理成三點課堂筆記，最後給我一道檢查理解的小題。',
  source:'請區分原文主張、推導假設與還需要查證的證據。'
 }
 const t=prompts[e.target.value];e.target.value=''
 if(t){$('q').value=[$('q').value.trim(),t].filter(Boolean).join(' ');$('q').focus()}
}
const save=document.createElement('button');save.textContent='下載原檔';save.onclick=()=>{
 const a=document.createElement('a');a.href=URL.createObjectURL(originalFile);a.download=originalFile.name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000)
}
$('name').after(save)
const channel=location.hash.slice(1)
if(/^[a-f0-9-]{36}$/.test(channel)){
 const ch=new BroadcastChannel(channel);history.replaceState(null,'',location.pathname)
 ch.onmessage=e=>{ch.close();useScope(e.data.scope||'area');load(e.data.file||example(),e.data.page)}
 ch.postMessage('ready');setTimeout(()=>{ch.close();if(!doc)warn('未收到文件，請重新開啟 PDF')},8000)
}else{
 await load(example())
}
