import { NextResponse } from "next/server";
import { checkAndPush } from "../../../../lib/push-notify";
import { pushConfigured, pushDiagnostics } from "../../../../lib/fcm";
import { secureEqual, takeRateLimit } from "../../../../lib/request-security.mjs";

/**
 * Send the "result is out" pushes for any draw that has just finished.
 *
 * /api/home-live calls this by itself as it is polled, so in normal use nothing
 * has to hit this route. It is here for checking the wiring after the Firebase
 * project is connected: `?force=1` skips the throttle. Sending a push to every
 * phone is not something a stranger should be able to trigger, so `force` also
 * has to carry PUSH_TICK_KEY. Forced operation fails closed when it is absent.
 */
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const limit = takeRateLimit(request, "push-tick", 60, 60_000);
  if (!limit.ok) {
    return NextResponse.json({ ok: false, reason: "too many requests" }, { status: 429, headers: { "retry-after": String(limit.retryAfter) } });
  }
  const url = new URL(request.url);
  const force = url.searchParams.get("force") === "1";
  const key = (process.env.PUSH_TICK_KEY || "").trim();
  if (force) {
    if (key.length < 32) {
      return NextResponse.json({ ok: false, reason: "forced push is not configured" }, { status: 503 });
    }
    const supplied = request.headers.get("x-mkt88-push-key") || "";
    if (!secureEqual(key, supplied)) {
      return NextResponse.json({ ok: false, reason: "bad key" }, { status: 403 });
    }
  }
  if (!pushConfigured()) {
    return NextResponse.json({
      ok: false,
      configured: false,
      env: pushDiagnostics(),
      note: "Set FIREBASE_SERVICE_ACCOUNT on Vercel (Production) and redeploy.",
    });
  }
  const result = await checkAndPush({ force });
  return NextResponse.json({ ok: true, ...result });
}
