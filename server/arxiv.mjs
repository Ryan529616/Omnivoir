// The full text of a paper, from arXiv only and one paper at a time, when the reader asks for it. It is kept in the data folder.
import fs from 'fs';
import path from 'path';
import { config } from './config.mjs';
import { InputError } from './store.mjs';

const PAPERS = path.join(config.dataDir, 'papers');
export const ARXIV = /^\d{4}\.\d{4,5}(v\d+)?$/;
const lost = m => new InputError(m, 'network');
const kept = id => { try { const n = fs.readdirSync(PAPERS).find(x => x.startsWith(id + ' ') && x.endsWith('.pdf')); return n ? { arxiv: id, name: n, path: path.join(PAPERS, n) } : null; } catch { return null; } };
export const file = id => { const f = ARXIV.test(id) && kept(id); if (!f) throw new InputError('找不到這個檔案。', 'gone'); return fs.readFileSync(f.path); };
/** One paper from arXiv into the reader's folder, or the copy that is already there. */
export async function fetchPdf(id, title) {
  if (!ARXIV.test(id)) throw new InputError('這一篇沒有可以直接讀的全文。');
  if (kept(id)) return kept(id);
  if (config.test && !config.arxiv) throw new InputError('測試不連網。');
  let r, body; const base = config.arxiv || 'https://arxiv.org/pdf/';
  try { r = await fetch(base + id, { signal: AbortSignal.timeout(90000) }); if (r.ok && !(+r.headers.get('content-length') > config.maxPdfBytes)) body = Buffer.from(await r.arrayBuffer()); } catch { throw lost('連不到 arXiv，請再試一次。'); }
  if (!r.ok) throw lost(r.status === 404 ? 'arXiv 還沒有這一篇的 PDF。' : `arXiv 沒有給檔案（${r.status}），請晚一點再試。`);
  if (!body || body.length > config.maxPdfBytes) throw lost('這個檔案太大，請自己下載後再打開。');
  if (new URL(r.url).host !== new URL(base).host || !body.subarray(0, 1024).includes('%PDF-')) throw lost('arXiv 給的不是 PDF，請晚一點再試。');
  const name = `${id} ${title.replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100).replace(/[. ]+$/, '')}.pdf`, tmp = path.join(PAPERS, `.${process.pid}-${Date.now()}.part`);
  fs.mkdirSync(PAPERS, { recursive: true }); fs.writeFileSync(tmp, body);
  if (kept(id)) fs.rmSync(tmp); else fs.renameSync(tmp, path.join(PAPERS, name)); // another window was faster: that file may carry highlights by now
  return kept(id);
}
