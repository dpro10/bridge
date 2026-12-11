import AppKit

// Small view pieces used by the window.

/// A round status light.
final class DotView: NSView {
    var color: NSColor = .systemGray { didSet { needsDisplay = true } }

    override var intrinsicContentSize: NSSize { NSSize(width: 10, height: 10) }

    override func draw(_ dirtyRect: NSRect) {
        color.setFill()
        NSBezierPath(ovalIn: bounds.insetBy(dx: 0.5, dy: 0.5)).fill()
    }
}

/// A tinted box with a symbol, a sentence, and an optional button. Its height comes from its
/// content, so it never stretches to fill the window.
final class Banner: NSView {
    let label = NSTextField(wrappingLabelWithString: "")
    let button = NSButton(title: "", target: nil, action: nil)
    private let symbol = NSImageView()
    private let tint: NSColor

    init(symbolName: String, tint: NSColor, buttonTitle: String?) {
        self.tint = tint
        super.init(frame: .zero)
        translatesAutoresizingMaskIntoConstraints = false
        setContentHuggingPriority(.required, for: .vertical)
        setContentCompressionResistancePriority(.required, for: .vertical)

        symbol.image = NSImage(systemSymbolName: symbolName, accessibilityDescription: nil)
        symbol.contentTintColor = tint
        symbol.symbolConfiguration = NSImage.SymbolConfiguration(pointSize: 15, weight: .semibold)
        symbol.setContentHuggingPriority(.required, for: .horizontal)

        label.font = .systemFont(ofSize: 12.5)
        label.textColor = .labelColor
        label.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)

        let row = NSStackView(views: [symbol, label])
        row.orientation = .horizontal
        row.alignment = .centerY
        row.spacing = 10
        if let buttonTitle {
            button.title = buttonTitle
            button.bezelStyle = .rounded
            button.controlSize = .regular
            button.setContentHuggingPriority(.required, for: .horizontal)
            button.setContentCompressionResistancePriority(.required, for: .horizontal)
            row.addArrangedSubview(button)
        }
        row.translatesAutoresizingMaskIntoConstraints = false
        addSubview(row)
        NSLayoutConstraint.activate([
            row.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 12),
            row.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -12),
            row.topAnchor.constraint(equalTo: topAnchor, constant: 10),
            row.bottomAnchor.constraint(equalTo: bottomAnchor, constant: -10),
        ])
    }

    required init?(coder: NSCoder) { fatalError("not used") }

    override func draw(_ dirtyRect: NSRect) {
        // Drawn here (not with layer colors) so light and dark mode both look right.
        let shape = NSBezierPath(roundedRect: bounds.insetBy(dx: 0.5, dy: 0.5), xRadius: 8, yRadius: 8)
        tint.withAlphaComponent(0.10).setFill()
        shape.fill()
        tint.withAlphaComponent(0.35).setStroke()
        shape.lineWidth = 1
        shape.stroke()
    }
}

/// The text field for the invite code. Big, centered, monospaced.
final class CodeField: NSTextField {
    override init(frame frameRect: NSRect) {
        super.init(frame: frameRect)
        font = .monospacedSystemFont(ofSize: 26, weight: .medium)
        alignment = .center
        placeholderString = "ABCD-EFGH"
        bezelStyle = .roundedBezel
        isBezeled = true
        focusRingType = .default
        usesSingleLineMode = true
        cell?.wraps = false
        cell?.isScrollable = true
        setAccessibilityLabel("Invite code")
    }

    required init?(coder: NSCoder) { fatalError("not used") }
}

/// A flexible empty view for stack layouts.
final class Spacer: NSView {
    init(minHeight: CGFloat = 0) {
        super.init(frame: .zero)
        translatesAutoresizingMaskIntoConstraints = false
        setContentHuggingPriority(.init(1), for: .vertical)
        setContentCompressionResistancePriority(.init(1), for: .vertical)
        heightAnchor.constraint(greaterThanOrEqualToConstant: minHeight).isActive = true
    }

    required init?(coder: NSCoder) { fatalError("not used") }
}
