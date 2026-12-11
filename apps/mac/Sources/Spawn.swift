import Darwin
import Foundation

// Small wrappers around posix_spawn and libproc. Foundation's Process cannot put a child in its own
// process group, and Bridge needs that so one signal reaches the helper and everything it started.

enum Spawn {
    struct Failure: Error, CustomStringConvertible {
        let code: Int32
        var description: String { String(cString: strerror(code)) }
    }

    /// Where the child's stdout and stderr go.
    enum Output {
        case inherit           // same as ours (used by the guardian)
        case pipe(Int32)       // the write end of a pipe
    }

    /// Starts `path` with `args`. stdin is /dev/null. Only stdin, stdout and stderr are passed on.
    /// With `newGroup`, the child leads a new process group whose id is its pid.
    static func start(
        _ path: String, _ args: [String], environment: [String]?, output: Output, newGroup: Bool
    ) throws -> pid_t {
        var actions: posix_spawn_file_actions_t? = nil
        posix_spawn_file_actions_init(&actions)
        defer { posix_spawn_file_actions_destroy(&actions) }
        posix_spawn_file_actions_addopen(&actions, 0, "/dev/null", O_RDONLY, 0)
        switch output {
        case .inherit:
            posix_spawn_file_actions_addinherit_np(&actions, 1)
            posix_spawn_file_actions_addinherit_np(&actions, 2)
        case .pipe(let fd):
            posix_spawn_file_actions_adddup2(&actions, fd, 1)
            posix_spawn_file_actions_adddup2(&actions, fd, 2)
        }

        var attr: posix_spawnattr_t? = nil
        posix_spawnattr_init(&attr)
        defer { posix_spawnattr_destroy(&attr) }
        var flags = Int32(POSIX_SPAWN_SETSIGDEF | POSIX_SPAWN_SETSIGMASK | POSIX_SPAWN_CLOEXEC_DEFAULT)
        if newGroup {
            flags |= Int32(POSIX_SPAWN_SETPGROUP)
            posix_spawnattr_setpgroup(&attr, 0)
        }
        posix_spawnattr_setflags(&attr, Int16(flags))
        // Signals we ignore or catch here go back to normal in the child.
        var defaults = signalSet([SIGTERM, SIGINT, SIGHUP, SIGQUIT, SIGPIPE, SIGCHLD, SIGUSR1, SIGUSR2, SIGALRM])
        posix_spawnattr_setsigdefault(&attr, &defaults)
        var noMask = sigset_t(0)
        posix_spawnattr_setsigmask(&attr, &noMask)

        let argv: [UnsafeMutablePointer<CChar>?] = ([path] + args).map { strdup($0) } + [nil]
        defer { argv.forEach { free($0) } }

        var pid: pid_t = 0
        let rc: Int32
        if let environment {
            let envp: [UnsafeMutablePointer<CChar>?] = environment.map { strdup($0) } + [nil]
            defer { envp.forEach { free($0) } }
            rc = posix_spawn(&pid, path, &actions, &attr, argv, envp)
        } else {
            rc = posix_spawn(&pid, path, &actions, &attr, argv, environ)
        }
        if rc != 0 { throw Failure(code: rc) }
        return pid
    }

    static func signalSet(_ signals: [Int32]) -> sigset_t {
        var set = sigset_t(0)
        for s in signals where s > 0 && s <= 32 { set |= sigset_t(1) << sigset_t(s - 1) }
        return set
    }

    /// A shell-style exit code: the program's own code, or 128 + the signal that ended it.
    static func exitCode(_ status: Int32) -> Int32 {
        let signal = status & 0x7f
        return signal == 0 ? (status >> 8) & 0xff : 128 + signal
    }

    /// Makes a pipe whose ends are not passed to other programs by accident.
    static func makePipe() throws -> (read: Int32, write: Int32) {
        var fds: [Int32] = [-1, -1]
        guard pipe(&fds) == 0 else { throw Failure(code: errno) }
        _ = fcntl(fds[0], F_SETFD, FD_CLOEXEC)
        _ = fcntl(fds[1], F_SETFD, FD_CLOEXEC)
        return (fds[0], fds[1])
    }
}

// Looking at other processes (only our own children and their children).
enum Procs {
    static func children(of parent: pid_t) -> [pid_t] {
        list { proc_listchildpids(parent, $0, $1) }
    }

    static func group(_ pgid: pid_t) -> [pid_t] {
        list { proc_listpgrppids(pgid, $0, $1) }
    }

    static func all() -> [pid_t] {
        list { proc_listallpids($0, $1) }
    }

    private static func list(_ call: (UnsafeMutableRawPointer, Int32) -> Int32) -> [pid_t] {
        var capacity = 256
        while capacity <= 1 << 16 {
            var buffer = [pid_t](repeating: 0, count: capacity)
            let n = buffer.withUnsafeMutableBytes { call($0.baseAddress!, Int32($0.count)) }
            if n < 0 { return [] }
            if Int(n) < capacity { return Array(buffer.prefix(Int(n))).filter { $0 > 0 } }
            capacity *= 4
        }
        return []
    }

    static func path(of pid: pid_t) -> String? {
        var buffer = [CChar](repeating: 0, count: 4096)
        let n = proc_pidpath(pid, &buffer, UInt32(buffer.count))
        return n > 0 ? String(cString: buffer) : nil
    }

    static func name(of pid: pid_t) -> String? {
        path(of: pid).map { ($0 as NSString).lastPathComponent }
    }

    static func info(of pid: pid_t) -> (ppid: pid_t, uid: uid_t)? {
        var info = proc_bsdinfo()
        let size = Int32(MemoryLayout<proc_bsdinfo>.size)
        guard proc_pidinfo(pid, PROC_PIDTBSDINFO, 0, &info, size) == size else { return nil }
        return (pid_t(info.pbi_ppid), info.pbi_uid)
    }

    /// The command line of a process we own, read with sysctl(KERN_PROCARGS2).
    static func arguments(of pid: pid_t) -> [String] {
        var mib: [Int32] = [CTL_KERN, KERN_PROCARGS2, pid]
        var size = 0
        guard sysctl(&mib, 3, nil, &size, nil, 0) == 0, size > MemoryLayout<Int32>.size else { return [] }
        var buffer = [UInt8](repeating: 0, count: size)
        guard sysctl(&mib, 3, &buffer, &size, nil, 0) == 0 else { return [] }
        let argc = buffer.withUnsafeBytes { Int($0.load(as: Int32.self)) }
        var i = MemoryLayout<Int32>.size
        while i < size && buffer[i] != 0 { i += 1 }   // the executable path
        while i < size && buffer[i] == 0 { i += 1 }   // padding
        var args: [String] = []
        while i < size && args.count < argc {
            let start = i
            while i < size && buffer[i] != 0 { i += 1 }
            args.append(String(decoding: buffer[start..<i], as: UTF8.self))
            i += 1
        }
        return args
    }
}
