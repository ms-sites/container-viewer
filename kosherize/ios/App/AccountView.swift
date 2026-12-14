import SwiftUI

struct AccountView: View {
    var prompt: String? = nil
    @EnvironmentObject var model: AppModel
    @ObservedObject var store = SharedStore.shared
    @Environment(\.dismiss) private var dismiss
    @State private var email = ""
    @State private var password = ""
    @State private var error: String?
    @State private var busy = false
    @State private var confirmDelete = false

    var body: some View {
        NavigationStack {
            Form {
                if store.isSignedIn {
                    Section("Signed in") { Text(store.email ?? "") }
                    Section("Default kosher settings") {
                        KosherOptionsView(settings: $store.settings, options: model.config.options, mealTypes: model.config.mealTypes)
                    }
                    Section {
                        Button("Sign out") { store.token = nil; store.email = nil }
                        Button("Delete account", role: .destructive) { confirmDelete = true }
                    }
                } else {
                    Section {
                        Text(prompt ?? "An account is optional. It saves your recipes and keeps your kosher settings on every device.")
                            .foregroundStyle(.secondary)
                        TextField("Email", text: $email).textContentType(.emailAddress)
                            .keyboardType(.emailAddress).textInputAutocapitalization(.never)
                        SecureField("Password (8+ characters)", text: $password).textContentType(.password)
                        if let error { Text(error).foregroundStyle(.red) }
                    }
                    Section {
                        Button("Sign in") { Task { await auth(signup: false) } }.disabled(busy)
                        Button("Create account") { Task { await auth(signup: true) } }.disabled(busy)
                    }
                    Section("Kosher settings on this device") {
                        KosherOptionsView(settings: $store.settings, options: model.config.options, mealTypes: model.config.mealTypes)
                    }
                }
                Section {
                    Text("Kosherize is a cooking guide, not a halachic authority. Ask your rav about any question.")
                        .font(.footnote).foregroundStyle(.secondary)
                }
            }
            .navigationTitle("Account")
            .onChange(of: store.settings) { s in
                if store.isSignedIn { Task { try? await APIClient.shared.saveSettings(s) } }
            }
            .confirmationDialog("Delete your account and all saved recipes?", isPresented: $confirmDelete, titleVisibility: .visible) {
                Button("Delete", role: .destructive) {
                    Task {
                        try? await APIClient.shared.deleteAccount()
                        store.token = nil
                        store.email = nil
                    }
                }
            }
        }
    }

    private func auth(signup: Bool) async {
        busy = true
        defer { busy = false }
        do {
            let r = try await APIClient.shared.auth(signup: signup, email: email, password: password, settings: store.settings)
            store.token = r.token
            store.email = r.email
            if !signup, let s = r.settings { store.settings = s }
            password = ""
            error = nil
            if prompt != nil { dismiss() }
        } catch {
            self.error = error.localizedDescription
        }
    }
}
