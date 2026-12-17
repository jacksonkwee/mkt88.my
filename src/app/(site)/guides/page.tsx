import type { Metadata } from "next";
import Link from "next/link";
import Header from "../../../components/sites/mkt88/app/Header";
import RegionButtons from "../../../components/sites/mkt88/app/RegionButtons";
import Footer from "../../../components/sites/mkt88/app/Footer";
import GoogleAdsense from "../../../components/GoogleAdsense";
import { GUIDES } from "../../../lib/guides";

export const metadata: Metadata = {
  title: "4D Results Guides – How to Read, Check & Research Numbers | MKT88",
  description: "Practical MKT88 4D guides: read result tables, understand how results are checked, use number history and follow a draw-day verification routine.",
  alternates: { canonical: "/guides" },
};

export default function GuidesPage() {
  return (
    <>
      <Header />
      <RegionButtons />
      <main className="container flex-shrink-0" style={{ maxWidth: 980, minHeight: "60vh" }}>
        <article style={{ padding: "24px 4px 34px", color: "var(--j-ink)" }}>
          <p style={{ margin: "0 0 8px", color: "var(--brand)", fontSize: 13, fontWeight: 800, letterSpacing: "0.08em", textTransform: "uppercase" }}>MKT88 4D · Help &amp; Research</p>
          <h1 style={{ margin: "0 0 12px", fontSize: "clamp(26px, 4vw, 34px)", lineHeight: 1.18, fontWeight: 800 }}>4D Results Guides</h1>
          <p style={{ maxWidth: "72ch", margin: "0 0 22px", fontSize: 16, lineHeight: 1.7 }}>
            These guides explain how to read an MKT88 result card, how published results are collected and checked, and how to use number history responsibly. They are written for people who want to understand the information on the board, not for predicting future draws.
          </p>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(250px, 1fr))", gap: 16 }}>
            {GUIDES.map((guide, index) => (
              <section key={guide.slug} style={{ display: "flex", flexDirection: "column", padding: 18, borderRadius: 16, background: "#fff", border: "1px solid var(--j-border-soft)", boxShadow: "0 4px 16px rgba(16, 42, 139, 0.06)" }}>
                <span style={{ fontSize: 12, fontWeight: 800, color: "var(--brand)" }}>GUIDE {index + 1} · {guide.readingMinutes} MIN READ</span>
                <h2 style={{ margin: "8px 0", fontSize: 19, lineHeight: 1.3 }}>
                  <Link href={"/guides/" + guide.slug} style={{ color: "inherit", textDecoration: "none" }}>{guide.title}</Link>
                </h2>
                <p style={{ flex: 1, margin: "0 0 14px", fontSize: 14.5, lineHeight: 1.62, color: "#444" }}>{guide.dek}</p>
                <Link href={"/guides/" + guide.slug} style={{ alignSelf: "flex-start", color: "#cc0000", fontWeight: 700, textDecoration: "none" }}>
                  Read guide →
                </Link>
              </section>
            ))}
          </div>

          <aside style={{ marginTop: 24, padding: "14px 16px", borderRadius: 12, background: "#f5f7ff", fontSize: 14, lineHeight: 1.6 }}>
            <strong>Independent information only.</strong> MKT88 does not sell tickets, accept bets or pay prizes. Historical statistics describe past draws and do not predict future outcomes. Always verify important results with the official lottery operator.
          </aside>
        </article>
      </main>
      <Footer />
      <GoogleAdsense />
    </>
  );
}

