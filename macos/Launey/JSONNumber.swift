import Foundation
import CoreFoundation

enum JSONNumber {
    static func finite(_ value: Any?) -> Double? {
        guard let number = value as? NSNumber,
              CFGetTypeID(number) != CFBooleanGetTypeID(),
              number.doubleValue.isFinite else {
            return nil
        }
        return number.doubleValue
    }

    static func clamp(_ value: Any?, min minimum: Double, max maximum: Double, fallback: Double) -> Double {
        guard let number = finite(value) else { return fallback }
        return min(maximum, max(minimum, number))
    }

    static func percentage(_ value: Any?) -> Int {
        Int(clamp(value, min: 0, max: 100, fallback: 0).rounded())
    }
}
