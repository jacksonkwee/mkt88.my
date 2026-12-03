import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { COOKIE_NAME, verifyToken } from "../../../../lib/auth";
import { firestoreList } from "../../../../lib/fcm";
import {
  LUCKY_DRAW_MINIMUM_MINUTES,
  previousLuckyDrawMonth,
  validLuckyDrawMonth,
} from "../../../../lib/lucky-draw";

export const dynamic = "force-dynamic";

async function isAuthed(): Promise<boolean> {
  const store = await cookies();
  return await verifyToken(store.get(COOKIE_NAME)?.value);
}

function csvCell(value: string): string {
  let safe = value;
  if (/^[=+\-@]/.test(safe)) safe = "'" + safe;
  return '"' + safe.replace(/"/g, '""') + '"';
}

export async function GET(request: NextRequest) {
  if (!(await isAuthed())) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const params = request.nextUrl.searchParams;
  const requested = params.get("month") || previousLuckyDrawMonth();
  if (!validLuckyDrawMonth(requested)) {
    return NextResponse.json({ error: "invalid month" }, { status: 400 });
  }

  const rows = await firestoreList("luckyDrawEntries");
  const entries = rows
    .map(({ id, fields }) => ({
      id,
      phone: fields.phone || "",
      browsingMinutes: Number(fields.browsingMinutes || 0),
      lang: fields.lang || "en",
      submittedAt: fields.submittedAt || "",
      month: fields.month || "",
    }))
    .filter((entry) => entry.month === requested && entry.browsingMinutes >= LUCKY_DRAW_MINIMUM_MINUTES)
    .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));

  if (params.get("format") === "csv") {
    const csv = [
      ["Month", "DuitNow phone", "Browsing minutes", "Language", "Submitted at", "Entry ID"],
      ...entries.map((entry) => [
        entry.month,
        entry.phone,
        String(entry.browsingMinutes),
        entry.lang,
        entry.submittedAt,
        entry.id,
      ]),
    ]
      .map((row) => row.map(csvCell).join(","))
      .join("\r\n");
    return new NextResponse("\uFEFF" + csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="mkt88-lucky-draw-${requested}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  }

  return NextResponse.json({ month: requested, count: entries.length, entries }, {
    headers: { "Cache-Control": "no-store" },
  });
}
