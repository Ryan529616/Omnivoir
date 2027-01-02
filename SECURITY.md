# Security policy

[繁體中文](#安全回報)

## Report a vulnerability

Please [report it privately](../../security/advisories/new) instead of opening a public issue. You need a GitHub account. Only you and the maintainer can see the report until an advisory is published.

Include the Omnivoir version, your operating system, the steps to reproduce it and what someone could do with it. If a file triggers the problem, attach a small one you made for the report. Leave out private documents, passwords, tokens and your data folder.

There is no guaranteed response time and no bug bounty.

## Supported versions

Only the [latest release](../../releases/latest) gets security fixes. Please check that the problem still happens there.

## Good things to report

- A website or another device can read your documents or records, or control Omnivoir.
- Opening a PDF, slide deck or image runs code or reads other files.
- Something is sent to an AI provider that the AI context did not show, or while AI is off.
- The updater accepts a download that does not match the GitHub release or, on a Mac, the update signature.
- Content from a Private conversation is still on the computer after the window is closed, beyond what the [guide](GUIDE.md#before-you-use-it) lists.

## Known limits

These are described in the [guide](GUIDE.md) and do not need a private report:

- The Windows build has no code signature, and the Mac build is not notarized by Apple.
- Backups contain questions, notes and excerpts in plain text.
- In Normal mode the AI program can use the same files and tools that it uses elsewhere on your computer.
- Omnivoir cannot protect its data from other software that already runs under your account.

For problems in Claude Code, Codex or Antigravity, contact the company that makes it.

---

## 安全回報

發現安全漏洞時，請用 GitHub 的[私下回報](../../security/advisories/new)，不要開公開的 Issue。你需要有 GitHub 帳號。在公告發布之前，只有你和維護者看得到內容。

請寫下 Omnivoir 版本、作業系統、重現步驟，以及別人能利用它做什麼。如果是某個檔案引起的，請另外做一個小檔案附上。不要附上私人文件、密碼、權杖或 Omnivoir 的資料目錄。

這裡不保證回覆時間，也沒有獎金。

**支援的版本**：只有[最新版](../../releases/latest)會收到安全修正，請先確認問題在最新版仍會發生。

**適合回報的問題**

- 網站或其他裝置能讀取你的文件或紀錄，或操作 Omnivoir。
- 打開 PDF、投影片或圖片時會執行程式，或讀到其他檔案。
- 送給 AI 的內容超出「提問範圍」顯示的內容，或在關閉 AI 時仍有內容送出。
- 更新程式接受了和 GitHub 發布內容不符的檔案，或在 Mac 上接受了簽章不符的檔案。
- 關閉視窗後，「匿名」對話的內容仍留在電腦上，而且不在[指南](GUIDE.zh-TW.md#用之前先看一下)列出的範圍內。

**已知限制**（指南已說明，不需要私下回報）

- Windows 版沒有程式碼簽章，Mac 版沒有經過 Apple 公證。
- 備份裡的問題、筆記和摘錄是純文字。
- 「一般」模式下，AI 程式能使用的檔案和工具，和它平常在你電腦上能用的一樣。
- 已經在你的帳號下執行的其他軟體，Omnivoir 無法防止它們讀取資料。

Claude Code、Codex 或 Antigravity 本身的問題，請向該公司回報。
