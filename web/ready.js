// Getting one of the three programs onto this computer and signed in: on the start page as long as none of them can answer, and in the settings for each that cannot.
// Nothing is installed from here. The page copies the vendor's own command and opens a window to paste it in; signing in happens in the vendor's program and in the browser.
import { esc, icon } from './render.js';
import { api } from './api.js';
import { has } from './prefs.js';

/** Whose account answers, and the program of theirs that is run for it. */
export const VENDOR = { claude: 'Claude（Claude Code）', codex: 'ChatGPT（Codex）', gemini: 'Gemini（Antigravity）' };
const HOW = {
  claude: { need: '要有 Claude 的付費方案，Pro 以上。', line: 'irm https://claude.ai/install.ps1 | iex', more: 'https://code.claude.com/docs/en/setup' },
  codex: { need: '要有 ChatGPT 的付費方案，Plus 以上。', line: 'powershell -ExecutionPolicy ByPass -c "irm https://chatgpt.com/codex/install.ps1 | iex"', more: 'https://github.com/openai/codex#readme' },
  gemini: { need: '有 Google 帳號就好，免費也行。', line: 'irm https://antigravity.google/cli/install.ps1 | iex', more: 'https://antigravity.google/docs/getting-started?tab=cli' },
};
if (has.mac) Object.assign(HOW.claude, { line: 'curl -fsSL https://claude.ai/install.sh | bash' }), Object.assign(HOW.codex, { line: 'curl -fsSL https://chatgpt.com/codex/install.sh | sh' }), Object.assign(HOW.gemini, { line: 'curl -fsSL https://antigravity.google/cli/install.sh | bash' });
export const GOOGLE = 'Google 可能用這些問答改進產品，也可能由人員查看。在終端機執行 agy，輸入 /config，可以關掉 Enable Telemetry，但不保證這樣就完全不會用到。';
/** Can none of them answer? As long as one has not been asked, or did not say, this is not known. */
export const nobody = plans => Object.keys(VENDOR).every(v => plans[v]?.ok === false);
export const state = p => (p?.ok === true ? ['v', '已登入'] : p?.ok === false ? ['w', p.code === 'missing' ? '還沒安裝' : '還沒登入'] : ['', p?.busy ? '讀取中' : '讀不到狀態']);
/** The next thing to do about one that cannot answer: install its program, or sign in. */
export function step(v, p) {
  const h = HOW[v]; if (p?.ok !== false) return '';
  if(has.linux){
    const en=document.documentElement.lang.startsWith('en');
    const message=p.code==='missing'?
      (en?'Install the CLI on the Linux host running Reader.':'在執行 Reader 的 Linux 主機安裝命令列工具。'):
      (en?'Sign in from the terminal on the Linux host, then check again.':'請在 Linux 主機的終端機登入，再按「再檢查一次」。');
    return `<div class="stp"><p>${message}</p><a class="web" href="${h.more}" target="_blank" rel="noopener noreferrer">${en?'Official instructions':'官方說明'}</a></div>`;
  }
  if (p.code !== 'missing') return `<div class="stp"><button type="button" class="ln" data-sign="${v}">登入…</button><small>會開一個視窗，再到瀏覽器裡登入。</small></div>`;
  return `<div class="stp"><p>${h.need}</p><code>${esc(h.line)}</code><button type="button" class="ln" data-get="${v}">${icon('copy')}複製指令，打開 PowerShell</button><small>在打開的視窗按右鍵貼上，再按 Enter。<a class="web" href="${h.more}" target="_blank" rel="noopener noreferrer">官方說明</a></small></div>`;
}
/** The card on the start page. */
export const card = plans => `<div class="rh"><h2>需要解釋或翻譯時，再連上 AI</h2><button type="button" class="ln" data-check>再檢查一次</button></div>
  <p>回答的是你自己帳號裡的 AI，三家選一家就好。裝一次、登入一次，之後不用再管。</p>
  <details id="aiSetup"><summary>設定 AI 帳號</summary><div class="trio">${Object.keys(VENDOR).map(v => { const [c, t] = state(plans[v]); return `<section><h3>${VENDOR[v]}<span class="tg ${c}">${t}</span></h3>${step(v, plans[v])}</section>`; }).join('')}</div></details>`;
let since = 0; // when a step was last begun: for a while, coming back to the reader is a reason to look again
export const underWay = () => Date.now() - since < 1800e3;
/** For a click on one of the buttons above; true when it was one. */
export async function press(e, say) {
  const get = e.target.closest('[data-get]')?.dataset.get, sign = e.target.closest('[data-sign]')?.dataset.sign; if (!get && !sign) return false;
  since = Date.now(); let copied = true;
  if (get) try { await navigator.clipboard.writeText(HOW[get].line); } catch { copied = false; }
  try { await api('window', { what: sign || 'shell' }); if (!copied) say('瀏覽器不讓網頁複製，請自己選取那一行指令。'); } catch (x) { say(x.message); }
  return true;
}
