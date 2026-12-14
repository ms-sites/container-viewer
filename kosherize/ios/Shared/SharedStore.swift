import Foundation
import Security

/// Settings, the sign-in token and recently shared recipes, stored in the App
/// Group so the Share Extension and the app see the same values.
final class SharedStore: ObservableObject {
    static let shared = SharedStore()

    private let defaults: UserDefaults
    private let groupID: String

    @Published var settings: KosherSettings { didSet { write(settings, "settings") } }
    @Published var email: String? { didSet { defaults.set(email, forKey: "email") } }
    @Published var recent: [Recipe] { didSet { write(recent, "recent") } }

    private init() {
        groupID = Bundle.main.object(forInfoDictionaryKey: "AppGroupID") as? String ?? "group.com.example.kosherize"
        defaults = UserDefaults(suiteName: groupID) ?? .standard
        settings = Self.read(KosherSettings.self, "settings", defaults) ?? KosherSettings()
        email = defaults.string(forKey: "email")
        recent = Self.read([Recipe].self, "recent", defaults) ?? []
    }

    func addRecent(_ recipe: Recipe) {
        var list = recent.filter { $0.source?.url != recipe.source?.url || recipe.source?.url == nil }
        list.insert(recipe, at: 0)
        recent = Array(list.prefix(20))
    }

    /// Re-read values another process (the Share Extension) may have written.
    func reload() {
        if let r = Self.read([Recipe].self, "recent", defaults), r != recent { recent = r }
        if let s = Self.read(KosherSettings.self, "settings", defaults), s != settings { settings = s }
    }

    // MARK: Token (Keychain, shared through the app group)

    var token: String? {
        get {
            var q = keychainQuery()
            q[kSecReturnData as String] = true
            var out: AnyObject?
            guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let data = out as? Data else { return nil }
            return String(data: data, encoding: .utf8)
        }
        set {
            SecItemDelete(keychainQuery() as CFDictionary)
            guard let newValue else { objectWillChange.send(); return }
            var q = keychainQuery()
            q[kSecValueData as String] = Data(newValue.utf8)
            q[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlock
            SecItemAdd(q as CFDictionary, nil)
            objectWillChange.send()
        }
    }

    var isSignedIn: Bool { token != nil }

    private func keychainQuery() -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword,
         kSecAttrService as String: "kosherize",
         kSecAttrAccount as String: "token",
         kSecAttrAccessGroup as String: groupID]
    }

    // MARK: Helpers

    private func write<T: Encodable>(_ value: T, _ key: String) {
        defaults.set(try? JSONEncoder().encode(value), forKey: key)
    }

    private static func read<T: Decodable>(_ type: T.Type, _ key: String, _ d: UserDefaults) -> T? {
        guard let data = d.data(forKey: key) else { return nil }
        return try? JSONDecoder().decode(type, from: data)
    }
}

/// Fallback option list used before /api/config has loaded (or offline).
enum DefaultOptions {
    static let mealTypes = [
        MealTypeOption(id: "auto", label: "Auto"), MealTypeOption(id: "meat", label: "Basari"),
        MealTypeOption(id: "dairy", label: "Chalavi"), MealTypeOption(id: "parve", label: "Parve"),
    ]
    static let options: [KosherOption] = [
        .init(id: "beitYosef", label: "Beit Yosef", group: "Meat & poultry", help: "Chalak Beit Yosef meat and Beit Yosef shechita poultry, following Maran.", requires: nil),
        .init(id: "glatt", label: "Glatt", group: "Meat & poultry", help: "Glatt meat when Chalak Beit Yosef is not available (Beit Yosef takes priority).", requires: nil),
        .init(id: "kemachYashan", label: "Kemach Yashan", group: "Grains & bread", help: "Wheat, barley, oats, rye and spelt products must be Yashan.", requires: nil),
        .init(id: "pasYisrael", label: "Pat Yisrael", group: "Grains & bread", help: "Bread, crackers and baked goods from a Jewish bakery.", requires: nil),
        .init(id: "chalavYisrael", label: "Chalav Yisrael", group: "Dairy", help: "Milk, cheese, butter, cream and yogurt must be Chalav Yisrael.", requires: nil),
        .init(id: "bishulYisrael", label: "Bishul Yisrael", group: "Cooking", help: "Per Maran, a Jew places the food on the fire. Also flags cooked store-bought items.", requires: nil),
        .init(id: "bugChecked", label: "Checked produce", group: "Produce", help: "Flags greens, herbs, berries and other produce to check or buy insect-free.", requires: nil),
        .init(id: "mevushal", label: "Mevushal wine", group: "Wine", help: "Wine and grape juice must be mevushal.", requires: nil),
        .init(id: "pesach", label: "Kasher l’Pesach", group: "Pesach", help: "Replaces chametz. Kitniyot stay, following the custom of Edot HaMizrach.", requires: nil),
        .init(id: "noRice", label: "No rice on Pesach", group: "Pesach", help: "For families whose minhag is not to eat rice on Pesach, as in many Moroccan homes.", requires: "pesach"),
    ]
}
