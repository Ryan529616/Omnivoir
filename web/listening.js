// Optional textbook supplement. All content is data, never executable lesson markup.
// Play embedded clips through Web Audio, so lessons need no network or media CSP changes.
let context, current;
export function stopListening() {
  const old = current;
  current = null;
  if (!old) return;
  clearTimeout(old.timer);
  old.node?.stop();
  old.button.classList.remove('playing');
  old.row?.classList.remove('sounding');
}
function button(label, action) {
  const e = document.createElement('button');
  e.type = 'button'; e.textContent = label; e.className = 'x sound-btn';
  e.addEventListener('click', action);
  return e;
}
function note(parent, cls, text) {
  const el = document.createElement('span');
  el.className = 'x ' + cls; el.textContent = text; parent.append(el);
  return el;
}
export function listeningPages(sheets, ed, lang) {
  const audio = ed?.listening;
  if (audio?.version !== 1 || !Array.isArray(audio.tracks)) return null;
  const owner = {}, tracks = audio.tracks;
  const en = lang === 'en', word = (zh, eng) => en ? eng : zh;
  const rows = new Map(), buttons = [], lines = new Map();
  const valid = i => Number.isInteger(i) && i >= 0 && typeof tracks[i]?.mp3 === 'string' &&
    tracks[i].mp3.length <= 2000000 && typeof tracks[i].text === 'string';
  for (const {el} of sheets) {
    el.classList.add('audio-issue');
    for (const r of el.querySelectorAll('.row[data-b]')) rows.set(r.dataset.b, r);
  }
  // Keep the audio button names out of the indexed text and selection coordinates.
  function player(where, ids, label, speed = 1) {
    if (!ids.length || !ids.every(valid)) return;
    const b = button(label, async () => {
      const was = current?.button === b;
      stopListening();
      if (was) return;
      const run = current = {owner, button:b};
      b.classList.add('playing');
      const fail = () => {
        if (run !== current) return;
        stopListening();
        b.textContent = word('播放失敗，重試', 'Retry audio');
      };
      async function next(n) {
        if (run !== current) return;
        if (n >= ids.length) { stopListening(); return; }
        try {
          const i = ids[n], bytes = Uint8Array.from(atob(tracks[i].mp3), c => c.charCodeAt(0));
          const buffer = await context.decodeAudioData(bytes.buffer);
          if (run !== current) return;
          const source = run.node = context.createBufferSource();
          source.buffer = buffer; source.playbackRate.value = speed; source.connect(context.destination);
          run.row = lines.get(i); run.row?.classList.add('sounding');
          source.onended = () => {
            if (current !== run) return;
            run.node = null;
            run.row?.classList.remove('sounding');
            if (n + 1 === ids.length) stopListening();
            else run.timer = setTimeout(() => next(n + 1), 400);
          };
          source.start();
        } catch { fail(); }
      }
      try {
        context ??= new AudioContext();
        await context.resume();
        if (run === current) { b.textContent = label; next(0); }
      } catch { fail(); }
    });
    b.dataset.track = ids.join(',');
    where.append(b);
  }
  const masks = [];
  for (const block of ed.blocks) {
    const r = rows.get(block.id); if (!r) continue;
    const bd = r.querySelector('.bd'), gl = r.querySelector('.gl');
    if (block.t === 'h') {
      const talk = button(word('對話練習', 'Practice'), () => {
        stopListening();
        r.dispatchEvent(new CustomEvent('lesson-practice', {bubbles:true}));
      });
      talk.classList.add('coach-start'); r.querySelector('.sd').append(talk);
    }
    if (block.demo && valid(block.demo.track)) {
      const {left,right,glyph,track} = block.demo;
      const box=note(bd,'sound-demo','');
      if (left && right) {
        note(box,'consonant',left); note(box,'math-sign','+');
        note(box,'vowel',right); note(box,'math-sign','→');
      }
      player(box,[track],glyph);
      note(box,'sound-caption',en ? block.demo.en : block.demo.zh);
    }
    if (Array.isArray(block.playlist)) {
      const bar = note(bd,'sound-tools','');
      player(bar,block.playlist, word('▶ 聽全文','▶ Play all'));
      player(bar,block.playlist, word('慢讀 0.8×','Slow 0.8×'),.8);
      bar.append(button(word('■ 停止','■ Stop'),stopListening));
      const hide = button(word('遮住課文','Hide text'), () => {
        const masked = hide.getAttribute('aria-pressed') !== 'true';
        for (const i of block.playlist) {
          const row=lines.get(i); if (!row) continue;
          if (masked) row.querySelector('[aria-expanded="true"]')?.click();
          row.classList.toggle('sound-masked',masked);
        }
        hide.setAttribute('aria-pressed',String(masked));
        hide.textContent = masked ? word('顯示課文','Show text') : word('遮住課文','Hide text');
      });
      hide.setAttribute('aria-pressed','false');
      bar.append(hide);
      if (block.beginner) masks.push(hide);
      bar.append(button(word('切換全部翻譯','Translations'), () => {
        const reveal = buttons.some(b => b.getAttribute('aria-expanded') === 'false');
        for (const b of buttons) if ((b.getAttribute('aria-expanded') === 'true') !== reveal) b.click();
      }));
    }
    if (valid(block.line) && tracks[block.line].text === block.zh) {
      lines.set(block.line,r); r.classList.add('sound-line');
      const phrases = bd.querySelectorAll('[data-t]');
      for (const p of phrases) p.lang = audio.language;
      if (phrases.length === 2 && block.zh === block.en) phrases[1].hidden = true;
      player(gl,[block.line],'▶');
      if (gl.lastChild) gl.lastChild.setAttribute('aria-label',word('播放本句','Play sentence'));
      player(gl,[block.line],'0.8×',.8);
      const meaning = block.gloss?.[en ? 'en' : 'zh'];
      if (typeof meaning === 'string') {
        // Pre-measure the translation; toggling never displaces notes or highlights.
        const bar = note(bd,'sound-tools','');
        const toggle = button(word('看翻譯','Translate'), () => {
          const show = trans.style.visibility === 'hidden';
          trans.style.visibility = show ? 'visible' : 'hidden';
          toggle.setAttribute('aria-expanded',String(show));
          toggle.textContent = show ? word('收起','Hide') : word('看翻譯','Translate');
        });
        toggle.setAttribute('aria-expanded','false'); buttons.push(toggle); bar.append(toggle);
        const trans = note(bar,'sound-gloss',meaning); trans.style.visibility = 'hidden';
      }
    }
    if (Array.isArray(block.sounds)) {
      const bar = note(bd,'sound-tools','');
      for (const item of block.sounds) {
        const i = item?.id ?? item;
        if (valid(i)) player(bar,[i],'▶ '+(item?.[en?'en':'zh'] || tracks[i].text));
      }
    }
    if (valid(block.listen)) {
      const bar = note(bd,'sound-tools','');
      player(bar,[block.listen],word('▶ 聽聽看','▶ Listen'));
      player(bar,[block.listen],word('慢讀 0.8×','Slow 0.8×'),.8);
    }
    const q = block.choice;
    if (Array.isArray(q?.items) && Number.isInteger(q.correct) && q.correct >= 0 && q.correct < q.items.length) {
      const bar = note(bd,'sound-tools',''), result = note(bd,'sound-result','');
      result.setAttribute('role','status');
      const answers=en && Array.isArray(q.itemsEn) && q.itemsEn.length===q.items.length ? q.itemsEn : q.items;
      for (const [i,answer] of answers.entries()) {
        const b = button(String(answer), () => {
          for (const opt of bar.children) opt.setAttribute('aria-pressed',String(opt === b));
          result.textContent = i === q.correct ? '✓ '+(en ? q.en : q.zh) : (en?q.hintEn:q.hint) || word('再試一次，也可以重播。','Try again or replay the clip.');
        });
        b.classList.add('sound-choice'); bar.append(b);
      }
    }
  }
  for(const mask of masks) mask.click();
  return () => { if (current?.owner === owner) stopListening(); };
}
