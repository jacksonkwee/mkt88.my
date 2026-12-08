import { NextRequest, NextResponse } from "next/server";
import { getSnapshot } from "../../../lib/live-snapshot";
import { manualRefreshAuthorized, takeRateLimit } from "../../../lib/request-security.mjs";

/** Perdana + Lucky HariHari + Cambodia 6D from the same pre-warmed snapshot. */
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const limit = takeRateLimit(req, "cambodia-live", 240, 60_000);
  if (!limit.ok) {
    return NextResponse.json({ error: "too many requests" }, { status: 429, headers: { "retry-after": String(limit.retryAfter) } });
  }
  const manual = req.nextUrl.searchParams.has("manual");
  if (manual && !manualRefreshAuthorized(req)) {
    return NextResponse.json({ error: "manual refresh not authorized" }, { status: 403 });
  }
  const s = await getSnapshot({ wait: true, force: manual });
  const date = new Date(s.at).toISOString().slice(0, 10);
  return NextResponse.json(
    // `at` is when this copy was built: the page uses it to tell whether a
    // phone-side write is newer than the copy (see writtenAfterCopy).
    { at: s.at, date, perdana: s.perdana, hari: s.hari, gd6: s.gd6, gdjp7: s.gdjp7, nine6: s.nine6, nineJp: s.nineJp },
    { headers: {
      // Served from Vercel's shared cache for a few seconds so every phone gets
      // the SAME snapshot.
      //
      // The snapshot itself is kept in memory per serverless instance, and
      // Vercel runs several - measured, one was handing out a copy 29 seconds
      // old while another was rebuilding every 2.5 seconds. That is what made a
      // live number arrive up to half a minute after the other app had it.
      // Edge caching makes the freshness the same for everybody.
      "cache-control": manual ? "no-store" : "public, s-maxage=1, stale-while-revalidate=1",
    } }
  );
}
