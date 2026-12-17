import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import Header from "../../../../components/sites/mkt88/app/Header";
import RegionButtons from "../../../../components/sites/mkt88/app/RegionButtons";
import Footer from "../../../../components/sites/mkt88/app/Footer";
import GoogleAdsense from "../../../../components/GoogleAdsense";
import { GUIDES, getGuide } from "../../../../lib/guides";

type Props = { params: Promise<{ slug: string }> };
const BASE = "https://www.mkt88.my";

export const dynamicParams = false;

export function generateStaticParams() {
  return GUIDES.map((guide) => ({ slug: guide.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const guide = getGuide(slug);
  if (!guide) return {};
  const url = BASE + "/guides/" + guide.slug;
  return {
    title: guide.title + " | MKT88",
    description: guide.description,
    alternates: { canonical: "/guides/" + guide.slug },
    openGraph: {
      type: "article",
      url,
      title: guide.title,
      description: guide.description,
      siteName: "MKT88 4D",
      modifiedTime: guide.updated + "T00:00:00+08:00",
    },
  };
}

export default async function GuidePage({ params }: Props) {
  const { slug } = await params;
  const guide = getGuide(slug);
  if (!guide) notFound();

  const related = GUIDES.filter((item) => item.slug !== guide.slug);
  const dateLabel = new Intl.DateTimeFormat("en-MY", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(guide.updated + "T00:00:00Z"));
  const url = BASE + "/guides/" + guide.slug;
  const articleSchema = {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: guide.title,
    description: guide.description,
    datePublished: guide.updated,
    dateModified: guide.updated,
    inLanguage: "en",
    isAccessibleForFree: true,
    mainEntityOfPage: url,
    author: { "@type": "Organization", name: "MKT88 4D", url: BASE + "/" },
    publisher: { "@type": "Organization", name: "MKT88 4D", url: BASE + "/" },
  };

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(articleSchema).replace(/</g, "\\u003c") }} />
      <Header />
      <RegionButtons />
      <main className="container flex-shrink-0" style={{ maxWidth: 900, minHeight: "60vh" }}>
        <article style={{ padding: "24px 4px 36px", color: "var(--j-ink)" }}>
          <nav aria-label="Breadcrumb" style={{ marginBottom: 16, fontSize: 13 }}>
            <Link href="/guides" style={{ color: "var(--brand)", fontWeight: 700, textDecoration: "none" }}>Guides</Link>
            <span aria-hidden="true" style={{ margin: "0 7px", color: "#777" }}>/</span>
            <span style={{ color: "#666" }}>{guide.readingMinutes} min read</span>
          </nav>

          <header style={{ marginBottom: 24 }}>
            <h1 style={{ margin: "0 0 12px", fontSize: "clamp(27px, 4.5vw, 38px)", lineHeight: 1.18, fontWeight: 800 }}>{guide.title}</h1>
            <p style={{ maxWidth: "68ch", margin: "0 0 12px", fontSize: 17.5, lineHeight: 1.65, color: "#333" }}>{guide.dek}</p>
            <p style={{ margin: 0, fontSize: 13, color: "#666" }}>By MKT88 4D Editorial · Updated <time dateTime={guide.updated}>{dateLabel}</time></p>
          </header>

          <div style={{ maxWidth: "72ch", fontSize: 16, lineHeight: 1.75 }}>
            {guide.sections.map((section, index) => (
              <section key={section.heading} style={{ marginTop: index === 0 ? 0 : 28 }}>
                <h2 style={{ margin: "0 0 10px", fontSize: 22, lineHeight: 1.35, fontWeight: 750 }}>{section.heading}</h2>
                {section.paragraphs.map((paragraph) => <p key={paragraph} style={{ margin: "0 0 12px" }}>{paragraph}</p>)}
                {section.bullets?.length ? (
                  <ul style={{ margin: "8px 0 12px", paddingLeft: 22 }}>
                    {section.bullets.map((item) => <li key={item} style={{ marginBottom: 6 }}>{item}</li>)}
                  </ul>
                ) : null}
              </section>
            ))}
          </div>

          <aside style={{ marginTop: 32, padding: "15px 17px", borderRadius: 12, background: "#fff7ed", border: "1px solid #fed7aa", fontSize: 14.5, lineHeight: 1.65 }}>
            <strong>Reference information, not advice.</strong> MKT88 4D is independent of lottery operators. Past appearances and statistics do not predict future draws. If you play, do so legally and responsibly, only for entertainment and within your means.
          </aside>

          <section aria-labelledby="related-guides" style={{ marginTop: 34 }}>
            <h2 id="related-guides" style={{ fontSize: 20, margin: "0 0 12px" }}>Continue reading</h2>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))", gap: 12 }}>
              {related.map((item) => (
                <Link key={item.slug} href={"/guides/" + item.slug} style={{ padding: 14, borderRadius: 12, background: "#fff", border: "1px solid var(--j-border-soft)", color: "inherit", textDecoration: "none", fontWeight: 700, lineHeight: 1.4 }}>
                  {item.title}
                </Link>
              ))}
            </div>
          </section>
        </article>
      </main>
      <Footer />
      <GoogleAdsense />
    </>
  );
}

