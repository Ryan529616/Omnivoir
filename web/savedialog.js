// 存進 PDF: a copy with the highlights, or the opened file itself. Opened by Ctrl+S, from the list of highlights, and before a file is closed.
import { withMarks, stamp, overwrite, write, SaveError } from './pdfsave.js';
import { withSlips } from './slippdf.js';
import { esc, icon } from './render.js';
import { host } from './host.js';

const MARKED = '（畫線）', NOTED = '（便利貼）', copyName = (name, what = MARKED) => { const n = name.replace(/\.(pdf|pptx?|ppsx?)$/i, ''); return (n.endsWith(what) ? n : n + what) + '.pdf'; };

/** @param {{now:()=>{doc:object, rec:object}, done:(doc:object, rec:object, saved:{sig:string, name:string})=>void, toast:(m:string)=>void, pictures:(size:Function)=>Promise<object[]>}} o */
export function setupSave(dlg, { now, done, toast, pictures }) {
  let running = null;
  const q = s => dlg.querySelector(s);
  const error = m => { q('.sp').innerHTML = `<span class="fg" role="alert">${esc(m)}</span>`; };

  /** @returns {Promise<'saved'|'later'|'cancel'>} */
  function ask(why) {
    const { doc, rec } = now(), n = rec.marks.length, sig = stamp(rec.marks), name = esc(doc.name), away = why !== 'key', slips = away ? 0 : rec.slips?.length || 0, lines = n > 0 || !!rec.saved; let out = null, answer = 'cancel';
    dlg.className = 'sm';
    dlg.innerHTML = `<h2>${away ? '畫線還沒存進 PDF' : lines ? '把畫線存進 PDF' : '把便利貼存進 PDF'}<button class="sq" data-w="cancel" aria-label="關閉">${icon('close')}</button></h2><div class="bd">
      <p>${!lines ? '便利貼本來就會留在閱讀器裡。要列印，或傳給別人看，再存一份 PDF。' : n ? `${n} 條畫線會寫成標準的螢光筆註解，其他 PDF 軟體也看得到。` : '畫線都刪掉了，存了以後 PDF 裡的也會拿掉。'}${away ? '不存也沒關係，它們會留在閱讀器裡，下次打開還在。' : ''}</p>
      <div class="ways">${lines ? `<button type="button" data-w="as" disabled>${icon('copy')}<span><b>另存新檔</b>存成「${esc(copyName(doc.name))}」，原檔不動。</span></button>
      ${doc.slides ? '' : `<button type="button" data-w="over" disabled>${icon('doc')}<span><b>覆寫原檔</b>${doc.handle ? `直接寫進「${name}」。只加上畫線，內文不變。` : host ? '這是貼上來的，電腦裡沒有原檔。' : '這個檔案是用拖曳或貼上打開的，瀏覽器不讓網頁寫回去。用「開檔」選它一次就可以覆寫。'}</span></button>`}` : ''}${slips ? `<button type="button" data-w="slips">${icon('photo')}<span><b>${lines ? '另存一份，連便利貼一起' : '另存一份含便利貼的 PDF'}</b>存成「${esc(copyName(doc.name, NOTED))}」。${slips} 張便利貼照現在的位置放進去，貼在側邊的，那一頁會加寬。</span></button>` : ''}</div></div>
      <div class="ft"><span class="sp" role="status">${lines ? '準備中…' : ''}</span><button type="button" class="ln" data-w="later">${away ? '先不存' : '取消'}</button></div>`;
    return new Promise(ok => {
      const ready = v => { for (const b of dlg.querySelectorAll('[data-w=as],[data-w=over]')) b.disabled = !v || (b.dataset.w === 'over' && !doc.handle); };
      dlg.onclose = () => { dlg.onclose = dlg.onclick = null; dlg.innerHTML = ''; ok(answer); };
      dlg.onclick = async e => {
        const w = e.target.closest('[data-w]')?.dataset.w; if (!w) return;
        if (w === 'cancel' || w === 'later') { answer = w === 'later' && away ? 'later' : 'cancel'; return dlg.close(); }
        const free = on => { ready(on && !!out); const b = q('[data-w=slips]'); if (b) b.disabled = !on; }; free(false); q('.sp').textContent = '存檔中…';
        /** Under a name the reader chooses. Where there is no window for that, it goes to the downloads. */
        const keep = async (b, as, h) => { if (h) { await write(h, b); return h.name; } const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([b], { type: 'application/pdf' })); a.download = as; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); return as; }, target = as => window.showSaveFilePicker?.({ suggestedName: as, types: [{ description: 'PDF', accept: { 'application/pdf': ['.pdf'] } }] });
        try {
          if (w === 'slips') { const as = copyName(doc.name, NOTED), h = await target(as); q('.sp').textContent = '正在把便利貼放進去…'; const b = await withSlips(await doc.bytes(), rec.marks, pictures); if (!dlg.open) return; toast(`已存進「${await keep(b, as, h)}」。`); return dlg.close(); }
          let saved = doc.name;
          if (w === 'over') await overwrite(doc.handle, doc.sha256, out);
          else saved = await keep(out, copyName(doc.name), await target(copyName(doc.name)));
          answer = 'saved'; done(doc, rec, { sig, name: saved }); toast(why === 'close' && !host ? `已存進「${saved}」，可以關掉視窗了。` : `已存進「${saved}」。`); dlg.close();
        } catch (x) { if (!dlg.open) return; free(true); if (x?.name === 'AbortError') q('.sp').textContent = ''; else { if (!(x instanceof SaveError)) console.warn(x); error(x instanceof SaveError ? x.message : '沒有存成功，請再試一次。'); } }
      };
      dlg.showModal(); if (!lines) return void q('[data-w=slips]').focus();
      doc.bytes().then(b => withMarks(b, doc.slides || doc.sha256, rec.marks)).then(b => { out = b; if (dlg.open && q('.ways')) { ready(true); q('.sp').textContent = ''; q('[data-w=as]').focus(); } }, x => { if (dlg.open && q('.ways')) error(x instanceof SaveError ? x.message : '畫線存不進這份 PDF。'); });
    });
  }
  /** The window closes with other tabs whose highlights are not in their PDF. @returns {Promise<boolean>} close it all the same */
  const others = names => new Promise(ok => {
    dlg.className = 'sm';
    dlg.innerHTML = `<h2>其他分頁的畫線還沒存進 PDF<button class="sq" data-w="back" aria-label="關閉">${icon('close')}</button></h2><div class="bd">
      <p>${names.slice(0, 6).map(n => `「${esc(n)}」`).join('、')}${names.length > 6 ? `等 ${names.length} 份` : ''}。不存也沒關係，畫線會留在閱讀器裡，下次打開還在。</p></div>
      <div class="ft"><span class="sp"></span><button type="button" class="ln" data-w="back">回去存</button><button type="button" class="pri" data-w="close">先不存，關閉視窗</button></div>`;
    let answer = false;
    dlg.onclose = () => { dlg.onclose = dlg.onclick = null; dlg.innerHTML = ''; ok(answer); };
    dlg.onclick = e => { const w = e.target.closest('[data-w]')?.dataset.w; if (w) { answer = w === 'close'; dlg.close(); } };
    dlg.showModal(); dlg.querySelector('.pri').focus();
  });
  /** The tab is closed, but its document does not open any more. @returns {Promise<boolean>} close it all the same */
  const gone = name => new Promise(ok => {
    if (dlg.open) return ok(false);
    dlg.className = 'sm';
    dlg.innerHTML = `<h2>這份文件打不開<button class="sq" data-w="back" aria-label="關閉">${icon('close')}</button></h2><div class="bd">
      <p>「${esc(name)}」可能已移走或改名，畫線現在存不進 PDF。畫線會留在閱讀器裡，下次打開這份文件還在。</p></div>
      <div class="ft"><span class="sp"></span><button type="button" class="ln" data-w="back">留著分頁</button><button type="button" class="pri" data-w="close">關閉分頁</button></div>`;
    let answer = false;
    dlg.onclose = () => { dlg.onclose = dlg.onclick = null; dlg.innerHTML = ''; ok(answer); };
    dlg.onclick = e => { const w = e.target.closest('[data-w]')?.dataset.w; if (w) { answer = w === 'close'; dlg.close(); } };
    dlg.showModal(); dlg.querySelector('.pri').focus();
  });
  return {
    others, gone,
    get busy() { return !!running; },
    /** Only one of these at a time; whoever asks meanwhile gets the same answer. */
    ask: why => (running ??= ask(why).finally(() => { running = null; })),
  };
}
