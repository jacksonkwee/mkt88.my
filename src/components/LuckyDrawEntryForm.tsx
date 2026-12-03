"use client";

import { useEffect, useState } from "react";
import { isCapacitorApp } from "../lib/is-capacitor-app";
import type { Lang } from "../lib/i18n";
import { browsingMonthKey, useMonthlyBrowsingMinutes } from "./MonthlyBrowsingTime";

const DEVICE_KEY = "mkt_lucky_device_id";
const MINIMUM_MINUTES = 30 * 60;

const COPY = {
  en: {
    title: "Enter DuitNow phone number",
    help: "Use the phone number registered for your DuitNow receiving account. The organiser may use it only to pay a selected winner.",
    limit: "Each App and each DuitNow phone number can enter only once per monthly draw.",
    placeholder: "Example: 012 345 6789",
    submit: "Submit",
    sending: "Submitting…",
    success: "Your details have been submitted. Winners are selected by the organiser and are not announced in the App.",
    locked: "The form opens after you have used the App for 30 hours this month.",
    progress: "Browsing time",
    invalid: "Enter a valid Malaysian mobile number.",
    deviceDuplicate: "This App has already entered this month's lucky draw.",
    phoneDuplicate: "This DuitNow phone number has already entered this month's lucky draw.",
    failed: "Submission failed. Please try again.",
  },
  ms: {
    title: "Masukkan nombor telefon DuitNow",
    help: "Gunakan nombor telefon yang didaftarkan untuk akaun penerima DuitNow anda. Penganjur hanya menggunakannya untuk membayar pemenang yang dipilih.",
    limit: "Setiap App dan setiap nombor telefon DuitNow hanya boleh menyertai sekali bagi setiap cabutan bulanan.",
    placeholder: "Contoh: 012 345 6789",
    submit: "Hantar",
    sending: "Menghantar…",
    success: "Maklumat anda telah dihantar. Pemenang dipilih oleh penganjur dan tidak diumumkan dalam App.",
    locked: "Borang dibuka selepas anda menggunakan App selama 30 jam bulan ini.",
    progress: "Masa melayari",
    invalid: "Masukkan nombor telefon mudah alih Malaysia yang sah.",
    deviceDuplicate: "App ini sudah menyertai cabutan bulan ini.",
    phoneDuplicate: "Nombor telefon DuitNow ini sudah menyertai cabutan bulan ini.",
    failed: "Penghantaran gagal. Sila cuba lagi.",
  },
  zh: {
    title: "输入 DuitNow 手机号",
    help: "请填写 DuitNow 收款账户登记的马来西亚手机号码。主办方只会用它联系及发放奖金。",
    limit: "每台 App 和每个 DuitNow 手机号码，每月只能参加一次。",
    placeholder: "例如：012 345 6789",
    submit: "发送",
    sending: "发送中…",
    success: "资料已提交。中奖者由主办方决定，App 不会公布名单。",
    locked: "本月浏览满 30 小时后即可填写。",
    progress: "本月浏览时间",
    invalid: "请填写有效的马来西亚手机号码。",
    deviceDuplicate: "这台 App 本月已经参加过，不能重复提交。",
    phoneDuplicate: "这个 DuitNow 手机号本月已经参加过，不能重复提交。",
    failed: "提交失败，请再试一次。",
  },
} as const;

function stableDeviceId(): string {
  try {
    const saved = localStorage.getItem(DEVICE_KEY) || "";
    if (/^[A-Za-z0-9_-]{16,128}$/.test(saved)) return saved;
  } catch { /* storage may be unavailable */ }

  const generated = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : Date.now().toString(36) + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
  const id = generated.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 128);
  try { localStorage.setItem(DEVICE_KEY, id); } catch { /* storage may be unavailable */ }
  return id;
}

function validMalaysianMobile(value: string): boolean {
  const digits = value.replace(/\D/g, "");
  const international = digits.startsWith("60")
    ? digits
    : digits.startsWith("0")
      ? "60" + digits.slice(1)
      : digits.length === 9 || digits.length === 10
        ? "60" + digits
        : "";
  return /^60\d{8,10}$/.test(international);
}

export default function LuckyDrawEntryForm({ lang, dialog = false }: { lang: Lang; dialog?: boolean }) {
  const copy = COPY[lang];
  const browsingMinutes = useMonthlyBrowsingMinutes();
  const [installed, setInstalled] = useState(false);
  const [deviceId, setDeviceId] = useState("");
  const [phone, setPhone] = useState("");
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState("");
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    if (!isCapacitorApp()) return;
    setInstalled(true);
    setDeviceId(stableDeviceId());
  }, []);

  if (!installed) return null;

  const unlocked = browsingMinutes >= MINIMUM_MINUTES;
  const hours = (Math.min(browsingMinutes, MINIMUM_MINUTES) / 60).toFixed(browsingMinutes < MINIMUM_MINUTES ? 1 : 0);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setMessage("");
    if (!validMalaysianMobile(phone)) {
      setMessage(copy.invalid);
      return;
    }
    if (!deviceId) {
      setMessage(copy.failed);
      return;
    }

    setSending(true);
    try {
      const response = await fetch("/api/lucky-draw/entry", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ deviceId, phone, browsingMinutes, lang }),
      });
      const result = await response.json().catch(() => ({})) as { reason?: string };
      if (response.status === 409) {
        if (result.reason === "phone already entered") {
          setMessage(copy.phoneDuplicate);
        } else {
          setMessage(copy.deviceDuplicate);
          try { localStorage.setItem("mkt_lucky_entry_submitted_" + browsingMonthKey(), "1"); } catch { /* storage may be unavailable */ }
        }
        return;
      }
      if (!response.ok) throw new Error("HTTP " + response.status);
      setSubmitted(true);
      setPhone("");
      setMessage(copy.success);
      try { localStorage.setItem("mkt_lucky_entry_submitted_" + browsingMonthKey(), "1"); } catch { /* storage may be unavailable */ }
    } catch {
      setMessage(copy.failed);
    } finally {
      setSending(false);
    }
  };

  return (
    <section style={dialog
      ? { padding: 0, border: 0, background: "transparent" }
      : { marginTop: 18, padding: "20px", border: "1px solid #e6c86b", borderRadius: 18, background: "#fffaf0" }}>
      <h2 style={{ margin: 0, color: "#3d2a05", fontSize: 21 }}>{copy.title}</h2>
      <p style={{ margin: "7px 0 14px", color: "#6b5a38", fontSize: 14, lineHeight: 1.5 }}>{copy.help}</p>
      <p style={{ margin: "-5px 0 14px", color: "#a31919", fontSize: 13, lineHeight: 1.45, fontWeight: 800 }}>{copy.limit}</p>

      <div style={{ display: "flex", justifyContent: "space-between", gap: 12, marginBottom: 6, fontSize: 12, fontWeight: 800, color: unlocked ? "#1b6b3a" : "#7a5a13" }}>
        <span>{copy.progress}</span>
        <span>{hours} / 30 H</span>
      </div>
      <div style={{ height: 8, overflow: "hidden", borderRadius: 99, background: "#efe3c3", marginBottom: 14 }}>
        <div style={{ height: "100%", width: Math.min(100, browsingMinutes / MINIMUM_MINUTES * 100) + "%", borderRadius: 99, background: unlocked ? "#1f9d55" : "#d99a18", transition: "width 250ms ease" }} />
      </div>

      {unlocked ? (
        <form onSubmit={submit} style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
          <input
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            value={phone}
            onChange={(event) => setPhone(event.target.value.replace(/[^\d+\s-]/g, "").slice(0, 20))}
            placeholder={copy.placeholder}
            aria-label={copy.title}
            disabled={sending}
            style={{ flex: "1 1 200px", minHeight: 48, padding: "0 13px", border: "1px solid #cdbd91", borderRadius: 11, background: "#fff", fontSize: 16 }}
          />
          <button type="submit" disabled={sending} style={{ minHeight: 48, padding: "0 22px", border: 0, borderRadius: 11, background: "#cc0000", color: "#fff", fontSize: 15, fontWeight: 850, cursor: sending ? "wait" : "pointer" }}>
            {sending ? copy.sending : copy.submit}
          </button>
        </form>
      ) : (
        <p role="status" style={{ margin: 0, color: "#785b1b", fontSize: 14, fontWeight: 700 }}>{copy.locked}</p>
      )}

      {message ? (
        <p role="status" aria-live="polite" style={{ margin: "12px 0 0", color: submitted ? "#17643c" : "#a10f20", fontSize: 14, fontWeight: 700, lineHeight: 1.45 }}>
          {message}
        </p>
      ) : null}
    </section>
  );
}
