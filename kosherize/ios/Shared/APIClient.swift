import Foundation

struct APIError: LocalizedError {
    var message: String
    var status: Int
    var needsText: Bool = false
    var errorDescription: String? { message }
}

/// Talks to the Kosherize server (see server/README.md).
final class APIClient {
    static let shared = APIClient()

    let baseURL: URL = {
        let s = Bundle.main.object(forInfoDictionaryKey: "KosherizeAPIBaseURL") as? String
        return URL(string: s ?? "http://localhost:3000")!
    }()

    var token: String? { SharedStore.shared.token }

    private func request<T: Decodable>(_ path: String, method: String = "GET", body: Encodable? = nil) async throws -> T {
        var req = URLRequest(url: baseURL.appendingPathComponent(path))
        req.httpMethod = method
        req.timeoutInterval = 120
        if let body {
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
            req.httpBody = try JSONEncoder().encode(AnyEncodable(body))
        }
        if let token { req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        let (data, response) = try await URLSession.shared.data(for: req)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(status) else {
            let obj = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
            throw APIError(message: obj?["error"] as? String ?? "Something went wrong.", status: status,
                           needsText: obj?["needsText"] as? Bool ?? false)
        }
        if T.self == Empty.self { return Empty() as! T }
        return try JSONDecoder().decode(T.self, from: data)
    }

    struct Empty: Decodable {}
    private struct RecipeEnvelope: Decodable { var recipe: Recipe }
    private struct IdEnvelope: Decodable { var id: Int }

    func config() async throws -> AppConfig { try await request("api/config") }

    func extract(url: String?, text: String? = nil) async throws -> Recipe {
        struct Body: Encodable { var url: String?; var text: String? }
        let env: RecipeEnvelope = try await request("api/extract", method: "POST", body: Body(url: url, text: text))
        return env.recipe
    }

    func kosherize(_ recipe: Recipe, settings: KosherSettings) async throws -> KosherResult {
        struct Body: Encodable { var recipe: Recipe; var settings: KosherSettings }
        return try await request("api/kosherize", method: "POST", body: Body(recipe: recipe, settings: settings))
    }

    func auth(signup: Bool, email: String, password: String, settings: KosherSettings) async throws -> AuthResponse {
        struct Body: Encodable { var email: String; var password: String; var settings: KosherSettings }
        return try await request(signup ? "api/auth/signup" : "api/auth/login", method: "POST",
                                 body: Body(email: email, password: password, settings: settings))
    }

    func saveSettings(_ settings: KosherSettings) async throws {
        let _: KosherSettings = try await request("api/me/settings", method: "PUT", body: settings)
    }

    func savedRecipes() async throws -> [SavedRecipe] { try await request("api/me/recipes") }

    func save(_ recipe: Recipe, settings: KosherSettings) async throws {
        struct Body: Encodable { var recipe: Recipe; var settings: KosherSettings }
        let _: IdEnvelope = try await request("api/me/recipes", method: "POST", body: Body(recipe: recipe, settings: settings))
    }

    func deleteRecipe(id: Int) async throws {
        let _: Empty = try await request("api/me/recipes/\(id)", method: "DELETE")
    }

    func deleteAccount() async throws {
        let _: Empty = try await request("api/me", method: "DELETE")
    }
}

private struct AnyEncodable: Encodable {
    let value: Encodable
    init(_ value: Encodable) { self.value = value }
    func encode(to encoder: Encoder) throws { try value.encode(to: encoder) }
}
