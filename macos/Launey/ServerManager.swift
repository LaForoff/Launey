//
//  ServerManager.swift
//  Launey
//

import Foundation
import Combine

@MainActor
final class ServerManager: ObservableObject {
    enum RuntimeMode {
        case dev
        case production
    }

    enum Status {
        case running
        case starting
        case stopped
        case error

        var menuBarTitle: String {
            switch self {
            case .running:
                "🟢 Launey"
            case .starting:
                "🟡 Launey"
            case .stopped:
                "🔴 Launey"
            case .error:
                "⚠️ Launey"
            }
        }

        var localizedTitle: String {
            switch self {
            case .running:
                "Активен"
            case .starting:
                "Запуск..."
            case .stopped:
                "Не запущен"
            case .error:
                "Ошибка"
            }
        }
    }

    static let shared = ServerManager()
    static let runtimeMode: RuntimeMode = .production

    private let retryDelay: Duration = .milliseconds(500)
    private let maximumAttempts = 60

    private var serverProcess: Process?
    private var productionServer: ProductionWebServer?
    private var startupTask: Task<Bool, Never>?
    private var standardOutputPipe: Pipe?
    private var standardErrorPipe: Pipe?

    @Published var status: Status = .stopped

    private init() {}

    func ensureServerIsRunning() async -> Bool {
        if let startupTask {
            return await startupTask.value
        }

        let task = Task { @MainActor in
            await checkAndStartServerIfNeeded()
        }
        startupTask = task

        let isReady = await task.value
        startupTask = nil
        return isReady
    }

    private func checkAndStartServerIfNeeded() async -> Bool {
        if await isServerAvailable() {
            print("[Launey] Server is already available at \(BrowserManager.applicationURL.absoluteString)")
            status = .running
            return true
        }

        status = .starting

        for attempt in 1...maximumAttempts {
            if await isServerAvailable() {
                print("[Launey] Server became available after \(attempt) check(s)")
                status = .running
                return true
            }

            if shouldAttemptServerStart {
                if startServer() {
                    print("[Launey] Local server listener started on attempt \(attempt)")
                } else {
                    print("[Launey] Local server start attempt \(attempt) failed; retrying")
                }
            }

            if let serverProcess, !serverProcess.isRunning {
                print(
                    "[Launey] Server process exited before startup completed. "
                    + "Exit status: \(serverProcess.terminationStatus)"
                )
                self.serverProcess = nil
            }

            try? await ContinuousClock().sleep(for: retryDelay)
        }

        print(
            "[Launey] Server did not become available at "
            + "\(BrowserManager.applicationURL.absoluteString) after "
            + "\(maximumAttempts) attempts"
        )
        status = .error
        return false
    }

    private var shouldAttemptServerStart: Bool {
        switch Self.runtimeMode {
        case .dev:
            serverProcess?.isRunning != true
        case .production:
            productionServer == nil
        }
    }

    private func startServer() -> Bool {
        switch Self.runtimeMode {
        case .dev:
            return startDevServer()
        case .production:
            return startProductionServer()
        }
    }

    private func startDevServer() -> Bool {
        if serverProcess?.isRunning == true {
            print("[Launey] Dev server process is already running; waiting for port 4242")
            return true
        }

        guard let webDirectory = resolveDevWebDirectory() else {
            print("[Launey] Dev web project was not found. Set LAUNEY_WEB_DIR or run a Debug build from the monorepo.")
            return false
        }

        let outputPipe = Pipe()
        let errorPipe = Pipe()
        configureLogging(for: outputPipe, prefix: "[Vite]")
        configureLogging(for: errorPipe, prefix: "[Vite error]")

        let process = Process()
        process.executableURL = URL(fileURLWithPath: "/bin/zsh")
        process.arguments = ["-lc", "npm run dev"]
        process.currentDirectoryURL = webDirectory
        process.standardOutput = outputPipe
        process.standardError = errorPipe

        do {
            print("[Launey] Starting dev server in \(webDirectory.path)")
            try process.run()

            serverProcess = process
            standardOutputPipe = outputPipe
            standardErrorPipe = errorPipe
            return true
        } catch {
            outputPipe.fileHandleForReading.readabilityHandler = nil
            errorPipe.fileHandleForReading.readabilityHandler = nil
            print("[Launey] Failed to launch server: \(error.localizedDescription)")
            print("[Launey] Launch error details: \(String(reflecting: error))")
            return false
        }
    }

    private func resolveDevWebDirectory() -> URL? {
        let fileManager = FileManager.default

        if let override = ProcessInfo.processInfo.environment["LAUNEY_WEB_DIR"] {
            let directory = URL(fileURLWithPath: override, isDirectory: true)
            if fileManager.fileExists(atPath: directory.appendingPathComponent("package.json").path) {
                return directory
            }
        }

        #if DEBUG
        let sourceFile = URL(fileURLWithPath: #filePath)
        let macOSProjectDirectory = sourceFile
            .deletingLastPathComponent()
            .deletingLastPathComponent()
        let repositoryRoot = macOSProjectDirectory.deletingLastPathComponent()
        let directory = repositoryRoot.appendingPathComponent("launey-web", isDirectory: true)

        if fileManager.fileExists(atPath: directory.appendingPathComponent("package.json").path) {
            return directory
        }
        #endif

        return nil
    }

    private func startProductionServer() -> Bool {
        if productionServer != nil {
            print("[Launey] Production server is already running; waiting for port 4242")
            return true
        }

        let server = ProductionWebServer(port: 4242)

        do {
            try server.start()
            productionServer = server
            return true
        } catch {
            print("[Launey] Failed to start production server: \(error.localizedDescription)")
            print("[Launey] Launch error details: \(String(reflecting: error))")
            return false
        }
    }

    private func configureLogging(for pipe: Pipe, prefix: String) {
        pipe.fileHandleForReading.readabilityHandler = { handle in
            let data = handle.availableData
            guard !data.isEmpty, let output = String(data: data, encoding: .utf8) else {
                return
            }

            for line in output.split(whereSeparator: \.isNewline) {
                print("\(prefix) \(line)")
            }
        }
    }

    private func isServerAvailable() async -> Bool {
        var request = URLRequest(url: BrowserManager.applicationURL)
        request.httpMethod = "GET"
        request.timeoutInterval = 1
        request.cachePolicy = .reloadIgnoringLocalCacheData

        do {
            let (_, response) = try await URLSession.shared.data(for: request)
            return response is HTTPURLResponse
        } catch {
            return false
        }
    }
}
