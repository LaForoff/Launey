import Foundation

@main
struct ServerComponentsTests {
    static func main() throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent("launey-server-tests-\(UUID().uuidString)", isDirectory: true)
        defer { try? FileManager.default.removeItem(at: root) }

        let store = AppSettingsStore { root }
        let settingsURL = root.appendingPathComponent("data/settings.json")
        precondition(!FileManager.default.fileExists(atPath: root.path))

        let defaults = try store.load()
        try assertEqualJSON(defaults, AppSettings.default)
        precondition(FileManager.default.fileExists(atPath: settingsURL.path))

        let raw = Data("""
        {
          "appearanceTheme":"dark", "searchEngine":"bing", "backgroundBlur":1e30,
          "backgroundDim":23.7, "dynamicBackground":false, "checkUpdatesOnOpen":false,
          "weatherLocation":"  Russia, Moscow  ", "timeZone":"Europe/Moscow", "language":"en",
          "background":{"type":"local-video","value":"  /user-backgrounds/movie.mp4 ","fileName":" movie.mp4 "},
          "syncMeta":{"iCloudEnabled":true, "lastExportAt":"2026-12-10T12:00:00Z",
            "lastImportAt":"2026-12-11T12:00:00.123Z", "lastICloudSyncAt":"invalid"}
        }
        """.utf8)
        let settings = try AppSettingsCodec.decode(raw)
        precondition(settings.appearanceTheme == "dark" && settings.searchEngine == "bing")
        precondition(settings.backgroundBlur == 100 && settings.backgroundDim == 24)
        precondition(!settings.dynamicBackground && !settings.checkUpdatesOnOpen)
        precondition(settings.weatherLocation == "Москва, Россия" && settings.timeZone == "Europe/Moscow" && settings.language == "en")
        precondition(settings.background.type == "local-video" && settings.background.value == "/user-backgrounds/movie.mp4" && settings.background.fileName == "movie.mp4")
        precondition(settings.syncMeta.iCloudEnabled && settings.syncMeta.lastExportAt == "2026-12-10T12:00:00Z")
        precondition(settings.syncMeta.lastImportAt == "2026-12-11T12:00:00Z" && settings.syncMeta.lastICloudSyncAt == nil)

        // Preserve the legacy read normalization/write-back and atomic save.
        try raw.write(to: settingsURL)
        let loaded = try store.load()
        try assertEqualJSON(loaded, settings)
        try assertEqualJSON(JSONDecoder().decode(AppSettings.self, from: Data(contentsOf: settingsURL)), settings)
        try store.save(.default)
        try assertEqualJSON(JSONDecoder().decode(AppSettings.self, from: Data(contentsOf: settingsURL)), .default)

        try Data("invalid json".utf8).write(to: settingsURL)
        let recovered = try store.load()
        try assertEqualJSON(recovered, .default)
        try assertEqualJSON(JSONDecoder().decode(AppSettings.self, from: Data(contentsOf: settingsURL)), .default)
        try assertEqualJSON(AppSettingsCodec.decode(Data("{}".utf8)), .default)

        for (raw, expected) in [("not json", "Invalid JSON body"), ("[]", "Invalid settings payload")] {
            do {
                _ = try AppSettingsCodec.decode(Data(raw.utf8))
                fatalError("invalid input accepted")
            } catch let error as SettingsError {
                precondition(error.localizedDescription == expected)
            }
        }
        // The search-suggestions route shares this existing settings validation.
        precondition(AppSettingsCodec.normalizedSearchEngine("duckduckgo") == "duckduckgo")
        precondition(AppSettingsCodec.normalizedSearchEngine("unsupported") == AppSettings.default.searchEngine)
        precondition(AppSettingsCodec.normalizedSearchEngine(nil) == AppSettings.default.searchEngine)

        let invalid = try AppSettingsCodec.decode(Data("""
        {"appearanceTheme":"invalid","searchEngine":"invalid","backgroundBlur":true,
         "backgroundDim":-1e30,"timeZone":"invalid","weatherLocation":"  ","language":"de",
         "background":{"type":"local-image","value":" "}}
        """.utf8))
        try assertEqualJSON(invalid, .default)

        let text = split(HTTPResponse.text(status: 400, reason: "Bad Request", body: "Привет"))
        precondition(text.status == "HTTP/1.1 400 Bad Request" && text.body == Data("Привет".utf8))
        precondition(text.headers["Content-Type"] == "text/plain; charset=utf-8")

        let json = split(HTTPResponse.json(status: 404, reason: "Not Found", body: ["error": "Not Found"]))
        precondition(json.status == "HTTP/1.1 404 Not Found")
        precondition(json.headers["Content-Type"] == "application/json; charset=utf-8")
        let jsonBody = try JSONSerialization.jsonObject(with: json.body) as! [String: String]
        precondition(jsonBody == ["error": "Not Found"])

        let encoded = split(HTTPResponse.encodableJSON(status: 200, reason: "OK", payload: settings))
        try assertEqualJSON(JSONDecoder().decode(AppSettings.self, from: encoded.body), settings)

        let binary = Data(0..<16)
        let file = root.appendingPathComponent("video.mp4")
        try binary.write(to: file)
        let full = split(HTTPResponse.file(fileURL: file))
        precondition(full.status == "HTTP/1.1 200 OK" && full.body == binary)
        precondition(full.headers["Content-Type"] == "video/mp4" && full.headers["Accept-Ranges"] == "bytes")

        let ranges = [("bytes=2-5", 2..<6), ("bytes=10-", 10..<16), ("bytes=-3", 13..<16), ("bytes=14-999", 14..<16)]
        for (header, range) in ranges {
            let partial = split(HTTPResponse.file(fileURL: file, requestHeaders: ["range": header]))
            precondition(partial.status == "HTTP/1.1 206 Partial Content")
            precondition(partial.body == binary.subdata(in: range))
            precondition(partial.headers["Content-Range"] == "bytes \(range.lowerBound)-\(range.upperBound - 1)/16")
        }
        // Keep the existing behavior for unsupported or unsatisfiable ranges.
        for value in ["bytes=30-40", "bytes=0-1,4-5", "invalid"] {
            let result = split(HTTPResponse.file(fileURL: file, requestHeaders: ["range": value]))
            precondition(result.status == full.status && result.body == binary)
        }
        let missing = split(HTTPResponse.file(fileURL: root.appendingPathComponent("missing")))
        precondition(missing.status == "HTTP/1.1 500 Internal Server Error")

        precondition(HTTPMediaType.forExtension("JPEG") == "image/jpeg")
        precondition(HTTPMediaType.forExtension("unknown") == "application/octet-stream")

        print("Server component regression tests passed")
    }

    private static func assertEqualJSON(_ lhs: AppSettings, _ rhs: AppSettings) throws {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys]
        let left = try encoder.encode(lhs)
        let right = try encoder.encode(rhs)
        precondition(left == right, "settings payload differs")
    }

    private static func split(_ response: Data) -> (status: String, headers: [String: String], body: Data) {
        let separator = response.range(of: Data("\r\n\r\n".utf8))!
        let head = String(data: Data(response[..<separator.lowerBound]), encoding: .utf8)!
        let lines = head.components(separatedBy: "\r\n")
        var headers: [String: String] = [:]
        for line in lines.dropFirst() {
            let colon = line.firstIndex(of: ":")!
            headers[String(line[..<colon])] = line[line.index(after: colon)...].trimmingCharacters(in: .whitespaces)
        }
        let body = Data(response[separator.upperBound...])
        precondition(headers["Connection"] == "close" && headers["Cache-Control"] == "no-cache")
        precondition(headers["Content-Length"] == String(body.count))
        return (lines[0], headers, body)
    }
}
