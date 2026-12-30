# Omnivoir guide

[Overview](README.md) · [繁體中文](GUIDE.zh-TW.md) · [Interactive demo](https://ryan529616.github.io/Omnivoir/#en) · [v1.2.4](https://github.com/Ryan529616/Omnivoir/releases/tag/v1.2.4)

**Upgrading**　Close the previous version and back up your original documents. If 1.2.0 cannot check for updates, download this release manually. Update custom Windows shortcuts to Omnivoir.exe.

If only the old default KG Reader folder exists, first launch copies it to a sibling folder named KG Reader.backup-XXXXXX/data and renames the original to Omnivoir. Allow enough space for one copy. When both folders exist, Omnivoir uses its own folder and leaves the old one untouched. To restore, quit the app, set the current folder aside and copy the backed-up data folder into its place as Omnivoir. Uninstalling leaves that backup intact.

Custom KGR_DATA_DIR paths and portable data folders stay in place. For portable upgrades, copy the existing data folder next to the new executable before starting it. Verify your records before removing the old copy.

## Find your place

On your first visit, choose **Try a sample PDF** in the middle or type a question on the right. After your first document, **Continue reading** takes the place of the welcome screen. In a narrow window, choose **Chat** to open the conversation.

![Welcome screen and conversation](docs/start-en.png)

Return to your current file from Home. Search local files, lessons and imported books in Collection. Create a workspace with the plus button and group files by topic without moving the originals.

Choose **Compare papers** in a workspace to start with its files and child folders. PDFs added manually are included in that comparison. Hypotheses, evidence and the knowledge map remain shared across workspaces. **Discuss** brings up the current conversation. Review the AI context before sending.

The first row holds document tabs and window controls. The second row has navigation, zoom, annotation and reading tools. The more menu opens discovery, research and design. In narrow windows use the top left button to open the sidebar.

![Following a sampled signal from a plot to its explanation and measurements](docs/sampling-en.png)

## Try it without signing in

1. Choose **Try a sample PDF** on the first screen. You can also open the [three-page sample](web/samples/sampling-en.pdf) from **Reading tools**.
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

## Research tools

Use **Discover** to save a paper, then **Research tools** to compare it with another source, record an open question, or follow a topic. Start offline with **Packs → Learning · vectors to attention → Preview → Add to map**. Plan a path to `Transformer` in **Learn**.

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

1. Download the [Windows x64 installer](https://github.com/Ryan529616/Omnivoir/releases/download/v1.2.4/Omnivoir-1.2.4-setup.exe). It includes Node.js and .NET.
2. This build is unsigned. Compare the SHA-256 digest with [SHA256SUMS.txt](https://github.com/Ryan529616/Omnivoir/releases/download/v1.2.4/SHA256SUMS.txt) and check the source before opening it. If Windows or your organization blocks it, follow your device policy.
3. Choose **Install** to install for your Windows account.

If you'd rather not install anything, download the `windows-x64.zip` file instead, choose **Extract all**, and open `Omnivoir.exe` in the extracted folder. It doesn't work from inside the zip.

### On a Mac

You need Apple silicon (M1 or later) and macOS 14 or later. You don't need to install Node.js.

1. Download the [Apple silicon disk image](https://github.com/Ryan529616/Omnivoir/releases/download/v1.2.4/Omnivoir-1.2.4-mac-arm64.dmg) and verify its SHA-256 against the release checksums.
2. Open the disk image and drag **Omnivoir** to **Applications**. This build has an ad hoc signature and has not been notarized by Apple. Check the source and your Mac’s security policy before opening it.

The first time you press **Voice**, macOS asks whether Omnivoir may use the microphone.

### Language

The interface is in English or Traditional Chinese and follows your system. You can change it in the settings, and you can choose another language for the answers there too.

## Connect your AI

On Windows and macOS, open **Settings → Models** to check your accounts. If you signed in from a terminal, return to this panel to refresh the model list. **Sign in** checks your account before opening a sign-in window. If **Waiting for sign-in** persists, finish signing in with the provider and select **Check again**.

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

Questions, highlights and settings are in `%LOCALAPPDATA%\Omnivoir`, away from the program. On a Mac they are in `~/Library/Application Support/Omnivoir`. Conversations in Normal mode are also kept in the history of Claude Code, Codex or Antigravity.

On Linux the default data directory is `$XDG_DATA_HOME/Omnivoir`, falling back to `~/.local/share/Omnivoir`. An existing `data/` next to the source or a `KGR_DATA_DIR` override takes precedence. Browser-only items such as recent file handles and saved books also depend on your browser profile.

**Settings → Updates** checks GitHub for the latest stable release once a day while the reader is open. This is on by default. Disable automatic checks here, or set `KGR_NO_UPDATES=1` before starting for no update requests. No documents, questions or file names accompany the request.

**Mac with Apple silicon** — Versions through 1.2.3 require a manual upgrade. Quit Omnivoir and replace it in Applications with a build that supports signed updates. For subsequent releases, choose **Download and verify**, then **Install and restart**. Background downloads are optional. Finish active work and private reading, save highlights and keep tab restoration enabled to reopen your windows, reading positions and drafts. Omnivoir keeps the previous app until the replacement finishes starting. If startup fails, it tries to put the previous app back. A read-only volume, missing update signature or build without a trusted key requires manual installation. The project's update signature is separate from Apple notarization.

On Windows, closing the window leaves the program in the system tray.

- **Installed Windows app** — Review the release notes, then select **Download and verify**. Background downloads are optional. The app compares the installer with the SHA-256 digest reported by GitHub. This check does not establish a publisher signature. Confirm **Install and restart** to continue. The reader normally restores the windows, tabs, positions and drafts it saved for this update. Finish active requests and private reading first. For files held only in memory, save a copy before closing the tab. You can also download and run the setup manually.
- **Remove**: go to **Settings > Apps > Installed apps** in Windows. It asks whether to delete your records as well, and keeps them unless you say yes. Your PDF files are never deleted.
- **If you use the zip**: right-click the icon and choose **Quit** first. To update, extract the new zip and delete the old folder. To remove it, turn off **Start in the background when you sign in to Windows** and the **Open with** entry in the settings, then delete the program folder. To delete your records as well, also delete `%LOCALAPPDATA%\Omnivoir`.
- **From the zip to the setup**: quit the reader, run the setup, and delete the old folder. Your records are found again.
- **On a Mac**: after you close the window, the program stays in the Dock. Quit it with ⌘Q first. To update, drag the new version onto Applications and choose **Replace**. To remove it, move Omnivoir from Applications to the Trash. To delete your records as well, also delete `~/Library/Application Support/Omnivoir`.

## Run it from source

Use Node.js 22.13 or newer (tested on 24). On Windows, run `start.cmd`. On Linux or macOS run these commands in the extracted source directory.

```sh
npm ci --ignore-scripts
sh start.sh
```

Keep the terminal open. If the browser does not open, follow the loopback URL printed there. Press Ctrl+C to stop the service. To use an assistant on Linux, install and sign in to the provider's CLI on the host running Reader. A browser can ask you to choose a file again or download a new copy instead of overwriting the original.

For local checks, run `npm install --prefix tools --no-save --no-package-lock --ignore-scripts playwright-core@1.66.1`, then `node tools/node_modules/playwright-core/cli.js install chromium` and `node tools/reader-smoke.mjs chromium`. The test uses a temporary profile. See the workflow for OS dependencies and Firefox and WebKit checks.

To build the Mac program yourself, for example for a Mac with an Intel processor, install Node.js and Apple's command line tools (`xcode-select --install`), then run:

```
npm ci --ignore-scripts
sh mac/build.sh
```

Move `mac/out/Omnivoir.app` to Applications. I haven't tried it on an Intel Mac. `mac/dmg.sh` makes the disk image.

**Maintainers** — For signed updates, set `OMNIVOIR_UPDATE_KEY_FILE` to an absolute path in a private folder outside the source tree. Run `node mac/sign-update.mjs init` once on the release Mac, back up the private key securely, and reuse it for every release. With that variable set, `mac/dmg.sh` embeds the public key and produces a detached `.dmg.sig`. Publish both the DMG and its signature as assets of the same stable GitHub release. Never upload the private key. A different key requires a manual upgrade.

To build the downloads yourself, you also need the .NET 10 SDK or later, and [Inno Setup 6](https://jrsoftware.org/isinfo.php) for the setup file:

```
npm ci
node tools/pack.mjs
```

The interface text in the code is in Traditional Chinese, and the English is in `locales/en.json`. `node tools/locale.mjs` lists what isn't translated yet.

If something doesn't work, open an [issue](https://github.com/Ryan529616/Omnivoir/issues), in English or Chinese.

## License

[MIT](LICENSE). See the [third-party notices](licenses/THIRD-PARTY.txt) for PDF rendering, fonts, compression, OCR engines, language data and the desktop runtimes.

This is my own independent project and has no connection with Anthropic, OpenAI or Google. Claude, ChatGPT, Codex, Gemini and Antigravity are trademarks of their owners.
