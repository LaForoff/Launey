import Foundation

// Owns settings.json persistence; a separately supplied root allows isolated tests.
final class AppSettingsStore {
    private let resolveApplicationSupportDirectory: () throws -> URL

    init(resolveApplicationSupportDirectory: @escaping () throws -> URL) {
        self.resolveApplicationSupportDirectory = resolveApplicationSupportDirectory
    }

    func load() throws -> AppSettings {
        let fileManager = FileManager.default
        let settingsURL = try resolveSettingsFileURL()

        if !fileManager.fileExists(atPath: settingsURL.path) {
            try writeDefaultSettings(to: settingsURL)
            return .default
        }

        do {
            let data = try Data(contentsOf: settingsURL)
            let settings = try AppSettingsCodec.decode(data)
            try writeSettings(settings, to: settingsURL)
            return settings
        } catch {
            print("[ProductionServer] Settings file is invalid, restoring defaults at \(settingsURL.path)")
            try writeDefaultSettings(to: settingsURL)
            return .default
        }
    }

    private func resolveSettingsDirectory() throws -> URL {
        let dataDirectory = try resolveApplicationSupportDirectory()
            .appendingPathComponent("data", isDirectory: true)

        try FileManager.default.createDirectory(
            at: dataDirectory,
            withIntermediateDirectories: true
        )

        return dataDirectory
    }

    private func resolveSettingsFileURL() throws -> URL {
        try resolveSettingsDirectory().appendingPathComponent("settings.json")
    }

    func save(_ settings: AppSettings) throws {
        let settingsURL = try resolveSettingsFileURL()
        try writeSettings(settings, to: settingsURL)
    }

    private func writeDefaultSettings(to settingsURL: URL) throws {
        try writeSettings(.default, to: settingsURL)
    }

    private func writeSettings(_ settings: AppSettings, to settingsURL: URL) throws {
        let payload = try JSONEncoder().encode(settings)
        try payload.write(to: settingsURL, options: .atomic)
    }
}
