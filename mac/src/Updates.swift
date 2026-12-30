// Only a version comes from the web view. The running bundle supplies the
// trust anchor and destination. A downloaded image is never executed in place.
import AppKit
import CryptoKit
import Darwin
import MachO

enum UpdateProblem: String, Error {
    case verify, location, busy, rollback, recovery
}
struct UpdateBlock: Error { let reason: String }

final class MacUpdate {
    private static let fm = FileManager.default
    private static let identifier = "app.kgreader.mac"
    static let version = Bundle.main.object(forInfoDictionaryKey: "OmnivoirVersion") as? String ?? ""
    static let publicKey = Bundle.main.object(forInfoDictionaryKey: "OmnivoirUpdateKey") as? String ?? ""
    private static let bundle = Bundle.main.bundleURL.resolvingSymlinksInPath()
    static var supported: Bool {
        #if arch(arm64)
        let path = bundle.path
        return Bundle.main.bundleIdentifier == identifier && bundle.pathExtension == "app"
            && Data(base64Encoded: publicKey)?.count == 32 && numbers(version) != nil
            && !path.hasPrefix("/Volumes/") && !path.contains("/AppTranslocation/")
            && !Program.data.resolvingSymlinksInPath().path.hasPrefix(path + "/")
            && !fm.fileExists(atPath: Program.home.appending(path: "tools/lesson.mjs").path)
            && fm.isWritableFile(atPath: bundle.deletingLastPathComponent().path)
            && (try? bundle.resourceValues(forKeys: [.volumeIsReadOnlyKey]).volumeIsReadOnly) == false
        #else
        return false
        #endif
    }

    private static func numbers(_ value: String) -> [Int]? {
        let parts = value.split(separator: ".", omittingEmptySubsequences: false)
        let values = parts.compactMap { Int($0) }
        guard values.count == 3, parts.count == 3, values.allSatisfy({ (0...99_999_999).contains($0) }),
              values.map(String.init).joined(separator: ".") == value else { return nil }
        return values
    }
    static func newer(_ next: String) -> Bool {
        guard let old = numbers(version), let new = numbers(next) else { return false }
        return old.lexicographicallyPrecedes(new)
    }

    private static func run(_ tool: String, _ args: [String]) throws {
        let task = Process()
        task.executableURL = URL(fileURLWithPath: tool)
        task.arguments = args
        task.standardInput = FileHandle.nullDevice
        task.standardOutput = FileHandle.nullDevice
        task.standardError = FileHandle.nullDevice
        try task.run()
        task.waitUntilExit()
        guard task.terminationStatus == 0 else { throw UpdateProblem.verify }
    }

    // Hash the exact private copy that hdiutil will mount. Don't trust the
    // download cache, the server's ready bit or a hash supplied by the page.
    private static func verifiedImage(_ next: String, in root: URL) throws -> URL {
        let name = "Omnivoir-\(next)-mac-arm64.dmg"
        let cached = Program.data.appending(path: "updates").appending(path: name)
        let sig = cached.appendingPathExtension("sig"), image = root.appending(path: name)
        let info = try cached.resourceValues(forKeys: [.isRegularFileKey, .fileSizeKey, .isSymbolicLinkKey])
        let proof = try sig.resourceValues(forKeys: [.isRegularFileKey, .fileSizeKey, .isSymbolicLinkKey])
        guard info.isRegularFile == true, info.isSymbolicLink != true, let size = info.fileSize,
              size > 0, size < 1 << 30, proof.isRegularFile == true, proof.isSymbolicLink != true,
              proof.fileSize == 64, let keyData = Data(base64Encoded: publicKey) else { throw UpdateProblem.verify }
        let key = try Curve25519.Signing.PublicKey(rawRepresentation: keyData)
        try fm.copyItem(at: cached, to: image)
        guard try image.resourceValues(forKeys: [.isRegularFileKey]).isRegularFile == true else { throw UpdateProblem.verify }
        let handle = try FileHandle(forReadingFrom: image)
        defer { try? handle.close() }
        var hash = SHA256(), count = 0
        while let bytes = try handle.read(upToCount: 1 << 20), !bytes.isEmpty {
            count += bytes.count
            guard count <= size else { throw UpdateProblem.verify }
            hash.update(data: bytes)
        }
        let digest = hash.finalize().map { String(format: "%02x", $0) }.joined()
        let message = Data("Omnivoir update v1\n\(name)\n\(digest)\n".utf8)
        guard count == size, key.isValidSignature(try Data(contentsOf: sig), for: message) else { throw UpdateProblem.verify }
        return image
    }

    private static func check(_ app: URL, expected: String) throws {
        let contents = app.appending(path: "Contents")
        guard try app.resourceValues(forKeys: [.isSymbolicLinkKey]).isSymbolicLink != true,
              let plist = try PropertyListSerialization.propertyList(from: Data(contentsOf: contents.appending(path: "Info.plist")), format: nil) as? [String: Any],
              plist["CFBundleIdentifier"] as? String == identifier, plist["CFBundleExecutable"] as? String == "Omnivoir",
              plist["CFBundlePackageType"] as? String == "APPL", plist["OmnivoirVersion"] as? String == expected,
              plist["CFBundleShortVersionString"] as? String == expected, plist["CFBundleVersion"] as? String == expected,
              plist["OmnivoirUpdateKey"] as? String == publicKey,
              let pkg = try JSONSerialization.jsonObject(with: Data(contentsOf: contents.appending(path: "Resources/package.json"))) as? [String: Any],
              pkg["name"] as? String == "omnivoir", pkg["version"] as? String == expected else { throw UpdateProblem.verify }
        let bin = contents.appending(path: "MacOS/Omnivoir")
        guard fm.isExecutableFile(atPath: bin.path),
              Bundle(url: app)?.executableArchitectures?.contains(NSNumber(value: CPU_TYPE_ARM64)) == true else { throw UpdateProblem.verify }
        try run("/usr/bin/codesign", ["--verify", "--deep", "--strict", app.path])
    }

    let next: String
    private let room: URL, staged: URL
    private var swapped = false
    var destination: URL { Self.bundle }
    init(_ next: String) throws {
        guard Self.newer(next) else { throw UpdateProblem.verify }
        guard Self.supported else { throw UpdateProblem.location }
        self.next = next
        let fm = Self.fm
        room = try fm.url(for: .itemReplacementDirectory, in: .userDomainMask, appropriateFor: Self.bundle, create: true)
        staged = room.appending(path: "Omnivoir.app")
        let mount = room.appending(path: "image")
        var attached = false
        do {
            try fm.setAttributes([.posixPermissions: 0o700], ofItemAtPath: room.path)
            let image = try Self.verifiedImage(next, in: room)
            try fm.createDirectory(at: mount, withIntermediateDirectories: false)
            try Self.run("/usr/bin/hdiutil", ["attach", "-readonly", "-nobrowse", "-noautoopen", "-mountpoint", mount.path, image.path])
            attached = true
            try Self.run("/usr/bin/ditto", [mount.appending(path: "Omnivoir.app").path, staged.path])
            try Self.run("/usr/bin/hdiutil", ["detach", mount.path])
            attached = false
            try Self.check(staged, expected: next)
        } catch {
            if attached { try Self.run("/usr/bin/hdiutil", ["detach", mount.path]) }
            try? fm.removeItem(at: room)
            throw error
        }
    }

    // The old app stays intact, including its signature, until the new
    // process confirms that it restored every window.
    func replace() throws {
        try Self.check(destination, expected: Self.version)
        try Self.check(staged, expected: next)
        guard !swapped, renamex_np(destination.path, staged.path, UInt32(RENAME_SWAP)) == 0 else { throw UpdateProblem.location }
        swapped = true
    }
    func rollback() throws {
        guard swapped else { return }
        guard renamex_np(destination.path, staged.path, UInt32(RENAME_SWAP)) == 0 else {
            Program.log("Update recovery copy: \(staged.path)")
            throw UpdateProblem.recovery
        }
        swapped = false
    }
    func discard() { if !swapped { try? Self.fm.removeItem(at: room) } }
    func commit() { if swapped { try? Self.fm.removeItem(at: room) } }
}

struct UpdateWindow: Codable {
    let frame: CGRect
    let zoomed: Bool
    let session: Data
}

// The private snapshots are passed by a random ticket, never by command-line
// arguments. Ordinary launches can't accidentally replay a stale session.
struct UpdateTicket {
    let id: UUID
    var room: URL { Program.data.appending(path: "updates").appending(path: "resume-" + id.uuidString) }
    private var state: URL { room.appending(path: "windows.json") }
    private var ready: URL { room.appending(path: "ready") }
    private struct Manifest: Codable {
        let version: String
        let windows: [UpdateWindow]
    }
    func save(_ windows: [UpdateWindow], next: String) throws {
        let data = try JSONEncoder().encode(Manifest(version: next, windows: windows))
        guard data.count <= 32 << 20 else { throw UpdateProblem.busy }
        try FileManager.default.createDirectory(at: room, withIntermediateDirectories: false, attributes: [.posixPermissions: 0o700])
        try data.write(to: state, options: .atomic)
        try FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: state.path)
    }
    func load() throws -> [UpdateWindow] {
        let m = try JSONDecoder().decode(Manifest.self, from: Data(contentsOf: state))
        guard m.version == MacUpdate.version, !m.windows.isEmpty else { throw UpdateProblem.verify }
        return m.windows
    }
    func acknowledge() throws {
        try Data(String(getpid()).utf8).write(to: ready, options: .atomic)
    }
    func remove() { try? FileManager.default.removeItem(at: room) }

    @MainActor func launch(_ url: URL) async throws {
        let config = NSWorkspace.OpenConfiguration()
        config.createsNewApplicationInstance = true
        config.activates = false
        config.addsToRecentItems = false
        var env = ["KGR_UPDATE_TICKET": id.uuidString]
        for name in ["KGR_DATA_DIR", "KGR_NO_UPDATES", "KGR_LANGUAGE", "KGR_APP_TEST", "KGR_TEST", "KGR_NO_REAL", "KGR_PORT", "KGR_PORT_TRIES"] {
            if let value = Program.env(name) { env[name] = value }
        }
        if Program.test {
            env["KGR_CLAUDE_CMD"] = "no-such-claude"
            env["KGR_CODEX"] = "off"
            env["KGR_GEMINI"] = "off"
            env["KGR_NO_OPEN"] = "1"
        }
        config.environment = env
        // LaunchServices remains in charge of the normal macOS security checks.
        let existing = Set(NSWorkspace.shared.runningApplications.map(\.processIdentifier))
        let app = try await NSWorkspace.shared.openApplication(at: url, configuration: config)
        guard !existing.contains(app.processIdentifier), app.processIdentifier != getpid(),
              app.bundleURL?.resolvingSymlinksInPath().path == url.path else { throw UpdateProblem.rollback }
        let deadline = ContinuousClock.now + .seconds(90)
        while !app.isTerminated && ContinuousClock.now < deadline {
            if let ack = try? String(contentsOf: ready, encoding: .utf8), ack == String(app.processIdentifier) { return }
            try await Task.sleep(for: .milliseconds(200))
        }
        // Only this newly launched, still hidden instance may be asked to exit.
        if !app.isTerminated {
            app.terminate()
            for _ in 0..<25 where !app.isTerminated { try await Task.sleep(for: .milliseconds(200)) }
        }
        throw UpdateProblem.rollback
    }
}
