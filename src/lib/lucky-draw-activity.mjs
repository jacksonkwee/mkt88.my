import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export const LUCKY_ACTIVITY_HEARTBEAT_MAX_MS = 75_000;

function activitySecret() {
  const value = (process.env.LUCKY_DRAW_ACTIVITY_SECRET || process.env.ADMIN_SECRET || "").trim();
  return value.length >= 32 ? value : "";
}

export function luckyDrawDeviceHash(deviceId) {
  return createHash("sha256").update(String(deviceId)).digest("hex");
}

export function issueLuckyDrawActivityToken(month, deviceHash) {
  const secret = activitySecret();
  if (!secret || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || !/^[a-f0-9]{64}$/.test(deviceHash)) return "";
  const payload = Buffer.from(JSON.stringify({ v: 1, month, deviceHash })).toString("base64url");
  const signature = createHmac("sha256", secret)
    .update("mkt88-lucky-activity-v1\0" + payload)
    .digest("base64url");
  return payload + "." + signature;
}

export function verifyLuckyDrawActivityToken(token, month) {
  const secret = activitySecret();
  if (!secret) return null;
  const [payload, signature, extra] = String(token || "").split(".");
  if (!payload || !signature || extra) return null;
  const expected = createHmac("sha256", secret)
    .update("mkt88-lucky-activity-v1\0" + payload)
    .digest();
  let actual;
  try {
    actual = Buffer.from(signature, "base64url");
  } catch {
    return null;
  }
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
  try {
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (claims?.v !== 1 || claims?.month !== month || !/^[a-f0-9]{64}$/.test(String(claims?.deviceHash || ""))) {
      return null;
    }
    return { month: claims.month, deviceHash: claims.deviceHash };
  } catch {
    return null;
  }
}

/** Credit only the server-observed interval, never a value supplied by the app. */
export function nextLuckyDrawActivity(previousSeconds, lastSeenMs, nowMs, maximumSeconds) {
  const before = Math.max(0, Math.floor(Number(previousSeconds) || 0));
  const previous = Number(lastSeenMs) || 0;
  const elapsed = previous > 0 ? Math.max(0, Math.min(nowMs - previous, LUCKY_ACTIVITY_HEARTBEAT_MAX_MS)) : 0;
  return Math.min(Math.max(0, Math.floor(maximumSeconds)), before + Math.floor(elapsed / 1000));
}

/**
 * The previous client stored one month of usage locally. Migrate that value
 * once for existing users, but never let it exceed the 30-hour campaign cap.
 */
export function legacyLuckyDrawActivitySeconds(legacyMinutes, maximumSeconds) {
  const minutes = Math.max(0, Math.floor(Number(legacyMinutes) || 0));
  return Math.min(Math.max(0, Math.floor(maximumSeconds)), minutes * 60);
}
