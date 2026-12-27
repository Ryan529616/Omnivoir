// The few words of the program itself. The language is the one of the page: the setting, or, when that says "auto", the one of the Mac.
import Foundation

enum Words {
    /// Looked up each time: the setting may have been changed since.
    static var english: Bool {
        let want = Program.env("KGR_LANGUAGE") ?? setting
        return want == "en" || (want != "zh" && !(Locale.preferredLanguages.first ?? "").lowercased().hasPrefix("zh"))
    }
    private static var setting: String? {
        guard let d = try? Data(contentsOf: Program.data.appending(path: "settings.json")),
              let all = try? JSONSerialization.jsonObject(with: d) as? [String: Any] else { return nil }
        return all["ui"] as? String
    }
}

func T(_ zh: String, _ en: String) -> String { Words.english ? en : zh }
