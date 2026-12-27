import { stopListening } from './listening.js';
import { setupLiveVoice } from './live-voice.js';
import { has } from './prefs.js';

// An optional turn-based companion to the existing lesson chat. Only the ordinary
// submit button sends a turn. No permission on load, and no audio stored here.
export function setupPractice({input, open, latest, active, excerpt, activePage, tracks, selected}) {
  const panel = document.createElement('div');
  panel.className = 'practice-voice'; panel.hidden = true;
  const en = document.documentElement.lang.startsWith('en');
  const word = (zh,eng) => en ? eng : zh;
  const nativeWindows = !!window.chrome?.webview;
  const Recognition = !nativeWindows && (window.SpeechRecognition || window.webkitSpeechRecognition);
  const synth = window.speechSynthesis;
  const help = word('焦點在輸入框時，可用系統聽寫（Windows 按 Win + H）。確認文字後再送出。','Use system dictation in the text box (Win + H on Windows). Review before sending.');
  let rec, speaking, readBack = false;
  function control(name,click) {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = name;
    b.onclick = click; panel.append(b); return b;
  }
  const status = document.createElement('small'); status.setAttribute('role','status');
  function stop() {
    const last = rec; rec = null; last?.abort();
    if (speaking) { speaking = null; synth?.cancel(); }
    mic.textContent = startLabel;
  }
  function close() {
    stop(); panel.hidden = true; readBack = false; auto.setAttribute('aria-pressed','false');
  }
  const lang = document.createElement('select');
  lang.setAttribute('aria-label',word('辨識語言','Recognition language'));
  for (const [code,name] of [['zh-TW','中文'],['ko-KR','한국어'],['en-US','English']]) lang.add(new Option(name,code));
  if (Recognition) panel.append(lang);
  const startLabel = Recognition ? word('開始聽寫','Dictate') : word('系統聽寫','Dictation');
  const mic = control(startLabel, () => {
    if (rec) { rec.stop(); return; }
    stopListening(); stop(); input.focus();
    if (!Recognition) { status.textContent = help; return; }
    try {
      const r = rec = new Recognition(); r.lang = lang.value; r.continuous = true;
      r.onresult = e => {
        if (r !== rec || panel.hidden || !active()) return;
        for (let i=e.resultIndex;i<e.results.length;i++) if (e.results[i].isFinal) {
          const text = e.results[i][0].transcript.trim();
          const room = input.maxLength - input.value.length;
          if (room > 0) input.setRangeText(((input.value ? ' ' : '')+text).slice(0,room),input.value.length,input.value.length,'end');
        }
        input.dispatchEvent(new Event('input',{bubbles:true}));
      };
      r.onerror = () => { if (rec === r) { stop(); status.textContent = help; } };
      r.onend = () => { if (rec === r) { rec = null; mic.textContent = startLabel; status.textContent = word('已停止聽寫，請先核對文字。','Stopped. Review your text.'); } };
      r.start(); mic.textContent = word('結束聽寫','Finish'); status.textContent = word('聽寫中，請在送出前結束聽寫。','Listening. Finish dictation before sending.');
    } catch { stop(); status.textContent = help; }
  });
  function speak() {
    stopListening(); stop();
    const answer = latest();
    if (!answer) { status.textContent=word('等老師回答後即可朗讀。','Wait for a reply first.'); return; }
    if (!synth) { status.textContent=word('此裝置不支援朗讀。','Speech is unavailable.'); return; }
    // Only local voices. Keep words in the right language even for bilingual feedback.
    const parts = String(answer).replace(/https?:\/\/\S+|[*#_`]/g,'').slice(0,1200).match(/[가-힣ㄱ-ㅎㅏ-ㅣ]+(?: +[가-힣ㄱ-ㅎㅏ-ㅣ]+)*|[a-zA-Z]+(?:[ '’-]+[a-zA-Z]+)*|[^가-힣ㄱ-ㅎㅏ-ㅣa-zA-Z]+/gu) || [];
    const voices = synth.getVoices().filter(v => v.localService);
    let skipped = false;
    status.textContent = word('朗讀中','Speaking');
    function next() {
      while (parts.length) {
        const s = parts.shift().trim(); if (!/[\p{L}\p{N}]/u.test(s)) continue;
        const code = /[가-힣ㄱ-ㅎㅏ-ㅣ]/.test(s) ? 'ko' : /[a-zA-Z]/.test(s) ? 'en' : 'zh';
        const voice = voices.find(v => v.lang.toLowerCase().startsWith(code));
        if (!voice) { skipped=true; continue; }
        const u = speaking = new SpeechSynthesisUtterance(s);
        u.voice = voice; u.lang = voice.lang;
        u.onend = () => { if (speaking === u) next(); };
        u.onerror = () => { if (speaking === u) { speaking=null; status.textContent=word('朗讀失敗。','Readback failed.'); } };
        synth.speak(u); return;
      }
      speaking=null; status.textContent = skipped ? word('缺少部分本機語音，已略過。課文可用內建音檔。','Missing local voices. Use the recorded lesson clips.') : '';
    }
    next();
  }
  control(word('讀回覆','Read reply'),speak);
  const auto = control(word('自動讀','Auto-read'),() => { readBack = !readBack; auto.setAttribute('aria-pressed',String(readBack)); });
  auto.setAttribute('aria-pressed','false');
  control(word('停止','Stop'),()=>{stop();status.textContent='';});
  const live = setupLiveVoice({local:has.talk,word,excerpt,activePage,tracks,selected,stop:()=>{stopListening();close();}});
  control(word('關閉','Close'),close).classList.add('practice-close');
  panel.append(status); input.closest('form').prepend(panel);
  const start = () => {
    if (live.active()) return;
    open(); panel.hidden=false; synth?.getVoices();
    status.textContent = Recognition ? word('聽寫可能使用瀏覽器的雲端服務。先核對，再送出。','Dictation may use a browser cloud service. Review before sending.') : help;
    if (!input.value.trim()) {
      input.value = word('請當我的零基礎語言老師。從這頁挑一個詞，用繁體中文給一個線索，先等我回答。之後每次只改一個地方，容許我用中文求助。','Coach me as a beginner. Pick one word from this page, give one hint in English and wait. Correct one thing at a time.');
      input.dispatchEvent(new Event('input',{bubbles:true}));
    }
    input.focus(); input.setSelectionRange(input.value.length,input.value.length);
  };
  document.getElementById('pages').addEventListener('lesson-practice',start);
  input.form.addEventListener('submit',stop,true);
  window.addEventListener('pagehide',close);
  return { close, endCall:live.end, changed:live.changed, answered() { if (readBack && !live.active() && !panel.hidden && active() && !document.hidden && !rec) speak(); } };
}
