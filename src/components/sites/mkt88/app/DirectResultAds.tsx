"use client";

import { useEffect, useState } from "react";

type Placement = "left" | "right" | "bottom";
interface Unit { enabled: boolean; image: string; link: string; }
interface Ph { enabled: boolean; text: string; link: string; }
interface DirectAds {
  left?: Unit;
  right?: Unit;
  bottom?: Unit;
  /** Older API responses used this name before the three placements were split. */
  top?: Unit;
  placeholder?: Ph;
}

/** Sponsored banners on desktop results pages: left rail, right rail and below the results. */
export default function DirectResultAds() {
  const [direct, setDirect] = useState<DirectAds | null>(null);
  useEffect(() => {
    fetch("/api/site-content")
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (j && j.ads && j.ads.direct) setDirect(j.ads.direct);
      })
      .catch(() => {});
  }, []);
  if (!direct) return null;

  const unit = (placement: Placement, ad?: Unit) => {
    if (!ad || !ad.enabled || !ad.image) return null;
    return (
      <div key={placement} className={`mkt-result-ad mkt-result-ad--${placement}`}>
        <a href={ad.link || "#"} target={ad.link ? "_blank" : undefined} rel="noreferrer">
          <img loading="lazy" src={ad.image} alt={`Advertisement (${placement})`} />
        </a>
      </div>
    );
  };

  const bottom = direct.bottom || direct.top;
  const bottomAd = unit("bottom", bottom);
  const ph = direct.placeholder;
  const placeholder = !bottomAd && ph && ph.enabled && ph.text ? (
    <div className="mkt-result-ad mkt-result-ad--bottom">
      <a
        href={ph.link || "#"}
        target={ph.link ? "_blank" : undefined}
        rel="noreferrer"
        style={{ display: "block", border: "1px dashed #aaa", color: "#555", padding: "18px", fontSize: 14, textDecoration: "none", borderRadius: 6, background: "#fafafa" }}
      >
        {ph.text}
      </a>
    </div>
  ) : null;

  if (!direct.left && !direct.right && !bottom && !placeholder) return null;
  return (
    <>
      {unit("left", direct.left)}
      {unit("right", direct.right)}
      {bottomAd || placeholder}
    </>
  );
}
