import AppKit

// The web page can suggest a time. Only this native confirmation changes the schedule.
struct DailyTime: Equatable {
    let hour: Int
    let minute: Int
    var text: String { String(format: "%02d:%02d", hour, minute) }

    init?(_ text: String) {
        let parts = text.split(separator: ":")
        guard parts.count == 2, let h = Int(parts[0]), let m = Int(parts[1]),
              (0..<24).contains(h), (0..<60).contains(m) else { return nil }
        hour = h
        minute = m
        guard self.text == text else { return nil }
    }

    init?(url: URL) {
        guard url.scheme == "lifeatlas-journal", url.host == "daily",
              let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems,
              items.count == 1, items[0].name == "time", let time = items[0].value else { return nil }
        self.init(time)
    }
}

struct Scheduler {
    let label = "uk.lifeatlas.daily-journal"
    let domain = "gui/\(getuid())"
    let home = FileManager.default.homeDirectoryForCurrentUser
    var app: URL { home.appendingPathComponent("Applications/Life Atlas.app") }
    var file: URL { home.appendingPathComponent("Library/LaunchAgents/\(label).plist") }

    func configuration(_ time: DailyTime) throws -> Data {
        let settings: [String: Any] = [
            "Label": label,
            "ProgramArguments": ["/usr/bin/open", app.path],
            "StartCalendarInterval": ["Hour": time.hour, "Minute": time.minute]
        ]
        return try PropertyListSerialization.data(fromPropertyList: settings, format: .xml, options: 0)
    }

    func current() throws -> DailyTime? {
        guard FileManager.default.fileExists(atPath: file.path) else { return nil }
        let data = try Data(contentsOf: file)
        guard let plist = try PropertyListSerialization.propertyList(from: data, format: nil) as? [String: Any],
              plist["Label"] as? String == label,
              let schedule = plist["StartCalendarInterval"] as? [String:Int],
              let h = schedule["Hour"], let m = schedule["Minute"],
              let time = DailyTime(String(format: "%02d:%02d", h, m)) else { throw CocoaError(.fileReadCorruptFile) }
        return time
    }

    func launchctl(_ command: String, _ target: String) throws -> Bool {
        let process = Process()
        process.executableURL = URL(fileURLWithPath: "/bin/launchctl")
        process.arguments = command == "bootstrap" ? [command, domain, target] : [command, target]
        process.standardOutput = FileHandle.nullDevice
        process.standardError = FileHandle.nullDevice
        try process.run()
        process.waitUntilExit()
        return process.terminationStatus == 0
    }

    func install(_ time: DailyTime?) throws {
        if time != nil && !FileManager.default.fileExists(atPath: app.path) { throw CocoaError(.fileNoSuchFile) }
        let previous = try current()
        let target = domain + "/" + label
        let loaded = try launchctl("print", target)
        if loaded {
            guard previous != nil, try launchctl("bootout", target) else { throw CocoaError(.fileWriteNoPermission) }
        }
        do {
            if let time {
                try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
                try configuration(time).write(to: file, options: .atomic)
                guard try launchctl("bootstrap", file.path), try launchctl("print", target) else {
                    throw CocoaError(.fileWriteUnknown)
                }
            } else if previous != nil {
                try FileManager.default.removeItem(at: file)
            }
        } catch {
            if let previous {
                try configuration(previous).write(to: file, options: .atomic)
                if loaded { _ = try launchctl("bootstrap", file.path) }
            } else if FileManager.default.fileExists(atPath: file.path) {
                try FileManager.default.removeItem(at: file)
            }
            throw error
        }
    }
}

final class Delegate: NSObject, NSApplicationDelegate {
    let scheduler = Scheduler()
    var presented = false

    func application(_ application: NSApplication, open urls: [URL]) {
        guard let url = urls.first, let time = DailyTime(url: url) else { application.terminate(nil); return }
        present(time)
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        if !presented { present(nil) }
    }

    func present(_ requested: DailyTime?) {
        guard !presented else { return }
        presented = true
        defer { NSApp.terminate(nil) }
        NSApp.activate(ignoringOtherApps: true)
        do {
            let current = try scheduler.current()
            let time = requested ?? current ?? DailyTime("21:00")!
            let alert = NSAlert()
            alert.messageText = "Open Life Atlas every day at \(time.text)?"
            let status = current.map { "Saved time on this Mac: \($0.text)." } ?? "Daily opening is off."
            alert.informativeText = status + " This opens the installed app while you’re signed in. If your Mac is asleep, it opens when you wake it."
            alert.addButton(withTitle: "Set daily opening")
            alert.addButton(withTitle: "Cancel")
            if current != nil { alert.addButton(withTitle: "Turn off") }
            let answer = alert.runModal()
            guard answer == .alertFirstButtonReturn || answer == .alertThirdButtonReturn else { return }
            let selected = answer == .alertFirstButtonReturn ? time : nil
            try scheduler.install(selected)
            let result = NSAlert()
            result.messageText = selected.map { "Life Atlas will open daily at \($0.text)." } ?? "Daily opening is off."
            result.runModal()
        } catch {
            NSAlert(error: error).runModal()
        }
    }
}

let scheduler = Scheduler()
let args = CommandLine.arguments
if args.count == 3 && args[1] == "--set", let time = DailyTime(args[2]) {
    try scheduler.install(time)
    print("Daily opening saved:", try scheduler.current()!.text)
} else if args == [args[0], "--off"] {
    try scheduler.install(nil)
} else if args.count == 2 && args[1] == "--test" {
    for value in ["00:00", "09:15", "21:00", "23:59"] {
        let time = DailyTime(url: URL(string: "lifeatlas-journal://daily?time=" + value.replacingOccurrences(of: ":", with: "%3A"))!)!
        precondition(time.text == value)
        let data = try scheduler.configuration(time)
        let plist = try PropertyListSerialization.propertyList(from: data, format: nil) as! [String: Any]
        precondition(plist["StartCalendarInterval"] as? [String:Int] == ["Hour":time.hour, "Minute":time.minute])
        precondition(plist["ProgramArguments"] as? [String] == ["/usr/bin/open",scheduler.app.path])
    }
    for invalid in ["25:00", "12:60", "1:30", "12:00&app=other"] {
        precondition(DailyTime(url: URL(string: "lifeatlas-journal://daily?time=" + invalid)!) == nil)
    }
    print("PASS: daily time validation, schedule and fixed Mac app target")
} else {
    let delegate = Delegate()
    NSApplication.shared.delegate = delegate
    NSApplication.shared.run()
}
