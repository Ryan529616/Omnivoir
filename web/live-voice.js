import { api, stream } from './api.js';
import { startSpeechTurns } from './speech-turns.js';

// ChatGPT voice via the local Codex app server. Reader passes the WebRTC
// offer/answer; media travels over the peer connection, never the lesson store.
// `local`: the parts that turn speech into text for the other models are on this computer.
export function setupLiveVoice({local,word,excerpt,stop,activePage,tracks,selected}) {
  let session;
  const bar=document.createElement('div');
  bar.className='call-switch';
  const dial=document.createElement('button');
  dial.id='bVoice';dial.type='button';
  dial.innerHTML='<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 10v4M7.5 6v12M12 3v18M16.5 7v10M21 10v4"/></svg><span></span>';
  const label=word('語音','Voice');
  let sent='';
  const state=(s,on)=>{
    dial.lastChild.textContent=s;dial.setAttribute('aria-pressed',String(on));
    dial.setAttribute('aria-label',s);dial.title=on?word('按一下結束語音，釋放麥克風','End call and release microphone'):!local?word('用 ChatGPT 即時語音交談。','Talk to ChatGPT live.')+sent:word('用所選模型交談。Codex 使用即時語音，Claude 和 agy 只接收本機辨識後的文字。語言小刊會附本頁文字。','Talk to the selected model. Codex uses live audio. Claude and agy receive transcribed text only. Language issues include this page.');
  };
  state(label,false);
  dial.onclick=()=>{if(session)end(closed);else start();};
  const mute=document.createElement('button');mute.type='button';mute.id='bVoiceMute';
  mute.onclick=()=>{
    if (!session?.mic) return;
    session.mic.enabled = !session.mic.enabled;
    mute.textContent = session.mic.enabled ? word('靜音','Mute') : word('解除靜音','Unmute');
    mute.setAttribute('aria-pressed',String(!session.mic.enabled));
  };
  const status=document.createElement('div'); status.setAttribute('role','status');status.className='voice-info';
  let notice;
  function message(text,ms=0) {
    clearTimeout(notice);status.textContent=text;
    if(ms)notice=setTimeout(()=>{status.textContent='';},ms);
  }
  const box=document.querySelector('#ask .box'), input=box.querySelector('#q');
  const line=document.createElement('div');line.className='voice-entry';
  const caption=document.createElement('div');caption.className='voice-caption';
  const showTurn=(question,answer)=>{
    caption.replaceChildren();
    for(const text of [question,answer])if(text){
      const p=document.createElement('p');p.textContent=text;caption.append(p);
    }
    caption.scrollTop=caption.scrollHeight;
  };
  bar.append(mute,dial); input.before(caption,line);line.append(input,bar);line.after(status);
  const fits=()=>{bar.hidden=!local&&!session&&!selected().startsWith('codex:');};
  document.getElementById('mdl').addEventListener('change',()=>{end();fits();});
  function connected(call){
    if(call!==session)return;
    clearTimeout(call.timer);
    if(!call.connected){call.connected=true;call.mic.enabled=true;mute.hidden=false;mute.textContent=word('靜音','Mute');mute.setAttribute('aria-pressed','false');}
    state(word('掛斷','Hang up'),true);
  }
  mute.hidden = true;
  function end(reason='') {
    const old=session; if(!old)return;
    session=null;
    clearTimeout(old.timer);clearTimeout(old.disconnect);
    old.controller.abort();
    for (const track of old.media?.getTracks() || []) track.stop();
    old.peer?.close();
    if (old.player) { old.player.pause(); old.player.srcObject=null; }
    mute.hidden=true; caption.replaceChildren(); state(label,false);message(reason,5000);
  }
  const noMic = word('用不到麥克風。請在系統設定裡允許 KG Reader 使用麥克風，再試一次。','No access to the microphone. Allow it for KG Reader in the system settings and try again.');
  const cannot = word('即時語音連線失敗，請確認 Codex 版本和帳號支援。仍可逐輪練習。','Live voice failed. Check Codex and account support, or use turn-based practice.');
  const restart = word('請重開更新後的 Reader 以載入即時語音服務。','Restart the updated Reader to load voice support.');
  const closed = word('對話已結束，麥克風已釋放。','Call ended. Microphone released.');
  const errorText = e => e?.code==='none'?restart:e?.code==='voice-auth'?word('請先用 ChatGPT 帳號登入 Codex。','Sign in to Codex with ChatGPT.'):cannot;
  async function start() {
    const model=selected();
    if (!/^(claude|gemini|codex):[\w.-]{1,60}$/.test(model)){message(word('請先選擇可用的模型。','Select an available model first.'),4500);return;}
    const localFailure = word('本機語音啟動失敗，請確認 Reader 的語音元件和麥克風。','Check your microphone and the local speech runtime.');
    if (!navigator.mediaDevices?.getUserMedia) {message(noMic,6000);return;}
    if ((model.startsWith('codex:') && !window.RTCPeerConnection)) {message(model.startsWith('codex:') ? cannot : localFailure,6000);return;}
    stop();
    const call=session={controller:new AbortController(),model,caption:showTurn,excerpt:String(excerpt()||'').slice(0,3500),page:activePage()};
    state(word('取消','Cancel'),true);
    message(word('等候麥克風授權…','Waiting for microphone permission…'));
    call.timer=setTimeout(()=>{if(session===call)end(cannot);},50000);
    try {
      const media=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true},video:false});
      if(session!==call){media.getTracks().forEach(t=>t.stop());return;}
      call.media=media;
      const mic=call.mic=media.getAudioTracks()[0];mic.enabled=false;
      mic.onended=()=>{if(session===call)end(closed);};
      if (!model.startsWith('codex:')) {
        message(word('啟動本機語音辨識…','Starting local speech recognition…'));
        await startSpeechTurns({call,word,ready:()=>connected(call),message,finish:reason=>{if(session===call)end(reason);},
          context:()=>{
            const text=String(excerpt()||'');
            return {excerpt:text?('Page '+activePage()+'\n'+text).slice(0,3500):'',tracks:text?tracks():[]};
          }});
        return;
      }
      message(word('檢查 Codex 中，麥克風暫時靜音。','Checking Codex. Microphone muted.'));
      const check = await api('voice/check',{},call.controller.signal);
      if(session!==call)return;
      if(!check.available)return end(cannot);
      const peer=call.peer=new RTCPeerConnection();
      const player=call.player=new Audio();
      peer.ontrack=e=>{
        if(session!==call)return;
        player.srcObject=e.streams[0] || new MediaStream([e.track]);
        player.play().catch(()=>{if(session===call)end(word('無法播放通話音訊，已掛斷。','Audio playback blocked. Call ended.'));});
      };
      peer.onconnectionstatechange=()=>{
        if(session!==call)return;
        clearTimeout(call.disconnect);
        if(peer.connectionState==='connected'){
          connected(call);
          message(call.excerpt ? word('通話中，已帶入小刊第 ','Using lesson page ')+call.page+word(' 頁文字。','.') : word('通話中，未附文件。','Live. No document shared.'),4000);
        } else if(peer.connectionState==='disconnected'){
          call.disconnect=setTimeout(()=>{if(session===call)end(cannot);},5000);
        } else if(['failed','closed'].includes(peer.connectionState))end(cannot);
      };
      message(word('正在連線，麥克風暫時靜音。','Connecting. Microphone muted.'));
      peer.addTrack(mic,media); peer.createDataChannel('oai-events');
      await peer.setLocalDescription(await peer.createOffer());
      if(session!==call)return;
      await stream('voice/session',{sdp:peer.localDescription.sdp,excerpt:call.excerpt},call.controller.signal,msg=>{
        if(session!==call || !msg.sdp)return;
        peer.setRemoteDescription({type:'answer',sdp:msg.sdp}).catch(()=>{if(session===call)end(cannot);});
      });
      if(session===call)end(closed);
    } catch(e) {
      if(session===call)end(e.name==='NotAllowedError' ? noMic : model.startsWith('codex:') || e.code==='none' ? errorText(e) : localFailure);
    }
  }
  window.addEventListener('pagehide',()=>end()); fits();
  return {end,active:()=>!!session,changed:()=>{if(session && selected()!==session.model)end(closed);fits();}};
}
