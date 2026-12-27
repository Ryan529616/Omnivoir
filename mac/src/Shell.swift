// Finding programs. One started from the Dock only gets /usr/bin:/bin:/usr/sbin:/sbin, but claude, codex, agy and Node.js usually lie elsewhere.
import Foundation

enum Shell {
    /// The folders of the user's own login shell, then the usual ones. Read once; the first use may take some seconds, so not on the main thread.
    static let path: String = {
        let home = NSHomeDirectory()
        let own = (Program.test ? nil : ask("-ilc", within: 6) ?? ask("-lc", within: 3)) ?? Program.env("PATH") ?? ""
        let usual = [home + "/.local/bin", "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin"]
        var seen = Set<String>()
        let all = own.split(separator: ":").map(String.init) + usual
        return all.filter { $0.hasPrefix("/") && seen.insert($0).inserted }.joined(separator: ":")
    }()

    /// PATH is set in .zshrc as often as in .zprofile, so the first try is an interactive login shell. Whatever a profile prints stays outside the two marks.
    private static func ask(_ how: String, within seconds: Double) -> String? {
        var shell = Program.env("SHELL") ?? "/bin/zsh"
        if Program.env("SHELL") == nil, let user = getpwuid(getuid()) { shell = String(cString: user.pointee.pw_shell) }
        let begin = "KGR_PATH_BEGIN", end = "KGR_PATH_END"
        let said = output(of: shell, [how, "/bin/echo \(begin); /usr/bin/printenv PATH; /bin/echo \(end)"], within: seconds, until: end)
        guard let said, let b = said.range(of: begin + "\n", options: .backwards), let e = said.range(of: end, range: b.upperBound..<said.endIndex) else {
            Program.log("PATH: no answer from \(shell) \(how)")
            return nil
        }
        let found = said[b.upperBound..<e.lowerBound].trimmingCharacters(in: .whitespacesAndNewlines)
        return found.isEmpty ? nil : found
    }

    /// What a program prints, up to `until` or to its end. nil when that takes too long. Nothing it started may hold us up.
    static func output(of program: String, _ arguments: [String], within seconds: Double, until: String? = nil) -> String? {
        let p = Process(), pipe = Pipe(), heard = Heard(until)
        p.executableURL = URL(fileURLWithPath: program)
        p.arguments = arguments
        p.environment = ProcessInfo.processInfo.environment.merging(["TERM": "dumb", "DISABLE_AUTO_UPDATE": "true"]) { $1 }
        p.standardInput = FileHandle.nullDevice; p.standardOutput = pipe; p.standardError = FileHandle.nullDevice
        pipe.fileHandleForReading.readabilityHandler = { h in
            let d = h.availableData
            if d.isEmpty { h.readabilityHandler = nil }
            heard.add(d)
        }
        defer { pipe.fileHandleForReading.readabilityHandler = nil }
        do { try p.run() } catch { return nil }
        let inTime = heard.done.wait(timeout: .now() + seconds) == .success
        if p.isRunning { p.terminate(); if !inTime { kill(p.processIdentifier, SIGKILL) } }
        return inTime ? heard.text : nil
    }

    private final class Heard: @unchecked Sendable {
        let done = DispatchSemaphore(value: 0)
        private let until: String?, lock = NSLock()
        private var data = Data()
        init(_ until: String?) { self.until = until }
        var text: String { lock.withLock { String(decoding: data, as: UTF8.self) } }
        func add(_ d: Data) {
            lock.withLock { data.append(d) }
            if d.isEmpty { done.signal() } else if let until, text.contains("\n" + until) { done.signal() }
        }
    }

    /* ---------- Node.js ---------- */
    static let least = "22.13"

    /// The one that came with the program, or the first on this Mac that is new enough.
    static func node() throws -> String {
        let home = NSHomeDirectory(), support = home + "/Library/Application Support"
        var places = [Program.home.appending(path: "runtime/node").path, "/opt/homebrew/bin/node", "/usr/local/bin/node"]
        places += versions(home + "/.nvm/versions/node", "bin/node")
        places += versions((Program.env("VOLTA_HOME") ?? home + "/.volta") + "/tools/image/node", "bin/node")
        for at in [Program.env("FNM_DIR"), support + "/fnm", home + "/.local/share/fnm", home + "/.fnm"] {
            if let at { places += versions(at + "/node-versions", "installation/bin/node") }
        }
        var old: String?
        func fits(_ f: String) -> Bool {
            guard FileManager.default.isExecutableFile(atPath: f) else { return false }
            let ask = { (output(of: f, ["--version"], within: 20) ?? "").trimmingCharacters(in: CharacterSet(charactersIn: "v \n")) }
            var v = ask(); if v.isEmpty { v = ask() }
            if v.isEmpty { return false } // it does not run, which is not the same as too old
            if v.first?.isNumber == true, v.compare(least, options: .numeric) != .orderedAscending { return true }
            old = old ?? v
            return false
        }
        if let f = places.first(where: fits) { return f }
        // The shell is asked only when nothing was found: that takes a moment.
        if let f = path.split(separator: ":").map({ String($0) + "/node" }).first(where: { !places.contains($0) && fits($0) }) { return f }
        if let old {
            throw ServerError(T("這台 Mac 的 Node.js 是 \(old)，需要 \(least) 以上的版本。\n請更新 Node.js，再重新打開。", "The Node.js on this Mac is \(old), but \(least) or later is needed.\nUpdate Node.js, then open KG Reader again."))
        }
        throw ServerError(T("找不到 Node.js。請先安裝 Node.js \(least) 以上的版本，再重新打開。", "Node.js was not found. Install Node.js \(least) or later, then open KG Reader again."))
    }

    /// The versions in a folder of nvm, Volta or fnm, the newest first.
    private static func versions(_ folder: String, _ inside: String) -> [String] {
        let l = (try? FileManager.default.contentsOfDirectory(atPath: folder)) ?? []
        return l.sorted { $0.compare($1, options: .numeric) == .orderedDescending }.map { "\(folder)/\($0)/\(inside)" }
    }
}
