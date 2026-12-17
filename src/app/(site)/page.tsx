import { headers } from "next/headers";
import Header from "../../components/sites/mkt88/app/Header";
import RegionButtons from "../../components/sites/mkt88/app/RegionButtons";
import LotteryGrid from "../../components/sites/mkt88/app/LotteryGrid";
import Footer from "../../components/sites/mkt88/app/Footer";
import AppStoreBanner from "../../components/sites/mkt88/app/AppStoreBanner";
import LiveResults from "../../components/sites/mkt88/app/LiveResults";
import LiveStatusBar from "../../components/LiveStatusBar";
import { getSnapshotForRender } from "../../lib/live-snapshot";
import DirectTopAd from "../../components/sites/mkt88/app/DirectTopAd";
import GoogleAdsense from "../../components/GoogleAdsense";
import SeoText from "../../components/SeoText";
import type { Metadata } from "next";

// The home page inherited its title and description from the root layout but
// never declared a canonical, so /, ?utm=... and the app's own entry URL all
// competed as separate pages. This pins it to the one address.
export const metadata: Metadata = {
  alternates: { canonical: "/" },
};

export default async function Home() {
  /*
   * The installed app opens on this route. Its first screen is AppHome, which
   * covers the site completely - hydrating the eleven result cards and
   * LiveResults behind it took several seconds on a phone, so a tap made just
   * after launch sat in the pre-hydration queue until that work finished.
   *
   * The app gets a tiny shell instead; the full results page is loaded when the
   * reader taps a game or 查看成绩. The website is unchanged.
   */
  const ua = (await headers()).get("user-agent") || "";
  if (/MKT88Android|Capacitor|Android.*;\s*wv/i.test(ua)) {
    return (
      <div id="mkt-app-shell" style={{ minHeight: "100vh", background: "#fff" }}>
        {/* One low-priority HTML prefetch, not eleven RSC prefetches: it warms
            the first tile's route without competing with the home hydration. */}
        <link rel="prefetch" href="/result/magnum" />
      </div>
    );
  }
  /*
   * The app opens on this page, so it must not wait for the sweep of thirteen
   * upstream pages before it can send its first byte - see
   * getSnapshotForRender(). The numbers it cannot fill in here arrive from
   * /api/home-live a moment later, behind the live-pending mask.
   */
  const snap = await getSnapshotForRender().catch(() => null);
  const snapProp = snap ? { cards: snap.cards, perdana: snap.perdana, hari: snap.hari } : undefined;
  return (
    <>
      <Header />
      <RegionButtons />
      <AppStoreBanner />
      <main className="container flex-shrink-0">
        <div className="row">
          <div className="col-sm-12">
            <DirectTopAd />
            <LiveStatusBar />
            <LotteryGrid snap={snapProp} />
          </div>
        </div>
      </main>
      <SeoText
        heading="Live 4D Results 马来西亚 · Singapore · Cambodia"
        paragraphs={[
          "Live 4D results for every draw: Magnum 4D 万能, Magnum Life, Magnum Jackpot Gold, Da Ma Cai 1+3D 大马彩, Sports Toto 4D / 5D / 6D 多多, Singapore Pools 4D 新加坡, Grand Dragon 4D / 6D 豪龙, Nine Lotto 4D / 6D, Sabah 88 4D 沙巴88, Sandakan 4D 山打根, Special Cash Sweep 4D 沙捞越, Perdana 4D 7:30pm and Lucky HariHari 4D / 6D with the jackpot pool.",
          "Each card shows the draw date, draw number, 1st / 2nd / 3rd prize, all Special 特别奖 and Consolation 安慰奖 numbers, and updates within seconds of the official release - no refresh needed.",
          "Tap any result number to open its Number History 开彩记录 (every draw since 25/08/1985), add numbers to Favourites 收藏号码 for a yellow highlight and alerts, or look up any number's picture and meaning in 大伯公 千字图万字图."
        ]}
        links={[
          { href: "/number-history", label: "Number History 开彩记录" },
          { href: "/guides", label: "4D Results Guides" },
          { href: "/dabogong", label: "大伯公 千字图万字图" },
          { href: "/favourites", label: "Favourite Numbers 收藏号码" },
          { href: "/past-results", label: "Past Results 过去开彩" },
          { href: "/lotto-4d", label: "Lotto 4D 柬埔寨" },
          { href: "/result/magnum-4d-jackpot", label: "Magnum 4D Jackpot 万能积宝" },
          { href: "/result/power-toto", label: "Power Toto 6/55 多多积宝" },
          { href: "/singapore-4d-results", label: "Singapore 4D 新加坡" },
          { href: "/sabah-sarawak-4d-results", label: "Sabah Sarawak 东马" }
        ]}
      />
      <Footer />
      <GoogleAdsense />
      <LiveResults />
    </>
  );
}



