import { NextResponse } from "next/server";
import {
  firestoreGetFieldsSnapshot,
  firestorePutIfUnchanged,
  pushConfigured,
} from "../../../../lib/fcm";
import {
  issueLuckyDrawActivityToken,
  luckyDrawDeviceHash,
  nextLuckyDrawActivity,
  verifyLuckyDrawActivityToken,
} from "../../../../lib/lucky-draw-activity.mjs";
import {
  LUCKY_DRAW_MINIMUM_MINUTES,
  luckyDrawMonth,
} from "../../../../lib/lucky-draw";
import { takeRateLimit } from "../../../../lib/request-security.mjs";

export const dynamic = "force-dynamic";

type ActivityBody = {
  deviceId?: string;
  token?: string;
};

function activityPath(month: string, deviceHash: string): string {
  return "luckyDrawActivity/" + month + "_" + deviceHash.slice(0, 32);
}

function reply(token: string, verifiedSeconds: number) {
  return NextResponse.json(
    { ok: true, token, minutes: Math.floor(verifiedSeconds / 60) },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(request: Request) {
  if (!pushConfigured()) {
    return NextResponse.json({ ok: false, reason: "storage not configured" }, { status: 503 });
  }

  const appRequest =
    request.headers.get("x-mkt88-app") === "1" ||
    /MKT88Android|Capacitor/i.test(request.headers.get("user-agent") || "");
  if (!appRequest) {
    return NextResponse.json({ ok: false, reason: "app only" }, { status: 403 });
  }

  const declaredLength = Number(request.headers.get("content-length") || 0);
  if (Number.isFinite(declaredLength) && declaredLength > 4096) {
    return NextResponse.json({ ok: false, reason: "request too large" }, { status: 413 });
  }

  const limit = takeRateLimit(request, "lucky-draw-activity", 360, 60 * 60 * 1000);
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, reason: "too many updates" },
      { status: 429, headers: { "retry-after": String(limit.retryAfter) } },
    );
  }

  let body: ActivityBody;
  try {
    body = (await request.json()) as ActivityBody;
  } catch {
    return NextResponse.json({ ok: false, reason: "bad json" }, { status: 400 });
  }

  const month = luckyDrawMonth();
  const suppliedToken = String(body.token || "").trim();
  let deviceHash = "";

  if (suppliedToken) {
    const claims = verifyLuckyDrawActivityToken(suppliedToken, month);
    if (!claims) {
      return NextResponse.json({ ok: false, reason: "invalid activity token" }, { status: 401 });
    }
    deviceHash = claims.deviceHash;
  } else {
    const deviceId = String(body.deviceId || "").trim();
    if (!/^[A-Za-z0-9_-]{16,128}$/.test(deviceId)) {
      return NextResponse.json({ ok: false, reason: "invalid device" }, { status: 400 });
    }
    deviceHash = luckyDrawDeviceHash(deviceId);
  }

  const token = issueLuckyDrawActivityToken(month, deviceHash);
  if (!token) {
    return NextResponse.json({ ok: false, reason: "activity signing unavailable" }, { status: 503 });
  }

  if (!suppliedToken) {
    const current = await firestoreGetFieldsSnapshot(activityPath(month, deviceHash));
    return reply(token, Math.floor(Number(current?.fields.verifiedSeconds || 0)));
  }

  const path = activityPath(month, deviceHash);
  for (let attempt = 0; attempt < 3; attempt++) {
    const current = await firestoreGetFieldsSnapshot(path);
    const now = Date.now();
    const verifiedSeconds = nextLuckyDrawActivity(
      current?.fields.verifiedSeconds,
      current?.fields.lastSeenMs,
      now,
      LUCKY_DRAW_MINIMUM_MINUTES * 60,
    );
    const fields = {
      month,
      deviceHash,
      verifiedSeconds: String(verifiedSeconds),
      lastSeenMs: String(now),
      lastHeartbeatAt: new Date(now).toISOString(),
    };
    const saved = await firestorePutIfUnchanged(path, fields, current?.updateTime || null);
    if (saved) return reply(token, verifiedSeconds);
  }

  return NextResponse.json({ ok: false, reason: "storage unavailable" }, { status: 503 });
}
