import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Header from "../../../../../components/sites/mkt88/app/Header";
import RegionButtons from "../../../../../components/sites/mkt88/app/RegionButtons";
import PastResultsView from "../../../../../components/sites/mkt88/app/PastResultsView";
import Footer from "../../../../../components/sites/mkt88/app/Footer";
import { PAST_DATES } from "../../../../../components/sites/mkt88/app/past-data";
import GoogleAdsense from "../../../../../components/GoogleAdsense";

function validPastDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00Z");
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) return false;
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kuala_Lumpur",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  return value <= today;
}

export async function generateMetadata({ params }: { params: Promise<{ date: string }> }): Promise<Metadata> {
  const { date } = await params;
  const title = `Cambodia 4D Results ${date} - Grand Dragon, Perdana | MKT88`;
  const description = `Cambodia 4D results for ${date}: Grand Dragon, Nine Lotto, Perdana and Lucky HariHari draws.`;
  return {
    title,
    description,
    alternates: { canonical: `/past-results/${date}/cambodia` },
    openGraph: { title, description, url: `/past-results/${date}/cambodia` },
  };
}

// Read the app's own stored archive when the date is requested.
export const dynamic = "force-dynamic";

export default async function CambodiaPastDatePage({ params }: { params: Promise<{ date: string }> }) {
  const { date } = await params;
  if (!validPastDate(date)) notFound();
  return (
    <>
      <Header />
      {/* Same as the Malaysian date pages: no heading of its own. */}
      <h1 className="sr-only">Cambodia 4D Past Results {date} 柬埔寨开彩记录</h1>
      <RegionButtons />
      <PastResultsView date={date} view="kh" />
      <Footer resultAds />
      {PAST_DATES.includes(date) ? <GoogleAdsense /> : null}
    </>
  );
}

