// PowerPoint files, read as the PDF that PowerPoint itself makes of them (on a Mac also Keynote, elsewhere LibreOffice). The file is never
// changed. Each PDF is made once and stays in data/slides under the fingerprint of the file it came from. It can always be made again, so
// it is not part of a backup, and the oldest ones go when there are many.
import { spawn } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { config } from './config.mjs';
import { InputError, checkSha, newId } from './store.mjs';
import { findExe } from './agent/proc.mjs';

const KINDS = /\.(pptx?|ppsx?)$/i, MANY = 80, LONG = +process.env.KGR_SLIDES_MS || 240000;
const home = () => path.join(config.dataDir, 'slides'), fileOf = sha => path.join(home(), checkSha(sha) + '.pdf');
class SlidesError extends InputError { constructor(m, code = 'failed') { super(m, code); } }

/* ---------- the programs that can do it ---------- */
// A window is never opened. The presentation gets a password it does not have, so that a locked one fails instead of asking. A PowerPoint the user has open stays open: that one has a window.
const WINDOWS = `$ErrorActionPreference = 'Stop'
$had = @(Get-Process POWERPNT -ErrorAction SilentlyContinue | ForEach-Object { $_.Id }); $ProgressPreference = 'SilentlyContinue'
try { $a = New-Object -ComObject PowerPoint.Application } catch { 'none'; exit 3 }
foreach ($x in @(Get-Process POWERPNT -ErrorAction SilentlyContinue)) { if ($had -notcontains $x.Id) { [Console]::Out.WriteLine("pid $($x.Id)") } }
$safe = $a.AutomationSecurity; $a.AutomationSecurity = 3; $p = $null
try { $p = $a.Presentations.Open($env:KGR_FROM + '::kg-reader::', -1, 0, 0); $p.SaveAs($env:KGR_TO, 32) }
finally { if ($p) { $p.Close() }; $a.AutomationSecurity = $safe; if (!$a.Visible -and $a.Presentations.Count -eq 0) { $a.Quit() } }`;
// Neither program can do it without a window, but it stays behind the others. Both live in a sandbox and would ask about a file that a script names; one that is opened as Finder does it comes with the
// right to read it. The same goes for the PDF of PowerPoint: as a mere name it makes PowerPoint ask, in a window that nobody sees. A file that is there already, handed over as a file, comes with the right
// to write it. (Its variable must not be called "out": to PowerPoint that word means something else.) A file that cannot be read leaves the program with a message; one that was started for this is then ended.
const mac = (app, all, save) => `on run {src, dst}
	set had to application "${app}" is running
	set hide to " -j"
	if had then set hide to ""
	set n to do shell script "basename " & quoted form of src & " | sed 's/[.][^.]*$//'"
	do shell script "open -g" & hide & " -a '${app}' " & quoted form of src
	set w to ""
	set t to current date
	repeat while w is "" and (current date) - t < 45
		delay 0.3
		try
			with timeout of 3 seconds
				tell application "${app}" to set l to name of every ${all}
			end timeout
			repeat with x in l
				if (x as text) starts with n then set w to x as text
			end repeat
		end try
	end repeat
	if w is "" then
		if not had then do shell script "pkill -x '${app}' || true"
		error "${app} did not open the file"
	end if
	${save}
	tell application "${app}"
		set d to ${all} w
		try
			${all === 'document' ? 'export d to theFile as PDF with properties {skipped slides:false}' : 'save d in theFile as save as PDF'}
		on error m number k
			close d saving no
			if not had then quit
			error m number k
		end try
		close d saving no
		if not had then quit
	end tell
end run`;
const POWERPOINT = mac('Microsoft PowerPoint', 'presentation', `do shell script "touch " & quoted form of dst
	set theFile to POSIX file dst`), KEYNOTE = mac('Keynote', 'document', 'set theFile to POSIX file dst');
const has = f => { try { return fs.statSync(f) && f; } catch { return ''; } }, full = f => { try { return fs.statSync(f).size > 0; } catch { return false; } }, app = n => ['/Applications', path.join(os.homedir(), 'Applications')].map(d => has(path.join(d, n))).find(Boolean) || '';
const office = () => findExe(process.platform === 'win32' ? 'soffice.exe' : 'soffice', ['C:/Program Files/LibreOffice/program', '/Applications/LibreOffice.app/Contents/MacOS']);
/** The ways there are on this computer, the best one first: [name, program, arguments, environment]. */
function ways(from, to, dir) {
  const l = [], cmd = process.env.KGR_SLIDES_CMD; if (cmd) return [['test', process.execPath, [cmd, from, to]]]; // test only: a stand-in script
  if (process.platform === 'win32') l.push(['PowerPoint', 'powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(WINDOWS, 'utf16le').toString('base64')], { KGR_FROM: from, KGR_TO: to }]);
  if (process.platform === 'darwin') for (const [name, there, script] of [['PowerPoint', app('Microsoft PowerPoint.app'), POWERPOINT], ['Keynote', app('Keynote.app') || app('Keynote Creator Studio.app'), KEYNOTE]]) if (there) l.push([name, '/usr/bin/osascript', ['-e', script, from, to]]);
  const o = office(); if (o) l.push(['LibreOffice', o, ['--headless', '--norestore', `-env:UserInstallation=file://${process.platform === 'win32' ? '/' : ''}${encodeURI(path.join(dir, 'profile').replace(/\\/g, '/'))}`, '--convert-to', 'pdf', '--outdir', path.dirname(to), from]]);
  return l;
}
/** Runs one of them: '' when the PDF is there, else what it said. */
const run = ([, exe, args, env], to) => new Promise(ok => {
  fs.rmSync(to, { force: true }); let said = '', over = false; const c = spawn(exe, args, { env: { ...process.env, ...env }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); for (const s of [c.stdout, c.stderr]) s.on('data', d => { said = (said + d).slice(-4000); });
  const end = why => { if (over) return; over = true; clearTimeout(late); ok(full(to) ? '' : why || said || 'nothing'); };
  const late = setTimeout(() => { c.kill(); for (const [, own] of said.matchAll(/\bpid (\d+)/g)) try { process.kill(+own); } catch { } end('late'); }, LONG); // only a PowerPoint that was started for this
  c.on('error', e => end(e.code === 'ENOENT' ? 'none' : e.message)).on('close', () => end());
});

/** Has it a password? A new file is then an old kind of container around the real one; an old file says so in its record of the last user. PowerPoint would ask for it in a window that nobody sees. */
function locked(b, isNew) {
  if (b.length < 8 || b.readUInt32BE(0) !== 0xd0cf11e0) return false; if (isNew) return true;
  for (let i = b.indexOf('f60f', 0, 'hex'); i >= 0; i = b.indexOf('f60f', i + 1, 'hex')) if (i + 14 <= b.length && b.readUInt32LE(i + 6) === 20 && b.readUInt32LE(i + 10) === 0xf3d1c4df) return true;
  return false;
}
/* ---------- one after the other ---------- */
let line = Promise.resolve(); const doing = new Map();
export const made = sha => !!has(fileOf(sha));
export function pdf(sha) { const f = fileOf(sha); let b; try { b = fs.readFileSync(f); } catch { throw new InputError('還沒有這份投影片的 PDF。', 'gone'); } const t = new Date(); try { fs.utimesSync(f, t, t); } catch { } return b; }
/** Takes the file as it arrives, checks that it is the one it says it is, and has it turned into a PDF. */
export async function make(req, { sha, name }) {
  checkSha(sha); if (!KINDS.test(name || '')) throw new InputError('這不是 PowerPoint 檔。');
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'kg-reader-slides-')), from = path.join(dir, `kg-reader-${newId()}${KINDS.exec(name)[0].toLowerCase()}`); // a name of its own: the scripts for the Mac find the presentation by it, and close it
  try {
    const h = crypto.createHash('sha256'), out = fs.createWriteStream(from); let n = 0;
    for await (const d of req) { n += d.length; if (n > config.maxPdfBytes) { out.destroy(); throw new InputError('檔案太大。', 'too-big'); } h.update(d); if (!out.write(d)) await new Promise(ok => out.once('drain', ok)); }
    await new Promise((ok, no) => out.end(e => (e ? no(e) : ok()))); if (h.digest('hex') !== sha) throw new InputError('檔案沒有完整送到，請再開一次。');
    if (locked(await fs.promises.readFile(from), /x$/i.test(from))) throw new SlidesError('這份 PowerPoint 有密碼保護，請先用 PowerPoint 移除密碼再開。', 'input');
    const work = doing.get(sha) || line.then(() => (made(sha) ? null : turn(sha, from, dir))); doing.set(sha, work); line = work.catch(() => { }); const by = await work; return { by };
  } finally { doing.delete(sha); await fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }).catch(() => { }); }
}
async function turn(sha, from, dir) {
  const to = from.replace(/\.\w+$/, '.pdf'), said = [];
  for (const w of ways(from, to, dir)) {
    let e = await run(w, to); if (/0x800706B[AE]|0x8001010[58]/i.test(e)) { await new Promise(ok => setTimeout(ok, 3000)); e = await run(w, to); } // the PowerPoint of the file before was just closing
    if (e) { said.push([w[0], e]); if (!/^none/.test(e)) console.error(new Date().toISOString(), 'slides', w[0], e.replace(/\s+/g, ' ').slice(0, 300)); if (e === 'late') break; continue; }
    const b = await fs.promises.readFile(to); if (b.subarray(0, 5).toString('latin1') !== '%PDF-') { said.push([w[0], 'no pdf']); continue; }
    await fs.promises.mkdir(home(), { recursive: true }); const f = fileOf(sha), t = `${f}.${newId()}.tmp`; await fs.promises.writeFile(t, b); await fs.promises.rename(t, f); tidy(); return w[0];
  }
  const real = said.filter(([, e]) => !/^none/.test(e)), [by, e] = real[0] || [];
  if (!by) throw new SlidesError(process.platform === 'darwin' ? '要打開 PowerPoint 檔，這台 Mac 要有 PowerPoint 或 Keynote。也可以先把它存成 PDF 再打開。' : '要打開 PowerPoint 檔，這台電腦要有 PowerPoint 或 LibreOffice。也可以先把它存成 PDF 再打開。', 'missing');
  if (/-1743|not authori[sz]ed/i.test(e)) throw new SlidesError(`Mac 沒有允許 KG Reader 使用 ${by}。到「系統設定」的「隱私權與安全性」，在「自動化」裡把它打開，再試一次。`);
  throw new SlidesError(e === 'late' ? `${by} 太久沒有做完。請先用它打開這份檔案，看有沒有要回答的視窗。` : `${by} 沒辦法把這份檔案轉成 PDF。請先用它打開看看，也可以自己存成 PDF 再打開。`);
}
/** The ones that were not opened for the longest time go first. */
function tidy() { try { const l = fs.readdirSync(home()).map(n => path.join(home(), n)).map(f => ({ f, t: fs.statSync(f).mtimeMs })).sort((a, b) => b.t - a.t); for (const { f } of l.slice(MANY)) fs.rmSync(f, { force: true }); } catch { } }
