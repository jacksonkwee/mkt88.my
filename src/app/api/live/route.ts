import { NextRequest, NextResponse } from "next/server";
import { fetchTextLimited } from "../../../lib/safe-fetch.mjs";
import { takeRateLimit } from "../../../lib/request-security.mjs";

const ALLOWED = [
  "live4dresult.net",
  "www.live4dresult.net",
  "perdana4d.com",
  "www.perdana4d.com",
  "hari4d.com",
  "www.hari4d.com",
  "api.hari4d.com",
  "magnum4d.my",
  "www.magnum4d.my",
  "damacai.com.my",
  "www.damacai.com.my",
  "sportstoto.com.my",
  "www.sportstoto.com.my",
  "singaporepools.com.sg",
  "www.singaporepools.com.sg",
  "stc4d.com",
  "www.stc4d.com",
  "cashsweep.my",
  "www.cashsweep.my",
  "diriwan88.com",
  "www.diriwan88.com",
  "live4d2u.net",
  "www.live4d2u.net",
  "gdlotto.com",
  "www.gdlotto.com",
  "9lotto.com",
  "www.9lotto.com",
];

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

/** Short server-side cache so the first client fetch is fast. */
const memCache = new Map<string, { at: number; text: string }>();
const TTL = 5000;

export async function GET(req: NextRequest) {
  const limit = takeRateLimit(req, "live-proxy", 240, 60_000);
  if (!limit.ok) {
    return NextResponse.json({ error: "too many requests" }, { status: 429, headers: { "retry-after": String(limit.retryAfter) } });
  }
  const u = req.nextUrl.searchParams.get("u");
  if (!u) return NextResponse.json({ error: "missing url" }, { status: 400 });
  let url: URL;
  try {
    url = new URL(u);
  } catch {
    return NextResponse.json({ error: "bad url" }, { status: 400 });
  }
  if (!ALLOWED.includes(url.hostname) || !["http:", "https:"].includes(url.protocol)) {
    return NextResponse.json({ error: "host not allowed" }, { status: 403 });
  }
  try {
    const hit = memCache.get(url.toString());
    if (hit && Date.now() - hit.at < TTL) {
      return new NextResponse(hit.text, { headers: { "content-type": "text/plain; charset=utf-8", "x-cache": "hit" } });
    }
    const fetched = await fetchTextLimited(url.toString(), {
      allowedHosts: new Set(ALLOWED),
      headers: { "User-Agent": UA, Accept: "*/*" },
      maxBytes: 1_048_576,
      timeoutMs: 8000,
    });
    const text = fetched.text;
    memCache.set(url.toString(), { at: Date.now(), text });
    if (memCache.size > 40) { const k = memCache.keys().next().value; if (k) memCache.delete(k); }
    return new NextResponse(text, { headers: { "content-type": "text/plain; charset=utf-8", "x-cache": "miss" } });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 502 });
  }
}


