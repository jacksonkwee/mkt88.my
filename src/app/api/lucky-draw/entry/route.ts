import { NextResponse } from "next/server";
import { firestorePut, pushConfigured } from "../../../../lib/fcm";
import {
  LUCKY_DRAW_MINIMUM_MINUTES,
  luckyDrawEntryId,
  luckyDrawMonth,
  normalizeDuitNowPhone,
} from "../../../../lib/lucky-draw";
import { takeRateLimit } from "../../../../lib/request-security.mjs";

export const dynamic = "force-dynamic";

type EntryBody = {
  deviceId?: string;
  phone?: string;
  browsingMinutes?: number;
  lang?: string;
};

export async function POST(request: Request) {
  if (!pushConfigured()) {
    return NextResponse.json({ ok: false, reason: "storage not configured" }, { status: 503 });
  }

  const declaredLength = Number(request.headers.get("content-length") || 0);
  if (Number.isFinite(declaredLength) && declaredLength > 4096) {
    return NextResponse.json({ ok: false, reason: "request too large" }, { status: 413 });
  }

  const limit = takeRateLimit(request, "lucky-draw-entry", 8, 60 * 60 * 1000);
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, reason: "too many submissions" },
      { status: 429, headers: { "retry-after": String(limit.retryAfter) } },
    );
  }

  let body: EntryBody;
  try {
    body = (await request.json()) as EntryBody;
  } catch {
    return NextResponse.json({ ok: false, reason: "bad json" }, { status: 400 });
  }

  const deviceId = String(body.deviceId || "").trim();
  if (!/^[A-Za-z0-9_-]{16,128}$/.test(deviceId)) {
    return NextResponse.json({ ok: false, reason: "invalid device" }, { status: 400 });
  }

  const browsingMinutes = Math.floor(Number(body.browsingMinutes));
  if (!Number.isFinite(browsingMinutes) || browsingMinutes < LUCKY_DRAW_MINIMUM_MINUTES) {
    return NextResponse.json({ ok: false, reason: "browsing time below 30 hours" }, { status: 403 });
  }

  const phone = normalizeDuitNowPhone(body.phone);
  if (!phone) {
    return NextResponse.json({ ok: false, reason: "invalid DuitNow phone number" }, { status: 400 });
  }

  const month = luckyDrawMonth();
  const lang = ["en", "ms", "zh"].includes(body.lang || "") ? body.lang! : "en";
  const ok = await firestorePut("luckyDrawEntries/" + luckyDrawEntryId(month, deviceId), {
    month,
    phone,
    browsingMinutes: String(browsingMinutes),
    lang,
    submittedAt: new Date().toISOString(),
    source: "app",
  });

  return NextResponse.json({ ok }, { status: ok ? 200 : 502 });
}
