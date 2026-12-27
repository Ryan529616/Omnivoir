// KG Reader as a Mac program: any number of windows, and the local server behind them.
//   KGReader [file.pdf ...]    opens the reader, or these files (AppKit hands them to ReaderApp, as the Finder does)
//   KGReader --self-check      no window: tries every part, one line each, and ends with 0 or 1
import AppKit

@main
enum Main {
    @MainActor static func main() {
        if CommandLine.arguments.contains("--self-check") { SelfCheck.run() }
        let app = NSApplication.shared, reader = ReaderApp(store: ReaderApp.disk())
        app.delegate = reader
        if Program.test { app.setActivationPolicy(.accessory) }
        withExtendedLifetime(reader) { app.run() } // the delegate is a weak reference
    }
}

enum Program {
    /// The folder that holds server/server.mjs.
    static let home = Bundle.main.resourceURL ?? Bundle.main.bundleURL
    /// Questions, highlights and settings: in the user's own folder, where a new version of the program never touches them.
    static var data = env("KGR_DATA_DIR").map { URL(fileURLWithPath: $0, isDirectory: true) }
        ?? URL.applicationSupportDirectory.appending(path: "KG Reader", directoryHint: .isDirectory)
    /// Tests only: windows stay outside the screen, and dialogs are answered from the environment.
    static let test = env("KGR_APP_TEST") == "1"
    /// More for the environment of the server; only the self-check needs it.
    static var extra: [String: String] = [:]

    static func env(_ name: String) -> String? {
        guard let v = ProcessInfo.processInfo.environment[name], !v.isEmpty else { return nil }
        return v
    }

    static var logName: String { data.appending(path: "app.log").path }
    private static let logging = NSLock()
    private static let stamp: DateFormatter = {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX"); f.dateFormat = "yyyy-MM-dd HH:mm:ss"
        return f
    }()

    static func log(_ line: String) {
        logging.withLock {
            let fm = FileManager.default, name = logName
            try? fm.createDirectory(at: data, withIntermediateDirectories: true)
            if let size = (try? fm.attributesOfItem(atPath: name))?[.size] as? Int, size > 500_000 {
                try? fm.removeItem(atPath: name + ".old")
                try? fm.moveItem(atPath: name, toPath: name + ".old")
            }
            if !fm.fileExists(atPath: name) { _ = fm.createFile(atPath: name, contents: nil) }
            guard let h = FileHandle(forWritingAtPath: name) else { return }
            _ = try? h.seekToEnd()
            try? h.write(contentsOf: Data("\(stamp.string(from: Date())) \(line)\n".utf8))
            try? h.close()
        }
    }
}

/// Runs something that may take long, or wait for a disk, away from the windows.
func aside<T>(_ work: @escaping @Sendable () throws -> T) async throws -> T {
    try await withCheckedThrowingContinuation { (go: CheckedContinuation<T, Error>) in
        DispatchQueue.global(qos: .userInitiated).async {
            do { go.resume(returning: try work()) } catch { go.resume(throwing: error) }
        }
    }
}

/// From any thread to the one of the windows; what comes first is done first.
func onMain(_ work: @escaping @MainActor @Sendable () -> Void) {
    DispatchQueue.main.async { MainActor.assumeIsolated { work() } }
}

/// Where the window was and the colours it had, so the next one starts the same way.
struct State: Codable {
    var x = 0.0, y = 0.0, w = 0.0, h = 0.0, max = false
    var bar = "#fbfcfd", desk = "#e3e6ea", ink = "#1a1d21", dark = false

    private static var file: URL { Program.data.appending(path: "app.json") }
    static func load() -> State {
        guard let d = try? Data(contentsOf: file), let s = try? JSONDecoder().decode(State.self, from: d) else { return State() }
        return s
    }
    func save() {
        do {
            try FileManager.default.createDirectory(at: Program.data, withIntermediateDirectories: true)
            try JSONEncoder().encode(self).write(to: State.file, options: .atomic)
        } catch { Program.log("state: \(error.localizedDescription)") }
    }
}
