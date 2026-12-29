/** A personal deck. Source coordinates stay with the card. Scans and crops stay in the inbox. */
const KEY = 'kgr.study.v1';
const kinds = ['word', 'concept', 'mistake'];
const modes = ['guide', 'hint', 'socratic', 'exam', 'oral', 'debug', 'explain', 'language'];
const languages = ['en-US', 'zh-TW', 'ko-KR', 'ja-JP', 'fr-FR', 'de-DE', 'es-ES'];

export function dayKey(date = new Date()) {
  const two = n => String(n).padStart(2, '0');
  return [date.getFullYear(), two(date.getMonth()+1), two(date.getDate())].join('-');
}

// Schedule in calendar days so crossing a daylight-saving boundary keeps the due day.
export function reviewed(card, grade, now = new Date()) {
  const last = card.interval || 0;
  const days = {
    again: 0, hard: Math.max(1, Math.round(last * 1.2)),
    good: last ? Math.round(last * 2.5) : 2,
    easy: last ? Math.max(4, Math.round(last * 3.5)) : 4,
  };
  if (!Object.hasOwn(days, grade)) throw new TypeError('Unknown grade');
  const interval = Math.min(3650, days[grade]);
  const due = new Date(now);
  due.setDate(due.getDate() + interval);
  const level = { again: 0, hard: 1, good: 2, easy: 3 }[grade];
  return { ...card, due: dayKey(due), interval, level, seen: card.seen + 1,
    lapses: card.lapses + Number(grade === 'again'), updated: now.getTime() };
}

function validCard(c) {
  return c && typeof c.id === 'string' && kinds.includes(c.kind) &&
    typeof c.front === 'string' && typeof c.back === 'string' &&
    typeof c.context === 'string' && typeof c.example === 'string' && languages.includes(c.lang) &&
    [0,1,2,3].includes(c.level) && validOrigin(c.source) &&
    /^\d{4}-\d\d-\d\d$/.test(c.due) && [c.interval,c.lapses,c.seen,c.updated].every(n => Number.isSafeInteger(n) && n >= 0);
}

export function readDeck(store) {
  const list = JSON.parse(store.getItem(KEY) ?? '[]');
  if (!Array.isArray(list) || !list.every(validCard)
    || new Set(list.map(c => c.id)).size !== list.length) throw new TypeError('Invalid study deck');
  return list;
}

// Re-read before each write. A second reader window may have added or changed a card.
export function changeDeck(store, before, after) {
  const cards = readDeck(store), i = cards.findIndex(c => c.id === (before || after).id);
  if (before ? i < 0 || JSON.stringify(cards[i]) !== JSON.stringify(before) : i >= 0) return null;
  if (after && (!validCard(after) || before && before.id !== after.id)) throw new TypeError('Invalid card');
  if (!before) cards.unshift(after);
  else if (after) cards[i] = after;
  else cards.splice(i, 1);
  store.setItem(KEY, JSON.stringify(cards));
  return cards;
}

function language(text) {
  if (/[가-힣]/u.test(text)) return 'ko-KR';
  if (/[ぁ-ヿ]/u.test(text)) return 'ja-JP';
  if (/\p{Script=Han}/u.test(text)) return 'zh-TW';
  return 'en-US';
}

function validOrigin(source) {
  if (source == null) return true;
  const {id,sha,name,text,question,page,rect,time,flowIndex} = source;
  return typeof source === 'object' && !Array.isArray(source) &&
    [id,sha,name,text,question].every(s => s == null || typeof s === 'string') &&
    (source.exercise == null || (typeof source.exercise==='string' && /^[a-zA-Z][\w-]{0,40}$/.test(source.exercise))) &&
    (source.deskMark == null || (typeof source.deskMark === 'string' && /^[a-zA-Z0-9-]{1,64}$/.test(source.deskMark))) &&
    (page == null || (Number.isSafeInteger(page) && page > 0)) &&
    (rect == null || (Array.isArray(rect) && rect.length === 4 && rect.every(Number.isFinite))) &&
    [time,flowIndex].every(n => n == null || (Number.isFinite(n) && n >= 0));
}

function origin(s) {
  if (!s) return null;
  const { id, sha, name, page, rect, time, text, question, flow, flowIndex, lesson, edition, linkedSha, linkedPage, deskMark, exercise } = s;
  return { id, sha, name, page, rect, time, flow, flowIndex, lesson, edition, linkedSha, linkedPage, deskMark, exercise,
    text: String(text ?? '').slice(0,3000), question: String(question ?? '').slice(0,1000) };
}

function where(s) {
  if (!s) return '';
  return [s.name, s.page && 'p. ' + s.page, typeof s.time === 'number' && s.time.toFixed(1) + ' s'].filter(Boolean).join(' · ');
}

export function ankiText(cards) {
  // Import as Basic cards in Anki. Keep every row two fields, even for tabs and multiline equations.
  const field = value => value.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
    .replace(/^#/,'&#35;').replace(/"/g,'&quot;')
    .replace(/\t/g,'&#9;').replace(/\r\n?|\n/g,'<br>');
  const rows = cards.map(c => [c.front, [c.back,c.example,c.context,where(c.source)].filter(Boolean).join('\n\n')].map(field).join('\t'));
  return ['#separator:tab', '#html:true', ...rows, ''].join('\n');
}

function teaching(word) {
  return {
    guide: [word('引導理解', 'Guided'), word('確認我缺少的先備知識，再引導我完成第一步。每次等我回答才繼續。', 'Check my prerequisites and guide me through the first step. Wait for my response before continuing.')],
    hint: [word('只給提示', 'Hint only'), word('只給一個能讓我往下想的提示，保留答案和完整推導。', 'Give one useful hint. Withhold the answer and full derivation.')],
    socratic: [word('蘇格拉底式', 'Socratic'), word('問一個能檢驗假設的問題，等我回答後再根據我的推理追問。先保留答案。', 'Ask one question testing an assumption. Wait for my reasoning, then follow up. Withhold the answer.')],
    exam: [word('考試練習', 'Exam'), word('根據這段內容出一道題。先只顯示題目。等我作答後再評分、指出錯誤並引用原文。', 'Set one exercise about this material. Show the question alone. After I answer, score it, correct errors and cite the source.')],
    oral: [word('口試練習', 'Oral exam'), word('扮演口試委員，一次問一題，等我用自己的話解釋後追問理由與例外。最後再給回饋。', 'Act as an examiner. Ask one question, wait for my explanation, then probe my reasoning and exceptions. Give feedback at the end.')],
    debug: [word('找出錯誤', 'Find the error'), word('請我先交出自己的解法。找出第一個錯誤步驟，解釋原因，給我一個提示後等我修正。', 'Ask for my attempt first. Identify the first incorrect step, explain why and wait for my correction after one hint.')],
    explain: [word('直接解答', 'Explain'), word('用原文逐步解釋，標示依據與不確定之處，最後舉例。', 'Explain step by step, cite the passage, flag uncertainty and finish with an example.')],
    language: [word('翻譯與句型', 'Language'), word('翻譯這段原文，分析句型與片語，解釋目標詞在這裡的意思，另舉一個不同情境的例句。', 'Translate the passage, explain sentence structure and idioms, define the target in context and give an example in another context.')],
  };
}

export function tutorDraft(mode, {front,context}, english) {
  const word = (zh, en) => english ? en : zh;
  if (!modes.includes(mode)) throw new TypeError('Unknown tutor mode');
  const instruction = teaching(word)[mode][1];
  const topic = front.trim().slice(0,900), quote = context.trim();
  const prefix = instruction + (topic ? '\n\n' + word('主題或問題', 'Topic or question') + '\n' + topic : '');
  if (!quote || quote === topic) return prefix;
  const head = prefix + '\n\n' + word('參考原文', 'Passage') + '\n';
  return head + (head.length + quote.length <= 2000 ? quote : quote.slice(0,1998 - head.length) + '…');
}

export function mountStudy(root, o) {
  const word = (zh, en) => o.english ? en : zh;
  const types = { word: word('單字與片語','Vocabulary'), concept: word('概念','Concepts'), mistake: word('錯題','Mistakes') };
  const grades = { again: word('再練一次','Again'), hard: word('有點難','Hard'), good: word('記得','Good'), easy: word('熟練','Easy') };
  const tutor = teaching(word), selected = o.source(), inbox = o.inbox();
  const host = document.createElement('section');
  host.className = 'study-kit';
  root.replaceChildren(host);
  let cards, speaking, filter = '', search = '';
  function el(parent, tag, text, cls) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    parent.append(node);
    return node;
  }
  function button(parent, text, run, cls = 'ln') {
    const b = el(parent,'button',text,cls);
    b.type = 'button';
    b.onclick = run;
    return b;
  }
  const row = parent => el(parent,'div',null,'sk-row');
  function select(parent, label, options, value) {
    const list = el(parent,'select',null,'pick');
    list.setAttribute('aria-label',label);
    for (const [key,name] of Object.entries(options)) list.add(new Option(name,key));
    list.value = value;
    return list;
  }
  function input(parent, label, value, rows, limit) {
    const wrap = el(parent,'label',label,'sk-field');
    const box = el(wrap,rows === 1 ? 'input' : 'textarea');
    if (rows > 1) box.rows = rows;
    box.value = value;
    box.maxLength = limit;
    return box;
  }
  function stop() {
    if (speaking) {
      speaking.button.textContent = speaking.label;
      speaking = null;
      window.speechSynthesis.cancel();
    }
  }
  function pronounce(label, group, phrase, locale) {
    const b = button(group,label,() => {
      const same = speaking?.button === b;
      stop();
      if (same) return;
      const text = phrase().trim(), lang = locale(), synth = window.speechSynthesis;
      if (!text) return;
      const voices = synth?.getVoices().filter(v => v.localService) || [];
      const voice = voices.find(v => v.lang === lang) || voices.find(v => v.lang.split('-')[0] === lang.split('-')[0]);
      if (!voice) return o.toast(word('請先安裝這個語言的本機語音。','Install a local voice for this language first.'));
      const speech = new SpeechSynthesisUtterance(text);
      speech.voice = voice;
      speech.lang = voice.lang;
      speech.onend = speech.onerror = e => {
        if (speech !== speaking?.speech) return;
        speaking = null;
        b.textContent = label;
        if (e.type === 'error') o.toast(word('朗讀失敗。','Readback failed.'));
      };
      speaking = {speech,button:b,label};
      b.textContent = word('停止','Stop');
      synth.speak(speech);
    });
  }
  function page() {
    stop();
    host.replaceChildren();
    root.scrollTop = 0;
  }
  function read() {
    try { cards = readDeck(localStorage); return true; }
    catch { o.toast(word('讀不到複習資料，請檢查本機儲存或還原備份。','Could not read study data. Check local storage or restore a backup.')); return false; }
  }
  function save(before, after) {
    try {
      const next = changeDeck(localStorage,before,after);
      if (!next) { o.toast(word('卡片在別處改過，已重新整理清單。','Card changed elsewhere. List refreshed.')); library(); return false; }
      cards = next;
      return true;
    } catch {
      o.toast(word('無法儲存，請檢查本機儲存空間再試一次。','Save failed. Check local storage and retry.'));
      return false;
    }
  }
  function reference(target, source) {
    if (!source) return;
    const link = button(target,where(source) || word('回到來源','Go to source'),() => {
      const current = source.id && o.inbox().find(item => item.id === source.id);
      Promise.resolve().then(() => o.jump(current || source)).catch(() => o.toast(word('無法回到原文，請重新開啟來源。','Reopen the source to continue.')));
    },'sk-link');
    link.title = word('回到來源','Go to source');
  }
  function exportDeck(list) {
    const url = URL.createObjectURL(new Blob([ankiText(list)],{type:'text/plain;charset=utf-8'}));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'KG-Reader-Anki.txt';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url),30000);
  }
  function due(list) {
    const today = dayKey();
    return list.filter(c => c.due <= today).sort((a,b) => a.due.localeCompare(b.due) || b.lapses - a.lapses);
  }
  function library() {
    page();
    if (!read()) {
      button(host,word('再試一次','Retry'),library);
      return;
    }
    const today = due(cards), bar = row(host);
    el(bar,'h2',word('今天到期','Due today') + ' · ' + today.length);
    if (today.length) button(bar,word('開始複習','Review'),() => review(today),'pri');
    button(bar,word('新增卡片','Add card'),() => edit(),today.length ? 'ln' : 'pri');
    button(bar,word('AI 家教','AI tutor'),() => coaching());
    if (!cards.length) {
      el(host,'p',word('用目前選取的文字、收件匣裡的問題，或自己寫一道題目開始。','Start with a selection, a question from your inbox, or your own prompt.'),'sk-muted');
      return;
    }
    const tools = row(host);
    const category = select(tools,word('類別','Category'),{ '': word('全部','All') + ' · ' + cards.length,...types },filter);
    const q = el(tools,'input',null,'sk-search');
    q.placeholder = word('找詞句、答案或來源','Find text, answers or sources');
    q.setAttribute('aria-label',q.placeholder);
    q.type = 'search';
    q.value = search;
    const practice = button(tools,word('自測','Test myself'),() => review(matches,true));
    const download = button(tools,word('匯出 Anki','Export Anki'),() => exportDeck(matches));
    const list = el(host,'div',null,'sk-list');
    let matches;
    function render() {
      filter = category.value;
      search = q.value;
      const term = search.trim().toLowerCase();
      matches = cards.filter(c => (!filter || filter === c.kind) &&
        [c.front,c.back,c.context,c.example,c.source?.name].some(t => t?.toLowerCase().includes(term)));
      practice.disabled = download.disabled = !matches.length;
      list.replaceChildren();
      if (!matches.length) el(list,'p',word('找不到符合的卡片。','No matching cards.'),'sk-muted');
      let count = 0;
      function more() {
        for (const c of matches.slice(count,count+50)) {
          entry(c);
          count++;
        }
        if (count < matches.length) {
          const showMore = button(list,word('顯示更多','Show more'),() => { showMore.remove(); more(); });
        }
      }
      more();
      function entry(c) {
        const line = el(list,'div',null,'sk-entry');
        const body = el(line,'div');
        const text = button(body,c.front,() => edit(c),'sk-front');
        text.title = word('編輯','Edit');
        const info = row(body);
        const status = [types[c.kind], c.due <= dayKey() ? word('待複習','Due') : c.due];
        if (c.seen) status.push(word('已練習 ','Attempts ') + c.seen, word('重練 ','Missed ') + c.lapses);
        el(info,'small',status.join(' · '),'sk-muted');
        reference(info,c.source);
        const actions = row(line);
        pronounce(word('發音','Listen'),actions,() => c.front,() => c.lang);
        button(actions,word('編輯','Edit'),() => edit(c));
      }
    }
    q.oninput = category.onchange = render;
    render();
  }
  function chooseSource(parent, initial, use) {
    const sources = [null,...(selected ? [selected] : []),...inbox];
    const names = { 0:word('自行輸入','Write my own') };
    for (let i=1; i<sources.length; i++) {
      const item = sources[i], label = i === 1 && selected ? word('目前選取','Selection') : word('收件匣','Inbox');
      names[i] = [label,where(item),(item.question || item.text || '').slice(0,75)].filter(Boolean).join(' · ');
    }
    const pick = select(parent,word('來源','Source'),names,String(Math.max(0,sources.indexOf(initial))));
    pick.onchange = () => use(sources[Number(pick.value)]);
  }
  function edit(existing, initial = selected || inbox[0]) {
    page();
    let source = existing ? existing.source : initial;
    const head = row(host);
    button(head,word('回到清單','Back to cards'),library,'sk-link');
    el(head,'h2',existing ? word('編輯卡片','Edit card') : word('新增卡片','Add card'));
    const form = el(host,'form');
    const topics = row(form);
    const type = select(topics,word('類別','Category'),types,existing?.kind || filter || 'concept');
    const originRow = row(form);
    if (!existing) chooseSource(originRow,source,s => { source = s; fill(); });
    const jump = el(originRow,'div');
    const front = input(form,word('單字、概念或題目','Term, concept or question'),'',2,2000);
    const voice = row(form);
    const lang = select(voice,word('發音語言','Pronunciation language'),Object.fromEntries(languages.map(v => [v,v])),existing?.lang || 'en-US');
    pronounce(word('發音','Listen'),voice,() => front.value,() => lang.value);
    button(voice,word('請家教解釋','Ask a tutor'),() => {
      const previous = [...host.childNodes];
      coaching({front:front.value,context:context.value,source},() => { page(); host.append(...previous); front.focus(); });
    });
    const back = input(form,word('意思、解答或更正','Meaning, answer or correction'),existing?.back || '',3,6000);
    const context = input(form,word('原文語境','Original context'),'',2,3000);
    const example = input(form,word('例句或解題筆記','Example or worked step'),existing?.example || '',2,3000);
    function fill() {
      const text = source?.text || source?.ocr || '', question = source?.question || '';
      front.value = existing?.front ?? (question || text).slice(0,2000);
      context.value = existing?.context ?? (question || text.length > 2000 ? text.slice(0,3000) : '');
      if (!existing) {
        type.value = filter || (question || text.length > 60 ? 'concept' : 'word');
        lang.value = language(front.value);
      }
      jump.replaceChildren();
      reference(jump,source);
    }
    fill();
    const occurrences = el(form,'details'), heading=el(occurrences,'summary');
    const examples=el(occurrences,'div');
    function related(){
      const key=front.value.trim().normalize('NFKC').toLowerCase();
      const hits=key.length>0&&key.length<=90?inbox.filter(s=>[s.text,s.ocr,s.question,s.note].some(t=>String(t||'').normalize('NFKC').toLowerCase().includes(key))):[];
      occurrences.hidden=!hits.length;
      examples.replaceChildren();heading.textContent=word('收件匣的其他語境','Examples in your inbox')+' · '+hits.length;
      for(const s of hits.slice(0,20)){
        const l=row(examples);el(l,'small',(s.text||s.ocr||s.question||s.note).slice(0,200));
        reference(l,s);
        button(l,word('當作例句','Use as example'),()=>{example.value=(s.text||s.ocr||s.question||s.note).slice(0,3000);});
      }
    }
    front.addEventListener('input',related);originRow.addEventListener('change',related);related();
    const footer = row(form);
    const level = select(footer,word('熟悉程度','Familiarity'),{
      0:word('還不熟 · 今天','New · today'),1:word('有印象 · 1 天','Learning · 1 day'),
      2:word('熟悉 · 3 天','Familiar · 3 days'),3:word('已掌握 · 7 天','Known · 7 days'),
    },String(existing?.level ?? 0));
    const saveButton = button(footer,word('儲存卡片','Save card'),null,'pri');
    saveButton.type = 'submit';
    const feedback = el(form,'p',null,'sk-muted');
    feedback.setAttribute('role','alert');
    form.onsubmit = e => {
      e.preventDefault();
      const missing = [front,back].find(field => !field.value.trim());
      if (missing) {
        feedback.textContent = word('請填寫題目和解答。','Enter a prompt and an answer.');
        missing.focus();
        return;
      }
      const now = new Date(), knew = Number(level.value);
      const interval = [0,1,3,7][knew], next = new Date(now);
      next.setDate(next.getDate()+interval);
      const schedule = existing && existing.level === knew ? existing : {interval,due:dayKey(next)};
      const card = {
        id:existing?.id || crypto.randomUUID(), kind:type.value, lang:lang.value, level:knew,
        front:front.value.trim(), back:back.value.trim(), context:context.value.trim(),
        example:example.value.trim(), source:origin(source), due:schedule.due, interval:schedule.interval,
        seen:existing?.seen || 0, lapses:existing?.lapses || 0, updated:now.getTime(),
      };
      if (save(existing,card)) { search = ''; filter = ''; library(); }
    };
    if (existing) {
      const erase = button(footer,word('刪除','Delete'),() => {
        erase.hidden = true;
        button(footer,word('確認刪除卡片','Confirm deletion'),() => { if (save(existing,null)) library(); },'sk-delete').focus();
        button(footer,word('取消','Cancel'),() => { erase.hidden = false; erase.nextSibling.remove(); erase.nextSibling.remove(); erase.focus(); });
      },'sk-delete');
    }
    front.focus();
  }
  function coaching(card, back) {
    page();
    const bar = row(host);
    button(bar,back ? word('回到卡片','Back to card') : word('回到清單','Back to cards'),back || library,'sk-link');
    el(bar,'h2',word('AI 家教','AI tutor'));
    let source = card ? card.source : selected || inbox[0];
    const links = row(host);
    if (!card) chooseSource(links,source,s => { source = s; fill(); });
    const originLink = el(links,'div');
    const front = input(host,word('主題或問題','Topic or question'),'',2,900);
    const context = input(host,word('附上原文','Include passage'),'',3,3000);
    const modesRow = row(host);
    const mode = select(modesRow,word('教學方式','Teaching style'),Object.fromEntries(modes.map(m => [m,tutor[m][0]])),'guide');
    const detail = el(host,'p',null,'sk-muted');
    function fill() {
      front.value = (card?.front ?? source?.question ?? '').slice(0,900);
      context.value = (card?.context || source?.text || source?.ocr || '').slice(0,3000);
      originLink.replaceChildren();
      reference(originLink,source);
    }
    fill();
    const compose = button(modesRow,word('帶入提問草稿','Prepare draft'),() => {
      if (!front.value.trim() && !context.value.trim()) { front.focus(); return; }
      o.draft(tutorDraft(mode.value,{front:front.value,context:context.value},o.english),{...source,text:context.value||front.value});
    },'pri');
    mode.onchange = () => { detail.textContent = tutor[mode.value][1]; };
    mode.onchange();
    const state = () => { compose.disabled = !front.value.trim() && !context.value.trim(); };
    front.oninput = context.oninput = state;
    links.onchange = state;
    state();
    el(host,'small',word('確認草稿和問答範圍後再送出。','Review the draft and context before sending.'),'sk-muted');
  }
  function review(queue, exam = false) {
    page();
    const head = row(host);
    button(head,word('結束','Finish'),library,'sk-link');
    if (!queue.length) {
      el(host,'h2',word('本輪完成','Session complete'));
      return;
    }
    const [card,...rest] = queue;
    el(head,'small',types[card.kind] + ' · ' + word('剩下','Left') + ' ' + queue.length,'sk-muted');
    const body = el(host,'div',null,'sk-quiz');
    el(body,'h2',card.front);
    pronounce(word('發音','Listen'),body,() => card.front,() => card.lang);
    const answer = input(body,word('我的答案','My answer'),'',3,3000);
    const show = button(body,exam ? word('核對答案','Check answer') : word('看答案','Show answer'),() => {
      if (exam && !answer.value.trim()) { answer.focus(); return; }
      answer.readOnly = true;
      show.remove();
      const solution = el(body,'div',null,'sk-answer');
      el(solution,'strong',card.back);
      if (card.example) {
        el(solution,'p',card.example);
        pronounce(word('朗讀例句','Read example'),solution,() => card.example,() => card.lang);
      }
      if (card.context) el(solution,'p',card.context,'sk-muted');
      reference(solution,card.source);
      if (card.kind !== 'mistake' && answer.value.trim()) {
        const record = button(solution,word('加入錯題本','Save as a mistake'),() => {
          const own = word('我當時的答案','My attempt') + '\n' + answer.value.trim();
          const mistake = {...card, id:crypto.randomUUID(),kind:'mistake',level:0,seen:0,lapses:0,
            example:[own,card.example].filter(Boolean).join('\n\n').slice(0,3000),interval:0,
            due:dayKey(),updated:Date.now()};
          if (save(null,mistake)) {
            record.textContent = word('已存入錯題本','Saved to mistakes');
            record.disabled = true;
          }
        });
      }
      const gradesRow = row(body), now = new Date();
      for (const [key,title] of Object.entries(grades)) {
        const next = reviewed(card,key,now);
        const grade = button(gradesRow,title,() => {
          if (save(card,next)) review(rest,exam);
        },key === 'good' ? 'pri' : 'ln');
        el(grade,'small',next.interval ? next.interval + word(' 天','d') : word('今天','Today'));
      }
      gradesRow.firstElementChild.focus();
    },'pri');
    if (exam) {
      show.disabled = true;
      answer.oninput = () => { show.disabled = !answer.value.trim(); };
    }
    answer.focus();
  }
  if (!read()) button(host,word('再試一次','Retry'),library);
  else if (o.start === 'tutor') coaching();
  else if (o.start === 'new' || !o.start && !cards.length && selected) edit();
  else if (o.start === 'review' && due(cards).length) review(due(cards));
  else library();
  return () => { stop(); host.remove(); };
}
