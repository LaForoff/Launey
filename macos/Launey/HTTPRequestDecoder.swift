import Foundation

struct HTTPRequest {
    let method: String
    let path: String
    let headers: [String: String]
    let body: Data
}

enum HTTPRequestError: Error {
    case malformed
    case bodyTooLarge
    case headersTooLarge

    var status: Int {
        switch self {
        case .malformed: return 400
        case .bodyTooLarge: return 413
        case .headersTooLarge: return 431
        }
    }

    var reason: String {
        switch self {
        case .malformed: return "Bad Request"
        case .bodyTooLarge: return "Content Too Large"
        case .headersTooLarge: return "Request Header Fields Too Large"
        }
    }
}

// The local server handles one HTTP/1.x request per connection. File uploads
// have a different budget from ordinary JSON requests; importing a workspace
// includes base64 assets, whereas exporting one sends only workspace metadata.
enum HTTPRequestLimits {
    static let headers = 32 * 1024
    static let background = 500 * 1024 * 1024
    static let backup = 1024 * 1024 * 1024
    static let workspaceImport = 2 * backup
    static let icon = 64 * 1024 * 1024
    static let workspaceMetadata = 128 * 1024 * 1024
    static let ordinaryJSON = 4 * 1024 * 1024

    static func body(method: String, path: String) -> Int {
        if method == "POST" {
            switch path {
            case "/api/backgrounds": return background
            case "/api/automatic-backup/unpack": return backup
            case "/api/import": return workspaceImport
            case "/api/icons": return icon
            case "/api/export", "/api/automatic-backup", "/api/icloud-drive/push",
                 "/api/cache-icon", "/api/icons/cache-remote":
                return workspaceMetadata
            default: break
            }
        }
        return ordinaryJSON
    }
}

final class HTTPRequestDecoder {
    enum Progress {
        case incomplete
        case complete(HTTPRequest)
    }

    private struct Head {
        let method: String
        let path: String
        let headers: [String: String]
        let contentLength: Int
    }

    private static let separator = Data("\r\n\r\n".utf8)
    private var headerBytes = Data()
    private var body = Data()
    private var head: Head?

    var hasHeaders: Bool { head != nil }

    // Receive chunks are bounded by the transport. Once the header is parsed,
    // never scan the accumulating body for another separator or parse it again.
    func append(_ bytes: Data, endOfStream: Bool) throws -> Progress {
        if head == nil {
            headerBytes.append(bytes)
            if let separator = headerBytes.range(of: Self.separator) {
                guard separator.upperBound <= HTTPRequestLimits.headers else {
                    throw HTTPRequestError.headersTooLarge
                }
                head = try parseHead(headerBytes.prefix(upTo: separator.lowerBound))
                try appendBody(Data(headerBytes.suffix(from: separator.upperBound)))
                headerBytes = Data()
            } else if headerBytes.count >= HTTPRequestLimits.headers {
                throw HTTPRequestError.headersTooLarge
            }
        } else {
            try appendBody(bytes)
        }

        if let head, body.count == head.contentLength {
            return .complete(HTTPRequest(method: head.method, path: head.path, headers: head.headers, body: body))
        }
        if endOfStream {
            throw HTTPRequestError.malformed
        }
        return .incomplete
    }

    private func appendBody(_ bytes: Data) throws {
        guard let head, bytes.count <= head.contentLength - body.count else {
            throw HTTPRequestError.malformed
        }
        body.append(bytes)
    }

    private func parseHead(_ bytes: Data) throws -> Head {
        guard let text = String(data: bytes, encoding: .utf8) else {
            throw HTTPRequestError.malformed
        }
        let lines = text.components(separatedBy: "\r\n")
        let parts = lines[0].split(separator: " ", omittingEmptySubsequences: false)
        guard parts.count == 3, isToken(parts[0]), parts[1].hasPrefix("/"),
              !parts[1].contains(where: { $0.isWhitespace || $0.isNewline }),
              parts[1].utf8.allSatisfy({ $0 >= 33 && $0 != 127 }),
              parts[2] == "HTTP/1.1" || parts[2] == "HTTP/1.0" else {
            throw HTTPRequestError.malformed
        }

        var headers: [String: String] = [:]
        for line in lines.dropFirst() {
            guard let colon = line.firstIndex(of: ":"), isToken(line[..<colon]) else {
                throw HTTPRequestError.malformed
            }
            let name = line[..<colon].lowercased()
            let rawValue = line[line.index(after: colon)...]
            guard headers[name] == nil,
                  rawValue.utf8.allSatisfy({ $0 == 9 || ($0 >= 32 && $0 != 127) }) else {
                throw HTTPRequestError.malformed
            }
            headers[name] = rawValue.trimmingCharacters(in: CharacterSet(charactersIn: " \t"))
        }

        // Chunked requests and Expect/continue are not supported by this
        // close-after-response server; do not interpret their bytes as a body.
        guard headers["transfer-encoding"] == nil, headers["expect"] == nil else {
            throw HTTPRequestError.malformed
        }

        let method = String(parts[0])
        let target = String(parts[1])
        guard let components = URLComponents(string: target) else {
            throw HTTPRequestError.malformed
        }
        let path = components.path.isEmpty ? "/" : components.path
        let limit = HTTPRequestLimits.body(method: method, path: path)
        let contentLength = try parseLength(headers["content-length"], limit: limit)
        return Head(method: method, path: target, headers: headers, contentLength: contentLength)
    }

    private func parseLength(_ value: String?, limit: Int) throws -> Int {
        guard let value else { return 0 }
        guard !value.isEmpty, value.utf8.allSatisfy({ (48...57).contains($0) }) else {
            throw HTTPRequestError.malformed
        }

        var length = 0
        for byte in value.utf8 {
            let digit = Int(byte - 48)
            // Bound before multiplication/conversion; the advertised length
            // never needs to fit in an Int if it exceeds the route budget.
            guard digit <= limit, length <= (limit - digit) / 10 else {
                throw HTTPRequestError.bodyTooLarge
            }
            length = length * 10 + digit
        }
        return length
    }

    private func isToken(_ value: Substring) -> Bool {
        let punctuation = "!#$%&'*+-.^_`|~".utf8
        return !value.isEmpty && value.utf8.allSatisfy {
            (48...57).contains($0) || (65...90).contains($0) ||
            (97...122).contains($0) || punctuation.contains($0)
        }
    }
}
