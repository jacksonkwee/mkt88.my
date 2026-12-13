import { NextResponse } from "next/server";

/** Third-party chart images carried another site's watermark and are permanently retired. */
export const dynamic = "force-dynamic";

export async function GET() {
  return new NextResponse("Third-party images are no longer served.", {
    status: 410,
    headers: { "cache-control": "no-store" },
  });
}
