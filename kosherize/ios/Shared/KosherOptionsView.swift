import SwiftUI

/// The on-screen kashrut choices: meal type plus a toggle for each standard.
struct KosherOptionsView: View {
    @Binding var settings: KosherSettings
    var options: [KosherOption]
    var mealTypes: [MealTypeOption]

    private var groups: [(String, [KosherOption])] {
        var order: [String] = []
        var byGroup: [String: [KosherOption]] = [:]
        for o in options where o.requires == nil || settings[o.requires!] {
            if byGroup[o.group] == nil { order.append(o.group) }
            byGroup[o.group, default: []].append(o)
        }
        return order.map { ($0, byGroup[$0]!) }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Make it").font(.subheadline.weight(.semibold))
            Picker("Make it", selection: $settings.mealType) {
                ForEach(mealTypes) { Text($0.label).tag($0.id) }
            }
            .pickerStyle(.segmented)

            ForEach(groups, id: \.0) { group, opts in
                VStack(alignment: .leading, spacing: 4) {
                    Text(group.uppercased()).font(.caption).foregroundStyle(.secondary)
                    ForEach(opts) { o in
                        Toggle(isOn: Binding(get: { settings[o.id] }, set: { settings[o.id] = $0 })) {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(o.label).font(.body.weight(.semibold))
                                Text(o.help).font(.caption).foregroundStyle(.secondary)
                            }
                        }
                        .tint(.green)
                        .padding(.vertical, 4)
                    }
                }
            }
        }
    }
}
