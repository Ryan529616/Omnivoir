// Omnivoir --self-check: tries every part, shows nothing, prints one line each, and ends with 0 when all of them work, else with 1.
// The page needs the session of a user who is logged in at the screen. Over plain ssh those lines say "skip"; KGR_CHECK_PAGE=1 tries them all the same.
import AppKit
import WebKit

@MainActor
enum SelfCheck {
    private static var bad = 0

    static func run() -> Never {
        let room = FileManager.default.temporaryDirectory.appending(path: "kgr-check-\(UUID().uuidString)", directoryHint: .isDirectory)
        Program.data = room.appending(path: "data", directoryHint: .isDirectory) // never the user's own
        Program.extra = ["KGR_PORT": String(Int.random(in: 20_000..<50_000)), "KGR_NO_OPEN": "1"]
        let screen = CGSessionCopyCurrentDictionary() != nil || Program.env("KGR_CHECK_PAGE") == "1"
        DispatchQueue.global().asyncAfter(deadline: .now() + 120) { say("FAIL", "time", "not done after two minutes"); exit(1) }
        Task {
            let server = Server()
            await parts(server, room, screen)
            server.stop()
            try? FileManager.default.removeItem(at: room)
            say(bad == 0 ? "ok" : "FAIL", "all", bad == 0 ? "" : "\(bad) of the lines above")
            exit(bad == 0 ? 0 : 1)
        }
        if screen { NSApplication.shared.setActivationPolicy(.prohibited); NSApplication.shared.run() }
        while true { RunLoop.main.run(mode: .default, before: .distantFuture) }
    }

    private nonisolated static func say(_ mark: String, _ what: String, _ more: String) {
        let start = mark.padding(toLength: 5, withPad: " ", startingAt: 0) + what
        FileHandle.standardOutput.write(Data((more.isEmpty ? start : start + ": " + more).utf8) + Data("\n".utf8))
    }
    private static func check(_ what: String, _ work: @MainActor () async throws -> String) async {
        do { say("ok", what, try await work()) } catch { bad += 1; say("FAIL", what, Fault.of(error).text) }
    }

    private static func parts(_ server: Server, _ room: URL, _ screen: Bool) async {
        var address = ""
        await check("program files") { try Server.whole(); return Program.home.path }
        await check("PATH of the login shell") {
            let folders = try await aside { Shell.path }.split(separator: ":").map(String.init)
            let there = ["claude", "codex", "agy"].filter { n in folders.contains { FileManager.default.isExecutableFile(atPath: $0 + "/" + n) } }
            return "\(folders.count) folders; in them: " + (there.isEmpty ? "none of claude, codex, agy" : there.joined(separator: ", "))
        }
        await check("Node.js") { try await aside { try Shell.node() } }
        await check("profile upgrade") {
            let fm = FileManager.default, old = room.appending(path: "KG Reader"), current = room.appending(path: "Omnivoir")
            try fm.createDirectory(at: old, withIntermediateDirectories: true)
            let sample = Data("reading history".utf8)
            try sample.write(to: old.appending(path: "history"))
            try Program.prepareProfile(current)
            try Program.prepareProfile(current)
            let copies = try fm.contentsOfDirectory(at: room, includingPropertiesForKeys: nil).filter { $0.lastPathComponent.hasPrefix("KG Reader.backup-") }
            guard copies.count == 1, !fm.fileExists(atPath: old.path),
                  try Data(contentsOf: current.appending(path: "history")) == sample,
                  try Data(contentsOf: copies[0].appending(path: "data/history")) == sample else {
                throw ServerError("profile upgrade failed")
            }
            return "migrated once, backup intact"
        }
        await check("files") { try await files(room) }
        await check("server") { address = try await server.address(); return address }
        await check("server answers") {
            guard let u = URL(string: address + "health") else { throw ServerError("no address") }
            let (d, _) = try await Server.direct.data(for: URLRequest(url: u, timeoutInterval: 10))
            guard String(decoding: d, as: UTF8.self).contains("kg-reader") else { throw ServerError("something else answered") }
            return ""
        }
        if screen && !address.isEmpty { await page(address, room) } else {
            bad += 1
            say("skip", "page, bridge, errors in the page", screen ? "no server" : "nobody is logged in at the screen in this session")
        }
        await check("server ends") {
            server.stop()
            if !address.isEmpty, await Server.answers(address + "health") { throw ServerError("it still answers") }
            return ""
        }
    }

    /// Writes a file in pieces over an old one, and reads it back.
    private static func files(_ room: URL) async throws -> String {
        try await aside {
            let files = Files(), at = room.appending(path: "check.pdf"), data = Data((0..<4_000_000).map { UInt8(truncatingIfNeeded: $0 &* 31) })
            try FileManager.default.createDirectory(at: room, withIntermediateDirectories: true)
            try Data("old".utf8).write(to: at)
            guard let w = try files.write(at.path)["id"] as? Int else { throw Fault.closed }
            for i in stride(from: 0, to: data.count, by: 1_500_000) {
                try files.bytes(w, data.subdata(in: i..<min(i + 1_500_000, data.count)).base64EncodedString())
            }
            guard try Data(contentsOf: at).count == 3 else { throw ServerError("the file changed before the end") }
            try files.finish(w)
            guard let r = try files.read(at.path)["id"] as? Int else { throw Fault.closed }
            var got = Data(), end = false
            while !end {
                let m = try files.more(r)
                got.append(Data(base64Encoded: m["data"] as? String ?? "") ?? Data())
                end = m["end"] as? Bool ?? true
            }
            guard got == data else { throw ServerError("read back something else") }
            let hosts = try? files.read("/etc/hosts")
            guard hosts == nil else { throw ServerError("a file that is not for the reader was read") }
            return "\(data.count) bytes written and read back"
        }
    }

    /// The real window, only never shown.
    private static func page(_ address: String, _ room: URL) async {
        ReaderWindow.watch = WKUserScript(source: """
            (() => {
              const all = window.kgrWrong = [], put = x => all.push(String(x?.message || x).slice(0, 300)), was = console.error;
              console.error = (...a) => { put(a.map(x => x?.message || String(x)).join(' ')); was.apply(console, a); };
              addEventListener('error', e => put(e.message || `${e.target?.src || e.target?.href} did not load`), true);
              addEventListener('unhandledrejection', e => put(e.reason));
              addEventListener('securitypolicyviolation', e => put(`refused by ${e.violatedDirective}: ${e.blockedURI}`));
            })();
            """, injectionTime: .atDocumentStart, forMainFrameOnly: true, in: .page)
        let app = ReaderApp(store: .nonPersistent()), w = ReaderWindow(app, file: nil, resume: false)
        await check("page") {
            w.go(address)
            for _ in 0..<300 where !w.ready { try await Task.sleep(for: .milliseconds(100)) }
            let title = try await w.evaluate("return document.title") as? String ?? ""
            guard w.ready else { throw ServerError("not ready after 30 seconds, title “\(title)”") }
            return "title “\(title)”"
        }
        await check("bridge") {
            let at = room.appending(path: "bridge.pdf"), text = "KG Reader 閱讀器\n"
            try Data(text.utf8).write(to: at)
            let m: [String: Any] = ["do": "check", "handle": ["name": "bridge.pdf", "path": at.path]]
            guard try await w.evaluate("return await window.kgrHear(m)", ["m": m]) as? Bool == true else { throw ServerError("the page read back something else") }
            guard try Data(contentsOf: at) == Data((text + text).utf8) else { throw ServerError("the file on the disk is not what the page wrote") }
            return "the page read a file, wrote it, and read it again"
        }
        await check("microphone") {
            guard try await w.evaluate("return isSecureContext && !!navigator.mediaDevices?.getUserMedia && !!window.RTCPeerConnection") as? Bool == true else { throw ServerError("the page cannot ask for it") }
            return "the page can ask for it"
        }
        await check("errors in the page") {
            try await Task.sleep(for: .seconds(2))
            let l = try await w.evaluate("return window.kgrWrong") as? [String] ?? ["no answer"]
            if !l.isEmpty { throw ServerError(l.joined(separator: " | ")) }
            return "none"
        }
        defer { withExtendedLifetime(app) {} } // the window does not hold on to it
        let lacks = try? await w.evaluate("""
            const has = { scrollend: 'onscrollend' in window, caretPositionFromPoint: !!document.caretPositionFromPoint, highlights: !!CSS.highlights, 'fromBase64': !!Uint8Array.fromBase64,
              'Promise.withResolvers': !!Promise.withResolvers, 'URL.parse': !!URL.parse, 'user-select': CSS.supports('user-select', 'none'), 'field-sizing': CSS.supports('field-sizing', 'content') };
            return Object.keys(has).filter(k => !has[k]).join(', ') || 'nothing';
            """) as? String
        say("info", "this WebKit lacks", lacks ?? "?")
    }
}
