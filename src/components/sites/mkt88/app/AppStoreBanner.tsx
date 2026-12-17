"use client";

import { tr, useLang } from "../../../../lib/i18n";

export default function AppStoreBanner() {
  const [lang] = useLang();
  return (
    <aside aria-label={tr("appPromoTitle", lang)} style={{ maxWidth: 980, margin: "10px auto 4px", padding: "0 12px" }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: 12,
          padding: "12px 16px",
          borderRadius: 16,
          background: "linear-gradient(135deg, #102a8b 0%, #1633c7 58%, #0b74d1 100%)",
          color: "#fff",
          boxShadow: "0 8px 24px rgba(16, 42, 139, 0.18)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 12, flex: "1 1 300px", minWidth: 220 }}>
          <img
            src="/sites/mkt88/app/mkt88-app-icon-512.png"
            alt=""
            width={46}
            height={46}
            style={{ width: 46, height: 46, borderRadius: 11, flexShrink: 0 }}
          />
          <div>
            <strong style={{ display: "block", fontSize: 15, lineHeight: 1.25 }}>{tr("appPromoTitle", lang)}</strong>
            <span style={{ display: "block", marginTop: 3, fontSize: 12.5, lineHeight: 1.4, opacity: 0.92 }}>{tr("appPromoText", lang)}</span>
          </div>
        </div>
        <a
          href="https://play.google.com/store/apps/details?id=com.mkt88.app"
          target="_blank"
          rel="noopener noreferrer"
          aria-label={tr("appPromoBadge", lang)}
          style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", minHeight: 48, flexShrink: 0 }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/sites/mkt88/app/google-play-badge.png"
            alt={tr("appPromoBadge", lang)}
            style={{ height: 56, width: "auto", display: "block" }}
          />
        </a>
      </div>
    </aside>
  );
}
