import Foundation

struct RecipeSource: Codable, Hashable {
    var url: String?
    var platform: String?
    var author: String?
    var thumbnail: String?
}

struct Ingredient: Codable, Hashable, Identifiable {
    var id: String { "\(name)|\(quantity ?? "")|\(original ?? "")" }
    var name: String
    var quantity: String?
    var unit: String?
    var notes: String?
    var estimated: Bool?
    // Filled in by /api/kosherize
    var labels: [String]?
    var kashrutNotes: [String]?
    var changed: Bool?
    var original: String?
    var reason: String?

    var amount: String { [quantity, unit].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " ") }
}

struct Recipe: Codable, Hashable {
    var title: String
    var description: String?
    var servings: String?
    var totalTime: String?
    var ingredients: [Ingredient]
    var steps: [String]
    var tips: [String]?
    var source: RecipeSource?
}

struct Change: Codable, Hashable {
    var from: String
    var to: String
    var reason: String
}

struct KosherResult: Codable {
    var recipe: Recipe
    var mealType: String
    var changes: [Change]
    var warnings: [String]
    var notes: [String]
}

struct KosherOption: Codable, Hashable, Identifiable {
    var id: String
    var label: String
    var group: String
    var help: String
    var requires: String?
}

struct MealTypeOption: Codable, Hashable, Identifiable {
    var id: String
    var label: String
}

struct AppConfig: Codable {
    var options: [KosherOption]
    var mealTypes: [MealTypeOption]
}

/// The user's kosher settings: a meal type plus on/off flags, sent to the
/// server as one flat JSON object ({"mealType":"auto","glatt":true,...}).
struct KosherSettings: Codable, Equatable {
    var mealType: String = "auto"
    /// Defaults follow Maran: Chalak Beit Yosef and Bishul Yisrael on.
    var flags: [String: Bool] = ["beitYosef": true, "bishulYisrael": true]

    subscript(id: String) -> Bool {
        get { flags[id] ?? false }
        set { flags[id] = newValue }
    }

    init() {}

    private struct Key: CodingKey {
        var stringValue: String
        var intValue: Int? { nil }
        init(stringValue: String) { self.stringValue = stringValue }
        init?(intValue: Int) { nil }
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Key.self)
        for key in c.allKeys {
            if key.stringValue == "mealType" {
                mealType = (try? c.decode(String.self, forKey: key)) ?? "auto"
            } else if let v = try? c.decode(Bool.self, forKey: key) {
                flags[key.stringValue] = v
            }
        }
    }

    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: Key.self)
        try c.encode(mealType, forKey: Key(stringValue: "mealType"))
        for (k, v) in flags { try c.encode(v, forKey: Key(stringValue: k)) }
    }
}

struct SavedRecipe: Codable, Identifiable, Hashable {
    var id: Int
    var title: String
    var recipe: Recipe
    var createdAt: String
}

struct AuthResponse: Codable {
    var token: String
    var email: String
    var settings: KosherSettings?
}
