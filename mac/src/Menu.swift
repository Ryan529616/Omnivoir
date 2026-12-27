// The menu bar, in the language of the page. A key goes to the page first; what the page does not take comes here.
import AppKit

extension ReaderApp {
    /// Called whenever a page is ready: its language may have been changed.
    func words() {
        if spoken == Words.english { return }
        spoken = Words.english
        let quit = #selector(NSApplication.terminate(_:)), bar = NSMenu()
        let window = menu(T("視窗", "Window"), [
            item(T("縮到最小", "Minimize"), #selector(NSWindow.performMiniaturize(_:)), "m"),
            item(T("縮放", "Zoom"), #selector(NSWindow.performZoom(_:))),
            .separator(),
            item(T("全部移到最前面", "Bring All to Front"), #selector(NSApplication.arrangeInFront(_:))),
        ])
        for i in [
            menu("KG Reader", [
                item(T("關於 KG Reader", "About KG Reader"), #selector(NSApplication.orderFrontStandardAboutPanel(_:))),
                .separator(),
                item(T("設定…", "Settings…"), #selector(settings), ",", own: true),
                .separator(),
                item(T("隱藏 KG Reader", "Hide KG Reader"), #selector(NSApplication.hide(_:)), "h"),
                item(T("隱藏其他", "Hide Others"), #selector(NSApplication.hideOtherApplications(_:)), "h", [.command, .option]),
                item(T("全部顯示", "Show All"), #selector(NSApplication.unhideAllApplications(_:))),
                .separator(),
                item(T("結束 KG Reader", "Quit KG Reader"), quit, "q"),
            ]),
            menu(T("檔案", "File"), [
                item(T("新視窗", "New Window"), #selector(newWindow), "n", own: true),
                item(T("打開…", "Open…"), #selector(openFile), "o", own: true),
                .separator(),
                item(T("關閉視窗", "Close Window"), #selector(NSWindow.performClose(_:)), "w"),
                item(T("儲存…", "Save…"), #selector(save), "s", own: true),
            ]),
            menu(T("編輯", "Edit"), [
                item(T("還原", "Undo"), Selector(("undo:")), "z"),
                item(T("重做", "Redo"), Selector(("redo:")), "z", [.command, .shift]),
                .separator(),
                item(T("剪下", "Cut"), #selector(NSText.cut(_:)), "x"),
                item(T("拷貝", "Copy"), #selector(NSText.copy(_:)), "c"),
                item(T("貼上", "Paste"), #selector(NSText.paste(_:)), "v"),
                item(T("全選", "Select All"), #selector(NSText.selectAll(_:)), "a"),
                .separator(),
                item(T("尋找…", "Find…"), #selector(find), "f", own: true),
            ]),
            menu(T("顯示方式", "View"), [
                item(T("全螢幕", "Full Screen"), #selector(NSWindow.toggleFullScreen(_:)), "f", [.command, .control]),
            ]),
            window,
        ] { bar.addItem(i) }
        NSApp.mainMenu = bar
        NSApp.windowsMenu = window.submenu
    }
    func applicationDockMenu(_ sender: NSApplication) -> NSMenu? {
        menu("", [item(T("新視窗", "New Window"), #selector(newWindow), own: true), item(T("打開…", "Open…"), #selector(openFile), own: true)]).submenu
    }

    private func menu(_ title: String, _ items: [NSMenuItem]) -> NSMenuItem {
        let m = NSMenu(title: title), i = NSMenuItem(title: title, action: nil, keyEquivalent: "")
        for x in items { m.addItem(x) }
        i.submenu = m
        return i
    }
    /// `own`: done here. The others go to whatever is in front, as in every Mac program.
    private func item(_ title: String, _ action: Selector, _ key: String = "", _ with: NSEvent.ModifierFlags = .command, own: Bool = false) -> NSMenuItem {
        let i = NSMenuItem(title: title, action: action, keyEquivalent: key)
        i.keyEquivalentModifierMask = with
        if own { i.target = self }
        return i
    }

    func validateMenuItem(_ menuItem: NSMenuItem) -> Bool {
        menuItem.action == #selector(save) || menuItem.action == #selector(find) ? active != nil : true
    }
    @objc private func newWindow() { add() }
    @objc private func save() { active?.press("s", "KeyS") }
    @objc private func find() { active?.press("f", "KeyF") }
    @objc private func settings() {
        if active == nil { show() }
        latest?.whenReady { $0.press(",", "Comma", command: false) }
    }
    @objc private func openFile() {
        if let active { active.press("o", "KeyO"); return }
        Task { for u in await ReaderWindow.pick(over: nil) { open(u.path) } }
    }
}
