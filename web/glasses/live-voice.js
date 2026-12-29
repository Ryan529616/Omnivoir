const $=id=>document.getElementById(id)
export function localVoice({api,aiOff,warn,answer,controls=$,onStart,onFinish,onText,maxMs=25000,onState=()=>{}}){
 const $=controls
 let active,reading
 const stop=()=>{
  if(reading){reading=null;window.speechSynthesis?.cancel()}
  $('listen').classList.remove('on');$('listen').textContent='朗讀'
 }
 function release(s){
  s.stream?.getTracks().forEach(t=>t.stop());s.stream=null
  clearTimeout(s.timer)
  if(s.audio){s.audio.close().catch(()=>{});s.audio=null}
  if(s.capture){s.capture.port.onmessage=null;s.capture.disconnect();s.capture=null}
 }
 function close(){
  stop()
  if(active){active.controller.abort();release(active);active=null}
  $('mic').textContent='本機口述';onState(false)
 }
 async function transcribe(s){
  if(active!==s||!s.recording)return
  s.recording=false;release(s);$('mic').textContent='取消辨識'
  try{
   onFinish?.()
   if(s.frames.length<8)throw Error('聲音太短，請再試一次')
   const pcm=new Int16Array(s.frames.length*512)
   s.frames.forEach((frame,i)=>pcm.set(frame,512*i))
   const bytes=new Uint8Array(pcm.buffer);let raw=''
   for(let i=0;i<bytes.length;i+=8192)raw+=String.fromCharCode(...bytes.subarray(i,i+8192))
   const r=await api('voice/transcribe',{pcm:btoa(raw),language:'zh'},s.controller.signal)
   if(active!==s)return
   if(!r.text?.trim())throw Error('沒有聽清楚，請再試一次')
   if(onText)onText(r.text.trim())
   else{
    $('q').value=[$('q').value.trim(),r.text.trim()].filter(Boolean).join(' ')
    warn('已加入草稿，確認後才送出')
   }
  }catch(e){if(active===s)warn(e)}finally{if(active===s)close()}
 }
 $('mic').onclick=async()=>{
  if(active?.recording)return transcribe(active)
  if(active)return close()
  if(aiOff())return
  stop()
  const s=active={controller:new AbortController(),frames:[]}
  $('mic').textContent='取消口述';onState(true)
  try{
   const supply=await api('voice/local',{},s.controller.signal)
   if(active!==s)return
   if(!supply.available)throw Error('缺少 Reader 本機辨識元件，請用鍵盤輸入')
   const stream=await navigator.mediaDevices.getUserMedia({audio:true,video:false})
   if(active!==s){stream.getTracks().forEach(t=>t.stop());return}
   s.stream=stream
   const ctx=s.audio=new AudioContext({sampleRate:16000})
   await ctx.audioWorklet.addModule('/voice-mic.js')
   if(active!==s)return
   const node=s.capture=new AudioWorkletNode(ctx,'lesson-microphone',{channelCount:1,channelCountMode:'explicit'})
   node.port.onmessage=e=>{if(s.frames.length<780)s.frames.push(e.data)}
   ctx.createMediaStreamSource(stream).connect(node);node.connect(ctx.destination)
   onStart?.()
   s.recording=true;$('mic').textContent='完成口述'
   s.timer=setTimeout(()=>transcribe(s),maxMs)
   stream.getAudioTracks()[0].onended=()=>{if(active===s)close()}
  }catch(e){if(active===s){close();warn(e.name==='NotAllowedError'?'未授權麥克風，請用鍵盤輸入':e)}}
 }
 const synth=window.speechSynthesis
 synth?.getVoices()
 $('listen').onclick=()=>{
  if(reading)return stop()
  const text=answer()||$('q').value.trim()
  if(!text)return warn('沒有可朗讀的回答或問題')
  const lang=/[\u3400-\u9fff]/.test(text)?'zh':'en'
  const voice=synth?.getVoices().filter(v=>v.localService&&v.lang.startsWith(lang)).sort((a,b)=>Number(b.lang==='zh-TW')-Number(a.lang==='zh-TW'))[0]
  if(!voice)return warn('裝置沒有對應的本機朗讀聲音')
  close()
  const u=reading=new SpeechSynthesisUtterance(text.slice(0,480))
  u.voice=voice;u.lang=voice.lang;u.onend=u.onerror=()=>{if(reading===u)stop()}
  $('listen').textContent='停止';$('listen').classList.add('on')
  synth.speak(u)
 }
 document.addEventListener('visibilitychange',()=>{if(document.hidden)close()})
 window.addEventListener('pagehide',close)
 window.addEventListener('keydown',e=>{if(e.key==='Escape')close()})
 return {close}
}
