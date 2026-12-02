import { createHash, timingSafeEqual } from "node:crypto";

const RATE_LIMIT_MAX_KEYS = 5000;
const rateLimits = new Map();

function digest(value) {
  return createHash("sha256").update(String(value)).digest();
}

/** Compare secrets without leaking their matching prefix through timing. */
export function secureEqual(left, right) {
  return timingSafeEqual(digest(left), digest(right));
}

/** Resolve the closest trusted client address supplied by the reverse proxy. */
export function clientAddress(request) {
  const forwarded = request.headers.get("x-forwarded-for") || "";
  const last = forwarded.split(",").map((part) => part.trim()).filter(Boolean).pop();
  return last || request.headers.get("cf-connecting-ip") || "unknown";
}

/**
 * Small in-process fixed-window limiter. The production VPS is one Node process;
 * the limit still adds defense in depth if a reverse proxy has no rate limit.
 */
export function takeRateLimit(request, scope, limit, windowMs) {
  const now = Date.now();
  const key = scope + ":" + clientAddress(request);
  const current = rateLimits.get(key);
  if (!current || current.resetAt <= now) {
    if (rateLimits.size >= RATE_LIMIT_MAX_KEYS) rateLimits.clear();
    rateLimits.set(key, { count: 1, resetAt: now + windowMs });
    return { ok: true, retryAfter: 0 };
  }
  current.count += 1;
  if (current.count <= limit) return { ok: true, retryAfter: 0 };
  return { ok: false, retryAfter: Math.max(1, Math.ceil((current.resetAt - now) / 1000)) };
}


export function manualRefreshAuthorized(request) {
  const expected = (process.env.MANUAL_REFRESH_KEY || "").trim();
  const supplied = (request.headers.get("x-mkt88-manual-key") || "").trim();
  return expected.length >= 32 && supplied.length > 0 && secureEqual(expected, supplied);
}
