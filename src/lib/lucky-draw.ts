import { createHash } from "crypto";

export const LUCKY_DRAW_ZONE = "Asia/Kuala_Lumpur";
export const LUCKY_DRAW_MINIMUM_MINUTES = 30 * 60;

export function luckyDrawMonth(date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: LUCKY_DRAW_ZONE,
    year: "numeric",
    month: "2-digit",
  }).formatToParts(date);
  const value = (type: string) => parts.find((part) => part.type === type)?.value || "";
  return value("year") + "-" + value("month");
}

export function previousLuckyDrawMonth(date = new Date()): string {
  const current = luckyDrawMonth(date);
  const [year, month] = current.split("-").map(Number);
  const previous = new Date(Date.UTC(year, month - 2, 1));
  return previous.getUTCFullYear() + "-" + String(previous.getUTCMonth() + 1).padStart(2, "0");
}

export function validLuckyDrawMonth(month: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(month);
}

export function normalizeDuitNowPhone(value: unknown): string | null {
  const digits = String(value || "").replace(/\D/g, "");
  if (!digits) return null;
  let international = digits;
  if (digits.startsWith("60")) international = digits;
  else if (digits.startsWith("0")) international = "60" + digits.slice(1);
  else if (digits.length === 9 || digits.length === 10) international = "60" + digits;
  else return null;
  return /^60\d{8,10}$/.test(international) ? "+" + international : null;
}

export function luckyDrawEntryId(month: string, deviceId: string): string {
  return month + "_" + createHash("sha256").update(deviceId).digest("hex").slice(0, 32);
}

export function luckyDrawPhoneId(month: string, phone: string): string {
  return month + "_" + createHash("sha256").update(phone).digest("hex").slice(0, 32);
}
