// Slips: notes made from photos (a blackboard, a page of handwriting) that belong to a page of a PDF. A slip lies on its page, beside it, or
// before or after it like a sheet of its own. Here: what a slip may hold, what the model wrote turned into one, and photos in the format of an iPhone.
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFile } from 'child_process';
import { InputError, checkId, newId } from './store.mjs';
import { AgentError } from './agent/proc.mjs';
import { MAC } from './locale.mjs';

export const PLACES = ['side', 'on', 'before', 'after'], MOST = 8;
const str = (v, n) => String(v ?? '').replace(/\0/g, '').slice(0, n), part = (v, d) => Math.max(0, Math.min(1, Number.isFinite(+v) ? +v : d));
/** A part of a photo as fractions [left, top, right, bottom], or null for all of it. */
const cut = b => { if (!Array.isArray(b) || b.length !== 4) return null; const [l, t, r, d] = b.map(x => +part(x, 0).toFixed(4)); return r - l < 0.03 || d - t < 0.03 || (r - l > 0.97 && d - t > 0.97) ? null : [l, t, r, d]; };

/** What stands on a slip: {t: 'text' | 'more', md} and {t: 'pic', photo, box?, md}. `more` was added by the model. `photos`: how many there are. */
export function cleanBlocks(l, photos) {
  return (Array.isArray(l) ? l : []).slice(0, 40).map(b => {
    if (b?.t === 'pic') { const photo = Math.trunc(+b.photo), box = cut(b.box); return photo >= 0 && photo < photos ? { t: 'pic', photo, ...(box && { box }), md: str(b.md, 400).trim() } : null; }
    const md = str(b?.md, 6000).trim(); return md ? { t: b.t === 'more' ? 'more' : 'text', md } : null;
  }).filter(Boolean);
}
/** Where a slip is and how wide: x, y and w are parts of the page, and only count for one that lies on it. */
export const cleanPlace = (s, pages) => ({ page: Math.max(1, Math.min(pages || 1e5, Math.trunc(+s.page) || 1)), place: PLACES.includes(s.place) ? s.place : 'side', ...(s.place === 'on' && { x: part(s.x, 0.6), y: part(s.y, 0.5), w: Math.max(0.12, part(s.w, 0.37)) }) });
/** A new slip: only the photos, until a model has written it. */
export const fresh = (s, photos) => ({ id: checkId(s.id), ...cleanPlace(s), title: '', blocks: photos.map((_, i) => ({ t: 'pic', photo: i, md: '' })), photos, at: new Date().toISOString() });

/** The answer of the model as blocks. Its boxes are given in thousandths and get a little more room on each side. */
export function written(out, photos) {
  const blocks = cleanBlocks(out.blocks.map(b => {
    if (b.t !== 'pic') return b; const [l, t, r, d] = [b.left, b.top, b.right, b.bottom].map(x => x / 1000), ok = r - l >= 0.03 && d - t >= 0.03; return { ...b, photo: b.photo - 1, box: ok ? [l - 0.012, t - 0.012, r + 0.012, d + 0.012] : null };
  }), photos);
  if (!blocks.length) throw new AgentError('format', '這次沒有整理出內容，可以再試一次。');
  return { title: str(out.title, 80).replace(/\s+/g, ' ').trim(), blocks, unsure: out.unsure.map(u => str(u, 600).trim()).filter(Boolean).slice(0, 8) };
}

/** A photo in the format of an iPhone (HEIC) as JPEG, with what the system itself has for it. */
export async function jpeg(b64) {
  const buf = Buffer.from(String(b64 || ''), 'base64'), kind = buf.subarray(4, 12).toString('latin1'); if (!/^ftyp(heic|heix|heim|heis|hevc|hevx|mif1|msf1|avif)/.test(kind)) throw new InputError('打不開這張照片。');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kgr-photo-')), from = path.join(dir, 'a.heic'), to = path.join(dir, 'a.jpg');
  const run = (exe, args) => new Promise((ok, no) => execFile(exe, args, { timeout: 60000, windowsHide: true, env: { ...process.env, KGR_FROM: from, KGR_TO: to } }, e => (e ? no(e) : ok())));
  try {
    fs.writeFileSync(from, buf);
    if (MAC) await run('/usr/bin/sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '90', from, '--out', to]);
    else await run(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe'), ['-NoProfile', '-NonInteractive', '-Command', `$ErrorActionPreference='Stop'; Add-Type -AssemblyName PresentationCore; $i=[IO.File]::OpenRead($env:KGR_FROM); $d=[Windows.Media.Imaging.BitmapDecoder]::Create($i,'None','OnLoad'); $e=New-Object Windows.Media.Imaging.JpegBitmapEncoder; $e.QualityLevel=90; $e.Frames.Add([Windows.Media.Imaging.BitmapFrame]::Create([Windows.Media.Imaging.BitmapSource]$d.Frames[0])); $o=[IO.File]::Create($env:KGR_TO); $e.Save($o); $o.Close(); $i.Close()`]);
    const out = fs.readFileSync(to); if (out[0] !== 0xff || out.length < 500) throw new Error('empty'); return out.toString('base64');
  } catch (e) { console.warn('photo', String(e.message).slice(0, 300)); throw new InputError('這台電腦讀不了 iPhone 的 HEIC 照片。在 iPhone 的「設定」→「相機」→「格式」選「最相容」再拍，或把照片轉成 JPEG。'); }
  finally { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
}
export const photoId = () => newId();
