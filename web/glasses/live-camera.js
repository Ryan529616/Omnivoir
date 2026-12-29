import {reference,locate} from './reading-map.js'
const $=id=>document.getElementById(id)
export function camera({begin,render,stop,point,follow,busy,warn,capture}){
 const local=document.createElement('video')
 local.muted=true;local.playsInline=true
 let v=local,phone
 async function listCameras(){
  const selector=$('cameraSource'),last=selector.value
  const devices=await navigator.mediaDevices?.enumerateDevices()||[]
  selector.replaceChildren(new Option('系統預設相機',''))
  for(const d of devices.filter(d=>d.kind==='videoinput'&&d.deviceId))selector.add(new Option(d.label||'相機 '+selector.length,d.deviceId))
  if([...selector.options].some(o=>o.value===last))selector.value=last
 }
 $('refreshCameras').onclick=()=>listCameras().catch(warn)
 $('opt').addEventListener('click',()=>listCameras().catch(warn))
 let token=0,stream,active=false,timer,pending=false,ref,lost=false,tick=0,ring=[],stored
 const clear=()=>{
  ref=null;lost=false
  $('follow').textContent='追蹤這裡';$('follow').classList.remove('on')
  $('scene').classList.remove('missing')
 }
 const close=(restore=true)=>{
  ++token;pending=false;clearTimeout(timer)
  stream?.getTracks().forEach(t=>t.stop());stream=null
  phone?.close();local.pause();local.srcObject=null;v=local
  const was=active;active=false;ring=[];clear()
  $('camera').textContent='開相機';$('camera').classList.remove('on')
  $('previousFrame').disabled=true;$('liveBar').hidden=true
  if(was&&restore)stop()
 }
 const fail=(msg)=>{close();warn(msg)}
 function run(id){
  if(id!==token||!active)return
  try{
   if(v!==local&&performance.now()-v.received>3600)return fail('已超過 3 秒未收到新畫面，請重新配對')
   if(v.readyState>=2){
    const now=performance.now()
    render(v)
    if(ref&&!lost&&now-tick>120){
     tick=now
     const pos=locate($('paper'),ref)
     if(pos)follow(pos)
     else{
      lost=true;$('scene').classList.add('missing');$('follow').textContent='重新對準'
      warn('追蹤中斷，請先重新對準或取消追蹤')
     }
    }
    if(!ring.length||now-ring.at(-1).at>=360){
     const c=document.createElement('canvas'),k=Math.min(1,1100/Math.max(v.videoWidth,v.videoHeight))
     c.width=Math.round(v.videoWidth*k);c.height=Math.round(v.videoHeight*k)
     c.getContext('2d').drawImage(v,0,0,c.width,c.height)
     ring.push({c,at:now,p:point(),lost})
     ring=ring.filter(r=>now-r.at<=4200).slice(-12)
     $('previousFrame').disabled=!ring.some(r=>now-r.at>=1900&&!r.lost)
    }
   }
   timer=setTimeout(()=>run(id),72)
  }catch{fail('無法讀取畫面，已關閉相機')}
 }
 async function open(){
  if(active||pending){close();return}
  if(busy())return warn('請先完成目前操作')
  if(!navigator.mediaDevices?.getUserMedia)return warn('此環境無法使用相機')
  const id=++token
  pending=true;$('camera').textContent='取消開啟'
  try{
   const device=$('cameraSource').value
   const media=await navigator.mediaDevices.getUserMedia({video:{...(device?{deviceId:{exact:device}}:{facingMode:{ideal:'environment'}}),width:{ideal:1920},height:{ideal:1080}},audio:false})
   if(id!==token||document.hidden||busy()){
    media.getTracks().forEach(t=>t.stop())
    if(id===token)close()
    return
   }
   stream=media;v.srcObject=media
   media.getVideoTracks()[0].onended=()=>{if(id===token)fail('相機已中斷')}
   timer=setTimeout(()=>{if(id===token)fail('相機沒有畫面')},8000)
   await v.play()
   if(id!==token)return
   clearTimeout(timer)
   if(busy()||!v.videoWidth)return close()
   pending=false;active=true;begin()
   $('camera').textContent='關相機';$('camera').classList.add('on')
   $('liveBar').hidden=false;$('findAgain').hidden=!stored
   run(id)
  }catch(e){if(id===token)fail(e.name==='NotAllowedError'?'未取得相機權限，可改匯入相片':'相機無法使用，請確認裝置或權限')}
 }
 function startTracking(find){
  if(!active)return
  if(ref&&!lost&&!find){clear();warn('已取消追蹤');return}
  clear()
  const p=point()
  if(find){
   const cur={...stored},pos=locate($('paper'),cur,true)
   if(!pos)return warn('找不到上次選區，請手動對準')
   ref=cur;follow(pos)
  }else ref=reference($('paper'),p.x,p.y)
  if(!ref)return warn('這裡的特徵不足，請靠近有字或線條的地方')
  $('follow').textContent='取消追蹤';$('follow').classList.add('on');warn('正跟隨書頁 · 停格後請核對選區')
 }
 async function snap(past=false){
  if(!active||!v.videoWidth)throw Error('相機尚未就緒')
  if(v!==local&&performance.now()-v.received>2200)throw Error('手機影像已過期，請等候新畫面')
  if(!past&&lost)throw Error('請按「重新對準」再鎖定')
  const now=performance.now(),r=past?ring.filter(t=>!t.lost&&now-t.at>=1750&&now-t.at<4200).at(-1):null
  if(past&&!r)throw Error('還沒有可用的較早畫面')
  const p=r?r.p:point(),c=r?r.c:document.createElement('canvas')
  if(!r){c.width=v.videoWidth;c.height=v.videoHeight;c.getContext('2d').drawImage(v,0,0)}
  stored=reference(c,p.x,p.y);close(false)
  const blob=await new Promise(ok=>c.toBlob(ok,'image/jpeg',.96))
  if(!blob){stop();throw Error('畫面擷取失敗')}
  return {file:new File([blob],'Live-'+Date.now()+'.jpg',{type:'image/jpeg'}),p,age:r?(now-r.at)/1000:0}
 }
 $('camera').onclick=open
 $('follow').onclick=()=>startTracking(false)
 $('findAgain').onclick=()=>startTracking(true)
 $('previousFrame').onclick=()=>capture(true)
 $('endLive').onclick=()=>close()
 window.addEventListener('pagehide',()=>{stored=null;close()})
 document.addEventListener('visibilitychange',()=>{if(document.hidden)close()})
 window.addEventListener('keydown',e=>{if(e.key==='Escape'&&(active||pending||$('linkPhone')?.open))close()})
 return {close,snap,get remote(){return v!==local},get active(){return active},get pending(){return pending},forget(){stored=null;close()}}
}
