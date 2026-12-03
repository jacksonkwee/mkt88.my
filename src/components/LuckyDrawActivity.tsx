"use client";

import { useState } from "react";
import { useLang, type Lang } from "../lib/i18n";
import LuckyDrawEntryForm from "./LuckyDrawEntryForm";

const ALERT_IMAGES: Record<Lang, string> = {
  en: "/sites/mkt88/app/app-home/lucky-alert-en.png",
  ms: "/sites/mkt88/app/app-home/lucky-alert-ms.png",
  zh: "/sites/mkt88/app/app-home/lucky-alert-zh.png",
};

const PLAY_URL = "https://play.google.com/store/apps/details?id=com.mkt88.app";

const COPY = {
  en: {
    eyebrow: "MKT88 APP · MONTHLY REWARD",
    title: "Monthly Lucky Draw",
    intro: "Use the MKT88 App for more than 30 hours each month and submit your DuitNow phone number for a chance to be selected as one of 15 cash prize winners.",
    winners: "15 cash prize winners",
    prizes: ["5 winners", "4 winners", "3 winners", "2 winners", "1 winner"],
    amounts: ["RM188", "RM288", "RM388", "RM688", "RM888"],
    howTitle: "How to participate",
    steps: [
      "Use the MKT88 App for more than 30 hours each month.",
      "Enter the phone number registered for your DuitNow receiving account and submit it in the App.",
      "The organiser decides the winners at its discretion. Winner names are not announced in the App.",
      "Selected winners will be contacted privately and paid through DuitNow Transfer.",
    ],
    important: "Important rule",
    rule: "If the winner notice is ignored, or the correct DuitNow phone number is not submitted, the prize will be cancelled.",
    payout: "Prizes are paid through DuitNow Transfer.",
    download: "Download MKT88 App",
    share: "Share App",
    shareTitle: "Share MKT88 App",
    shareHelp: "Choose a channel to share the App with the official Google Play link.",
    copyLink: "Copy link",
    copied: "Link copied",
    shareMessage: "Join the MKT88 Monthly Lucky Draw: use the App for at least 30 hours each month and submit your DuitNow phone number.",
    terms: "Subject to applicable terms and conditions.",
    alt: "Monthly Lucky Draw rules and prizes",
    close: "Close",
  },
  ms: {
    eyebrow: "MKT88 APP · GANJARAN BULANAN",
    title: "Cabutan Bertuah Bulanan",
    intro: "Gunakan App MKT88 lebih daripada 30 jam setiap bulan dan hantar nombor telefon DuitNow untuk peluang dipilih sebagai salah seorang daripada 15 pemenang hadiah wang tunai.",
    winners: "15 pemenang hadiah wang tunai",
    prizes: ["5 pemenang", "4 pemenang", "3 pemenang", "2 pemenang", "1 pemenang"],
    amounts: ["RM188", "RM288", "RM388", "RM688", "RM888"],
    howTitle: "Cara menyertai",
    steps: [
      "Gunakan App MKT88 lebih daripada 30 jam setiap bulan.",
      "Masukkan nombor telefon yang didaftarkan untuk akaun penerima DuitNow dan hantarkannya dalam App.",
      "Penganjur menentukan pemenang mengikut budi bicaranya. Nama pemenang tidak diumumkan dalam App.",
      "Pemenang yang dipilih akan dihubungi secara peribadi dan dibayar melalui DuitNow Transfer.",
    ],
    important: "Peraturan penting",
    rule: "Jika notis kemenangan diabaikan atau nombor DuitNow yang betul tidak dihantar, hadiah akan dibatalkan.",
    payout: "Hadiah dibayar melalui DuitNow Transfer.",
    download: "Muat turun App MKT88",
    share: "Kongsi App",
    shareTitle: "Kongsi App MKT88",
    shareHelp: "Pilih saluran untuk berkongsi App dengan pautan rasmi Google Play.",
    copyLink: "Salin pautan",
    copied: "Pautan disalin",
    shareMessage: "Sertai Cabutan Bertuah Bulanan MKT88: gunakan App sekurang-kurangnya 30 jam setiap bulan dan hantar nombor telefon DuitNow anda.",
    terms: "Tertakluk kepada terma dan syarat yang berkenaan.",
    alt: "Cabutan Bertuah Bulanan MKT88",
    close: "Tutup",
  },
  zh: {
    eyebrow: "MKT88 APP · 每月回馈",
    title: "每月幸运抽奖",
    intro: "每月浏览 MKT88 App 超过 30 小时，并填写 DuitNow 手机号码，即有机会被选为 15 位现金奖幸运儿之一。",
    winners: "共 15 位现金奖幸运儿",
    prizes: ["5 位幸运儿", "4 位幸运儿", "3 位幸运儿", "2 位幸运儿", "1 位幸运儿"],
    amounts: ["RM188", "RM288", "RM388", "RM688", "RM888"],
    howTitle: "参加方法",
    steps: [
      "每月浏览 MKT88 App 超过 30 小时。",
      "在 App 填写 DuitNow 收款账户登记的马来西亚手机号码并发送。",
      "中奖者由主办方决定，App 不会公布中奖名单。",
      "获选者会由主办方私下联系，并通过 DuitNow Transfer 发放奖金。",
    ],
    important: "重要规则",
    rule: "如果忽略中奖通知，或错过填写正确的 DuitNow 手机号码，奖金将被取消。",
    payout: "奖金将通过 DuitNow Transfer 发放。",
    download: "下载 MKT88 App",
    share: "分享 App",
    shareTitle: "分享 MKT88 App",
    shareHelp: "选择分享渠道，并附上官方 Google Play 下载链接。",
    copyLink: "复制链接",
    copied: "链接已复制",
    shareMessage: "参加 MKT88 每月幸运抽奖：每月使用 App 至少 30 小时，并填写 DuitNow 手机号码。",
    terms: "活动须符合适用条款与条件。",
    alt: "MKT88 每月幸运抽奖活动",
    close: "关闭",
  },
} as const;

export default function LuckyDrawActivity() {
  const [lang] = useLang();
  const [shareOpen, setShareOpen] = useState(false);
  const [shareNotice, setShareNotice] = useState("");
  const copy = COPY[lang];
  const shareText = copy.shareMessage + "\n" + PLAY_URL;
  const encodedText = encodeURIComponent(shareText);
  const encodedUrl = encodeURIComponent(PLAY_URL);

  const shareApp = async () => {
    setShareNotice("");
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({ title: copy.shareTitle, text: copy.shareMessage, url: PLAY_URL });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
      }
    }
    setShareOpen(true);
  };

  const copyPlayLink = async () => {
    try {
      await navigator.clipboard.writeText(PLAY_URL);
      setShareNotice(copy.copied);
    } catch {
      setShareOpen(true);
    }
  };

  const wechatShare = async () => {
    await copyPlayLink();
    try { window.location.href = "weixin://"; } catch { /* WeChat is not installed */ }
  };

  const channels = [
    { label: "WhatsApp", href: "https://wa.me/?text=" + encodedText, color: "#20b858" },
    { label: "WeChat", onClick: wechatShare, color: "#07c160" },
    { label: "Telegram", href: "https://t.me/share/url?url=" + encodedUrl + "&text=" + encodeURIComponent(copy.shareMessage), color: "#229ed9" },
    { label: "Facebook", href: "https://www.facebook.com/sharer/sharer.php?u=" + encodedUrl, color: "#1877f2" },
    { label: "Email", href: "mailto:?subject=" + encodeURIComponent(copy.shareTitle) + "&body=" + encodedText, color: "#637083" },
  ];

  return (
    <main style={{ background: "#f6f7f9", minHeight: "70vh", padding: "22px 14px 54px" }}>
      <div style={{ maxWidth: 900, margin: "0 auto" }}>
        <section style={{ display: "flex", flexWrap: "wrap", gap: 28, alignItems: "center", marginBottom: 26 }}>
          <div style={{ flex: "1 1 330px" }}>
            <div style={{ color: "#cc0000", fontSize: 13, fontWeight: 850, letterSpacing: "0.14em" }}>{copy.eyebrow}</div>
            <h1 style={{ margin: "10px 0 12px", color: "#16181d", fontSize: "clamp(34px, 8vw, 58px)", lineHeight: 1.02, fontWeight: 950 }}>{copy.title}</h1>
            <p style={{ margin: 0, color: "#4d5663", fontSize: 17, lineHeight: 1.6 }}>{copy.intro}</p>
            <div style={{ display: "inline-flex", marginTop: 18, padding: "9px 14px", borderRadius: 999, background: "#fff1cf", color: "#8d5600", fontSize: 14, fontWeight: 800 }}>
              {copy.winners}
            </div>
          </div>
          <div style={{ flex: "0 1 330px", maxWidth: 330, width: "100%", margin: "0 auto" }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={ALERT_IMAGES[lang]}
              alt={copy.alt}
              style={{ display: "block", width: "100%", height: "auto", borderRadius: 22, boxShadow: "0 20px 46px rgba(28,31,38,0.22)" }}
            />
          </div>
        </section>

        <section style={{ marginBottom: 24 }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(92px, 1fr))", gap: 8 }}>
            {copy.amounts.map((amount, index) => (
              <div
                key={amount}
                style={{
                  padding: "16px 8px 13px",
                  borderRadius: 16,
                  textAlign: "center",
                  color: "#08265c",
                  background: index === 4 ? "linear-gradient(180deg, #fff1a8, #ffd25b)" : "linear-gradient(180deg, #fff8d7, #ffe28b)",
                  border: "1px solid #f2c549",
                }}
              >
                <div style={{ fontSize: 11, fontWeight: 800, color: "#775100" }}>{copy.prizes[index]}</div>
                <div style={{ marginTop: 8, fontSize: "clamp(20px, 5vw, 32px)", fontWeight: 950, whiteSpace: "nowrap" }}>{amount}</div>
              </div>
            ))}
          </div>
        </section>

        <section style={{ background: "#fff", borderRadius: 20, padding: "22px 20px", border: "1px solid #e6e8eb" }}>
          <h2 style={{ margin: 0, fontSize: 24, color: "#16181d" }}>{copy.howTitle}</h2>
          <ol style={{ margin: "18px 0 0", padding: 0, listStyle: "none", display: "grid", gap: 12 }}>
            {copy.steps.map((step, index) => (
              <li key={step} style={{ display: "flex", gap: 13, alignItems: "flex-start", color: "#303740", fontSize: 16, lineHeight: 1.45 }}>
                <span style={{ flex: "0 0 auto", width: 30, height: 30, borderRadius: 10, display: "grid", placeItems: "center", background: "#cc0000", color: "#fff", fontSize: 13, fontWeight: 900 }}>
                  {index + 1}
                </span>
                <span>{step}</span>
              </li>
            ))}
          </ol>
        </section>

        <LuckyDrawEntryForm lang={lang} />

        <section style={{ marginTop: 18, padding: "22px 20px", borderRadius: 20, background: "#fff0f0", border: "1px solid #f2c4c4" }}>
          <div style={{ color: "#a50000", fontSize: 13, fontWeight: 900, letterSpacing: "0.08em" }}>{copy.important}</div>
          <div style={{ marginTop: 8, color: "#451111", fontSize: 18, lineHeight: 1.55, fontWeight: 850 }}>{copy.rule}</div>
          <div style={{ marginTop: 12, color: "#6a5555", fontSize: 14 }}>{copy.payout}</div>
        </section>

        <div style={{ marginTop: 22, display: "flex", flexWrap: "wrap", alignItems: "center", gap: 14 }}>
          <a
            href={PLAY_URL}
            target="_blank"
            rel="noreferrer"
            style={{ display: "inline-flex", minHeight: 48, padding: "0 20px", alignItems: "center", borderRadius: 12, background: "#cc0000", color: "#fff", textDecoration: "none", fontSize: 15, fontWeight: 850 }}
          >
            {copy.download}
          </a>
          <button
            type="button"
            onClick={shareApp}
            style={{ display: "inline-flex", minHeight: 48, padding: "0 20px", alignItems: "center", border: "1px solid #cc0000", borderRadius: 12, background: "#fff", color: "#cc0000", fontSize: 15, fontWeight: 850, cursor: "pointer" }}
          >
            {copy.share}
          </button>
          <span style={{ color: "#777f8a", fontSize: 13 }}>{copy.terms}</span>
        </div>
      </div>

      {shareOpen ? (
        <div onClick={() => setShareOpen(false)} style={{ position: "fixed", inset: 0, zIndex: 100100, display: "flex", alignItems: "center", justifyContent: "center", padding: 18, background: "rgba(0,0,0,0.68)" }}>
          <div role="dialog" aria-modal="true" aria-label={copy.shareTitle} onClick={(event) => event.stopPropagation()} style={{ width: "min(92vw, 390px)", borderRadius: 20, background: "#fff", padding: "20px" }}>
            <h2 style={{ margin: 0, color: "#16181d", fontSize: 21 }}>{copy.shareTitle}</h2>
            <p style={{ margin: "7px 0 14px", color: "#5b6470", fontSize: 14, lineHeight: 1.45 }}>{copy.shareHelp}</p>
            <div style={{ display: "grid", gap: 8 }}>
              {channels.map((channel) => channel.href ? (
                <a
                  key={channel.label}
                  href={channel.href}
                  target="_blank"
                  rel="noreferrer"
                  style={{ minHeight: 46, display: "flex", alignItems: "center", padding: "0 14px", borderRadius: 11, background: channel.color, color: "#fff", textDecoration: "none", fontWeight: 800 }}
                >
                  {channel.label}
                </a>
              ) : (
                <button
                  key={channel.label}
                  type="button"
                  onClick={channel.onClick}
                  style={{ minHeight: 46, padding: "0 14px", border: 0, borderRadius: 11, background: channel.color, color: "#fff", textAlign: "left", fontWeight: 800, cursor: "pointer" }}
                >
                  {channel.label}
                </button>
              ))}
              <button
                type="button"
                onClick={copyPlayLink}
                style={{ minHeight: 46, padding: "0 14px", border: "1px solid #d8dbe0", borderRadius: 11, background: "#f6f7f9", color: "#24262b", textAlign: "left", fontWeight: 800, cursor: "pointer" }}
              >
                {copy.copyLink}
              </button>
            </div>
            {shareNotice ? <p role="status" style={{ margin: "12px 0 0", color: "#17643c", fontSize: 13, fontWeight: 700 }}>{shareNotice}</p> : null}
            <button type="button" onClick={() => setShareOpen(false)} style={{ width: "100%", minHeight: 44, marginTop: 14, border: 0, borderRadius: 11, background: "#eceef1", color: "#30343a", fontWeight: 800, cursor: "pointer" }}>{copy.close}</button>
          </div>
        </div>
      ) : null}
    </main>
  );
}
