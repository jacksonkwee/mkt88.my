import { NextRequest, NextResponse } from "next/server";
import { blankStarCells, getViewHtml } from "../../../components/sites/mkt88/app/past-data";
import { rewriteHtml, stripAdHtml } from "../../../components/sites/mkt88/app/site-paths";
import recent from "../my-past/recent.json";
import { GAME_TABLES } from "../../../components/sites/mkt88/app/game-tables";
import { DEEP_CARDS, buildDeepCard, deepHas } from "../../../lib/deep-past-cards";
import { getArchivedPast } from "../../../lib/past-archive";
import { buildLocalPastHtml } from "../../../lib/local-past";
import { fetchTextLimited } from "../../../lib/safe-fetch.mjs";
import { sanitizeResultHtml } from "../../../lib/sanitize-result-html.mjs";
import { takeRateLimit } from "../../../lib/request-security.mjs";

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";
const ALLOWED_HOSTS = new Set(["live4dresult.net", "www.live4dresult.net"]);


async function httpGet(url: string): Promise<string> {
  const fetched = await fetchTextLimited(url, {
    allowedHosts: ALLOWED_HOSTS,
    headers: { "User-Agent": UA, Accept: "*/*", "Accept-Encoding": "identity" },
    maxBytes: 1_048_576,
    timeoutMs: 12000,
  });
  return fetched.text;
}

/** Balanced <div> slice for class="card outer-box <cls>". */
function extractCard(html: string, cls: string): string {
  const match = new RegExp('<div class="card outer-box[^"]*\\b' + cls + '\\b').exec(html);
  const start = match ? match.index : -1;
  if (start < 0) return "";
  let i = start;
  let depth = 0;
  while (i < html.length) {
    const open = html.indexOf("<div", i);
    const close = html.indexOf("</div>", i);
    if (close === -1 || (open !== -1 && open < close)) { depth++; i = open + 4; }
    else { depth--; i = close + 6; if (depth === 0) break; }
  }
  return html.slice(start, i);
}

/** Keep the past numbers as printed: no live ids, no live placeholder masking. */
function freeze(html: string): string {
  return blankStarCells(rewriteHtml(html))
    // Mark the card as a past result so the page's live refresher never
    // writes today's numbers into it.
    .replace(/class="card outer-box /g, 'class="card outer-box mkt-past ')
    .replace(/\sdata-id=(?:"[^"]*"|'[^']*')/g, "")
    .replace(/\sclass="live-pending"/g, "");
}

/**
 * One upstream fetch per date, shared by every game that asks for it, so
 * opening a date on the phone does not pull the same page seven times.
 */
const sourceCache = new Map<string, { at: number; html: string }>();
const SOURCE_TTL = 10 * 60 * 1000;
const SOURCE_CACHE_MAX_ENTRIES = 50;
const SOURCE_CACHE_MAX_BYTES = 8 * 1024 * 1024;

function cacheSource(date: string, html: string): void {
  sourceCache.set(date, { at: Date.now(), html });
  while (sourceCache.size > SOURCE_CACHE_MAX_ENTRIES) {
    const oldest = sourceCache.keys().next().value;
    if (!oldest) break;
    sourceCache.delete(oldest);
  }
  let bytes = 0;
  for (const [key, entry] of sourceCache) {
    bytes += Buffer.byteLength(entry.html);
    if (bytes > SOURCE_CACHE_MAX_BYTES) sourceCache.delete(key);
  }
}

async function sourceFor(date: string): Promise<string> {
  const hit = sourceCache.get(date);
  if (hit && Date.now() - hit.at < SOURCE_TTL) return hit.html;
  const stored = getViewHtml(date, "my");
  if (stored && GAME_TABLES.magnum.some((t) => stored.includes('card outer-box ' + t + '"'))) {
    cacheSource(date, stored);
    return stored;
  }
  const archived = await getArchivedPast(date);
  if (archived) {
    cacheSource(date, archived.html);
    return archived.html;
  }
  let html = buildLocalPastHtml(date);
  if (html) {
    cacheSource(date, html);
    return html;
  }
  try {
    html = await httpGet("https://live4dresult.net/past-results/" + date);
  } catch {
    html = (recent as Record<string, string>)[date] || "";
  }
  if (html) cacheSource(date, html);
  return html;
}

export async function GET(req: NextRequest) {
  const limit = takeRateLimit(req, "game-past", 30, 60_000);
  if (!limit.ok) {
    return NextResponse.json({ error: "too many requests" }, { status: 429, headers: { "retry-after": String(limit.retryAfter) } });
  }
  const slug = req.nextUrl.searchParams.get("slug") || "";
  const date = req.nextUrl.searchParams.get("date") || "";
  const tables = GAME_TABLES[slug];
  if (!tables) return NextResponse.json({ error: "bad game" }, { status: 400 });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return NextResponse.json({ error: "bad date" }, { status: 400 });

  // Older draws come from the stored deep archive.
  if (deepHas(date, slug)) {
    const infos = DEEP_CARDS[slug] || [];
    let deepHtml = '<div class="row">';
    let count = 0;
    for (const info of infos) {
      const built = buildDeepCard(date, slug, date + "-" + info.key);
      if (!built) continue;
      deepHtml += '<div class="col-12 col-sm-12 col-md-6 col-lg-4 mt-3 px-1">' + built.html + "</div>";
      count++;
    }
    deepHtml += "</div>";
    if (count) return NextResponse.json({ slug, date, html: sanitizeResultHtml(deepHtml), deep: true }, { headers: { "cache-control": "no-store" } });
  }

  try {
    const source = await sourceFor(date);
    const blocks = tables.map((t) => extractCard(source, t)).filter(Boolean);
    if (!blocks.length) return NextResponse.json({ slug, date, html: "" }, { headers: { "cache-control": "no-store" } });

    let html = '<div class="row">';
    for (const block of blocks) {
      const cleaned = stripAdHtml(freeze(block));
      html += '<div class="col-12 col-sm-12 col-md-6 col-lg-4 mt-3 px-1">' + cleaned + "</div>";
    }
    html += "</div>";
    return NextResponse.json({ slug, date, html: sanitizeResultHtml(html) }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ slug, date, html: "", error: String(e) }, { headers: { "cache-control": "no-store" } });
  }
}
