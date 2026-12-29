// Calls to the local server. The token is new at every server start and lives only in this page.
import {guard,reviewPayload} from './share-scope.js';
const TOKEN = document.querySelector('meta[name=kgr-token]').content;
/** This load of the page. Private questions are kept in the server's memory under it and dropped when the page goes away. */
const VISIT = Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
const HEAD = { 'X-KGR-Token': TOKEN, 'X-KGR-Visit': VISIT }, JSON_HEAD = { ...HEAD, 'Content-Type': 'application/json' };
export const leaving = () => fetch('/api/leave', { method: 'POST', keepalive: true, headers: JSON_HEAD, body: '{}' }).catch(() => { });
addEventListener('pagehide', leaving);
const OFFLINE = window.chrome?.webview || window.webkit?.messageHandlers?.kgr ? '閱讀器正在重新連線，請稍等再試一次。' : '連不到 KG Reader 的伺服器。請重新執行 start.cmd，再重新整理這一頁。';

export class ApiError extends Error { constructor(code, message) { super(message); this.code = code; } }

/** Calls that change something here: how many began or ended, and how many are on their way. */
export const calls = { n: 0, open: 0 };
export async function api(path, body, signal) {
  if (!body || /^(doc|counts|news|place|leave)$/.test(path)) return call(path, body, signal);
  calls.n++; calls.open++; try { return await call(path, body, signal); } finally { calls.n++; calls.open--; }
}
async function call(path, body, signal) {
  guard(path, body);
  let r;
  try {
    r = await fetch('/api/' + path, {
      method: body ? 'POST' : 'GET', signal,
      headers: body ? JSON_HEAD : HEAD,
      body: body && JSON.stringify(body),
    });
  } catch (e) {
    throw e.name === 'AbortError' ? new ApiError('cancelled', '已停止。') : new ApiError('offline', OFFLINE);
  }
  let j = null; try { j = await r.json(); } catch { }
  if (!r.ok || j?.error?.code) throw new ApiError(j?.error?.code || 'x', j?.error?.message || '沒有成功，請再試一次。');
  return j;
}

/** A call that answers in JSON lines; onLine gets each one as it arrives. */
export async function stream(path, body, signal, onLine) {
  body=await reviewPayload(path,body,signal);
  let r; calls.n++;
  try {
    r = await fetch('/api/' + path, { method: 'POST', signal, headers: JSON_HEAD, body: JSON.stringify(body) });
    if (!r.ok) { let j = null; try { j = await r.json(); } catch { } throw new ApiError(j?.error?.code || 'x', j?.error?.message || '沒有成功，請再試一次。'); }
    const rd = r.body.pipeThrough(new TextDecoderStream()).getReader(); let buf = '';
    for (;;) {
      const { value, done } = await rd.read(); if (done) return;
      buf += value; let i;
      while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); if (!l) continue; const j = JSON.parse(l); if (j.error) throw new ApiError(j.error.code, j.error.message); onLine(j); }
    }
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw e.name === 'AbortError' ? new ApiError('cancelled', '已停止。') : new ApiError('offline', OFFLINE);
  } finally { calls.n++; } // what was fetched before the answer was complete does not have it
}

/** Fetch only the selected arXiv paper. */
export async function paperPdf(ref, signal) {
  const res = await fetch('/api/discover/pdf', { method: 'POST', signal, headers: JSON_HEAD, body: JSON.stringify({ ref }) });
  if (!res.ok) throw new ApiError('network', 'arXiv');
  return res.blob();
}

export async function blobOf(path) { const r = await fetch('/api/' + path, { headers: HEAD }); if (!r.ok) throw new ApiError('gone', '找不到這張圖。'); return r.blob(); }

/** The PDF of a PowerPoint file, null when it has not been made yet. */
export async function slidesPdf(sha) { let r; try { r = await fetch('/api/slides/' + sha, { headers: HEAD }); } catch { throw new ApiError('offline', OFFLINE); } return r.ok ? r.arrayBuffer() : null; }
/** Has it made, by the PowerPoint of this computer. */
export async function makeSlides(sha, name, data) {
  let r, j; try { r = await fetch(`/api/slides/${sha}?name=${encodeURIComponent('slides' + name.slice(name.lastIndexOf('.')))}`, { method: 'POST', headers: { ...HEAD, 'Content-Type': 'application/octet-stream' }, body: data }); } catch { throw new ApiError('offline', OFFLINE); }
  try { j = await r.json(); } catch { } if (!r.ok || j?.error?.code) throw new ApiError(j?.error?.code || 'x', j?.error?.message || '沒有成功，請再試一次。');
}

/** Saved crop image as a blob URL (an <img src> cannot carry the token). */
export async function cropImage(sha, id) {
  const r = await fetch(`/api/crop/${sha}/${id}`, { headers: HEAD });
  return r.ok ? URL.createObjectURL(await r.blob()) : '';
}

export const toBase64 = blob => new Promise((ok, no) => {
  const r = new FileReader();
  r.onload = () => ok(r.result.slice(r.result.indexOf(',') + 1)); r.onerror = no;
  r.readAsDataURL(blob);
});
