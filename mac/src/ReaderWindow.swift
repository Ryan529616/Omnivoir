// One reader window. The page inside is the same one a browser shows; web/host.js talks to this file.
import AppKit
import ServiceManagement
import UniformTypeIdentifiers
import WebKit

@MainActor
final class ReaderWindow: NSObject, NSWindowDelegate, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate, WKScriptMessageHandlerWithReply {
    /// The file this window shows, or nil on the start page.
    private(set) var file: String?
    private(set) var ready = false
    var pendingUpdate: UpdateWindow?
    let window: Frame
    /// Runs in the page before everything else; only the self-check needs it.
    static var watch: WKUserScript?

    private unowned let app: ReaderApp
    private let files = Files(), back = NSView(), note = NSTextField(wrappingLabelWithString: ""), resume: Bool
    private var view: Page?, titles: NSKeyValueObservation?, address: String?, first: String?, resumed = false
    private var leaving = false, hiding = false, gone = false, full = false, taken = false, later: ((ReaderWindow) -> Void)?
    /// On its start page, and no file is on its way to it.
    var free: Bool { ready && file == nil && !taken }

    init(_ app: ReaderApp, file: String?, resume: Bool) {
        self.app = app; self.file = file; first = file; self.resume = resume
        window = Frame(contentRect: NSRect(x: 0, y: 0, width: 1280, height: 840), styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: true)
        super.init()
        window.title = "Omnivoir"; window.minSize = NSSize(width: 560, height: 420); window.delegate = self
        window.isReleasedWhenClosed = false; window.isRestorable = false
        window.titlebarAppearsTransparent = true; window.titlebarSeparatorStyle = .none // the title bar then shows the window's own colour
        back.wantsLayer = true
        note.alignment = .center; note.isSelectable = false; note.font = .systemFont(ofSize: 14)
        note.translatesAutoresizingMaskIntoConstraints = false
        back.addSubview(note)
        NSLayoutConstraint.activate([
            note.centerXAnchor.constraint(equalTo: back.centerXAnchor), note.centerYAnchor.constraint(equalTo: back.centerYAnchor),
            note.widthAnchor.constraint(lessThanOrEqualTo: back.widthAnchor, constant: -80),
        ])
        window.contentView = back
        look()
    }

    /* ---------- place and colours ---------- */
    private func place(_ near: ReaderWindow?) {
        let s = app.state
        if Program.test { // all but one line of dots is outside: a page that is not on any screen does not draw
            let at = NSScreen.screens.max { $0.frame.maxX < $1.frame.maxX }?.frame ?? .zero
            let size = s.w > 0 && s.h > 0 ? NSSize(width: s.w, height: s.h) : NSSize(width: 1280, height: 840)
            window.setFrame(NSRect(origin: NSPoint(x: at.maxX - 1, y: at.minY), size: size), display: false)
            return
        }
        var r = NSRect(x: s.x, y: s.y, width: s.w, height: s.h)
        let top = NSRect(x: r.minX + 40, y: r.maxY - 30, width: max(1, r.width - 80), height: 30)
        if r.width < 400 || !NSScreen.screens.contains(where: { $0.visibleFrame.intersects(top) }) {
            let mouse = NSEvent.mouseLocation, screen = NSScreen.screens.first { $0.frame.contains(mouse) } ?? NSScreen.main
            let a = screen?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1280, height: 840), w = min(a.width * 0.9, a.height * 1.5), h = a.height * 0.9
            r = NSRect(x: a.midX - w / 2, y: a.midY - h / 2, width: w, height: h)
        }
        if let near, !near.full, !near.window.isZoomed, !near.window.isMiniaturized { r = near.window.frame.offsetBy(dx: 36, dy: -36) }
        window.setFrame(r, display: false)
        if s.max && near == nil && !window.isZoomed { window.zoom(nil) }
    }
    private func remember() {
        if Program.test || full { return }
        let r = window.frame
        app.state.max = window.isZoomed
        if !window.isZoomed || app.state.w == 0 { app.state.x = r.minX; app.state.y = r.minY; app.state.w = r.width; app.state.h = r.height }
        app.state.save()
    }
    /// The title bar takes the colour of the bar below it.
    private func look() {
        let s = app.state
        window.backgroundColor = .of(s.bar); back.layer?.backgroundColor = NSColor.of(s.desk).cgColor
        window.appearance = NSAppearance(named: s.dark ? .darkAqua : .aqua)
        note.textColor = .of(s.ink); view?.underPageBackgroundColor = .of(s.desk)
    }
    /// The window is light or dark as the page is, but the page has to know what the Mac is set to.
    func follow() { view?.appearance = NSApp.effectiveAppearance }

    private func toggleFull() {
        if Program.test { full.toggle(); tell(["do": "full", "on": full]) } else { window.toggleFullScreen(nil) }
    }
    func windowWillEnterFullScreen(_ notification: Notification) { remember(); full = true }
    func windowDidEnterFullScreen(_ notification: Notification) { tell(["do": "full", "on": true]) }
    func windowDidExitFullScreen(_ notification: Notification) { full = false; if hiding { window.orderOut(nil) }; tell(["do": "full", "on": false]) }
    func windowDidFailToExitFullScreen(_ window: NSWindow) { if hiding { window.orderOut(nil) } }
    func windowDidFailToEnterFullScreen(_ window: NSWindow) { full = false }

    func windowDidBecomeKey(_ notification: Notification) { app.used(self); if window.firstResponder === window { focus() } }
    func front() {
        if hiding { hiding = false; tell(["do": "back"]) }
        if Program.test { window.orderFrontRegardless(); return }
        if window.isMiniaturized { window.deminiaturize(nil) }
        window.makeKeyAndOrderFront(nil); NSApp.activate()
        focus()
    }
    private func focus() { if let view, !view.isHidden, window.attachedSheet == nil { window.makeFirstResponder(view) } }

    /* ---------- start ---------- */
    func show(near: ReaderWindow?) {
        place(near)
        if let saved = pendingUpdate, !Program.test, NSScreen.screens.contains(where: { $0.visibleFrame.intersects(saved.frame) }) {
            window.setFrame(saved.frame, display: false)
            if saved.zoomed && !window.isZoomed { window.zoom(nil) }
        }
        if !app.restoringUpdate { reveal() }
        Task { await start() }
    }
    func reveal() {
        if Program.test { window.orderFrontRegardless() } else { window.makeKeyAndOrderFront(nil) }
    }

    func captureUpdate(restore: Bool) async throws -> UpdateWindow {
        guard ready, !gone, !leaving, !hiding, asked == nil, window.attachedSheet == nil else { throw UpdateProblem.busy }
        let script = """
          const snapshot = window.omnivoirPrepare?.(restore);
          if (!snapshot || snapshot.blocked) return {blocked:snapshot?.blocked || 'busy'};
          document.documentElement.inert = true;
          return {json:JSON.stringify(snapshot)};
          """
        guard let result = try await evaluate(script, ["restore": restore]) as? [String: Any] else { throw UpdateProblem.busy }
        if let blocked = result["blocked"] as? String { throw UpdateBlock(reason: blocked) }
        guard let json = result["json"] as? String else { throw UpdateProblem.busy }
        return UpdateWindow(frame: window.frame, zoomed: window.isZoomed, session: Data(json.utf8))
    }
    func unlockUpdate() {
        view?.evaluateJavaScript("document.documentElement.inert = false")
    }
    func resumeAfterRollback(_ saved: UpdateWindow, at url: String) {
        first = nil; file = nil; pendingUpdate = saved
        go(url)
    }
    private func start() async {
        Task {
            try? await Task.sleep(for: .seconds(1.5))
            if address == nil && note.stringValue.isEmpty { note.stringValue = T("啟動中…", "Starting…") }
        }
        do {
            try Server.whole()
            go(try await app.server.address())
        } catch { say(error.localizedDescription) }
    }
    /// A text in place of the page.
    func say(_ text: String) {
        if gone { return }
        note.stringValue = text; note.isHidden = false; view?.isHidden = true; ready = false
        Program.log("shown: " + text.replacingOccurrences(of: "\n", with: " "))
    }
    func go(_ to: String) {
        guard !gone, let url = URL(string: to) else { return }
        address = to; ready = false; first = first ?? file; settle(false); files.dropAll()
        page().load(URLRequest(url: url))
    }

    private func page() -> Page {
        if let view { return view }
        let c = WKWebViewConfiguration()
        c.websiteDataStore = app.store
        c.preferences.inactiveSchedulingPolicy = .none // an answer goes on while the window waits out of sight
        c.preferences.tabFocusesLinks = true // the Tab key reaches buttons too, as in other browsers
        c.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "kgr")
        if let watch = ReaderWindow.watch { c.userContentController.addUserScript(watch) }
        let v = Page(frame: back.bounds, configuration: c)
        v.autoresizingMask = [.width, .height]; v.isHidden = true; v.isInspectable = Program.test
        v.navigationDelegate = self; v.uiDelegate = self
        v.dropped = { [files] in files.offer($0) }
        titles = v.observe(\.title) { [weak self] _, _ in onMain { [weak self] in self?.titled() } }
        back.addSubview(v); view = v
        look(); follow()
        return v
    }
    private func titled() {
        var t = view?.title ?? ""
        for suffix in [" — Omnivoir", "，Omnivoir", ", Omnivoir"] where t.hasSuffix(suffix) {
            t.removeLast(suffix.count)
            break
        }
        window.title = t.isEmpty ? "Omnivoir" : t
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        note.stringValue = ""; note.isHidden = true; webView.isHidden = false
        if window.isKeyWindow { focus() }
    }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: any Error) { failed(error) }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: any Error) { failed(error) }
    private func failed(_ error: Error) {
        let e = error as NSError
        if e.code == NSURLErrorCancelled || e.domain == "WebKitErrorDomain" { return } // a newer load, or our own "no" to an address
        Program.log("page: \(e.domain) \(e.code) \(e.localizedDescription)")
        say(T("連不上閱讀器的伺服器。", "The reader's server does not answer."))
    }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        Program.log("browser part: ended")
        if let address { go(address) }
    }

    /* ---------- where the page may go ---------- */
    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction) async -> WKNavigationActionPolicy {
        guard let address, let url = navigationAction.request.url else { return .cancel }
        if navigationAction.shouldPerformDownload { return url.scheme == "blob" || url.absoluteString.hasPrefix(address) ? .download : .cancel }
        guard let frame = navigationAction.targetFrame else { ReaderWindow.outside(url); return .cancel }
        if url.absoluteString.hasPrefix(address) { return .allow }
        if !frame.isMainFrame { return url.scheme == "about" || url.scheme == "blob" ? .allow : .cancel }
        if navigationAction.navigationType == .linkActivated { ReaderWindow.outside(url) }
        return .cancel
    }
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = navigationAction.request.url { ReaderWindow.outside(url) }
        return nil
    }
    /// Voice. The Mac itself asks the user the first time; here only the reader's own page gets that far.
    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType, decisionHandler: @escaping @MainActor (WKPermissionDecision) -> Void) {
        decisionHandler(type == .microphone && frame.isMainFrame && address?.hasPrefix("\(origin.`protocol`)://\(origin.host):\(origin.port)/") == true ? .grant : .deny)
    }
    /// Web pages open in the user's own browser. Nothing else is ever started from here.
    private static func outside(_ url: URL) {
        guard url.scheme == "http" || url.scheme == "https" else { return }
        if Program.test { Program.log("outside: \(url.absoluteString)") } else { NSWorkspace.shared.open(url) }
    }

    /* ---------- dialogs ---------- */
    static func pick(over window: NSWindow?, many: Bool = false, kinds: [UTType] = [.pdf, .png, .jpeg, .webP] + ["pptx", "ppsx", "ppt", "pps"].compactMap { UTType(filenameExtension: $0) }) async -> [URL] {
        if Program.test { return Program.env("KGR_APP_PICK").map { [URL(fileURLWithPath: $0)] } ?? [] }
        let d = NSOpenPanel()
        d.message = T("打開 PDF、PowerPoint 或圖片", "Open a PDF, a PowerPoint file or an image")
        d.allowedContentTypes = kinds; d.allowsMultipleSelection = many
        return await agreed(d, over: window) ? d.urls : []
    }
    private func pickFolder(_ at: String?) async -> URL? {
        if Program.test { return Program.env("KGR_APP_FOLDER").map { URL(fileURLWithPath: $0) } }
        let d = NSOpenPanel()
        d.canChooseFiles = false; d.canChooseDirectories = true; d.canCreateDirectories = true
        d.prompt = T("選這個資料夾", "Choose")
        if let at, at.hasPrefix("/"), FileManager.default.fileExists(atPath: at) { d.directoryURL = URL(fileURLWithPath: at, isDirectory: true) }
        return await ReaderWindow.agreed(d, over: window) ? d.url : nil
    }
    private func pickPlace(_ name: String) async -> URL? {
        if Program.test { return Program.env("KGR_APP_SAVE").map { URL(fileURLWithPath: $0) } }
        let d = NSSavePanel()
        d.nameFieldStringValue = name; d.canCreateDirectories = true
        if let t = UTType(filenameExtension: (name as NSString).pathExtension) { d.allowedContentTypes = [t] }
        if let file { d.directoryURL = URL(fileURLWithPath: file).deletingLastPathComponent() }
        return await ReaderWindow.agreed(d, over: window) ? d.url : nil
    }
    private static func agreed(_ d: NSSavePanel, over window: NSWindow?) async -> Bool {
        if let window, window.isVisible { return await d.beginSheetModal(for: window) == .OK }
        NSApp.activate()
        return await d.begin() == .OK
    }

    /// <input type="file">. WebKit does not say which kinds the page wants; photos of an iPhone (HEIC) are among them, and the page looks at each file itself.
    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters, initiatedByFrame frame: WKFrameInfo) async -> [URL]? {
        guard ours(frame) else { return nil }
        let l = await ReaderWindow.pick(over: window, many: parameters.allowsMultipleSelection, kinds: [.pdf, .image])
        files.offer(l)
        return l.isEmpty ? nil : l
    }

    /// <a download>: the page saves with its own dialog on a Mac, so this is only for what it may do one day.
    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) { download.delegate = self }
    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String) async -> URL? {
        guard let to = await pickPlace(suggestedFilename) else { return nil }
        // WebKit writes only where nothing is. The dialog has asked; what was there can still be taken from the Trash.
        if FileManager.default.fileExists(atPath: to.path) { _ = try? await NSWorkspace.shared.recycle([to]) }
        return to
    }
    func download(_ download: WKDownload, didFailWithError error: any Error, resumeData: Data?) { Program.log("download: \(error.localizedDescription)") }

    /* ---------- talking with the page ---------- */
    func tell(_ m: [String: Any]) {
        view?.callAsyncJavaScript("window.kgrHear?.(m)", arguments: ["m": m], in: nil, in: .page, completionHandler: nil)
    }
    /// The body of an async function in the page, and what it returns.
    func evaluate(_ script: String, _ arguments: [String: Any] = [:]) async throws -> Any? {
        guard let view else { return nil }
        return try await view.callAsyncJavaScript(script, arguments: arguments, in: nil, contentWorld: .page)
    }
    func whenReady(_ what: @escaping (ReaderWindow) -> Void) { if ready { what(self) } else { later = what } }
    /// A key of the menu bar, for what the page does itself.
    func press(_ key: String, _ code: String, command: Bool = true) { tell(["do": "press", "key": key, "code": code, "meta": command]) }

    /// Only the page of our own server is heard, not the small pages inside it.
    private func ours(_ frame: WKFrameInfo) -> Bool {
        guard frame.isMainFrame, let address, let u = URL(string: address) else { return false }
        let o = frame.securityOrigin
        return o.protocol == u.scheme && o.host == u.host && o.port == u.port
    }
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) async -> (Any?, String?) {
        guard ours(message.frameInfo), let m = message.body as? [String: Any], let what = m["do"] as? String else { return (nil, "not for this page") }
        do { return (try await heard(what, m), nil) } catch {
            let f = Fault.of(error)
            Program.log("\(what): \(f.name): \(f.text)")
            return (["fault": f.name, "text": f.text], nil)
        }
    }
    /// The answer for a file: a handle (web/host.js makes it), or that another window has it, or that it is not there.
    private func give(_ path: String?, quiet: Bool = false) async throws -> [String: Any] {
        guard let path else { return [:] }
        if !quiet && app.bring(path, but: self) { return ["elsewhere": true] }
        let there = try await aside { Files.allowed(path) }
        return there ? ["path": path, "handle": handle(path)] : ["path": path, "missing": true]
    }
    private func handle(_ path: String) -> [String: Any] { ["name": (path as NSString).lastPathComponent, "path": path] }

    func open(_ path: String) {
        taken = true; file = path // from now on this window has it: a second double-click brings it to the front
        Task {
            let there = (try? await aside { Files.allowed(path) }) ?? false
            if there { tell(["do": "open", "path": path, "handle": handle(path)]); return }
            taken = false; file = nil
            tell(["do": "say", "text": FileManager.default.fileExists(atPath: path)
                ? T("打不開這種檔案。請選 PDF，或 PNG、JPEG、WebP 圖片。", "This kind of file cannot be opened. Choose a PDF, or a PNG, JPEG or WebP image.")
                : T("找不到這個檔案：", "This file was not found: ") + (path as NSString).lastPathComponent])
        }
    }

    // The trusted main page selects the visible preview. Never take a desktop
    // screenshot or accept coordinates supplied by a frame or plugin.
    private func captureArtifact() async throws -> [String: Any] {
        let unavailable = ["unavailable": true]
        guard let page = view, !window.isMiniaturized, !page.isHidden else { return unavailable }
        let script = """
            const f = document.querySelector('#artifactStudio[open] #artFrame[data-capture]');
            if (!f || f.getAttribute('src') !== '/artifact-frame' || document.hidden) return null;
            const a = f.getBoundingClientRect(), p = f.parentElement, b = p.getBoundingClientRect();
            const x = Math.ceil(Math.max(0,a.left,b.left)), y = Math.ceil(Math.max(0,a.top,b.top));
            const w = Math.floor(Math.min(innerWidth,a.right,b.left+p.clientWidth))-x;
            const h = Math.floor(Math.min(innerHeight,a.bottom,b.top+p.clientHeight))-y;
            if (w<8 || h<8 || document.elementFromPoint(x+w/2,y+h/2)!==f) return null;
            return {key:f.dataset.capture,x,y,w,h,viewport:innerWidth};
            """
        guard let before = try await evaluate(script) as? NSDictionary,
              let x = before["x"] as? Double, let y = before["y"] as? Double,
              let w = before["w"] as? Double, let h = before["h"] as? Double,
              let viewport = before["viewport"] as? Double, viewport > 0 else { return unavailable }
        let scale = page.bounds.width / viewport
        let rect = CGRect(x: x*scale, y: y*scale, width: w*scale, height: h*scale)
        guard page.bounds.contains(rect) else { return unavailable }
        let config = WKSnapshotConfiguration()
        config.rect = rect
        config.snapshotWidth = NSNumber(value: rect.width * min(1, 3200 / (window.backingScaleFactor * max(rect.width, rect.height))))
        let image = try await page.takeSnapshot(configuration: config)
        guard page === view, !window.isMiniaturized, !page.isHidden,
              let after = try await evaluate(script) as? NSDictionary, before.isEqual(after),
              let bitmap = image.cgImage(forProposedRect: nil, context: nil, hints: nil),
              let data = NSBitmapImageRep(cgImage: bitmap).representation(using: .png, properties: [:])
              else { return unavailable }
        return ["data":data.base64EncodedString()]
    }

    private func heard(_ what: String, _ m: [String: Any]) async throws -> [String: Any] {
        let path = m["path"] as? String, id = m["id"] as? Int ?? 0, name = m["name"] as? String ?? "", files = self.files
        switch what {
        case "artifactCapture": return try await captureArtifact()
        case "ready":
            ready = true; taken = false; files.dropAll(); app.words()
            if let saved = pendingUpdate {
                pendingUpdate = nil; resumed = true
                let script = "return await window.omnivoirRestore(JSON.parse(snapshot))"
                let ok = try? await evaluate(script, ["snapshot": String(decoding: saved.session, as: UTF8.self)]) as? Bool
                app.restored(self, success: ok == true)
            } else if let f = first ?? file { first = nil; open(f) } else if resume && !resumed { resumed = true; tell(["do": "resume"]) }
            later?(self); later = nil
        case "applyUpdate":
            guard m["action"] as? String == "install", let version = m["version"] as? String,
                  let restore = m["restore"] as? Bool else { return [:] }
            Task { await app.install(from: self, version: version, restore: restore) }
        case "pick": return try await give(await ReaderWindow.pick(over: window).first?.path)
        case "folder": if let u = await pickFolder(path) { return ["path": u.path] }
        case "file": return try await give(path)
        case "peek": return try await give(path, quiet: true)
        case "path":
            let size = m["size"] as? Int ?? -1, at = m["at"] as? Double ?? 0
            let place = try await aside { files.place(name, size, at) }
            return ["path": place]
        case "save":
            guard let u = await pickPlace(name) else { return [:] }
            files.chosen(u.path)
            return ["path": u.path, "handle": handle(u.path)]
        case "read": return try await aside { try files.read(path ?? "") }
        case "more": return try await aside { try files.more(id) }
        case "write": return try await aside { try files.write(path ?? "") }
        case "bytes":
            let data = m["data"] as? String ?? ""
            try await aside { try files.bytes(id, data) }
        case "finish": try await aside { try files.finish(id) }
        case "drop": try await aside { files.drop(id) }
        case "elsewhere": if let path { app.open(path) }
        case "now": file = path; taken = false
        case "new": app.add()
        case "close": window.performClose(nil)
        case "full": toggleFull()
        case "look":
            app.state.bar = m["bar"] as? String ?? app.state.bar; app.state.desk = m["desk"] as? String ?? app.state.desk
            app.state.ink = m["ink"] as? String ?? app.state.ink; app.state.dark = m["dark"] as? Bool ?? false
            app.state.save(); look()
        case "flash":
            if hiding { hiding = false; tell(["do": "back"]); window.orderBack(nil); if !Program.test { window.miniaturize(nil) } }
            if !Program.test && !NSApp.isActive { NSApp.requestUserAttention(.informationalRequest) }
        case "setup": return ["login": AtLogin.on, "openWith": true]
        case "set":
            var r: [String: Any] = ["openWith": true]
            if m["key"] as? String == "login" {
                do { try AtLogin.set(m["on"] as? Bool ?? false) } catch { Program.log("setup: \(error)"); r["error"] = error.localizedDescription }
            }
            r["login"] = AtLogin.on
            return r
        case "heard": answered = true
        case "stay": settle(false)
        case "bye": await bye(m["busy"] as? Bool ?? false)
        case "idle": if hiding { leave() }
        default: Program.log("message: \(what)")
        }
        return [:]
    }

    /* ---------- closing ---------- */
    private var asked: Task<Bool, Never>?, reply: CheckedContinuation<Bool, Never>?, answered = false, quitting = false, question = 0, awake: NSObjectProtocol?

    /// Asks the page whether this window may go. The page shows its own question about highlights that are not in the PDF yet.
    func mayGo(quit: Bool) async -> Bool {
        if leaving || !ready || gone { leave(); return true }
        if let asked { front(); return await asked.value && !hiding }
        quitting = quit; answered = false
        let t = Task { await ask() }
        asked = t
        let yes = await t.value
        asked = nil
        return yes
    }
    private func ask() async -> Bool {
        await withCheckedContinuation { go in
            reply = go; question += 1
            let this = question
            tell(["do": "closing"])
            Task {
                try? await Task.sleep(for: .seconds(3))
                if this == question && !answered && reply != nil { Program.log("the page did not answer; closing"); leave() }
            }
        }
    }
    private func settle(_ yes: Bool) { reply?.resume(returning: yes); reply = nil }

    private func bye(_ busy: Bool) async {
        remember()
        if busy && quitting && !Program.test {
            if hiding || !window.isVisible { front() }
            let a = NSAlert()
            a.messageText = T("還有一題沒有答完，現在結束就會停掉。", "A question is still being answered. Quitting stops it.")
            a.informativeText = T("要結束嗎？", "Quit anyway?")
            a.addButton(withTitle: T("不要結束", "Don’t Quit")); a.addButton(withTitle: T("結束", "Quit"))
            if await a.beginSheetModal(for: window) != .alertSecondButtonReturn { tell(["do": "back"]); settle(false); return }
        }
        if busy && !quitting { // the answer goes on; "idle" closes the window then
            hiding = true
            awake = awake ?? ProcessInfo.processInfo.beginActivity(options: .userInitiatedAllowingIdleSystemSleep, reason: "an answer is still being written")
            Program.log("closed while a question is running; waiting for it")
            if window.styleMask.contains(.fullScreen) { window.toggleFullScreen(nil) } else { window.orderOut(nil) } // out of its own space first, or an empty black one stays
            settle(true)
            return
        }
        leave()
    }
    private func leave() { leaving = true; settle(true); if !gone { window.close() } }

    func windowShouldClose(_ sender: NSWindow) -> Bool {
        if app.lockedForUpdate { return false }
        if leaving || !ready { return true }
        if asked == nil { Task { _ = await mayGo(quit: false) } } else { front() }
        return false
    }
    func windowWillClose(_ notification: Notification) {
        if gone { return }
        remember(); gone = true; ready = false
        settle(true); files.dropAll()
        if let awake { ProcessInfo.processInfo.endActivity(awake) }
        titles = nil; view?.stopLoading(nil)
        view?.configuration.userContentController.removeAllScriptMessageHandlers() // it holds on to this window otherwise
        view?.removeFromSuperview(); view = nil
        app.closed(self)
        onMain { [self] in _ = window } // both stay until AppKit is done with them
    }
}

/// The window. In a test it may stand outside the screen.
final class Frame: NSWindow {
    /// WebKit hands back every key the page did not stop, also one it has used. The Mac would beep at each.
    override func noResponder(for eventSelector: Selector) {
        if eventSelector != #selector(NSResponder.keyDown(with:)) { super.noResponder(for: eventSelector) }
    }
    override func constrainFrameRect(_ frameRect: NSRect, to screen: NSScreen?) -> NSRect {
        Program.test ? frameRect : super.constrainFrameRect(frameRect, to: screen)
    }
}

/// The page. Of a dropped file WebKit tells it only the name, so the place is noted here on the way.
final class Page: WKWebView {
    var dropped: (([URL]) -> Void)?
    override func performDragOperation(_ sender: any NSDraggingInfo) -> Bool {
        let l = sender.draggingPasteboard.readObjects(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) as? [URL] ?? []
        if !l.isEmpty { dropped?(l) }
        return super.performDragOperation(sender)
    }
    /// Full screen and the like are for the Mac; the page would take them for its own keys.
    override func performKeyEquivalent(with event: NSEvent) -> Bool {
        event.modifierFlags.isSuperset(of: [.command, .control]) ? false : super.performKeyEquivalent(with: event)
    }
    /// Says when fingers begin to move on the trackpad, and when it is a mouse with a wheel. The page cannot see that: to it, what rolls on after the fingers have left looks the same.
    override func scrollWheel(with event: NSEvent) {
        if event.phase == .began { by = "fingers"; push() }
        else if event.phase.isEmpty, event.momentumPhase.isEmpty { let now = event.hasPreciseScrollingDeltas ? "" : "wheel"; if now != by { by = now; push() } }
        super.scrollWheel(with: event)
    }
    private var by = ""
    private func push() { callAsyncJavaScript("dispatchEvent(new CustomEvent('kgr-push', { detail: by }))", arguments: ["by": by], in: nil, in: .page, completionHandler: nil) }
    /// Of the menu of the right mouse button only copy, cut and paste stay; WebKit marks them with these numbers (WebMenuItemTag in WebUIDelegate.h).
    override func willOpenMenu(_ menu: NSMenu, with event: NSEvent) {
        super.willOpenMenu(menu, with: event)
        menu.allowsContextMenuPlugIns = false
        for i in menu.items where ![8, 13, 14].contains(i.tag) { menu.removeItem(i) }
    }
}

/// Starting when the user logs in to the Mac.
@MainActor
enum AtLogin {
    private static var pretended = false // in a test
    static var on: Bool { Program.test ? pretended : SMAppService.mainApp.status == .enabled }
    static func set(_ want: Bool) throws {
        if Program.test { pretended = want; return }
        if !want { try SMAppService.mainApp.unregister(); return }
        try SMAppService.mainApp.register()
        if SMAppService.mainApp.status == .requiresApproval {
            SMAppService.openSystemSettingsLoginItems()
            throw ServerError(T("請在打開的系統設定裡允許 Omnivoir。", "Allow Omnivoir in the System Settings that just opened."))
        }
    }
}

extension NSColor {
    /// "#rrggbb", as the page sends it.
    static func of(_ s: String) -> NSColor {
        guard s.hasPrefix("#"), s.count == 7, let n = Int(s.dropFirst(), radix: 16) else { return .windowBackgroundColor }
        return NSColor(srgbRed: CGFloat(n >> 16) / 255, green: CGFloat(n >> 8 & 255) / 255, blue: CGFloat(n & 255) / 255, alpha: 1)
    }
}
