import Foundation

struct AppSettings: Codable {
    let appearanceTheme: String
    let searchEngine: String
    let backgroundBlur: Int
    let backgroundDim: Int
    let dynamicBackground: Bool
    let checkUpdatesOnOpen: Bool
    let weatherLocation: String
    let timeZone: String
    let language: String
    let background: Background
    let syncMeta: SyncMeta

    struct Background: Codable {
        let type: String
        let value: String?
        let fileName: String?
    }

    struct SyncMeta: Codable {
        let lastExportAt: String?
        let lastImportAt: String?
        let iCloudEnabled: Bool
        let lastICloudSyncAt: String?
    }

    static let `default` = AppSettings(
        appearanceTheme: "system",
        searchEngine: "google",
        backgroundBlur: 0,
        backgroundDim: 0,
        dynamicBackground: true,
        checkUpdatesOnOpen: true,
        weatherLocation: "Москва, Россия",
        timeZone: "system",
        language: "ru",
        background: Background(type: "default", value: nil, fileName: nil),
        syncMeta: SyncMeta(lastExportAt: nil, lastImportAt: nil, iCloudEnabled: false, lastICloudSyncAt: nil)
    )
}

enum SettingsError: LocalizedError {
    case invalidJSON
    case invalidPayload

    var errorDescription: String? {
        switch self {
        case .invalidJSON:
            return "Invalid JSON body"
        case .invalidPayload:
            return "Invalid settings payload"
        }
    }
}

enum AppSettingsCodec {
    static func decode(_ data: Data) throws -> AppSettings {
        let object: Any
        do {
            object = try JSONSerialization.jsonObject(with: data)
        } catch {
            throw SettingsError.invalidJSON
        }

        guard let payload = object as? [String: Any] else {
            throw SettingsError.invalidPayload
        }

        let rawWeatherLocation = (payload["weatherLocation"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines)
        let normalizedWeatherLocation: String
        if let rawWeatherLocation, !rawWeatherLocation.isEmpty {
            normalizedWeatherLocation = rawWeatherLocation.caseInsensitiveCompare("Russia, Moscow") == .orderedSame
                ? AppSettings.default.weatherLocation
                : rawWeatherLocation
        } else {
            normalizedWeatherLocation = AppSettings.default.weatherLocation
        }

        return AppSettings(
            appearanceTheme: sanitizeAppearanceTheme(payload["appearanceTheme"]),
            searchEngine: normalizedSearchEngine(payload["searchEngine"]),
            backgroundBlur: clampSetting(payload["backgroundBlur"]),
            backgroundDim: clampSetting(payload["backgroundDim"]),
            dynamicBackground: (payload["dynamicBackground"] as? Bool) ?? AppSettings.default.dynamicBackground,
            checkUpdatesOnOpen: sanitizeCheckUpdatesOnOpen(payload["checkUpdatesOnOpen"]),
            weatherLocation: normalizedWeatherLocation,
            timeZone: sanitizeTimeZone(payload["timeZone"]),
            language: (payload["language"] as? String) == "en" ? "en" : "ru",
            background: sanitizeBackground(payload["background"]),
            syncMeta: sanitizeSyncMeta(payload["syncMeta"])
        )
    }

    private static func sanitizeTimeZone(_ value: Any?) -> String {
        guard let value = value as? String, value != "system", TimeZone(identifier: value) != nil else { return "system" }
        return value
    }

    static func normalizedSearchEngine(_ value: Any?) -> String {
        guard let value = value as? String else {
            return AppSettings.default.searchEngine
        }

        switch value {
        case "google", "yandex", "duckduckgo", "bing":
            return value
        default:
            return AppSettings.default.searchEngine
        }
    }

    private static func sanitizeAppearanceTheme(_ value: Any?) -> String {
        guard let value = value as? String else {
            return AppSettings.default.appearanceTheme
        }

        switch value {
        case "light", "dark", "system":
            return value
        default:
            return AppSettings.default.appearanceTheme
        }
    }

    private static func clampSetting(_ value: Any?) -> Int {
        JSONNumber.percentage(value)
    }

    private static func sanitizeCheckUpdatesOnOpen(_ value: Any?) -> Bool {
        (value as? Bool) ?? AppSettings.default.checkUpdatesOnOpen
    }

    private static func sanitizeBackground(_ value: Any?) -> AppSettings.Background {
        guard let payload = value as? [String: Any] else {
            return AppSettings.default.background
        }

        let type = (payload["type"] as? String) ?? "default"
        let backgroundValue = (payload["value"] as? String)?
            .trimmingCharacters(in: .whitespacesAndNewlines) ?? ""

        if type == "default" {
            return AppSettings.Background(type: "default", value: nil, fileName: nil)
        }

        let supportedTypes = ["image-url", "video-url", "local-image", "local-video"]
        guard supportedTypes.contains(type), !backgroundValue.isEmpty else {
            return AppSettings.default.background
        }

        if type == "local-image" || type == "local-video" {
            let fileName = (payload["fileName"] as? String)?
                .trimmingCharacters(in: .whitespacesAndNewlines)
            return AppSettings.Background(
                type: type,
                value: backgroundValue,
                fileName: (fileName?.isEmpty == false) ? fileName : nil
            )
        }

        return AppSettings.Background(type: type, value: backgroundValue, fileName: nil)
    }

    private static func sanitizeSyncMeta(_ value: Any?) -> AppSettings.SyncMeta {
        guard let payload = value as? [String: Any] else {
            return AppSettings.default.syncMeta
        }

        return AppSettings.SyncMeta(
            lastExportAt: sanitizeISODate(payload["lastExportAt"]),
            lastImportAt: sanitizeISODate(payload["lastImportAt"]),
            iCloudEnabled: (payload["iCloudEnabled"] as? Bool) ?? false,
            lastICloudSyncAt: sanitizeISODate(payload["lastICloudSyncAt"])
        )
    }

    private static func sanitizeISODate(_ value: Any?) -> String? {
        guard let stringValue = value as? String else {
            return nil
        }

        let trimmed = stringValue.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else {
            return nil
        }

        let parsed = ISO8601DateFormatter().date(from: trimmed) ?? DateFormatter.launeyFallback.date(from: trimmed)
        guard let parsed else {
            return nil
        }

        return ISO8601DateFormatter().string(from: parsed)
    }
}

private extension DateFormatter {
    static let launeyFallback: DateFormatter = {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.dateFormat = "yyyy-MM-dd'T'HH:mm:ss.SSSXXXXX"
        return formatter
    }()
}
