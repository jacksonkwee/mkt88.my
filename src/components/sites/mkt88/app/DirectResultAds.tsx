"use client";

import { useEffect, useState } from "react";

type Placement = "leftTop" | "leftBottom" | "rightTop" | "rightBottom" | "bottom";
const PLACEMENT_CLASS: Record<Placement, string> = {
  leftTop: "left-top",
  leftBottom: "left-bottom",
  rightTop: "right-top",
  rightBottom: "right-bottom",
  bottom: "bottom",
};
interface Unit { enabled: boolean; image: string; link: string; }
interface Ph { enabled: boolean; text: string; link: string; }
interface DirectAds {
  leftTop?: Unit;
  leftBottom?: Unit;
  rightTop?: Unit;
  rightBottom?: Unit;
  bottom?: Unit;
  /** Older API responses used one slot per side and one top slot. */
  left?: Unit;
  right?: Unit;
  top?: Unit;
  placeholder?: Ph;
}

/** Sponsored banners on desktop results pages: two per side rail and one below the results. */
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
    const cssPlacement = PLACEMENT_CLASS[placement];
    return (
      <div key={placement} className={`mkt-result-ad mkt-result-ad--${cssPlacement}`}>
        <a href={ad.link || "#"} target={ad.link ? "_blank" : undefined} rel="noreferrer">
          <img loading="lazy" src={ad.image} alt={`Advertisement (${cssPlacement.replace("-", " ")})`} />
        </a>
      </div>
    );
  };

  const leftTop = direct.leftTop || direct.left;
  const rightTop = direct.rightTop || direct.right;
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

  if (!leftTop && !direct.leftBottom && !rightTop && !direct.rightBottom && !bottom && !placeholder) return null;
  return (
    <>
      {unit("leftTop", leftTop)}
      {unit("leftBottom", direct.leftBottom)}
      {unit("rightTop", rightTop)}
      {unit("rightBottom", direct.rightBottom)}
      {bottomAd || placeholder}
    </>
  );
}
