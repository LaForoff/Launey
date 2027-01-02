import Foundation
import Network

// A feature handler can only send a response or close the connection.
struct HTTPResponder {
    fileprivate let connection: NWConnection

    func send(_ response: Data) {
        connection.send(content: response, completion: .contentProcessed { _ in connection.cancel() })
    }

    func cancel() {
        connection.cancel()
    }
}

// Owns NWListener, serial receive bookkeeping and the request framing lifecycle.
final class LocalHTTPTransport {
    private final class StartupResultBox: @unchecked Sendable {
        private let lock = NSLock()
        private var result: Result<Void, Error>?

        func storeIfEmpty(_ result: Result<Void, Error>) {
            lock.lock()
            defer { lock.unlock() }

            guard self.result == nil else {
                return
            }

            self.result = result
        }

        func load() -> Result<Void, Error>? {
            lock.lock()
            defer { lock.unlock() }
            return result
        }
    }

    private let port: UInt16
    private var listener: NWListener?
    private let queue = DispatchQueue(label: "designby4roff.launey.production-server")
    // Access only on queue. This limits pending request reads, not response jobs.
    private var activeReceivers = 0

    init(port: UInt16) {
        self.port = port
    }

    func start(handleRequest: @escaping (HTTPRequest, HTTPResponder) -> Void) throws {
        let listener = try NWListener(using: .tcp, on: NWEndpoint.Port(rawValue: port)!)
        let startupResult = StartupResultBox()
        let startupSemaphore = DispatchSemaphore(value: 0)

        listener.newConnectionHandler = { [weak self] connection in
            guard let self else {
                connection.cancel()
                return
            }
            connection.start(queue: self.queue)
            self.receiveRequest(on: connection) { request in
                handleRequest(request, HTTPResponder(connection: connection))
            }
        }
        listener.stateUpdateHandler = { [port] state in
            switch state {
            case .ready:
                print("[ProductionServer] Listening on http://localhost:\(port)")
                startupResult.storeIfEmpty(.success(()))
                startupSemaphore.signal()
            case .failed(let error):
                print("[ProductionServer] Listener failed: \(error)")
                startupResult.storeIfEmpty(.failure(error))
                startupSemaphore.signal()
            default:
                break
            }
        }
        self.listener = listener
        listener.start(queue: queue)

        guard startupSemaphore.wait(timeout: .now() + 3) == .success else {
            listener.cancel()
            self.listener = nil
            throw NSError(
                domain: "Launey.ProductionWebServer",
                code: 2,
                userInfo: [NSLocalizedDescriptionKey: "Timed out while waiting for the local server listener."]
            )
        }

        switch startupResult.load() {
        case .success:
            return
        case .failure(let error):
            listener.cancel()
            self.listener = nil
            throw error
        case nil:
            listener.cancel()
            self.listener = nil
            throw NSError(
                domain: "Launey.ProductionWebServer",
                code: 3,
                userInfo: [NSLocalizedDescriptionKey: "The local server listener finished without a startup result."]
            )
        }
    }

    private func receiveRequest(
        on connection: NWConnection,
        completion: @escaping (HTTPRequest) -> Void
    ) {
        guard activeReceivers < 64 else {
            connection.cancel()
            return
        }
        activeReceivers += 1
        let decoder = HTTPRequestDecoder()
        let startedAt = DispatchTime.now()
        let headerDeadline = startedAt + 15
        let requestDeadline = startedAt + 300
        let timer = DispatchSource.makeTimerSource(queue: queue)
        var finished = false
        var deadline = headerDeadline

        // Read callbacks and the timer run on the listener's serial queue.
        // Stop the receive deadline before dispatching application work.
        func finish() -> Bool {
            guard !finished else { return false }
            finished = true
            activeReceivers -= 1
            timer.setEventHandler {}
            timer.cancel()
            return true
        }

        func reject(_ error: HTTPRequestError) {
            guard finish() else { return }
            let response = HTTPResponse.json(status: error.status, reason: error.reason, body: ["error": error.reason])
            connection.send(content: response, completion: .contentProcessed { _ in connection.cancel() })
        }

        func receiveNext() {
            connection.receive(minimumIncompleteLength: 1, maximumLength: 256 * 1024) { data, _, isComplete, error in
                guard !finished else { return }
                if error != nil || DispatchTime.now() >= deadline {
                    if finish() { connection.cancel() }
                    return
                }

                do {
                    switch try decoder.append(data ?? Data(), endOfStream: isComplete) {
                    case .complete(let request):
                        if finish() { completion(request) }
                    case .incomplete:
                        if data?.isEmpty == false {
                            let absoluteDeadline = decoder.hasHeaders ? requestDeadline : headerDeadline
                            deadline = min(absoluteDeadline, .now() + 30)
                            timer.schedule(deadline: deadline)
                        }
                        receiveNext()
                    }
                } catch let error as HTTPRequestError {
                    reject(error)
                } catch {
                    reject(.malformed)
                }
            }
        }

        timer.setEventHandler {
            // A timer event may already be queued when a read extends the idle deadline.
            if DispatchTime.now() >= deadline, finish() { connection.cancel() }
        }
        timer.schedule(deadline: deadline)
        timer.resume()
        receiveNext()
    }
}
