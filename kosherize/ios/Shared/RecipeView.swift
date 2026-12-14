import SwiftUI

/// Shows a recipe with the user's kosher settings applied. Used by the app and
/// the Share Extension. `adSlot` lets the app insert a banner between sections.
struct RecipeView<AdSlot: View>: View {
    let recipe: Recipe
    @ObservedObject var store = SharedStore.shared
    var options: [KosherOption] = DefaultOptions.options
    var mealTypes: [MealTypeOption] = DefaultOptions.mealTypes
    var onSave: (() -> Void)?
    var adSlot: () -> AdSlot

    @State private var result: KosherResult?
    @State private var error: String?
    @State private var showOptions = false

    init(recipe: Recipe,
         options: [KosherOption] = DefaultOptions.options,
         mealTypes: [MealTypeOption] = DefaultOptions.mealTypes,
         onSave: (() -> Void)? = nil,
         @ViewBuilder adSlot: @escaping () -> AdSlot) {
        self.recipe = recipe
        self.options = options
        self.mealTypes = mealTypes
        self.onSave = onSave
        self.adSlot = adSlot
    }

    private var shown: Recipe { result?.recipe ?? recipe }

    var body: some View {
        List {
            header
            Section {
                DisclosureGroup(isExpanded: $showOptions) {
                    KosherOptionsView(settings: $store.settings, options: options, mealTypes: mealTypes)
                } label: {
                    VStack(alignment: .leading) {
                        Text("Kosher settings").font(.headline)
                        Text(activeSummary).font(.caption).foregroundStyle(.secondary)
                    }
                }
            }
            if let result, !(result.changes.isEmpty && result.warnings.isEmpty) {
                Section("What we changed") {
                    ForEach(result.changes, id: \.self) { c in
                        VStack(alignment: .leading, spacing: 2) {
                            Text(c.from).strikethrough().foregroundStyle(.secondary)
                            Text("→ \(c.to)").fontWeight(.semibold)
                            Text(c.reason).font(.caption).foregroundStyle(.secondary)
                        }
                    }
                    ForEach(result.warnings, id: \.self) { w in
                        Label(w, systemImage: "exclamationmark.triangle").foregroundStyle(.orange)
                    }
                }
            }
            Section("Ingredients") {
                ForEach(shown.ingredients) { IngredientRow(ingredient: $0) }
            }
            Section { adSlot() }
            Section("Instructions") {
                ForEach(Array(shown.steps.enumerated()), id: \.offset) { i, step in
                    HStack(alignment: .top, spacing: 10) {
                        Text("\(i + 1)").font(.headline).foregroundStyle(.secondary)
                        Text(step)
                    }
                }
            }
            if let tips = shown.tips, !tips.isEmpty {
                Section("Tips") { ForEach(tips, id: \.self) { Text($0) } }
            }
            if let result {
                Section("Kashrus notes") { ForEach(result.notes, id: \.self) { Text($0).font(.callout) } }
            }
            if let error { Text(error).foregroundStyle(.red) }
        }
        .listStyle(.insetGrouped)
        .task(id: store.settings) { await apply() }
    }

    private var header: some View {
        Section {
            if let t = recipe.source?.thumbnail, let url = URL(string: t) {
                AsyncImage(url: url) { $0.resizable().scaledToFill() } placeholder: { Color.gray.opacity(0.2) }
                    .frame(height: 220).clipped().listRowInsets(EdgeInsets())
            }
            VStack(alignment: .leading, spacing: 6) {
                if let meal = result?.mealType { MealBadge(mealType: meal) }
                Text(shown.title).font(.title2.bold())
                if let d = shown.description, !d.isEmpty { Text(d).foregroundStyle(.secondary) }
                Text([shown.servings, shown.totalTime].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " · "))
                    .font(.caption).foregroundStyle(.secondary)
                HStack {
                    if let onSave { Button("Save", systemImage: "bookmark", action: onSave).buttonStyle(.borderedProminent) }
                    if let s = recipe.source?.url, let url = URL(string: s) {
                        Link(destination: url) { Label("Original", systemImage: "play.rectangle") }.buttonStyle(.bordered)
                    }
                }
            }
        }
    }

    private var activeSummary: String {
        let on = options.filter { store.settings[$0.id] && ($0.requires == nil || store.settings[$0.requires!]) }.map(\.label)
        return on.isEmpty ? "Standard kosher" : on.joined(separator: " · ")
    }

    private func apply() async {
        do {
            // Small debounce so flipping several toggles makes one request.
            try await Task.sleep(nanoseconds: 150_000_000)
            result = try await APIClient.shared.kosherize(recipe, settings: store.settings)
            error = nil
            if store.isSignedIn { try? await APIClient.shared.saveSettings(store.settings) }
        } catch is CancellationError {
        } catch {
            self.error = error.localizedDescription
        }
    }
}

extension RecipeView where AdSlot == EmptyView {
    init(recipe: Recipe, options: [KosherOption] = DefaultOptions.options, mealTypes: [MealTypeOption] = DefaultOptions.mealTypes, onSave: (() -> Void)? = nil) {
        self.init(recipe: recipe, options: options, mealTypes: mealTypes, onSave: onSave, adSlot: { EmptyView() })
    }
}

struct IngredientRow: View {
    let ingredient: Ingredient
    @State private var done = false

    var body: some View {
        Button { done.toggle() } label: {
            HStack(alignment: .top, spacing: 10) {
                Image(systemName: done ? "checkmark.circle.fill" : "circle").foregroundStyle(done ? .green : .secondary)
                VStack(alignment: .leading, spacing: 4) {
                    (Text(ingredient.amount.isEmpty ? "" : ingredient.amount + " ").bold()
                     + Text(ingredient.name).foregroundColor(ingredient.changed == true ? .green : .primary)
                     + Text(ingredient.notes.map { $0.isEmpty ? "" : ", \($0)" } ?? "").foregroundColor(.secondary))
                        .strikethrough(done)
                    if let o = ingredient.original {
                        Text("instead of \(o)").font(.caption).foregroundStyle(.secondary)
                    }
                    if let labels = ingredient.labels, !labels.isEmpty {
                        FlowLabels(labels: labels)
                    }
                    ForEach(ingredient.kashrusNotes ?? [], id: \.self) {
                        Text($0).font(.caption).foregroundStyle(.secondary)
                    }
                }
            }
        }
        .buttonStyle(.plain)
    }
}

struct FlowLabels: View {
    let labels: [String]
    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 6) {
                ForEach(labels, id: \.self) {
                    Text($0).font(.caption2.weight(.semibold))
                        .padding(.horizontal, 8).padding(.vertical, 3)
                        .background(Color.blue.opacity(0.1), in: Capsule())
                        .foregroundStyle(.blue)
                }
            }
        }
    }
}

struct MealBadge: View {
    let mealType: String
    var body: some View {
        let (text, color): (String, Color) = switch mealType {
        case "meat": ("Fleishig", .red)
        case "dairy": ("Milchig", .blue)
        default: ("Parve", .green)
        }
        Text(text).font(.caption.bold()).padding(.horizontal, 10).padding(.vertical, 3)
            .background(color, in: Capsule()).foregroundStyle(.white)
    }
}
