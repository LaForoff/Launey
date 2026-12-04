//
//  CloudSyncManager.swift
//  Launey
//

import AppKit
import Foundation

/// Stores one user's workspace in a folder they explicitly select in iCloud Drive.
/// It intentionally has no iCloud entitlement, so it also works for Personal Teams.
final class ICloudDriveSyncManager {
    static let shared = ICloudDriveSyncManager()

    struct Status: Encodable {
        let enabled: Bool
        let message: String
        let updatedAt: String?
        let folderPath: String?
    }

    enum SyncError: LocalizedError {
        case missingWorkspace
        case missingFolder

        var errorDescription: String? {
            switch self {
            case .missingWorkspace: "No workspace has been saved to iCloud yet."
            case .missingFolder: "Choose an iCloud Drive folder first."
            }
        }
    }

    private let folderPathKey = "Launey.iCloudDrive.folderPath"
    private let fileName = "workspace.launeysync"
    private let dateFormatter = ISO8601DateFormatter()

    private init() {}

    func status() -> Status {
        guard let folderURL = selectedFolderURL() else {
            return Status(enabled: false, message: "Выберите папку в iCloud Drive", updatedAt: nil, folderPath: nil)
        }
        let fileURL = folderURL.appendingPathComponent(fileName)
        let modifiedAt = (try? fileURL.resourceValues(forKeys: [.contentModificationDateKey]))?.contentModificationDate
        return Status(
            enabled: true,
            message: "Папка iCloud Drive подключена",
            updatedAt: modifiedAt.map(dateFormatter.string(from:)),
            folderPath: folderURL.path
        )
    }

    func selectFolder() -> Status {
        let panel = NSOpenPanel()
        panel.title = "Выберите папку Launey в iCloud Drive"
        panel.message = "Launey будет хранить синхронизируемое рабочее пространство в этой папке."
        panel.prompt = "Выбрать папку"
        panel.canChooseFiles = false
        panel.canChooseDirectories = true
        panel.canCreateDirectories = true
        panel.allowsMultipleSelection = false
        let iCloudDriveURL = FileManager.default.homeDirectoryForCurrentUser
            .appendingPathComponent("Library/Mobile Documents/com~apple~CloudDocs", isDirectory: true)
        if FileManager.default.fileExists(atPath: iCloudDriveURL.path) {
            panel.directoryURL = iCloudDriveURL
        }

        guard panel.runModal() == .OK, let url = panel.url else {
            return status()
        }

        UserDefaults.standard.set(url.path, forKey: folderPathKey)
        return status()
    }

    func push(payload: Data) throws -> Status {
        guard let folderURL = selectedFolderURL() else { throw SyncError.missingFolder }
        try FileManager.default.createDirectory(at: folderURL, withIntermediateDirectories: true)
        let destination = folderURL.appendingPathComponent(fileName)
        try payload.write(to: destination, options: .atomic)
        return status()
    }

    func pull() throws -> Data {
        guard let folderURL = selectedFolderURL() else { throw SyncError.missingFolder }
        let fileURL = folderURL.appendingPathComponent(fileName)
        guard FileManager.default.fileExists(atPath: fileURL.path) else { throw SyncError.missingWorkspace }
        return try Data(contentsOf: fileURL)
    }

    private func selectedFolderURL() -> URL? {
        guard let path = UserDefaults.standard.string(forKey: folderPathKey), !path.isEmpty else { return nil }
        return URL(fileURLWithPath: path, isDirectory: true)
    }
}
