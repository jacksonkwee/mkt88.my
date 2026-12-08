"use client";

import { useEffect, useState } from "react";
import { isCapacitorApp } from "../lib/is-capacitor-app";
import { useLang } from "../lib/i18n";
import { luckyDrawActivitySession } from "../lib/lucky-draw-client";

const TOKEN_KEY = "mkt_lucky_activity_token";
const LEGACY_STORAGE_KEY = "mkt_app_browsing_month";
const LEGACY_MIGRATED_KEY = "mkt_lucky_legacy_migrated_month";
const MONTH_ZONE = "Asia/Kuala_Lumpur";

let timer: number | undefined;
let token = "";
let verifiedMinutes = 0;
let activeMonth = "";
let syncing = false;
const listeners = new Set<() => void>();

function monthKey(date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: MONTH_ZONE,
    year: "numeric",
    month: "2-digit",
  }).formatToParts(date);
  const value = (type: string) => parts.find((part) => part.type === type)?.value || "";
  return value("year") + "-" + value("month");
}

export function browsingMonthKey(): string {
  return monthKey();
}

function saveToken(month: string, value: string): void {
  token = value;
  try {
    localStorage.setItem(TOKEN_KEY, JSON.stringify({ month, token: value }));
  } catch { /* storage may be unavailable in private mode */ }
}

function readToken(month: string): string {
  try {
    const parsed = JSON.parse(localStorage.getItem(TOKEN_KEY) || "null") as { month?: string; token?: string } | null;
    return parsed?.month === month && parsed.token ? parsed.token : "";
  } catch {
    return "";
  }
}

function pendingLegacyMinutes(month: string): number {
  try {
    if (localStorage.getItem(LEGACY_MIGRATED_KEY) === month) return 0;
    const parsed = JSON.parse(localStorage.getItem(LEGACY_STORAGE_KEY) || "null") as {
      month?: string;
      elapsedMs?: number;
    } | null;
    if (parsed?.month !== month || !Number.isFinite(parsed.elapsedMs)) return 0;
    return Math.min(30 * 60, Math.max(0, Math.floor(Number(parsed.elapsedMs) / 60_000)));
  } catch {
    return 0;
  }
}

function markLegacyMigrated(month: string): void {
  try {
    localStorage.setItem(LEGACY_MIGRATED_KEY, month);
  } catch { /* storage may be unavailable in private mode */ }
}

function emit(): void {
  listeners.forEach((listener) => listener());
}

async function syncActivity(heartbeat: boolean): Promise<void> {
  if (syncing || !isCapacitorApp()) return;
  syncing = true;
  try {
    const month = monthKey();
    const legacyMinutes = pendingLegacyMinutes(month);
    let saved = activeMonth === month ? token : readToken(month);
    if (!saved) {
      const session = await luckyDrawActivitySession(undefined, legacyMinutes);
      saveToken(month, session.token);
      activeMonth = month;
      verifiedMinutes = session.minutes;
      if (legacyMinutes > 0) markLegacyMigrated(month);
      emit();
      return;
    }
    if (legacyMinutes > 0) {
      const session = await luckyDrawActivitySession(saved, legacyMinutes);
      saveToken(month, session.token);
      activeMonth = month;
      verifiedMinutes = session.minutes;
      markLegacyMigrated(month);
      emit();
      return;
    }
    if (heartbeat) {
      const session = await luckyDrawActivitySession(saved);
      saveToken(month, session.token);
      activeMonth = month;
      verifiedMinutes = session.minutes;
      emit();
    } else {
      token = saved;
      activeMonth = month;
    }
  } catch {
    /* Keep the last server-confirmed value and retry on the next heartbeat. */
  } finally {
    syncing = false;
  }
}

export function refreshLuckyDrawActivity(): Promise<void> {
  return syncActivity(true);
}

export function luckyDrawActivityToken(): string {
  return activeMonth === monthKey() ? token : "";
}

function onVisibilityChange(): void {
  if (document.visibilityState === "visible") void syncActivity(true);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1) {
    void syncActivity(true);
    timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void syncActivity(true);
    }, 60_000);
    document.addEventListener("visibilitychange", onVisibilityChange);
  }
  listener();

  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      if (timer) window.clearInterval(timer);
      timer = undefined;
      document.removeEventListener("visibilitychange", onVisibilityChange);
    }
  };
}

/** Current server-confirmed monthly browsing minutes. */
export function useMonthlyBrowsingMinutes(): number {
  const [minutes, setMinutes] = useState(0);

  useEffect(() => {
    if (!isCapacitorApp()) return;
    return subscribe(() => setMinutes(verifiedMinutes));
  }, []);

  return minutes;
}

export default function MonthlyBrowsingTime() {
  const [installed, setInstalled] = useState(false);
  const [totalMinutes, setTotalMinutes] = useState(0);
  const [lang] = useLang();

  useEffect(() => {
    setInstalled(isCapacitorApp());
  }, []);

  useEffect(() => {
    if (!installed) return;
    return subscribe(() => setTotalMinutes(verifiedMinutes));
  }, [installed]);

  if (!installed) return null;

  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  const targetMinutes = 30 * 60;
  const progress = Math.min(100, totalMinutes / targetMinutes * 100);
  const label =
    lang === "zh" ? "本月已核实使用时间" :
    lang === "ms" ? "Masa penggunaan disahkan bulan ini" :
    "Verified use this month";
  const valueText =
    lang === "zh" ? `${hours} 小时 ${minutes} 分钟，共需 30 小时` :
    lang === "ms" ? `${hours} jam ${minutes} minit daripada 30 jam` :
    `${hours} hours ${minutes} minutes of 30 hours`;
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={targetMinutes}
      aria-valuenow={Math.min(targetMinutes, totalMinutes)}
      aria-valuetext={valueText}
      style={{
        width: "100%",
        margin: "0 0 10px",
        padding: "12px 14px",
        display: "flex",
        flexDirection: "column",
        gap: 9,
        borderRadius: 16,
        border: "1px solid var(--j-border-soft, #dedede)",
        background: "#fff",
      }}
    >
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 12 }}>
        <span style={{ color: "var(--muted)", fontSize: 12, fontWeight: 700 }}>{label}</span>
        <span style={{ color: "var(--brand, #cc0000)", fontSize: 18, fontWeight: 900, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
          {String(hours).padStart(2, "0")}<small style={{ fontSize: 10, marginLeft: 2 }}>H</small>
          {" "}{String(minutes).padStart(2, "0")}<small style={{ fontSize: 10, marginLeft: 2 }}>M</small>
          <small style={{ color: "var(--muted)", fontSize: 11, fontWeight: 700 }}> / 30H</small>
        </span>
      </div>
      <div aria-hidden="true" style={{ height: 7, overflow: "hidden", borderRadius: 99, background: "#f0f1f3" }}>
        <div style={{ width: progress + "%", height: "100%", borderRadius: 99, background: progress >= 100 ? "#1f9d55" : "var(--brand, #cc0000)", transition: "width 250ms ease" }} />
      </div>
    </div>
  );
}
