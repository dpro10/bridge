import AppKit

final class AppDelegate: NSObject, NSApplicationDelegate {
    private var controller: MainWindowController?
    private var started = false
    private var linkCode: String?
    private var quitting = false
    private var replied = false
    private var signalSources: [DispatchSourceSignal] = []

    func applicationWillFinishLaunching(_ notification: Notification) {
        NSApp.mainMenu = makeMenu()
        NSAppleEventManager.shared().setEventHandler(
            self, andSelector: #selector(handleGetURL(_:withReply:)),
            forEventClass: AEEventClass(kInternetEventClass), andEventID: AEEventID(kAEGetURL))
        watchSignals()
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        // One Bridge at a time. A second copy hands over to the first and quits.
        if let id = Bundle.main.bundleIdentifier,
            let other = NSRunningApplication.runningApplications(withBundleIdentifier: id).first(where: { $0 != .current })
        {
            other.activate(options: [])
            NSApp.terminate(nil)
            return
        }

        let controller = MainWindowController()
        self.controller = controller
        controller.showWindow(nil)
        controller.window?.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)

        let plainLaunch = (notification.userInfo?[NSApplication.launchIsDefaultUserInfoKey] as? Bool) ?? true
        if linkCode == nil && !plainLaunch {
            // Opened by a link whose event has not arrived yet. Give it a moment.
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { [weak self] in self?.startUp() }
        } else {
            startUp()
        }
    }

    private func startUp() {
        guard !started, let controller else { return }
        started = true
        let code = linkCode
        linkCode = nil
        controller.startUp(linkCode: code)
    }

    @objc private func handleGetURL(_ event: NSAppleEventDescriptor, withReply reply: NSAppleEventDescriptor) {
        guard let text = event.paramDescriptor(forKeyword: keyDirectObject)?.stringValue,
            let url = URL(string: text.trimmingCharacters(in: .whitespacesAndNewlines))
        else { return }
        guard let code = Text.code(fromLink: url) else {
            let alert = NSAlert()
            alert.messageText = "That link has no code"
            alert.informativeText = "A Bridge link looks like bridge://join/ABCD-EFGH. Ask for a new link or type the code."
            alert.runModal()
            return
        }
        if started, let controller {
            controller.openJoinLink(code)
        } else {
            linkCode = code
        }
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        guard let controller, controller.isHelperRunning else { return .terminateNow }
        if quitting { return .terminateLater }
        quitting = true
        controller.stopHelper { [weak self] in self?.finishQuit() }
        // If the helper does not stop in time, it is killed and the app quits anyway.
        DispatchQueue.main.asyncAfter(deadline: .now() + Guardian.grace + 4) { [weak self] in
            self?.controller?.killNow()
            self?.finishQuit()
        }
        return .terminateLater
    }

    private func finishQuit() {
        guard !replied else { return }
        replied = true
        NSApp.reply(toApplicationShouldTerminate: true)
    }

    func applicationWillTerminate(_ notification: Notification) {
        if controller?.isHelperRunning == true { controller?.killNow() }
    }

    func applicationSupportsSecureRestorableState(_ app: NSApplication) -> Bool { true }

    // SIGTERM, SIGINT or SIGHUP (for example from Activity Monitor's Quit) quit the normal way,
    // so the helper is turned off first. A second signal while quitting ends at once.
    private func watchSignals() {
        for sig in [SIGTERM, SIGINT, SIGHUP] {
            signal(sig, SIG_IGN)
            let source = DispatchSource.makeSignalSource(signal: sig, queue: .main)
            source.setEventHandler { [weak self] in
                guard let self else { return }
                if self.quitting {
                    self.controller?.killNow()
                    exit(0)
                }
                NSApp.terminate(nil)
            }
            source.resume()
            signalSources.append(source)
        }
    }

    // MARK: - Menu

    private func makeMenu() -> NSMenu {
        let main = NSMenu()

        let appItem = NSMenuItem()
        let appMenu = NSMenu(title: "Bridge")
        appMenu.addItem(withTitle: "About Bridge", action: #selector(showAbout(_:)), keyEquivalent: "")
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "Quit Bridge", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appItem.submenu = appMenu
        main.addItem(appItem)

        let editItem = NSMenuItem()
        let editMenu = NSMenu(title: "Edit")
        editMenu.addItem(withTitle: "Undo", action: Selector(("undo:")), keyEquivalent: "z")
        let redo = editMenu.addItem(withTitle: "Redo", action: Selector(("redo:")), keyEquivalent: "z")
        redo.keyEquivalentModifierMask = [.command, .shift]
        editMenu.addItem(.separator())
        editMenu.addItem(withTitle: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        editMenu.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        editMenu.addItem(withTitle: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        editMenu.addItem(withTitle: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        editItem.submenu = editMenu
        main.addItem(editItem)

        let windowItem = NSMenuItem()
        let windowMenu = NSMenu(title: "Window")
        windowMenu.addItem(withTitle: "Minimize", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        windowMenu.addItem(withTitle: "Close", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        windowItem.submenu = windowMenu
        main.addItem(windowItem)
        NSApp.windowsMenu = windowMenu

        return main
    }

    @objc private func showAbout(_ sender: Any?) {
        let credits = NSAttributedString(
            string: "Lets another person's AI ask this computer for things. You approve every request.",
            attributes: [.font: NSFont.systemFont(ofSize: 11), .foregroundColor: NSColor.secondaryLabelColor])
        NSApp.orderFrontStandardAboutPanel(options: [.credits: credits])
        NSApp.activate(ignoringOtherApps: true)
    }
}
