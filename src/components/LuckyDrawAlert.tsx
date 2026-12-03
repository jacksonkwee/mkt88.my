"use client";

import type { Lang } from "../lib/i18n";

const ALERT_IMAGES: Record<Lang, string> = {
  en: "/sites/mkt88/app/app-home/lucky-alert-en.png",
  ms: "/sites/mkt88/app/app-home/lucky-alert-ms.png",
  zh: "/sites/mkt88/app/app-home/lucky-alert-zh.png",
};

const COPY: Record<Lang, { alt: string; close: string }> = {
  en: {
    alt: "MKT88 Monthly Lucky Draw winner alert",
    close: "Close",
  },
  ms: {
    alt: "Pemberitahuan pemenang Cabutan Bertuah Bulanan MKT88",
    close: "Tutup",
  },
  zh: {
    alt: "MKT88 每月幸运抽奖中奖提醒",
    close: "关闭",
  },
};

type Props = {
  lang: Lang;
  onClose: () => void;
};

export default function LuckyDrawAlert({ lang, onClose }: Props) {
  const copy = COPY[lang];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={copy.alt}
      onClick={onClose}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 100080,
        padding: 16,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "rgba(0,0,0,0.78)",
      }}
    >
      <div
        onClick={(event) => event.stopPropagation()}
        style={{
          position: "relative",
          width: "min(92vw, 430px)",
          maxHeight: "calc(100vh - 32px)",
          overflowY: "auto",
          borderRadius: 22,
          background: "#fff",
          boxShadow: "0 30px 80px rgba(0,0,0,0.48)",
        }}
      >
        <button
          type="button"
          aria-label={copy.close}
          onClick={onClose}
          style={{
            position: "sticky",
            top: 10,
            zIndex: 2,
            float: "right",
            margin: "10px 10px -46px 0",
            width: 36,
            height: 36,
            border: "1px solid rgba(255,255,255,0.68)",
            borderRadius: 999,
            background: "rgba(9,27,66,0.82)",
            color: "#fff",
            fontSize: 22,
            lineHeight: 1,
            cursor: "pointer",
          }}
        >
          ×
        </button>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={ALERT_IMAGES[lang]}
          alt={copy.alt}
          style={{ display: "block", width: "100%", height: "auto" }}
        />
        <div style={{ display: "flex", justifyContent: "center", padding: 10, background: "#fff" }}>
          <button
            type="button"
            onClick={onClose}
            style={{ minHeight: 46, minWidth: 130, padding: "0 22px", border: "1px solid #dedfe2", borderRadius: 12, background: "#f5f5f6", color: "#24262b", fontSize: 14, fontWeight: 700, cursor: "pointer" }}
          >
            {copy.close}
          </button>
        </div>
      </div>
    </div>
  );
}
