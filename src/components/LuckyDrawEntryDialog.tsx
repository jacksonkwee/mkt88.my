"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { Lang } from "../lib/i18n";
import LuckyDrawEntryForm from "./LuckyDrawEntryForm";

const CLOSE_LABEL: Record<Lang, string> = {
  en: "Close",
  ms: "Tutup",
  zh: "关闭",
};

export default function LuckyDrawEntryDialog({ lang, onClose }: { lang: Lang; onClose: () => void }) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);
  if (!mounted) return null;

  return createPortal(
    <div
      onClick={onClose}
      style={{ position: "fixed", inset: 0, zIndex: 100110, display: "flex", alignItems: "center", justifyContent: "center", padding: 16, background: "rgba(0,0,0,0.72)" }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={lang === "zh" ? "输入 DuitNow 手机号" : lang === "ms" ? "Masukkan nombor telefon DuitNow" : "Enter DuitNow phone number"}
        onClick={(event) => event.stopPropagation()}
        style={{ width: "min(92vw, 430px)", maxHeight: "calc(100vh - 32px)", overflowY: "auto", borderRadius: 22, background: "#fff", padding: "24px 20px 20px", boxShadow: "0 30px 80px rgba(0,0,0,0.48)" }}
      >
        <button
          type="button"
          aria-label={CLOSE_LABEL[lang]}
          onClick={onClose}
          style={{ float: "right", width: 36, height: 36, margin: "-10px -6px 4px 8px", border: 0, borderRadius: 999, background: "#eff1f4", color: "#30343a", fontSize: 22, lineHeight: 1, cursor: "pointer" }}
        >
          ×
        </button>
        <LuckyDrawEntryForm lang={lang} dialog />
      </div>
    </div>,
    document.body,
  );
}
