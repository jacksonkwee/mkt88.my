import { NextRequest, NextResponse, after } from "next/server";
import { getHeadlineLive, refreshHeadlineLive } from "../../../lib/live-snapshot";
import { manualRefreshAuthorized, takeRateLimit } from "../../../lib/request-security.mjs";
import { stableTotoHeadlines } from "../../../lib/toto-headline.mjs";

export const dynamic = "force-dynamic";

/**
 * Small, non-blocking live lane for Sports Toto and Singapore 4D.
 *
 * The full snapshot waits for every operator. These two feeds finish their
 * first prizes while the main sweep can still be busy elsewhere, so phones poll
 * this tiny response separately during a draw.
 */
export async function GET(req: NextRequest) {
  const limit = takeRateLimit(req, "live-headlines", 240, 60_000);
  if (!limit.ok) {
    return NextResponse.json({ error: "too many requests" }, { status: 429, headers: { "retry-after": String(limit.retryAfter) } });
  }
  const manual = req.nextUrl.searchParams.has("manual");
  if (manual && !manualRefreshAuthorized(req)) {
    return NextResponse.json({ error: "manual refresh not authorized" }, { status: 403 });
  }
  if (manual) await refreshHeadlineLive();
  else after(refreshHeadlineLive);
  const live = getHeadlineLive();
  return NextResponse.json({ ...live, cards: stableTotoHeadlines(live.cards) }, {
    headers: { "cache-control": "no-store" },
  });
}
