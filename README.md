# <img src="docs/mark.svg" width="36" alt=""> Omnivoir

**English** · [繁體中文](README.zh-TW.md) · [Interactive demo](https://ryan529616.github.io/Omnivoir/#en) · [Guide](GUIDE.md) · [v1.2.1](https://github.com/Ryan529616/Omnivoir/releases/tag/v1.2.1)

**Read anything. Ask right here.** Open a paper, slide deck, image or design. Select a detail to discuss it with your AI assistant, or follow a figure back to the exact passage that explains it.

[Windows x64 installer](https://github.com/Ryan529616/Omnivoir/releases/download/v1.2.1/Omnivoir-1.2.1-setup.exe) · [Portable ZIP](https://github.com/Ryan529616/Omnivoir/releases/download/v1.2.1/Omnivoir-1.2.1-windows-x64.zip) · [Mac · Apple silicon](https://github.com/Ryan529616/Omnivoir/releases/download/v1.2.1/Omnivoir-1.2.1-mac-arm64.dmg) · [Linux · Node.js 24](GUIDE.md#run-it-from-source) · [Checksums](https://github.com/Ryan529616/Omnivoir/releases/download/v1.2.1/SHA256SUMS.txt)

![Start with a document or a question](docs/start-en.png)

**Omnivoir 1.2.1** keeps update checks working after the GitHub repository rename. If 1.2.0 cannot check for updates, download 1.2.1 manually once. Open a file or start a conversation on the same home screen. Windows can restore your windows, tabs, reading positions and drafts when applying an update.

## Try it with one figure

1. Choose **Try a sample PDF**. Press **B** and draw a box around the orange plot on page 1.
2. Open **Passages & references**. On page 2, find out why six cycles per second can look like two.
3. Check the numbers on page 3, then go back. You can also [read the three-page paper](web/samples/sampling-en.pdf).

Reading, highlighting and local English and Traditional Chinese OCR work without an AI account. Connect your own Claude, ChatGPT or Gemini account for discussion. Check the sharing scope before sending.

## Pick up where you left off

| Your next question | Where to go |
| --- | --- |
| Where was I in yesterday’s slides? | Resume on Home or search for a filename in Collection. |
| How do these papers compare? | Group them in a workspace, open **Compare papers** and select your sources. |
| Can I see the same note on my second screen? | Highlight paper A. The reference pane in B updates without changing B’s page or draft. |
| Can I show my agent part of a design? | Select a region in the experimental Design studio. Review the image and source before sharing. |

![Select a figure and follow its references](docs/sampling-en.png)

## Installation and data

**Settings → Updates** checks GitHub daily for stable releases. Automatic checks can be disabled. Background downloads are off by default.

The Windows build is unsigned and the Mac build is not notarized. Back up your records before upgrading. To try a separate Windows copy, extract the portable ZIP and create an empty `data` folder next to `KGReader.exe` before launching.

[Setup and data locations](GUIDE.md) · [Research tools in Chinese](TRY.zh-TW.md) · [Companion](COMPANION.md) · [Cross-platform checks](.github/workflows/reader.yml) · [MIT](LICENSE) · [Third-party notices](licenses/THIRD-PARTY.txt)
