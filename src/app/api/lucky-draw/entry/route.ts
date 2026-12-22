import { NextResponse } from "next/server";
import {
  firestoreDelete,
  firestoreGetFields,
  firestorePutIfUnchanged,
  pushConfigured,
} from "../../../../lib/fcm";
import { activityGet } from "../../../../lib/activity-store";
import { verifyLuckyDrawActivityToken } from "../../../../lib/lucky-draw-activity.mjs";
import {
  LUCKY_DRAW_MINIMUM_MINUTES,
  luckyDrawEntryId,
  luckyDrawMonth,
  luckyDrawPhoneId,
  normalizeDuitNowPhone,
} from "../../../../lib/lucky-draw";
import { takeRateLimit } from "../../../../lib/request-security.mjs";

export const dynamic = "force-dynamic";

type EntryBody = {
  activityToken?: string;
  phone?: string;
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

  const month = luckyDrawMonth();
  const activity = verifyLuckyDrawActivityToken(body.activityToken, month);
  if (!activity) {
    return NextResponse.json({ ok: false, reason: "invalid activity token" }, { status: 401 });
  }
  const activityDoc = await activityGet(
    "luckyDrawActivity/" + month + "_" + activity.deviceHash.slice(0, 32),
  );
  const verifiedSeconds = Math.floor(Number(activityDoc?.fields.verifiedSeconds || 0));
  if (verifiedSeconds < LUCKY_DRAW_MINIMUM_MINUTES * 60) {
    return NextResponse.json({ ok: false, reason: "browsing time below 30 hours" }, { status: 403 });
  }

  const phone = normalizeDuitNowPhone(body.phone);
  if (!phone) {
    return NextResponse.json({ ok: false, reason: "invalid DuitNow phone number" }, { status: 400 });
  }

  const lang = ["en", "ms", "zh"].includes(body.lang || "") ? body.lang! : "en";
  const entryId = luckyDrawEntryId(month, activity.deviceHash);
  const entryPath = "luckyDrawEntries/" + entryId;
  const phonePath = "luckyDrawPhoneEntries/" + luckyDrawPhoneId(month, phone);

  if (await firestoreGetFields(entryPath)) {
    return NextResponse.json({ ok: false, reason: "device already entered" }, { status: 409 });
  }
  if (await firestoreGetFields(phonePath)) {
    return NextResponse.json({ ok: false, reason: "phone already entered" }, { status: 409 });
  }

  const reserved = await firestorePutIfUnchanged(phonePath, {
    month,
    entryId,
    createdAt: new Date().toISOString(),
  }, null);
  if (!reserved) {
    if (await firestoreGetFields(phonePath)) {
      return NextResponse.json({ ok: false, reason: "phone already entered" }, { status: 409 });
    }
    return NextResponse.json({ ok: false, reason: "storage unavailable" }, { status: 502 });
  }

  const created = await firestorePutIfUnchanged(entryPath, {
    month,
    phone,
    browsingMinutes: String(Math.floor(verifiedSeconds / 60)),
    verifiedSeconds: String(verifiedSeconds),
    lang,
    submittedAt: new Date().toISOString(),
    source: "app",
  }, null);
  if (!created) {
    const existing = await firestoreGetFields(entryPath);
    if (existing) {
      if (existing.phone !== phone) await firestoreDelete(phonePath);
      return NextResponse.json({ ok: false, reason: "device already entered" }, { status: 409 });
    }
    await firestoreDelete(phonePath);
    return NextResponse.json({ ok: false, reason: "storage unavailable" }, { status: 502 });
  }

  return NextResponse.json({ ok: true }, { status: 201 });
}
