//
//  ProductionWebServer.swift
//  Launey
//

import Foundation
import AppKit

final class ProductionWebServer {
    private static let appStoreCountries = ["us", "ru", "gb", "tr", "de", "fr", "pl", "kz"]
    private static let minimumAppStoreRelevanceScore = 40
    private static let externalRequestTimeout: TimeInterval = 12
    private static let appStoreRequestTimeout: TimeInterval = 6
    private static let appStoreUserAgent = "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15"

    private static let allowedIconExtensions: Set<String> = [
        "png",
        "jpg",
        "jpeg",
        "webp",
        "svg",
        "ico",
    ]
    private static let allowedBackgroundExtensions: Set<String> = [
        "png",
        "jpg",
        "jpeg",
        "webp",
        "gif",
        "mp4",
        "webm",
        "mov",
    ]
    private static let maximumBackgroundBytes = HTTPRequestLimits.background

    private struct AppStoreSearchPayload: Decodable {
        let results: [AppStoreSearchResult]?
    }

    private struct AppStoreSearchResult: Decodable {
        let trackName: String?
        let sellerName: String?
        let bundleId: String?
        let trackViewUrl: String?
        let artworkUrl512: String?
        let artworkUrl100: String?
        let artworkUrl60: String?
    }

    private struct AppStoreResolvedIcon {
        let title: String
        let appURL: String
        let iconURL: String
        let country: String
        let matchedName: String
        let bundleId: String
        let score: Int

        var json: [String: Any] {
            [
                "title": title,
                "appUrl": appURL,
                "iconUrl": iconURL,
                "country": country,
                "matchedName": matchedName,
                "bundleId": bundleId,
                "score": score,
            ]
        }
    }

    private struct NetworkIconCandidate {
        let iconURL: String
        let score: Int
        let title: String
    }

    private final class DownloadResultBox: @unchecked Sendable {
        private let lock = NSLock()
        private var result: Result<(Data, URLResponse), Error>?

        func store(_ result: Result<(Data, URLResponse), Error>) {
            lock.lock()
            self.result = result
            lock.unlock()
        }

        func load() -> Result<(Data, URLResponse), Error>? {
            lock.lock()
            defer { lock.unlock() }
            return result
        }
    }

    private enum IconCacheError: Error {
        case invalidJSON
        case invalidPayload
        case unsupportedType
        case downloadFailed
    }

    private enum ExportError: Error {
        case invalidJSON
        case invalidPayload
    }

    private enum ImportError: Error {
        case invalidJSON
        case invalidPayload
    }

    private enum AppStoreIconError: Error {
        case invalidSearchURL
        case invalidAppURL
        case networkFailed
        case invalidResponse
    }

    private struct RestoredAsset {
        let fileURL: URL
        let data: Data
    }

    private let transport: LocalHTTPTransport
    private let settingsStore = AppSettingsStore(
        resolveApplicationSupportDirectory: LauneyStoragePaths.applicationSupportDirectory
    )
    private lazy var anyLogoService: AnyLogoService? = {
        guard let directory = try? LauneyStoragePaths.applicationSupportDirectory() else { return nil }
        return AnyLogoService(directory: directory)
    }()
    // Serving a local file must never wait behind a slow third-party icon host.
    // Transport handles serial receive bookkeeping; response work is concurrent.
    private let responseQueue = DispatchQueue(
        label: "designby4roff.launey.production-server.responses",
        attributes: .concurrent
    )
    private let backupLock = NSLock()

    init(port: UInt16) {
        self.transport = LocalHTTPTransport(port: port)
    }

    func start() throws {
        let webRoot = try resolveWebRoot()
        try transport.start { [weak self] request, responder in
            guard let self else {
                responder.cancel()
                return
            }
            self.handleRequest(request, responder: responder, webRoot: webRoot)
        }
        print("[ProductionServer] Serving frontend from \(webRoot.path)")
    }

    private func handleRequest(_ request: HTTPRequest, responder: HTTPResponder, webRoot: URL) {
        if self.sanitizePath(request.path) == "/api/color-sampler" {
            let allowedOrigins = ["http://localhost:4242", "http://127.0.0.1:4242", "http://launey.local:4242"]
            guard request.method == "POST", request.headers["x-launey-color-sampler"] == "1",
                  let origin = request.headers["origin"], allowedOrigins.contains(origin) else {
                let response = HTTPResponse.json(status: 403, reason: "Forbidden", body: ["error": "Forbidden"])
                responder.send(response)
                return
            }
            DispatchQueue.main.async {
                let sampler = NSColorSampler()
                sampler.show { color in
                    let body: [String: String]
                    if let rgb = color?.usingColorSpace(.sRGB) {
                        body = ["color": String(format: "#%02X%02X%02X", Int((rgb.redComponent * 255).rounded()), Int((rgb.greenComponent * 255).rounded()), Int((rgb.blueComponent * 255).rounded()))]
                    } else {
                        body = ["cancelled": "true"]
                    }
                    let response = HTTPResponse.json(status: 200, reason: "OK", body: body)
                    responder.send(response)
                    _ = sampler
                }
            }
            return
        }

        if let path = self.sanitizePath(request.path),
           ["/api/brand-search", "/api/brand-kit", "/api/brand-image"].contains(path) {
            let service = self.anyLogoService
            self.responseQueue.async {
                let result: AnyLogoService.Result
                if request.method != "GET" {
                    result = .init(status: 405, body: ["ok": false, "error": "Method Not Allowed"])
                } else if let service {
                    let value = self.queryParameter(path == "/api/brand-search" ? "query" : "domain", from: request.path) ?? ""
                    result = service.request(path: path, value: value, variant: self.queryParameter("variant", from: request.path), provider: self.queryParameter("provider", from: request.path))
                } else {
                    result = .init(status: 502, body: ["ok": false, "error": "Cache unavailable"])
                }
                let reason = [200: "OK", 400: "Bad Request", 404: "Not Found", 405: "Method Not Allowed", 429: "Too Many Requests", 502: "Bad Gateway"][result.status] ?? "Error"
                let response = HTTPResponse.jsonObject(status: result.status, reason: reason, object: result.body)
                responder.send(response)
            }
            return
        }
        self.responseQueue.async {
            let response = self.buildResponse(for: request, webRoot: webRoot)
            responder.send(response)
        }
    }

    private func buildResponse(for request: HTTPRequest, webRoot: URL) -> Data {
        guard let requestedPath = sanitizePath(request.path) else {
            return HTTPResponse.text(status: 400, reason: "Bad Request", body: "Bad Request")
        }

        if requestedPath.hasPrefix("/api/") {
            if requestedPath == "/api/app-store-icon" {
                guard request.method == "GET" else {
                    return HTTPResponse.json(
                        status: 405,
                        reason: "Method Not Allowed",
                        body: ["error": "Method Not Allowed"]
                    )
                }

                return makeAppStoreIconResponse(requestPath: request.path)
            }

            if requestedPath == "/api/site-icons" {
                guard request.method == "GET" else {
                    return HTTPResponse.json(status: 405, reason: "Method Not Allowed", body: ["error": "Method Not Allowed"])
                }

                return makeSiteIconsResponse(requestPath: request.path)
            }

            if requestedPath == "/api/search-suggestions" {
                guard request.method == "GET" else {
                    return HTTPResponse.json(
                        status: 405,
                        reason: "Method Not Allowed",
                        body: ["error": "Method Not Allowed"]
                    )
                }

                return makeSearchSuggestionsResponse(requestPath: request.path)
            }

            if requestedPath == "/api/import" {
                guard request.method == "POST" else {
                    return HTTPResponse.json(
                        status: 405,
                        reason: "Method Not Allowed",
                        body: ["error": "Method Not Allowed"]
                    )
                }

                return makeImportResponse(body: request.body)
            }

            if requestedPath == "/api/export" {
                guard request.method == "POST" else {
                    return HTTPResponse.json(
                        status: 405,
                        reason: "Method Not Allowed",
                        body: ["error": "Method Not Allowed"]
                    )
                }

                return makeExportResponse(body: request.body)
            }

            if requestedPath == "/api/automatic-backup" {
                guard request.method == "POST", request.headers["x-launey-backup"] == "1",
                      let origin = request.headers["origin"], ["http://localhost:4242", "http://127.0.0.1:4242", "http://launey.local:4242"].contains(origin) else {
                    return HTTPResponse.json(status: 403, reason: "Forbidden", body: ["error": "Forbidden"])
                }
                return makeAutomaticBackupResponse(body: request.body)
            }

            if requestedPath == "/api/automatic-backup/open" {
                guard request.method == "POST", request.headers["x-launey-backup"] == "1",
                      let origin = request.headers["origin"], ["http://localhost:4242", "http://127.0.0.1:4242", "http://launey.local:4242"].contains(origin) else {
                    return HTTPResponse.json(status: 403, reason: "Forbidden", body: ["error": "Forbidden"])
                }
                do {
                    let folder = try automaticBackupDirectory()
                    DispatchQueue.main.async { NSWorkspace.shared.open(folder) }
                    return HTTPResponse.json(status: 200, reason: "OK", body: ["status": "opened"])
                } catch {
                    return HTTPResponse.json(status: 500, reason: "Internal Server Error", body: ["error": "Cannot open backup folder"])
                }
            }

            if requestedPath == "/api/automatic-backup/unpack" {
                guard request.method == "POST", request.headers["x-launey-backup"] == "1",
                      let origin = request.headers["origin"], ["http://localhost:4242", "http://127.0.0.1:4242", "http://launey.local:4242"].contains(origin) else {
                    return HTTPResponse.json(status: 403, reason: "Forbidden", body: ["error": "Forbidden"])
                }
                return makeUnpackBackupResponse(body: request.body)
            }

            if requestedPath == "/api/automatic-backup/list" || requestedPath == "/api/automatic-backup/read" {
                guard request.method == "POST", request.headers["x-launey-backup"] == "1",
                      let origin = request.headers["origin"], ["http://localhost:4242", "http://127.0.0.1:4242", "http://launey.local:4242"].contains(origin) else {
                    return HTTPResponse.json(status: 403, reason: "Forbidden", body: ["error": "Forbidden"])
                }
                return requestedPath.hasSuffix("/list") ? makeBackupListResponse() : makeReadBackupResponse(body: request.body)
            }

            if requestedPath == "/api/icloud-drive/status" {
                guard request.method == "GET" else {
                    return HTTPResponse.json(
                        status: 405,
                        reason: "Method Not Allowed",
                        body: ["error": "Method Not Allowed"]
                    )
                }

                return makeICloudStatusResponse()
            }

            if requestedPath == "/api/icloud-drive/select" {
                guard request.method == "POST" else {
                    return HTTPResponse.json(status: 405, reason: "Method Not Allowed", body: ["error": "Method Not Allowed"])
                }
                return makeICloudDriveSelectResponse()
            }

            if requestedPath == "/api/icloud-drive/push" {
                guard request.method == "POST" else {
                    return HTTPResponse.json(
                        status: 405,
                        reason: "Method Not Allowed",
                        body: ["error": "Method Not Allowed"]
                    )
                }

                return makeICloudPushResponse(body: request.body)
            }

            if requestedPath == "/api/icloud-drive/pull" {
                guard request.method == "GET" else {
                    return HTTPResponse.json(
                        status: 405,
                        reason: "Method Not Allowed",
                        body: ["error": "Method Not Allowed"]
                    )
                }

                return makeICloudPullResponse()
            }

            if requestedPath == "/api/cache-icon" {
                guard request.method == "POST" else {
                    return HTTPResponse.json(
                        status: 405,
                        reason: "Method Not Allowed",
                        body: ["error": "Method Not Allowed"]
                    )
                }

                return makeCacheIconResponse(
                    body: request.body,
                    requestKey: "iconUrl",
                    responseKey: "localIcon",
                    includeOK: true
                )
            }

            if requestedPath == "/api/icons/cache-remote" {
                guard request.method == "POST" else {
                    return HTTPResponse.json(
                        status: 405,
                        reason: "Method Not Allowed",
                        body: ["error": "Method Not Allowed"]
                    )
                }

                return makeCacheIconResponse(
                    body: request.body,
                    requestKey: "url",
                    responseKey: "path",
                    includeOK: false
                )
            }

            if requestedPath == "/api/icons" {
                switch request.method {
                case "POST":
                    return makeUploadIconResponse(body: request.body, headers: request.headers)
                case "DELETE":
                    return makeDeleteIconResponse(body: request.body)
                default:
                    return HTTPResponse.json(
                        status: 501,
                        reason: "Not Implemented",
                        body: ["error": "Production API is not implemented yet"]
                    )
                }
            }

            if requestedPath == "/api/backgrounds" {
                guard request.method == "POST" else {
                    return HTTPResponse.json(
                        status: 405,
                        reason: "Method Not Allowed",
                        body: ["error": "Method Not Allowed"]
                    )
                }

                return makeUploadBackgroundResponse(body: request.body, headers: request.headers)
            }

            if requestedPath == "/api/settings" {
                switch request.method {
                case "GET":
                    return makeSettingsResponse()
                case "POST":
                    return makeSaveSettingsResponse(body: request.body)
                default:
                    return HTTPResponse.json(
                        status: 405,
                        reason: "Method Not Allowed",
                        body: ["error": "Method Not Allowed"]
                    )
                }
            }

            if requestedPath == "/api/updates/check" {
                guard request.method == "POST" else {
                    return HTTPResponse.json(
                        status: 405,
                        reason: "Method Not Allowed",
                        body: ["error": "Method Not Allowed"]
                    )
                }

                Task { @MainActor in
                    UpdateManager.shared.checkForUpdates()
                }

                return HTTPResponse.json(
                    status: 200,
                    reason: "OK",
                    body: ["ok": "true"]
                )
            }

            if requestedPath == "/api/updates/status" {
                guard request.method == "GET" else {
                    return HTTPResponse.json(
                        status: 405,
                        reason: "Method Not Allowed",
                        body: ["error": "Method Not Allowed"]
                    )
                }

                return HTTPResponse.json(
                    status: 200,
                    reason: "OK",
                    body: UpdateManager.updateCheckStatus()
                )
            }

            return HTTPResponse.json(
                status: 501,
                reason: "Not Implemented",
                body: ["error": "Production API is not implemented yet"]
            )
        }

        if requestedPath.hasPrefix("/user-icons/") {
            guard request.method == "GET" else {
                return HTTPResponse.json(
                    status: 405,
                    reason: "Method Not Allowed",
                    body: ["error": "Method Not Allowed"]
                )
            }

            return makeRuntimeFileResponse(
                requestedPath: requestedPath,
                urlPrefix: "/user-icons/",
                directoryResolver: LauneyStoragePaths.userIconsDirectory,
                requestHeaders: request.headers
            )
        }

        if requestedPath.hasPrefix("/user-backgrounds/") {
            guard request.method == "GET" else {
                return HTTPResponse.json(
                    status: 405,
                    reason: "Method Not Allowed",
                    body: ["error": "Method Not Allowed"]
                )
            }

            return makeRuntimeFileResponse(
                requestedPath: requestedPath,
                urlPrefix: "/user-backgrounds/",
                directoryResolver: LauneyStoragePaths.userBackgroundsDirectory,
                requestHeaders: request.headers
            )
        }

        if requestedPath.hasPrefix("/icon-cache/") {
            guard request.method == "GET" else {
                return HTTPResponse.json(
                    status: 405,
                    reason: "Method Not Allowed",
                    body: ["error": "Method Not Allowed"]
                )
            }

            return makeRuntimeFileResponse(
                requestedPath: requestedPath,
                urlPrefix: "/icon-cache/",
                directoryResolver: LauneyStoragePaths.iconCacheDirectory,
                requestHeaders: request.headers
            )
        }

        guard request.method == "GET" else {
            return HTTPResponse.json(
                status: 405,
                reason: "Method Not Allowed",
                body: ["error": "Method Not Allowed"]
            )
        }

        if let fileURL = resolveStaticFile(for: requestedPath, webRoot: webRoot) {
            return HTTPResponse.file(fileURL: fileURL)
        }

        return HTTPResponse.text(status: 404, reason: "Not Found", body: "Not Found")
    }

    private func makeImportResponse(body: Data) -> Data {
        do {
            let imported = try parseImport(from: body)

            for asset in imported.assets {
                try FileManager.default.createDirectory(
                    at: asset.fileURL.deletingLastPathComponent(),
                    withIntermediateDirectories: true
                )
                try asset.data.write(to: asset.fileURL, options: .atomic)
            }

            try settingsStore.save(imported.settings)
            let settingsJSON = try JSONSerialization.jsonObject(with: JSONEncoder().encode(imported.settings))

            return HTTPResponse.jsonObject(
                status: 200,
                reason: "OK",
                object: [
                    "ok": true,
                    "spaces": imported.spaces,
                    "activeSpaceId": imported.activeSpaceId,
                    "settings": settingsJSON,
                    "restoredIcons": imported.iconCount,
                    "restoredBackgrounds": imported.backgroundCount,
                    "warnings": imported.warnings,
                ]
            )
        } catch ImportError.invalidJSON {
            return HTTPResponse.json(
                status: 400,
                reason: "Bad Request",
                body: ["error": "Invalid JSON body"]
            )
        } catch ImportError.invalidPayload {
            return HTTPResponse.json(
                status: 400,
                reason: "Bad Request",
                body: ["error": "Invalid import payload"]
            )
        } catch {
            print("[ProductionServer] Failed to import data: \(error)")
            return HTTPResponse.json(
                status: 500,
                reason: "Internal Server Error",
                body: ["error": "Failed to import data"]
            )
        }
    }

    private func backupFileNameIsValid(_ name: String) -> Bool {
        name.range(of: "^launey-backup-[0-9]{4}-[0-9]{2}-[0-9]{2}\\.zip$", options: .regularExpression) != nil
    }

    private func makeBackupListResponse() -> Data {
        do {
            let folder = try automaticBackupDirectory()
            let urls = try FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: [.isRegularFileKey, .isSymbolicLinkKey, .creationDateKey, .contentModificationDateKey])
            let entries: [[String: String]] = urls.compactMap { url in
                guard backupFileNameIsValid(url.lastPathComponent),
                      let values = try? url.resourceValues(forKeys: [.isRegularFileKey, .isSymbolicLinkKey, .creationDateKey, .contentModificationDateKey]),
                      values.isRegularFile == true, values.isSymbolicLink != true,
                      let date = values.creationDate ?? values.contentModificationDate else { return nil }
                return ["name": url.lastPathComponent, "createdAt": ISO8601DateFormatter.launeyExport.string(from: date)]
            }.sorted { ($0["name"] ?? "") > ($1["name"] ?? "") }
            return HTTPResponse.jsonObject(status: 200, reason: "OK", object: ["folderPath": folder.path, "backups": entries])
        } catch {
            return HTTPResponse.json(status: 500, reason: "Internal Server Error", body: ["error": "Cannot list backups"])
        }
    }

    private func makeReadBackupResponse(body: Data) -> Data {
        do {
            guard let request = try JSONSerialization.jsonObject(with: body) as? [String: Any],
                  let name = request["name"] as? String, backupFileNameIsValid(name) else { throw ImportError.invalidPayload }
            let file = try automaticBackupDirectory().appendingPathComponent(name)
            let values = try file.resourceValues(forKeys: [.isRegularFileKey, .isSymbolicLinkKey, .fileSizeKey])
            guard values.isRegularFile == true, values.isSymbolicLink != true, (values.fileSize ?? 0) <= HTTPRequestLimits.backup else { throw ImportError.invalidPayload }
            return makeUnpackBackupResponse(body: try Data(contentsOf: file))
        } catch {
            return HTTPResponse.json(status: 400, reason: "Bad Request", body: ["error": "Cannot read backup"])
        }
    }

    private func makeUnpackBackupResponse(body: Data) -> Data {
        let maximumSize = HTTPRequestLimits.backup
        guard !body.isEmpty, body.count <= maximumSize else {
            return HTTPResponse.json(status: 400, reason: "Bad Request", body: ["error": "Invalid archive size"])
        }
        let temporary = FileManager.default.temporaryDirectory.appendingPathComponent("launey-import-\(UUID().uuidString).zip")
        defer { try? FileManager.default.removeItem(at: temporary) }
        do {
            try body.write(to: temporary, options: .atomic)
            let list = Process()
            let listing = Pipe()
            list.executableURL = URL(fileURLWithPath: "/usr/bin/unzip")
            list.arguments = ["-Z", "-1", temporary.path]
            list.standardOutput = listing
            list.standardError = FileHandle.nullDevice
            try list.run()
            var names = Data()
            while let chunk = try listing.fileHandleForReading.read(upToCount: 4096), !chunk.isEmpty {
                if names.count + chunk.count > 4096 {
                    list.terminate()
                    list.waitUntilExit()
                    throw ImportError.invalidPayload
                }
                names.append(chunk)
            }
            list.waitUntilExit()
            guard list.terminationStatus == 0, names.count < 4096,
                  let text = String(data: names, encoding: .utf8) else { throw ImportError.invalidPayload }
            let entries = text.split(separator: "\n", omittingEmptySubsequences: true)
            guard entries.count == 1,
                  String(entries[0]).range(of: "^launey-backup-[0-9]{4}-[0-9]{2}-[0-9]{2}\\.launeyexport$", options: .regularExpression) != nil else { throw ImportError.invalidPayload }

            let unzip = Process()
            let output = Pipe()
            unzip.executableURL = URL(fileURLWithPath: "/usr/bin/unzip")
            unzip.arguments = ["-p", temporary.path, String(entries[0])]
            unzip.standardOutput = output
            unzip.standardError = FileHandle.nullDevice
            try unzip.run()
            var payload = Data()
            while let chunk = try output.fileHandleForReading.read(upToCount: 1024 * 1024), !chunk.isEmpty {
                if payload.count > maximumSize - chunk.count {
                    unzip.terminate()
                    unzip.waitUntilExit()
                    throw ImportError.invalidPayload
                }
                payload.append(chunk)
            }
            unzip.waitUntilExit()
            guard unzip.terminationStatus == 0,
                  let file = try JSONSerialization.jsonObject(with: payload) as? [String: Any] else { throw ImportError.invalidPayload }
            let wrapped = try JSONSerialization.data(withJSONObject: ["file": file])
            _ = try parseImport(from: wrapped)
            return HTTPResponse.raw(status: 200, reason: "OK", headers: ["Content-Type": "application/json; charset=utf-8", "Content-Length": "\(payload.count)", "Cache-Control": "no-store"], body: payload)
        } catch {
            return HTTPResponse.json(status: 400, reason: "Bad Request", body: ["error": "Invalid backup archive"])
        }
    }

    private func automaticBackupDirectory() throws -> URL {
        let folder = try LauneyStoragePaths.applicationSupportDirectory().appendingPathComponent("Backups", isDirectory: true)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        return folder
    }

    private func makeAutomaticBackupResponse(body: Data) -> Data {
        backupLock.lock()
        defer { backupLock.unlock() }
        do {
            let folder = try automaticBackupDirectory()
            let formatter = DateFormatter()
            formatter.calendar = Calendar(identifier: .gregorian)
            formatter.locale = Locale(identifier: "en_US_POSIX")
            formatter.timeZone = .current
            formatter.dateFormat = "yyyy-MM-dd"
            let day = formatter.string(from: Date())
            let destination = folder.appendingPathComponent("launey-backup-\(day).zip")
            if FileManager.default.fileExists(atPath: destination.path) {
                return HTTPResponse.json(status: 200, reason: "OK", body: ["status": "already-exists"])
            }

            let export = try buildExport(from: body)
            guard let spaces = export["spaces"] as? [[String: Any]],
                  spaces.contains(where: { !($0["items"] as? [Any] ?? []).isEmpty }) else {
                return HTTPResponse.json(status: 200, reason: "OK", body: ["status": "empty-skipped"])
            }
            let warnings = export["warnings"] as? [String] ?? []
            guard warnings.isEmpty else {
                print("[Backup] Skipped incomplete export: \(warnings)")
                return HTTPResponse.json(status: 422, reason: "Unprocessable Entity", body: ["error": "Backup contains missing assets"])
            }

            let temporary = folder.appendingPathComponent(".pending-\(UUID().uuidString)", isDirectory: true)
            try FileManager.default.createDirectory(at: temporary, withIntermediateDirectories: false)
            defer { try? FileManager.default.removeItem(at: temporary) }
            let exportFile = temporary.appendingPathComponent("launey-backup-\(day).launeyexport")
            let archive = temporary.appendingPathComponent("backup.zip")
            try JSONSerialization.data(withJSONObject: export).write(to: exportFile, options: .atomic)

            let zip = Process()
            zip.executableURL = URL(fileURLWithPath: "/usr/bin/zip")
            zip.arguments = ["-q", "-j", archive.path, exportFile.path]
            try zip.run()
            zip.waitUntilExit()
            guard zip.terminationStatus == 0 else { throw CocoaError(.fileWriteUnknown) }
            let verify = Process()
            verify.executableURL = URL(fileURLWithPath: "/usr/bin/unzip")
            verify.arguments = ["-tqq", archive.path]
            try verify.run()
            verify.waitUntilExit()
            guard verify.terminationStatus == 0 else { throw CocoaError(.fileReadCorruptFile) }
            try FileManager.default.moveItem(at: archive, to: destination)

            let backups = try FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)
                .filter { $0.lastPathComponent.range(of: "^launey-backup-[0-9]{4}-[0-9]{2}-[0-9]{2}\\.zip$", options: .regularExpression) != nil }
                .sorted { $0.lastPathComponent > $1.lastPathComponent }
            for old in backups.dropFirst(3) {
                do { try FileManager.default.removeItem(at: old) }
                catch { print("[Backup] Could not remove old backup: \(error)") }
            }
            return HTTPResponse.json(status: 200, reason: "OK", body: ["status": "created"])
        } catch {
            print("[Backup] Failed: \(error)")
            return HTTPResponse.json(status: 500, reason: "Internal Server Error", body: ["error": "Backup failed"])
        }
    }

    private func makeExportResponse(body: Data) -> Data {
        do {
            let export = try buildExport(from: body)
            var payload = try JSONSerialization.data(withJSONObject: export, options: [.prettyPrinted])
            payload.append(Data("\n".utf8))

            let date = DateFormatter.launeyExportDate.string(from: Date())
            let fileName = "launey-export-\(date).launeyexport"

            return HTTPResponse.raw(
                status: 200,
                reason: "OK",
                headers: [
                    "Content-Type": "application/json; charset=utf-8",
                    "Content-Disposition": "attachment; filename=\"\(fileName)\"",
                    "Content-Length": "\(payload.count)",
                    "Cache-Control": "no-cache",
                ],
                body: payload
            )
        } catch ExportError.invalidJSON {
            return HTTPResponse.json(
                status: 400,
                reason: "Bad Request",
                body: ["error": "Invalid JSON body"]
            )
        } catch ExportError.invalidPayload {
            return HTTPResponse.json(
                status: 400,
                reason: "Bad Request",
                body: ["error": "Invalid export payload"]
            )
        } catch {
            print("[ProductionServer] Failed to export data: \(error)")
            return HTTPResponse.json(
                status: 500,
                reason: "Internal Server Error",
                body: ["error": "Failed to export data"]
            )
        }
    }

    private func makeICloudStatusResponse() -> Data {
        HTTPResponse.encodableJSON(status: 200, reason: "OK", payload: ICloudDriveSyncManager.shared.status())
    }

    private func makeICloudDriveSelectResponse() -> Data {
        let status: ICloudDriveSyncManager.Status
        if Thread.isMainThread {
            status = ICloudDriveSyncManager.shared.selectFolder()
        } else {
            status = DispatchQueue.main.sync { ICloudDriveSyncManager.shared.selectFolder() }
        }
        return HTTPResponse.encodableJSON(status: 200, reason: "OK", payload: status)
    }

    private func makeICloudPushResponse(body: Data) -> Data {
        do {
            let export = try buildExport(from: body)
            let warnings = export["warnings"] as? [String] ?? []
            if warnings.contains(where: { $0.hasPrefix("Файл фона не найден:") || $0.hasPrefix("Не удалось прочитать фон:") }) {
                return HTTPResponse.json(status: 422, reason: "Unprocessable Entity", body: ["error": "Не удалось сохранить обои в iCloud"])
            }
            let payload = try JSONSerialization.data(withJSONObject: export)
            let status = try ICloudDriveSyncManager.shared.push(payload: payload)
            return HTTPResponse.encodableJSON(status: 200, reason: "OK", payload: status)
        } catch ExportError.invalidJSON, ExportError.invalidPayload {
            return HTTPResponse.json(status: 400, reason: "Bad Request", body: ["error": "Invalid sync payload"])
        } catch {
            print("[ProductionServer] Failed to push iCloud state: \(error)")
            return HTTPResponse.json(
                status: 503,
                reason: "Service Unavailable",
                body: ["error": error.localizedDescription]
            )
        }
    }

    private func makeICloudPullResponse() -> Data {
        do {
            let payload = try ICloudDriveSyncManager.shared.pull()
            let file = try JSONSerialization.jsonObject(with: payload)
            let version = ICloudDriveSyncManager.shared.status().updatedAt
            return HTTPResponse.jsonObject(
                status: 200,
                reason: "OK",
                // The file modification date is the authoritative revision for
                // iCloud Drive. `exportedAt` is data inside the workspace and
                // must not be used to decide whether a remote change exists.
                object: ["file": file, "updatedAt": version as Any]
            )
        } catch ICloudDriveSyncManager.SyncError.missingWorkspace {
            return HTTPResponse.json(status: 404, reason: "Not Found", body: ["error": "No iCloud workspace"])
        } catch {
            print("[ProductionServer] Failed to pull iCloud state: \(error)")
            return HTTPResponse.json(
                status: 503,
                reason: "Service Unavailable",
                body: ["error": error.localizedDescription]
            )
        }
    }

    private func makeCacheIconResponse(
        body: Data,
        requestKey: String,
        responseKey: String,
        includeOK: Bool
    ) -> Data {
        do {
            let source = try parseIconSource(from: body, key: requestKey)
            let cachedPath = try cacheIcon(from: source)

            var response: [String: Any] = [responseKey: cachedPath]
            if includeOK {
                response["ok"] = true
            }

            return HTTPResponse.jsonObject(status: 200, reason: "OK", object: response)
        } catch IconCacheError.invalidJSON {
            return HTTPResponse.json(
                status: 400,
                reason: "Bad Request",
                body: ["error": "Invalid JSON body"]
            )
        } catch IconCacheError.invalidPayload {
            return HTTPResponse.json(
                status: 400,
                reason: "Bad Request",
                body: ["error": "Invalid icon URL"]
            )
        } catch IconCacheError.unsupportedType {
            return HTTPResponse.json(
                status: 400,
                reason: "Bad Request",
                body: ["error": "Unsupported icon type"]
            )
        } catch {
            print("[ProductionServer] Failed to cache icon: \(error)")
            return HTTPResponse.json(
                status: 500,
                reason: "Internal Server Error",
                body: ["error": "Failed to cache icon"]
            )
        }
    }

    private func makeUploadIconResponse(body: Data, headers: [String: String]) -> Data {
        guard !body.isEmpty else {
            return HTTPResponse.json(
                status: 400,
                reason: "Bad Request",
                body: ["error": "Empty file"]
            )
        }

        guard let extensionName = resolveIconExtension(
            fileNameHeader: headers["x-file-name"],
            contentTypeHeader: headers["content-type"]
        ) else {
            return HTTPResponse.json(
                status: 400,
                reason: "Bad Request",
                body: ["error": "Unsupported icon type"]
            )
        }

        let fileName = "icon-\(UUID().uuidString.lowercased()).\(extensionName)"

        do {
            let directoryURL = try LauneyStoragePaths.userIconsDirectory()
            let fileURL = directoryURL.appendingPathComponent(fileName)
            try body.write(to: fileURL, options: .atomic)

            return HTTPResponse.json(
                status: 200,
                reason: "OK",
                body: ["path": "/user-icons/\(fileName)"]
            )
        } catch {
            print("[ProductionServer] Failed to save icon: \(error)")
            return HTTPResponse.json(
                status: 500,
                reason: "Internal Server Error",
                body: ["error": "Failed to save icon"]
            )
        }
    }

    private func makeUploadBackgroundResponse(body: Data, headers: [String: String]) -> Data {
        guard !body.isEmpty else {
            return HTTPResponse.json(
                status: 400,
                reason: "Bad Request",
                body: ["error": "Empty file"]
            )
        }

        guard body.count <= Self.maximumBackgroundBytes else {
            return HTTPResponse.json(
                status: 413,
                reason: "Payload Too Large",
                body: ["error": "Background file is too large"]
            )
        }

        guard let extensionName = resolveBackgroundExtension(
            fileNameHeader: headers["x-file-name"],
            contentTypeHeader: headers["content-type"]
        ) else {
            return HTTPResponse.json(
                status: 400,
                reason: "Bad Request",
                body: ["error": "Unsupported background type"]
            )
        }

        let fileName = "background-\(UUID().uuidString.lowercased()).\(extensionName)"

        do {
            let directoryURL = try LauneyStoragePaths.userBackgroundsDirectory()
            let fileURL = directoryURL.appendingPathComponent(fileName)
            try body.write(to: fileURL, options: .atomic)

            return HTTPResponse.json(
                status: 200,
                reason: "OK",
                body: ["path": "/user-backgrounds/\(fileName)"]
            )
        } catch {
            print("[ProductionServer] Failed to save background: \(error)")
            return HTTPResponse.json(
                status: 500,
                reason: "Internal Server Error",
                body: ["error": "Failed to save background"]
            )
        }
    }

    private func makeDeleteIconResponse(body: Data) -> Data {
        do {
            let requestedPath = try parseDeleteIconPath(from: body)
            let directoryURL = try LauneyStoragePaths.userIconsDirectory()

            guard let fileURL = resolveRuntimeFileURL(
                requestedPath: requestedPath,
                urlPrefix: "/user-icons/",
                directoryURL: directoryURL
            ) else {
                if isPotentiallyValidRuntimePath(requestedPath, urlPrefix: "/user-icons/") {
                    return HTTPResponse.text(status: 404, reason: "Not Found", body: "Not Found")
                }

                return HTTPResponse.json(
                    status: 400,
                    reason: "Bad Request",
                    body: ["error": "Invalid icon path"]
                )
            }

            do {
                try FileManager.default.removeItem(at: fileURL)
                return HTTPResponse.jsonObject(
                    status: 200,
                    reason: "OK",
                    object: ["ok": true]
                )
            } catch {
                print("[ProductionServer] Failed to delete icon: \(error)")
                return HTTPResponse.json(
                    status: 500,
                    reason: "Internal Server Error",
                    body: ["error": "Failed to delete icon"]
                )
            }
        } catch {
            return HTTPResponse.json(
                status: 400,
                reason: "Bad Request",
                body: ["error": "Invalid icon path"]
            )
        }
    }

    private func makeAppStoreIconResponse(requestPath: String) -> Data {
        let query = queryParameter("query", from: requestPath)?
            .trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        let country = queryParameter("country", from: requestPath)?
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .lowercased()

        let selectedCountry = country.flatMap { Self.appStoreCountries.contains($0) ? $0 : nil }

        guard query.count >= 2 else {
            return HTTPResponse.jsonObject(
                status: 200,
                reason: "OK",
                object: ["ok": false, "error": "Иконка не найдена"]
            )
        }

        do {
            let payload = try findAppStoreIcon(query: query, country: selectedCountry)
            return HTTPResponse.jsonObject(status: 200, reason: "OK", object: payload)
        } catch {
            print("[ProductionServer] Failed to resolve App Store icon: \(error)")
            return HTTPResponse.json(
                status: 500,
                reason: "Internal Server Error",
                body: ["error": error.localizedDescription]
            )
        }
    }

    private func makeSiteIconsResponse(requestPath: String) -> Data {
        let rawURL = queryParameter("url", from: requestPath)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        let title = queryParameter("title", from: requestPath)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        let pageURL = try? resolveOfficialSiteURL(rawURL: rawURL, title: title)
        var candidates = findIconifyBrandIcons(title: title, rawURL: rawURL)

        if let pageURL {
            candidates.append(contentsOf: findDeclaredSiteIcons(pageURL: pageURL).map {
                NetworkIconCandidate(iconURL: $0.iconURL, score: $0.score + 1_200, title: $0.title)
            })
        }
        var seenURLs = Set<String>()
        let results = candidates
            .sorted { $0.score > $1.score }
            .filter { seenURLs.insert($0.iconURL).inserted }
            .prefix(5)
            .map { ["iconUrl": $0.iconURL, "score": $0.score, "title": $0.title] }
        return HTTPResponse.jsonObject(status: 200, reason: "OK", object: ["ok": !results.isEmpty, "results": Array(results)])
    }

    private func findDeclaredSiteIcons(pageURL: URL) -> [NetworkIconCandidate] {
        do {
            let (data, response) = try fetchURL(pageURL, userAgent: Self.appStoreUserAgent, maxBytes: 1_000_000)
            let html = String(decoding: data, as: UTF8.self)
            let siteTitle = pageIconTitle(html: html, fallbackURL: response.url)
            var candidates: [NetworkIconCandidate] = []
            var seenURLs = Set<String>()
            let tags = captureMatches(pattern: #"<link\b[^>]*>"#, in: html, captureGroup: 0)
            for tag in tags {
                guard let rel = firstCapture(pattern: #"\brel\s*=\s*[\"']([^\"']+)[\"']"#, in: tag)?.lowercased(),
                      let href = firstCapture(pattern: #"\bhref\s*=\s*[\"']([^\"']+)[\"']"#, in: tag),
                      rel.contains("apple-touch-icon") || rel.contains("manifest") || rel.split(separator: " ").contains("icon") || rel.contains("shortcut icon"),
                      let iconURL = URL(string: href, relativeTo: response.url)?.absoluteURL.absoluteString else { continue }
                if rel.contains("manifest") || iconURL.lowercased().contains(".webmanifest") {
                    if let manifestURL = URL(string: iconURL) {
                        candidates.append(contentsOf: findManifestSiteIcons(manifestURL: manifestURL))
                    }
                    continue
                }
                let sizes = captureMatches(pattern: #"(\d+)x\d+"#, in: tag).compactMap(Int.init)
                let sizeScore = min(sizes.max() ?? 0, 512) / 4
                let score = (rel.contains("apple-touch-icon") ? 500 : iconURL.lowercased().contains(".svg") ? 410 : 260) + sizeScore
                if seenURLs.insert(iconURL).inserted {
                    candidates.append(NetworkIconCandidate(iconURL: iconURL, score: score, title: siteTitle))
                }
            }
            return Array(candidates.sorted { $0.score > $1.score }.prefix(2))
        } catch {
            return []
        }
    }

    private func findManifestSiteIcons(manifestURL: URL) -> [NetworkIconCandidate] {
        guard let (data, response) = try? fetchURL(manifestURL, userAgent: Self.appStoreUserAgent, maxBytes: 300_000),
              let payload = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let icons = payload["icons"] as? [[String: Any]] else {
            return []
        }

        return icons.compactMap { icon in
            guard let source = icon["src"] as? String,
                  let iconURL = URL(string: source, relativeTo: response.url)?.absoluteURL.absoluteString else {
                return nil
            }
            let sizes = (icon["sizes"] as? String ?? "").split(separator: " ").compactMap { size -> Int? in
                Int(size.split(separator: "x").first ?? "")
            }
            let largestSize = sizes.max() ?? 0
            guard largestSize == 0 || largestSize >= 96 else { return nil }
            return NetworkIconCandidate(
                iconURL: iconURL,
                score: largestSize >= 192 ? 460 : 360,
                title: response.url?.host ?? "Сайт"
            )
        }
    }

    private func findIconifyBrandIcons(title: String, rawURL: String) -> [NetworkIconCandidate] {
        let queries = networkIconSearchQueries(title: title, rawURL: rawURL)
        var iconNames = Set<String>()
        for query in queries {
            guard let encodedQuery = query.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed),
                  let searchURL = URL(string: "https://api.iconify.design/search?query=\(encodedQuery)&prefixes=simple-icons,logos,fa6-brands,skill-icons,devicon&limit=32"),
                  let (data, _) = try? fetchURL(searchURL, userAgent: Self.appStoreUserAgent, maxBytes: 300_000),
                  let payload = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                  let icons = payload["icons"] as? [String] else { continue }
            iconNames.formUnion(icons)
        }

        let normalizedQueries = queries.map(normalizeNetworkIconQuery).filter { !$0.isEmpty }
        return iconNames.compactMap { name in
            let score = iconifyBrandScore(name: name, normalizedQueries: normalizedQueries)
            guard score >= 420 else { return nil }
            return NetworkIconCandidate(
                iconURL: "https://api.iconify.design/\(name).svg",
                score: score,
                title: iconifyIconTitle(name)
            )
        }
        .sorted { $0.score > $1.score }
        .prefix(3)
        .map { $0 }
    }

    private func networkIconSearchQueries(title: String, rawURL: String) -> [String] {
        let hostname = normalizedHTTPURL(rawURL)?.host?
            .replacingOccurrences(of: "www.", with: "", options: [.anchored, .caseInsensitive]) ?? ""
        let titleParts = title.split(whereSeparator: { $0.isWhitespace || "._-/".contains($0) })
            .map(String.init)
            .filter { isUsefulNetworkIconTerm($0) }
        let normalizedTitle = title.replacingOccurrences(of: #"[._\-/]+"#, with: " ", options: .regularExpression)
            .replacingOccurrences(of: #"\s+"#, with: " ", options: .regularExpression)
            .trimmingCharacters(in: .whitespacesAndNewlines)
        let domainParts = hostname.split(separator: ".").map(String.init).filter { isUsefulNetworkIconTerm($0) }
        var seen = Set<String>()
        let candidates = [title.count >= 3 ? title : "", normalizedTitle.count >= 3 ? normalizedTitle : "", titleParts.prefix(2).joined(separator: " ")] + titleParts + domainParts
        return candidates
            .filter { !$0.isEmpty && seen.insert($0.lowercased()).inserted }
            .prefix(6)
            .map { $0 }
    }

    private func normalizedHTTPURL(_ rawURL: String) -> URL? {
        let value = rawURL.hasPrefix("http://") || rawURL.hasPrefix("https://") ? rawURL : rawURL.isEmpty ? "" : "https://\(rawURL)"
        guard let url = URL(string: value), let scheme = url.scheme, ["http", "https"].contains(scheme) else { return nil }
        return url
    }

    private func iconifyBrandScore(name: String, normalizedQueries: [String]) -> Int {
        let iconName = normalizeNetworkIconQuery(String(name.split(separator: ":").last ?? ""))
        let queryScore = normalizedQueries.map { query -> Int in
            if iconName == query { return 1000 }
            if query.count < 4 { return 0 }
            if iconName.hasPrefix(query) || query.hasPrefix(iconName) { return 820 }
            if iconName.contains(query) || query.contains(iconName) { return 650 }
            return 0
        }.max() ?? 0
        let collectionBonus = name.hasPrefix("logos:") ? 80 : name.hasPrefix("simple-icons:") ? 60 : 0
        return queryScore + collectionBonus
    }

    private func normalizeNetworkIconQuery(_ value: String) -> String {
        value.lowercased().unicodeScalars
            .filter { CharacterSet.alphanumerics.contains($0) }
            .map(String.init)
            .joined()
    }

    private func isUsefulNetworkIconTerm(_ value: String) -> Bool {
        let normalized = normalizeNetworkIconQuery(value)
        let genericTerms: Set<String> = ["app", "biz", "com", "edu", "gov", "info", "io", "me", "mobi", "mos", "net", "org", "pro", "ru", "su", "tv", "uk", "us", "www"]
        return normalized.count >= 4 && !genericTerms.contains(normalized)
    }

    private func pageIconTitle(html: String, fallbackURL: URL?) -> String {
        let title = firstCapture(pattern: #"<title[^>]*>([^<]+)</title>"#, in: html)
            ?? fallbackURL?.host
            ?? "Сайт"
        return title.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private func iconifyIconTitle(_ name: String) -> String {
        name.split(separator: ":").last?
            .split(whereSeparator: { $0 == "-" || $0 == "_" })
            .map { $0.prefix(1).uppercased() + $0.dropFirst() }
            .joined(separator: " ") ?? name
    }

    private func resolveOfficialSiteURL(rawURL: String, title: String) throws -> URL {
        let normalized = rawURL.hasPrefix("http://") || rawURL.hasPrefix("https://") ? rawURL : rawURL.isEmpty ? "" : "https://\(rawURL)"
        if let suppliedURL = URL(string: normalized), let scheme = suppliedURL.scheme, ["http", "https"].contains(scheme) {
            return suppliedURL
        }

        guard !title.isEmpty,
              let searchURL = URL(string: "https://api.duckduckgo.com/?q=\(title.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? title)&format=json&no_html=1") else {
            throw AppStoreIconError.invalidSearchURL
        }
        let (data, _) = try fetchURL(searchURL, userAgent: Self.appStoreUserAgent, maxBytes: 300_000)
        let payload = try JSONSerialization.jsonObject(with: data) as? [String: Any]
        guard let resultURL = payload?["AbstractURL"] as? String,
              let officialURL = URL(string: resultURL),
              let scheme = officialURL.scheme,
              ["http", "https"].contains(scheme) else {
            throw AppStoreIconError.invalidResponse
        }
        return officialURL
    }

    private func makeSearchSuggestionsResponse(requestPath: String) -> Data {
        let query = queryParameter("q", from: requestPath)?
            .trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        let engine = AppSettingsCodec.normalizedSearchEngine(queryParameter("engine", from: requestPath))

        guard !query.isEmpty else {
            return HTTPResponse.jsonObject(
                status: 200,
                reason: "OK",
                object: ["suggestions": []]
            )
        }

        do {
            let suggestions = try fetchSearchSuggestions(engine: engine, query: query)
            return HTTPResponse.jsonObject(
                status: 200,
                reason: "OK",
                object: ["suggestions": suggestions]
            )
        } catch {
            print("[ProductionServer] Failed to fetch search suggestions: \(error)")
            return HTTPResponse.jsonObject(
                status: 200,
                reason: "OK",
                object: ["suggestions": []]
            )
        }
    }

    private func fetchSearchSuggestions(engine: String, query: String) throws -> [String] {
        guard let url = makeSearchSuggestionsURL(engine: engine, query: query) else {
            return []
        }

        let (data, response) = try fetchURL(
            url,
            userAgent: "Mozilla/5.0 Launey/\(Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "unknown")",
            maxBytes: 262_144
        )
        guard (200..<300).contains(response.statusCode) else {
            return []
        }

        let payload = try JSONSerialization.jsonObject(with: data)
        let rawSuggestions: [Any]

        if engine == "duckduckgo", let entries = payload as? [[String: Any]] {
            rawSuggestions = entries.compactMap { $0["phrase"] }
        } else if let entries = payload as? [Any], entries.count > 1,
                  let suggestions = entries[1] as? [Any] {
            rawSuggestions = suggestions
        } else {
            rawSuggestions = []
        }

        return rawSuggestions
            .compactMap { $0 as? String }
            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }
            .prefix(6)
            .map { $0 }
    }

    private func makeSearchSuggestionsURL(engine: String, query: String) -> URL? {
        let baseURL: String
        let queryName: String
        var extraItems: [URLQueryItem] = []

        switch engine {
        case "yandex":
            baseURL = "https://suggest.yandex.ru/suggest-ya.cgi"
            queryName = "part"
            extraItems = [URLQueryItem(name: "v", value: "4")]
        case "duckduckgo":
            baseURL = "https://duckduckgo.com/ac/"
            queryName = "q"
        case "bing":
            baseURL = "https://api.bing.com/osjson.aspx"
            queryName = "query"
        default:
            baseURL = "https://suggestqueries.google.com/complete/search"
            queryName = "q"
            extraItems = [URLQueryItem(name: "client", value: "firefox")]
        }

        var components = URLComponents(string: baseURL)
        components?.queryItems = extraItems + [URLQueryItem(name: queryName, value: query)]
        return components?.url
    }

    private func makeSettingsResponse() -> Data {
        do {
            let settings = try settingsStore.load()
            let payload = try JSONEncoder().encode(settings)
            return HTTPResponse.raw(
                status: 200,
                reason: "OK",
                headers: [
                    "Content-Type": "application/json; charset=utf-8",
                    "Content-Length": "\(payload.count)",
                    "Cache-Control": "no-cache",
                ],
                body: payload
            )
        } catch {
            print("[ProductionServer] Failed to load settings: \(error)")
            return HTTPResponse.json(
                status: 500,
                reason: "Internal Server Error",
                body: ["error": "Failed to load settings"]
            )
        }
    }

    private func makeSaveSettingsResponse(body: Data) -> Data {
        do {
            let settings = try AppSettingsCodec.decode(body)
            try settingsStore.save(settings)

            let payload = try JSONEncoder().encode(settings)
            return HTTPResponse.raw(
                status: 200,
                reason: "OK",
                headers: [
                    "Content-Type": "application/json; charset=utf-8",
                    "Content-Length": "\(payload.count)",
                    "Cache-Control": "no-cache",
                ],
                body: payload
            )
        } catch let error as SettingsError {
            return HTTPResponse.json(
                status: 400,
                reason: "Bad Request",
                body: ["error": error.localizedDescription]
            )
        } catch {
            print("[ProductionServer] Failed to save settings: \(error)")
            return HTTPResponse.json(
                status: 500,
                reason: "Internal Server Error",
                body: ["error": "Failed to save settings"]
            )
        }
    }

    private func makeRuntimeFileResponse(
        requestedPath: String,
        urlPrefix: String,
        directoryResolver: () throws -> URL,
        requestHeaders: [String: String] = [:]
    ) -> Data {
        do {
            let directoryURL = try directoryResolver()
            guard let fileURL = resolveRuntimeFileURL(
                requestedPath: requestedPath,
                urlPrefix: urlPrefix,
                directoryURL: directoryURL
            ) else {
                return HTTPResponse.text(status: 404, reason: "Not Found", body: "Not Found")
            }

            return HTTPResponse.file(fileURL: fileURL, requestHeaders: requestHeaders)
        } catch {
            print("[ProductionServer] Failed to serve runtime file: \(error)")
            return HTTPResponse.json(
                status: 500,
                reason: "Internal Server Error",
                body: ["error": "Failed to read runtime file"]
            )
        }
    }

    private func findAppStoreIcon(query: String, country: String?) throws -> [String: Any] {
        let countries = country.map { [$0] } ?? Self.appStoreCountries

        // Store availability differs by region and a VPN/proxy can leave one
        // country endpoint hanging. Query regions independently: one failure
        // must not prevent the remaining stores from returning usable icons.
        let group = DispatchGroup()
        let resultLock = NSLock()
        var payloads: [String: [String: Any]] = [:]

        for countryCode in countries {
            group.enter()
            DispatchQueue.global(qos: .userInitiated).async { [weak self] in
                defer { group.leave() }
                guard let self,
                      let payload = try? self.findAppStoreIconsByCountry(query: query, country: countryCode),
                      (payload["ok"] as? Bool) == true else {
                    return
                }

                resultLock.lock()
                payloads[countryCode] = payload
                resultLock.unlock()
            }
        }

        _ = group.wait(timeout: .now() + Self.appStoreRequestTimeout + 1)

        for countryCode in countries {
            resultLock.lock()
            let payload = payloads[countryCode]
            resultLock.unlock()
            if let payload {
                return payload
            }
        }
        return ["ok": false, "error": "Иконка не найдена в App Store"]
    }

    private func findAppStoreIconsByCountry(query: String, country: String) throws -> [String: Any] {
        guard let searchURL = makeAppStoreSearchURL(query: query, country: country) else {
            throw AppStoreIconError.invalidSearchURL
        }

        let (data, _) = try fetchURL(searchURL, userAgent: nil, timeout: Self.appStoreRequestTimeout)
        let searchPayload = try JSONDecoder().decode(AppStoreSearchPayload.self, from: data)

        let relevantCandidates = (searchPayload.results ?? [])
            .map { app in (app: app, score: appStoreRelevanceScore(query: query, app: app)) }
            .filter { $0.score >= Self.minimumAppStoreRelevanceScore && $0.app.trackViewUrl?.isEmpty == false }
            .sorted { $0.score > $1.score }
            .prefix(15)

        guard !relevantCandidates.isEmpty else {
            return ["ok": false, "error": "Иконка не найдена в App Store"]
        }

        var results: [AppStoreResolvedIcon] = []
        for candidate in relevantCandidates {
            guard let appURL = candidate.app.trackViewUrl,
                  let iconURL = appStoreArtworkURL(for: candidate.app) else {
                continue
            }

            results.append(
                AppStoreResolvedIcon(
                    title: candidate.app.trackName ?? query,
                    appURL: appURL,
                    iconURL: iconURL,
                    country: country,
                    matchedName: candidate.app.trackName ?? "",
                    bundleId: candidate.app.bundleId ?? "",
                    score: candidate.score
                )
            )
        }

        var seenApps = Set<String>()
        var seenArtwork = Set<String>()
        let uniqueResults = results.filter { result in
            let appKey = result.bundleId.isEmpty ? result.appURL : appStoreProductKey(result.bundleId)
            let artworkKey = appStoreArtworkKey(result.iconURL)
            guard !seenApps.contains(appKey), !seenArtwork.contains(artworkKey) else {
                return false
            }
            seenApps.insert(appKey)
            seenArtwork.insert(artworkKey)
            return true
        }

        guard let first = uniqueResults.first else {
            return ["ok": false, "error": "Иконка не найдена в App Store"]
        }

        return [
            "ok": true,
            "title": first.title,
            "appUrl": first.appURL,
            "iconUrl": first.iconURL,
            "country": first.country,
            "matchedName": first.matchedName,
            "score": first.score,
            "results": uniqueResults.map(\.json),
        ]
    }

    private func appStoreArtworkURL(for app: AppStoreSearchResult) -> String? {
        let artworkURL = app.artworkUrl512 ?? app.artworkUrl100 ?? app.artworkUrl60
        guard let artworkURL, !artworkURL.isEmpty else {
            return nil
        }

        return normalizeMzstaticIconSize(artworkURL)
    }

    private func makeAppStoreSearchURL(query: String, country: String) -> URL? {
        var components = URLComponents(string: "https://itunes.apple.com/search")
        components?.queryItems = [
            URLQueryItem(name: "term", value: query),
            URLQueryItem(name: "country", value: country),
            URLQueryItem(name: "media", value: "software"),
            URLQueryItem(name: "entity", value: "software"),
            URLQueryItem(name: "limit", value: "15"),
        ]
        return components?.url
    }

    private func appStoreRelevanceScore(query: String, app: AppStoreSearchResult) -> Int {
        let normalizedQuery = normalizeForMatch(query)
        let track = normalizeForMatch(app.trackName)
        let seller = normalizeForMatch(app.sellerName)
        let bundle = normalizeForMatch(app.bundleId)

        guard !normalizedQuery.isEmpty else {
            return 0
        }

        var score = 0
        score += fieldScore(query: normalizedQuery, value: track, exact: 120, startsWith: 95, includes: 65)
        score += fieldScore(query: normalizedQuery, value: seller, exact: 40, startsWith: 28, includes: 14)
        score += fieldScore(query: normalizedQuery, value: bundle, exact: 42, startsWith: 30, includes: 18)

        if track.contains("studio") && normalizedQuery == "youtube" {
            score -= 55
        }

        if track.contains("music") && !normalizedQuery.contains("music") {
            score -= 18
        }

        return max(score, 0)
    }

    private func fieldScore(
        query: String,
        value: String,
        exact: Int,
        startsWith: Int,
        includes: Int
    ) -> Int {
        if value.isEmpty {
            return 0
        }

        if value == query {
            return exact
        }

        if value.hasPrefix(query) {
            return startsWith
        }

        if value.contains(query) {
            return includes
        }

        return 0
    }

    private func normalizeForMatch(_ value: String?) -> String {
        guard let value else {
            return ""
        }

        return value
            .lowercased()
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .replacingOccurrences(of: "ё", with: "е")
            .replacingOccurrences(of: #"[^\p{L}\p{N}\s]+"#, with: " ", options: .regularExpression)
            .replacingOccurrences(of: #"\s+"#, with: " ", options: .regularExpression)
    }

    private func parseAppIconFromAppPage(_ appURL: String) throws -> String? {
        guard let url = URL(string: appURL) else {
            throw AppStoreIconError.invalidAppURL
        }

        do {
            let (data, _) = try fetchURL(url, userAgent: Self.appStoreUserAgent)
            guard let html = String(data: data, encoding: .utf8) else {
                return nil
            }

            let candidates = collectMzstaticIconCandidates(from: html)
            return pickBestIconCandidate(candidates)
        } catch {
            return nil
        }
    }

    private func collectMzstaticIconCandidates(from html: String) -> [String] {
        var candidates = Set<String>()

        for value in captureMatches(
            pattern: #"<meta[^>]+(?:property|name)=["'](?:og:image|twitter:image)["'][^>]+content=["']([^"']+)["'][^>]*>"#,
            in: html
        ) {
            candidates.insert(value)
        }

        for rawJSON in captureMatches(
            pattern: #"<script[^>]+type=["']application/ld\+json["'][^>]*>([\s\S]*?)</script>"#,
            in: html
        ) {
            collectJSONLDImageCandidates(from: rawJSON, into: &candidates)
        }

        for value in captureMatches(
            pattern: #"https?://[^"' )]+mzstatic[^"' )]+"#,
            in: html,
            captureGroup: 0
        ) {
            candidates.insert(value)
        }

        return candidates
            .filter { $0.contains("mzstatic.com") }
            .map { $0.replacingOccurrences(of: "\\/", with: "/") }
    }

    private func collectJSONLDImageCandidates(from rawJSON: String, into candidates: inout Set<String>) {
        guard let data = rawJSON.data(using: .utf8),
              let parsed = try? JSONSerialization.jsonObject(with: data) else {
            return
        }

        collectJSONLDImageCandidates(from: parsed, into: &candidates)
    }

    private func collectJSONLDImageCandidates(from value: Any, into candidates: inout Set<String>) {
        if let payload = value as? [String: Any] {
            if let image = payload["image"] as? String {
                candidates.insert(image)
            } else if let images = payload["image"] as? [Any] {
                for image in images {
                    collectJSONLDImageCandidates(from: image, into: &candidates)
                }
            } else if let imageObject = payload["image"] {
                collectJSONLDImageCandidates(from: imageObject, into: &candidates)
            }

            for nestedValue in payload.values {
                if nestedValue is [String: Any] || nestedValue is [Any] {
                    collectJSONLDImageCandidates(from: nestedValue, into: &candidates)
                }
            }
            return
        }

        if let values = value as? [Any] {
            for nestedValue in values {
                collectJSONLDImageCandidates(from: nestedValue, into: &candidates)
            }
        }
    }

    private func pickBestIconCandidate(_ candidates: [String]) -> String? {
        guard !candidates.isEmpty else {
            return nil
        }

        let sorted = candidates
            .map { (url: $0, score: appStoreIconScore($0)) }
            .sorted { $0.score > $1.score }

        return normalizeMzstaticIconSize(sorted.first?.url)
    }

    private func appStoreIconScore(_ url: String) -> Double {
        var score = 0.0
        let lower = url.lowercased()

        if lower.contains("400x400") {
            score += 10
        }

        if lower.contains(".webp") {
            score += 4
        } else if lower.contains(".png") {
            score += 3
        }

        if lower.contains("/image/thumb/") {
            score += 2
        }

        if let size = firstCapture(pattern: #"(\d{2,4})x(\d{2,4})bb"#, in: lower),
           let width = Double(size) {
            score += width / 100
        }

        return score
    }

    private func normalizeMzstaticIconSize(_ url: String?) -> String? {
        guard let url else {
            return nil
        }

        return url.replacingOccurrences(
            of: #"/(?:100|120|180|512)x(?:100|120|180|512)bb(?:-\d+)?(?=\.)"#,
            with: "/400x400bb-75",
            options: .regularExpression
        )
    }

    private func appStoreArtworkKey(_ url: String) -> String {
        guard let components = URLComponents(string: url) else {
            return url
        }

        return components.path
            .replacingOccurrences(
                of: #"/(?:100|120|180|400|512)x(?:100|120|180|400|512)bb(?:-\d+)?(?=\.)"#,
                with: "/artwork",
                options: .regularExpression
            )
            .replacingOccurrences(of: #"\.(?:webp|png|jpe?g)$"#, with: "", options: .regularExpression)
    }

    private func appStoreProductKey(_ bundleId: String) -> String {
        bundleId.replacingOccurrences(of: #"[A-Z]{2}$"#, with: "", options: .regularExpression)
    }

    private func resolveStaticFile(for requestedPath: String, webRoot: URL) -> URL? {
        let indexURL = webRoot.appendingPathComponent("index.html")

        if requestedPath == "/" {
            return indexURL
        }

        let relativePath = String(requestedPath.dropFirst())
        let candidateURL = webRoot.appendingPathComponent(relativePath)
        if fileExists(at: candidateURL) {
            return candidateURL
        }

        return indexURL
    }

    private func resolveWebRoot() throws -> URL {
        let fileManager = FileManager.default

        if let resourcesURL = Bundle.main.resourceURL {
            let bundledWebURL = resourcesURL.appendingPathComponent("web", isDirectory: true)
            if fileManager.fileExists(atPath: bundledWebURL.path) {
                print("[ProductionServer] Using bundled Resources/web at \(bundledWebURL.path)")
                return bundledWebURL
            }
        }

        throw NSError(
            domain: "Launey.ProductionWebServer",
            code: 1,
            userInfo: [
                NSLocalizedDescriptionKey: "Missing production web root at Resources/web."
            ]
        )
    }

    private func fileExists(at url: URL) -> Bool {
        FileManager.default.fileExists(atPath: url.path) && !url.hasDirectoryPath
    }

    private func sanitizePath(_ rawPath: String) -> String? {
        guard let components = URLComponents(string: rawPath) else {
            return nil
        }

        let path = components.path.isEmpty ? "/" : components.path

        if path.contains("..") || path.contains("\\") || path.contains("\0") {
            return nil
        }

        return path
    }

    private func queryParameter(_ name: String, from rawPath: String) -> String? {
        let absolutePath = rawPath.hasPrefix("/")
            ? "http://localhost\(rawPath)"
            : rawPath
        guard let components = URLComponents(string: absolutePath) else {
            return nil
        }

        return components.queryItems?.first { $0.name == name }?.value
    }

    private func fetchURL(
        _ url: URL,
        userAgent: String?,
        maxBytes: Int? = nil,
        timeout: TimeInterval? = nil
    ) throws -> (Data, HTTPURLResponse) {
        let requestTimeout = timeout ?? Self.externalRequestTimeout
        var request = URLRequest(url: url)
        request.timeoutInterval = requestTimeout
        request.cachePolicy = .reloadIgnoringLocalAndRemoteCacheData
        if let userAgent {
            request.setValue(userAgent, forHTTPHeaderField: "User-Agent")
        }

        let semaphore = DispatchSemaphore(value: 0)
        let resultBox = DownloadResultBox()
        let configuration = URLSessionConfiguration.ephemeral
        configuration.timeoutIntervalForRequest = requestTimeout
        configuration.timeoutIntervalForResource = requestTimeout
        let session = URLSession(configuration: configuration)

        let task = session.dataTask(with: request) { data, response, error in
            defer { semaphore.signal() }

            if let error {
                resultBox.store(.failure(error))
                return
            }

            guard let data, let response else {
                resultBox.store(.failure(AppStoreIconError.networkFailed))
                return
            }

            resultBox.store(.success((data, response)))
        }
        task.resume()
        // URLSession normally honours its request timeout, but a broken VPN or
        // proxy can leave the task without a completion callback. Never let a
        // single external icon lookup keep the local HTTP connection open.
        guard semaphore.wait(timeout: .now() + requestTimeout + 1) == .success else {
            task.cancel()
            session.invalidateAndCancel()
            throw AppStoreIconError.networkFailed
        }
        session.invalidateAndCancel()

        guard let result = resultBox.load() else {
            throw AppStoreIconError.networkFailed
        }

        let (data, response) = try result.get()
        guard let httpResponse = response as? HTTPURLResponse else {
            throw AppStoreIconError.invalidResponse
        }

        guard (200..<300).contains(httpResponse.statusCode) else {
            throw AppStoreIconError.networkFailed
        }

        if let maxBytes, data.count > maxBytes {
            throw AppStoreIconError.invalidResponse
        }

        return (data, httpResponse)
    }

    private func captureMatches(
        pattern: String,
        in text: String,
        captureGroup: Int = 1
    ) -> [String] {
        guard let regex = try? NSRegularExpression(pattern: pattern, options: [.caseInsensitive]) else {
            return []
        }

        let range = NSRange(text.startIndex..<text.endIndex, in: text)
        return regex.matches(in: text, range: range).compactMap { match in
            guard match.numberOfRanges > captureGroup,
                  let matchRange = Range(match.range(at: captureGroup), in: text) else {
                return nil
            }

            return String(text[matchRange])
        }
    }

    private func firstCapture(pattern: String, in text: String, captureGroup: Int = 1) -> String? {
        captureMatches(pattern: pattern, in: text, captureGroup: captureGroup).first
    }

    private func resolveRuntimeFileURL(
        requestedPath: String,
        urlPrefix: String,
        directoryURL: URL
    ) -> URL? {
        guard let relativePath = validatedRuntimeRelativePath(
            requestedPath: requestedPath,
            urlPrefix: urlPrefix
        ) else {
            return nil
        }

        let candidateURL = directoryURL.appendingPathComponent(relativePath)
        let standardizedDirectory = directoryURL.standardizedFileURL.path
        let standardizedCandidate = candidateURL.standardizedFileURL.path

        guard standardizedCandidate.hasPrefix(standardizedDirectory + "/") else {
            return nil
        }

        return fileExists(at: candidateURL) ? candidateURL : nil
    }

    private func isPotentiallyValidRuntimePath(_ requestedPath: String, urlPrefix: String) -> Bool {
        validatedRuntimeRelativePath(requestedPath: requestedPath, urlPrefix: urlPrefix) != nil
    }

    private func validatedRuntimeRelativePath(
        requestedPath: String,
        urlPrefix: String
    ) -> String? {
        guard requestedPath.hasPrefix(urlPrefix) else {
            return nil
        }

        let relativePath = String(requestedPath.dropFirst(urlPrefix.count))
        guard !relativePath.isEmpty else {
            return nil
        }

        if relativePath.hasPrefix("/") || relativePath.contains("..") || relativePath.contains("\\") {
            return nil
        }

        return relativePath
    }

    private func parseDeleteIconPath(from body: Data) throws -> String {
        let object: Any
        do {
            object = try JSONSerialization.jsonObject(with: body)
        } catch {
            throw SettingsError.invalidJSON
        }

        guard let payload = object as? [String: Any],
              let path = payload["path"] as? String else {
            throw SettingsError.invalidPayload
        }

        return path
    }

    private func buildExport(from body: Data) throws -> [String: Any] {
        let object: Any
        do {
            object = try JSONSerialization.jsonObject(with: body)
        } catch {
            throw ExportError.invalidJSON
        }

        guard let payload = object as? [String: Any],
              let rawSpaces = payload["spaces"] as? [Any],
              let rawSettings = payload["settings"] as? [String: Any] else {
            throw ExportError.invalidPayload
        }

        let settingsData = try JSONSerialization.data(withJSONObject: rawSettings)
        let settings: AppSettings
        do {
            settings = try AppSettingsCodec.decode(settingsData)
        } catch {
            throw ExportError.invalidPayload
        }

        var warnings: [String] = []
        var localIconPaths = Set<String>()
        var localBackgroundPaths = Set<String>()
        let spaces = sanitizeExportSpaces(
            rawSpaces,
            warnings: &warnings,
            localIconPaths: &localIconPaths,
            localBackgroundPaths: &localBackgroundPaths
        )

        collectLocalBackgroundPath(from: settings.background, into: &localBackgroundPaths)

        let activeSpaceId = (payload["activeSpaceId"] as? String)?
            .trimmingCharacters(in: .whitespacesAndNewlines)
        let resolvedActiveSpaceId = activeSpaceId?.isEmpty == false
            ? activeSpaceId!
            : (spaces.first?["id"] as? String ?? "main")

        let settingsJSON = try JSONSerialization.jsonObject(with: JSONEncoder().encode(settings))
        let iconAssets = readIconAssets(paths: localIconPaths, warnings: &warnings)
        let backgroundAssets = readBackgroundAssets(paths: localBackgroundPaths, warnings: &warnings)

        var export: [String: Any] = [
            "version": 1,
            "app": "Launey",
            "exportedAt": ISO8601DateFormatter.launeyExport.string(from: Date()),
            "settings": settingsJSON,
            "spaces": spaces,
            "activeSpaceId": resolvedActiveSpaceId,
            "assets": ["icons": iconAssets, "backgrounds": backgroundAssets],
        ]

        if !warnings.isEmpty {
            export["warnings"] = warnings
        }

        return export
    }

    private func parseImport(from body: Data) throws -> (
        spaces: [[String: Any]],
        activeSpaceId: String,
        settings: AppSettings,
        assets: [RestoredAsset],
        iconCount: Int,
        backgroundCount: Int,
        warnings: [String]
    ) {
        let object: Any
        do {
            object = try JSONSerialization.jsonObject(with: body)
        } catch {
            throw ImportError.invalidJSON
        }

        guard let request = object as? [String: Any],
              let file = request["file"] as? [String: Any],
              file["app"] as? String == "Launey",
              file["version"] is NSNumber,
              let rawSpaces = file["spaces"] as? [Any],
              let activeSpaceId = file["activeSpaceId"] as? String,
              !activeSpaceId.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
              let rawSettings = file["settings"] as? [String: Any] else {
            throw ImportError.invalidPayload
        }

        let settingsData: Data
        do {
            settingsData = try JSONSerialization.data(withJSONObject: rawSettings)
        } catch {
            throw ImportError.invalidPayload
        }

        let settings: AppSettings
        do {
            settings = try AppSettingsCodec.decode(settingsData)
        } catch {
            throw ImportError.invalidPayload
        }

        let spaces = sanitizeImportedSpaces(rawSpaces)
        let importedAssets = try parseImportedAssets(file["assets"])
        let warnings = (file["warnings"] as? [Any])?
            .compactMap { $0 as? String } ?? []

        return (
            spaces: spaces,
            activeSpaceId: activeSpaceId,
            settings: settings,
            assets: importedAssets.assets,
            iconCount: importedAssets.iconCount,
            backgroundCount: importedAssets.backgroundCount,
            warnings: warnings
        )
    }

    private func sanitizeImportedSpaces(_ values: [Any]) -> [[String: Any]] {
        values.compactMap { value in
            guard let payload = value as? [String: Any],
                  let id = payload["id"] as? String,
                  let title = payload["title"] as? String,
                  let rawItems = payload["items"] as? [Any] else {
                return nil
            }

            let items = rawItems.compactMap(sanitizeImportedItem)
            var space: [String: Any] = [
                "id": id,
                "title": title,
                "items": items,
            ]

            if let background = payload["background"] as? [String: Any] {
                space["background"] = background
            }

            return space
        }
    }

    private func sanitizeImportedItem(_ value: Any) -> [String: Any]? {
        guard let payload = value as? [String: Any],
              let type = payload["type"] as? String,
              let id = payload["id"] as? String,
              let title = payload["title"] as? String else {
            return nil
        }

        if type == "url" {
            guard let url = payload["url"] as? String else {
                return nil
            }

            var item: [String: Any] = [
                "type": "url",
                "id": id,
                "title": title,
                "url": url,
                "icon": payload["icon"] as? String ?? "",
                "addFrame": payload["addFrame"] as? Bool ?? true,
            ]

            if let accent = payload["accent"] as? String {
                item["accent"] = accent
            }
            if let bundleId = payload["appStoreBundleId"] as? String {
                item["appStoreBundleId"] = bundleId
            }
            if let customization = sanitizeIconCustomization(payload["iconCustomization"]) {
                item["iconCustomization"] = customization
            }
            if let restoreOrigin = sanitizeRestoreOrigin(payload["restoreOrigin"]) {
                item["restoreOrigin"] = restoreOrigin
            }
            return item
        }

        if type == "folder", let rawItems = payload["items"] as? [Any] {
            let items = rawItems.compactMap { value -> [String: Any]? in
                guard let item = sanitizeImportedItem(value),
                      item["type"] as? String == "url" else {
                    return nil
                }
                return item
            }

            var folder: [String: Any] = [
                "type": "folder",
                "id": id,
                "title": title,
                "icon": payload["icon"] as? String ?? "",
                "items": items,
            ]
            if let accent = payload["accent"] as? String {
                folder["accent"] = accent
            }
            return folder
        }

        return nil
    }

    private func parseImportedAssets(_ assetsValue: Any?) throws -> (
        assets: [RestoredAsset],
        iconCount: Int,
        backgroundCount: Int
    ) {
        guard let assetsValue else {
            return ([], 0, 0)
        }
        guard let assets = assetsValue as? [String: Any] else {
            throw ImportError.invalidPayload
        }

        let icons = try parseImportedAssetGroup(assets["icons"])
        let backgrounds = try parseImportedAssetGroup(assets["backgrounds"])
        return (icons + backgrounds, icons.count, backgrounds.count)
    }

    private func parseImportedAssetGroup(_ value: Any?) throws -> [RestoredAsset] {
        guard let value else { return [] }
        guard let entries = value as? [String: Any] else {
            throw ImportError.invalidPayload
        }

        return try entries.map { path, value in
            guard let payload = value as? [String: Any],
                  payload["mimeType"] is String,
                  let encodedData = payload["data"] as? String,
                  let data = Data(base64Encoded: encodedData) else {
                throw ImportError.invalidPayload
            }

            let fileURL = try importDestinationURL(for: path)
            return RestoredAsset(fileURL: fileURL, data: data)
        }
    }

    private func importDestinationURL(for path: String) throws -> URL {
        let directoryURL: URL
        let prefix: String

        if path.hasPrefix("/user-icons/") {
            directoryURL = try LauneyStoragePaths.userIconsDirectory()
            prefix = "/user-icons/"
        } else if path.hasPrefix("/icon-cache/") {
            directoryURL = try LauneyStoragePaths.iconCacheDirectory()
            prefix = "/icon-cache/"
        } else if path.hasPrefix("/user-backgrounds/") {
            directoryURL = try LauneyStoragePaths.userBackgroundsDirectory()
            prefix = "/user-backgrounds/"
        } else {
            throw ImportError.invalidPayload
        }

        guard let relativePath = validatedRuntimeRelativePath(
            requestedPath: path,
            urlPrefix: prefix
        ) else {
            throw ImportError.invalidPayload
        }

        let candidateURL = directoryURL.appendingPathComponent(relativePath).standardizedFileURL
        let resolvedDirectory = directoryURL.resolvingSymlinksInPath().standardizedFileURL.path
        let resolvedCandidate = candidateURL.resolvingSymlinksInPath().standardizedFileURL.path

        guard resolvedCandidate.hasPrefix(resolvedDirectory + "/") else {
            throw ImportError.invalidPayload
        }

        return candidateURL
    }

    private func sanitizeExportSpaces(
        _ values: [Any],
        warnings: inout [String],
        localIconPaths: inout Set<String>,
        localBackgroundPaths: inout Set<String>
    ) -> [[String: Any]] {
        values.compactMap { value in
            guard let payload = value as? [String: Any],
                  let id = payload["id"] as? String,
                  let title = payload["title"] as? String,
                  let rawItems = payload["items"] as? [Any] else {
                return nil
            }

            let items = rawItems.compactMap {
                sanitizeExportItem(
                    $0,
                    warnings: &warnings,
                    localIconPaths: &localIconPaths
                )
            }

            var space: [String: Any] = [
                "id": id,
                "title": title,
                "items": items,
            ]

            if let background = payload["background"] as? [String: Any] {
                space["background"] = background
                collectLocalBackgroundPath(from: background, into: &localBackgroundPaths)
            }

            return space
        }
    }

    private func sanitizeExportItem(
        _ value: Any,
        warnings: inout [String],
        localIconPaths: inout Set<String>
    ) -> [String: Any]? {
        guard let payload = value as? [String: Any],
              let type = payload["type"] as? String,
              let id = payload["id"] as? String,
              let title = payload["title"] as? String else {
            return nil
        }

        if type == "url" {
            guard let url = payload["url"] as? String else {
                return nil
            }

            let icon = normalizeExportIcon(
                payload["icon"] as? String ?? "",
                warnings: &warnings,
                localIconPaths: &localIconPaths
            )
            var item: [String: Any] = [
                "type": "url",
                "id": id,
                "title": title,
                "url": url,
                "icon": icon,
                "addFrame": payload["addFrame"] as? Bool ?? true,
            ]

            if let accent = payload["accent"] as? String {
                item["accent"] = accent
            }
            if let bundleId = payload["appStoreBundleId"] as? String {
                item["appStoreBundleId"] = bundleId
            }
            if let customization = sanitizeIconCustomization(payload["iconCustomization"]) {
                item["iconCustomization"] = customization
            }

            if let restoreOrigin = sanitizeRestoreOrigin(payload["restoreOrigin"]) {
                item["restoreOrigin"] = restoreOrigin
            }

            return item
        }

        if type == "folder", let rawItems = payload["items"] as? [Any] {
            let icon = normalizeExportIcon(
                payload["icon"] as? String ?? "",
                warnings: &warnings,
                localIconPaths: &localIconPaths
            )
            let items = rawItems.compactMap { rawItem -> [String: Any]? in
                guard let item = sanitizeExportItem(
                    rawItem,
                    warnings: &warnings,
                    localIconPaths: &localIconPaths
                ), item["type"] as? String == "url" else {
                    return nil
                }
                return item
            }

            var folder: [String: Any] = [
                "type": "folder",
                "id": id,
                "title": title,
                "icon": icon,
                "items": items,
            ]
            if let accent = payload["accent"] as? String {
                folder["accent"] = accent
            }
            return folder
        }

        return nil
    }

    private func normalizeExportIcon(
        _ value: String,
        warnings: inout [String],
        localIconPaths: inout Set<String>
    ) -> String {
        let icon = value.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !icon.isEmpty, !icon.hasPrefix("blob:") else {
            return ""
        }

        if icon.hasPrefix("/user-icons/") || icon.hasPrefix("/icon-cache/") {
            localIconPaths.insert(icon)
            return icon
        }

        if icon.hasPrefix("http://") || icon.hasPrefix("https://") || icon.hasPrefix("data:image/") {
            do {
                let cachedPath = try cacheIcon(from: icon)
                localIconPaths.insert(cachedPath)
                return cachedPath
            } catch {
                warnings.append("Не удалось закешировать remote icon: \(icon)")
            }
        }

        return icon
    }

    private func readIconAssets(
        paths: Set<String>,
        warnings: inout [String]
    ) -> [String: Any] {
        var assets: [String: Any] = [:]

        for path in paths.sorted() {
            do {
                let directoryURL: URL
                let prefix: String
                if path.hasPrefix("/user-icons/") {
                    directoryURL = try LauneyStoragePaths.userIconsDirectory()
                    prefix = "/user-icons/"
                } else if path.hasPrefix("/icon-cache/") {
                    directoryURL = try LauneyStoragePaths.iconCacheDirectory()
                    prefix = "/icon-cache/"
                } else {
                    continue
                }

                guard let fileURL = resolveRuntimeFileURL(
                    requestedPath: path,
                    urlPrefix: prefix,
                    directoryURL: directoryURL
                ) else {
                    warnings.append("Файл иконки не найден: \(path)")
                    continue
                }

                let data = try Data(contentsOf: fileURL)
                assets[path] = [
                    "mimeType": HTTPMediaType.forExtension(fileURL.pathExtension),
                    "data": data.base64EncodedString(),
                ]
            } catch {
                warnings.append("Не удалось прочитать иконку: \(path)")
            }
        }

        return assets
    }

    private func collectLocalBackgroundPath(
        from background: AppSettings.Background,
        into paths: inout Set<String>
    ) {
        collectLocalBackgroundPath(from: background.value, into: &paths)
    }

    private func collectLocalBackgroundPath(
        from background: [String: Any],
        into paths: inout Set<String>
    ) {
        collectLocalBackgroundPath(from: background["value"] as? String, into: &paths)
    }

    private func collectLocalBackgroundPath(
        from value: String?,
        into paths: inout Set<String>
    ) {
        guard let value, value.hasPrefix("/user-backgrounds/") else { return }
        paths.insert(value)
    }

    private func readBackgroundAssets(
        paths: Set<String>,
        warnings: inout [String]
    ) -> [String: Any] {
        var assets: [String: Any] = [:]

        for path in paths.sorted() {
            do {
                let directoryURL = try LauneyStoragePaths.userBackgroundsDirectory()
                guard let fileURL = resolveRuntimeFileURL(
                    requestedPath: path,
                    urlPrefix: "/user-backgrounds/",
                    directoryURL: directoryURL
                ) else {
                    warnings.append("Файл фона не найден: \(path)")
                    continue
                }

                let data = try Data(contentsOf: fileURL)
                assets[path] = [
                    "mimeType": HTTPMediaType.forExtension(fileURL.pathExtension),
                    "data": data.base64EncodedString(),
                ]
            } catch {
                warnings.append("Не удалось прочитать фон: \(path)")
            }
        }

        return assets
    }

    private func sanitizeRestoreOrigin(_ value: Any?) -> [String: Any]? {
        guard let payload = value as? [String: Any],
              let spaceId = payload["spaceId"] as? String,
              let tileIndex = payload["tileIndex"] as? NSNumber else {
            return nil
        }

        return ["spaceId": spaceId, "tileIndex": tileIndex.intValue]
    }

    private func sanitizeIconCustomization(_ value: Any?) -> [String: Any]? {
        guard let payload = value as? [String: Any],
              let scale = JSONNumber.finite(payload["scale"]),
              let hasBackground = payload["hasBackground"] as? Bool,
              let backgroundColor = payload["backgroundColor"] as? String else {
            return nil
        }

        let color = backgroundColor.range(of: "^#[0-9a-fA-F]{6}$", options: .regularExpression) != nil
            ? backgroundColor
            : "#00FFF4"
        let volumePlacement = payload["volumePlacement"] as? String
        let version = JSONNumber.finite(payload["version"])
        // Version 3 is the current Launey Labs format.  Previously this
        // sanitizer only recognised version 2, so a perfectly valid v3
        // customization was imported with the icon scale reset to 100.
        let hasCompatibleScale = version == 2 || version == 3

        return [
            "version": 3,
            "scale": hasCompatibleScale ? min(120, max(50, scale)) : 100,
            "hasBackground": hasBackground,
            "backgroundColor": color,
            "volumeAlpha": clampedNumber(payload["volumeAlpha"], min: 0, max: 100, fallback: 30),
            "volumePlacement": volumePlacement == "below" ? "below" : "above",
            "edgeAlpha": clampedNumber(payload["edgeAlpha"], min: 0, max: 100, fallback: 50),
            "edgeThickness": roundedNumber(payload["edgeThickness"], min: 0, max: 3, fallback: 1.5),
        ]
    }

    private func clampedNumber(_ value: Any?, min minimum: Double, max maximum: Double, fallback: Double) -> Double {
        JSONNumber.clamp(value, min: minimum, max: maximum, fallback: fallback)
    }

    private func roundedNumber(_ value: Any?, min minimum: Double, max maximum: Double, fallback: Double) -> Double {
        let number = clampedNumber(value, min: minimum, max: maximum, fallback: fallback)
        return (number * 10).rounded() / 10
    }

    private func parseIconSource(from body: Data, key: String) throws -> String {
        let object: Any
        do {
            object = try JSONSerialization.jsonObject(with: body)
        } catch {
            throw IconCacheError.invalidJSON
        }

        guard let payload = object as? [String: Any],
              let source = payload[key] as? String,
              !source.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
            throw IconCacheError.invalidPayload
        }

        return source.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private func cacheIcon(from source: String) throws -> String {
        let icon: (data: Data, extensionName: String)

        if source.hasPrefix("data:image/") {
            icon = try decodeDataIcon(source)
        } else {
            guard let url = URL(string: source),
                  let scheme = url.scheme?.lowercased(),
                  scheme == "http" || scheme == "https" else {
                throw IconCacheError.invalidPayload
            }

            icon = try downloadRemoteIcon(from: url)
        }

        let directoryURL = try LauneyStoragePaths.iconCacheDirectory()
        let fileName = "icon-\(UUID().uuidString.lowercased()).\(icon.extensionName)"
        let fileURL = directoryURL.appendingPathComponent(fileName)
        try icon.data.write(to: fileURL, options: .atomic)
        return "/icon-cache/\(fileName)"
    }

    private func decodeDataIcon(_ source: String) throws -> (data: Data, extensionName: String) {
        guard let commaIndex = source.firstIndex(of: ",") else {
            throw IconCacheError.invalidPayload
        }

        let metadata = String(source[..<commaIndex])
        guard metadata.lowercased().hasSuffix(";base64") else {
            throw IconCacheError.invalidPayload
        }

        let contentType = metadata
            .dropFirst("data:".count)
            .split(separator: ";", maxSplits: 1)
            .first
            .map(String.init)

        guard let extensionName = resolveIconExtension(contentTypeHeader: contentType),
              let data = Data(base64Encoded: String(source[source.index(after: commaIndex)...]), options: .ignoreUnknownCharacters),
              !data.isEmpty else {
            throw IconCacheError.unsupportedType
        }

        return (data, extensionName)
    }

    private func downloadRemoteIcon(from url: URL) throws -> (data: Data, extensionName: String) {
        // Do not use an unbounded semaphore here. A stalled CDN, VPN or proxy
        // previously blocked the entire local server and made all shortcut
        // images and App Store searches appear frozen.
        let (data, response) = try fetchURL(
            url,
            userAgent: Self.appStoreUserAgent,
            maxBytes: 10_000_000
        )

        guard !data.isEmpty else {
            throw IconCacheError.downloadFailed
        }

        guard let finalScheme = response.url?.scheme?.lowercased(),
              finalScheme == "http" || finalScheme == "https" else {
            throw IconCacheError.invalidPayload
        }

        guard let extensionName = resolveIconExtension(contentTypeHeader: response.value(forHTTPHeaderField: "Content-Type")) else {
            throw IconCacheError.unsupportedType
        }

        return (data, extensionName)
    }

    private func resolveIconExtension(
        fileNameHeader: String?,
        contentTypeHeader: String?
    ) -> String? {
        if let fileNameHeader,
           let decodedName = fileNameHeader.removingPercentEncoding {
            let fileExtension = URL(fileURLWithPath: decodedName).pathExtension.lowercased()
            if Self.allowedIconExtensions.contains(fileExtension) {
                return fileExtension
            }
        }

        guard let contentTypeHeader else {
            return nil
        }

        let contentType = contentTypeHeader
            .split(separator: ";", maxSplits: 1)
            .first?
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .lowercased()

        switch contentType {
        case "image/png":
            return "png"
        case "image/jpeg":
            return "jpg"
        case "image/webp":
            return "webp"
        case "image/svg+xml":
            return "svg"
        case "image/x-icon", "image/vnd.microsoft.icon":
            return "ico"
        default:
            return nil
        }
    }

    private func resolveBackgroundExtension(
        fileNameHeader: String?,
        contentTypeHeader: String?
    ) -> String? {
        if let fileNameHeader,
           let decodedName = fileNameHeader.removingPercentEncoding {
            let fileExtension = URL(fileURLWithPath: decodedName).pathExtension.lowercased()
            if Self.allowedBackgroundExtensions.contains(fileExtension) {
                return fileExtension
            }
        }

        guard let contentTypeHeader else {
            return nil
        }

        let contentType = contentTypeHeader
            .split(separator: ";", maxSplits: 1)
            .first?
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .lowercased()

        switch contentType {
        case "image/png":
            return "png"
        case "image/jpeg":
            return "jpg"
        case "image/webp":
            return "webp"
        case "image/gif":
            return "gif"
        case "video/mp4":
            return "mp4"
        case "video/webm":
            return "webm"
        case "video/quicktime":
            return "mov"
        default:
            return nil
        }
    }

    private func resolveIconExtension(contentTypeHeader: String?) -> String? {
        resolveIconExtension(fileNameHeader: nil, contentTypeHeader: contentTypeHeader)
    }

}

private extension DateFormatter {
    static let launeyExportDate: DateFormatter = {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.calendar = Calendar(identifier: .gregorian)
        formatter.timeZone = TimeZone(secondsFromGMT: 0)
        formatter.dateFormat = "yyyy-MM-dd"
        return formatter
    }()
}

private extension ISO8601DateFormatter {
    static let launeyExport: ISO8601DateFormatter = {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return formatter
    }()
}
