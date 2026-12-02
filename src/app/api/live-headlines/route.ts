import { NextRequest, NextResponse, after } from "next/server";
import { getHeadlineLive, refreshHeadlineLive } from "../../../lib/live-snapshot";
import { manualRefreshAuthorized } from "../../../lib/request-security.mjs";

export const dynamic = "force-dynamic";

/**
 * Small, non-blocking live lane for Sports Toto and Singapore 4D.
 *
 * The full snapshot waits for every operator. These two feeds finish their
 * first prizes while the main sweep can still be busy elsewhere, so phones poll
 * this tiny response separately during a draw.
 */
export async function GET(req: NextRequest) {
  const manual = req.nextUrl.searchParams.has("manual");
  if (manual && !manualRefreshAuthorized(req)) {
    return NextResponse.json({ error: "manual refresh not authorized" }, { status: 403 });
  }
  if (manual) await refreshHeadlineLive();
  else after(refreshHeadlineLive);
  return NextResponse.json(getHeadlineLive(), {
    headers: { "cache-control": "no-store" },
  });
}
