import Foundation

@main
struct RequestValidationTests {
    static func main() throws {
        // Test the same incremental decoder used by ProductionWebServer
        // without opening a listening socket or touching real user data.
        let request = "POST /api/settings HTTP/1.1\r\nHost: localhost\r\nContent-Type: application/json\r\nContent-Length: 2\r\n\r\n{}"
        for split in 1..<request.utf8.count {
            let bytes = Data(request.utf8)
            let decoder = HTTPRequestDecoder()
            guard case .incomplete = try decoder.append(Data(bytes.prefix(split)), endOfStream: false),
                  case .complete(let parsed) = try decoder.append(Data(bytes.dropFirst(split)), endOfStream: true) else {
                fatalError("fragmented request did not complete")
            }
            precondition(parsed.path == "/api/settings" && parsed.body == Data("{}".utf8))
        }

        let noBody = "GET /user-backgrounds/movie.mp4 HTTP/1.1\r\nHost: localhost\r\nRange: bytes=0-4095\r\n\r\n"
        guard case .complete(let get) = try HTTPRequestDecoder().append(Data(noBody.utf8), endOfStream: false) else {
            fatalError("GET with no body did not complete")
        }
        precondition(get.headers["range"] == "bytes=0-4095" && get.body.isEmpty)

        let prefix = "POST /api/settings HTTP/1.1\r\n"
        for length in ["", "-1", "+1", "1.5", "1, 1", "abc"] {
            try expectError(.malformed, prefix + "Content-Length: \(length)\r\n\r\n")
        }
        for length in ["\(Int.max)", "99999999999999999999999999"] {
            try expectError(.bodyTooLarge, prefix + "Content-Length: \(length)\r\n\r\n")
        }
        try expectError(.malformed, prefix + "Content-Length: 1\r\ncontent-length: 1\r\n\r\nx")
        try expectError(.malformed, prefix + "Transfer-Encoding: chunked\r\nContent-Length: 1\r\n\r\n")
        try expectError(.malformed, prefix + "Transfer-Encoding: chunked\r\n\r\n")
        try expectError(.malformed, prefix + "Content-Length : 1\r\n\r\nx")
        try expectError(.malformed, prefix + "Broken Header\r\n\r\n")
        try expectError(.malformed, prefix + "Content-Length: 2\r\n\r\nx")
        try expectError(.malformed, prefix + "Content-Length: 1\r\n\r\nxy")
        try expectError(.malformed, prefix + "Host: localhost")
        try expectError(.headersTooLarge, prefix + "X-Test: " + String(repeating: "x", count: HTTPRequestLimits.headers))
        let headerPrefix = "GET / HTTP/1.1\r\nX-Test: "
        let headerSuffix = "\r\n\r\n"
        let exactHeader = headerPrefix + String(repeating: "x", count: HTTPRequestLimits.headers - headerPrefix.utf8.count - headerSuffix.utf8.count) + headerSuffix
        guard case .complete = try HTTPRequestDecoder().append(Data(exactHeader.utf8), endOfStream: true) else {
            fatalError("exact header limit rejected")
        }
        try expectError(.headersTooLarge, headerPrefix + "x" + exactHeader.dropFirst(headerPrefix.count))

        // Large-body policy is tested from headers only; no gigabyte-sized
        // buffers are needed to prove the declaration fits or exceeds a budget.
        let limits = [
            ("/api/backgrounds?source=local", HTTPRequestLimits.background),
            ("/api/automatic-backup/unpack", HTTPRequestLimits.backup),
            ("/api/import", HTTPRequestLimits.workspaceImport),
            ("/api/export", HTTPRequestLimits.workspaceMetadata),
            ("/api/automatic-backup", HTTPRequestLimits.workspaceMetadata),
            ("/api/icloud-drive/push", HTTPRequestLimits.workspaceMetadata),
            ("/api/icons", HTTPRequestLimits.icon),
        ]
        for (path, limit) in limits {
            let start = "POST \(path) HTTP/1.1\r\nContent-Length: "
            let decoder = HTTPRequestDecoder()
            guard case .incomplete = try decoder.append(Data((start + "\(limit)\r\n\r\n").utf8), endOfStream: false),
                  decoder.hasHeaders else {
                fatalError("valid declared size rejected for \(path)")
            }
            try expectError(.bodyTooLarge, start + "\(limit + 1)\r\n\r\n")
        }

        let multipartBody = "--boundary\r\nContent-Disposition: form-data; name=\"file\"\r\n\r\nhello\r\n--boundary--\r\n"
        let multipartHead = "POST /api/backgrounds HTTP/1.1\r\nContent-Type: multipart/form-data; boundary=boundary\r\nContent-Length: \(multipartBody.utf8.count)\r\n\r\n"
        guard case .complete(let multipart) = try HTTPRequestDecoder().append(Data((multipartHead + multipartBody).utf8), endOfStream: true) else {
            fatalError("opaque body was not preserved")
        }
        precondition(multipart.body == Data(multipartBody.utf8))

        let cases: [(Any?, Int)] = [
            (nil, 0), (NSNull(), 0), ("35", 0), (true, 0), (false, 0),
            (NSNumber(value: 1), 1), (NSNumber(value: -1e30), 0), (NSNumber(value: 1e30), 100),
            (NSNumber(value: Double.nan), 0), (NSNumber(value: Double.infinity), 0),
            (NSNumber(value: -0.5), 0), (NSNumber(value: 50.5), 51),
            (NSNumber(value: 100.9), 100),
        ]
        for (value, expected) in cases {
            precondition(JSONNumber.percentage(value) == expected, "percentage case failed: \(String(describing: value))")
        }

        let json = try JSONSerialization.jsonObject(with: Data("{\"number\":1,\"boolean\":true,\"large\":1e30}".utf8)) as! [String: Any]
        precondition(JSONNumber.finite(json["boolean"]) == nil)
        precondition(JSONNumber.finite(json["number"]) == 1)
        precondition(JSONNumber.percentage(json["large"]) == 100)
        print("Request validation and JSON number regression tests passed")
    }

    private static func expectError(_ expected: HTTPRequestError, _ raw: String) throws {
        do {
            _ = try HTTPRequestDecoder().append(Data(raw.utf8), endOfStream: true)
            fatalError("expected HTTP error \(expected.status)")
        } catch let error as HTTPRequestError {
            precondition(error.status == expected.status)
        }
    }
}
