import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Header from "../../../../components/sites/mkt88/app/Header";
import RegionButtons from "../../../../components/sites/mkt88/app/RegionButtons";
import PastResultsView from "../../../../components/sites/mkt88/app/PastResultsView";
import Footer from "../../../../components/sites/mkt88/app/Footer";
import { PAST_DATES } from "../../../../components/sites/mkt88/app/past-data";
import GoogleAdsense from "../../../../components/GoogleAdsense";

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
  const title = `4D Results for ${date} - Magnum, Toto, Da Ma Cai | MKT88`;
  const description = `Past 4D draw results for ${date}: Magnum 4D, Sports Toto, Da Ma Cai, Singapore 4D, Sabah 88 and every supported game.`;
  return {
    title,
    description,
    alternates: { canonical: `/past-results/${date}` },
    openGraph: { title, description, url: `/past-results/${date}` },
  };
}

// The app's own archive is read at request time. Pre-rendering this route
// during a build froze whichever dates happened to be present on that machine.
export const dynamic = "force-dynamic";

export default async function PastDatePage({ params }: { params: Promise<{ date: string }> }) {
  const { date } = await params;
  if (!validPastDate(date)) notFound();
  return (
    <>
      <Header />
      {/* The date pages show a toolbar and the captured tables, with no heading
          of their own (measured 14 Oct 2026). */}
      <h1 className="sr-only">Past 4D Results {date} 过去开彩记录</h1>
      <RegionButtons />
      <PastResultsView date={date} />
      <Footer resultAds />
      {PAST_DATES.includes(date) ? <GoogleAdsense /> : null}
    </>
  );
}


