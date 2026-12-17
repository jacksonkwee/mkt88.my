import type { Metadata } from "next";
import Header from "../../../components/sites/mkt88/app/Header";
import RegionButtons from "../../../components/sites/mkt88/app/RegionButtons";
import LotteryGrid from "../../../components/sites/mkt88/app/LotteryGrid";
import Footer from "../../../components/sites/mkt88/app/Footer";
import LiveResults from "../../../components/sites/mkt88/app/LiveResults";
import DirectTopAd from "../../../components/sites/mkt88/app/DirectTopAd";
import GoogleAdsense from "../../../components/GoogleAdsense";

export const metadata: Metadata = {
  title: "Live 4D Results Today – Magnum, Sports Toto, Da Ma Cai | MKT88",
  description:
    "Check today's live 4D results for Magnum, Sports Toto, Da Ma Cai, Singapore Pools, Sabah 88, Sandakan, Cash Sweep, Grand Dragon and more.",
  alternates: { canonical: "/4dresults" },
};

export default function FourDResultsPage() {
  return (
    <>
      <Header />
      <RegionButtons />
      <main className="container flex-shrink-0">
        <div className="row">
          <div className="col-sm-12">
            <DirectTopAd />
            <LotteryGrid />
          </div>
        </div>
      </main>
      <Footer />
      <GoogleAdsense />
      <LiveResults />
    </>
  );
}
