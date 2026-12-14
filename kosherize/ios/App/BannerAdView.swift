import SwiftUI
import GoogleMobileAds

/// AdMob banner. The ad unit id comes from Info.plist (KosherizeBannerAdUnitID).
struct BannerAdView: UIViewRepresentable {
    func makeUIView(context: Context) -> BannerView {
        let banner = BannerView(adSize: AdSizeBanner)
        banner.adUnitID = Bundle.main.object(forInfoDictionaryKey: "KosherizeBannerAdUnitID") as? String
        banner.rootViewController = UIApplication.shared.connectedScenes
            .compactMap { ($0 as? UIWindowScene)?.keyWindow?.rootViewController }.first
        banner.load(Request())
        return banner
    }

    func updateUIView(_ uiView: BannerView, context: Context) {}
}
