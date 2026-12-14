import SwiftUI

struct HomeView: View {
    @EnvironmentObject var model: AppModel
    @ObservedObject var store = SharedStore.shared
    @State private var link = ""
    @State private var pastedText = ""
    @State private var needsText = false
    @State private var loading = false
    @State private var error: String?

    var body: some View {
        NavigationStack(path: $model.path) {
            List {
                Section {
                    TextField("Paste a TikTok, Instagram or YouTube link", text: $link)
                        .keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
                    PasteButton(payloadType: String.self) { strings in
                        if let s = strings.first { link = s }
                    }
                    if needsText {
                        Text("We couldn’t read the recipe from that link. Paste the caption or description:")
                            .font(.caption).foregroundStyle(.secondary)
                        TextEditor(text: $pastedText).frame(minHeight: 120)
                    }
                    Button {
                        Task { await extract() }
                    } label: {
                        HStack {
                            if loading { ProgressView() }
                            Text(loading ? "Writing up the recipe…" : "Get the recipe").bold()
                        }.frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.borderedProminent)
                    .disabled(loading || (link.isEmpty && pastedText.isEmpty))
                    if let error { Text(error).foregroundStyle(.red) }
                } header: {
                    Text("Any cooking video → a kosher recipe")
                } footer: {
                    Text("Tip: in TikTok, Instagram or YouTube tap Share → Kosherize. First time, tap “More” and turn Kosherize on.")
                }

                Section { BannerAdView().frame(height: 50) }

                if !store.recent.isEmpty {
                    Section("Recent") {
                        ForEach(store.recent, id: \.self) { r in
                            NavigationLink(value: r) { RecipeRow(recipe: r) }
                        }
                    }
                }
            }
            .navigationTitle("Kosherize")
            .navigationDestination(for: Recipe.self) { recipe in
                RecipeScreen(recipe: recipe)
            }
            .onChange(of: model.pendingLink) { l in
                guard let l else { return }
                link = l
                model.pendingLink = nil
                Task { await extract() }
            }
        }
    }

    private func extract() async {
        loading = true
        error = nil
        defer { loading = false }
        do {
            let recipe = try await APIClient.shared.extract(url: link.isEmpty ? nil : link, text: needsText ? pastedText : nil)
            store.addRecent(recipe)
            needsText = false
            pastedText = ""
            model.path.append(recipe)
        } catch let e as APIError where e.needsText {
            needsText = true
        } catch {
            self.error = error.localizedDescription
        }
    }
}

struct RecipeRow: View {
    let recipe: Recipe
    var body: some View {
        HStack {
            if let t = recipe.source?.thumbnail, let url = URL(string: t) {
                AsyncImage(url: url) { $0.resizable().scaledToFill() } placeholder: { Color.gray.opacity(0.2) }
                    .frame(width: 44, height: 60).clipShape(RoundedRectangle(cornerRadius: 8))
            }
            VStack(alignment: .leading) {
                Text(recipe.title).font(.headline)
                if let p = recipe.source?.platform { Text(p.capitalized).font(.caption).foregroundStyle(.secondary) }
            }
        }
    }
}

/// Recipe screen inside the app: adds the banner ad and saving.
struct RecipeScreen: View {
    let recipe: Recipe
    @EnvironmentObject var model: AppModel
    @ObservedObject var store = SharedStore.shared
    @State private var message: String?
    @State private var showAccount = false

    var body: some View {
        RecipeView(recipe: recipe, options: model.config.options, mealTypes: model.config.mealTypes, onSave: save) {
            BannerAdView().frame(height: 50)
        }
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if let s = recipe.source?.url, let url = URL(string: s) {
                ShareLink(item: url)
            }
        }
        .alert(message ?? "", isPresented: Binding(get: { message != nil }, set: { if !$0 { message = nil } })) {}
        .sheet(isPresented: $showAccount) {
            NavigationStack { AccountView(prompt: "Create a free account to save recipes") }
        }
    }

    private func save() {
        guard store.isSignedIn else { showAccount = true; return }
        Task {
            do {
                try await APIClient.shared.save(recipe, settings: store.settings)
                message = "Saved"
            } catch {
                message = error.localizedDescription
            }
        }
    }
}
