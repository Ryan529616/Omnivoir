# KG Reader

English | [繁體中文](README.zh-TW.md)

**[KG Reader 1.1.0](https://github.com/Ryan529616/kg-reader/releases/tag/v1.1.0)** adds document tabs, live reference highlights across windows, links from figures to the passages that cite them, and local OCR. Try the bundled PDF without signing in.

Back up your records before upgrading. The Windows installer reuses your existing installation and profile. To try a separate copy, extract the portable ZIP to a new folder and create an empty `data` folder next to `KGReader.exe` before launching.

**Follow a figure back to the argument behind it.** Draw a box around a chart to find the paragraphs that cite it. Jump to a referenced equation or table, then return to the original figure. Reading, highlights and local OCR work without an AI account.

![Following a sampled signal from a plot to its explanation and measurements](docs/sampling-en.gif)

## Try it without signing in

1. Choose **Try a sample PDF** on the first screen. You can also open the [three-page sample](web/samples/sampling-en.pdf) from **My reading**.
2. Press **B**, then drag over the orange plot on page 1. Expand **Passages & references**. Why do six cycles appear to become two?
3. Select **p. 2** for the explanation or **p. 3** for the measured values. Use the return button to go back. Press **H** to highlight, or **S** to select text.
4. To compare documents, use **+** for a tab or **New window** for a second display. A browser may open a tab instead, depending on its popup settings.

![Reader with Figure 1 and the linked excerpts](docs/sampling-en.png)

## Platform guide

| Platform | How to run | Scope |
| --- | --- | --- |
| Windows x64 | [Installer or portable ZIP](#download) | Native WebView2 window |
| macOS 14+, Apple silicon | [DMG](#on-a-mac) | Native WebKit window. Intel builds are unverified. |
| Linux | [Run from source](#run-it-from-source) | Browser mode. Tested on Ubuntu 24.04 under WSL2 with Chromium and Firefox. |

The [test workflow](.github/workflows/reader.yml) checks the two sample papers and local OCR without provider credentials.

## Reading with an optional assistant

You can use your own Claude, ChatGPT or Gemini account. Selecting a checkbox in **Passages & references** limits document sharing to the crop and checked excerpts. Review the preview before sending. **Crop only** includes no document text. **Use standard scope** restores automatic context. A question and any explicitly quoted answer still go to the provider.

The local search follows explicit numbers in readable text on the first 3,000 pages. Unnumbered illustrations, scans, split formulas and complex tables can be missed. Check the page link before relying on a number. Select up to eight excerpts totaling 2,700 characters.

**Preview features.** Design studio is experimental. When sharing a preview, the selected provider can receive its source, the prompt and an image of the visible frame or selected region. Check the attachment before sending. Glasses Studio is disabled by default in the public build. Set `KGR_GLASSES=1` before starting Reader to opt in. Camera and microphone features may require device permissions. The public build excludes the author's private research services and hardware receivers.

## Research studio · 1.0

Use **Discover** to save a paper, then **Studio** to compare it with another source, record an open question, or follow a topic. Start offline with **Packs → Learning · vectors to attention → Preview → Add to map**. Plan a path to `Transformer` in **Learn**.

- **Briefing** ranks public results against your questions, feedback and map. Manual checks are the default. Daily and weekly checks send the keywords you choose while the local server is running. Results can be incomplete. Revisions depend on versioned arXiv identifiers.
- **Compare** searches PDF text and notes locally. Asking, comparing, checking a claim or generating a study guide sends the selected evidence, filenames, page numbers and question to your model and uses its quota. Check the source and measurement conditions yourself. **Tables & gaps** tracks missing or unchecked evidence within your collection. **Hypotheses** lets you keep supporting and contrary passages side by side.
- Exchange references with Zotero via CSL JSON or common BibTeX fields. Preview, fork and merge packs from local JSON or an explicit public raw GitHub URL. Import wiki links from selected Obsidian notes and export Markdown. Review private terms and licenses before sharing. See [Reader Companion](COMPANION.md) for read-only Python and MCP access.
- Studio uses local `studio.json`, `radar.json` and `research.json` files. Back them up separately from map sync. Close the app before copying the data directory. Create an empty `data` directory beside the portable executable before first launch to isolate a trial. Keep that directory when upgrading.

## Discover, connect and revisit

Start with **Discover**. No account is needed to read the six offline guides, add concepts, search the graph or compare reading paths. In *FlashAttention*, try **Within a GPU** and **Across GPUs**. Add the connection to your map, explore *Ring Attention*, then follow its question to *Striped Attention*.

- **Knowledge** in the reader sidebar follows the current PDF page. Open a related entry to revisit its evidence. For a moved document, reopen the same PDF. **S** selects text and **B** frames a figure.
- **Discover → Build with AI** handles text, a region, a page, a PDF or up to ten PDFs. Preparation runs locally and shows the estimated request count. Starting extraction sends the selected text, page numbers, region images and scans of pages without text to the selected model. No reading history or map is attached. Each batch uses your own plan. Keep confidential material out. Check the drafts and edit or deselect them before adding anything. A text match alone does not verify a claim.
- **Discover → Graph** shows a saved source or the current preview, concepts and directed links. Drag nodes and pan or zoom. Search by alias, filter by year or project, select a depth or find a path. Up to 90 nodes are shown at a time. Change focus to explore the rest. Dashed links in Discovery are recommendations.
- **Search all three** sends the visible keywords to Crossref, OpenAlex and arXiv. You can choose a single service instead. Citing works sends an OpenAlex ID. Results are merged and ranked locally from terms, graph neighbours and open questions. Requests can be rate limited. Opening an arXiv PDF requests it from arXiv.
- **Share map** exports the selected concepts, categories, relations, identifiers and reading links. Review terms for sensitive content. **Import** previews the selection. Questions, summaries, source excerpts, filenames, projects and PDFs stay out of shared files.
- **Settings → Backup → Include reading map** is off by default. Your private backup contains questions, notes, filenames and excerpts in plain text. Use a trusted folder. Enable both map backup and sync on both computers to merge changes. Resolve concurrent versions in Discover. Turning it off leaves previous copies in place. The local `discovery.json` upgrades when edited. Older builds cannot read the new format. Back up before switching builds.

## Download

1. Go to [Releases](https://github.com/Ryan529616/kg-reader/releases/latest) and download the file that ends in `setup.exe`. If your browser says it isn't commonly downloaded, choose **Keep**.
2. Open it. The first time, Windows shows "Windows protected your PC", because I haven't paid for a code signing certificate. Choose **More info**, then **Run anyway**.
3. Choose **Install**. It installs for your account only and doesn't ask for administrator rights.

You need 64-bit Windows 11. You don't need to install Node.js or .NET. Windows 10 should work too, but I haven't tried it. If Smart App Control is turned on, Windows blocks the file and there is no **Run anyway**. I don't have a way around that yet.

If you'd rather not install anything, download the `windows-x64.zip` file instead, choose **Extract all**, and open `KGReader.exe` in the extracted folder. It doesn't work from inside the zip.

### On a Mac

You need Apple silicon (M1 or later) and macOS 14 or later. You don't need to install Node.js.

1. Download the file that ends in `mac-arm64.dmg` from [Releases](https://github.com/Ryan529616/kg-reader/releases/latest), open it, and drag KG Reader onto Applications.
2. Open it from Applications. The first time, macOS says it could not verify it, because I haven't paid for a certificate from Apple either. Choose **Done**, not **Move to Trash**.
3. Open **System Settings > Privacy & Security**, scroll down to **Security**, and choose **Open Anyway** next to KG Reader. You only do this once for each version.

The first time you press **Voice**, macOS asks whether KG Reader may use the microphone.

### Language

The interface is in English or Traditional Chinese and follows your system. You can change it in the settings, and you can choose another language for the answers there too.

## Connect your AI

Choose one provider. On Linux, install and sign in from a terminal, then use **Check again**.

| | Official program | Account you need |
|---|---|---|
| Claude | [Claude Code](https://code.claude.com/docs/en/setup) | A paid plan, Pro or higher |
| ChatGPT | [Codex](https://github.com/openai/codex) | A paid plan, Plus or higher |
| Gemini | [Antigravity CLI](https://antigravity.google/docs/getting-started?tab=cli) | Any Google account, free is fine |

The reader starts the official program on your computer and hands your question to it. You sign in inside that program. The reader never reads or stores your password or sign-in, and your questions count against your own plan.

## What you can do

- Box a formula, figure, circuit or table and ask about it. It first writes down what it read and then explains it, so you can check that it read it correctly.
- Select text to ask about it, translate it or highlight it.
- Ask for the main points, the method, the numbers or the limitations of the whole paper.
- Ask a question in the box on the start page, or have it find a file. You can read something else while it works. Select a file in the list to preview it, and select it again to open it.
- With ChatGPT, press **Voice** to talk instead of typing. You need a microphone, and Codex and your account have to support live voice.
- Turn the paper into a mind map, and ask about one point or several together.
- Save your highlights and notes back into the PDF.
- Save answers as Markdown notes. If you choose a notes folder, such as an Obsidian vault, your notes are used as reference when you ask.
- Open PowerPoint files too, if the computer has PowerPoint or LibreOffice, and put photos of handwritten notes next to a page.
- Share questions and highlights between two computers through a cloud folder.
- Group papers into workspaces, read two pages side by side, scroll sideways, switch to a dark page, and back up to a cloud folder.

![The mind map of a paper, with one branch selected](docs/mindmap.png)

![Opening a local sample on the start page](docs/start-en.png)

## Before you use it

In standard mode the selected provider can receive your question, document name, page text, images, earlier turns and matching notes. Home chat can include recent filenames and locations. Review **AI context** before asking. Restricting a document question excludes tools, personal notes and conversation history for that turn. To keep the document local, use **AI off** and avoid external lookup and sharing features. A voice call sends microphone audio through Codex to OpenAI. Keep confidential material out of connected services.

How each company uses this content depends on your account settings. Be careful with Gemini: Google may use your questions and answers to improve its products, and people may review them. You can run `agy` in a terminal, type `/config` and turn off Enable Telemetry, but I can't promise that this stops every use.

Answers can be wrong. Check important numbers and formulas against the page.

In the default Normal mode, it is your own Claude Code, Codex or Antigravity that reads with you, and it can use the same files, memory and tools as it does elsewhere. By default it asks you before it changes anything, but it won't ask about things you have already allowed in that program. Gemini also doesn't ask before it changes files in the system's temporary folder.

If you only want questions and answers, select the icon at the top right of the conversation to switch to Private. There are no tools there. The questions, the boxed images and the mind map are cleared when you close the window, and only what you saved as a note stays on this computer. The file name, the page you stopped at, and your highlights with their notes are still kept, so you can continue later. With ChatGPT, Codex still sends your own `~/.codex/AGENTS.md` if you have one. The reader can only ask it to ignore that file.

These companies may change their rules. If one of them stops working here, switch to another.

## Where your data is

Questions, highlights and settings are in `%LOCALAPPDATA%\KG Reader`, away from the program. On a Mac they are in `~/Library/Application Support/KG Reader`. Conversations in Normal mode are also kept in the history of Claude Code, Codex or Antigravity.

On Linux the default data directory is `$XDG_DATA_HOME/KG Reader`, falling back to `~/.local/share/KG Reader`. An existing `data/` next to the source or a `KGR_DATA_DIR` override takes precedence. Browser-only items such as recent file handles and saved books also depend on your browser profile.

On Windows, closing the window leaves the program in the system tray.

- **Update**: download the new setup and run it. It closes KG Reader by itself, and your records stay.
- **Remove**: go to **Settings > Apps > Installed apps** in Windows. It asks whether to delete your records as well, and keeps them unless you say yes. Your PDF files are never deleted.
- **If you use the zip**: right-click the icon and choose **Quit** first. To update, extract the new zip and delete the old folder. To remove it, turn off **Start in the background when you sign in to Windows** and the **Open with** entry in the settings, then delete the program folder. To delete your records as well, also delete `%LOCALAPPDATA%\KG Reader`.
- **From the zip to the setup**: quit KG Reader, run the setup, and delete the old folder. Your records are found again.
- **On a Mac**: after you close the window, the program stays in the Dock. Quit it with ⌘Q first. To update, drag the new version onto Applications and choose **Replace**. To remove it, move KG Reader from Applications to the Trash. To delete your records as well, also delete `~/Library/Application Support/KG Reader`.

## Run it from source

Use Node.js 22.13 or newer (tested on 24). On Windows, run `start.cmd`. On Linux or macOS run these commands in the extracted source directory.

```sh
npm ci --ignore-scripts
sh start.sh
```

Keep the terminal open. If the browser does not open, follow the loopback URL printed there. Press Ctrl+C to stop the service. To use an assistant on Linux, install and sign in to the provider's CLI on the host running Reader. A browser can ask you to choose a file again or download a new copy instead of overwriting the original.

For local checks, run `npm install --prefix tools --no-save --no-package-lock --ignore-scripts playwright-core@1.61.1`, then `node tools/node_modules/playwright-core/cli.js install chromium` and `node tools/reader-smoke.mjs chromium`. The test uses a temporary profile. See the workflow for OS dependencies and Firefox and WebKit checks.

To build the Mac program yourself, for example for a Mac with an Intel processor, install Node.js and Apple's command line tools (`xcode-select --install`), then run:

```
npm ci --ignore-scripts
sh mac/build.sh
```

Move `mac/out/KG Reader.app` to Applications. I haven't tried it on an Intel Mac. `mac/dmg.sh` makes the disk image.

To build the downloads yourself, you also need the .NET 10 SDK or later, and [Inno Setup 6](https://jrsoftware.org/isinfo.php) for the setup file:

```
npm ci
node tools/pack.mjs
```

The interface text in the code is in Traditional Chinese, and the English is in `locales/en.json`. `node tools/locale.mjs` lists what isn't translated yet.

If something doesn't work, open an [issue](https://github.com/Ryan529616/kg-reader/issues), in English or Chinese.

## License

[MIT](LICENSE). See the [third-party notices](licenses/THIRD-PARTY.txt) for PDF rendering, fonts, compression, OCR engines, language data and the desktop runtimes.

This is my own independent project and has no connection with Anthropic, OpenAI or Google. Claude, ChatGPT, Codex, Gemini and Antigravity are trademarks of their owners.
