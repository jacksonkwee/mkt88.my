"use client";

import { useLang, type Lang } from "../lib/i18n";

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
    intro: "Use the MKT88 App for more than 30 hours each month for a chance to become one of 15 lucky winners.",
    winners: "15 cash prize winners",
    prizes: ["5 winners", "4 winners", "3 winners", "2 winners", "1 winner"],
    amounts: ["RM188", "RM288", "RM388", "RM688", "RM888"],
    howTitle: "How to participate",
    steps: [
      "Use the MKT88 App for more than 30 hours each month.",
      "No manual entry is required. Winners are drawn automatically on the last day of each month.",
      "Watch for your in-app winner alert.",
      "Tap the alert, enter the correct DuitNow phone number and confirm your claim.",
    ],
    important: "Important rule",
    rule: "If the winner alert is ignored, or the correct DuitNow phone number is not submitted, the prize will be cancelled.",
    payout: "Prizes are paid through DuitNow Transfer.",
    download: "Download MKT88 App",
    terms: "Subject to applicable terms and conditions.",
    alt: "Monthly Lucky Draw rules and prizes",
  },
  ms: {
    eyebrow: "MKT88 APP · GANJARAN BULANAN",
    title: "Cabutan Bertuah Bulanan",
    intro: "Gunakan App MKT88 lebih daripada 30 jam setiap bulan untuk peluang menjadi salah seorang daripada 15 pemenang.",
    winners: "15 pemenang hadiah wang tunai",
    prizes: ["5 pemenang", "4 pemenang", "3 pemenang", "2 pemenang", "1 pemenang"],
    amounts: ["RM188", "RM288", "RM388", "RM688", "RM888"],
    howTitle: "Cara menyertai",
    steps: [
      "Gunakan App MKT88 lebih daripada 30 jam setiap bulan.",
      "Tiada pendaftaran manual. Pemenang dipilih secara automatik pada hari terakhir setiap bulan.",
      "Perhatikan notifikasi kemenangan dalam App.",
      "Ketik notifikasi, masukkan nombor DuitNow yang betul dan sahkan tuntutan.",
    ],
    important: "Peraturan penting",
    rule: "Jika notifikasi kemenangan diabaikan atau nombor DuitNow yang betul tidak dimasukkan, hadiah akan dibatalkan.",
    payout: "Hadiah dibayar melalui DuitNow Transfer.",
    download: "Muat turun App MKT88",
    terms: "Tertakluk kepada terma dan syarat yang berkenaan.",
    alt: "Cabutan Bertuah Bulanan MKT88",
  },
  zh: {
    eyebrow: "MKT88 APP · 每月回馈",
    title: "每月幸运抽奖",
    intro: "每月浏览 MKT88 App 超过 30 小时，即有机会成为 15 位幸运儿之一。",
    winners: "共 15 位现金奖幸运儿",
    prizes: ["5 位幸运儿", "4 位幸运儿", "3 位幸运儿", "2 位幸运儿", "1 位幸运儿"],
    amounts: ["RM188", "RM288", "RM388", "RM688", "RM888"],
    howTitle: "参加方法",
    steps: [
      "每月浏览 MKT88 App 超过 30 小时。",
      "无需手动报名，系统将在每月最后一天自动抽选。",
      "留意 App 内的中奖提醒。",
      "点击通知，填写正确的 DuitNow 手机号码并确认领取。",
    ],
    important: "重要规则",
    rule: "如果忽略中奖通知，或错过填写正确的 DuitNow 手机号码，奖金将被取消。",
    payout: "奖金将通过 DuitNow Transfer 发放。",
    download: "下载 MKT88 App",
    terms: "活动须符合适用条款与条件。",
    alt: "MKT88 每月幸运抽奖活动",
  },
} as const;

export default function LuckyDrawActivity() {
  const [lang] = useLang();
  const copy = COPY[lang];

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
          <span style={{ color: "#777f8a", fontSize: 13 }}>{copy.terms}</span>
        </div>
      </div>
    </main>
  );
}
