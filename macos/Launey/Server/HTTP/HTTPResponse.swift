import Foundation

// Serializes the existing close-after-response HTTP/1.1 wire format.
enum HTTPResponse {
    static func file(fileURL: URL, requestHeaders: [String: String] = [:]) -> Data {
        guard let body = try? Data(contentsOf: fileURL) else {
            return text(status: 500, reason: "Internal Server Error", body: "Internal Server Error")
        }

        if let rangeHeader = requestHeaders["range"],
           let byteRange = parseByteRange(rangeHeader, totalLength: body.count) {
            let partialBody = body.subdata(in: byteRange)
            return raw(
                status: 206,
                reason: "Partial Content",
                headers: [
                    "Content-Type": HTTPMediaType.forExtension(fileURL.pathExtension),
                    "Content-Length": "\(partialBody.count)",
                    "Content-Range": "bytes \(byteRange.lowerBound)-\(byteRange.upperBound - 1)/\(body.count)",
                    "Accept-Ranges": "bytes",
                    "Cache-Control": "no-cache",
                ],
                body: partialBody
            )
        }

        return raw(
            status: 200,
            reason: "OK",
            headers: [
                "Content-Type": HTTPMediaType.forExtension(fileURL.pathExtension),
                "Content-Length": "\(body.count)",
                "Accept-Ranges": "bytes",
                "Cache-Control": "no-cache",
            ],
            body: body
        )
    }

    private static func parseByteRange(_ header: String, totalLength: Int) -> Range<Int>? {
        guard totalLength > 0,
              header.lowercased().hasPrefix("bytes=") else {
            return nil
        }

        let value = header.dropFirst("bytes=".count)
        guard !value.contains(","),
              let separatorIndex = value.firstIndex(of: "-") else {
            return nil
        }

        let startText = value[..<separatorIndex].trimmingCharacters(in: .whitespaces)
        let endText = value[value.index(after: separatorIndex)...].trimmingCharacters(in: .whitespaces)

        if startText.isEmpty {
            guard let suffixLength = Int(endText), suffixLength > 0 else {
                return nil
            }
            let start = max(0, totalLength - suffixLength)
            return start..<totalLength
        }

        guard let start = Int(startText), start >= 0, start < totalLength else {
            return nil
        }

        let requestedEnd = Int(endText) ?? (totalLength - 1)
        let end = min(totalLength - 1, requestedEnd)
        guard end >= start else {
            return nil
        }

        return start..<(end + 1)
    }

    static func json(status: Int, reason: String, body: [String: String]) -> Data {
        jsonObject(status: status, reason: reason, object: body)
    }

    static func encodableJSON<Payload: Encodable>(
        status: Int,
        reason: String,
        payload: Payload
    ) -> Data {
        guard let object = try? JSONSerialization.jsonObject(with: JSONEncoder().encode(payload)) else {
            return json(
                status: 500,
                reason: "Internal Server Error",
                body: ["error": "Failed to encode response"]
            )
        }
        return jsonObject(status: status, reason: reason, object: object)
    }

    static func jsonObject(status: Int, reason: String, object: Any) -> Data {
        let payload = (try? JSONSerialization.data(withJSONObject: object, options: [.prettyPrinted])) ?? Data()
        return raw(
            status: status,
            reason: reason,
            headers: [
                "Content-Type": "application/json; charset=utf-8",
                "Content-Length": "\(payload.count)",
                "Cache-Control": "no-cache",
            ],
            body: payload
        )
    }

    static func text(status: Int, reason: String, body: String) -> Data {
        let payload = Data(body.utf8)
        return raw(
            status: status,
            reason: reason,
            headers: [
                "Content-Type": "text/plain; charset=utf-8",
                "Content-Length": "\(payload.count)",
                "Cache-Control": "no-cache",
            ],
            body: payload
        )
    }

    static func raw(status: Int, reason: String, headers: [String: String], body: Data) -> Data {
        var response = "HTTP/1.1 \(status) \(reason)\r\n"
        for (header, value) in headers {
            response += "\(header): \(value)\r\n"
        }
        response += "Connection: close\r\n\r\n"

        var data = Data(response.utf8)
        data.append(body)
        return data
    }
}

enum HTTPMediaType {
    static func forExtension(_ pathExtension: String) -> String {
        switch pathExtension.lowercased() {
        case "html":
            return "text/html; charset=utf-8"
        case "js", "mjs":
            return "text/javascript; charset=utf-8"
        case "css":
            return "text/css; charset=utf-8"
        case "json":
            return "application/json; charset=utf-8"
        case "svg":
            return "image/svg+xml"
        case "png":
            return "image/png"
        case "jpg", "jpeg":
            return "image/jpeg"
        case "webp":
            return "image/webp"
        case "gif":
            return "image/gif"
        case "ico":
            return "image/x-icon"
        case "mp4":
            return "video/mp4"
        case "webm":
            return "video/webm"
        case "mov":
            return "video/quicktime"
        default:
            return "application/octet-stream"
        }
    }
}
