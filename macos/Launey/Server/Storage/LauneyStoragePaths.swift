import Foundation

// Centralizes the existing macOS Application Support layout.
enum LauneyStoragePaths {
    static func userIconsDirectory() throws -> URL {
        let directory = try applicationSupportDirectory()
            .appendingPathComponent("user-icons", isDirectory: true)

        try FileManager.default.createDirectory(
            at: directory,
            withIntermediateDirectories: true
        )

        return directory
    }

    static func userBackgroundsDirectory() throws -> URL {
        let directory = try applicationSupportDirectory()
            .appendingPathComponent("user-backgrounds", isDirectory: true)

        try FileManager.default.createDirectory(
            at: directory,
            withIntermediateDirectories: true
        )

        return directory
    }

    static func iconCacheDirectory() throws -> URL {
        let directory = try applicationSupportDirectory()
            .appendingPathComponent("icon-cache", isDirectory: true)

        try FileManager.default.createDirectory(
            at: directory,
            withIntermediateDirectories: true
        )

        return directory
    }

    static func applicationSupportDirectory() throws -> URL {
        guard let applicationSupportURL = FileManager.default.urls(
            for: .applicationSupportDirectory,
            in: .userDomainMask
        ).first else {
            throw NSError(
                domain: "Launey.ProductionWebServer",
                code: 2,
                userInfo: [NSLocalizedDescriptionKey: "Unable to resolve Application Support directory."]
            )
        }

        let directory = applicationSupportURL
            .appendingPathComponent("Launey", isDirectory: true)

        try FileManager.default.createDirectory(
            at: directory,
            withIntermediateDirectories: true
        )

        return directory
    }
}
