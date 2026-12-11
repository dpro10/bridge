import AppKit

/// The one Bridge window. It shows the code form when this Mac has not joined, and the live
/// activity while Bridge is on. It also owns the helper: closing the window quits the app, and
/// quitting turns the helper off.
final class MainWindowController: NSWindowController, NSWindowDelegate, NSTextFieldDelegate {
    enum Phase: Equatable {
        case setup
        case joining(code: String)
        case starting
        case running
        case stopping
        case off(message: String)
    }

    private(set) var phase: Phase = .setup
    private var session: HelperSession?
    private var afterStop: (() -> Void)?
    private var recentLines: [String] = []
    private var ownerName: String?
    private var computerName: String?
    private var alwaysOn = false
    private var removed = false
    private var cannotReach = false
    private var screenProblem = false
    private var setupError: String?
    private var canGoBack = false
    private var napActivity: NSObjectProtocol?
    private var popupTimer: Timer?
    private var popupWaiting = false
    private var broughtForward = Set<pid_t>()
    private var resetRunning = false

    // Header
    private let iconView = NSImageView()
    private let dot = DotView()
    private let spinner = NSProgressIndicator()
    private let titleLabel = NSTextField(labelWithString: "")
    private let subtitleLabel = NSTextField(wrappingLabelWithString: "")
    private let detailLabel = NSTextField(wrappingLabelWithString: "")

    // Code form
    private let form = NSStackView()
    private let codeField = CodeField(frame: .zero)
    private let joinButton = NSButton(title: "Join", target: nil, action: nil)
    private let errorLabel = NSTextField(wrappingLabelWithString: "")
    private let formSpacerTop = Spacer(minHeight: 8)
    private let formSpacerBottom = Spacer(minHeight: 8)

    // Activity
    private let alwaysBanner = Banner(symbolName: "exclamationmark.triangle.fill", tint: .systemOrange, buttonTitle: nil)
    private let screenBanner = Banner(symbolName: "rectangle.dashed.badge.record", tint: .systemOrange, buttonTitle: "Open Settings")
    private let popupBanner = Banner(symbolName: "bell.badge.fill", tint: .systemBlue, buttonTitle: "Show popup")
    private let activityLabel = NSTextField(labelWithString: "Activity")
    private let logBox = NSBox()
    private var logView: NSTextView!
    private var logScroll: NSScrollView!
    private var logLineCount = 0

    // Bottom
    private let bottomBar = NSStackView()
    private let leftButton = NSButton(title: "", target: nil, action: nil)
    private let resetLabel = NSTextField(labelWithString: "")
    private let rightButton = NSButton(title: "", target: nil, action: nil)
    private let footerLabel = NSTextField(wrappingLabelWithString: "")

    init() {
        let window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 600, height: 560),
            styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered, defer: false)
        window.title = "Bridge"
        window.minSize = NSSize(width: 500, height: 460)
        window.isReleasedWhenClosed = false
        window.tabbingMode = .disallowed
        super.init(window: window)
        shouldCascadeWindows = false
        window.delegate = self
        buildViews()
        window.center()
        window.setFrameAutosaveName("BridgeMainWindow")
        render()
    }

    required init?(coder: NSCoder) { fatalError("not used") }

    // MARK: - Starting up

    /// Called once the app has launched. A code from a bridge:// link wins; otherwise a Mac that
    /// already joined starts right away (the person opened the app on purpose).
    func startUp(linkCode: String?) {
        HelperBinary.stopOrphans()
        if let linkCode {
            openJoinLink(linkCode)
        } else if configExists {
            turnOn()
        } else {
            show(.setup)
            focusCodeField()
        }
    }

    var isHelperRunning: Bool { session?.isRunning == true }

    private var configExists: Bool { FileManager.default.fileExists(atPath: HelperBinary.configPath) }

    private func readConfig() {
        guard let data = FileManager.default.contents(atPath: HelperBinary.configPath),
            let json = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
        else { return }
        if let owner = json["owner_name"] as? String, !owner.isEmpty { ownerName = owner }
        if let name = json["name"] as? String, !name.isEmpty { computerName = name }
        alwaysOn = (json["always"] as? Bool) == true
    }

    // MARK: - Actions

    /// A bridge://join/CODE link was opened.
    func openJoinLink(_ code: String) {
        window?.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        codeField.stringValue = Text.formatCode(code)
        switch phase {
        case .joining(let current) where current == code:
            return
        case .joining:
            stopHelper { [weak self] in self?.beginJoin(code) }
        case .starting, .running:
            confirmSwitch(to: code) { [weak self] in
                self?.stopHelper { self?.beginJoin(code) }
            }
        case .stopping:
            afterStop = { [weak self] in self?.beginJoin(code) }
        case .setup:
            if configExists {
                confirmSwitch(to: code, onCancel: { [weak self] in self?.turnOn() }) { [weak self] in self?.beginJoin(code) }
            } else {
                beginJoin(code)
            }
        case .off:
            beginJoin(code)
        }
    }

    private func confirmSwitch(to code: String, onCancel: (() -> Void)? = nil, onSwitch: @escaping () -> Void) {
        readConfig()
        let alert = NSAlert()
        alert.messageText = "Join with a new code?"
        let who = ownerName.map { "to \($0)" } ?? "already"
        alert.informativeText =
            "This Mac is connected \(who). If you join with code \(Text.formatCode(code)), it connects to the person who made that code instead."
        alert.addButton(withTitle: "Cancel")
        alert.addButton(withTitle: "Join")
        alert.alertStyle = .informational
        guard let window else { return }
        alert.beginSheetModal(for: window) { response in
            if response == .alertSecondButtonReturn { onSwitch() } else { onCancel?() }
        }
    }

    @objc private func joinClicked(_ sender: Any?) {
        if case .joining = phase { return }
        let raw = Text.codeCharacters(from: codeField.stringValue)
        guard raw.count == Text.codeLength else {
            setupError = "The code has 8 letters and numbers, like ABCD-EFGH."
            render()
            return
        }
        beginJoin(raw)
    }

    private func beginJoin(_ code: String) {
        resetRunState()
        canGoBack = configExists
        setupError = nil
        codeField.stringValue = Text.formatCode(code)
        clearLog()
        show(.joining(code: code))
        startHelper(["join", Text.formatCode(code)])
    }

    func turnOn() {
        resetRunState()
        readConfig()
        show(.starting)
        startHelper(["run"])
    }

    @objc private func leftClicked(_ sender: Any?) {
        switch phase {
        case .starting, .running:
            stopAlwaysAllow()
        case .off:
            canGoBack = configExists
            setupError = nil
            codeField.stringValue = ""
            show(.setup)
            focusCodeField()
        case .setup:
            // Back, to the Mac's earlier connection.
            show(.off(message: "Bridge is not running. Click Turn on to start it again."))
        default:
            break
        }
    }

    @objc private func rightClicked(_ sender: Any?) {
        switch phase {
        case .starting, .running:
            NSApp.terminate(nil)
        case .joining:
            stopHelper { [weak self] in
                guard let self else { return }
                self.show(.setup)
                self.focusCodeField()
            }
        case .off:
            turnOn()
        default:
            break
        }
    }

    private func stopAlwaysAllow() {
        guard !resetRunning else { return }
        resetRunning = true
        resetLabel.stringValue = "Turning Always allow off..."
        resetLabel.textColor = .secondaryLabelColor
        render()
        HelperCommand.run(["reset"]) { [weak self] code, output in
            guard let self else { return }
            self.resetRunning = false
            let lines = output.split(separator: "\n").map { Text.clean(String($0)) }.filter { !$0.trimmingCharacters(in: .whitespaces).isEmpty }
            for line in lines { self.appendLog(Text.forDisplay(line)) }
            if code == 0 && lines.contains(where: { $0.contains("Always allow is off") }) {
                self.alwaysOn = false
                self.resetLabel.stringValue = "Done. Every request will ask you again."
                self.resetLabel.textColor = .systemGreen
            } else {
                self.resetLabel.stringValue = lines.last ?? "That did not work. Try again."
                self.resetLabel.textColor = code == 0 ? .secondaryLabelColor : .systemRed
            }
            self.render()
        }
    }

    @objc private func openScreenSettings(_ sender: Any?) {
        if let url = URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture") {
            NSWorkspace.shared.open(url)
        }
    }

    @objc private func showPopup(_ sender: Any?) {
        for pid in currentPopups() {
            if let app = NSRunningApplication(processIdentifier: pid) { bringForward(app) }
        }
    }

    // MARK: - The helper

    private func startHelper(_ arguments: [String]) {
        guard let helper = HelperBinary.path else {
            show(.off(message: "Bridge is missing its helper program. Download Bridge again."))
            return
        }
        do {
            let s = try HelperSession(helper: helper, arguments: arguments)
            s.onLine = { [weak self] line in self?.helperPrinted(line) }
            s.onExit = { [weak self, weak s] code in self?.helperEnded(code, session: s) }
            session = s
            beginNapActivity()
            startPopupWatch()
        } catch {
            show(.off(message: "Bridge could not start: \(error)"))
        }
    }

    /// Turns the helper off, then runs `then`.
    func stopHelper(then: @escaping () -> Void) {
        guard let s = session, s.isRunning else {
            session = nil
            then()
            return
        }
        afterStop = then
        show(.stopping)
        s.stop()
    }

    /// The app is about to exit: no waiting.
    func killNow() {
        session?.killNow()
    }

    private func resetRunState() {
        removed = false
        cannotReach = false
        screenProblem = false
        recentLines = []
        resetLabel.stringValue = ""
    }

    private func helperPrinted(_ raw: String) {
        let line = Text.clean(raw)
        let plain = line.trimmingCharacters(in: .whitespaces)
        if !plain.isEmpty {
            recentLines.append(plain)
            if recentLines.count > 30 { recentLines.removeFirst(recentLines.count - 30) }
        }
        understand(plain)
        if !(plain.isEmpty && logLineCount == 0) { appendLog(Text.forDisplay(line)) }
        render()
    }

    /// Reads the helper's friendly log for the few things the window shows on its own.
    private func understand(_ line: String) {
        if line.contains("Bridge is on.") {
            readConfig()
            cannotReach = false
            if phase == .starting || isJoining { phase = .running }
        }
        if let m = Text.firstMatch("^Connected to (.+)'s AI as (.+)\\.$", in: line) {
            ownerName = m[1]
            computerName = m[2]
        }
        if let m = Text.firstMatch("joined (.+)'s Bridge as (.+)\\.$", in: line) {
            ownerName = m[1]
            computerName = m[2]
        }
        if line.contains("Always allow is on") { alwaysOn = true }
        if line.contains("Always allow is off") { alwaysOn = false }
        if line.contains("Screen recording is off") { screenProblem = true }
        if line.contains("Cannot reach Bridge right now") { cannotReach = true }
        if line.contains("Connected again.") { cannotReach = false }
        if line.contains("no longer connected to") || line.contains("removed this computer") { removed = true }
    }

    private var isJoining: Bool {
        if case .joining = phase { return true }
        return false
    }

    private func helperEnded(_ code: Int32, session s: HelperSession?) {
        guard let s, s === session else { return }
        session = nil
        endNapActivity()
        stopPopupWatch()
        if let next = afterStop {
            afterStop = nil
            next()
            return
        }
        switch phase {
        case .joining:
            setupError = lastProblem() ?? "Joining did not work. Check the code and try again."
            canGoBack = configExists
            show(.setup)
            focusCodeField()
        case .starting, .running, .stopping:
            if removed {
                setupError = "This Mac is no longer connected. Ask for a new code to join again."
                canGoBack = false
                codeField.stringValue = ""
                show(.setup)
                focusCodeField()
            } else if !configExists {
                canGoBack = false
                show(.setup)
                focusCodeField()
            } else if code == 0 {
                show(.off(message: "Bridge was turned off."))
            } else {
                show(.off(message: "Bridge stopped. " + (lastProblem() ?? "Click Turn on to start it again.")))
            }
        default:
            break
        }
    }

    /// The helper's last sentence that explains a problem, without its clock.
    private func lastProblem() -> String? {
        let neutral = ["Turning Bridge off...", "Bridge is off."]
        for line in recentLines.reversed() {
            var s = line
            if let m = Text.firstMatch("^\\d\\d:\\d\\d:\\d\\d\\s+(.*)$", in: s) { s = m[1] }
            if s.isEmpty || neutral.contains(s) || s.hasPrefix("Joining with code") { continue }
            return Text.forDisplay(s)
        }
        return nil
    }

    // MARK: - Popups

    // The helper asks with an AppleScript dialog. When one is open, the window says so, and the
    // dialog is brought in front of this window (macOS lets the active app hand over focus).

    private func startPopupWatch() {
        popupTimer?.invalidate()
        let timer = Timer(timeInterval: 0.4, repeats: true) { [weak self] _ in self?.checkPopups() }
        RunLoop.main.add(timer, forMode: .common)
        popupTimer = timer
    }

    private func stopPopupWatch() {
        popupTimer?.invalidate()
        popupTimer = nil
        broughtForward.removeAll()
        if popupWaiting {
            popupWaiting = false
            render()
        }
    }

    private func currentPopups() -> [pid_t] {
        guard let helper = session?.helperPid else { return [] }
        return Procs.children(of: helper).filter { pid in
            guard Procs.name(of: pid) == "osascript" else { return false }
            let args = Procs.arguments(of: pid)
            return args.contains { $0.contains("display dialog") } && args.contains { $0.contains("with title \"Bridge\"") }
        }
    }

    private func checkPopups() {
        let popups = currentPopups()
        let waiting = !popups.isEmpty
        if waiting != popupWaiting {
            popupWaiting = waiting
            render()
        }
        for pid in popups where !broughtForward.contains(pid) {
            // The dialog becomes an app once its window is up.
            guard let app = NSRunningApplication(processIdentifier: pid) else { continue }
            broughtForward.insert(pid)
            if NSApp.isActive {
                bringForward(app)
            } else if !app.isActive {
                NSApp.requestUserAttention(.informationalRequest)
            }
        }
        broughtForward.formIntersection(popups)
    }

    private func bringForward(_ app: NSRunningApplication) {
        if #available(macOS 14.0, *) {
            NSApp.yieldActivation(to: app)
            app.activate(from: NSRunningApplication.current, options: [])
        } else {
            app.activate(options: [.activateIgnoringOtherApps])
        }
    }

    // MARK: - Keeping macOS from pausing Bridge

    private func beginNapActivity() {
        guard napActivity == nil else { return }
        napActivity = ProcessInfo.processInfo.beginActivity(
            options: [.userInitiatedAllowingIdleSystemSleep], reason: "Bridge is on and answering requests")
    }

    private func endNapActivity() {
        if let napActivity { ProcessInfo.processInfo.endActivity(napActivity) }
        napActivity = nil
    }

    // MARK: - Window

    func windowWillClose(_ notification: Notification) {
        // Closing the window turns Bridge off. The app delegate quits when the last window closes.
    }

    func controlTextDidChange(_ obj: Notification) {
        guard (obj.object as? NSTextField) === codeField else { return }
        let raw = Text.codeCharacters(from: codeField.stringValue)
        let formatted = Text.formatCode(raw)
        if formatted != codeField.stringValue {
            codeField.stringValue = formatted
            codeField.currentEditor()?.selectedRange = NSRange(location: (formatted as NSString).length, length: 0)
        }
        if setupError != nil {
            setupError = nil
        }
        render()
    }

    private func focusCodeField() {
        DispatchQueue.main.async { [weak self] in
            guard let self, self.phase == .setup else { return }
            self.window?.makeFirstResponder(self.codeField)
        }
    }

    // MARK: - Drawing the state

    private func show(_ next: Phase) {
        phase = next
        render()
    }

    private func render() {
        let owner = ownerName ?? "the other person"
        var title = ""
        var subtitle = ""
        var detail = ""
        var dotColor: NSColor? = nil
        var busy = false
        var showForm = false
        var showActivity = true
        var left: String? = nil
        var right: String? = nil
        var footer = "Bridge runs only while this window is open. Closing it turns Bridge off."

        switch phase {
        case .setup:
            title = "Join with a code"
            subtitle = "Joining lets the other person's AI ask this computer for things, and you approve every request."
            showForm = true
            showActivity = false
            left = canGoBack ? "Back" : nil
        case .joining(let code):
            title = "Joining..."
            subtitle = "Connecting with code \(Text.formatCode(code)). This takes a few seconds."
            busy = true
            right = "Cancel"
        case .starting:
            title = "Starting Bridge..."
            subtitle = cannotReach
                ? "Cannot reach Bridge right now. Trying again every 10 seconds. Check the internet connection."
                : ownerName.map { "Connecting to \($0)." } ?? "Connecting."
            busy = true
            left = "Stop Always allow"
            right = "Turn off"
        case .running:
            title = "Bridge is on"
            subtitle = "Connected to \(owner). Their AI can ask this computer for things, and a popup asks you first every time."
            if alwaysOn { subtitle = "Connected to \(owner). Always allow is on, so their AI does not have to ask." }
            if cannotReach { subtitle = "Lost the connection to Bridge. Trying again..." }
            if let computerName { detail = "This Mac shows up as \(computerName)." }
            dotColor = cannotReach ? .systemOrange : .systemGreen
            left = "Stop Always allow"
            right = "Turn off"
            footer = "Leave this window open while you use Bridge. Closing it turns Bridge off."
        case .stopping:
            title = "Turning Bridge off..."
            subtitle = "One moment."
            busy = true
        case .off(let message):
            title = "Bridge is off"
            subtitle = message
            dotColor = .systemGray
            left = "Join with a new code"
            right = configExists ? "Turn on" : nil
        }

        titleLabel.stringValue = title
        subtitleLabel.stringValue = subtitle
        detailLabel.stringValue = detail
        detailLabel.isHidden = detail.isEmpty
        dot.isHidden = dotColor == nil || busy
        if let dotColor { dot.color = dotColor }
        spinner.isHidden = !busy
        if busy { spinner.startAnimation(nil) } else { spinner.stopAnimation(nil) }

        form.isHidden = !showForm
        formSpacerTop.isHidden = !showForm
        formSpacerBottom.isHidden = !showForm
        let raw = Text.codeCharacters(from: codeField.stringValue)
        joinButton.isEnabled = raw.count == Text.codeLength
        errorLabel.stringValue = setupError ?? ""
        errorLabel.isHidden = setupError == nil

        let live = phase == .running || phase == .starting
        alwaysBanner.label.stringValue = "Always allow is on. \(ownerName ?? "The other person")'s AI can do things on this Mac without asking. Click Stop Always allow to turn it off."
        alwaysBanner.isHidden = !(showActivity && live && alwaysOn)
        let place: String
        if #available(macOS 15.0, *) { place = "Screen & System Audio Recording" } else { place = "Screen Recording" }
        screenBanner.label.stringValue = "A screenshot did not work because Bridge is not allowed to see the screen. In System Settings, turn on Bridge under \(place). If it still does not work, quit Bridge and open it again."
        screenBanner.isHidden = !(showActivity && screenProblem)
        popupBanner.label.stringValue = "A request is waiting for your answer in a popup."
        popupBanner.isHidden = !(showActivity && live && popupWaiting)
        activityLabel.isHidden = !showActivity
        logBox.isHidden = !showActivity

        leftButton.isHidden = left == nil
        leftButton.title = left ?? ""
        leftButton.isEnabled = !(left == "Stop Always allow" && resetRunning)
        resetLabel.isHidden = !live || resetLabel.stringValue.isEmpty
        rightButton.isHidden = right == nil
        rightButton.title = right ?? ""
        rightButton.keyEquivalent = phase == .running || phase == .starting ? "" : (right == "Turn on" ? "\r" : "")
        bottomBar.isHidden = left == nil && right == nil
        footerLabel.stringValue = footer
    }

    // MARK: - The log

    private func appendLog(_ line: String) {
        guard let storage = logView.textStorage else { return }
        let atBottom = logIsScrolledToBottom()
        let attrs: [NSAttributedString.Key: Any] = [
            .font: NSFont.monospacedSystemFont(ofSize: 11.5, weight: .regular),
            .foregroundColor: logColor(for: line),
        ]
        let text = (storage.length > 0 ? "\n" : "") + line
        storage.append(NSAttributedString(string: text, attributes: attrs))
        logLineCount += 1
        if logLineCount > 4000 { trimLog(keeping: 3000) }
        if atBottom { logView.scrollToEndOfDocument(nil) }
    }

    private func logColor(for line: String) -> NSColor {
        let l = line
        if l.contains("Failed:") || l.contains("Something went wrong") || l.contains("Could not") || l.contains("stopped because")
            || l.contains("no longer connected") || l.contains("removed this computer")
        {
            return .systemRed
        }
        if l.contains("Denied:") || l.contains("No answer in 2 minutes") || l.contains("Always allow is on") || l.contains("Cannot reach")
            || l.contains("Lost the connection")
        {
            return .systemOrange
        }
        if l.contains("Done:") || l.contains("Allowed once:") || l.contains("Always allowed:") || l.contains("Allowed automatically:")
            || l.contains("Bridge is on.") || l.contains("joined") || l.contains("Connected again.") || l.contains("Always allow is off")
        {
            return .systemGreen
        }
        if l.trimmingCharacters(in: .whitespaces).hasPrefix("Why:") { return .secondaryLabelColor }
        return .labelColor
    }

    private func trimLog(keeping keep: Int) {
        guard let storage = logView.textStorage else { return }
        let s = storage.string as NSString
        var cut = 0
        var lines = 0
        let drop = logLineCount - keep
        while lines < drop {
            let r = s.range(of: "\n", options: [], range: NSRange(location: cut, length: s.length - cut))
            if r.location == NSNotFound { break }
            cut = r.location + 1
            lines += 1
        }
        storage.deleteCharacters(in: NSRange(location: 0, length: cut))
        logLineCount -= lines
    }

    private func clearLog() {
        logView.textStorage?.setAttributedString(NSAttributedString(string: ""))
        logLineCount = 0
    }

    private func logIsScrolledToBottom() -> Bool {
        let visible = logScroll.contentView.documentVisibleRect
        return visible.maxY >= logView.bounds.height - 24
    }

    // MARK: - Building the views

    private func buildViews() {
        guard let content = window?.contentView else { return }

        iconView.image = NSApp.applicationIconImage
        iconView.imageScaling = .scaleProportionallyUpOrDown
        iconView.translatesAutoresizingMaskIntoConstraints = false
        iconView.widthAnchor.constraint(equalToConstant: 56).isActive = true
        iconView.heightAnchor.constraint(equalToConstant: 56).isActive = true

        titleLabel.font = .systemFont(ofSize: 22, weight: .semibold)
        titleLabel.textColor = .labelColor
        subtitleLabel.font = .systemFont(ofSize: 13)
        subtitleLabel.textColor = .secondaryLabelColor
        subtitleLabel.isSelectable = false
        detailLabel.font = .systemFont(ofSize: 12)
        detailLabel.textColor = .tertiaryLabelColor
        detailLabel.isSelectable = false

        spinner.style = .spinning
        spinner.controlSize = .small
        spinner.isDisplayedWhenStopped = false
        dot.translatesAutoresizingMaskIntoConstraints = false
        dot.widthAnchor.constraint(equalToConstant: 10).isActive = true
        dot.heightAnchor.constraint(equalToConstant: 10).isActive = true

        let titleRow = NSStackView(views: [dot, spinner, titleLabel])
        titleRow.orientation = .horizontal
        titleRow.alignment = .centerY
        titleRow.spacing = 8

        let headerText = NSStackView(views: [titleRow, subtitleLabel, detailLabel])
        headerText.orientation = .vertical
        headerText.alignment = .leading
        headerText.spacing = 4
        subtitleLabel.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)

        let header = NSStackView(views: [iconView, headerText])
        header.orientation = .horizontal
        header.alignment = .centerY
        header.spacing = 14

        // Code form
        codeField.delegate = self
        codeField.target = self
        codeField.action = #selector(joinClicked(_:))
        codeField.translatesAutoresizingMaskIntoConstraints = false
        codeField.widthAnchor.constraint(equalToConstant: 280).isActive = true
        codeField.heightAnchor.constraint(greaterThanOrEqualToConstant: 44).isActive = true

        joinButton.target = self
        joinButton.action = #selector(joinClicked(_:))
        joinButton.bezelStyle = .rounded
        joinButton.controlSize = .large
        joinButton.keyEquivalent = "\r"
        joinButton.translatesAutoresizingMaskIntoConstraints = false
        joinButton.widthAnchor.constraint(greaterThanOrEqualToConstant: 140).isActive = true

        errorLabel.font = .systemFont(ofSize: 12.5)
        errorLabel.textColor = .systemRed
        errorLabel.alignment = .center
        errorLabel.isSelectable = false
        errorLabel.preferredMaxLayoutWidth = 420

        let codeHint = NSTextField(labelWithString: "Enter the code you were sent")
        codeHint.font = .systemFont(ofSize: 12)
        codeHint.textColor = .secondaryLabelColor

        form.orientation = .vertical
        form.alignment = .centerX
        form.spacing = 12
        for v in [codeHint, codeField, joinButton, errorLabel] { form.addArrangedSubview(v) }
        form.setCustomSpacing(6, after: codeHint)
        form.setCustomSpacing(16, after: codeField)

        // Activity
        screenBanner.button.target = self
        screenBanner.button.action = #selector(openScreenSettings(_:))
        popupBanner.button.target = self
        popupBanner.button.action = #selector(showPopup(_:))

        activityLabel.font = .systemFont(ofSize: 11, weight: .semibold)
        activityLabel.textColor = .secondaryLabelColor

        logScroll = NSTextView.scrollableTextView()
        logScroll.borderType = .noBorder
        logScroll.drawsBackground = false
        logScroll.hasVerticalScroller = true
        logScroll.autohidesScrollers = true
        logView = logScroll.documentView as? NSTextView
        logView.isEditable = false
        logView.isSelectable = true
        logView.isRichText = false
        logView.drawsBackground = false
        logView.textContainerInset = NSSize(width: 6, height: 8)
        logView.font = .monospacedSystemFont(ofSize: 11.5, weight: .regular)
        logView.setAccessibilityLabel("Activity")

        logBox.boxType = .custom
        logBox.cornerRadius = 8
        logBox.borderWidth = 1
        logBox.borderColor = .separatorColor
        logBox.fillColor = .textBackgroundColor
        logBox.titlePosition = .noTitle
        logBox.contentViewMargins = .zero
        logBox.contentView = logScroll
        logBox.translatesAutoresizingMaskIntoConstraints = false
        logBox.heightAnchor.constraint(greaterThanOrEqualToConstant: 140).isActive = true
        logBox.setContentHuggingPriority(.init(1), for: .vertical)
        logBox.setContentCompressionResistancePriority(.init(1), for: .vertical)
        for v in [header, bottomBar] as [NSView] {
            v.setContentHuggingPriority(.required, for: .vertical)
        }

        // Bottom bar
        leftButton.target = self
        leftButton.action = #selector(leftClicked(_:))
        leftButton.bezelStyle = .rounded
        rightButton.target = self
        rightButton.action = #selector(rightClicked(_:))
        rightButton.bezelStyle = .rounded
        resetLabel.font = .systemFont(ofSize: 12)
        resetLabel.lineBreakMode = .byTruncatingTail
        resetLabel.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        let gap = NSView()
        gap.setContentHuggingPriority(.init(1), for: .horizontal)
        bottomBar.orientation = .horizontal
        bottomBar.alignment = .centerY
        bottomBar.spacing = 10
        for v in [leftButton, resetLabel, gap, rightButton] { bottomBar.addArrangedSubview(v) }

        footerLabel.font = .systemFont(ofSize: 11.5)
        footerLabel.textColor = .tertiaryLabelColor
        footerLabel.isSelectable = false

        let main = NSStackView()
        main.orientation = .vertical
        main.alignment = .leading
        main.distribution = .fill
        main.spacing = 12
        main.edgeInsets = NSEdgeInsets(top: 22, left: 24, bottom: 18, right: 24)
        main.translatesAutoresizingMaskIntoConstraints = false
        for v in [header, formSpacerTop, form, formSpacerBottom, alwaysBanner, screenBanner, popupBanner, activityLabel, logBox, bottomBar, footerLabel] {
            main.addArrangedSubview(v)
        }
        main.setCustomSpacing(20, after: header)
        main.setCustomSpacing(4, after: activityLabel)
        main.setCustomSpacing(8, after: bottomBar)
        content.addSubview(main)

        NSLayoutConstraint.activate([
            main.leadingAnchor.constraint(equalTo: content.leadingAnchor),
            main.trailingAnchor.constraint(equalTo: content.trailingAnchor),
            main.topAnchor.constraint(equalTo: content.topAnchor),
            main.bottomAnchor.constraint(equalTo: content.bottomAnchor),
        ])
        // Full-width rows.
        for v in [header, form, alwaysBanner, screenBanner, popupBanner, logBox, bottomBar, footerLabel] as [NSView] {
            v.translatesAutoresizingMaskIntoConstraints = false
            v.leadingAnchor.constraint(equalTo: main.leadingAnchor, constant: 24).isActive = true
            v.trailingAnchor.constraint(equalTo: main.trailingAnchor, constant: -24).isActive = true
        }
        for v in [formSpacerTop, formSpacerBottom] {
            v.widthAnchor.constraint(equalToConstant: 10).isActive = true
        }
        formSpacerTop.heightAnchor.constraint(equalTo: formSpacerBottom.heightAnchor, multiplier: 0.6).isActive = true
    }
}
