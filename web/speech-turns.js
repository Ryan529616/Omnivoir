import {api} from './api.js';

// Local recognition + the selected CLI's text conversation + local synthesis.
// Audio never goes to a model provider. Closing drops the short in-memory history.
export async function startSpeechTurns({call, word, ready, message, finish, context}) {
  const signal=call.controller.signal;
  const label=call.model.startsWith('claude:')?'Claude':'agy';
  const supply=await api('voice/local',{},signal);
  if(signal.aborted)return;
  if(!supply.available) {finish(word('這台 Reader 缺少本機語音辨識元件。','Local speech recognition is unavailable.'));return;}
  const ctx=new AudioContext({sampleRate:16000}), synth=window.speechSynthesis;
  let turn, blocked=false, lastText='', playback, utterance, sequence=0, cooldown=0;
  let frames=[], pre=[], silence=0, voiced=0, hits=0, floor=110;
  const history=[];
  function reset() {frames=[];pre=[];silence=voiced=hits=0;}
  const listening=()=>message(label+word(' · 聆聽中',' · Listening'));
  function interrupt() {
    sequence++;
    turn?.abort(); turn=null;
    if(utterance) {utterance=null;synth?.cancel();}
    if(playback){playback.onended=null;playback.stop();playback=null;}
    blocked=false;
  }
  function dispose() {interrupt();reset();ctx.close().catch(()=>{});}
  signal.addEventListener('abort',dispose,{once:true});
  await ctx.audioWorklet.addModule('/voice-mic.js');
  if(signal.aborted)return;
  const source=ctx.createMediaStreamSource(call.media);
  const capture=new AudioWorkletNode(ctx,'lesson-microphone',{channelCount:1,channelCountMode:'explicit'});
  source.connect(capture);capture.connect(ctx.destination);
  synth?.getVoices();
  const normal=s=>s.replace(/[^\p{L}\p{N}]/gu,'');
  function say(reply,seq,tracks,opts) {
    const voices=synth?.getVoices().filter(v=>v.localService) || [];
    const parts=[];
    // Keep numbers with their phrase and punctuation with the preceding voice.
    let lang='',part='';
    for(const c of reply.normalize('NFC').replace(/https?:\/\/\S+|[*#_]/g,'')){
      const kind=/\p{Script=Hangul}/u.test(c)?'ko':/\p{Script=Latin}/u.test(c)?'en':/\p{Script=Han}/u.test(c)?'zh':'';
      if(part.length>=160 || (kind && lang && kind!==lang)){
        parts.push([lang||'zh',part]);part='';lang='';
      }
      lang=kind||lang;part+=c;
    }
    if(part)parts.push([lang||'zh',part]);
    let skipped=false;
    async function next(){
      if(signal.aborted||sequence!==seq)return;
      utterance=null;playback=null;
      while(parts.length) {
        const [lang,raw]=parts.shift(),s=raw.trim();
        if(!/[\p{L}\p{N}]/u.test(s))continue;
        const local=voices.find(v=>v.lang.toLowerCase().startsWith(lang));
        const clip=lang==='ko' && tracks?.find(item=>item?.text && normal(item.text)===normal(s));
        for(const source of [clip?.mp3, supply.speaker && lang!=='zh' && 'tts']){
          if(!source)continue;
          try {
            const audio=source==='tts'?(await api('voice/synthesize',{text:s,lang},opts)).wav:source;
            const buffer=await ctx.decodeAudioData(Uint8Array.from(atob(audio),c=>c.charCodeAt(0)).buffer);
            if(signal.aborted||seq!==sequence)return;
            playback=ctx.createBufferSource();playback.buffer=buffer;playback.connect(ctx.destination);
            playback.onended=next;playback.start();return;
          } catch {if(signal.aborted||seq!==sequence)return;}
        }
        if(!local){skipped=true;continue;}
        const u=utterance=new SpeechSynthesisUtterance(s);
        u.lang=local.lang;u.voice=local;u.onend=next;u.onerror=()=>{skipped=true;next();};
        try{synth.speak(u);return;}catch{skipped=true;utterance=null;}
      }
      blocked=false;cooldown=7;reset();
      if(skipped)message(label+word(' · 聆聽中，部分語言無本機語音，請看文字。',' · Listening. Some voices are unavailable.'));
      else listening();
    }
    next();
  }
  async function respond(parts) {
    interrupt(); blocked=true;
    const seq=sequence;
    turn=new AbortController();
    const opts=turn.signal;
    try {
      message(label+word(' · 辨識中',' · Transcribing'));
      const buffer=new Int16Array(parts.length*512);
      parts.forEach((f,i)=>buffer.set(f,i*512));
      const bytes=new Uint8Array(buffer.buffer);let raw='';
      for(let i=0;i<bytes.length;i+=8192)raw+=String.fromCharCode(...bytes.subarray(i,i+8192));
      const {text}=await api('voice/transcribe',{pcm:btoa(raw)},opts);
      if(seq!==sequence)return;
      if(!text){blocked=false;listening();return;}
      lastText=text;call.caption(text,'');message(label+word(' · 回答中',' · Thinking'));
      const {excerpt,tracks}=context();
      const {reply}=await api('voice/turn',{model:call.model,question:text,history,excerpt},opts);
      if(seq!==sequence)return;
      history.push({user:text,reply});if(history.length>8)history.shift();
      call.caption(lastText,reply);message(label+word(' · 朗讀中',' · Speaking'));say(reply,seq,tracks,opts);
    } catch(e) {
      if(seq===sequence&&!signal.aborted)finish(label+' · '+(e.message||word('語音回合失敗','Voice turn failed')));
    }
  }
  capture.port.onmessage=({data:f})=>{
    if(signal.aborted||!call.mic.enabled||cooldown>0){reset();if(cooldown>0)cooldown--;return;}
    let power=0;for(const x of f)power+=x*x;
    const rms=Math.sqrt(power/f.length);
    const loud=rms>Math.max(blocked?980:340,floor*3);
    if(!frames.length){
      if(!loud)floor=.96*floor+.04*Math.min(500,rms);
      pre.push(f);if(pre.length>9)pre.shift();
      hits=loud?hits+1:0;
      if(hits<(blocked?6:3))return;
      if(blocked)interrupt();
      frames=pre;pre=[];voiced=hits;hits=0;message(label+word(' · 收音中',' · Hearing you'));
    }else{
      frames.push(f);
      if(loud){voiced++;silence=0;}else silence++;
    }
    // Leave room for a learner to search for a word between phrases.
    if(silence>=40||frames.length>=900){
      const finished=frames,send=voiced>=6;
      reset();if(send)respond(finished);else listening();
    }
  };
  await ctx.resume();
  if(!signal.aborted){ready();listening();}
}
