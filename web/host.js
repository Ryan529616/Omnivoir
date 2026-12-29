// The program around the page: app/src/ReaderWindow.cs on Windows, mac/src/ReaderWindow.swift on a Mac. In an ordinary browser there is none, and `host` is null.
const wv = window.chrome?.webview, mac = window.webkit?.messageHandlers?.kgr; let on = {};

/* ---------- Windows: messages both ways, an answer carries the number of its question ---------- */
const waits = new Map(); let last = 0;
const callWindows = (m, file) => new Promise(ok => { const id = ++last; waits.set(id, ok); if (file) wv.postMessageWithAdditionalObjects({ ...m, id }, [file]); else wv.postMessage({ ...m, id }); });
wv?.addEventListener('message', e => {
  const m = e.data, handle = e.additionalObjects?.[0];
  if (m.id) { waits.get(m.id)?.({ ...m, handle }); waits.delete(m.id); } else on[m.do]?.(m, handle);
});

/* ---------- a Mac: every message is answered, and a file comes and goes in pieces of text ---------- */
const PIECE = 3 * 2 ** 20, MOST = 400 * 2 ** 20; // MOST: more than the reader opens; of such a file only the beginning is read
const TYPES = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };
/** What went wrong with a file comes as a DOMException, as from the browser's own handles. */
async function callMac(m, file) {
  const r = await mac.postMessage(file ? { ...m, name: file.name, size: file.size, at: file.lastModified } : m) || {};
  if (r.fault) throw new DOMException(r.text || r.fault, r.fault);
  if (r.handle) r.handle = new MacFile(r.handle); return r;
}
const bytesOf = s => { if (Uint8Array.fromBase64) return Uint8Array.fromBase64(s); const t = atob(s), b = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) b[i] = t.charCodeAt(i); return b; };
const textOf = b => { if (b.toBase64) return b.toBase64(); let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode.apply(null, b.subarray(i, i + 32768)); return btoa(s); };

/** A file on the disk, used like a FileSystemFileHandle. WebKit has none for real files.
 *  Its own data are plain, so IndexedDB takes it. What comes out of there again is only {kind, name, path}: the page then asks host.file(path) for a new one. */
class MacFile {
  constructor({ name, path }) { this.kind = 'file'; this.name = name; this.path = path; }
  async getFile() {
    const { id, size, at } = await callMac({ do: 'read', path: this.path }), parts = [], big = size > MOST;
    for (let got = 0, end = false; !end && got < size && !(big && got);) { const r = await callMac({ do: 'more', id }), b = bytesOf(r.data); parts.push(b); got += b.length; end = r.end; }
    if (big) await callMac({ do: 'drop', id });
    const f = new File(parts, this.name, { type: TYPES[this.name.split('.').at(-1).toLowerCase()] || '', lastModified: at }); if (big) Object.defineProperty(f, 'size', { value: size });
    // WebKit reads at most 100 MB of a File at once, the reader opens 200
    f.arrayBuffer = async () => { const b = new Uint8Array(f.size); for (let i = 0; i < b.length; i += PIECE) b.set(new Uint8Array(await f.slice(i, i + PIECE).arrayBuffer()), i); return b.buffer; };
    return f;
  }
  /** The file itself changes at close(), all at once. */
  async createWritable() {
    const { id } = await callMac({ do: 'write', path: this.path });
    return {
      async write(data) { const b = data instanceof Uint8Array ? data : new Uint8Array(await new Blob([data]).arrayBuffer()); for (let i = 0; i < b.length; i += PIECE) await callMac({ do: 'bytes', id, data: textOf(b.subarray(i, i + PIECE)) }); },
      async close() { await callMac({ do: 'finish', id }); },
      async abort() { await callMac({ do: 'drop', id }); },
    };
  }
  async isSameEntry(other) { return other?.path === this.path; }
  async queryPermission() { return 'granted'; }
  async requestPermission() { return 'granted'; }
}

if (mac) {
  /** A key from the menu bar. The page gets it as if it had been pressed outside every box. */
  const press = ({ key, code, meta }) => { document.body.dispatchEvent(new KeyboardEvent('keydown', { key, code, metaKey: meta, bubbles: true, cancelable: true })); };
  /** For `Omnivoir --self-check`: reads a small file, writes it back twice as long, and reads that. */
  const check = async m => {
    const h = new MacFile(m.handle), text = async () => (await h.getFile()).text(), was = await text(), w = await h.createWritable();
    await w.write(new TextEncoder().encode(was + was)); await w.close(); return was.length > 0 && await text() === was + was && structuredClone(h).path === h.path;
  };
  window.kgrHear = m => (m.do === 'press' ? press(m) : m.do === 'check' ? check(m) : void on[m.do]?.(m, m.handle && new MacFile(m.handle)));
  /** "Save as" with the system's dialog. */
  window.showSaveFilePicker = async o => { const r = await callMac({ do: 'save', name: o?.suggestedName || '' }); if (!r.handle) throw new DOMException('closed', 'AbortError'); return r.handle; };
}

const call = wv ? callWindows : callMac, tell = m => { if (wv) wv.postMessage(m); else mac.postMessage(m).catch(e => console.warn(e)); };
export const host = wv || mac ? {
  tell,
  captureArtifact: () => call({do:'artifactCapture'}),
  /** `handlers`: what the program may ask for, by name. */
  ready(handlers) { on = handlers; tell({ do: 'ready' }); },
  /** The system's file dialog: {path, handle}, or no path when it was closed. */
  pick: () => call({ do: 'pick' }),
  /** The system's dialog for a folder, starting at `path`: {path}, or no path when it was closed. */
  folder: path => call({ do: 'folder', path }),
  /** A file by its place on the disk: {handle} that may be read and written without asking again, or {missing}. */
  file: path => call({ do: 'file', path }),
  /** The same, only to look at it: a window that has it open does not come to the front. */
  peek: path => call({ do: 'peek', path }),
  /** Where a dropped or pasted file lies, '' when it is not on the disk. */
  pathOf: async file => { try { return (await call({ do: 'path' }, file)).path || ''; } catch { return ''; } },
  /** {login, openWith}: starting with the computer, and the "open with" list (on a Mac always true: Info.plist says it). */
  setup: () => call({ do: 'setup' }), set: (key, value) => call({ do: 'set', key, on: value }),
} : null;
