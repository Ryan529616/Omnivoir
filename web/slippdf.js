// A copy of the PDF with the slips in it: beside a page that is made wider for them, on the page, or as sheets of their own. The opened file is never touched.
// pdf.js puts the sheets in and writes the file anew. It cannot make a page wider, so what is still missing is added behind, the way every PDF is changed.
import * as pdfjs from '/vendor/pdfjs/legacy/build/pdf.min.mjs';
import { SaveError, highlight } from './pdfsave.js';

const enc = new TextEncoder(), latin = new TextDecoder('latin1'), num = x => +x.toFixed(3) + '';
const join = parts => { const l = parts.map(p => (typeof p === 'string' ? enc.encode(p) : p)), out = new Uint8Array(l.reduce((s, p) => s + p.length, 0)); let at = 0; for (const p of l) { out.set(p, at); at += p.length; } return out; };
const wide = s => '<FEFF' + [...Array(s.length)].map((_, i) => s.charCodeAt(i).toString(16).padStart(4, '0')).join('').toUpperCase() + '>';

/* ---------- reading what pdf.js wrote ---------- */
const GAP = /(?:[\0\t\n\f\r ]+|%[^\r\n]*)*/y, WORD = /(?:\/[^\0\t\n\f\r ()<>[\]{}/%]*|[^\0\t\n\f\r ()<>[\]{}/%]+)/y;
/** Where the thing that starts at `i` ends. */
function past(t, i) {
  const skip = j => { GAP.lastIndex = j; GAP.exec(t); return GAP.lastIndex; }; i = skip(i); const c = t[i];
  if (c === '(') { let d = 0; for (; i < t.length; i++) { if (t[i] === '\\') i++; else if (t[i] === '(') d++; else if (t[i] === ')' && !--d) return i + 1; } throw new Error('string'); }
  if (c === '<' && t[i + 1] !== '<') { const e = t.indexOf('>', i); if (e < 0) throw new Error('hex'); return e + 1; }
  if (c === '[' || c === '<') { const end = c === '[' ? ']' : '>>'; i = skip(i + end.length); while (!t.startsWith(end, i)) { if (i >= t.length) throw new Error('open'); i = skip(past(t, i)); } return i + end.length; }
  WORD.lastIndex = i; if (!WORD.exec(t)) throw new Error('word'); return WORD.lastIndex;
}
const REF = /[\0\t\n\f\r ]*(\d+)[\0\t\n\f\r ]+(\d+)[\0\t\n\f\r ]+R(?![\w])/y;
/** A dictionary as a map of name → the text of its value. */
export function entries(t) {
  const out = new Map(); let i = t.indexOf('<<') + 2; if (i < 2) throw new Error('dict');
  for (;;) {
    GAP.lastIndex = i; GAP.exec(t); i = GAP.lastIndex; if (t.startsWith('>>', i)) return out; const k = past(t, i), name = t.slice(i, k); if (name[0] !== '/') throw new Error('name');
    REF.lastIndex = k; const v = REF.exec(t) ? REF.lastIndex : past(t, k); out.set(name.slice(1), t.slice(k, v).trim()); i = v;
  }
}
const refs = v => [...(v || '').matchAll(/(\d+)\s+\d+\s+R/g)].map(m => +m[1]), dict = m => `<<${[...m].map(([k, v]) => `/${k} ${v}`).join('\n')}>>`;
async function inflate(b) { return new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer()); }

/** The objects of a file that was written in one go, with a table that is a stream. */
async function table(b) {
  const from = +/startxref\s+(\d+)\s+%%EOF\s*$/.exec(latin.decode(b.subarray(-80)))[1], packed = new Map(), at = new Map();
  async function stream(pos) {
    const head = latin.decode(b.subarray(pos, pos + 4096)), s = /stream\r?\n/.exec(head), d = entries(head), start = pos + s.index + s[0].length, raw = b.subarray(start, start + +d.get('Length')); if (d.has('DecodeParms')) throw new Error('filter');
    return { d, data: d.has('Filter') ? await inflate(raw) : raw };
  }
  const { d, data } = await stream(from), n = v => v.match(/\d+/g).map(Number), W = n(d.get('W')), I = d.has('Index') ? n(d.get('Index')) : [0, +d.get('Size')]; let p = 0;
  const take = k => { let v = 0; while (k--) v = v * 256 + data[p++]; return v; };
  for (let i = 0; i < I.length; i += 2) for (let k = 0; k < I[i + 1]; k++) at.set(I[i] + k, [W[0] ? take(W[0]) : 1, take(W[1]), take(W[2])]);
  /** An object that is no stream, as text. */
  async function get(id) {
    const [kind, a, i] = at.get(id) || []; if (kind === 1) { const t = latin.decode(b.subarray(a, a + 65536)), s = t.indexOf('obj') + 3; return t.slice(s, past(t, s)); } if (kind !== 2) throw new Error('object ' + id);
    if (!packed.has(a)) { const { d, data } = await stream(at.get(a)[1]), t = latin.decode(data), first = +d.get('First'), head = t.slice(0, first).trim().split(/\s+/).map(Number); packed.set(a, { t, first, head }); }
    const { t, first, head } = packed.get(a), s = first + head[i * 2 + 1]; if (head[i * 2] !== id) throw new Error('packed ' + id); return t.slice(s, past(t, s));
  }
  return { d, from, get, size: +d.get('Size') };
}

/* ---------- writing ---------- */
/** A file with one page that is one picture. */
function sheet({ jpeg, pw, ph }, w, h) {
  const paint = `q ${num(w)} 0 0 ${num(h)} 0 0 cm /Im0 Do Q`, objs = [['<</Type/Catalog/Pages 2 0 R>>'], ['<</Type/Pages/Count 1/Kids[3 0 R]>>'], [`<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${num(w)} ${num(h)}]/Resources<</XObject<</Im0 5 0 R>>>>/Contents 4 0 R>>`], [`<</Length ${paint.length}>>stream\n${paint}\nendstream`], picture(jpeg, pw, ph)];
  const out = ['%PDF-1.7\n'], at = []; let pos = out[0].length; objs.forEach((o, i) => { const part = join([`${i + 1} 0 obj\n`, ...o, '\nendobj\n']); at.push(pos); pos += part.length; out.push(part); });
  out.push(`xref\n0 ${objs.length + 1}\n0000000000 65535 f\r\n${at.map(a => `${String(a).padStart(10, '0')} 00000 n\r\n`).join('')}trailer\n<</Size ${objs.length + 1}/Root 1 0 R>>\nstartxref\n${pos}\n%%EOF\n`); return join(out);
}
const picture = (jpeg, w, h) => [`<</Type/XObject/Subtype/Image/Width ${w}/Height ${h}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${jpeg.length}>>stream\n`, jpeg, '\nendstream'];

/** Adds the slips that lie on a page or beside it. on: [{at: number of the page in this file, from 0, box, rotate, need: [l,b,r,t], ...slip}] */
async function stick(b, on) {
  const t = await table(b), pages = [], objs = []; if (t.d.has('Encrypt')) throw new SaveError(LOCKED);
  const walk = async id => { const d = entries(await t.get(id)); if (d.get('Type') === '/Pages') for (const k of refs(d.get('Kids'))) await walk(k); else pages.push({ id, d }); }; await walk(refs(entries(await t.get(refs(t.d.get('Root'))[0])).get('Pages'))[0]);
  let next = t.size; const add = (id, parts) => { objs.push([id, parts]); return id; };
  for (const at of new Set(on.map(s => s.at))) {
    const pg = pages[at], l = on.filter(s => s.at === at), list = [];
    for (const s of l) {
      const im = add(next++, picture(s.jpeg, s.pw, s.ph)), c = num(s.fold), W = num(s.w), H = num(s.h), a = s.rotate * Math.PI / 180, cos = Math.round(Math.cos(a)), sin = Math.round(Math.sin(a)); // the corner that is folded over stays open, so the page shows there
      const paint = `q 0 0 m 0 ${H} l ${W} ${H} l ${W} ${c} l ${num(s.w - s.fold)} 0 l h W n ${W} 0 0 ${H} 0 0 cm /Im0 Do Q`, form = add(next++, [`<</Type/XObject/Subtype/Form/BBox[0 0 ${W} ${H}]/Matrix[${cos} ${sin} ${-sin} ${cos} 0 0]/Resources<</XObject<</Im0 ${im} 0 R>>>>/Length ${paint.length}>>stream\n${paint}\nendstream`]);
      list.push(add(next++, [`<</Type/Annot/Subtype/Stamp/Rect[${s.rect.map(num).join(' ')}]/F 4/Name/Note/T(KG Reader)/NM(${s.id.replace(/[^\w-]/g, '')})/Contents ${wide(s.said)}/P ${pg.id} 0 R/AP<</N ${form} 0 R>>>>`]));
    }
    const d = pg.d, had = d.get('Annots'), old = !had ? '' : had[0] === '[' ? had.slice(1, -1) : (await t.get(refs(had)[0])).trim().slice(1, -1); d.set('Annots', `[${old} ${list.map(i => `${i} 0 R`).join(' ')}]`);
    const grow = v => { const n = v.match(/-?[\d.]+/g).map(Number); return [Math.min(n[0], n[2]), Math.min(n[1], n[3]), Math.max(n[0], n[2]), Math.max(n[1], n[3])]; }, { need } = l[0]; if (need) for (const k of ['CropBox', 'MediaBox']) if (d.has(k)) { const n = grow(d.get(k)); d.set(k, `[${[Math.min(n[0], need[0]), Math.min(n[1], need[1]), Math.max(n[2], need[2]), Math.max(n[3], need[3])].map(num).join(' ')}]`); }
    add(pg.id, [dict(d)]);
  }
  const out = [b, '\n'], pos = new Map(); let at = b.length + 1; for (const [id, parts] of objs) { const o = join([`${id} 0 obj\n`, ...parts, '\nendobj\n']); pos.set(id, at); at += o.length; out.push(o); }
  const own = next++, ids = [...pos.keys(), own].sort((x, y) => x - y); pos.set(own, at); const body = new Uint8Array(ids.length * 7), view = new DataView(body.buffer); ids.forEach((id, i) => { body[i * 7] = 1; view.setUint32(i * 7 + 1, pos.get(id)); });
  const runs = []; for (const id of ids) { if (runs.length && runs.at(-1)[0] + runs.at(-1)[1] === id) runs.at(-1)[1]++; else runs.push([id, 1]); }
  out.push(`${own} 0 obj\n<</Type/XRef/Size ${next}/Prev ${t.from}/W[1 4 2]/Index[${runs.flat().join(' ')}]/Root ${t.d.get('Root')}${t.d.has('Info') ? '/Info ' + t.d.get('Info') : ''}${t.d.has('ID') ? '/ID ' + t.d.get('ID') : ''}/Length ${body.length}>>stream\n`, body, `\nendstream\nendobj\nstartxref\n${at}\n%%EOF\n`); return join(out);
}

const LOCKED = '這份 PDF 有加密保護，便利貼放不進去。';
/**
 * @param {Uint8Array} bytes the file as it was opened
 * @param {object[]} marks highlights, written in as well
 * @param {(size:(n:number)=>Promise<{w:number,h:number}>)=>Promise<object[]>} draw slips as pictures: {id, page, place, said, jpeg, pw, ph, x, y, w, h, fold}, places in points from the top left of the page as it is seen
 */
export async function withSlips(bytes, marks, draw) {
  const task = pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false, enableXfa: false }); let out, count, extra;
  try {
    const pdf = await task.promise; if (await pdf.getPermissions()) throw new SaveError(LOCKED); const port = async n => (await pdf.getPage(n)).getViewport({ scale: 1 });
    const slips = await draw(async n => { const v = await port(n); return { w: v.width, h: v.height }; }), sheets = slips.filter(s => ['before', 'after'].includes(s.place)); if (marks.length) highlight(pdf, marks); count = pdf.numPages; extra = sheets.length;
    out = await pdf.extractPages([{ document: null }, ...sheets.map(s => ({ document: sheet(s, s.w, s.h), insertAfter: s.page - (s.place === 'before' ? 2 : 1) }))]); if (!out) throw new Error('empty');
    const on = []; for (const s of slips) if (!sheets.includes(s)) {
      const v = await port(s.page), flat = (x0, y0, x1, y1) => { const a = v.convertToPdfPoint(x0, y0), b = v.convertToPdfPoint(x1, y1); return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])]; }, beside = slips.filter(x => x.page === s.page && x.place === 'side'), k = Math.hypot(...v.transform.slice(0, 2));
      on.push({ ...s, at: s.page - 1 + sheets.filter(x => x.page < s.page || (x.page === s.page && x.place === 'before')).length, w: s.w / k, h: s.h / k, fold: s.fold / k, rotate: v.rotation, rect: flat(s.x, s.y, s.x + s.w, s.y + s.h), need: beside.length ? flat(0, 0, Math.max(...beside.map(x => x.x + x.w)) + EDGE, Math.max(v.height, ...beside.map(x => x.y + x.h + EDGE))) : null });
    }
    if (on.length) out = await stick(out, on);
  } catch (e) { if (e instanceof SaveError) throw e; console.warn(e); throw new SaveError(e?.name === 'PasswordException' ? LOCKED : '這份 PDF 的結構比較特別，便利貼放不進去。'); } finally { task.destroy(); }
  // looked at once more before anyone gets it
  const again = pdfjs.getDocument({ data: out.slice(), isEvalSupported: false, enableXfa: false }); try { const pdf = await again.promise; if (pdf.numPages !== count + extra) throw new Error('pages'); } catch (e) { console.warn(e); throw new SaveError('寫好後檢查不過，所以沒有存。閱讀器裡的便利貼都還在。'); } finally { again.destroy(); }
  return out;
}
const EDGE = 8; // white next to the last slip

/* ---------- a slip as a picture ---------- */
const asData = blob => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(blob); }), fonts = new Map();
/** The rules of this page that touch what is inside `el`, with the fonts of the formulas in them. */
async function rules(el) {
  const out = [], faces = [], used = new Set([...el.querySelectorAll('.katex *')].map(e => getComputedStyle(e).fontFamily.split(',')[0].replace(/["']/g, '').trim())), hits = s => { try { return !!el.querySelector(s); } catch { return false; } };
  const walk = l => { for (const r of l) {
    if (r instanceof CSSFontFaceRule) { if (used.has(r.style.getPropertyValue('font-family').replace(/["']/g, '').trim())) faces.push(r); }
    else if (r.selectorText) { if (r.selectorText === ':root' || hits(r.selectorText.replace(/::?(before|after|marker|selection)\b/g, ''))) out.push(r.cssText); } else if (r.cssRules && (!r.media || matchMedia(r.media.mediaText).matches)) walk(r.cssRules);
  } };
  for (const s of document.styleSheets) walk(s.cssRules);
  for (const r of faces) { const u = new URL(/url\("?([^")]+\.woff2)/.exec(r.cssText)[1], r.parentStyleSheet.href || location.href).href; if (!fonts.has(u)) fonts.set(u, fetch(u).then(x => x.blob()).then(asData)); out.push(`@font-face{font-family:"${r.style.getPropertyValue('font-family').replace(/["']/g, '')}";font-weight:${r.style.getPropertyValue('font-weight') || 400};font-style:${r.style.getPropertyValue('font-style') || 'normal'};src:url(${await fonts.get(u)})}`); }
  return out.join('\n');
}
const APPLE = navigator.vendor.startsWith('Apple');
/** Draws an element that is W × H large as a JPEG, `k` times as large. WebKit puts whatever has a position (formulas) in the wrong place when the scale is in the drawing, so there it is left to the canvas. Photos are painted by hand: inside such a drawing WebKit leaves them out. */
export async function drawn(el, W, H, k) {
  k = Math.min(k, Math.sqrt(16e6 / (W * H))); const wrap = document.createElement('div'); wrap.id = 'slips'; const c = el.cloneNode(true), whole = el.getBoundingClientRect(), rel = (r, z = whole.width / W) => ({ x: (r.left - whole.left) / z, y: (r.top - whole.top) / z, w: r.width / z, h: r.height / z }), photos = [...el.querySelectorAll('img')].map(i => ({ i, at: rel(i.getBoundingClientRect()), hole: rel((i.closest('.shot') || i).getBoundingClientRect()), round: parseFloat(getComputedStyle(i.closest('.shot') || i).borderTopLeftRadius) || 0 })); for (const i of c.querySelectorAll('img')) i.remove(); Object.assign(c.style, { position: 'static', transform: 'none', width: W + 'px', clipPath: 'none', boxShadow: 'none', borderRadius: '0' }); wrap.append(c); const css = await rules(el.parentNode);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" ${APPLE ? `width="${W}" height="${H}"` : `width="${Math.round(W * k)}" height="${Math.round(H * k)}" viewBox="0 0 ${W} ${H}"`}><style>${css.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</style><foreignObject x="0" y="0" width="${W}" height="${H}">${new XMLSerializer().serializeToString(wrap)}</foreignObject></svg>`;
  const im = new Image(); im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); await im.decode(); const cv = document.createElement('canvas'); cv.width = Math.round(W * k); cv.height = Math.round(H * k); const g = cv.getContext('2d'); g.fillStyle = '#fff0a8'; g.fillRect(0, 0, cv.width, cv.height); if (APPLE) { g.drawImage(im, 0, 0, cv.width, cv.height); await new Promise(ok => setTimeout(ok, 80)); g.fillRect(0, 0, cv.width, cv.height); } g.drawImage(im, 0, 0, cv.width, cv.height); // the fonts inside are only looked for by the first drawing there
  for (const { i, at, hole, round } of photos) { g.save(); g.beginPath(); g.roundRect(hole.x * k, hole.y * k, hole.w * k, hole.h * k, round * k); g.clip(); g.drawImage(i, at.x * k, at.y * k, at.w * k, at.h * k); g.restore(); }
  const blob = await new Promise(ok => cv.toBlob(ok, 'image/jpeg', 0.92)); return { jpeg: new Uint8Array(await blob.arrayBuffer()), pw: cv.width, ph: cv.height };
}
export { asData };
