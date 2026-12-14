import SwiftUI

struct SavedView: View {
    @ObservedObject var store = SharedStore.shared
    @State private var items: [SavedRecipe] = []
    @State private var error: String?

    var body: some View {
        NavigationStack {
            Group {
                if !store.isSignedIn {
                    ContentUnavailableCompat(title: "Save your favourites",
                                             message: "Create a free account in the Account tab to save recipes and sync your kosher settings.")
                } else {
                    List {
                        ForEach(items) { item in
                            NavigationLink(value: item.recipe) { RecipeRow(recipe: item.recipe) }
                        }
                        .onDelete { idx in
                            let doomed = idx.map { items[$0] }
                            items.remove(atOffsets: idx)
                            Task { for d in doomed { try? await APIClient.shared.deleteRecipe(id: d.id) } }
                        }
                        if let error { Text(error).foregroundStyle(.red) }
                    }
                    .refreshable { await load() }
                    .task { await load() }
                }
            }
            .navigationTitle("Saved")
            .navigationDestination(for: Recipe.self) { RecipeScreen(recipe: $0) }
        }
    }

    private func load() async {
        do { items = try await APIClient.shared.savedRecipes(); error = nil }
        catch { self.error = error.localizedDescription }
    }
}

/// ContentUnavailableView is iOS 17+; this keeps iOS 16 support.
struct ContentUnavailableCompat: View {
    let title: String
    let message: String
    var body: some View {
        VStack(spacing: 12) {
            Image(systemName: "bookmark").font(.largeTitle).foregroundStyle(.secondary)
            Text(title).font(.title3.bold())
            Text(message).multilineTextAlignment(.center).foregroundStyle(.secondary)
        }.padding()
    }
}
