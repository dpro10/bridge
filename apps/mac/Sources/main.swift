import AppKit

// Bridge for Mac: a window around the `bridge` helper, so nobody has to use Terminal.
//
// The same program also runs as the helper's guardian (see Guardian.swift). That mode never
// shows anything and ends as soon as the app or the helper ends.
let arguments = CommandLine.arguments
if arguments.count >= 3 && arguments[1] == Guardian.flag {
    Guardian.run(helperPath: arguments[2], arguments: Array(arguments.dropFirst(3)))
}

signal(SIGPIPE, SIG_IGN)
let app = NSApplication.shared
let appDelegate = AppDelegate()
app.delegate = appDelegate
app.setActivationPolicy(.regular)
app.run()
