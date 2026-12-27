// Files for the page. They come and go in pieces, because a message to the page is text. Nothing here runs on the thread of the windows: a disk may be slow, and iCloud may first have to fetch the file.
import Foundation

/// What went wrong, with the name a browser gives it.
struct Fault: Error {
    let name: String, text: String
    init(_ name: String, _ text: String) { self.name = name; self.text = text }
    static func of(_ e: Error) -> Fault {
        if let f = e as? Fault { return f }
        let code = (e as? CocoaError)?.code
        if code == .fileReadNoPermission || code == .fileWriteNoPermission || code == .fileWriteVolumeReadOnly { return Fault("NotAllowedError", e.localizedDescription) }
        if code == .fileNoSuchFile || code == .fileReadNoSuchFile { return Fault("NotFoundError", e.localizedDescription) }
        return Fault("InvalidStateError", e.localizedDescription)
    }
    static let closed = Fault("InvalidStateError", "this file is not open")
}

final class Files: @unchecked Sendable {
    private struct Reading { let from: FileHandle; var left: Int }
    private struct Writing { let to: FileHandle, draft: URL, target: URL, trash: URL }

    private static let types = ["pdf", "pptx", "ppsx", "ppt", "pps", "png", "jpg", "jpeg", "webp"], piece = 3 * 1_048_576
    private let lock = NSLock()
    private var reading: [Int: Reading] = [:], writing: [Int: Writing] = [:], last = 0
    private var offered: [URL] = [], fresh = Set<String>()

    /// A full path to a file that is there, of a kind the reader opens.
    static func allowed(_ path: String) -> Bool {
        var folder: ObjCBool = false
        return named(path) && FileManager.default.fileExists(atPath: path, isDirectory: &folder) && !folder.boolValue
    }
    private static func named(_ path: String) -> Bool {
        path.hasPrefix("/") && types.contains((path as NSString).pathExtension.lowercased())
    }

    /* ---------- where a file lies ---------- */
    /// Files the user dropped here or chose. The page sees only name, size and time of them, and asks for the place.
    func offer(_ urls: [URL]) { lock.withLock { offered = Array((offered + urls).suffix(500)) } }
    func place(_ name: String, _ size: Int, _ at: Double) -> String {
        let all = lock.withLock { offered }
        let one = all.last { u in
            guard u.lastPathComponent == name, let a = try? FileManager.default.attributesOfItem(atPath: u.path),
                  let s = a[.size] as? Int, let t = a[.modificationDate] as? Date else { return false }
            return s == size && abs(t.timeIntervalSince1970 * 1000 - at) < 1000
        }
        return one?.path ?? ""
    }
    /// A name from the "save as" dialog: it may be written although there is no such file yet.
    func chosen(_ path: String) { lock.withLock { _ = fresh.insert(path) } }

    /* ---------- reading ---------- */
    func read(_ path: String) throws -> [String: Any] {
        guard Files.named(path) else { throw Fault("NotAllowedError", "not a file for the reader") }
        let h = try FileHandle(forReadingFrom: URL(fileURLWithPath: path))
        var s = stat()
        guard fstat(h.fileDescriptor, &s) == 0, s.st_mode & S_IFMT == S_IFREG else { try? h.close(); throw Fault("NotFoundError", "not a file") }
        let size = Int(s.st_size), at = s.st_mtimespec.tv_sec * 1000 + s.st_mtimespec.tv_nsec / 1_000_000
        if size == 0 { try? h.close(); return ["id": 0, "size": 0, "at": at] }
        let id = lock.withLock { () -> Int in last += 1; reading[last] = Reading(from: h, left: size); return last }
        return ["id": id, "size": size, "at": at]
    }
    /// The next piece. The file closes with the last one.
    func more(_ id: Int) throws -> [String: Any] {
        guard var r = lock.withLock({ reading[id] }) else { throw Fault.closed }
        let d = try r.from.read(upToCount: min(Files.piece, r.left)) ?? Data()
        r.left -= d.count
        let end = d.isEmpty || r.left <= 0, now = r
        lock.withLock { if reading[id] != nil { reading[id] = now } }
        if end { drop(id) }
        return ["data": d.base64EncodedString(), "end": end]
    }

    /* ---------- writing ---------- */
    /// A draft on the same disk. The file itself stays as it is until finish(), which puts the draft in its place in one step.
    func write(_ path: String) throws -> [String: Any] {
        let new = lock.withLock { fresh.contains(path) }
        guard Files.allowed(path) || (new && Files.named(path)) else { throw Fault("NotFoundError", "no such file") }
        let fm = FileManager.default, target = URL(fileURLWithPath: path).resolvingSymlinksInPath(), name = ".kgr-\(UUID().uuidString)"
        // The system has a folder for this on every disk. Where it has none, the draft lies next to the file.
        let room = try? fm.url(for: .itemReplacementDirectory, in: .userDomainMask, appropriateFor: target, create: true)
        let draft = (room ?? target.deletingLastPathComponent()).appending(path: name)
        guard fm.createFile(atPath: draft.path, contents: nil) else {
            if let room { try? fm.removeItem(at: room) }
            throw Fault("NotAllowedError", "cannot write there")
        }
        let w = Writing(to: try FileHandle(forWritingTo: draft), draft: draft, target: target, trash: room ?? draft)
        let id = lock.withLock { () -> Int in last += 1; writing[last] = w; return last }
        return ["id": id]
    }
    func bytes(_ id: Int, _ text: String) throws {
        guard let w = lock.withLock({ writing[id] }), let d = Data(base64Encoded: text) else { throw Fault.closed }
        try w.to.write(contentsOf: d)
    }
    func finish(_ id: Int) throws {
        guard let w = lock.withLock({ writing.removeValue(forKey: id) }) else { throw Fault.closed }
        let fm = FileManager.default
        defer { try? fm.removeItem(at: w.trash) }
        try w.to.synchronize()
        try w.to.close()
        // Through the coordinator, so that iCloud and other programs that hold the file hear of it.
        var refused: NSError?, failed: Error?
        NSFileCoordinator().coordinate(writingItemAt: w.target, options: .forReplacing, error: &refused) { to in
            do {
                if fm.fileExists(atPath: to.path) { _ = try fm.replaceItemAt(to, withItemAt: w.draft) }
                else { try fm.moveItem(at: w.draft, to: to) }
            } catch { failed = error }
        }
        if let refused { throw refused }
        if let failed { throw failed }
    }

    /// Lets go of a file that was not read or written to its end.
    func drop(_ id: Int) {
        let (r, w) = lock.withLock { (reading.removeValue(forKey: id), writing.removeValue(forKey: id)) }
        try? r?.from.close()
        if let w { try? w.to.close(); try? FileManager.default.removeItem(at: w.trash) }
    }
    func dropAll() {
        let all = lock.withLock { Array(reading.keys) + Array(writing.keys) }
        for id in all { drop(id) }
    }
}
