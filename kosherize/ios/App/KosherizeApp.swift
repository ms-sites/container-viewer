import SwiftUI
import AppTrackingTransparency
import GoogleMobileAds

@main
struct KosherizeApp: App {
    @StateObject private var model = AppModel()
    @Environment(\.scenePhase) private var phase

    var body: some Scene {
        WindowGroup {
            RootView()
                .environmentObject(model)
                .onOpenURL { model.handle(url: $0) }
                .onChange(of: phase) { p in
                    if p == .active {
                        SharedStore.shared.reload()
                        model.startAdsOnce()
                    }
                }
        }
    }
}

@MainActor
final class AppModel: ObservableObject {
    @Published var config = AppConfig(options: DefaultOptions.options, mealTypes: DefaultOptions.mealTypes)
    @Published var path: [Recipe] = []
    @Published var pendingLink: String?
    private var adsStarted = false

    init() {
        Task { if let c = try? await APIClient.shared.config() { config = c } }
    }

    /// kosherize://open?url=https://... (used by an iOS Shortcut or other apps).
    func handle(url: URL) {
        let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems
        if let link = items?.first(where: { $0.name == "url" || $0.name == "text" })?.value {
            pendingLink = link
        }
    }

    /// Ask for tracking permission (required by Apple before personalised ads), then start AdMob.
    func startAdsOnce() {
        guard !adsStarted else { return }
        adsStarted = true
        ATTrackingManager.requestTrackingAuthorization { _ in
            DispatchQueue.main.async { MobileAds.shared.start(completionHandler: nil) }
        }
    }
}

struct RootView: View {
    var body: some View {
        TabView {
            HomeView().tabItem { Label("Recipes", systemImage: "fork.knife") }
            SavedView().tabItem { Label("Saved", systemImage: "bookmark") }
            AccountView().tabItem { Label("Account", systemImage: "person.crop.circle") }
        }
    }
}
