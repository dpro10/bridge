import Foundation

enum Text {
    // Invite codes: 8 characters, shown as ABCD-EFGH. The server ignores dashes, spaces and case.
    static let codeLength = 8

    /// Pulls a code out of whatever the person typed or pasted: "abcd-efgh", "ABCDEFGH",
    /// a bridge://join/ABCD-EFGH link, or a whole install line ending in the code.
    static func codeCharacters(from input: String) -> String {
        let dashed = try! NSRegularExpression(pattern: "(?<![A-Za-z0-9])([A-Za-z0-9]{4})-([A-Za-z0-9]{4})(?![A-Za-z0-9])")
        let ns = input as NSString
        if let last = dashed.matches(in: input, range: NSRange(location: 0, length: ns.length)).last {
            return (ns.substring(with: last.range(at: 1)) + ns.substring(with: last.range(at: 2))).uppercased()
        }
        let letters = input.uppercased().unicodeScalars.filter { CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789").contains($0) }
        return String(String.UnicodeScalarView(letters.prefix(codeLength)))
    }

    /// ABCDEFGH -> ABCD-EFGH (partial codes are shown as typed so far).
    static func formatCode(_ raw: String) -> String {
        raw.count > 4 ? "\(raw.prefix(4))-\(raw.dropFirst(4))" : raw
    }

    /// The code in a link like bridge://join/ABCD-EFGH or bridge://join?code=ABCD-EFGH.
    static func code(fromLink url: URL) -> String? {
        guard url.scheme?.lowercased() == "bridge" else { return nil }
        let parts = URLComponents(url: url, resolvingAgainstBaseURL: false)
        var candidates: [String] = []
        if let q = parts?.queryItems?.first(where: { $0.name.lowercased() == "code" })?.value { candidates.append(q) }
        candidates.append(contentsOf: url.path.split(separator: "/").map(String.init).reversed())
        if let host = url.host, host.lowercased() != "join" { candidates.append(host) }
        for candidate in candidates {
            let raw = codeCharacters(from: candidate.removingPercentEncoding ?? candidate)
            if raw.count == codeLength { return raw }
        }
        return nil
    }

    // Terminal color codes and other control characters, so nothing can hide text in the log.
    private static let ansi = try! NSRegularExpression(pattern: "\u{1B}\\[[0-9;?]*[ -/]*[@-~]|\u{1B}\\][^\u{07}\u{1B}]*(\u{07}|\u{1B}\\\\)?|\u{1B}[@-Z\\\\-_]")
    private static let control = try! NSRegularExpression(pattern: "[\u{00}-\u{08}\u{0B}-\u{1F}\u{7F}]")

    static func clean(_ line: String) -> String {
        // Keep only the last state of a line that was redrawn with carriage returns.
        var s = line
        if s.contains("\r") {
            let parts = s.split(separator: "\r", omittingEmptySubsequences: true)
            s = parts.last.map(String.init) ?? ""
        }
        s = replace(ansi, in: s, with: "")
        s = replace(control, in: s, with: "")
        return s
    }

    // The helper was written for a terminal. In the app, a few of its sentences point at things
    // that do not exist here (Ctrl-C, typing a reset command, the terminal app), so the log shows
    // the app's words instead. Lines that do not match are shown as they are.
    private static let rewrites: [(NSRegularExpression, String)] = [
        (" or press Ctrl-C to turn Bridge off", " to turn Bridge off"),
        (" Press Ctrl-C to stop\\.", ""),
        ("run: .+ reset$", "click Stop Always allow below."),
        ("for this terminal app", "for Bridge"),
        ("The terminal app may need access", "Bridge may need access"),
        ("[Rr]un the install line again", "download Bridge again"),
        ("Ask for an install line, or run: bridge join CODE", "Ask for a code to join."),
        ("install line", "code"),
    ].map { (try! NSRegularExpression(pattern: $0.0), $0.1) }

    static func forDisplay(_ line: String) -> String {
        var s = line
        for (re, with) in rewrites { s = replace(re, in: s, with: NSRegularExpression.escapedTemplate(for: with)) }
        return s
    }

    static func replace(_ re: NSRegularExpression, in s: String, with template: String) -> String {
        re.stringByReplacingMatches(in: s, range: NSRange(location: 0, length: (s as NSString).length), withTemplate: template)
    }

    static func firstMatch(_ pattern: String, in s: String) -> [String]? {
        guard let re = try? NSRegularExpression(pattern: pattern) else { return nil }
        let ns = s as NSString
        guard let m = re.firstMatch(in: s, range: NSRange(location: 0, length: ns.length)) else { return nil }
        return (0..<m.numberOfRanges).map { i in
            let r = m.range(at: i)
            return r.location == NSNotFound ? "" : ns.substring(with: r)
        }
    }
}

/// Splits a stream of bytes into lines.
final class LineSplitter {
    private var pending: [UInt8] = []
    var onLine: (String) -> Void = { _ in }

    func feed(_ data: Data) {
        pending.append(contentsOf: data)
        while let nl = pending.firstIndex(of: 0x0A) {
            let line = Array(pending[..<nl])
            pending.removeSubrange(...nl)
            onLine(String(decoding: line, as: UTF8.self))
        }
        // A very long line with no end yet: show what there is.
        if pending.count > 64 * 1024 {
            onLine(String(decoding: pending, as: UTF8.self))
            pending.removeAll()
        }
    }

    func finish() {
        if !pending.isEmpty {
            onLine(String(decoding: pending, as: UTF8.self))
            pending.removeAll()
        }
    }
}
