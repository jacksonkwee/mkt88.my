import { NextResponse } from "next/server";
import { firestorePut, pushConfigured, tokenKey } from "../../../../lib/fcm";
import { takeRateLimit } from "../../../../lib/request-security.mjs";

/**
 * Register a phone for result push notifications.
 *
 * The app sends its FCM token here the first time it runs (and whenever FCM
 * hands it a new one). The token is stored in Firestore, keyed by a hash of
 * itself so re-registering the same phone updates one document rather than
 * piling up copies. The chosen language rides along, so the push arrives in the
 * language the user picked in Settings.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!pushConfigured()) return NextResponse.json({ ok: false, reason: "push not configured" }, { status: 503 });
  const declaredLength = Number(request.headers.get("content-length") || 0);
  if (Number.isFinite(declaredLength) && declaredLength > 8192) {
    return NextResponse.json({ ok: false, reason: "request too large" }, { status: 413 });
  }
  const limit = takeRateLimit(request, "push-register", 10, 60_000);
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, reason: "too many registrations" },
      { status: 429, headers: { "retry-after": String(limit.retryAfter) } }
    );
  }
  let body: { token?: string; lang?: string; alerts?: boolean };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ ok: false, reason: "bad json" }, { status: 400 });
  }
  const token = (body.token || "").trim();
  if (token.length < 100 || token.length > 4096 || !/^[A-Za-z0-9:_-]+$/.test(token)) {
    return NextResponse.json({ ok: false, reason: "invalid token" }, { status: 400 });
  }
  const lang = ["en", "ms", "zh"].includes(body.lang || "") ? body.lang! : "en";
  const ok = await firestorePut("devices/" + tokenKey(token), {
    token,
    lang,
    // The App's own "result alerts" switch. "0" keeps this phone out of the
    // pushes, so switching the reminder off in the app switches it off here too.
    alerts: body.alerts === false ? "0" : "1",
    updated: new Date().toISOString(),
  });
  return NextResponse.json({ ok }, { status: ok ? 200 : 502 });
}
