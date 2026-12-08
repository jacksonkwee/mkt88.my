import type { Metadata } from "next";
import Header from "../../../components/sites/mkt88/app/Header";
import RegionButtons from "../../../components/sites/mkt88/app/RegionButtons";
import Footer from "../../../components/sites/mkt88/app/Footer";
import LuckyDrawActivity from "../../../components/LuckyDrawActivity";

export const metadata: Metadata = {
  title: "Monthly Lucky Draw - MKT88",
  description: "MKT88 Monthly Lucky Draw prizes, participation steps and payout rules.",
  alternates: { canonical: "/lucky-draw" },
};

export default function Page() {
  return (
    <>
      <Header />
      <RegionButtons />
      <LuckyDrawActivity />
      <Footer />
    </>
  );
}
