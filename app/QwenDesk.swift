// Qwen Desk: native macOS window around the local Qwen Desk server (Node, 127.0.0.1:8097).
import AppKit
import WebKit

let home = FileManager.default.homeDirectoryForCurrentUser.path
let port = Int(ProcessInfo.processInfo.environment["QWEN_DESK_PORT"] ?? "") ?? 8097
// where the repo lives: written into the bundle by build.sh (falls back to ~/Code/qwen-desk)
let repoDir: String = {
    if let p = Bundle.main.path(forResource: "repo-path", ofType: "txt"), let s = try? String(contentsOfFile: p, encoding: .utf8) {
        let t = s.trimmingCharacters(in: .whitespacesAndNewlines); if !t.isEmpty { return t }
    }
    return "\(home)/Code/qwen-desk"
}()
let serverScript = "\(repoDir)/server/index.mjs"
let tokenFile = "\(home)/.qwen-desk/token"
let logFile = "\(home)/.qwen-desk/server.out"

func serverUp() -> Bool {
    var ok = false
    let sem = DispatchSemaphore(value: 0)
    var req = URLRequest(url: URL(string: "http://127.0.0.1:\(port)/")!)
    req.timeoutInterval = 1
    URLSession.shared.dataTask(with: req) { _, resp, _ in
        ok = (resp as? HTTPURLResponse)?.statusCode == 200
        sem.signal()
    }.resume()
    _ = sem.wait(timeout: .now() + 2)
    return ok
}

final class DeskWebView: WKWebView {
    var dragRects: [NSRect] = []
    var noDragRects: [NSRect] = []
    override func mouseDown(with event: NSEvent) {
        let p = convert(event.locationInWindow, from: nil)
        let y = isFlipped ? p.y : bounds.height - p.y
        let pt = NSPoint(x: p.x, y: y)
        if dragRects.contains(where: { $0.contains(pt) }) && !noDragRects.contains(where: { $0.contains(pt) }) {
            if event.clickCount == 2 {
                let action = UserDefaults.standard.string(forKey: "AppleActionOnDoubleClick") ?? "Maximize"
                if action == "Minimize" { window?.miniaturize(nil) } else if action != "None" { window?.zoom(nil) }
                return
            }
            window?.performDrag(with: event)
            return
        }
        super.mouseDown(with: event)
    }
}

final class AppDelegate: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler, NSSharingServicePickerDelegate {
    var window: NSWindow!
    var web: DeskWebView!
    var server: Process?
    var backdrop: NSVisualEffectView!
    var pdfViews: [WKWebView] = []
    var lastIconURL = ""

    func applicationDidFinishLaunching(_ note: Notification) {
        buildMenu()
        let dark = NSApp.effectiveAppearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua
        let bg = dark ? NSColor(srgbRed: 0x26 / 255, green: 0x26 / 255, blue: 0x24 / 255, alpha: 1) : NSColor(srgbRed: 0xfa / 255, green: 0xf9 / 255, blue: 0xf5 / 255, alpha: 1)

        let cfg = WKWebViewConfiguration()
        cfg.userContentController.add(self, name: "qd")
        cfg.preferences.setValue(true, forKey: "developerExtrasEnabled")
        cfg.preferences.javaScriptCanOpenWindowsAutomatically = true
        cfg.mediaTypesRequiringUserActionForPlayback = []
        web = DeskWebView(frame: .zero, configuration: cfg)
        web.navigationDelegate = self
        web.uiDelegate = self
        web.setValue(false, forKey: "drawsBackground")
        web.allowsMagnification = true

        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1320, height: 860),
                          styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
                          backing: .buffered, defer: false)
        window.titlebarAppearsTransparent = true
        window.titleVisibility = .hidden
        window.title = "Qwen Desk"
        window.backgroundColor = bg
        window.minSize = NSSize(width: 860, height: 560)
        window.isReleasedWhenClosed = false
        // system vibrancy behind the page: glass looks let it show through (desktop blur); opaque looks cover it
        let root = NSView()
        backdrop = NSVisualEffectView()
        backdrop.material = .underWindowBackground
        backdrop.blendingMode = .behindWindow
        backdrop.state = .active
        backdrop.translatesAutoresizingMaskIntoConstraints = false
        web.translatesAutoresizingMaskIntoConstraints = false
        root.addSubview(backdrop)
        root.addSubview(web)
        for v in [backdrop!, web!] as [NSView] {
            NSLayoutConstraint.activate([v.leadingAnchor.constraint(equalTo: root.leadingAnchor), v.trailingAnchor.constraint(equalTo: root.trailingAnchor),
                                         v.topAnchor.constraint(equalTo: root.topAnchor), v.bottomAnchor.constraint(equalTo: root.bottomAnchor)])
        }
        window.contentView = root
        if let saved = UserDefaults.standard.string(forKey: "appIconURL") { setDockIcon(saved) }
        window.center()
        window.setFrameAutosaveName("QwenDeskMain")
        window.makeKeyAndOrderFront(nil) // macOS activates the app when the user opens it; no forced activation

        DispatchQueue.global().async {
            if !serverUp() { self.startServer() }
            var token = ""
            for _ in 0..<100 {
                if serverUp(), let t = try? String(contentsOfFile: tokenFile, encoding: .utf8) { token = t.trimmingCharacters(in: .whitespacesAndNewlines); break }
                Thread.sleep(forTimeInterval: 0.2)
            }
            DispatchQueue.main.async {
                if token.isEmpty {
                    self.web.loadHTMLString("<body style='font:15px -apple-system;padding:40px;color:#888;background:transparent'>Qwen Desk could not start its server. See ~/.qwen-desk/server.out</body>", baseURL: nil)
                } else {
                    self.web.load(URLRequest(url: URL(string: "http://127.0.0.1:\(port)/?k=\(token)")!))
                }
            }
        }
    }

    func startServer() {
        let p = Process()
        let node = ["/opt/homebrew/bin/node", "/usr/local/bin/node"].first { FileManager.default.isExecutableFile(atPath: $0) } ?? "/opt/homebrew/bin/node"
        p.executableURL = URL(fileURLWithPath: node)
        p.arguments = [serverScript]
        p.currentDirectoryURL = URL(fileURLWithPath: "\(home)/Code/qwen-desk")
        var env = ProcessInfo.processInfo.environment
        env["PATH"] = "\(home)/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
        p.environment = env
        FileManager.default.createFile(atPath: logFile, contents: nil)
        if let h = FileHandle(forWritingAtPath: logFile) { p.standardOutput = h; p.standardError = h }
        do { try p.run(); server = p } catch { NSLog("server start failed: \(error)") }
    }

    func applicationWillTerminate(_ note: Notification) {
        if let s = server, s.isRunning {
            s.terminate() // SIGTERM: the server closes chats and hands the model back to pi-delegate's idle rules
            let deadline = Date().addingTimeInterval(3)
            while s.isRunning && Date() < deadline { Thread.sleep(forTimeInterval: 0.05) }
        }
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        if !flag { window.makeKeyAndOrderFront(nil) }
        return true
    }

    // Messages from the page: drag regions, appearance (glass + dark), Dock icon, and calls that reply (share, pdf, dictate).
    func userContentController(_ c: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any] else { return }
        if let a = body["appearance"] as? [String: Any] { applyAppearance(dark: a["dark"] as? Bool ?? false, glass: a["glass"] as? Bool ?? false); return }
        if let icon = body["appIcon"] as? String { setDockIcon(icon); return }
        if let id = body["call"] as? Int, let type = body["type"] as? String { handleCall(id, type, body); return }
        func rects(_ k: String) -> [NSRect] {
            let z = Double(web.pageZoom)
            return ((body[k] as? [[String: Double]]) ?? []).map { NSRect(x: ($0["x"] ?? 0) * z, y: ($0["y"] ?? 0) * z, width: ($0["w"] ?? 0) * z, height: ($0["h"] ?? 0) * z) }
        }
        web.dragRects = rects("drag")
        web.noDragRects = rects("nodrag")
    }

    // Links: the app's own pages stay inside, everything else opens in the default browser.
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { return decisionHandler(.allow) }
        let local = url.host == "127.0.0.1" || url.host == "localhost" || url.scheme == "about" || url.scheme == "blob" || url.scheme == "data"
        if !local && action.targetFrame?.isMainFrame == true {
            NSWorkspace.shared.open(url)
            return decisionHandler(.cancel)
        }
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url { NSWorkspace.shared.open(url) }
        return nil
    }

    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.canChooseDirectories = parameters.allowsDirectories
        panel.canChooseFiles = true
        panel.beginSheetModal(for: window) { r in completionHandler(r == .OK ? panel.urls : nil) }
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let a = NSAlert(); a.messageText = message; a.beginSheetModal(for: window) { _ in completionHandler() }
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let a = NSAlert(); a.messageText = message; a.addButton(withTitle: "OK"); a.addButton(withTitle: "Cancel")
        a.beginSheetModal(for: window) { r in completionHandler(r == .alertFirstButtonReturn) }
    }

    // window.prompt() (rename an artifact, add a model price): WebKit returns null unless the app shows the panel
    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        let a = NSAlert(); a.messageText = prompt; a.addButton(withTitle: "OK"); a.addButton(withTitle: "Cancel")
        let field = NSTextField(frame: NSRect(x: 0, y: 0, width: 320, height: 24)); field.stringValue = defaultText ?? ""
        a.accessoryView = field
        a.window.initialFirstResponder = field
        a.beginSheetModal(for: window) { r in completionHandler(r == .alertFirstButtonReturn ? field.stringValue : nil) }
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { webView.reload() }

    func applyAppearance(dark: Bool, glass: Bool) {
        window.appearance = NSAppearance(named: dark ? .darkAqua : .aqua)
        backdrop.isHidden = !glass
        window.isOpaque = !glass
        window.backgroundColor = glass ? .clear : (dark ? NSColor(srgbRed: 0x26 / 255, green: 0x26 / 255, blue: 0x24 / 255, alpha: 1) : NSColor(srgbRed: 0xfa / 255, green: 0xf9 / 255, blue: 0xf5 / 255, alpha: 1))
        backdrop.material = .underWindowBackground
    }

    // The design set's app icon: shown in the Dock now, and set on the app bundle so Finder and the Dock keep it after quitting.
    func setDockIcon(_ url: String) {
        guard url != lastIconURL, let u = URL(string: url) else { return }
        lastIconURL = url
        URLSession.shared.dataTask(with: u) { data, _, _ in
            guard let data = data, let img = NSImage(data: data) else { return }
            DispatchQueue.main.async {
                NSApp.applicationIconImage = img
                UserDefaults.standard.set(url, forKey: "appIconURL")
                NSWorkspace.shared.setIcon(img, forFile: Bundle.main.bundlePath, options: [])
            }
        }.resume()
    }

    func reply(_ id: Int, _ value: [String: Any]) {
        let json = (try? JSONSerialization.data(withJSONObject: value)).flatMap { String(data: $0, encoding: .utf8) } ?? "{}"
        web.evaluateJavaScript("window.__qdReply && window.__qdReply(\(id), \(json))")
    }

    func handleCall(_ id: Int, _ type: String, _ body: [String: Any]) {
        switch type {
        case "share":
            let urls = ((body["paths"] as? [String]) ?? []).map { URL(fileURLWithPath: $0) }.filter { FileManager.default.fileExists(atPath: $0.path) }
            guard !urls.isEmpty else { return reply(id, ["ok": false]) }
            let picker = NSSharingServicePicker(items: urls)
            picker.delegate = self
            var rect = NSRect(x: web.bounds.width - 80, y: web.bounds.height - 50, width: 30, height: 30)
            if let r = body["rect"] as? [String: Double] {
                let z = Double(web.pageZoom)
                let top = (r["y"] ?? 0) * z, h = (r["h"] ?? 30) * z
                rect = NSRect(x: (r["x"] ?? 0) * z, y: web.isFlipped ? top : Double(web.bounds.height) - top - h, width: (r["w"] ?? 30) * z, height: h)
            }
            picker.show(relativeTo: rect, of: web, preferredEdge: .minY)
            reply(id, ["ok": true])
        case "pdf":
            guard let path = body["path"] as? String else { return reply(id, ["ok": false]) }
            let out = (path as NSString).deletingPathExtension + ".pdf"
            let v = WKWebView(frame: NSRect(x: 0, y: 0, width: 900, height: 1200))
            pdfViews.append(v)
            let nav = PDFNav { [weak self] in
                let cfg = WKPDFConfiguration()
                v.createPDF(configuration: cfg) { result in
                    if case .success(let data) = result { try? data.write(to: URL(fileURLWithPath: out)); self?.reply(id, ["path": out]) }
                    else { self?.reply(id, ["error": "PDF failed"]) }
                    self?.pdfViews.removeAll { $0 === v }
                }
            }
            v.navigationDelegate = nav
            objc_setAssociatedObject(v, "nav", nav, .OBJC_ASSOCIATION_RETAIN)
            v.loadFileURL(URL(fileURLWithPath: path), allowingReadAccessTo: URL(fileURLWithPath: home))
        case "dictate":
            NSApp.sendAction(Selector(("startDictation:")), to: nil, from: nil)
            reply(id, ["ok": true])
        default:
            reply(id, ["error": "unknown call"])
        }
    }

    @objc func openSettings() { web.evaluateJavaScript("window.__qd && window.__qd.settings()") }
    @objc func openSearch() { web.evaluateJavaScript("window.__qd && window.__qd.search()") }
    @objc func goArtifacts() { web.evaluateJavaScript("window.__qd && window.__qd.go('artifacts')") }
    @objc func goProjects() { web.evaluateJavaScript("window.__qd && window.__qd.go('projects')") }
    @objc func reloadPage() { web.reload() }
    @objc func zoomIn() { web.pageZoom = min(2, web.pageZoom + 0.1) }
    @objc func zoomOut() { web.pageZoom = max(0.6, web.pageZoom - 0.1) }
    @objc func zoomReset() { web.pageZoom = 1 }
    @objc func newChat() { web.evaluateJavaScript("window.__qd && window.__qd.newChat()") }
    @objc func toggleSidebar() { web.evaluateJavaScript("window.__qd && window.__qd.toggleSidebar()") }

    func buildMenu() {
        let main = NSMenu()
        func item(_ title: String, _ sel: Selector?, _ key: String = "", _ mods: NSEvent.ModifierFlags = [.command], target: AnyObject? = nil) -> NSMenuItem {
            let i = NSMenuItem(title: title, action: sel, keyEquivalent: key); i.keyEquivalentModifierMask = mods; if let t = target { i.target = t }; return i
        }
        let appItem = NSMenuItem(); let appMenu = NSMenu()
        appMenu.addItem(item("About Qwen Desk", #selector(NSApplication.orderFrontStandardAboutPanel(_:))))
        appMenu.addItem(.separator())
        appMenu.addItem(item("Settings…", #selector(openSettings), ",", target: self))
        appMenu.addItem(.separator())
        appMenu.addItem(item("Hide Qwen Desk", #selector(NSApplication.hide(_:)), "h"))
        appMenu.addItem(item("Hide Others", #selector(NSApplication.hideOtherApplications(_:)), "h", [.command, .option]))
        appMenu.addItem(.separator())
        appMenu.addItem(item("Quit Qwen Desk", #selector(NSApplication.terminate(_:)), "q"))
        appItem.submenu = appMenu; main.addItem(appItem)

        let fileItem = NSMenuItem(); let file = NSMenu(title: "File")
        file.addItem(item("New Chat", #selector(newChat), "n", target: self))
        file.addItem(item("Search…", #selector(openSearch), "k", target: self))
        file.addItem(item("Close Window", #selector(NSWindow.performClose(_:)), "w"))
        fileItem.submenu = file; main.addItem(fileItem)

        let editItem = NSMenuItem(); let edit = NSMenu(title: "Edit")
        edit.addItem(item("Undo", Selector(("undo:")), "z"))
        edit.addItem(item("Redo", Selector(("redo:")), "z", [.command, .shift]))
        edit.addItem(.separator())
        edit.addItem(item("Cut", #selector(NSText.cut(_:)), "x"))
        edit.addItem(item("Copy", #selector(NSText.copy(_:)), "c"))
        edit.addItem(item("Paste", #selector(NSText.paste(_:)), "v"))
        edit.addItem(item("Select All", #selector(NSText.selectAll(_:)), "a"))
        editItem.submenu = edit; main.addItem(editItem)

        let viewItem = NSMenuItem(); let view = NSMenu(title: "View")
        view.addItem(item("Toggle Sidebar", #selector(toggleSidebar), "\\", target: self))
        view.addItem(item("Artifacts", #selector(goArtifacts), "a", [.command, .shift], target: self))
        view.addItem(item("Projects", #selector(goProjects), "", target: self))
        view.addItem(item("Reload", #selector(reloadPage), "r", target: self))
        view.addItem(.separator())
        view.addItem(item("Zoom In", #selector(zoomIn), "+", target: self))
        view.addItem(item("Zoom Out", #selector(zoomOut), "-", target: self))
        view.addItem(item("Actual Size", #selector(zoomReset), "0", target: self))
        view.addItem(item("Enter Full Screen", #selector(NSWindow.toggleFullScreen(_:)), "f", [.command, .control]))
        viewItem.submenu = view; main.addItem(viewItem)

        let winItem = NSMenuItem(); let win = NSMenu(title: "Window")
        win.addItem(item("Minimize", #selector(NSWindow.performMiniaturize(_:)), "m"))
        win.addItem(item("Zoom", #selector(NSWindow.performZoom(_:))))
        winItem.submenu = win; main.addItem(winItem)
        NSApp.windowsMenu = win
        NSApp.mainMenu = main
    }
}

// waits for a page to finish loading (used to print exported chats to PDF)
final class PDFNav: NSObject, WKNavigationDelegate {
    let done: () -> Void
    init(_ done: @escaping () -> Void) { self.done = done }
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) { self.done() } }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
