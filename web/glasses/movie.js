import {volumes,relink} from './books.js'
const $=id=>document.getElementById(id)
function goReader(link){
 if(parent===window)return window.open(link.href,'_blank','noopener')
 const params=new URL(link.href).searchParams
 parent.postMessage({type:'return-to-reader',sha:params.get('scan'),n:Number(params.get('p'))},location.origin)
}
if(parent!==window){
 document.querySelector('header a').onclick=e=>{e.preventDefault();parent.postMessage({type:'return-to-reader'},location.origin)}
 $('kgbook').onclick=e=>{e.preventDefault();goReader($('kgbook'))}
}
export function movies({limits,live,freeze,open,busy,warn}){
 const v=$('video'),layout=$('layout')||{}
 let current=null,url=null,pending=false,ticket=0,session=null
 const status=msg=>{$('job').hidden=false;$('progress').textContent=msg}
 const download=(blob,name)=>{
 const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000)
 }
 function unlink(){
 ticket++;v.pause();v.removeAttribute('src');v.load();if(url)URL.revokeObjectURL(url);url=null
 current=null;session=null;$('strip').hidden=true;v.onloadeddata=v.onerror=null
 }
 function use(blob){
 if(url)URL.revokeObjectURL(url)
 v.src=url=URL.createObjectURL(blob)
 }
 async function start(file){
 if(pending){warn('上一部影片仍在重建，請等候完成');return}
 unlink();current=file;session=crypto.randomUUID();const token=ticket,run=session
 $('read').textContent='讀重建書';$('grab').disabled=true
 $('strip').hidden=false;$('read').hidden=$('kgbook').hidden=true
 layout.disabled=true;pending=true
 status('本機讀取 · '+file.name)
 try{
 use(file)
 const playable=await new Promise(ok=>{
 const done=val=>{clearTimeout(timer);v.onloadeddata=v.onerror=null;ok(val)}
 const timer=setTimeout(()=>done(false),5500)
 v.onloadeddata=()=>done(true);v.onerror=()=>done(false)
 })
 if(token!==ticket)return
 if(playable)v.play().catch(()=>{})
 else v.onloadeddata=()=>{v.onloadeddata=null;if(token===ticket)v.play().catch(()=>{})}
 status(playable?'可以停格提問 · '+file.name:'還沒有畫面，可能是瀏覽器不支援的格式 · '+file.name)
 }catch(e){
 status(e.message)
 if(e.pdf){$('read').hidden=false;$('read').textContent='另存 PDF';$('read').onclick=()=>download(e.pdf,e.pdf.name)}
 }finally{pending=false;layout.disabled=false}
 }
 function read(book,page=1){
 if(busy())return warn('請先結束提問或重播')
 if(book.name.endsWith('.pdf')&&book.handle!==book.reference){
  $('kgbook').href='/?scan='+book.sha+'&p='+page
 }
 v.pause();$('shelf').close();book.handle.getFile().then(f=>open(f,page,book)).catch(warn)
 }
 function tick(){
 if(!v.paused&&!v.ended&&current){live(v);raf=requestAnimationFrame(tick)}
 }
 let raf
 v.onplay=()=>{if(busy()){v.pause();return}cancelAnimationFrame(raf);tick()}
 v.onseeked=()=>{if(current&&!busy())live(v)}
 v.onloadedmetadata=()=>{$('grab').disabled=false}
 $('resume').onclick=()=>{if(v.ended)v.currentTime=0;v.play().catch(warn)}
 $('grab').onclick=()=>freeze()
 $('closeShelf').onclick=()=>$('shelf').close()
 $('library').onclick=async()=>{
 const root=$('volumes');root.replaceChildren()
 $('shelf').showModal()
 const books=await volumes()
 if(!books.length)root.textContent='提問過的影片畫面會出現在這裡。'
 for(const book of books){
 const div=document.createElement('div');div.className='volume'
 function element(tag,label){const e=document.createElement(tag);e.textContent=label;div.append(e);return e}
 element('strong',book.name)
 element('button','模擬閱讀').onclick=()=>read(book)
 const a=element('a','KG Reader ↗');a.href='/?scan='+book.sha;a.target='_blank';a.rel='noopener'
 a.onclick=async e=>{e.preventDefault();await relink(book);goReader(a)}
 element('button','下載').onclick=async()=>download(await book.handle.getFile(),book.name)
 if(book.reference){
 element('button','下載未修補畫面').onclick=async()=>download(await book.reference.getFile(),'參考影格-'+book.name)
 element('small','近距閱讀記錄的是可見範圍。左右可能重疊，未入鏡處不補字。選取下方時間可分別看重建和未校正畫面。')
 }
 element('small',new Date(book.at).toLocaleString()+' · '+book.pages.length+' 頁 · '+book.source)
 const details=element('details',''),summary=document.createElement('summary')
 summary.textContent='頁面與來源時間';details.append(summary)
 for(const [i,p] of book.pages.entries()){
 const row=document.createElement('button')
 const flags={partial_view:'局部視野',fused_review:'融合待核對',possible_occlusion:'可能遮擋',short_hold:'停留短',gutter_uncertain:'書脊不確定',weak_ocr:'辨識信心低',repeated_glyph:'重複字元',finger_may_cover_text:'可能遮字'}
 const cause=(p.flags||[]).map(f=>flags[f]).filter(Boolean).join('、')
 row.textContent='P.'+(i+1)+' · '+p.time.toFixed(2)+'s '+(p.side||'')+(p.review?' ⚠ '+(cause||'待複查'):'')+(p.chars!=null?' · '+p.chars+' 字':'')
 row.onclick=()=>read(book,i+1);details.append(row)
 if(book.name.endsWith('.pdf')){
 const link=document.createElement('a');link.textContent='Reader ↗';link.href='/?scan='+book.sha+'&p='+(i+1);link.target='_blank';link.rel='noopener'
 link.onclick=async e=>{e.preventDefault();await relink(book);goReader(link)};details.append(link)
 }
 if(book.reference&&p.evidence){
 const orig=document.createElement('button');orig.textContent='看原圖'
 orig.onclick=()=>read({...book,handle:book.reference},i+1);details.append(orig)
 const {curve,fusion,replaced,frames}=p.evidence
 const label=document.createElement('small')
 const donors=[...new Set(fusion.flatMap(f=>[f.from,f.confirmedBy]))]
 label.textContent=frames+' 幀候選 · '+(curve.applied?'文字行校正':'保留幾何')+(fusion.length?' · 替換 '+replaced+'% · 來源及交叉核對 '+donors.join(' / ')+' 秒':' · 未替換像素')
 label.style.display='block';details.append(label)
 }
 if(session&&session===book.session){
 const jump=document.createElement('button');jump.textContent='▶ 回到影片'
 jump.onclick=()=>{if(busy())return;v.pause();v.currentTime=p.time;$('shelf').close()}
 details.append(jump)
 }
 }
 if(book.session&&!book.time&&book.name.endsWith('.pdf')){
 for(const q of books.filter(q=>q.session===book.session&&q.time!=null)){
 const button=element('button','查看 '+q.time.toFixed(2)+'s 的提問')
 button.onclick=()=>read(q)
 }
 }
 root.append(div)
 }
 }
 return {start,unlink,source:()=>current,session:()=>session}
}
