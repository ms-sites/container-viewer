import UIKit
import SwiftUI
import UniformTypeIdentifiers

/// Appears in the iOS share sheet ("Kosherize") for links and text shared from
/// TikTok, Instagram, YouTube, Safari, etc. It reads the link, asks the server
/// for the recipe and shows it right in the sheet with the user's kosher settings.
final class ShareViewController: UIViewController {
    override func viewDidLoad() {
        super.viewDidLoad()
        let model = ShareModel(close: { [weak self] in
            self?.extensionContext?.completeRequest(returningItems: nil)
        })
        let host = UIHostingController(rootView: ShareRootView(model: model))
        addChild(host)
        host.view.frame = view.bounds
        host.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.addSubview(host.view)
        host.didMove(toParent: self)

        Task { await model.load(from: extensionContext?.inputItems as? [NSExtensionItem] ?? []) }
    }
}

@MainActor
final class ShareModel: ObservableObject {
    @Published var recipe: Recipe?
    @Published var error: String?
    @Published var needsText = false
    @Published var pasted = ""
    private var link: String?
    let close: () -> Void

    init(close: @escaping () -> Void) { self.close = close }

    func load(from items: [NSExtensionItem]) async {
        link = await Self.findLink(in: items)
        guard link != nil else { error = "No link found in what was shared."; return }
        await extract()
    }

    func extract(text: String? = nil) async {
        error = nil
        do {
            let r = try await APIClient.shared.extract(url: link, text: text)
            SharedStore.shared.addRecent(r) // shows up under "Recent" in the app
            recipe = r
        } catch let e as APIError where e.needsText {
            needsText = true
        } catch {
            self.error = error.localizedDescription
        }
    }

    private static func findLink(in items: [NSExtensionItem]) async -> String? {
        for item in items {
            for provider in item.attachments ?? [] {
                if provider.hasItemConformingToTypeIdentifier(UTType.url.identifier),
                   let url = try? await provider.loadItem(forTypeIdentifier: UTType.url.identifier) as? URL {
                    return url.absoluteString
                }
                if provider.hasItemConformingToTypeIdentifier(UTType.plainText.identifier),
                   let text = try? await provider.loadItem(forTypeIdentifier: UTType.plainText.identifier) as? String,
                   let range = text.range(of: #"https?://\S+"#, options: .regularExpression) {
                    return String(text[range])
                }
            }
            if let text = item.attributedContentText?.string,
               let range = text.range(of: #"https?://\S+"#, options: .regularExpression) {
                return String(text[range])
            }
        }
        return nil
    }
}

struct ShareRootView: View {
    @ObservedObject var model: ShareModel

    var body: some View {
        NavigationStack {
            Group {
                if let recipe = model.recipe {
                    RecipeView(recipe: recipe)
                } else if model.needsText {
                    Form {
                        Text("We couldn’t read the recipe from that post. Paste its caption or ingredient list:")
                        TextEditor(text: $model.pasted).frame(minHeight: 160)
                        Button("Get the recipe") { Task { await model.extract(text: model.pasted) } }
                            .disabled(model.pasted.isEmpty)
                    }
                } else if let error = model.error {
                    Text(error).padding()
                } else {
                    VStack(spacing: 12) {
                        ProgressView()
                        Text("Watching the video and writing up the recipe…").foregroundStyle(.secondary)
                    }
                }
            }
            .navigationTitle("Kosherize")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) { Button("Done", action: model.close) }
            }
        }
    }
}
