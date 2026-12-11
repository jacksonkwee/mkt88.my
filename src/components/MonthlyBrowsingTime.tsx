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

function saveToken(month: string, value: string, minutes: number): void {
  verifiedMinutes = Math.max(0, Math.floor(minutes));
  token = value;
  try {
    localStorage.setItem(TOKEN_KEY, JSON.stringify({ month, token: value, minutes: verifiedMinutes }));
  } catch { /* storage may be unavailable in private mode */ }
}

function readToken(month: string): { token: string; minutes: number } {
  try {
    const parsed = JSON.parse(localStorage.getItem(TOKEN_KEY) || "null") as {
      month?: string;
      token?: string;
      minutes?: number;
    } | null;
    if (parsed?.month === month && parsed.token) {
      return {
        token: parsed.token,
        minutes: Math.max(0, Math.floor(Number(parsed.minutes) || 0)),
      };
    }
  } catch {
    /* replace broken storage below */
  }
  return { token: "", minutes: 0 };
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
    const stored = activeMonth === month && token
      ? { token, minutes: verifiedMinutes }
      : readToken(month);
    if (stored.minutes > 0) {
      verifiedMinutes = stored.minutes;
      emit();
    }
    const saved = stored.token;
    if (!saved) {
      const session = await luckyDrawActivitySession(undefined, legacyMinutes);
      saveToken(month, session.token, session.minutes);
      activeMonth = month;
      if (legacyMinutes > 0) markLegacyMigrated(month);
      emit();
      return;
    }
    if (legacyMinutes > 0) {
      const session = await luckyDrawActivitySession(saved, legacyMinutes);
      saveToken(month, session.token, session.minutes);
      activeMonth = month;
      markLegacyMigrated(month);
      emit();
      return;
    }
    if (heartbeat) {
      const session = await luckyDrawActivitySession(saved);
      saveToken(month, session.token, session.minutes);
      activeMonth = month;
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
  const radius = 30;
  const circumference = 2 * Math.PI * radius;
  const label =
    lang === "zh" ? "本月已核实使用时间" :
    lang === "ms" ? "Masa penggunaan disahkan bulan ini" :
    "Verified use this month";
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={targetMinutes}
      aria-valuenow={Math.min(targetMinutes, totalMinutes)}
      aria-valuetext={lang === "zh" ? `${hours} 小时 ${minutes} 分钟，共 30 小时` : lang === "ms" ? `${hours} jam ${minutes} minit daripada 30 jam` : `${hours} hours ${minutes} minutes of 30 hours`}
      title={label}
      style={{
        width: "100%",
        height: "100%",
        minHeight: 84,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 5,
        borderRadius: 16,
        border: "1px solid var(--j-border-soft, #dedede)",
        background: "#fff",
        color: "var(--brand, #cc0000)",
        pointerEvents: "none",
      }}
    >
      <div style={{ position: "relative", width: 74, height: 74 }}>
        <svg aria-hidden="true" viewBox="0 0 74 74" style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}>
          <circle cx="37" cy="37" r={radius} fill="none" stroke="#e8eaed" strokeWidth="5" />
          <circle
            cx="37"
            cy="37"
            r={radius}
            fill="none"
            stroke="var(--brand, #cc0000)"
            strokeWidth="5"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={circumference * (1 - progress / 100)}
            transform="rotate(-90 37 37)"
          />
        </svg>
        <div style={{ position: "absolute", inset: 10, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", lineHeight: 1, fontVariantNumeric: "tabular-nums" }}>
          <span style={{ fontSize: 17, fontWeight: 900 }}>{String(hours).padStart(2, "0")}<small style={{ fontSize: 9, marginLeft: 1 }}>H</small></span>
          <span style={{ marginTop: 3, fontSize: 17, fontWeight: 900 }}>{String(minutes).padStart(2, "0")}<small style={{ fontSize: 9, marginLeft: 1 }}>M</small></span>
        </div>
      </div>
    </div>
  );
}
