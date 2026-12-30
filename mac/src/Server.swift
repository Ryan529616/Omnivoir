// The local server (server/server.mjs). It ends by itself when this program ends, because its input closes.
import Foundation

struct ServerError: LocalizedError {
    let text: String
    init(_ text: String) { self.text = text }
    var errorDescription: String? { text }
}

@MainActor
final class Server {
    /// It ended although nobody asked for that, and a new one is up at this address.
    var back: ((String) -> Void)?
    var gone: ((String) -> Void)?
    /// Another reader is still open; this one waits for it.
    var waiting: (() -> Void)?

    private var starting: Task<String, Error>?, run: ServerRun?, stopping = false, falls: [Date] = []

    /// The address, once the server answers. Starts it when needed.
    func address() async throws -> String {
        let t: Task<String, Error>
        if let going = starting { t = going } else { t = Task { try await start() }; starting = t }
        do { return try await t.value } catch {
            if starting == t { starting = nil } // the next window tries again
            throw error
        }
    }

    /// Says so when files are missing, before everything else.
    static func whole() throws {
        for f in ["server/server.mjs", "web/index.html", "node_modules/pdfjs-dist"] where !FileManager.default.fileExists(atPath: Program.home.appending(path: f).path) {
            throw ServerError(T("程式的檔案不完整，少了 \(f)。\n請再安裝一次 Omnivoir。", "Some files of the program are missing (\(f)).\nInstall Omnivoir again."))
        }
    }

    private func start() async throws -> String {
        async let shell = aside { Shell.path }
        let node = try await aside { try Shell.node() }, path = try await shell
        while !stopping {
            let r = ServerRun()
            r.fell = { [weak self] code in self?.fell(code) }
            run = r
            switch await r.start(node, path) {
            case .ready(let address): return address
            case .ended(let code):
                throw ServerError(T("閱讀器的伺服器沒有啟動（代碼 \(code)）。細節在 ", "The reader's server did not start (code \(code)). Details are in ") + Program.logName)
            case .busy(let other):
                waiting?()
                while !stopping, await Server.answers(other + "health") { try? await Task.sleep(for: .seconds(1)) }
            }
        }
        throw ServerError(T("已結束。", "Closed."))
    }

    /// Never through a proxy.
    static let direct: URLSession = {
        let c = URLSessionConfiguration.ephemeral
        c.connectionProxyDictionary = [:]; c.timeoutIntervalForRequest = 2
        return URLSession(configuration: c)
    }()
    static func answers(_ url: String) async -> Bool {
        guard let u = URL(string: url) else { return false }
        return (try? await direct.data(for: URLRequest(url: u, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 2))) != nil
    }

    private func fell(_ code: Int32) {
        if stopping { return }
        Program.log("server ended with \(code)")
        starting = nil
        let now = Date()
        falls = falls.filter { now.timeIntervalSince($0) < 300 } + [now]
        if falls.count > 3 {
            gone?(T("閱讀器的伺服器一直停掉。細節在 ", "The reader's server keeps stopping. Details are in ") + Program.logName)
            return
        }
        Task {
            do {
                let url = try await self.address()
                back?(url)
            } catch { gone?(error.localizedDescription) }
        }
    }

    func stop() { stopping = true; run?.stop() }
    func resetAfterRollback() {
        starting = nil; run = nil; stopping = false; falls.removeAll()
    }
}

/// One run of the server: what it says at the start, and that it ended.
@MainActor
final class ServerRun {
    enum Start { case ready(String), busy(String), ended(Int32) }
    /// It ended after it had been ready.
    var fell: ((Int32) -> Void)?

    private let process = Process(), input = Pipe(), over = DispatchSemaphore(value: 0)
    private var first: CheckedContinuation<Start, Never>?, ready = false, streams = 2, code: Int32?

    func start(_ node: String, _ path: String) async -> Start {
        var e = ProcessInfo.processInfo.environment
        e.removeValue(forKey: "KGR_UPDATE_TICKET")
        e.removeValue(forKey: "OMNIVOIR_UPDATE_KEY_FILE")
        e.removeValue(forKey: "KGR_UPDATE_HOST")
        e.removeValue(forKey: "KGR_MAC_UPDATE_KEY")
        if MacUpdate.supported {
            e["KGR_UPDATE_HOST"] = "mac-arm64"
            e["KGR_MAC_UPDATE_KEY"] = MacUpdate.publicKey
        }
        e["PATH"] = path
        e["LANG"] = e["LANG"] ?? "en_US.UTF-8" // a program from the Dock has none, and some command line tools then write ASCII
        e["KGR_APP"] = "1"; e["KGR_DATA_DIR"] = Program.data.path
        e["KGR_DOCUMENTS"] = Program.env("KGR_DOCUMENTS") ?? URL.documentsDirectory.path
        e.merge(Program.extra) { $1 }
        let out = Pipe(), err = Pipe(), over = self.over
        process.executableURL = URL(fileURLWithPath: node)
        process.arguments = ["server/server.mjs"]
        process.currentDirectoryURL = Program.home
        process.environment = e
        process.standardInput = input; process.standardOutput = out; process.standardError = err
        process.terminationHandler = { p in
            let code = p.terminationStatus
            over.signal()
            onMain { self.code = code; self.finish() }
            DispatchQueue.main.asyncAfter(deadline: .now() + 2) { MainActor.assumeIsolated { self.streams = 0; self.finish() } }
        }
        listen(out.fileHandleForReading); listen(err.fileHandleForReading)
        return await withCheckedContinuation { go in
            first = go
            do { try process.run() } catch {
                Program.log("server: \(node): \(error.localizedDescription)")
                answer(.ended(-1))
            }
        }
    }

    private func listen(_ h: FileHandle) {
        let cut = Lines()
        h.readabilityHandler = { h in
            let d = h.availableData, lines = cut.add(d), end = d.isEmpty
            if end { h.readabilityHandler = nil }
            onMain {
                for l in lines { self.said(l) }
                if end { self.streams -= 1; self.finish() }
            }
        }
    }
    private func said(_ line: String) {
        if line.hasPrefix("KGR_READY ") { ready = true; answer(.ready(String(line.dropFirst(10)))) }
        else if line.hasPrefix("KGR_BUSY ") { answer(.busy(String(line.dropFirst(9)))) }
        else { Program.log("server: \(line)") }
    }
    private func answer(_ s: Start) { first?.resume(returning: s); first = nil }

    /// Its last lines may come after its end, so this waits for both, but not for long.
    private func finish() {
        guard let code, streams <= 0 else { return }
        self.code = nil
        if ready { fell?(code) } else { answer(.ended(code)) }
    }

    /// Its input closes, and it ends. When it does not, it is killed.
    func stop() {
        fell = nil
        guard process.isRunning else { return }
        try? input.fileHandleForWriting.close()
        if over.wait(timeout: .now() + 3) == .timedOut { kill(process.processIdentifier, SIGKILL) }
    }
}

/// Cuts what arrives into lines. Used by one handler at a time.
private final class Lines: @unchecked Sendable {
    private var rest = Data()
    /// The lines that are complete now; nothing more comes after an empty piece.
    func add(_ d: Data) -> [String] {
        rest.append(d)
        var all = rest.split(separator: UInt8(ascii: "\n"), omittingEmptySubsequences: false).map { String(decoding: $0, as: UTF8.self) }
        if !d.isEmpty, let end = rest.lastIndex(of: UInt8(ascii: "\n")) { rest = Data(rest[rest.index(after: end)...]); all.removeLast() }
        else if !d.isEmpty { return [] } else { rest = Data() }
        return all.filter { !$0.isEmpty }
    }
}
