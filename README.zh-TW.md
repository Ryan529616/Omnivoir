# <img src="docs/mark.svg" width="36" alt=""> Omnivoir

[English](README.md) · **繁體中文** · [互動試讀](https://ryan529616.github.io/Omnivoir/#zh) · [使用手冊](GUIDE.zh-TW.md) · [v1.2.2](https://github.com/Ryan529616/Omnivoir/releases/tag/v1.2.2)

**讀到這裡，我有個問題。** 打開論文、投影片、圖片或設計成品，框出你想討論的地方。可以直接問 Agent，也可以沿著圖表的引用，回到作者解釋它的那一頁。

[Windows x64 安裝版](https://github.com/Ryan529616/Omnivoir/releases/download/v1.2.2/Omnivoir-1.2.2-setup.exe) · [免安裝 ZIP](https://github.com/Ryan529616/Omnivoir/releases/download/v1.2.2/Omnivoir-1.2.2-windows-x64.zip) · [Mac · Apple 晶片](https://github.com/Ryan529616/Omnivoir/releases/download/v1.2.2/Omnivoir-1.2.2-mac-arm64.dmg) · [Linux · Node.js 24](GUIDE.zh-TW.md#從原始碼執行) · [校驗碼](https://github.com/Ryan529616/Omnivoir/releases/download/v1.2.2/SHA256SUMS.txt)

![從一份文件或一個問題開始](docs/start-zh.png)

**Omnivoir 1.2.2** 的 Windows 主程式已更名為 Omnivoir.exe。首次啟動會先備份舊版預設資料夾，再搬到 Omnivoir。升級前請結束舊版，並[確認資料位置與還原方式](GUIDE.zh-TW.md)。若 1.2.0 無法檢查更新，請手動下載這一版。

## 用一張圖試讀

1. 選「試讀範例 PDF」，按 **B** 框住第 1 頁的橘色波形。
2. 展開「正文與引用」，到第 2 頁找出每秒六次的振盪看起來只有兩次的原因。
3. 到第 3 頁核對數值，再按返回。也可以直接看[三頁原文](web/samples/sampling-zh.pdf)。

閱讀、畫線和本機中英文 OCR 不需要 AI 帳號。需要討論時，連上自己的 Claude、ChatGPT 或 Gemini，送出前核對分享範圍。

## 一個地方，接著讀下去

| 想做的事 | 從這裡開始 |
| --- | --- |
| 回到昨天那份講義 | 在首頁點繼續閱讀，或在「我的收藏」搜尋檔名。 |
| 比較兩篇論文 | 把文件放進同一個工作區，選「跨檔研究」，自行勾選來源。 |
| 用兩個螢幕一起讀 | 在 A 畫線，B 的對照欄會更新，B 的頁碼和草稿保持原樣。 |
| 跟 Agent 討論一件作品 | 到「設計成品」框選畫面。這項功能仍在試驗，傳送前請核對圖片和原始碼。 |

![框選波形後，從右欄找到引用段落與表格](docs/sampling-zh.png)

## 安裝與資料

「設定 → 軟體更新」預設每天向 GitHub 查詢正式版，可自行關閉。背景下載預設關閉。

Windows 版未簽章，Mac 版未經 Apple 公證。升級前請備份資料。若想獨立試用 Windows 免安裝版，請先在解壓縮的 `Omnivoir.exe` 旁建立空的 `data` 資料夾。

[安裝及資料位置](GUIDE.zh-TW.md) · [研究工具](TRY.zh-TW.md) · [Companion](COMPANION.md) · [跨平台檢查](.github/workflows/reader.yml) · [MIT](LICENSE) · [第三方元件](licenses/THIRD-PARTY.txt)
