//
//  BrowserManager.swift
//  Launey
//

import AppKit

@MainActor
final class BrowserManager: NSObject, NSApplicationDelegate {
    private static let localURL = URL(string: "http://localhost:4242")!
    private static let brandedURL = URL(string: "http://launey.local:4242")!
    private static let brandedAddressEnabledKey = "launey.brandedAddressEnabled"
    private static let brandedAddressPromptShownKey = "launey.brandedAddressPromptShown"

    static var applicationURL: URL {
        UserDefaults.standard.bool(forKey: brandedAddressEnabledKey) ? brandedURL : localURL
    }

    static var isBrandedAddressEnabled: Bool {
        UserDefaults.standard.bool(forKey: brandedAddressEnabledKey)
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        Task {
            await Self.offerBrandedAddressIfNeeded()
            await Self.openLauneyWhenReady()
        }
    }

    func application(_ application: NSApplication, open urls: [URL]) {
        guard urls.contains(where: { url in
            url.scheme?.lowercased() == "launey" && url.host?.lowercased() == "check-for-updates"
        }) else {
            return
        }

        UpdateManager.shared.checkForUpdates()
    }

    static func offerBrandedAddressIfNeeded() async {
        guard !UserDefaults.standard.bool(forKey: brandedAddressPromptShownKey) else { return }

        let alert = NSAlert()
        alert.messageText = "Разрешить Launey использовать адрес launey.local?"
        alert.informativeText = "Чтобы в браузере вместо localhost отображался адрес launey.local, потребуется разрешение администратора Mac. После подтверждения Launey автоматически настроит локальный адрес.\n\nЭто действие можно выполнить позже через меню Launey в строке меню."
        alert.alertStyle = .informational
        alert.addButton(withTitle: "Разрешить")
        alert.addButton(withTitle: "Позже")

        UserDefaults.standard.set(true, forKey: brandedAddressPromptShownKey)
        guard alert.runModal() == .alertFirstButtonReturn else { return }
        _ = configureBrandedAddress(interactive: false)
    }

    @discardableResult
    static func configureBrandedAddress(interactive: Bool) -> Bool {
        let script = "do shell script \"grep -q '^[[:space:]]*127\\\\.0\\\\.0\\\\.1[[:space:]][[:space:]]*launey\\\\.local' /etc/hosts || echo '127.0.0.1 launey.local' >> /etc/hosts\" with administrator privileges"
        var error: NSDictionary?
        let result = NSAppleScript(source: script)?.executeAndReturnError(&error)
        let succeeded = result != nil && error == nil

        if succeeded {
            UserDefaults.standard.set(true, forKey: brandedAddressEnabledKey)
            if interactive {
                showAddressNotice(title: "Адрес настроен", message: "Launey будет открываться по адресу launey.local.")
            }
        } else if interactive {
            showAddressNotice(title: "Адрес не изменён", message: "Launey продолжит работать через localhost. Настройку можно повторить позже.")
        }
        return succeeded
    }

    static func restoreLocalhostAddress() {
        UserDefaults.standard.set(false, forKey: brandedAddressEnabledKey)
        showAddressNotice(title: "Адрес восстановлен", message: "Launey снова будет открываться через localhost.")
    }

    private static func showAddressNotice(title: String, message: String) {
        let alert = NSAlert()
        alert.messageText = title
        alert.informativeText = message
        alert.alertStyle = .informational
        alert.addButton(withTitle: "ОК")
        alert.runModal()
    }

    static func openLauneyWhenReady() async {
        guard await ServerManager.shared.ensureServerIsRunning() else {
            print("[Launey] Browser was not opened because the server is unavailable")
            return
        }

        NSWorkspace.shared.open(Self.applicationURL)
    }

}
