import Darwin
import Foundation

// Finding, starting and stopping the bundled `bridge` helper.

enum HelperBinary {
    static var isAppleSilicon: Bool {
        var value: Int32 = 0
        var size = MemoryLayout<Int32>.size
        return sysctlbyname("hw.optional.arm64", &value, &size, nil, 0) == 0 && value == 1
    }

    /// The helper built for this Mac: bridge-mac-arm64 on Apple silicon, bridge-mac-x64 on Intel.
    static var path: String? {
        guard let resources = Bundle.main.resourcePath else { return nil }
        let names = isAppleSilicon ? ["bridge-mac-arm64", "bridge-mac-x64"] : ["bridge-mac-x64"]
        return names.map { (resources as NSString).appendingPathComponent($0) }
            .first { FileManager.default.isExecutableFile(atPath: $0) }
    }

    static var home: String {
        let env = ProcessInfo.processInfo.environment["HOME"] ?? ""
        return env.isEmpty ? NSHomeDirectory() : env
    }

    static var configPath: String { (home as NSString).appendingPathComponent(".bridge/computer.json") }

    /// What the helper's environment looks like: ours (HOME included), plus the usual places programs
    /// live, because apps opened from the Finder get a very short PATH.
    static var environment: [String] {
        var env = ProcessInfo.processInfo.environment
        let home = self.home
        env["HOME"] = home
        let extra = [
            "\(home)/.local/bin", "\(home)/.claude/local", "\(home)/.bun/bin",
            "/opt/homebrew/bin", "/opt/homebrew/sbin", "/usr/local/bin", "/usr/local/sbin",
        ]
        let current = (env["PATH"] ?? "/usr/bin:/bin:/usr/sbin:/sbin").split(separator: ":").map(String.init)
        var seen = Set<String>()
        var path: [String] = []
        for dir in extra where FileManager.default.fileExists(atPath: dir) {
            if seen.insert(dir).inserted { path.append(dir) }
        }
        for dir in current where !dir.isEmpty {
            if seen.insert(dir).inserted { path.append(dir) }
        }
        env["PATH"] = path.joined(separator: ":")
        env["NO_COLOR"] = "1"
        env["BRIDGE_APP"] = "mac"
        if let icon = Bundle.main.path(forResource: "AppIcon", ofType: "icns") { env["BRIDGE_ICON"] = icon }
        if let v = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String { env["BRIDGE_APP_VERSION"] = v }
        // The helper decides on its own popups. Make sure a terminal-only setting cannot leak in.
        env.removeValue(forKey: "BRIDGE_DEBUG")
        return env.map { "\($0.key)=\($0.value)" }
    }

    /// Helpers left running by an earlier copy of the app that was killed together with its guardian.
    /// They belong to no one now (their parent is launchd), so they are turned off.
    static func stopOrphans() {
        let me = getuid()
        for pid in Procs.all() {
            guard let info = Procs.info(of: pid), info.ppid == 1, info.uid == me,
                let path = Procs.path(of: pid),
                path.hasSuffix(".app/Contents/Resources/bridge-mac-arm64") || path.hasSuffix(".app/Contents/Resources/bridge-mac-x64")
            else { continue }
            kill(pid, SIGTERM)
        }
    }
}

/// One running helper, started through the guardian (see Guardian.swift).
final class HelperSession {
    let pid: pid_t
    private var output: FileHandle?
    private var exitSource: DispatchSourceProcess?
    private let splitter = LineSplitter()
    private var exitStatus: Int32?
    private var outputClosed = false
    private var reported = false
    private var killTimer: DispatchWorkItem?

    var onLine: (String) -> Void = { _ in }
    var onExit: (Int32) -> Void = { _ in }
    private(set) var isRunning = true

    init(helper: String, arguments: [String]) throws {
        let pipe = try Spawn.makePipe()
        guard let me = Bundle.main.executablePath else { throw Spawn.Failure(code: ENOENT) }
        do {
            pid = try Spawn.start(
                me, [Guardian.flag, helper] + arguments, environment: HelperBinary.environment,
                output: .pipe(pipe.write), newGroup: true)
        } catch {
            close(pipe.read)
            close(pipe.write)
            throw error
        }
        close(pipe.write)

        splitter.onLine = { [weak self] line in self?.onLine(line) }
        let handle = FileHandle(fileDescriptor: pipe.read, closeOnDealloc: true)
        output = handle
        handle.readabilityHandler = { [weak self] h in
            let data = h.availableData
            if data.isEmpty { h.readabilityHandler = nil }
            DispatchQueue.main.async { self?.received(data) }
        }

        let source = DispatchSource.makeProcessSource(identifier: pid, eventMask: .exit, queue: .main)
        source.setEventHandler { [weak self] in self?.reap() }
        source.resume()
        exitSource = source
        DispatchQueue.main.async { [weak self] in self?.reap() }
    }

    private func received(_ data: Data) {
        if data.isEmpty {
            splitter.finish()
            outputClosed = true
            report()
        } else {
            splitter.feed(data)
        }
    }

    private func reap() {
        guard exitStatus == nil else { return }
        var status: Int32 = 0
        let r = waitpid(pid, &status, WNOHANG)
        guard r == pid else { return }
        exitStatus = status
        isRunning = false
        exitSource?.cancel()
        killTimer?.cancel()
        // Anything still in the group lost its guardian (it was killed from outside). Turn it off.
        if killpg(pid, SIGTERM) == 0 {
            DispatchQueue.main.asyncAfter(deadline: .now() + 2) { [pid] in _ = killpg(pid, SIGKILL) }
        }
        // Give the last lines a moment to arrive, so they are shown before the exit is handled.
        DispatchQueue.main.asyncAfter(deadline: .now() + 1) { [weak self] in
            self?.outputClosed = true
            self?.report()
        }
        report()
    }

    private func report() {
        guard !reported, outputClosed, let status = exitStatus else { return }
        reported = true
        onExit(Spawn.exitCode(status))
    }

    /// Asks the helper to turn off. If it has not stopped after a while, everything in its group is killed.
    func stop() {
        guard isRunning else { return }
        kill(pid, SIGTERM)
        let item = DispatchWorkItem { [pid] in _ = killpg(pid, SIGKILL) }
        killTimer = item
        DispatchQueue.main.asyncAfter(deadline: .now() + Guardian.grace + 2, execute: item)
    }

    /// For the very last moment (the app is about to exit): no waiting.
    func killNow() {
        _ = killpg(pid, SIGKILL)
    }

    /// The helper process under the guardian, if it is running.
    var helperPid: pid_t? { Procs.children(of: pid).first }
}

/// Runs a short helper command (like `bridge reset`) and collects what it prints.
enum HelperCommand {
    static func run(_ arguments: [String], timeout: Double = 20, completion: @escaping (Int32, String) -> Void) {
        guard let helper = HelperBinary.path else {
            completion(127, "Bridge is missing its helper program. Download Bridge again.")
            return
        }
        DispatchQueue.global(qos: .userInitiated).async {
            var text = ""
            var code: Int32 = 1
            do {
                let pipe = try Spawn.makePipe()
                let pid: pid_t
                do {
                    pid = try Spawn.start(helper, arguments, environment: HelperBinary.environment, output: .pipe(pipe.write), newGroup: true)
                } catch {
                    close(pipe.read)
                    close(pipe.write)
                    throw error
                }
                close(pipe.write)
                let watchdog = DispatchWorkItem { _ = killpg(pid, SIGKILL) }
                DispatchQueue.global().asyncAfter(deadline: .now() + timeout, execute: watchdog)
                let handle = FileHandle(fileDescriptor: pipe.read, closeOnDealloc: true)
                let data = handle.readDataToEndOfFile()
                var status: Int32 = 0
                while waitpid(pid, &status, 0) < 0 && errno == EINTR {}
                watchdog.cancel()
                code = Spawn.exitCode(status)
                text = String(decoding: data, as: UTF8.self)
            } catch {
                text = "Bridge could not run its helper: \(error)"
                code = 127
            }
            DispatchQueue.main.async { completion(code, text) }
        }
    }
}
