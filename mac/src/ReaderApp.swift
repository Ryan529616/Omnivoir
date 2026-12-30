// The windows, and what the Mac asks of the program. The server starts with the first window, so waiting in the Dock costs almost nothing.
import AppKit
import CryptoKit
import WebKit

@MainActor
final class ReaderApp: NSObject, NSApplicationDelegate, NSMenuItemValidation {
    let server = Server(), store: WKWebsiteDataStore
    var state = State.load()
    var spoken: Bool? // the language of the menu bar: English or not
    private var windows: [ReaderWindow] = [] // the last one is the one used last
    private var asked = false, ending = false, colours: NSKeyValueObservation?
    private var installing = false, resuming: UpdateTicket?
    private var remaining = Set<ObjectIdentifier>()
    private(set) var lockedForUpdate = false
    var restoringUpdate: Bool { resuming != nil }

    init(store: WKWebsiteDataStore) {
        self.store = store
        super.init()
        server.back = { [weak self] address in for w in self?.windows ?? [] { w.go(address) } }
        server.gone = { [weak self] text in for w in self?.windows ?? [] { w.say(text) } }
        server.waiting = { [weak self] in
            let other = T("另一個 Omnivoir 還開著，可能在終端機的視窗裡。\n把它關掉，這裡會自動接上。", "Another Omnivoir is still open, maybe in a Terminal window.\nClose it, and this window goes on by itself.")
            for w in self?.windows ?? [] { w.say(other) }
        }
    }
    /// Where the page keeps the recent files and the places in them. A data folder of its own, as in a test, gets a store of its own.
    static func disk() -> WKWebsiteDataStore {
        guard let own = Program.env("KGR_DATA_DIR") else { return .default() }
        return WKWebsiteDataStore(forIdentifier: SHA256.hash(data: Data(own.utf8)).withUnsafeBytes { UUID(uuid: $0.load(as: uuid_t.self)) })
    }

    /* ---------- start ---------- */
    func applicationWillFinishLaunching(_ notification: Notification) {
        NSWindow.allowsAutomaticWindowTabbing = false
        words()
    }
    func applicationDidFinishLaunching(_ notification: Notification) {
        colours = NSApp.observe(\.effectiveAppearance) { [weak self] _, _ in
            onMain { [weak self] in for w in self?.windows ?? [] { w.follow() } }
        }
        if let raw = Program.env("KGR_UPDATE_TICKET"), let id = UUID(uuidString: raw) {
            let ticket = UpdateTicket(id: id)
            guard let saved = try? ticket.load(), !asked else { stopCandidate(); return }
            resuming = ticket
            lockedForUpdate = true
            for snapshot in saved {
                let w = ReaderWindow(self, file: nil, resume: false)
                w.pendingUpdate = snapshot
                windows.append(w); remaining.insert(ObjectIdentifier(w))
                w.show(near: nil)
            }
            return
        }
        // Started by the login item it only waits in the Dock. The mark can be read only here.
        let e = NSAppleEventManager.shared().currentAppleEvent
        let login = e?.eventID == kAEOpenApplication && e?.paramDescriptor(forKeyword: keyAEPropData)?.enumCodeValue == keyAELaunchedAsLogInItem
        if !asked && !login { show() }
    }
    /// From the Finder, from a file dropped on the icon in the Dock, or from the command line.
    func application(_ application: NSApplication, open urls: [URL]) {
        asked = true
        for u in urls where u.isFileURL { open(u.path) }
    }
    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows: Bool) -> Bool {
        if !hasVisibleWindows { show() }
        return hasVisibleWindows
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { false }
    func applicationSupportsSecureRestorableState(_ app: NSApplication) -> Bool { true }

    /* ---------- windows ---------- */
    func show() { if lockedForUpdate { return }; if let w = windows.last { w.front() } else { add(resume: true) } }
    func add(_ file: String? = nil, resume: Bool = false) {
        guard !lockedForUpdate else { return }
        let near = windows.last { $0.window.isVisible }, w = ReaderWindow(self, file: file, resume: resume)
        windows.append(w)
        w.show(near: near)
    }
    /// A file goes to the window that has it, to one with nothing open, or to a new one.
    func open(_ path: String) {
        guard !lockedForUpdate else { return }
        if bring(path, but: nil) { return }
        if let w = windows.first(where: { $0.free }) { w.front(); w.open(path) } else { add(path) }
    }
    /// One file is never open in two windows: both would write its highlights.
    func bring(_ path: String, but: ReaderWindow?) -> Bool {
        guard let w = windows.first(where: { $0 !== but && $0.file?.caseInsensitiveCompare(path) == .orderedSame }) else { return false }
        w.front()
        return true
    }
    func used(_ w: ReaderWindow) {
        guard let i = windows.firstIndex(where: { $0 === w }) else { return }
        windows.remove(at: i); windows.append(w)
    }
    func closed(_ w: ReaderWindow) { windows.removeAll { $0 === w } }
    /// The one used last, and the one in front when its page can take a key.
    var latest: ReaderWindow? { windows.last }
    var active: ReaderWindow? { windows.last { $0.window.isKeyWindow && $0.ready } }

    /* ---------- the end ---------- */
    /// Every window gets to ask about its highlights first; one "stay" keeps the program running.
    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        if restoringUpdate { return .terminateNow }
        if lockedForUpdate && !ending { return .terminateCancel }
        if ending || windows.isEmpty { return .terminateNow }
        // When the user logs out or the Mac shuts down, this very question wants the answer. Otherwise the program goes on normally and ends itself later.
        let e = NSAppleEventManager.shared().currentAppleEvent
        let down = e?.eventID == kAEQuitApplication && (e?.attributeDescriptor(forKeyword: kAEQuitReason) ?? e?.paramDescriptor(forKeyword: kAEQuitReason)) != nil
        Task {
            let yes = await mayEnd()
            if down { sender.reply(toApplicationShouldTerminate: yes) } else if yes { ending = true; sender.terminate(nil) }
        }
        return down ? .terminateLater : .terminateCancel
    }
    private func mayEnd() async -> Bool {
        for w in windows {
            let yes = await w.mayGo(quit: true)
            if !yes { return false }
        }
        return true
    }
    func applicationWillTerminate(_ notification: Notification) { server.stop() }

    private func stopCandidate() {
        ending = true
        NSApp.terminate(nil)
    }

    func restored(_ window: ReaderWindow, success: Bool) {
        guard let ticket = resuming else {
            window.tell(["do": "updateFailed", "reason": success ? "rollback" : "recovery"])
            return
        }
        guard success else { stopCandidate(); return }
        remaining.remove(ObjectIdentifier(window))
        guard remaining.isEmpty else { return }
        do { try ticket.acknowledge() } catch { stopCandidate(); return }
        resuming = nil; lockedForUpdate = false
        for w in windows { w.reveal() }
    }

    private func approve(_ version: String, in window: NSWindow) async -> Bool {
        let prompt = NSAlert()
        prompt.messageText = T("更新至 Omnivoir \(version)？", "Update to Omnivoir \(version)?")
        prompt.informativeText = T("將驗證更新簽章並重新啟動。這是專案的簽章，尚未經 Apple 公證。",
                                   "Omnivoir will verify the update signature and restart. This build is signed by the project and has not been notarized by Apple.")
        prompt.addButton(withTitle: T("更新並重新啟動", "Update and restart"))
        prompt.addButton(withTitle: T("取消", "Cancel"))
        return await prompt.beginSheetModal(for: window) == .alertFirstButtonReturn
    }

    func install(from requester: ReaderWindow, version: String, restore: Bool) async {
        func fail(_ reason: String) { requester.tell(["do": "updateFailed", "reason": reason]) }
        guard !ending, !installing, !lockedForUpdate else { fail("busy"); return }
        guard MacUpdate.supported, MacUpdate.newer(version) else { fail("verify"); return }
        installing = true
        defer { installing = false }
        guard await approve(version, in: requester.window) else { fail("cancel"); return }
        let update: MacUpdate
        do { update = try await aside { try MacUpdate(version) } }
        catch { fail((error as? UpdateProblem)?.rawValue ?? "verify"); return }
        defer { update.discard() }
        guard !ending, windows.contains(requester) else { fail("busy"); return }
        lockedForUpdate = true
        let all = windows, ticket = UpdateTicket(id: UUID())
        var saved = [UpdateWindow](), keepRecovery = false
        defer {
            lockedForUpdate = false
            for w in all { w.unlockUpdate() }
            if !keepRecovery { ticket.remove() }
        }
        do {
            for w in all { saved.append(try await w.captureUpdate(restore: restore)) }
            guard all.count == windows.count, all.allSatisfy({ $0.ready && windows.contains($0) }) else { throw UpdateProblem.busy }
            // Even with restoration disabled we need a startup acknowledgment.
            try ticket.save(restore ? saved : [UpdateWindow(frame: requester.window.frame, zoomed: false, session: Data("null".utf8))], next: version)
            try await aside { try update.replace() }
        } catch {
            fail((error as? UpdateBlock)?.reason ?? (error as? UpdateProblem)?.rawValue ?? "verify")
            return
        }
        server.stop()
        do {
            try await ticket.launch(update.destination)
        } catch {
            do {
                try update.rollback()
                server.resetAfterRollback()
                let url = try await server.address()
                for (w, snapshot) in zip(all, saved) { w.resumeAfterRollback(snapshot, at: url) }
            } catch {
                keepRecovery = true
                Program.log("Update session retained in \(ticket.room.lastPathComponent)")
                for w in all { w.say(T("更新無法完成。請結束並重新開啟 Omnivoir。", "Update failed. Quit and reopen Omnivoir.")) }
            }
            return
        }
        update.commit()
        ticket.remove()
        ending = true
        NSApp.terminate(nil)
    }
}
