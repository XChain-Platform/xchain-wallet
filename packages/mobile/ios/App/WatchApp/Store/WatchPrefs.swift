import Foundation
import WidgetKit

final class WatchPrefs {
    static let appGroup = "group.io.xchain.wallet.ios.watch"

    private enum Key {
        static let unitsMode = "units_mode"
        static let hideAmounts = "hide_amounts"
    }

    private let defaults: UserDefaults
    private let reload: () -> Void

    init(
        defaults: UserDefaults? = UserDefaults(suiteName: appGroup),
        reload: @escaping () -> Void = { WidgetCenter.shared.reloadAllTimelines() }
    ) {
        precondition(defaults != nil, "Watch app group is unavailable")
        self.defaults = defaults!
        self.reload = reload
    }

    func unitsMode(unitDefault: String?, isTest: Bool) -> WatchUnitsMode {
        WatchUnitsMode.resolve(
            stored: defaults.string(forKey: Key.unitsMode).flatMap(WatchUnitsMode.init(rawValue:)),
            unitDefault: unitDefault,
            isTest: isTest
        )
    }

    @discardableResult
    func toggleUnits(unitDefault: String?, isTest: Bool) -> WatchUnitsMode {
        let mode = unitsMode(unitDefault: unitDefault, isTest: isTest).toggled(isTest: isTest)
        return setUnitsMode(mode, unitDefault: unitDefault, isTest: isTest)
    }

    @discardableResult
    func setUnitsMode(
        _ requested: WatchUnitsMode,
        unitDefault: String?,
        isTest: Bool
    ) -> WatchUnitsMode {
        let mode = WatchUnitsMode.resolve(
            stored: requested,
            unitDefault: unitDefault,
            isTest: isTest
        )
        if WatchUnitsMode.canToggle(isTest: isTest) {
            defaults.set(mode.rawValue, forKey: Key.unitsMode)
        }
        return mode
    }

    var hideAmounts: Bool {
        get { defaults.bool(forKey: Key.hideAmounts) }
        set {
            guard newValue != hideAmounts else { return }
            defaults.set(newValue, forKey: Key.hideAmounts)
            reload()
        }
    }
}
