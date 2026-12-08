"use client";

import { useEffect, useState } from "react";

type BannerSettings = {
  enabled?: boolean;
  src?: string;
  startsAt?: string;
  endsAt?: string;
};

function inWindow(banner: BannerSettings, now = Date.now()): boolean {
  if (!banner.enabled || !banner.src) return false;
  const starts = banner.startsAt ? Date.parse(banner.startsAt) : 0;
  const ends = banner.endsAt ? Date.parse(banner.endsAt) : 0;
  if (Number.isFinite(starts) && starts > 0 && now < starts) return false;
  if (Number.isFinite(ends) && ends > 0 && now >= ends) return false;
  return true;
}

export default function TopBanner() {
  const [banner, setBanner] = useState<BannerSettings | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    fetch("/api/site-content")
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        setBanner(j?.settings?.banner || null);
      })
      .catch(() => {});
  }, []);
  useEffect(() => {
    if (!banner?.enabled) return;
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, [banner?.enabled]);
  if (!banner || !inWindow(banner, now)) return null;
  return (
    <div style={{ textAlign: "center", background: "#111", padding: "6px 10px" }}>
      <img loading="lazy" src={banner.src} alt="banner" style={{ maxWidth: "100%", maxHeight: 90, borderRadius: 6 }} />
    </div>
  );
}
