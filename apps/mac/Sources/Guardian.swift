import Darwin
import Foundation

// The app starts the helper through a copy of itself running in this mode:
//
//   Bridge --bridge-guard <helper> <helper arguments...>
//
// The guardian leads its own process group, starts the helper inside it, and waits. If the app
// goes away for any reason (quit, crash, force quit), or asks it to stop with SIGTERM, the guardian
// turns the helper off: SIGTERM first so it can tell the server, then SIGKILL for anything left.
// If the helper ends by itself, the guardian ends with the same exit code.
// This way the helper never outlives the app.

enum Guardian {
    static let flag = "--bridge-guard"

    /// Seconds the helper gets to shut down cleanly before it is killed.
    static let grace: Double = 6

    static func run(helperPath: String, arguments: [String]) -> Never {
        let parent = getppid()
        if getpgrp() != getpid() { _ = setpgid(0, 0) }
        if parent <= 1 { exit(0) }  // the app is already gone

        for s in [SIGTERM, SIGINT, SIGHUP, SIGPIPE] { signal(s, SIG_IGN) }

        let helper: pid_t
        do {
            helper = try Spawn.start(helperPath, arguments, environment: nil, output: .inherit, newGroup: false)
        } catch {
            FileHandle.standardError.write("Bridge could not start its helper: \(error)\n".data(using: .utf8)!)
            exit(127)
        }

        let kq = kqueue()
        func watch(_ ident: Int32, _ filter: Int32, _ fflags: UInt32) -> Bool {
            var change = kevent(
                ident: UInt(ident), filter: Int16(filter), flags: UInt16(EV_ADD | EV_ENABLE),
                fflags: fflags, data: 0, udata: nil)
            return kevent(kq, &change, 1, nil, 0, nil) == 0
        }

        _ = watch(helper, EVFILT_PROC, UInt32(NOTE_EXIT))
        for s in [SIGTERM, SIGINT, SIGHUP] { _ = watch(s, EVFILT_SIGNAL, 0) }
        if !watch(parent, EVFILT_PROC, UInt32(NOTE_EXIT)) || getppid() != parent {
            stop(helper)
        }

        var status: Int32 = 0
        if waitpid(helper, &status, WNOHANG) == helper { finish(status) }

        while true {
            var event = kevent()
            let n = kevent(kq, nil, 0, &event, 1, nil)
            if n < 0 {
                if errno == EINTR { continue }
                stop(helper)
            }
            if n == 0 { continue }
            if Int32(event.filter) == EVFILT_PROC && event.ident == UInt(helper) {
                var st: Int32 = 0
                while waitpid(helper, &st, 0) < 0 && errno == EINTR {}
                finish(st)
            }
            // The app went away, or asked us to stop.
            stop(helper)
        }
    }

    /// The helper ended by itself. Close anything it left behind (like a popup) and pass on its exit code.
    private static func finish(_ status: Int32) -> Never {
        signalGroup(SIGTERM)
        exit(Spawn.exitCode(status))
    }

    private static func stop(_ helper: pid_t) -> Never {
        _ = kill(helper, SIGTERM)
        let deadline = Date().addingTimeInterval(grace)
        var status: Int32 = 0
        while Date() < deadline {
            let r = waitpid(helper, &status, WNOHANG)
            if r == helper || (r < 0 && errno == ECHILD) { break }
            usleep(50_000)
        }
        if signalGroup(SIGTERM) > 0 { usleep(300_000) }
        signalGroup(SIGKILL)
        _ = waitpid(helper, &status, WNOHANG)
        exit(0)
    }

    /// Sends a signal to every process in our group except this one. Returns how many there were.
    @discardableResult
    private static func signalGroup(_ sig: Int32) -> Int {
        let me = getpid()
        var count = 0
        for pid in Procs.group(getpgrp()) where pid != me {
            if kill(pid, sig) == 0 { count += 1 }
        }
        return count
    }
}
