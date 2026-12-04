//
//  MenuBarView.swift
//  Launey
//

import SwiftUI
import AppKit

struct MenuBarView: View {
    @ObservedObject private var serverManager = ServerManager.shared
    @State private var isBrandedAddressEnabled = BrowserManager.isBrandedAddressEnabled

    private var appVersion: String {
        Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "Unknown"
    }

    var body: some View {
        Text("Launey")
        Text("Version \(appVersion)")
        Text("Статус: \(serverManager.status.localizedTitle)")

        Divider()

        Button("Открыть Launey") {
            Task {
                await BrowserManager.openLauneyWhenReady()
            }
        }

        Button(isBrandedAddressEnabled ? "Вернуть localhost" : "Настроить адрес launey.local…") {
            if isBrandedAddressEnabled {
                BrowserManager.restoreLocalhostAddress()
                isBrandedAddressEnabled = false
            } else {
                isBrandedAddressEnabled = BrowserManager.configureBrandedAddress(interactive: true)
            }
        }

        Button("Проверить обновления") {
            UpdateManager.shared.checkForUpdates()
        }

        Divider()

        Button("Выход") {
            NSApplication.shared.terminate(nil)
        }
    }
}
