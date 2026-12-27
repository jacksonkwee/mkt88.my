import perdanaOfficial from "./perdana-official.json";
import sgLiveCapture from "../../data/sg-live.json";
import { checkGrid, flushSourceHealth, noteSource } from "./source-health";
import { getSiteContent } from "./site-store";
import { firestoreGet, firestorePut, firestorePutIfUnchanged, pushConfigured } from "./fcm";
import { getFourDKingSnapshot, type FourDKingSnapshot } from "./fourdking";
import { assertCardBindings } from "./card-contracts";
import { GD_SOURCE_PRIORITY, mergeGrandDragonState } from "./grand-dragon-state.mjs";
import { jackpotCardFields } from "./jackpot-feed";
import { getJackpotFeed } from "./jackpot-store";
import { archiveLiveSnapshot } from "./past-archive";
import { sgBoardHasAnyNumber, sgBoardHasDetailNumbers, sgBoardSanitized, sgHeadlineCard } from "./sg-headline.mjs";
import { applySabahOfficial } from "./sabah-board.mjs";
import { drawHasMoved, resetInheritedDrawFields } from "./draw-reset.mjs";
import { fetchTextLimited } from "./safe-fetch.mjs";
/**
 * Server-side live snapshot: keeps a warm copy of every result card and of the
 * Perdana / Lucky HariHari draws so pages can render the CURRENT numbers in
 * their HTML (no waiting for the browser to fetch anything).
 */
export type PrizeSet = { prize: string[]; special: string[]; cons: string[]; date?: string; drawNo?: string; from?: string[] };
export type HariEntry = { set: PrizeSet | null; six: { main: string; subs: Record<string, string> } | null; jp: Record<string, string> | null } | null;
export type SixEntry = { main: string; subs: Record<string, string>; date?: string } | null;
export type Snapshot = {
  at: number;
  cards: Record<string, Record<string, string>>;
  perdana: Record<string, PrizeSet | null>;
  hari: Record<string, HariEntry>;
  gd6: SixEntry;
  gdjp7: Record<string, string> | null;
  nine6: SixEntry;
  nineJp: Record<string, string> | null;
};

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";
export const SNAPSHOT_TTL = 4000;

/**
 * How old a copy may be before we refuse to show it on a live draw.
 *
 * The snapshot is kept per serverless instance and Vercel runs several, so a
 * request that lands on a cold one used to be handed its old copy - measured
 * at 29 to 33 seconds old - which is what made a live number arrive half a
 * minute after the other app had it. Past this age we wait for a fresh build
 * instead: a slightly slower page is better than a wrong-looking result.
 */
const MAX_STALE_MS = 5000;

/**
 * How old a copy may be before a POLLING request stops being answered from
 * cache.
 *
 * The phone polls these endpoints every couple of seconds during a draw, and it
 * used to be handed whatever the instance had for up to MAX_STALE_MS - measured
 * at 4 to 6 seconds old, which is most of the gap the other 4D apps were beating
 * us by. Past this age the request now waits for the rebuild instead, so what
 * reaches the phone is at most this old plus the build itself.
 *
 * Page renders are deliberately NOT held to this: they still take whatever is
 * cached so the app keeps opening instantly, then correct themselves on the
 * first poll a moment later.
 */
const FRESH_MS = 2500;

let cache: Snapshot | null = null;
let warming = false;
let inflight: Promise<Snapshot> | null = null;
let inflightStarted = 0;
let warmer: ReturnType<typeof setInterval> | null = null;

const SNAPSHOT_WAIT_MS = 8000;
const SNAPSHOT_BUILD_LIMIT_MS = 45000;

function within<T>(work: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), timeoutMs);
    work.then(
      (value) => { clearTimeout(timer); resolve(value); },
      (error) => { clearTimeout(timer); reject(error); }
    );
  });
}

const sourceWarnings = new Map<string, number>();

/** One stalled source becomes an empty answer for this build, never a global stall. */
function source<T>(
  name: string,
  work: Promise<T>,
  fallback: T,
  timeoutMs = 6000
): Promise<T> {
  return within(work, timeoutMs, `${name} timed out`).catch((error) => {
    const now = Date.now();
    if (now - (sourceWarnings.get(name) || 0) > 60000) {
      sourceWarnings.set(name, now);
      console.error(`[snapshot] ${name}: ${String((error as Error)?.message || error)}`);
    }
    return fallback;
  });
}

/**
 * Grand Dragon's official board, refreshed beside the snapshot instead of
 * inside it.
 *
 * The operator is the fastest source this game has - on 17 Oct 2026 its board
 * carried the new draw 18 seconds before the mirror did - but its host is also
 * the least dependable: Cloudflare refuses our datacenter for long stretches.
 * While it is refusing, the two dated-page fetches sat inside buildSnapshot()
 * until their 4 second timeout on EVERY rebuild, so one blocked site held all
 * eleven games back by four seconds.
 *
 * So the fetch moved out of the awaited sweep. Each build publishes whatever
 * the last successful read produced, and kicks off the next read in the
 * background; the page the player sees never waits for gdlotto. When the
 * operator answers, its board is what the card carries. When it is blocked, the
 * mirror's copy still lands first and keeps the card alive until the block
 * clears - with a backoff, so a blocked IP is not hammered into a longer block.
 */
type GdOfficial = {
  iso: string;
  board: Record<string, string> | null;
  six: SixEntry;
  jp: Record<string, string> | null;
  /** True when the board came from the operator's complete dated page. */
  strict: boolean;
  at: number;
};
let gdOfficial: GdOfficial | null = null;
let gdRefreshing = false;
let gdNextAttempt = 0;
let gdPageDownUntil = 0;
let gdPageFailures = 0;
let gdLiveState: any = null;
/*
 * Which booth each Grand Dragon number was seen in today.
 *
 * While a GD draw is revealed, a number appears in its lettered special box
 * first and only later moves up to 1st/2nd/3rd - at which point the mirror
 * blanks the box. Remembering the box as the board fills is what lets the card
 * print "E 9162" from the mirror alone, with no operator call.
 */
let gdBooths: { iso: string; map: Record<string, string> } = { iso: "", map: {} };
/*
 * The same map, kept where every instance can see it.
 *
 * Vercel runs several instances and recycles them; an instance that happens to
 * start after the draw has already blanked the booths would learn nothing. The
 * map is written to Firestore as it fills and read back by whichever instance
 * answers next, so tomorrow's draw does not depend on one process staying warm.
 */
const GD_BOOTH_DOC = "state/gdbooths";
let gdBoothLoadTried = "";
let gdBoothSavedAt = 0;

async function loadGdBooths(iso: string): Promise<void> {
  if (gdBoothLoadTried === iso) return;
  gdBoothLoadTried = iso;
  if (!pushConfigured()) return;
  try {
    const doc = await Promise.race([
      firestoreGet<{ fields?: { json?: { stringValue?: string } } }>(GD_BOOTH_DOC),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 900)),
    ]);
    const raw = doc?.fields?.json?.stringValue;
    if (!raw) return;
    const parsed = JSON.parse(raw) as { iso?: string; map?: Record<string, string> };
    if (parsed.iso === iso && parsed.map && typeof parsed.map === "object") {
      gdBooths = { iso, map: { ...gdBooths.map, ...parsed.map } };
    }
  } catch { /* a missing or unreadable document just means nothing learned yet */ }
}

function saveGdBooths(): void {
  if (!pushConfigured()) return;
  if (Date.now() - gdBoothSavedAt < 30000) return;
  gdBoothSavedAt = Date.now();
  void Promise.race([
    firestorePut(GD_BOOTH_DOC, { json: JSON.stringify(gdBooths) }),
    new Promise<void>((resolve) => setTimeout(() => resolve(), 1500)),
  ]).catch(() => {});
}
/*
 * How often the operator is asked for its board.
 *
 * Their API counts calls per IP and refuses EVERYTHING once the count is used
 * up - both of its hostnames share the same budget, so there is no way around
 * it. Polling it every eight seconds (seven calls a minute) is what burned the
 * budget and left the 6D card without a value for days.
 *
 * The live 4D board does not need this call: the mirror already carries it.
 * What the API is needed for is the 6D number, the 6+1D pool and its letter,
 * and those settle with the draw. So: every five minutes, every two minutes
 * during the 19:00-21:00 draw window, and ten minutes of silence after a
 * refusal.
 */
const GD_BACKOFF_MS = 600000;
const GD_REFRESH_MS = 300000;
const GD_REFRESH_DRAW_MS = 120000;

/** Malaysia hour, 0-23 - the draw window is set in that clock. */
function myHour(): number {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kuala_Lumpur", hour: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date());
  return Number(parts.find((p) => p.type === "hour")?.value || 0);
}

/** The next gap before asking the operator again. */
function gdRefreshGap(): number {
  const h = myHour();
  return h >= 19 && h < 21 ? GD_REFRESH_DRAW_MS : GD_REFRESH_MS;
}

function refreshGdOfficial(iso: string): void {
  if (gdRefreshing || Date.now() < gdNextAttempt) return;
  /*
   * Once today's 6D is in hand there is nothing left to ask for. Stopping here
   * is what keeps us inside the operator's per-IP budget instead of spending it
   * on a board we already have.
   */
  if (gdOfficial?.iso === iso && gdOfficial.six?.date === weekdayOf(iso)) return;
  gdRefreshing = true;
  void (async () => {
    try {
      /*
       * Their dated page is behind Cloudflare and refuses us for hours at a
       * time. Asking for it every cycle cost two four-second timeouts and
       * counted towards the same rate limit as the API, which is the call that
       * actually works. After two empty page reads it is left alone for five
       * minutes and the API carries the card on its own.
       */
      const pageAsk = Date.now() < gdPageDownUntil
        ? Promise.resolve({ four: null, six: null, jp: null } as Awaited<ReturnType<typeof gdSixToday>>)
        : gdSixToday(iso);
      const [page, todayApi] = await Promise.all([pageAsk, gdApiResult(iso)]);
      if (page.four || page.six || page.jp) {
        gdPageFailures = 0;
        gdPageDownUntil = 0;
      } else if (++gdPageFailures >= 2) {
        gdPageDownUntil = Date.now() + 5 * 60000;
      }
      /*
       * The operator's API answers for TODAY only once today's draw starts, and
       * it rate-limits: a handful of calls in a row and it refuses everything
       * for a while. Its dated page is usually refused outright.
       *
       * So when today's call comes back empty, ask for yesterday's as well and
       * carry that board instead. Without this the 6D card had nothing to show
       * from the moment the day turned over and sat frozen on the last number
       * it ever received (15-10-2026, reported 19 Oct 2026).
       */
      const prevIso = new Date(Date.parse(iso + "T00:00:00Z") - 86400000).toISOString().slice(0, 10);
      const api = todayApi || (await gdApiResult(prevIso));
      const apiParts = api ? gdApiSix(api) : { six: null, jp: null };
      /*
       * Whichever board is for the NEWER draw wins.
       *
       * The dated page answers today's URL with yesterday's complete board
       * until today's is published, while the app API starts handing over
       * today's board number by number as they are drawn. Taking the page
       * unconditionally would go back to showing yesterday until the whole
       * draw had finished - the opposite of what this card is for.
       */
      const pageBoard = page.four || null;
      const apiBoard = api ? gdApiBoard(api) : null;
      const pageLater = drawDay(pageBoard?.date) >= drawDay(apiBoard?.date);
      const board = pageBoard && pageLater ? pageBoard : apiBoard || pageBoard;
      const strict = !!board && board === pageBoard;
      const six = page.six || apiParts.six;
      const jp = page.jp || apiParts.jp;
      if (board || six || jp) {
        gdOfficial = { iso, board, six, jp, strict, at: Date.now() };
        gdNextAttempt = Date.now() + gdRefreshGap();
      } else {
        gdNextAttempt = Date.now() + GD_BACKOFF_MS;
      }
    } catch {
      gdNextAttempt = Date.now() + GD_BACKOFF_MS;
    } finally {
      gdRefreshing = false;
    }
  })();
}

/**
 * One rebuild at a time. Several phones can poll in the same second, and each
 * one used to fire its own sweep of ~13 upstream pages. They now share a single
 * build, which is what makes the shorter freshness window affordable.
 */
function rebuildOnce(): Promise<Snapshot> {
  if (!inflight) {
    warming = true;
    inflightStarted = Date.now();
    inflight = buildSnapshot().finally(() => {
      inflight = null;
      inflightStarted = 0;
      warming = false;
    });
  }
  return inflight;
}

/*
 * Every source is fetched on a SHORT leash.
 *
 * These used to default to a 12s timeout plus one retry, so a single site having
 * a slow moment could hold the whole snapshot build open for up to ~24 seconds.
 * buildSnapshot() only publishes once Promise.all has settled, so ONE sluggish
 * source delayed all eleven games - which is why the app ran so far behind other
 * 4D apps during a draw even though its own pipeline measured well (reported
 * 3 Oct 2026).
 *
 * 4s with no retry: the sources normally answer in well under a second, so this
 * is generous. Anything slower is skipped for this cycle and picked up on the
 * next one - the "a blank never replaces a known number" rule below stops that
 * from wiping a card that already has its numbers.
 */
async function get(url: string, json = false, timeoutMs = 1800, retries = 0): Promise<any> {
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const fetched = await fetchTextLimited(url, {
        headers: { "User-Agent": UA, Accept: "*/*" },
        maxBytes: 2_097_152,
        timeoutMs,
      });
      return json ? JSON.parse(fetched.text) : fetched.text;
    } catch {
      if (attempt < retries) await new Promise((r) => setTimeout(r, 250));
    }
  }
  return null;
}

function clean(s: string): string {
  return s.replace(/<[^>]+>/g, " ").replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/\s+/g, " ").trim();
}

/** An amount the operators print, as "RM 1,234.56"; null when there is none. */
function moneyOf(v: unknown): string | null {
  const n = Number(String(v ?? "").replace(/[^0-9.]/g, ""));
  if (!Number.isFinite(n) || n <= 0) return null;
  return "RM " + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** { "table-1": { first_prize: "2609", ... } } from a results page. */
function parseCards(html: string | null): Record<string, Record<string, string>> {
  const out: Record<string, Record<string, string>> = {};
  if (!html) return out;
  const starts: { cls: string; i: number }[] = [];
  const re = /class="card outer-box (table-[0-9][^"]*)"/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) starts.push({ cls: m[1], i: m.index });
  for (let k = 0; k < starts.length; k++) {
    const seg = html.slice(starts[k].i, k + 1 < starts.length ? starts[k + 1].i : html.length);
    const vals: Record<string, string> = {};
    /*
     * Any element, not just td/span/div.
     *
     * The mirror prints the Magnum jackpot amounts as
     * <b data-id="first_jackpot_prize">RM ...</b>, and a tag list that stopped
     * at div/span/td never picked them up - so the card kept the amount that was
     * captured months earlier and never matched the operator (reported
     * 10 Oct 2026 for Magnum 4D Jackpot 1 and 2, and Da Ma Cai 3+3D).
     */
    const elRe = /<([a-zA-Z][a-zA-Z0-9]*)\b[^>]*data-id="([^"]+)"[^>]*>([\s\S]*?)<\/\1>/gi;
    let e: RegExpExecArray | null;
    while ((e = elRe.exec(seg))) {
      const id = e[2];
      const val = clean(e[3]);
      if (id) vals[id] = val;
    }
    if (Object.keys(vals).length) out[starts[k].cls] = { ...(out[starts[k].cls] || {}), ...vals };
  }
  return out;
}

/** Singapore Pools uses its own version token; a generic ts query can hit a stale CDN copy. */
function singaporeArchiveVersion(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Singapore",
    year: "numeric", month: "numeric", day: "numeric",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date());
  const get = (type: string) => parts.find((p) => p.type === type)?.value || "0";
  /*
   * The official file changes once a draw, but its CDN keeps the old copy for
   * the rest of the URL's cache life. A minute token meant a file published at
   * 18:48:09 was still served as yesterday until 18:49:00 (seen 18 Oct 2026).
   * Five-second buckets keep the URL stable enough for the CDN but never hold
   * a new draw back for a whole minute.
   */
  const bucket = Math.floor(Number(get("second")) / 5) * 5;
  return get("year") + "y" + Number(get("month")) + "d" + Number(get("day")) +
    "h" + Number(get("hour")) + "m" + get("minute") + "s" + String(bucket).padStart(2, "0");
}
/** Singapore Pools official top-draw file -> { "table-11": { dataId: value } } */
function parseSingapore(html: string | null): Record<string, Record<string, string>> {
  if (!html) return {};
  const out: Record<string, string> = {};
  const liIdx = html.indexOf("<li");
  const li = liIdx >= 0 ? html.slice(liIdx, html.indexOf("</li>", liIdx) > 0 ? html.indexOf("</li>", liIdx) : html.length) : "";
  if (!li) return {};
  const monthNum: Record<string, string> = { Jan: "01", Feb: "02", Mar: "03", Apr: "04", May: "05", Jun: "06", Jul: "07", Aug: "08", Sep: "09", Oct: "10", Nov: "11", Dec: "12" };
  const cell = (cls: string): string => {
    const m = new RegExp("class=['\"]" + cls + "['\"][^>]*>([\\s\\S]*?)<\\/", "i").exec(li);
    return m ? clean(m[1]) : "";
  };
  const drawDate = cell("drawDate");
  const dm = /([A-Za-z]{3}),\s*(\d{1,2})\s+([A-Za-z]{3}),?\s+(\d{4})/.exec(drawDate);
  if (dm) {
    const mo = monthNum[dm[3]];
    if (mo) out.date = weekdayOf(`${dm[4]}-${mo}-${dm[2].padStart(2, "0")}`);
  }
  const dn = /Draw No\.?\s*([0-9]+)/.exec(cell("drawNumber"));
  if (dn) out.draw_no = dn[1];
  const first = cell("tdFirstPrize"), second = cell("tdSecondPrize"), third = cell("tdThirdPrize");
  if (first) out.first_prize = first;
  if (second) out.second_prize = second;
  if (third) out.third_prize = third;
  const grabTable = (cls: string): string[] => {
    const m = new RegExp("class=['\"]" + cls + "['\"][\\s\\S]*?<\\/tbody>", "i").exec(li);
    if (!m) return [];
    return [...m[0].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((x) => clean(x[1])).filter(Boolean);
  };
  grabTable("tbodyStarterPrizes").slice(0, 10).forEach((v, i) => { out["special-" + (i + 1)] = v; });
  grabTable("tbodyConsolationPrizes").slice(0, 10).forEach((v, i) => { out["consolation-" + (i + 1)] = v; });
  return Object.keys(out).length > 3 ? { "table-11": out } : {};
}
/**
 * Singapore Pools' own Toto file -> { "table-12": { dataId: value } }.
 *
 * The Toto card was filled from the mirror's Singapore page because the
 * operator was thought to publish no Toto file of its own. It does: the same
 * archive that carries the 4D draw carries the Toto draw, in the same markup
 * family, so the card can read the operator like every other game does.
 *
 * The operator prints seven prize groups and the card has six rows, so groups
 * 1-6 are mapped and group 7 has nowhere to go - exactly as the mirror did.
 */
function parseSingaporeToto(html: string | null): Record<string, Record<string, string>> {
  if (!html) return {};
  const liIdx = html.indexOf("<li");
  const li = liIdx >= 0 ? html.slice(liIdx, html.indexOf("</li>", liIdx) > 0 ? html.indexOf("</li>", liIdx) : html.length) : "";
  if (!li) return {};
  const monthNum: Record<string, string> = { Jan: "01", Feb: "02", Mar: "03", Apr: "04", May: "05", Jun: "06", Jul: "07", Aug: "08", Sep: "09", Oct: "10", Nov: "11", Dec: "12" };
  const cell = (cls: string): string => {
    const m = new RegExp("class=['\"]" + cls + "['\"][^>]*>([\\s\\S]*?)<\\/", "i").exec(li);
    return m ? clean(m[1]) : "";
  };
  const out: Record<string, string> = {};
  const dm = /([A-Za-z]{3}),\s*(\d{1,2})\s+([A-Za-z]{3}),?\s+(\d{4})/.exec(cell("drawDate"));
  if (dm) {
    const mo = monthNum[dm[3]];
    if (mo) out.date = weekdayOf(`${dm[4]}-${mo}-${dm[2].padStart(2, "0")}`);
  }
  const dn = /Draw No\.?\s*([0-9]+)/.exec(cell("drawNumber"));
  if (dn) out.draw_no = dn[1];
  // The six winning numbers, then the "+" the card prints before the additional
  // number, then the additional number itself.
  for (let i = 1; i <= 6; i++) out["number_" + i] = cell("win" + i);
  out.number_7 = "+";
  out.number_8 = cell("additional");
  let groups = 0;
  for (const row of li.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const td = [...row[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((x) => clean(x[1]));
    const g = /^Group\s+([1-6])$/.exec(td[0] || "");
    if (!g || td.length < 3) continue;
    out["group_amount_" + g[1]] = td[1] || "-";
    out["group_share_" + g[1]] = td[2] || "-";
    groups++;
  }
  /*
   * This file always carries its last draw, so one that came back without a
   * whole board is a changed page - refused here, and the mirror's copy of the
   * card is left standing (see the caller).
   */
  const drawn = [1, 2, 3, 4, 5, 6, 8].filter((i) => /^[0-9]+$/.test(out["number_" + i]));
  if (!out.date || !out.draw_no || drawn.length < 7 || groups < 6) return {};
  return { "table-12": out };
}
/** live4d2u live feed -> the primary 4D cards. Explicit "----" placeholders
 *  replace stale values when a new draw is being revealed one number at a time. */
function parseLiveFeed(feed: any): Record<string, Record<string, string>> {
  const out: Record<string, Record<string, string>> = {};
  if (!feed) return out;
  const map: Record<string, string> = {
    M: "table-1", D: "table-4", T: "table-6", S: "table-11",
    ST: "table-8", SW: "table-9", SB: "table-10", G: "table-13",
  };
  for (const [key, cls] of Object.entries(map)) {
    const d = feed[key];
    if (!d) continue;
    const vals: Record<string, string> = {};
    vals.date = d.DD ? String(d.DD) : "----";
    vals.draw_no = d.DN ? String(d.DN) : "----";
    for (const [src, dest] of [["P1", "first_prize"], ["P2", "second_prize"], ["P3", "third_prize"]] as const) {
      const v = d[src];
      vals[dest] = v && v !== "-" ? String(v) : "----";
    }
    for (let i = 1; i <= 15; i++) {
      const v = d["S" + i];
      vals["special-" + i] = v && v !== "-" ? String(v) : "----";
    }
    for (let i = 1; i <= 10; i++) {
      const v = d["C" + i];
      vals["consolation-" + i] = v && v !== "-" ? String(v) : "----";
    }
    out[cls] = vals;
  }
  return out;
}

function usdText(value: unknown): string {
  const raw = String(value ?? "").trim();
  const match = raw.match(/[\d,.]+/);
  if (!match) return "";
  const number = Number(match[0].replace(/,/g, ""));
  if (!Number.isFinite(number)) return "";
  return "USD " + number.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** 4dking's live GD packet, shaped like the table-13 card. */
function gdSocketBoard(snapshot: FourDKingSnapshot | null): Record<string, string> | null {
  const data = snapshot?.gd;
  const iso = String(data?.dd ?? "").slice(0, 10);
  if (!data || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const cell = (value: unknown) => {
    const text = String(value ?? "").trim();
    return !text || text === "-" ? "----" : text;
  };
  const out: Record<string, string> = {
    date: weekdayOf(iso),
    draw_no: cell(data.dn),
  };
  ["first_prize", "second_prize", "third_prize"].forEach((id, i) => {
    out[id] = cell(data["n" + (i + 1)]);
    const letter = String(data["n" + (i + 1) + "_pos"] ?? "").trim().toUpperCase();
    if (/^[A-M]$/.test(letter)) out["__prizeLetter" + (i + 1)] = letter;
  });
  for (let i = 1; i <= 13; i++) out["special-" + i] = cell(data["s" + i]);
  for (let i = 1; i <= 10; i++) out["consolation-" + i] = cell(data["c" + i]);
  const pool = usdText(data.JackpotPrize);
  if (pool) out.jp4_pool = pool;
  const letter = /^[A-M]/i.exec(String(data.DrawNumberJackpot ?? "").trim());
  if (letter) out.jp4_letter = letter[0].toUpperCase();
  const units = String(data.JackpotWinner ?? "").trim();
  if (/^\d+$/.test(units)) out.jp4_units = units;
  return out;
}

/** 4dking's live GD6D packet, shaped like table-14 and the shared 6D fields. */
function gdSocketSix(snapshot: FourDKingSnapshot | null): {
  six: SixEntry;
  jp: Record<string, string> | null;
} {
  const data = snapshot?.gd6;
  const main = String(data?.n1 ?? "").trim();
  const iso = String(data?.dd ?? snapshot?.gd?.dd ?? "").slice(0, 10);
  const six: SixEntry = /^\d{6}$/.test(main) && /^\d{4}-\d{2}-\d{2}$/.test(iso)
    ? { main, subs: sixParts(main), date: weekdayOf(iso) }
    : null;
  const jp: Record<string, string> = {};
  const pool = usdText(data?.jp1);
  if (pool) jp.jp7_pool = pool;
  const extra = String(data?.d1 ?? "").trim();
  if (/^\d$/.test(extra) && /^\d{6}$/.test(main)) jp.jp7_grand = main + " + " + extra;
  return { six, jp: Object.keys(jp).length ? jp : null };
}

function myDate(offsetDays = 0): { iso: string; noPad: string } {
  const now = new Date(Date.now() + offsetDays * 86400000);
  const [y, m, d] = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kuala_Lumpur", year: "numeric", month: "2-digit", day: "2-digit" }).format(now).split("-");
  return { iso: `${y}-${m}-${d}`, noPad: `${y}-${Number(m)}-${Number(d)}` };
}

function weekdayOf(iso: string): string {
  const [y, m, d] = iso.split("-");
  const dt = new Date(iso + "T12:00:00");
  const wk = isNaN(dt.getTime()) ? "" : dt.toLocaleDateString("en-US", { weekday: "short" });
  return `${d}-${m}-${y} (${wk})`;
}

const isDash = (v: string) => /^----+$/.test((v || "").trim()) || (v || "").trim() === "";

/** "dd-mm-yyyy (Wed)" -> a comparable number, or 0 when there is no date. */
function drawDay(v?: string): number {
  const m = /(\d{2})-(\d{2})-(\d{4})/.exec(String(v || "").trim());
  return m ? Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1])) : 0;
}

/** Could this payload be the draw the card shows, or a newer one? */
function drawNotOlder(valsDate: string | undefined, baseDate: string | undefined): boolean {
  const v = drawDay(valsDate);
  const b = drawDay(baseDate);
  return !v || !b || v >= b;
}

/**
 * Merge an operator's payload onto a card.
 *
 * "A blank never replaces a known number" is what stops a source that drops out
 * mid-evening from emptying a card, and it is right - within one draw.
 *
 * It must not survive a DRAW CHANGE. When the payload is for a newer draw its
 * blanks mean "not drawn yet", and holding the old numbers in those slots is
 * exactly what put yesterday's result under today's date - reported 14 Oct 2026
 * for Sabah 88, which read 14-10-2026 across numbers drawn on 13-10.
 *
 * So: same draw (or nothing to compare) -> keep what is already known; a newer
 * draw -> take the payload as it stands, blanks and all, and let its date move
 * the card on.
 */
function mergeCardPayload(base: Record<string, string>, vals: Record<string, string>): Record<string, string> {
  const drawChanged = drawHasMoved(base, vals);
  const merged: Record<string, string> = drawChanged ? { ...vals } : { ...base };
  for (const [k, v] of Object.entries(vals)) {
    if (v === undefined || v === null) continue;
    const cur = merged[k];
    if (!drawChanged && /^----+$/.test(String(v)) && cur && !/^----+$/.test(cur)) continue;
    merged[k] = v;
  }
  return resetInheritedDrawFields(base, merged);
}

/**
 * A draw can be published number by number. As long as ANY number is out we
 * show that draw (with "----" for the rest) instead of falling back to the
 * previous day - this is what the live-result apps do.
 */
const hasAnyNumber = (set: PrizeSet | null | undefined): boolean =>
  !!set && [...set.prize, ...set.special, ...set.cons].some((v) => !isDash(v));

function textLines(html: string): string[] {
  return html.replace(/<script[\s\S]*?<\/script>/gi, "").replace(/<[^>]+>/g, "\n").replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").split("\n").map((l) => l.trim());
}

/**
 * Perdana 4D from the operator's own page.
 *
 * The page carries one block per draw, each introduced by a marker such as
 * 2026092115004D. The values live in classes and attributes -
 * 4dFirst / 4dSecond / 4dThird and fourDPosition="SpecialA".."ConsolationW" -
 * not in the printed label order. Reading the labels instead (what this used
 * to do) found nothing, so the live Perdana numbers never reached the app and
 * its page showed only an old stored card.
 */
function parsePerdana(html: string, iso: string): Record<string, PrizeSet> {
  const out: Record<string, PrizeSet> = {};
  // Shape 1: the raw page. Values sit in 4dFirst / 4dSecond / 4dThird and
  // fourDPosition="SpecialA".."ConsolationW" attributes.
  if (/4dFirst/.test(html)) {
    for (const block of html.split(/(?=\d{12}4D|\d{8}4D)/).slice(1)) {
      const time = (block.match(/>(\d{1,2}:\d{2})</) || [])[1];
      if (!time) continue;
      const val = (re: RegExp): string => { const m = re.exec(block); return m && m[1] ? m[1] : "----"; };
      const cell = (cls: string) => val(new RegExp('class="[^"]*' + cls + '"[^>]*>\\s*(?:\\([A-Z]\\)\\s*)?(----|\\d{4})'));
      // The operator prints which special each prize came from: "(E) 9530".
      const cellLetter = (cls: string) => {
        const m = new RegExp('class="[^"]*' + cls + '"[^>]*>\\s*\\(([A-Z])\\)').exec(block);
        return m ? m[1] : "";
      };
      const byPos = (letters: string) =>
        [...letters].map((L) => val(new RegExp('fourDPosition="[^"]*' + L + '"[^>]*>\\s*(?:\\([A-Z]\\)\\s*)?(----|\\d{4})')));
      const set: PrizeSet = {
        prize: [cell("4dFirst"), cell("4dSecond"), cell("4dThird")],
        special: byPos("ABCDEFGHIJKLM"),
        cons: byPos("NOPQRSTUVW"),
        from: [cellLetter("4dFirst"), cellLetter("4dSecond"), cellLetter("4dThird")],
        date: weekdayOf(iso),
      };
      if (hasAnyNumber(set) && !out[time]) out[time] = set;
    }
    return out;
  }
  // Shape 2: the same page as plain text, which is how it arrives when it has
  // to be read through a text reader because the host cannot open it directly.
  const lines = html.split(/\r?\n/).map((l) => l.trim());
  const marks: number[] = [];
  lines.forEach((l, i) => { if (/^\d{8}4D$/.test(l) || /^\d{12}4D$/.test(l)) marks.push(i); });
  const VALUE = /^(?:\([A-Z]\)\s*)?(----|\d{4})$/;
  for (let m = 0; m < marks.length; m++) {
    const start = marks[m];
    const end = m + 1 < marks.length ? marks[m + 1] : lines.length;
    const block = lines.slice(start, end);
    const dm = /^(\d{4})(\d{2})(\d{2})/.exec(block[0] || "");
    const drawIso = dm ? dm[1] + "-" + dm[2] + "-" + dm[3] : iso;
    const time = block.slice(1, 8).find((l) => /^\d{1,2}:\d{2}$/.test(l));
    if (!time) continue;
    const at = (re: RegExp) => block.findIndex((l) => re.test(l));
    const pIdx = at(/^3rd Prize$/i);
    const sIdx = at(/^Special$/i);
    const cIdx = at(/^Consolation$/i);
    const grab = (from: number, to: number, max: number): string[] => {
      const vals: string[] = [];
      for (let i = from; i < to && vals.length < max; i++) {
        const mm = VALUE.exec(block[i]);
        if (mm) vals.push(mm[1]);
      }
      return vals;
    };
    // The operator prints which special each prize came from, on its own line
    // ("(E)") or joined to the number ("(E) 9530").
    const prize: string[] = [];
    const from: string[] = [];
    if (pIdx >= 0 && sIdx > pIdx) {
      for (let i = pIdx + 1; i < sIdx && prize.length < 3; i++) {
        const l = block[i];
        if (!l) continue;
        const cmb = /^\(([A-Z])\)\s*(----|\d{4})$/.exec(l);
        if (cmb) { from.push(cmb[1]); prize.push(cmb[2]); continue; }
        if (/^----$/.test(l)) { from.push(""); prize.push(l); continue; }
        const letterOnly = /^\(([A-Z])\)$/.exec(l);
        if (letterOnly && i + 1 < sIdx && /^(----|\d{4})$/.test(block[i + 1])) {
          from.push(letterOnly[1]);
          prize.push(block[i + 1]);
          i++;
        }
      }
    }
    while (prize.length < 3) { prize.push("----"); from.push(""); }
    while (from.length < 3) from.push("");
    const special = sIdx >= 0 ? grab(sIdx + 1, cIdx > sIdx ? cIdx : block.length, 13) : [];
    while (special.length < 13) special.push("----");
    const cons = cIdx >= 0 ? grab(cIdx + 1, block.length, 10) : [];
    while (cons.length < 10) cons.push("----");
    const set: PrizeSet = { prize, special, cons, from, date: weekdayOf(drawIso) };
    if (hasAnyNumber(set) && !out[time]) out[time] = set;
  }
  return out;
}

/** "20-09-2026 (Sun)" -> "2026-09-20". */
function isoFromDateLabel(s: string): string | null {
  const m = /(\d{2})-(\d{2})-(\d{4})/.exec(s || "");
  return m ? m[3] + "-" + m[2] + "-" + m[1] : null;
}

/**
 * Perdana 4D from the shared live feed.
 *
 * The operator's own page cannot be reached from the server (it times out) and
 * refuses cross-origin reads from the phone, so that source is unusable. This
 * feed is the one every other game already uses and it carries Perdana under
 * its P entry.
 *
 * It holds ONE draw with no time on it, and the card always carries the feed's
 * own date, never a date borrowed from somewhere else.
 *
 * Which session it belongs to is worked out from the clock: before 7:30PM the
 * newest draw the feed can be carrying is that day's 3:30PM one, after 7:30PM it
 * is the 7:30PM one. Filing every value under 7:30PM - which was right while the
 * 3:30PM draw was suspended - put today's 3:30PM result on the 7:30PM card and
 * pre-announced tonight's 7:30PM reminder (12 Oct 2026).
 */
function perdanaFromFeed(feed: unknown): Record<string, PrizeSet | null> {
  const my = new Date(Date.now() + 8 * 60 * 60 * 1000);
  const mins = my.getUTCHours() * 60 + my.getUTCMinutes();
  const slot = mins >= 19 * 60 + 30 ? "19:30" : "15:30";
  const out: Record<string, PrizeSet | null> = { [slot]: null };
  const p = (feed as { P?: Record<string, unknown> } | null)?.P;
  if (!p) return out;
  const val = (v: unknown): string => {
    const s = v == null ? "" : String(v);
    return !s || s === "-" ? "----" : s;
  };
  const prize = [val(p.P1), val(p.P2), val(p.P3)];
  if (!prize.some((v) => !isDash(v))) return out;
  const special = Array.from({ length: 13 }, (_, i) => val(p["S" + (i + 1)]));
  const cons = Array.from({ length: 10 }, (_, i) => val(p["C" + (i + 1)]));
  const dd = typeof p.DD === "string" ? p.DD : "";
  const iso = isoFromDateLabel(dd);
  out[slot] = { prize, special, cons, date: iso ? weekdayOf(iso) : dd };
  return out;
}
const LETTERS = ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K", "L", "M"];
const CONS = ["N", "O", "P", "Q", "R", "S", "T", "U", "V", "W"];

/**
 * Perdana Mega Jackpot - the pool, its position letter and the units that won.
 *
 * The Perdana 4D results page carries no jackpot field at all (checked
 * 13 Oct 2026): the only place those figures exist is the operator's jackpot
 * page, which perdana4d.com links straight to. That page reports ONE current
 * set rather than a figure per draw, which is what the card shows on both of
 * its draw times. Throttled and cached - the page barely moves and the
 * snapshot rebuilds constantly.
 */
const PERDANA_JP_URL = "https://pda8888.com/en/jackpot";
let perdanaJpAt = 0;
let perdanaJpCache: Record<string, string> = {};
async function perdanaJackpotValues(): Promise<Record<string, string>> {
  if (Date.now() - perdanaJpAt < 10 * 60 * 1000) return perdanaJpCache;
  perdanaJpAt = Date.now();
  const html = await get(PERDANA_JP_URL, false, 6000, 1);
  if (!html) return perdanaJpCache;
  const flat = html
    .replace(/<script[\s\S]*?<\/script>/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ");
  const out: Record<string, string> = {};
  const pool = /USD\s?([\d,]+\.\d{2})/.exec(flat);
  if (pool) out.jp4_pool = "USD " + pool[1];
  // "A : 2620 @ USD 0.00 / 0" - position A, its number, and the units that won.
  const draw = /A\s*:\s*\d{4}\s*@\s*USD\s[\d.]+\s*\/\s*(\d+)/.exec(flat);
  if (draw) {
    out.jp4_letter = "A";
    out.jp4_units = draw[1];
  }
  if (Object.keys(out).length) perdanaJpCache = out;
  return perdanaJpCache;
}

function hariSet(j: any, iso: string): PrizeSet | null {
  if (!j || !j.prize1) return null;
  // The feed tells us the real draw date - trust it over our assumption.
  const realIso = typeof j.drawDate === "string" && j.drawDate.length >= 10 ? j.drawDate.slice(0, 10) : iso;
  return {
    prize: [j.prize1, j.prize2, j.prize3].map(String),
    special: LETTERS.map((L) => String(j["prize" + L] ?? "----")),
    cons: CONS.map((L) => String(j["prize" + L] ?? "----")),
    date: weekdayOf(realIso),
    drawNo: j.id != null && j.id !== 0 ? String(j.id) : undefined,
    // The operator prints which special column each prize came from
    // (prize1From="D"), and the cell that became a prize is left blank on the
    // board - so this is the only way to know the letter. Without it the whole
    // app showed a bare "9330" where the official board shows "D 9330"
    // (reported repeatedly, 7 Oct 2026).
    from: [j.prize1From, j.prize2From, j.prize3From].map((v) => String(v ?? "").trim()),
  };
}

function hariSix(j: any) {
  if (!j || !j.prize6D) return null;
  const subs: Record<string, string> = {};
  for (const k of ["2A", "2B", "3A", "3B", "4A", "4B", "5A", "5B"]) subs["six_" + k.toLowerCase()] = String(j["prize6D_" + k] ?? "----");
  return { main: String(j.prize6D), subs };
}

async function hariFor(time: string, iso: string, noPad: string): Promise<HariEntry> {
  const j = await get(`https://api.hari4d.com/DrawResultL/GetDrawResult?date=${noPad}T${time}:00`, true);
  const set = hariSet(j, iso);
  // Accept a draw that is still being revealed, not just a finished one.
  if (!hasAnyNumber(set)) return null;
  const jpRaw = await get(`https://api.hari4d.com/Jackpot/GetJackpot?date=${noPad}T${time}:00`, true);
  let jp: Record<string, string> | null = null;
  if (jpRaw && jpRaw.jackpotAmount != null) {
    jp = { jp_pool: "USD " + Number(jpRaw.jackpotAmount).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) };
    const nums: string[] = [];
    if (jpRaw.number) nums.push(String(jpRaw.number));
    if (jpRaw.number2) nums.push(String(jpRaw.number2));
    if (nums.length) jp.jp_no = nums.join(" or ");
  }
  return { set, six: hariSix(j), jp };
}

const sixParts = (main: string): Record<string, string> => ({
  six_2a: main.slice(0, 5), six_2b: main.slice(1),
  six_3a: main.slice(0, 4), six_3b: main.slice(2),
  six_4a: main.slice(0, 3), six_4b: main.slice(3),
  six_5a: main.slice(0, 2), six_5b: main.slice(4),
});

/**
 * Grand Dragon's 4D board from the operator's own page - the same page the 6D
 * already comes from.
 *
 * The operator prints one letter per drawn number: A..M are the thirteen Special
 * boxes and N..W the ten Consolation boxes, which is exactly the card's own
 * layout, so the board maps onto it by position. A box reads "----" where that
 * number was drawn as a 1st/2nd/3rd prize - the deliberate hole the card
 * reproduces - and the board prints its own draw date, so the values cannot be
 * paired with the wrong day.
 *
 * The 4D card used to be fed by the mirrors while only the 6D came from here
 * (see MIRROR_ONLY below); this is what lets it read the operator too. Verified
 * against the live board 16 Oct 2026: 30 of 30 cells, holes included.
 */
function gd4Of(html: string): { iso: string; values: Record<string, string> } | null {
  // The board's cells come out as "A| |7554", so every separator is collapsed
  // before matching - "4D 1st Prize ( D ) 2890".
  const txt = clean(html).replace(/[|\s]+/g, " ");
  /*
   * "4D" heads the block rather than each row, so the rows are matched on
   * "Nth Prize (letter) number" - the operator's own shape, which cannot pick up
   * a 6D row because those carry no letter.
   */
  const row = (n: string) => {
    const m = new RegExp(n + "\\s*Prize\\s*\\(\\s*([A-M])\\s*\\)\\s*(\\d{4})").exec(txt);
    return m ? { letter: m[1], value: m[2] } : null;
  };
  const first = row("1st"), second = row("2nd"), third = row("3rd");
  if (!first || !second || !third) return null;
  /*
   * The operator prints the prize as "1st Prize (D) 2890": the letter is the
   * booth the number came from. It is kept beside the number so the card can
   * show "D 2890", and so the letter survives even when that booth is blank on
   * the board.
   */
  const values: Record<string, string> = {
    first_prize: first.value, second_prize: second.value, third_prize: third.value,
    __prizeLetter1: first.letter, __prizeLetter2: second.letter, __prizeLetter3: third.letter,
  };
  const segment = (from: string, to: string) => {
    const m = new RegExp(from + "([\\s\\S]*?)" + to).exec(txt);
    return m ? m[1] : "";
  };
  const fill = (text: string, letters: string, prefix: string): boolean => {
    const got = new Map<string, string>();
    // A character class, not the run of letters: ([A-M]) matches one letter.
    for (const m of text.matchAll(new RegExp("([" + letters + "])\\s+(----|\\d{4})", "g"))) got.set(m[1], m[2]);
    let complete = true;
    letters.split("").forEach((ch, i) => {
      const v = got.get(ch);
      if (v === undefined) complete = false;
      else values[prefix + "-" + (i + 1)] = v;
    });
    return complete;
  };
  if (!fill(segment("Special\\s*Prize", "Consolation\\s*Prize"), "ABCDEFGHIJKLM", "special")) return null;
  if (!fill(segment("Consolation\\s*Prize", "\\b6D\\b"), "NOPQRSTUVW", "consolation")) return null;
  const d = /Date\s*:\s*(\d{2})\/(\d{2})\/(\d{4})/.exec(txt);
  if (!d) return null;
  return { iso: d[3] + "-" + d[2] + "-" + d[1], values };
}

/** One gdlotto dated page -> the 4D board, the 6D / 6+1D values, plus a key identifying the draw. */
function gdPartsOf(html: string): { four: { iso: string; values: Record<string, string> } | null; six: SixEntry; jp: Record<string, string>; key: string } {
  const txt = clean(html);
  const jp: Record<string, string> = {};
  const m6 = /6D\s*1st\s*Prize\s+([0-9](?:\s*[0-9]){5})/.exec(txt);
  const main = m6 ? m6[1].replace(/\s+/g, "") : "";
  const six: SixEntry = main ? { main, subs: sixParts(main) } : null;
  const pool7 = /class="7d_JPool">([^<]+)</.exec(html);
  if (pool7) jp.jp7_pool = pool7[1].trim();
  const digits: string[] = [];
  for (let i = 0; i < 7; i++) {
    const mm = new RegExp('class="L7_' + i + '">([^<]+)</span>').exec(html);
    if (mm) digits.push(mm[1].trim());
  }
  if (digits.length === 7) { const g7 = digits.join(""); if (/^\d{7}$/.test(g7)) jp.jp7_grand = g7.slice(0, 6) + " + " + g7[6]; }
  return { four: gd4Of(html), six, jp, key: [main, jp.jp7_pool || "", digits.join("")].join("|") };
}

function gdUrl(iso: string): string {
  const [y, m, d] = iso.split("-");
  return "https://gdlotto.com/results/ajax/_result.aspx?past=1&v=1&d=" + m + "/" + d + "/" + y;
}

/**
 * Grand Dragon 6D (+ 6+1D jackpot) from the official results feed.
 *
 * gdlotto answers today's dated URL with the previous draw until today's is
 * published. Those numbers must never be paired with the live draw date the 4D
 * feed puts on the card, so while today's page still matches yesterday's the
 * cards are left blank instead of showing the previous draw.
 */
async function gdSixToday(iso: string): Promise<{ four: Record<string, string> | null; six: SixEntry; jp: Record<string, string> | null }> {
  try {
    const [y, m, d] = iso.split("-").map(Number);
    const prevDay = new Date(Date.UTC(y, m - 1, d));
    prevDay.setUTCDate(prevDay.getUTCDate() - 1);
    const prevIso = prevDay.toISOString().slice(0, 10);
    // gdlotto is frequently unreachable from our host and used to take the full
// 12s timeout plus a retry - about 24 seconds. Because this fetch sits in the
// pre-warmed snapshot build, that single source was making every page render
// wait, which is what slowed the whole app down. 4s and no retry: whatever it
// does not answer is picked up by the other Grand Dragon sources and the
// client's own (also bounded) fetch.
    const [html, prevHtml] = await Promise.all([get(gdUrl(iso), false, 4000, 0), get(gdUrl(prevIso), false, 4000, 0)]);
    if (!html) return { four: null, six: null, jp: null };
    const today = gdPartsOf(html);
    const previous = prevHtml ? gdPartsOf(prevHtml) : null;
    // gdlotto answers today's URL with the previous draw until today's is
    // published. When both pages match, the numbers the card shows are
    // yesterday's, so they must carry yesterday's date - otherwise a live date
    // sits above an older number, which is the mismatch this used to have.
    const sameDraw = !!previous && today.key === previous.key;
    const draw = sameDraw && previous ? previous : today;
    const six = draw.six ? { ...draw.six, date: weekdayOf(sameDraw ? prevIso : iso) } : null;
    /*
     * The 4D board prints its own date, so it needs no guessing: whatever draw
     * the numbers belong to, that is the date that travels with them.
     */
    const four = draw.four ? { ...draw.four.values, date: weekdayOf(draw.four.iso) } : null;
    // The jackpot figures carry no date of their own, and the site keeps showing
    // the previous draw's pool and grand prize until the new jackpot is settled,
    // so they only count as this draw's when they actually changed.
    const sameJp = !!previous && (today.jp.jp7_pool || "") === (previous.jp.jp7_pool || "")
      && (today.jp.jp7_grand || "") === (previous.jp.jp7_grand || "");
    /*
     * When both pages still match, the whole card IS the previous draw (it
     * carries that draw's own date), so its jackpot belongs with it - blanking
     * it there is what left 6+1D JP Pool and 6+1D Grand Prize stuck on "----"
     * for every finished draw whenever today's page repeated yesterday's
     * (reported 6 and 7 Oct 2026). The jackpot is only held back while a NEW
     * draw is already showing (pages differ) but its jackpot has not settled.
     */
    const jp = (!sameDraw && sameJp) ? null : (Object.keys(draw.jp).length ? draw.jp : null);
    return { four, six, jp };
  } catch { return { four: null, six: null, jp: null }; }
}

/**
 * Grand Dragon's own result API - the one the DGLotto app reads.
 *
 * Found in the app (com.gdlt.gdlotto 2.1.2) on 17 Oct 2026: it calls
 * /api/result/{yyyy}/{mm}/{dd} and gets one object per draw. It carries the
 * whole 4D board by letter (A-M specials, N-W consolations), which letter each
 * of the three prizes came from, the 6D number and the 6+1D jackpot.
 *
 * It is the cleanest source this game has: plain JSON, no Cloudflare, and it
 * answers for a draw that is still being revealed - the fields fill in one at
 * a time - which is what lets the card go up DURING the draw, not after it.
 * It answers "null" until the operator has anything for that day.
 */
async function gdApiResult(iso: string): Promise<Record<string, unknown> | null> {
  const [y, m, d] = iso.split("-");
  const path = `/api/result/${Number(y)}/${Number(m)}/${Number(d)}`;
  // The operator serves the same JSON from two names. The .com one is the one
  // the app uses; .net answered on 19 Oct 2026 while .com was refusing, so both
  // are tried - but they share one quota per IP, so this is not a way around it.
  for (const host of ["result.gdlotto.net", "result.gdlotto.com"]) {
    const j = await get("https://" + host + path, true, 4000, 0);
    if (j && typeof j === "object" && !Array.isArray(j)) return j as Record<string, unknown>;
  }
  return null;
}

/** The API's 4D board, shaped for the card - holes where the prizes came from. */
function gdApiBoard(j: Record<string, unknown>): Record<string, string> | null {
  const iso = String(j.DrawDate ?? "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const val = (k: string) => {
    const v = String(j[k] ?? "").trim();
    return /^\d{4}$/.test(v) ? v : "";
  };
  const letters = ["DrawNumber1", "DrawNumber2", "DrawNumber3"].map((k) => String(j[k] ?? "").trim().toUpperCase());
  const out: Record<string, string> = { date: weekdayOf(iso) };
  if (j.DrawCode) out.draw_no = String(j.DrawCode);
  // The operator prints the three prize letters as holes on the 4D board.
  const cell = (L: string) => (letters.includes(L) ? "----" : val("DrawNumber" + L) || "----");
  [..."ABCDEFGHIJKLM"].forEach((L, i) => { out["special-" + (i + 1)] = cell(L); });
  [..."NOPQRSTUVW"].forEach((L, i) => { out["consolation-" + (i + 1)] = cell(L); });
  ["first_prize", "second_prize", "third_prize"].forEach((id, i) => {
    out[id] = letters[i] ? val("DrawNumber" + letters[i]) || "----" : "----";
    // The booth the prize came from, kept so the card can print "D 2890".
    if (/^[A-W]$/.test(letters[i] || "")) out["__prizeLetter" + (i + 1)] = letters[i];
  });
  // A date with no number on it is not a board.
  const any = Object.keys(out).some((k) => /^\d{4}$/.test(out[k]));
  return any ? out : null;
}

/** The API's 6D number and 6+1D jackpot, in the shape the cards already use. */
function gdApiSix(j: Record<string, unknown>): { six: SixEntry; jp: Record<string, string> | null } {
  const iso = String(j.DrawDate ?? "").slice(0, 10);
  const main = String(j.DrawNumber6D ?? "").trim();
  const six: SixEntry = /^\d{6}$/.test(main) ? { main, subs: sixParts(main), date: weekdayOf(iso) } : null;
  const jp: Record<string, string> = {};
  const sameDay = String(j.Jackpot61DDate ?? "").slice(0, 10) === iso;
  const digits = String(j.DrawNumber7D ?? "").trim();
  const pool = Number(String(j.Jackpot61DPool ?? "").replace(/[^0-9.]/g, ""));
  if (sameDay && Number.isFinite(pool) && pool > 0) {
    jp.jp7_pool = "USD" + pool.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  if (sameDay && /^\d{7}$/.test(digits)) jp.jp7_grand = digits.slice(0, 6) + " + " + digits.slice(6);
  /*
   * The letter and the winning-unit count, when the operator includes them.
   * They are shown beside the pool on the card, and nothing used to fill them
   * at all - the boxes were markup the app never wrote.
   */
  const letter = String(j.Jackpot61DLetter ?? j.JackpotLetter ?? "").trim().toUpperCase();
  if (sameDay && /^[A-M]$/.test(letter)) jp.jp_letter = letter;
  const units = String(j.Jackpot61DUnits ?? j.JackpotUnits ?? "").trim();
  if (sameDay && /^\d+$/.test(units)) jp.jp_units = units;
  return { six, jp: Object.keys(jp).length ? jp : null };
}

/**
 * Sports Toto from the operator's own app API.
 *
 * Found in the Sports Toto app (com.stmlottery.sportstoto 1.2.43) on 17 Oct
 * 2026. The website answers 403 to every machine we have; this endpoint
 * answers a plain POST with an empty body, no key:
 *
 *   POST https://api.sportstoto.com.my/api/v1/app/GetResults   {}
 *
 * and returns the last seven draws of every game - 4D with its ten specials
 * and ten consolations, 5D, 6D, and Star/Power/Supreme Toto with their
 * jackpots. That is the whole of table-6 and table-7, so neither card needs
 * the mirror any more.
 */
async function totoResults(): Promise<Record<string, any> | null> {
  try {
    const res = await fetch("https://api.sportstoto.com.my/api/v1/app/GetResults", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json", "User-Agent": UA },
      body: "{}",
      cache: "no-store",
      signal: AbortSignal.timeout(1800),
    });
    if (!res.ok) return null;
    const j = await res.json();
    return j && typeof j === "object" ? (j as Record<string, any>) : null;
  } catch {
    return null;
  }
}

/** The newest draw in one of GetResults' per-game arrays. */
function totoNewest(list: any): any {
  if (!Array.isArray(list) || !list.length) return null;
  return [...list].sort((a, b) => String(b?.DrawDate ?? "").localeCompare(String(a?.DrawDate ?? "")))[0];
}

const totoNum = (v: unknown) => String(v ?? "").trim();

/** table-6 (4D) and table-7 (5D, 6D, Star/Power/Supreme) from the operator. */
function totoCards(j: Record<string, any> | null): { four?: Record<string, string>; fiveSix?: Record<string, string> } {
  if (!j) return {};
  const rm = (v: unknown) => {
    const n = Number(v);
    return Number.isFinite(n) && n > 0
      ? "RM " + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
      : "----";
  };
  const d4 = totoNewest(j["4dResult"]);
  const iso4 = String(d4?.DrawDate ?? "").slice(0, 10);
  let four: Record<string, string> | undefined;
  if (d4 && /^\d{4}-\d{2}-\d{2}$/.test(iso4)) {
    const v: Record<string, string> = { date: weekdayOf(iso4) };
    if (d4.DrawNo) v.draw_no = totoNum(d4.DrawNo);
    v.first_prize = totoNum(d4["1stPrizeNo"]) || "----";
    v.second_prize = totoNum(d4["2ndPrizeNo"]) || "----";
    v.third_prize = totoNum(d4["3rdPrizeNo"]) || "----";
    /*
     * The board is thirteen boxes: ten specials, plus the three whose numbers
     * were promoted to 1st/2nd/3rd at the end of the draw - the card shows those
     * three as holes, exactly as the operator's board leaves them. The API does
     * not say which three boxes they were, so the holes sit at the end of the
     * grid; the three numbers themselves are in the prize rows above. Slots 14
     * and 15 are not part of the board and stay empty.
     */
    for (let i = 1; i <= 10; i++) v["special-" + i] = totoNum(d4["SpecialNo" + i]) || "----";
    for (let i = 11; i <= 13; i++) v["special-" + i] = "----";
    v["special-14"] = "";
    v["special-15"] = "";
    for (let i = 1; i <= 10; i++) v["consolation-" + i] = totoNum(d4["ConsolationNo" + i]) || "----";
    v.first_jackpot_prize = rm(d4.Jackpot1);
    v.first_jackpot_status = "";
    v.second_jackpot_prize = rm(d4.Jackpot2);
    v.second_jackpot_status = "";
    const zodiac = String(d4.Zodiac || "").trim().toLowerCase();
    if (zodiac) v.zodiac = zodiac;
    four = v;
  }

  const d5 = totoNewest(j["5dResult"]);
  const d6 = totoNewest(j["6dResult"]);
  const six: Record<string, string> = {};
  const iso5 = String((d5 || d6)?.DrawDate ?? "").slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso5)) six.date = weekdayOf(iso5);
  if (d5) {
    const a = totoNum(d5["1stPrizeNo"]);
    const b = totoNum(d5["2ndPrizeNo"]);
    const c = totoNum(d5["3rdPrizeNo"]);
    if (/^\d{5}$/.test(a) && /^\d{5}$/.test(b) && /^\d{5}$/.test(c)) {
      six.d5_number_1 = a; six.d5_number_2 = b; six.d5_number_3 = c;
      // 4th / 5th / 6th are the 1st prize's last four, three and two digits.
      six.d5_number_4 = a.slice(-4); six.d5_number_5 = a.slice(-3); six.d5_number_6 = a.slice(-2);
    }
  }
  if (d6) {
    const m = totoNum(d6["1stPrizeNo"]);
    if (/^\d{6}$/.test(m)) {
      six.d6_number_1 = m;
      for (const n of [2, 3, 4, 5]) {
        six["d6_first_number_" + n] = m.slice(0, 7 - n) + "*".repeat(n - 1);
        six["d6_second_number_" + n] = "*".repeat(n - 1) + m.slice(n - 1);
      }
    }
  }
  const lotto = (o: any, prefix: string, bonus: boolean) => {
    if (!o) return;
    const nums = [1, 2, 3, 4, 5, 6].map((i) => totoNum(o["DrawnNo" + i]));
    if (nums.some((v) => !/^\d{1,2}$/.test(v))) return;
    nums.forEach((v, i) => { six[prefix + "_number_" + (i + 1)] = v; });
    if (bonus) { six[prefix + "_number_7"] = "+"; six[prefix + "_number_8"] = totoNum(o.BonusNo) || "----"; }
  };
  const n650 = totoNewest(j["650dResult"]);
  const n655 = totoNewest(j["655dResult"]);
  const n658 = totoNewest(j["658dResult"]);
  lotto(n650, "star_toto", true);
  lotto(n655, "power_toto", false);
  lotto(n658, "supreme_toto", false);
  if (n650) { six.star_toto_first_jackpot_prize = rm(n650.Jackpot1); six.star_toto_second_jackpot_prize = rm(n650.Jackpot2); }
  if (n655) six.power_toto_first_jackpot_prize = rm(n655.Jackpot);
  if (n658) six.supreme_toto_first_jackpot_prize = rm(n658.Jackpot);
  return { four, fiveSix: Object.keys(six).length ? six : undefined };
}

/** The mirror carries the current draw's zodiac before the official archive updates. */
function totoMirrorZodiac(feed: unknown): Record<string, string> | null {
  if (!feed) return null;
  try {
    const toto = (typeof feed === "string" ? JSON.parse(feed) : feed)?.T;
    const date = String(toto?.DD || "");
    const image = /zodiac\/([a-z]+)\.png/i.exec(String(toto?.ZODIAC || ""))?.[1]?.toLowerCase();
    return date && image ? { date, zodiac: image } : null;
  } catch {
    return null;
  }
}

/**
 * Sports Toto's official live draw board.
 *
 * GetResults is the after-draw archive: it only moves to the new draw around
 * 20:45-21:20, while the draw itself starts at 19:15. The operator publishes
 * the numbers as they are drawn on totolive.sportstoto.com.my. That host
 * refuses our server (Akamai 403), so the page is read through Jina's public
 * text renderer. This is the operator's own board, not a mirror; the archive
 * still wins when it arrives.
 */
function parseTotoLive(text: string): {
  four?: Record<string, string>;
  fiveSix?: Record<string, string>;
} | null {
  if (!text || !/TOTO 4D\b/i.test(text)) return null;
  const dm = /Draw Date\s*:\s*(\d{1,2})\/(\d{1,2})\/(\d{4})/i.exec(text);
  if (!dm) return null;
  const iso = dm[3] + "-" + dm[2].padStart(2, "0") + "-" + dm[1].padStart(2, "0");
  const four: Record<string, string> = { date: weekdayOf(iso) };
  const no = /Draw No\s*:\s*([0-9/]+)/i.exec(text);
  if (no) four.draw_no = no[1];
  const start = text.search(/TOTO 4D\b/i);
  const end = text.indexOf("TOTO 4D JACKPOT", start);
  const block = start >= 0 ? text.slice(start, end > start ? end : undefined) : text;
  // The top row is empty until the three prizes are picked at the end; then
  // it prints e.g. "G 5110 E 5751 L 7296".
  const topStart = block.search(/Third Prize/i);
  const topEnd = block.search(/Special Prize/i);
  const topText = topStart >= 0 && topEnd > topStart ? block.slice(topStart + "Third Prize".length, topEnd) : "";
  const topPairs = [...topText.matchAll(/\b([A-M])\s*(\d{4})\b/gi)].map((m) => ({
    letter: m[1].toUpperCase(),
    number: m[2],
  }));
  const topNums = [...topText.matchAll(/\b(\d{4})\b/g)].map((m) => m[1]);
  // A-M are the thirteen special boxes. A letter the operator has not drawn
  // yet (or has moved into the top three) is blank on its board and here.
  const spStart = block.search(/Special Prize/i);
  const spEnd = block.search(/Consolation Prize/i);
  const spText = spStart >= 0 && spEnd > spStart ? block.slice(spStart + "Special Prize".length, spEnd) : "";
  const letters = "ABCDEFGHIJKLM";
  const special: Record<string, string> = {};
  for (const m of spText.matchAll(/\b([A-M])\s*(\d{4})\b/gi)) special[m[1].toUpperCase()] = m[2];
  for (let i = 0; i < 13; i++) four["special-" + (i + 1)] = special[letters[i]] || "----";
  four["special-14"] = "";
  four["special-15"] = "";
  const conStart = block.search(/Consolation Prize/i);
  const conText = conStart >= 0 ? block.slice(conStart + "Consolation Prize".length) : "";
  const cons = [...conText.matchAll(/\b(\d{4})\b/g)].map((m) => m[1]).slice(0, 10);
  for (let i = 0; i < 10; i++) four["consolation-" + (i + 1)] = cons[i] || "----";
  const top = topPairs.length >= 3 ? topPairs.map((pair) => pair.number) : topNums.length >= 3 ? topNums : [];
  four.first_prize = top[0] || "----";
  four.second_prize = top[1] || "----";
  four.third_prize = top[2] || "----";
  if (topPairs.length >= 3) {
    topPairs.slice(0, 3).forEach((pair, index) => {
      const cell = "ABCDEFGHIJKLM".indexOf(pair.letter);
      if (cell >= 0) four["__prizeSpecial" + (index + 1)] = String(cell + 1);
    });
  }
  const zodiac = /TOTO 4D ZODIAC\s+(RAT|OX|TIGER|RABBIT|DRAGON|SNAKE|HORSE|GOAT|SHEEP|MONKEY|ROOSTER|CHICKEN|DOG|BOAR|PIG)\b/i.exec(text)?.[1];
  if (zodiac) four.zodiac = zodiac.toLowerCase();

  const fiveSix: Record<string, string> = {};
  const fiveStart = text.search(/TOTO 5D\b/i);
  const sixStart = text.search(/TOTO 6D\b/i);
  if (fiveStart >= 0) {
    const fiveText = text.slice(fiveStart, sixStart > fiveStart ? sixStart : undefined);
    for (const m of fiveText.matchAll(/\b(1st|2nd|3rd|4th|5th|6th)\s+Prize\s+(\d+)\b/gi)) {
      const n = ["1st", "2nd", "3rd", "4th", "5th", "6th"].indexOf(m[1].toLowerCase()) + 1;
      if (n && !fiveSix["d5_number_" + n]) fiveSix["d5_number_" + n] = m[2];
    }
  }
  if (sixStart >= 0) {
    const afterSix = text.slice(sixStart);
    const stop = afterSix.search(/\nx\s*\n/i);
    const sixText = stop >= 0 ? afterSix.slice(0, stop) : afterSix;
    const ord = ["", "1st", "2nd", "3rd", "4th", "5th"];
    for (let n = 1; n <= 5; n++) {
      if (n === 1) {
        const m = new RegExp("\\b" + ord[n] + "\\s+Prize\\s+(\\d{6})\\b", "i").exec(sixText);
        if (m) fiveSix.d6_number_1 = m[1];
      } else {
        const m = new RegExp("\\b" + ord[n] + "\\s+Prize\\s+(\\d+)\\s+or\\s+(\\d+)\\b", "i").exec(sixText);
        if (m) {
          fiveSix["d6_first_number_" + n] = m[1];
          fiveSix["d6_second_number_" + n] = m[2];
        }
      }
    }
  }
  const hasFiveSix = Object.keys(fiveSix).some((k) => k.startsWith("d5_") || k.startsWith("d6_"));
  if (hasFiveSix) {
    fiveSix.date = weekdayOf(iso);
    if (no) fiveSix.draw_no = no[1];
  }
  // A board with only the date is not a draw yet.
  const hasNumber = Object.entries(four).some(([k, v]) =>
    (k.startsWith("special-") || k.startsWith("consolation-") || /prize$/.test(k)) && /^\d{4}$/.test(v));
  if (!hasNumber && !hasFiveSix) return null;
  return { ...(hasNumber ? { four } : {}), ...(hasFiveSix ? { fiveSix } : {}) };
}

let totoLiveCache: {
  at: number;
  four?: Record<string, string>;
  fiveSix?: Record<string, string>;
} | null = null;
let totoLiveBusy = false;

function totoLiveWindow(): boolean {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Singapore",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date());
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value || 0);
  const mins = get("hour") * 60 + get("minute");
  return mins >= 18 * 60 + 55 && mins <= 21 * 60 + 30;
}

/** Read the live board in the background; never hold a snapshot build for it. */
async function refreshTotoLive(): Promise<void> {
  if (totoLiveBusy || !totoLiveWindow()) return;
  if (totoLiveCache && Date.now() - totoLiveCache.at < 1_500) return;
  totoLiveBusy = true;
  try {
    const res = await fetch("https://r.jina.ai/https://totolive.sportstoto.com.my/stoto/?ts=" + Date.now(), {
      headers: { "User-Agent": UA, Accept: "text/plain", "X-No-Cache": "true" },
      cache: "no-store",
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) return;
    const live = parseTotoLive(await res.text());
    if (live) {
      const prev = totoLiveCache;
      totoLiveCache = {
        at: Date.now(),
        four: live.four || (prev?.four && (!live.fiveSix?.date || prev.four.date === live.fiveSix.date) ? prev.four : undefined),
        fiveSix: live.fiveSix || (prev?.fiveSix && (!live.four?.date || prev.fiveSix.date === live.four.date) ? prev.fiveSix : undefined),
      };
    }
  } catch { /* the archive still updates later */ }
  finally { totoLiveBusy = false; }
}

/** Let the response go first, but keep the serverless function alive for the fetch. */
async function scheduleTotoLive(): Promise<void> {
  if (process.env.NEXT_PHASE === "phase-production-build") {
    await refreshTotoLive();
    return;
  }
  // The site is self-hosted on a long-running Next process. A detached promise
  // is sufficient and avoids attaching request-scoped `after()` state to pages
  // that are still statically rendered.
  void refreshTotoLive();
}

/** Read one official 9lotto value by its DOM id (n1, n2, n3, nA...). */
function nineCell(html: string, id: string): string {
  const m = new RegExp('id="' + id + '"[^>]*>\\s*(----|\\d{4})\\s*<', "i").exec(html);
  return m ? m[1] : "----";
}

/** Parse one dated official 9lotto page. Never relabel another date's draw. */
function ninePage(html: string, iso: string): { four: Record<string, string> | null; six: SixEntry; jp: Record<string, string> | null; six61: { number: string; prize: string } | null } | null {
  const pageDate = /id="inputDate"[^>]*placeholder="(\d{4}-\d{2}-\d{2})"/i.exec(html);
  if (pageDate && pageDate[1] !== iso) return null;
  const drawNoM = /class="result-date-label"[^>]*>\s*DRAW NO:\s*<\/span>\s*<span>([^<]+)<\/span>/i.exec(html);
  const prize = [nineCell(html, "n1"), nineCell(html, "n2"), nineCell(html, "n3")];
  const special = [..."ABCDEFGHIJKLM"].map((letter) => nineCell(html, "n" + letter));
  const cons = [..."NOPQRSTUVW"].map((letter) => nineCell(html, "n" + letter));
  const hasAny = [...prize, ...special, ...cons].some((v) => /^\d{4}$/.test(v));
  if (!hasAny) return null;

  const four: Record<string, string> = {
    date: weekdayOf(iso),
    first_prize: prize[0],
    second_prize: prize[1],
    third_prize: prize[2],
  };
  const prizeLetters = [...html.matchAll(/id="n1a"[^>]*>\s*([A-W])\s*</gi)]
    .map((m) => m[1].toUpperCase())
    .slice(0, 3);
  prizeLetters.forEach((letter, i) => {
    four["__prizeLetter" + (i + 1)] = letter;
  });
  if (drawNoM && drawNoM[1].trim()) four.draw_no = drawNoM[1].trim();
  for (let i = 1; i <= 15; i++) four["special-" + i] = special[i - 1] || "----";
  for (let i = 1; i <= 10; i++) four["consolation-" + i] = cons[i - 1] || "----";

  let six: SixEntry = null;
  if (prize.every((v) => /^\d{4}$/.test(v))) {
    const main = prize[0][0] + prize[1][0] + prize[2][0] + prize[0][3] + prize[1][3] + prize[2][3];
    if (/^\d{6}$/.test(main)) six = { main, subs: sixParts(main) };
  }

  const jp: Record<string, string> = {};
  for (const pm of html.matchAll(/class="result-sjp-lg"[^>]*>\s*([^<]*?)\s*<\/span>/gi)) {
    const pool = pm[1].replace(/\s+/g, " ").trim();
    if (pool) { jp.n9_sj_pool = pool; break; }
  }
  const rows = html.match(/<tr class="result-numbersjp">[\s\S]*?<\/tr>/g) || [];
  for (const block of rows.slice(0, 20)) {
    const lbl = /class="char1">([^<]+)</.exec(block);
    const vals = [...block.matchAll(/class="result-sjp-prize"[^>]*>([^<]+)</g)].map((x) => x[1].trim());
    if (lbl && vals.length >= 3) jp["n9_sj_" + lbl[1].trim().replace(/\s*prize$/i, "").trim().toLowerCase()] = vals.join(" + ");
  }
  /*
   * Nine Lotto 6+1D: the seven bonus digits (r701..r707) and the flat prize
   * printed beside them. They sit in their own block on the same official page.
   */
  const bonus = ["1", "2", "3", "4", "5", "6", "7"]
    .map((n) => {
      const m = new RegExp('id="r70' + n + '"[^>]*>\\s*([^<]*?)\\s*<').exec(html);
      return m ? m[1].trim() : "";
    })
    .join("");
  const bonusPrize = /class="result-price-lg"[^>]*>\s*([^<]*USD[^<]*?)\s*</.exec(html);
  const six61 = /^\d{7}$/.test(bonus)
    ? { number: bonus, prize: bonusPrize ? bonusPrize[1].replace(/\s+/g, " ").trim() : "" }
    : null;

  return { four, six, jp: Object.keys(jp).length ? jp : null, six61 };
}

/** Nine Lotto 4D + 6D (+ Super Jackpot). If today's dated page is still
 *  yesterday's draw, use yesterday's dated page so specials and main prizes
 *  always come from the same official draw. */
async function nineOfficialToday(iso: string): Promise<{ four: Record<string, string> | null; six: SixEntry; jp: Record<string, string> | null; six61: { number: string; prize: string } | null }> {
  const [y, m, d] = iso.split("-").map(Number);
  const prev = new Date(Date.UTC(y, m - 1, d));
  prev.setUTCDate(prev.getUTCDate() - 1);
  const yIso = prev.toISOString().slice(0, 10);
  const [todayHtml, yesterdayHtml] = await Promise.all([
    get("https://9lotto.com/result/" + y + "-" + m + "-" + d),
    (() => { const [py, pm, pd] = yIso.split("-").map(Number); return get("https://9lotto.com/result/" + py + "-" + pm + "-" + pd); })(),
  ]);
  return (todayHtml && ninePage(todayHtml, iso)) || (yesterdayHtml && ninePage(yesterdayHtml, yIso)) || { four: null, six: null, jp: null, six61: null };
}/** Fast Live4D.sg Singapore feed. This publishes the current draw before the
 *  official archive and the general live feed update. */
function parseLive4dSg(json: any, iso: string): Record<string, string> | null {
  const result = json && json.result;
  if (!result || result.comp !== "SG4D" || !Array.isArray(result.n)) return null;
  const dm = /^(\d{4})(\d{2})(\d{2})$/.exec(String(result.date || ""));
  const dateIso = dm ? `${dm[1]}-${dm[2]}-${dm[3]}` : iso;
  const nums: Record<string, string> = {};
  for (const item of result.n) {
    const v = String(item && item.i != null ? item.i : "").trim();
    if (!/^\d{4}$/.test(v)) continue;
    const p = String(item.p || "");
    const z = String(item.z || "").toUpperCase();
    if (/^[123]$/.test(p)) nums[p] = v;
    else if (/^S\d+$/.test(z)) nums["S" + Number(z.slice(1))] = v;
    else if (/^C\d+$/.test(z)) nums["C" + Number(z.slice(1))] = v;
  }
  const flag = String(result.flag || "").trim();
  const first = nums["1"] || (/^\d{4}$/.test(flag) ? flag : "");
  if (!first && !Object.values(nums).some((v) => /^\d{4}$/.test(v))) return null;
  const vals: Record<string, string> = {
    date: weekdayOf(dateIso),
    /*
     * After the draw live4d.sg clears its n[] list, but leaves the 1st prize
     * in flag (today: flag "1927", n []). Without this the feed looked empty
     * and the card stayed on yesterday until the official archive published.
     */
    first_prize: first || "----",
    second_prize: nums["2"] || "----",
    third_prize: nums["3"] || "----",
  };
  for (let i = 1; i <= 15; i++) vals["special-" + i] = nums["S" + i] || "----";
  for (let i = 1; i <= 10; i++) vals["consolation-" + i] = nums["C" + i] || "----";
  const clean = sgBoardSanitized(vals) as Record<string, string> | null;
  return clean && sgBoardHasAnyNumber(clean) ? clean : null;
}

let sgLiveFastCache: { at: number; board: Record<string, string> } | null = null;
let sgLiveFastBusy = false;

function sgLiveWindow(): boolean {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Singapore",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date());
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value || 0);
  const mins = get("hour") * 60 + get("minute");
  return mins >= 17 * 60 + 45 && mins <= 21 * 60;
}

async function fetchSgLive(iso: string): Promise<Record<string, string> | null> {
  const urls = ["http://cloud.live4d.sg/api/sg4d/jlive", "http://alpha2.live4d.sg/api/sg4d/jlive"];
  const requests = urls.map(async (url) => {
    const res = await fetch(url + "?ts=" + Date.now(), {
      headers: { "User-Agent": UA, Accept: "application/json" },
      cache: "no-store",
      // A fresh request to this feed regularly spends about two seconds at the
      // edge/origin. The old 1.2s cap discarded those valid responses, leaving
      // the headline cache frozen on an earlier number for the rest of the draw.
      signal: AbortSignal.timeout(5_000),
    });
    if (!res.ok) throw new Error("SG live " + res.status);
    const board = parseLive4dSg(await res.json(), iso);
    if (!board) throw new Error("SG live empty");
    return board;
  });
  try {
    return await Promise.any(requests);
  } catch {
    return null;
  }
}

async function refreshSgLive(iso: string): Promise<Record<string, string> | null> {
  if (sgLiveFastBusy) return sgLiveFastCache?.board || null;
  if (!sgLiveWindow()) return sgLiveFastCache?.board || null;
  if (sgLiveFastCache && Date.now() - sgLiveFastCache.at < 900) return sgLiveFastCache.board;
  sgLiveFastBusy = true;
  try {
    const board = await fetchSgLive(iso);
    if (board) {
      // live4d.sg cycles between partial payloads. A later payload can contain
      // only the current first prize while n[] is empty; replacing the cache
      // with it erased a 2nd/3rd prize that was already published.
      const cached = sgLiveFastCache;
      const merged = cached && cached.board.date === board.date ? sgMerge(cached.board, board) : board;
      if (checkGrid("table-11", merged, iso) === null) {
        sgLiveFastCache = { at: Date.now(), board: merged };
      }
    }
    return sgLiveFastCache?.board || null;
  } finally {
    sgLiveFastBusy = false;
  }
}

async function live4dSgToday(iso: string): Promise<Record<string, string> | null> {
  // Use the operator's real jLive feed. The cawidget "jlive_hide" widget is a
  // secondary stream - its own payload says "special": "not primary" - and the
  // numbers it carries are not the draw - they disagreed with the official
  // Singapore Pools result and with the operator's own feeds.
  return refreshSgLive(iso);
}

/** The two operator feeds that can reveal a top prize while the draw is live. */
export function getHeadlineLive(): { at: number; cards: Record<string, Record<string, string>> } {
  const cards: Record<string, Record<string, string>> = {};
  if (totoLiveCache?.four) cards["table-6"] = totoLiveCache.four;
  const sgHeadline = sgHeadlineCard(sgLiveFastCache?.board);
  if (sgHeadline) cards["table-11"] = sgHeadline;
  if (totoLiveCache?.fiveSix) cards["table-7"] = totoLiveCache.fiveSix;
  return {
    at: Math.max(totoLiveCache?.at || 0, sgLiveFastCache?.at || 0),
    cards,
  };
}

/** Refresh the tiny live boards without waiting for the full 11-game snapshot. */
export async function refreshHeadlineLive(): Promise<void> {
  const today = myDate(0);
  await Promise.all([
    refreshTotoLive(),
    refreshSgLive(today.iso),
  ]).catch(() => {});
}

/** Build a fresh snapshot (parallel upstream fetches). */
/** Whatever the operator's live stream has published for Singapore so far.
 *  The stream clears itself after the draw, so the capture is what keeps the
 *  live result on screen until Singapore Pools publishes the official one. */
function capturedSg(): Record<string, string> | null {
  const c = (sgLiveCapture as unknown as {
    games?: { singapore?: { date?: string; prize?: Record<string, string>; starter?: Record<string, string>; cons?: Record<string, string> } };
  }).games?.singapore;
  if (!c || !c.date) return null;
  const vals: Record<string, string> = {
    date: c.date,
    first_prize: c.prize?.["1"] || "----",
    second_prize: c.prize?.["2"] || "----",
    third_prize: c.prize?.["3"] || "----",
  };
  for (let i = 1; i <= 15; i++) vals["special-" + i] = c.starter?.[String(i)] || "----";
  for (let i = 1; i <= 10; i++) vals["consolation-" + i] = c.cons?.[String(i)] || "----";
  return sgBoardSanitized(vals) as Record<string, string> | null;
}

/**
 * Magnum 4D straight from the operator's own live feed.
 *
 * magnum4d.my/live-draw is the small JSON the operator's own page polls to
 * update its numbers: about 1.2 KB and 1.4 seconds, measured 3 Oct 2026. The
 * mirror we used before has to notice the draw and republish it, and that
 * republish step is what left Magnum 15-20 seconds behind other 4D apps.
 *
 * Shape: S01-S13 are the thirteen special numbers and C01-C10 the consolations.
 * T1/T2/T3 name the LETTERS the 1st/2nd/3rd prizes were drawn from, so S03 with
 * T1="C" is the 1st prize. Those three positions are shown blank on the card,
 * exactly as the operator's own board does it.
 */
async function magnumLiveToday(iso: string): Promise<Record<string, string> | null> {
  try {
    const res = await fetch("https://www.magnum4d.my/live-draw", {
      headers: { "User-Agent": UA, Accept: "application/json,text/plain,*/*", Referer: "https://www.magnum4d.my/" },
      cache: "no-store",
      signal: AbortSignal.timeout(1800),
    });
    if (!res.ok) return null;
    const root = await res.json();
    const data = root?.Data;
    const r = data?.Results;
    if (!r) return null;
    const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(r.DrawDate || "").trim());
    if (!m) return null;
    const drawIso = `${m[3]}-${m[2]}-${m[1]}`;
    if (drawIso !== iso) return null;   // never let an older draw onto today's card

    const val = (v: unknown): string => {
      const s = v == null ? "" : String(v).trim();
      return /^\d{4}$/.test(s) ? s : "----";
    };
    const S = Array.from({ length: 13 }, (_, i) => val(r["S" + String(i + 1).padStart(2, "0")]));
    const C = Array.from({ length: 10 }, (_, i) => val(r["C" + String(i + 1).padStart(2, "0")]));
    const LETTERS = "ABCDEFGHIJKLM";
    const pick = (v: unknown) => {
      /*
       * A blank letter must mean "not drawn yet", and it did not.
       *
       * T1/T2/T3 stay blank for the whole draw - the three top prizes are only
       * named at the very end - and "ABCDEFGHIJKLM".indexOf("") is 0, not -1,
       * because an empty string matches at position 0. So every blank letter
       * was read as "A", and S01 was stamped into the 1st, 2nd AND 3rd prize
       * rows for the last twenty minutes of every draw (reported repeatedly:
       * "the same number three times on 1st, 2nd and 3rd"). Only a real A-M
       * may index the grid.
       */
      const letter = String(v ?? "").trim().toUpperCase();
      const i = /^[A-M]$/.test(letter) ? LETTERS.indexOf(letter) : -1;
      return { num: i >= 0 ? S[i] : "----", idx: i };
    };
    const p1 = pick(r.T1), p2 = pick(r.T2), p3 = pick(r.T3);
    const moved = new Set([p1.idx, p2.idx, p3.idx].filter((i) => i >= 0));

    /*
     * The two amounts the operator prints on its own Jackpot Gold card come
     * from the same file. The mirror carries its own figure, which trails the
     * operator's - that is the amount the operator's site disagreed with
     * (reported 10 Oct 2026). They travel under gold_jp* so the card-1 merge
     * skips them; the caller puts them on table-2.
     */
    // The operator's own page reads the top-level JackpotAmount; the same
    // endpoint also nests it under Data depending on the edge it answers from,
    // so both shapes are accepted.
    const goldJp = (root?.JackpotAmount?.EstimatedJackpotAmount
      || data?.JackpotAmount?.EstimatedJackpotAmount || {}) as Record<string, unknown>;
    const money = (v: unknown): string => {
      const n = Number(String(v ?? "").replace(/[^0-9.]/g, ""));
      return Number.isFinite(n) && n > 0
        ? "RM " + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
        : "";
    };
    const out: Record<string, string> = {
      date: weekdayOf(drawIso),
      draw_no: String(r.DrawID || "").trim() || "----",
      first_prize: p1.num, second_prize: p2.num, third_prize: p3.num,
      __prizeSpecial1: p1.idx >= 0 ? String(p1.idx + 1) : "",
      __prizeSpecial2: p2.idx >= 0 ? String(p2.idx + 1) : "",
      __prizeSpecial3: p3.idx >= 0 ? String(p3.idx + 1) : "",
      /*
       * Jackpot Gold, worked out the way Magnum's own page works it out.
       *
       * Their bindGold() builds the six group digits from the last two digits of
       * the 1st, 2nd and 3rd prizes, and the golden number from the first two
       * digits of the 1st prize with the leading digit clamped to 0 or 1.
       * Checked against their own page on 15 Oct 2026: 3872 / 3175 / 1274 gives
       * 727574+08. The prize figures are the operator's own actual amounts.
       */
      gold_group: /^\d{4}$/.test(p1.num) && /^\d{4}$/.test(p2.num) && /^\d{4}$/.test(p3.num)
        ? p1.num.slice(2) + p2.num.slice(2) + p3.num.slice(2)
        : "",
      gold_digits: /^\d{4}$/.test(p1.num) ? (Number(p1.num[0]) > 4 ? "1" : "0") + p1.num[1] : "",
      gold_jp1: money(goldJp.ActGoldJackpot1 || goldJp.GoldJackpot1),
      gold_jp2: money(goldJp.ActGoldJackpot2 || goldJp.GoldJackpot2),
    };
    S.forEach((v, i) => { out["special-" + (i + 1)] = moved.has(i) ? "----" : v; });
    C.forEach((v, i) => { out["consolation-" + (i + 1)] = v; });
    /*
     * Magnum Life rides in the same file as the 4D draw.
     *
     * The Life card was filled from the mirror for no better reason than that
     * nobody looked in this payload. It carries LifeNum1-8 and the two bonus
     * numbers, and on 14 Oct 2026 they matched the mirror's card exactly. They
     * travel under life_* so the card-1 merge skips them; the caller puts them
     * on table-3.
     */
    const two = (v: unknown): string => {
      const s = v == null ? "" : String(v).replace(/[^0-9]/g, "");
      return s ? s.padStart(2, "0").slice(-2) : "----";
    };
    for (let i = 1; i <= 8; i++) out["life_number_" + i] = two(r["LifeNum" + i]);
    out.life_bonus_1 = two(r.LifeBonusNum1);
    out.life_bonus_2 = two(r.LifeBonusNum2);
    out.life_date = weekdayOf(drawIso);
    out.life_draw_no = String(r.DrawID || "").trim() || "----";
    // Nothing worth showing yet - leave the mirror's copy in place.
    if (p1.num === "----" && S.every((v) => /^----+$/.test(v))) return null;
    return out;
  } catch { return null; }
}

/**
 * Sabah 88 straight from the operator's own site.
 *
 * sabah88.net ships the whole draw as structured data in the page, under
 * window.SABAH88_INITIAL - no scraping of a laid-out board:
 *   n1/n2/n3  the 1st/2nd/3rd prizes
 *   s1..s13   the thirteen special numbers
 *   c1..c10   the ten consolation numbers
 * That is 103KB and ~1.2s from the operator, against a mirror that has to
 * notice the draw and republish it first.
 */
async function sabah88Today(): Promise<Record<string, string> | null> {
  try {
    const html = await get("https://www.sabah88.net/", false, 4000, 0);
    if (!html) return null;
    const m = /window\.SABAH88_INITIAL\s*=\s*([\s\S]*?);?\s*<\/script>/.exec(html);
    if (!m) return null;
    /*
     * The operator now appends a second statement to that script -
     * "...;"stale":false};window.SABAH88_DATE=null" - and JSON.parse threw on
     * the trailing text, so this whole feed was being discarded and Sabah 88
     * fell back to the mirror (found 7 Oct 2026, which is why its numbers were
     * the slowest of the eleven). Take the object and stop at the next
     * statement.
     */
    const body = m[1];
    const cut = body.indexOf(";window.");
    const json = cut >= 0 ? body.slice(0, cut) : body.replace(/;\s*$/, "");
    const feed = JSON.parse(json) as {
      draw?: Record<string, unknown>;
      lotto?: Record<string, unknown>;
      lotto5?: Record<string, unknown>[];
      lotto6?: Record<string, unknown>[];
    };
    const draw = feed.draw;
    if (!draw) return null;
    const val = (v: unknown): string => {
      const s = v == null ? "" : String(v).trim();
      return /^\d{4}$/.test(s) ? s : "----";
    };
    /** A number the operator prints, padded to its own width. */
    const num = (v: unknown, width: number): string => {
      const s = v == null ? "" : String(v).trim();
      return new RegExp("^\\d{1," + width + "}$").test(s) ? s.padStart(width, "0") : "----";
    };
    const out: Record<string, string> = {
      // The card is only fed this board when it is the draw the card shows.
      date: weekdayOf(String(draw.dd || "")),
      first_prize: val(draw.n1), second_prize: val(draw.n2), third_prize: val(draw.n3),
    };
    for (let i = 1; i <= 13; i++) out["special-" + i] = val(draw["s" + i]);
    for (let i = 1; i <= 10; i++) out["consolation-" + i] = val(draw["c" + i]);
    /*
     * The 4D Jackpot amounts sit in the same feed (draw.jp1 / draw.jp2), and
     * the card shows them under the consolation grid the way Magnum does.
     */
    const jp1 = moneyOf(draw.jp1);
    if (jp1) out.jackpot1_prize = jp1;
    const jp2 = moneyOf(draw.jp2);
    if (jp2) out.jackpot2_prize = jp2;
    /*
     * The same feed carries the operator's other boards - Sabah 3D, Lotto 6/45,
     * Lotto 5 and Lotto 6 - which the card shows underneath.
     */
    // These ids are the ones the card's 3D board already carries.
    const D3_IDS = ["first_d3_prize", "second_d3_prize", "third_d3_prize"];
    for (let i = 1; i <= 3; i++) out[D3_IDS[i - 1]] = num(draw["n1" + i], 3);
    const lotto = feed.lotto || {};
    /*
     * The card prints six numbers, a red "+" and then the bonus, so the feed's
     * seventh value belongs in the cell after the plus - writing it into the
     * plus itself left a number where the sign goes and printed last week's
     * bonus in the last cell (reported 11 Oct 2026).
     */
    for (let i = 1; i <= 6; i++) out["lotto_number_" + i] = num(lotto["n" + i], 2);
    out.lotto_number_8 = num(lotto.n7, 2);
    const lj1 = moneyOf(lotto.jp1);
    if (lj1) out.lotto_first_jackpot_prize = lj1;
    const lj2 = moneyOf(lotto.jp2);
    if (lj2) out.lotto_second_jackpot_prize = lj2;
    for (const [key, board, rows, width] of [["5", feed.lotto5, 8, 4], ["6", feed.lotto6, 5, 5]] as [string, Record<string, unknown>[] | undefined, number, number][]) {
      (board || []).slice(0, rows).forEach((g, i) => {
        out["sabahlotto" + key + "_num_" + (i + 1)] = num(g.number, width);
        out["sabahlotto" + key + "_bonus_" + (i + 1)] = num(g.bonus, 2);
        const jp = moneyOf(g.jackpot);
        if (jp) out["sabahlotto" + key + "_jp_" + (i + 1)] = jp;
      });
    }
    // Nothing published yet - leave the mirror's copy alone.
    if (Object.values(out).every((v) => v === "----")) return null;
    return out;
  } catch { return null; }
}

/**
 * Special Cash Sweep straight from the operator.
 *
 * cashsweep.com.my/live.json is the ~350 byte file its own results page fetches,
 * so it updates the moment the operator publishes. Key map, verified against
 * the 03-10-2026 draw:
 *   1 / 2 / 3     the 1st/2nd/3rd prizes
 *   9 .. 18       the ten special numbers
 *   19 .. 28      the ten consolation numbers
 * Values arrive without their leading zeros (375, 644, 148), so they are
 * padded back to four digits rather than shown short.
 */
async function cashSweepToday(): Promise<Record<string, string> | null> {
  try {
    const res = await fetch("https://www.cashsweep.com.my/live.json", {
      headers: { "User-Agent": UA, Accept: "application/json,text/plain,*/*", Referer: "https://www.cashsweep.com.my/results" },
      cache: "no-store",
      signal: AbortSignal.timeout(1800),
    });
    if (!res.ok) return null;
    const j = (await res.json()) as { d?: string; n?: Record<string, number | string>; j1v?: unknown; j2v?: unknown };
    const fileIso = String(j.d || "").slice(0, 10);
    // The draw the file carries; the card decides whether it is the one shown.
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fileIso)) return null;
    const n = j.n || {};
    const pad = (v: unknown): string => {
      const s = v == null ? "" : String(v).replace(/[^0-9]/g, "");
      return s ? s.padStart(4, "0").slice(-4) : "----";
    };
    const out: Record<string, string> = {
      date: weekdayOf(fileIso),
      first_prize: pad(n["1"]), second_prize: pad(n["2"]), third_prize: pad(n["3"]),
    };
    for (let i = 1; i <= 10; i++) out["special-" + i] = pad(n[String(8 + i)]);
    for (let i = 1; i <= 10; i++) out["consolation-" + i] = pad(n[String(18 + i)]);
    // Keys 4, 5 and 6 carry the operator's 3D prizes (3 digits, not 4).
    const d3 = (v: unknown): string => {
      const s = v == null ? "" : String(v).replace(/[^0-9]/g, "");
      return s ? s.padStart(3, "0").slice(-3) : "----";
    };
    out.first_d3_prize = d3(n["4"]);
    out.second_d3_prize = d3(n["5"]);
    out.third_d3_prize = d3(n["6"]);
    // The same file carries the jackpot amounts (j1v / j2v).
    const jp1 = moneyOf(j.j1v);
    if (jp1) out.jackpot1_prize = jp1;
    const jp2 = moneyOf(j.j2v);
    if (jp2) out.jackpot2_prize = jp2;
    // Nothing published yet - leave the mirror's copy alone.
    if (out.first_prize === "----") return null;
    return out;
  } catch { return null; }
}

/**
 * Sandakan (STC 4D) from the operator's own live-draw page.
 *
 * The page prints TEN consolation numbers in order, and a special board that is
 * NUMBERED 1..13. Three of those thirteen boxes are printed as "----" because
 * those specials were drawn as the 1st/2nd/3rd prize - 07-10-2026 blanks boxes
 * 3, 8 and 10; 10-10-2026 blanks 4, 5 and 8. The box number IS the position, so
 * each value is written to its own box and the blanks are kept.
 */
async function stc4dToday(): Promise<Record<string, string> | null> {
  try {
    /*
     * Both pages are asked for at once. This used to be two round trips in a
     * row - the live board, then the home page for the jackpot pools - and
     * every rebuild waited for both of them one after the other.
     */
    const [html, home] = await Promise.all([
      get("https://stc4d.com/live-draw", false, 4000, 0),
      get("https://stc4d.com/", false, 4000, 0),
    ]);
    if (!html) return null;
    const four = (v: string): string => (/^\d{3,4}$/.test(v) ? v.padStart(4, "0") : "----");
    const fm = /id="ld-first"[^>]*>\s*(\d{3,4})\s*</.exec(html);
    const first = fm ? four(fm[1]) : "----";
    /*
     * Reading only the digits (what this used to do) packed the ten surviving
     * numbers into boxes 1..10, so a number the operator prints in box 11 came
     * out in box 8 and everything after the first blank sat in the wrong place
     * - the card and the operator's board disagreed on where every number was
     * (reported 11 Oct 2026). The leading "N." on each box is the position.
     */
    const boxes = new Map<number, string>();
    for (const m of html.matchAll(/min-w-\[20px\][^>]*>\s*(\d{1,2})\.<\/span>\s*<span[^>]*>\s*([^<\s]+)\s*</g)) {
      const box = Number(m[1]);
      if (box >= 1 && box <= 13) boxes.set(box, four(m[2]));
    }
    const consIdx = html.indexOf('id="ld-consolation"');
    const cons = (consIdx >= 0 ? [...html.slice(consIdx).matchAll(/tracking-\[2px\][^>]*>\s*(\d{3,4})\s*</g)] : []).map((m) => four(m[1]));
    if (first === "----" || boxes.size < 13 || cons.length < 10) return null;
    /* The board carries the draw it belongs to, so an older one can be refused. */
    const dm = /id="ld-draw-date"[^>]*>\s*(\d{2})\/(\d{2})\/(\d{4})/.exec(html);
    const dn = /id="ld-draw-no"[^>]*>\s*([^<\s]+)/.exec(html);
    const out: Record<string, string> = {
      first_prize: first,
      date: dm ? weekdayOf(`${dm[3]}-${dm[2]}-${dm[1]}`) : "----",
      draw_no: dn ? dn[1].trim() : "----",
    };
    const second = /id="ld-second"[^>]*>\s*(\d{3,4})\s*</.exec(html);
    const third = /id="ld-third"[^>]*>\s*(\d{3,4})\s*</.exec(html);
    if (second) out.second_prize = four(second[1]);
    if (third) out.third_prize = four(third[1]);
    for (const [box, v] of boxes) out["special-" + box] = v;
    for (let i = 0; i < 10; i++) out["consolation-" + (i + 1)] = cons[i];
    /*
     * The operator's jackpot pools sit on its home page, not on the live draw
     * page: "4D Jackpot 1" carries the amount in .reference-jackpot-value, and
     * "Jackpot 2 Pool" in the <strong> beside it.
     */
    if (home) {
      const j1 = /class="reference-jackpot-value"[^>]*>([^<]+)</.exec(home);
      const j2 = /Jackpot 2 Pool[\s\S]{0,240}?<strong>([^<]+)</.exec(home);
      const m1 = moneyOf(j1 ? j1[1] : "");
      if (m1) out.jackpot1_prize = m1;
      const m2 = moneyOf(j2 ? j2[1] : "");
      if (m2) out.jackpot2_prize = m2;
    }
    return out;
  } catch { return null; }
}

/**
 * Da Ma Cai, both draws, from the operator's own file.
 *
 * livedraw.damacai.com.my fetches this JSON from Azure Blob storage, so it is
 * the same data their live-draw page shows. One file covers BOTH cards:
 *   p1/p2/p3 + starterList + consolidateList            -> Da Ma Cai 1+3D
 *   p13p3d/p23p3d/p33p3d + starterList3p3d + ...3p3d    -> Da Ma Cai 3+3D
 * The read token in the URL is valid until 2028; if they ever rotate it this
 * simply returns null and the mirror's copy stays on the card.
 */
const DAMACAI_JSON =
  "https://prddmcremt1.blob.core.windows.net/drawresult/DrawResult.json" +
  "?st=2018-05-24T09%3A54%3A31Z&se=2028-05-25T09%3A54%3A00Z&sp=rl&sv=2017-07-29&sr=b" +
  "&sig=inT8KHVV3QpYI7e7X0ZQ%2BNX%2BlboBg%2Fs%2FX9GTfUhfRGo%3D";

async function damacaiToday(iso: string): Promise<{ four: Record<string, string>; three: Record<string, string> } | null> {
  try {
    const res = await fetch(DAMACAI_JSON, {
      headers: { "User-Agent": UA, Accept: "application/json,text/plain,*/*" },
      cache: "no-store",
      signal: AbortSignal.timeout(1800),
    });
    if (!res.ok) return null;
    const j = (await res.json()) as Record<string, unknown>;
    const m = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(String(j.drawDate || "").trim());
    if (!m) return null;
    if (`${m[3]}-${m[2]}-${m[1]}` !== iso) return null;   // never an older draw
    const pad = (v: unknown, n: number): string => {
      const s = v == null ? "" : String(v).replace(/[^0-9]/g, "");
      return s ? s.padStart(n, "0").slice(-n) : "----";
    };
    const rows = (a: unknown, n: number): string[] =>
      Array.isArray(a) ? a.slice(0, 10).map((v) => pad(v, n)) : [];
    const head = { date: weekdayOf(iso), draw_no: String(j.drawNo || "").trim() || "----" };
    const four: Record<string, string> = {
      ...head,
      first_prize: pad(j.p1, 4), second_prize: pad(j.p2, 4), third_prize: pad(j.p3, 4),
    };
    rows(j.starterList, 4).forEach((v, i) => { four["special-" + (i + 1)] = v; });
    rows(j.consolidateList, 4).forEach((v, i) => { four["consolation-" + (i + 1)] = v; });
    const three: Record<string, string> = {
      ...head,
      first_prize: pad(j.p13p3d, 6), second_prize: pad(j.p23p3d, 6), third_prize: pad(j.p33p3d, 6),
    };
    rows(j.starterList3p3d, 6).forEach((v, i) => { three["special-" + (i + 1)] = v; });
    rows(j.consolidateList3p3d, 6).forEach((v, i) => { three["consolation-" + (i + 1)] = v; });
    if (four.first_prize === "----" && three.first_prize === "----") return null;
    return { four, three };
  } catch { return null; }
}

/**
 * How a typed-in board maps onto a card, in the order the owner types it.
 *
 * Sports Toto 4D and Grand Dragon 4D are the two cards no machine of ours can
 * read (bot protection, measured 15 Oct 2026). Both are typed as they appear on
 * the operator's page: the three prizes, then the special numbers, then the
 * consolations. Cells the operator leaves as holes - the three spare special
 * boxes of a thirteen-box grid whose numbers went to the 1st, 2nd and 3rd
 * prizes - simply stay empty, which is what the operator's own board shows.
 */
const MANUAL_FIELDS: Record<string, string[]> = {
  "table-6": [
    "first_prize", "second_prize", "third_prize",
    ...Array.from({ length: 10 }, (_, i) => "special-" + (i + 1)),
    ...Array.from({ length: 10 }, (_, i) => "consolation-" + (i + 1)),
  ],
  "table-13": [
    "first_prize", "second_prize", "third_prize",
    ...Array.from({ length: 13 }, (_, i) => "special-" + (i + 1)),
    ...Array.from({ length: 10 }, (_, i) => "consolation-" + (i + 1)),
    "jp4_pool", "jp4_letter", "jp4_units",
  ],
  /*
   * Grand Dragon's 6D card carries more than the six digits: the 6+1D pool,
   * its grand prize, the jackpot letter and the winning units. All four are
   * typed by hand when the operator's API is refusing us, which is the only
   * way that card can be complete on a blocked evening.
   */
  "table-14": ["six_main", "jp7_pool", "jp7_grand"],
  // Perdana's 4D Jackpot card: the pool, the letter it was drawn under, and
  // how many units won.
  "table-16": ["jp4_pool", "jp4_letter", "jp4_units"],
};

/**
 * The same cards, addressed the way the owner thinks about them: "I=1912".
 *
 * Grand Dragon draws its specials first and puts each one into its own lettered
 * box, so a position-by-position paste shifts everything the moment one box is
 * empty. Typing the box instead touches exactly that box and leaves the rest of
 * the board alone (asked for 15 Oct 2026).
 */
const GD_SPECIAL_LETTERS = "ABCDEFGHIJKLM";
const GD_CONSOLATION_LETTERS = "NOPQRSTUVW";
const MANUAL_KEYS: Record<string, Record<string, string>> = {
  "table-6": {
    "1ST": "first_prize", "2ND": "second_prize", "3RD": "third_prize",
    ...Object.fromEntries(Array.from({ length: 10 }, (_, i) => ["S" + (i + 1), "special-" + (i + 1)])),
    ...Object.fromEntries(Array.from({ length: 10 }, (_, i) => ["C" + (i + 1), "consolation-" + (i + 1)])),
  },
  "table-13": {
    ...Object.fromEntries([...GD_SPECIAL_LETTERS].map((L, i) => [L, "special-" + (i + 1)])),
    ...Object.fromEntries([...GD_CONSOLATION_LETTERS].map((L, i) => [L, "consolation-" + (i + 1)])),
    "1ST": "first_prize", "2ND": "second_prize", "3RD": "third_prize",
    "JPPOOL": "jp4_pool", "JPLETTER": "jp4_letter", "JPUNITS": "jp4_units",
  },
  "table-14": {
    "6D": "six_main",
    "JPPOOL": "jp7_pool", "JPGRAND": "jp7_grand",
  },
  "table-16": { "POOL4": "jp4_pool", "LETTER4": "jp4_letter", "UNITS4": "jp4_units" },
};

/**
 * What a fresh draw clears on each card.
 *
 * When the owner moves a card to a new date, the previous draw's board must not
 * stay behind it: everything the card can hold is blanked first and only the
 * boxes that were typed are written back (asked for 15 Oct 2026).
 */
const MANUAL_CLEAR: Record<string, string[]> = {
  "table-6": MANUAL_FIELDS["table-6"],
  "table-7": [
    ...Array.from({ length: 6 }, (_, i) => "d5_number_" + (i + 1)),
    "d6_number_1",
    ...Array.from({ length: 4 }, (_, i) => ["d6_first_number_" + (i + 2), "d6_second_number_" + (i + 2)]).flat(),
    ...Array.from({ length: 8 }, (_, i) => "star_toto_number_" + (i + 1)),
    ...Array.from({ length: 6 }, (_, i) => "power_toto_number_" + (i + 1)),
    ...Array.from({ length: 6 }, (_, i) => "supreme_toto_number_" + (i + 1)),
  ],
  "table-13": Object.values(MANUAL_KEYS["table-13"]),
  "table-14": [
    "six_main", "six_5a", "six_5b", "six_4a", "six_4b", "six_3a", "six_3b", "six_2a", "six_2b",
    "jp7_pool", "jp7_grand", "jp_letter", "jp_units",
  ],
};

/**
 * The newest Singapore 4D board any server instance has seen.
 *
 * Vercel runs several instances and each keeps its own snapshot. live4d.sg
 * opens today's draw, publishes a few numbers and then clears the list until
 * the official archive catches up. One instance caught those numbers and held
 * today; another never saw them and held yesterday. Phones polling alternated
 * between the two, so the card lost its top prizes and jumped back a draw
 * (reported 17 Oct 2026).
 *
 * Firestore is already the shared store for the admin settings. The newest
 * board is written there once any prize group is in, and every instance
 * reads it while building - so one instance can no longer take the card back.
 */
const SG_GUARD_DOC = "state/sg4d";
const SG_GUARD_MS = 10_000;
let sgGuard: { at: number; board: Record<string, string> | null } | null = null;

const TOTO_GUARD_DOC = "state/toto4d";
const TOTO_GUARD_MS = 10_000;
type TotoGuard = { four: Record<string, string> | null };
let totoGuard: { at: number; board: TotoGuard | null } | null = null;

function sgDay(v?: Record<string, string> | string): number {
  const s = typeof v === "string" ? v : v?.date;
  const m = /(\d{2})-(\d{2})-(\d{4})/.exec(s || "");
  return m ? Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1])) : 0;
}
function sgDash(v?: string): boolean {
  return !v || /^----+$/.test(String(v).trim());
}
function sgHasAnyLive(b?: Record<string, string> | null): boolean {
  return sgBoardHasAnyNumber(b);
}
/** Same draw: keep every number already known, add the newly published ones. */
function sgMerge(base: Record<string, string>, next: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = { ...base };
  for (const [k, v] of Object.entries(next)) {
    if (v === undefined || v === null || v === "") continue;
    if (sgDash(v) && out[k] && !sgDash(out[k])) continue;
    out[k] = String(v);
  }
  return out;
}
function sgSame(a: Record<string, string> | null, b: Record<string, string>): boolean {
  if (!a) return false;
  const ak = Object.keys(a), bk = Object.keys(b);
  return ak.length === bk.length && bk.every((k) => (a[k] || "") === (b[k] || ""));
}
function sgCount(b: Record<string, string>): number {
  return Object.keys(b).filter((k) => k !== "date" && k !== "draw_no" && !sgDash(b[k])).length;
}
/** The shared guard is only needed while the Singapore draw is being published. */
function sgGuardWindow(): boolean {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Singapore",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date());
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value || 0);
  const mins = get("hour") * 60 + get("minute");
  return mins >= 17 * 60 + 45 && mins <= 21 * 60;
}
async function readSgGuard(): Promise<Record<string, string> | null> {
  if (!pushConfigured()) return null;
  if (sgGuard && sgGuard.board && Date.now() - sgGuard.at < SG_GUARD_MS) return sgGuard.board;
  if (!sgGuardWindow()) return null;
  const doc = await Promise.race([
    firestoreGet<{ fields?: { json?: { stringValue?: string } } }>(SG_GUARD_DOC),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), 900)),
  ]);
  let board: Record<string, string> | null = null;
  const raw = doc?.fields?.json?.stringValue;
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Record<string, string>;
      if (sgDay(parsed) && sgHasAnyLive(parsed)) board = parsed;
    } catch { /* a broken document is ignored */ }
  }
  // A failed or not-yet-created document is retried on the next build; only a
  // real board is cached for the full interval.
  sgGuard = board ? { at: Date.now(), board } : null;
  return board;
}
async function writeSgGuard(board: Record<string, string>): Promise<void> {
  if (!pushConfigured()) return;
  if (!sgGuardWindow()) return;
  let candidate = board;
  for (let attempt = 0; attempt < 3; attempt++) {
    const doc = await firestoreGet<{ updateTime?: string; fields?: { json?: { stringValue?: string } } }>(SG_GUARD_DOC);
    let current: Record<string, string> | null = null;
    try {
      const raw = doc?.fields?.json?.stringValue;
      current = raw ? JSON.parse(raw) as Record<string, string> : null;
    } catch { /* replace a broken board with this valid one */ }

    if (current && sgDay(current) > sgDay(candidate)) {
      sgGuard = { at: Date.now(), board: current };
      return;
    }
    if (current && sgDay(current) === sgDay(candidate)) candidate = sgMerge(current, candidate);
    if (!sgHasAnyLive(candidate)) return;

    const saved = await Promise.race([
      firestorePutIfUnchanged(SG_GUARD_DOC, { json: JSON.stringify(candidate) }, doc?.updateTime ?? null),
      new Promise<false>((resolve) => setTimeout(() => resolve(false), 1200)),
    ]);
    if (saved) {
      sgGuard = { at: Date.now(), board: candidate };
      return;
    }
  }
}

async function readTotoGuard(): Promise<TotoGuard | null> {
  if (!pushConfigured()) return null;
  if (totoGuard && totoGuard.board && Date.now() - totoGuard.at < TOTO_GUARD_MS) return totoGuard.board;
  const doc = await Promise.race([
    firestoreGet<{ fields?: { json?: { stringValue?: string } } }>(TOTO_GUARD_DOC),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), 900)),
  ]);
  const raw = doc?.fields?.json?.stringValue;
  if (!raw) return null;
  try {
    const board = JSON.parse(raw) as TotoGuard;
    if (!board?.four?.date) return null;
    totoGuard = { at: Date.now(), board };
    return board;
  } catch {
    return null;
  }
}

async function writeTotoGuard(four: Record<string, string>): Promise<void> {
  if (!pushConfigured() || !four.date) return;
  const board = { four };
  totoGuard = { at: Date.now(), board };
  await Promise.race([
    firestorePut(TOTO_GUARD_DOC, { json: JSON.stringify(board) }),
    new Promise<void>((resolve) => setTimeout(resolve, 1200)),
  ]);
}

export async function buildSnapshot(): Promise<Snapshot> {
  const today = myDate(0);
  const yest = myDate(-1);
  // Grand Dragon's official board is read beside this sweep, never inside it -
  // see refreshGdOfficial(). Everything else here is answered by one of these.
  refreshGdOfficial(today.iso);
  await source("Grand Dragon booth history", loadGdBooths(today.iso), undefined, 2000);
  // Only today's read counts. A host that has been blocked since yesterday must
  // not leave yesterday's board looking like this evening's answer.
  const gd = gdOfficial && gdOfficial.iso === today.iso ? gdOfficial : null;
  const [home, east, sgTotoPage, sg, sgToto, feed, check4dFeed, perToday, perYest, h15, h19, h15y, h19y, nineOfficial, sgLive4d, magnumToday, sabah88, cashSweep, stc4d, damacai, totoRes, sgStored, totoStored, gdSocket, jackpotFeed] = await Promise.all([
    source("Live4D home", get("https://live4dresult.net/"), null),
    source("Live4D East Malaysia", get("https://live4dresult.net/sabah-sarawak-4d-results/"), null),
    source("Live4D Singapore", get("https://live4dresult.net/singapore-4d-results/"), null),
    source("Singapore Pools 4D", get("https://www.singaporepools.com.sg/DataFileArchive/Lottery/Output/fourd_result_top_draws_en.html?v=" + singaporeArchiveVersion()), null),
    source("Singapore Pools Toto", get("https://www.singaporepools.com.sg/DataFileArchive/Lottery/Output/toto_result_top_draws_en.html?v=" + singaporeArchiveVersion()), null),
    source("live4d2u feed", get("https://www.live4d2u.net/liveosx.json?ts=" + Date.now(), true), null),
    source("check4d feed", get("https://www.check4d.org/liveosx.json?ts=" + Date.now(), true), null),
    /*
     * Perdana's own page, asked directly. Measured on 15 Oct 2026 the server
     * gets it in about two seconds, so the old 2.5s cap - set when this host was
     * believed to take 14s - is gone: it threw away slow but perfectly good
     * answers, and with them the draw.
     */
    /*
     * No retry any more. Perdana answers in about 1.6 seconds, but when it does
     * hang this call used to wait six seconds and then try again - twelve
     * seconds, holding every one of the eleven games while it did. A missed
     * cycle keeps the last good copy on the card, and the next cycle is only
     * four seconds away.
     */
    source("Perdana today", get(`https://www.perdana4d.com/Results/4D?processDate=${today.iso}`, false, 1800, 0), null, 3000),
    source("Perdana yesterday", get(`https://www.perdana4d.com/Results/4D?processDate=${yest.iso}`, false, 1800, 0), null, 3000),
    source("HariHari 15:30 today", hariFor("15:30", today.iso, today.noPad), null),
    source("HariHari 19:30 today", hariFor("19:30", today.iso, today.noPad), null),
    source("HariHari 15:30 yesterday", hariFor("15:30", yest.iso, yest.noPad), null),
    source("HariHari 19:30 yesterday", hariFor("19:30", yest.iso, yest.noPad), null),
    source("Nine Lotto", nineOfficialToday(today.iso), { four: null, six: null, jp: null, six61: null }),
    source("Singapore live4d", live4dSgToday(today.iso), null),
    source("Magnum", magnumLiveToday(today.iso), null),
    source("Sabah 88", sabah88Today(), null),
    source("Cash Sweep", cashSweepToday(), null),
    source("Sandakan", stc4dToday(), null),
    source("Da Ma Cai", damacaiToday(today.iso), null),
    source("Sports Toto", totoResults(), null),
    source("Singapore guard", readSgGuard(), null),
    source("Sports Toto guard", readTotoGuard(), null),
    source("4DKing", getFourDKingSnapshot(), null),
    source("Jackpot feed", getJackpotFeed(), null),
  ]);

  // Prefer direct/current feeds over the cloned home page.
  // The home page can publish Nine Lotto specials before its main prizes.
  const sgOfficial = parseSingapore(sg);
  const sgTotoOfficial = parseSingaporeToto(sgToto);
  const liveCards = parseLiveFeed(feed);
  const checkCards = parseLiveFeed(check4dFeed);
  const homeCards = parseCards(home);
  const eastCards = parseCards(east);
  const sgMirrorCards = parseCards(sgTotoPage);
  const gdSocketValues = gdSocketBoard(gdSocket);
  if (gdSocketValues) {
    noteSource("fourdking", "4DKing Socket 豪龙实时", { ok: true });
  }
  /*
   * Every source is checked against the shape its game must have before it is
   * allowed onto a card.
   *
   * A source that changed shape is refused: the card keeps the last value that
   * was right rather than showing a wrong one, and the failure is recorded and
   * shown on /admin (see source-health.ts). "No data at all" is not a failure -
   * plenty of games do not draw every day, and a source that is merely quiet
   * must not raise an alarm.
   */
  const checkSource = (key: string, name: string, cls: string, vals: Record<string, string> | null | undefined): boolean => {
    if (!vals) return true;
    const why = checkGrid(cls, vals, today.iso);
    noteSource(key, name, why ? { ok: false, why } : { ok: true });
    return !why;
  };
  /** Drop the classes of a whole feed that no longer have the right shape. */
  const checkedFeed = (inCards: Record<string, Record<string, string>>, label: string): Record<string, Record<string, string>> => {
    const out: Record<string, Record<string, string>> = {};
    for (const [cls, vals] of Object.entries(inCards || {})) {
      if (checkSource(label + ":" + cls, label + " " + cls, cls, vals)) out[cls] = vals;
    }
    return out;
  };
  const cards = {
    ...checkedFeed(homeCards, "镜像站首页"),
    ...checkedFeed(eastCards, "镜像站东马页"),
    ...checkedFeed(sgMirrorCards, "镜像站新加坡页"),
    ...checkedFeed(sgOfficial, "Singapore Pools"),
    ...checkedFeed(liveCards, "live4d2u"),
  };
  const checkSg = checkSource("check4d:table-11", "check4d Singapore", "table-11", checkCards["table-11"])
    ? checkCards["table-11"]
    : null;
  /*
   * Sports Toto: the mirror's copy is kept as the first writer, and the
   * operator's own API corrects it later in the same build when it answers.
   *
   * These two used to be deleted here so only the API could write them. That
   * made the cards wait for the operator even when the mirror had the new draw
   * seconds earlier - the same regression that slowed the other games.
   */
  /*
   * Singapore Toto straight from Singapore Pools.
   *
   * The mirror's Singapore page used to be the only writer of this card; it is
   * not read any more. A file that does not parse is refused rather than pasted
   * onto the card, and the card keeps the last good draw until the operator's
   * own copy moves on.
   */
  const officialToto = sgTotoOfficial["table-12"];
  if (sgToto) noteSource("sg-toto", "Singapore Pools Toto 新加坡多多", officialToto ? { ok: true } : { ok: false, why: "官方 Toto 档案格式变了" });
  if (officialToto) cards["table-12"] = officialToto;
  // Magnum's own feed wins over the mirror when it has today's draw - but a
  // blank from it must never wipe a number the mirror already published.
  if (magnumToday && checkSource("magnum", "Magnum 万能（官方）", "table-1", magnumToday)) {
    const base = (cards["table-1"] || {}) as Record<string, string>;
    // The gold amounts belong to the Jackpot Gold card, not this one.
    const payload: Record<string, string> = {};
    for (const [k, v] of Object.entries(magnumToday)) {
      if (k.startsWith("gold_") || k.startsWith("life_")) continue;
      payload[k] = v;
    }
    const merged = mergeCardPayload(base, payload);
    /*
     * The three prizes are taken exactly as the operator publishes them, blanks
     * included. They stay blank until the end of the draw, and the "never
     * blank" rule would otherwise keep a wrong value on the card for the rest
     * of the evening - which is how S01 sat on the 1st, 2nd and 3rd lines long
     * after the operator's board had them empty (7 Oct 2026).
     */
    for (const k of ["first_prize", "second_prize", "third_prize"]) {
      if (k in payload) merged[k] = payload[k];
    }
    /*
     * A blank special/consolation in Magnum's own live feed means that column
     * has not been drawn yet. It must not keep a mirror value: during a live
     * draw the mirror copied S12 into S13, and mergeCardPayload preserved that
     * stale copy because the official "----" looked like "no news".
     */
    for (const [k, v] of Object.entries(payload)) {
      if (k.startsWith("special-") || k.startsWith("consolation-")) merged[k] = v;
    }
    cards["table-1"] = merged;
    /*
     * Magnum Jackpot Gold, straight from the operator - board and both prizes.
     *
     * The card now shows what the operator's own page shows: one board and the
     * two prize figures, and no status text (their page has none either). The
     * board is derived from the official draw, so this card no longer needs the
     * mirror at all.
     */
    const group = magnumToday.gold_group || "";
    const digits = magnumToday.gold_digits || "";
    if (/^\d{6}$/.test(group) && /^\d{2}$/.test(digits)) {
      const gold: Record<string, string> = { date: magnumToday.date, draw_no: magnumToday.draw_no };
      for (let i = 0; i < 6; i++) gold["number_" + (i + 1)] = group[i];
      gold["number_7"] = "+";
      gold["number_8"] = digits[0];
      gold["number_9"] = digits[1];
      gold.first_jackpot_prize = magnumToday.gold_jp1 || "----";
      gold.second_jackpot_prize = magnumToday.gold_jp2 || "----";
      gold.first_jackpot_status = "";
      gold.second_jackpot_status = "";
      noteSource("magnum-gold", "Magnum Jackpot Gold 万能黄金万字积宝（官方）", { ok: true });
      cards["table-2"] = { ...(cards["table-2"] || {}), ...gold };
    }
    /*
     * Magnum Life, from the same file, on that card's own ids.
     *
     * The operator's Life numbers and the mirror's agreed number for number on
     * 14 Oct 2026, so this card no longer needs the mirror at all. It is only
     * taken once the operator has the whole board; until then the card keeps
     * what it already had.
     */
    const life: Record<string, string> = {};
    for (let i = 1; i <= 8; i++) life["winning_number_" + i] = magnumToday["life_number_" + i] || "----";
    life.bonus_number_1 = magnumToday.life_bonus_1 || "----";
    life.bonus_number_2 = magnumToday.life_bonus_2 || "----";
    life.date = magnumToday.life_date || "";
    life.draw_no = magnumToday.life_draw_no || "";
    if (life.winning_number_1 !== "----") {
      noteSource("magnum-life", "Magnum Life 万能天天彩（官方）", { ok: true });
      cards["table-3"] = { ...(cards["table-3"] || {}), ...life };
    }
  }
  /*
   * Sabah 88 straight from the operator. Taken whenever the operator is on this
   * card's draw or a newer one - never when it is older, which would put
   * yesterday's draw under today's heading. Requiring today's draw once meant a
   * card sitting on yesterday's result refused the feed (and with it the
   * jackpot, 3D and Lotto boards) until the next draw began (11 Oct 2026).
   *
   * When the draw changes, mergeCardPayload takes the operator's board as it
   * stands - blanks included - so the new draw starts clean instead of keeping
   * the previous draw's numbers in the boxes the operator has not reached yet.
   */
  let officialSabah: Record<string, string> | null = null;
  if (sabah88 && checkSource("sabah88", "Sabah 88 沙巴（官方）", "table-10", sabah88)) {
    const base = (cards["table-10"] || {}) as Record<string, string>;
    if (drawNotOlder(sabah88.date, base.date)) {
      officialSabah = sabah88;
      cards["table-10"] = applySabahOfficial(base, sabah88);
    }
  }
  /*
   * The three Lotto boards are cards of their own, split out of Sabah 88's card
   * in dfdb4ea, and they carry the class "table-10-lotto" rather than
   * "table-10" so the 4D writers cannot reach them.
   *
   * Every card is kept live by matching the class it carries against a key in
   * this snapshot - the boot script, LiveResults and React all read a card's
   * values by class - and nothing ever published a "table-10-lotto" key. The
   * three cards therefore matched nothing and kept the date, draw number and
   * numbers the page was captured with, while the 4D card beside them moved on
   * (reported 16 Oct 2026: the date froze on 06-09-2026, and the Lotto 5 / Lotto
   * 6 grids stayed "----").
   *
   * They are fed by the same operator board as the 4D card, so it is published
   * under their class as well. Each card picks up only the data-ids it actually
   * carries, so no 4D number can land on them.
   */
  const sabahLotto = cards["table-10"] as Record<string, string> | undefined;
  if (sabahLotto) cards["table-10-lotto"] = { ...sabahLotto };
  /*
   * Grand Dragon 4D from the operator's own board, read off the same page the 6D
   * comes from (see gd4Of above). Until now this card was on the MIRROR_ONLY
   * list below - the last game whose 4D came from a clone - so this is the write
   * that lets the card leave the mirror.
   *
   * The operator's board carries its own date and its own deliberate holes, and
   * it is checked against the shape table-13 must have before it is allowed on
   * the card, exactly like every other official source. The mirror write happens
   * earlier, so an older board cannot displace a newer one: drawNotOlder keeps
   * whichever draw is current.
   */
  const gd4 = gd?.board || null;
  /*
   * The complete page board is shape-checked like every other official board.
   * The app API's board is NOT: it fills in one number at a time, and the
   * operator sometimes publishes the same number twice, which is a real result.
   * Refusing that board would have kept the mirror's numbers on the card during
   * exactly the minutes the official one is ahead.
   */
  const officialGdAccepted = !!gd4
    && (!gd?.strict || checkSource("grand-dragon", "Grand Dragon 豪龙（官方）", "table-13", gd4));
  const gdSocketParts = gdSocketSix(gdSocket);
  const gdCandidates = [
    ...(officialGdAccepted ? [{
      source: "official",
      priority: GD_SOURCE_PRIORITY.official,
      at: gd?.at || 0,
      date: gd4?.date,
      values: gd4,
      six: gd?.six,
      jp7: gd?.jp,
    }] : []),
    ...(gdSocketValues ? [{
      source: "socket",
      priority: GD_SOURCE_PRIORITY.socket,
      at: gdSocket?.at || 0,
      date: gdSocketValues.date,
      values: gdSocketValues,
      six: gdSocketParts.six,
      jp7: gdSocketParts.jp,
    }] : []),
    ...(cards["table-13"] ? [{
      source: "mirror",
      priority: GD_SOURCE_PRIORITY.mirror,
      at: Date.now(),
      date: cards["table-13"].date,
      values: cards["table-13"],
      six: null,
      jp7: null,
    }] : []),
  ];
  for (const candidate of gdCandidates) gdLiveState = mergeGrandDragonState(gdLiveState, candidate);
  if (gdLiveState) cards["table-13"] = { ...gdLiveState.values };
  /*
   * Special Cash Sweep from the operator's own feed. This one carries its draw
   * date, so an older draw can never land under today's heading.
   */
  if (cashSweep && checkSource("cashsweep", "Cash Sweep 砂拉越（官方）", "table-9", cashSweep)) {
    // Same rule as Sabah 88: taken for this card's draw or a newer one, and a
    // new draw is taken as it stands so the old numbers cannot linger.
    const base = (cards["table-9"] || {}) as Record<string, string>;
    if (drawNotOlder(cashSweep.date, base.date)) cards["table-9"] = mergeCardPayload(base, cashSweep);
  }
  /*
   * Sandakan (STC 4D) from the operator's own board.
   *
   * Its special board is BOXED, so it is taken exactly - blanks included - but
   * only for the draw the card is already showing. Its "----" boxes are three
   * of the thirteen specials, blanked because they were drawn as the 1st, 2nd
   * and 3rd prize, and they belong on the card in those boxes. Treating them as
   * "no value yet" (the rule the mirror-fed cards use) kept the mirror's own
   * numbers there instead, which is how a number the operator prints in box 11
   * came out in box 8 (reported 11 Oct 2026).
   */
  if (stc4d && checkSource("stc4d", "Sandakan 山打根（官方）", "table-8", stc4d)) {
    const base = (cards["table-8"] || {}) as Record<string, string>;
    if (!stc4d.date || stc4d.date === "----" || base.date === stc4d.date) {
      cards["table-8"] = { ...base, ...stc4d };
    }
  }
  /*
   * Da Ma Cai, straight from its operator. Merged over the mirror the way the
   * mirror-fed cards are: a blank never replaces a number the mirror already
   * published, so a source that drops out cannot empty a card.
   */
  for (const [cls, vals] of [
    ["table-4", damacai ? damacai.four : null],
    ["table-5", damacai ? damacai.three : null],
  ] as [string, Record<string, string> | null][]) {
    if (!vals) continue;
    /*
     * A date on its own is not a result.
     *
     * Da Ma Cai publishes one file for both of its draws, and it carries the new
     * draw date as soon as the 1+3D draw is over - while the 3+3D numbers are
     * still blank. The "a blank never replaces a known number" rule below then
     * kept the previous draw's numbers and let the new date through, so the card
     * read 10-10-2026 across numbers drawn on 07-10 (reported 10 Oct 2026). A
     * payload that brings no numbers of its own may not set the date.
     */
    const hasOwnResult = Object.entries(vals).some(([k, v]) =>
      k !== "date" && k !== "draw_no" && !!v && !/^----+$/.test(String(v)));
    if (!hasOwnResult) continue;
    if (!checkSource("damacai:" + cls, "Da Ma Cai 大马彩（官方） " + cls, cls, vals)) continue;
    const base = (cards[cls] || {}) as Record<string, string>;
    // A newer draw is taken as it stands, so its empty slots cannot keep the
    // previous draw's numbers (see mergeCardPayload).
    if (drawNotOlder(vals.date, base.date)) cards[cls] = mergeCardPayload(base, vals);
  }
  /*
   * Official jackpots are captured by the VPS browser, sent to /api/jackpot and
   * shared through Firestore. Use them last so a mirror's captured amount can
   * never overwrite the current figure. A missing or stale feed clears these
   * fields; the first live snapshot is what reveals the hidden jackpot rows.
   */
  const officialJackpots = jackpotCardFields(jackpotFeed);
  for (const cls of ["table-1", "table-4"] as const) {
    cards[cls] = { ...(cards[cls] || {}), ...officialJackpots[cls] };
  }
  /*
   * Grand Dragon and Nine Lotto publish THIRTEEN special numbers (A-M), but
   * their cards have fifteen cells laid out three rows of five - the last two
   * are spare. A copy of the 13th value was landing in cell 14, so 6787 and
   * 1993 each appeared TWICE on the card (reported 3 Oct 2026).
   *
   * Those two slots can never hold a real number for these games, so they are
   * forced blank here, whatever source put something there.
   */
  /*
   * Sports Toto 4D publishes THIRTEEN specials but its card carries fifteen
   * slots. Slot 14 caught a stray value once while the grid was filling, and the
   * "a blank never replaces a known number" rule kept it there for good - the
   * feeds send nothing for that slot, so nothing could ever clear it. That is
   * why 9184 sat in both cell 13 and cell 14.
   *
   * Slots 14 and 15 hold no real number for this game, so they are forced blank
   * every build - the cause, rather than deleting the duplicate each time.
   */
  /*
   * Every card carries fifteen special slots, but most games publish fewer.
   * A slot past the end of the game's grid is not a result - it is whatever the
   * mirror left behind, kept there for ever by the "never blank a known number"
   * rule. That is what showed Sandakan's last three numbers a second time in
   * cells 11 to 13, and Da Ma Cai's tenth number again in cell 11 (reported
   * 7 Oct 2026). The counts below are each game's own published grid, checked
   * against the operator: Magnum 13, Sports Toto 13, Sabah 88 13, Sandakan 13,
   * Grand Dragon 13, Nine Lotto 13, and ten for Da Ma Cai (both draws), Cash
   * Sweep and Singapore.
   */
  const SPECIAL_SLOTS: Record<string, number> = {
    "table-1": 13, "table-4": 10, "table-5": 10, "table-6": 13,
    "table-8": 13, "table-9": 10, "table-10": 13, "table-11": 10,
    "table-13": 13, "table-17": 13,
  };
  for (const [cls, used] of Object.entries(SPECIAL_SLOTS)) {
    const c = cards[cls] as Record<string, string> | undefined;
    if (!c) continue;
    for (let i = used + 1; i <= 15; i++) c["special-" + i] = "----";
  }
  /*
   * The three east cards (Sandakan, Cash Sweep, Sabah 88) are captured HTML and
   * address their cells as special_number_N / consolation_number_N - not
   * special-N. The snapshot only ever carried the feed's special-N keys, so
   * nothing on those cards ever moved: they stayed on whatever the page was
   * captured with, and none of the spare-cell rules above could reach them.
   *
   * Sabah 88 showed it plainly. The mirror prints its thirteen specials across
   * cells 1-10 and 12-14, leaving cell 11 spare, so the last number sits in
   * cell 14 - one column past where the operator's board has it - and while the
   * draw is running the card keeps the captured leftovers beside it (reported
   * 10 Oct 2026). The feed carries the same numbers in the operator's order, so
   * they are copied onto the ids the card actually reads, with every slot past
   * the game's own grid blanked.
   */
  for (const [cls, used] of [["table-8", 13], ["table-9", 10], ["table-10", 13]] as [string, number][]) {
    const c = cards[cls] as Record<string, string> | undefined;
    if (!c) continue;
    for (let i = 1; i <= 15; i++) {
      const v = i <= used ? c["special-" + i] : "";
      c["special_number_" + i] = v && !/^----+$/.test(v) ? v : "----";
    }
    for (let i = 1; i <= 10; i++) {
      const v = c["consolation-" + i];
      c["consolation_number_" + i] = v && !/^----+$/.test(v) ? v : "----";
    }
  }
  // Singapore sources can arrive out of order. Use the newest dated result and
  // merge same-date fields so an older archive never overwrites a live draw.
  //
  // The reference is the last board that actually had its three main prizes -
  // the copy on this instance or the shared high-water mark. A source card that
  // carries only part of a new draw is not allowed to become the reference.
  const todayMs = Date.parse(today.iso + "T00:00:00Z");
  const freshSg = (b: Record<string, string>): boolean => {
    const d = sgDay(b);
    return d > 0 && d <= todayMs && todayMs - d <= 4 * 86400000;
  };
  const storedSg = sgBoardSanitized(sgStored) as Record<string, string> | null;
  const prevSg = sgBoardSanitized(cache?.cards?.["table-11"]) as Record<string, string> | null;
  const refs = [storedSg, prevSg].filter((b): b is Record<string, string> =>
    !!b && sgHasAnyLive(b) && freshSg(b) && checkGrid("table-11", b, today.iso) === null
  );
  refs.sort((a, b) => sgDay(b) - sgDay(a));
  const refSg = refs[0] || null;
  const refDay = sgDay(refSg || undefined);
  // live4d.sg keeps the operator's original S/C positions. The compact mirrors
  // reverse and renumber live starters into S1..S5, so merging both layouts
  // invents duplicates and can hold the card on an earlier snapshot. While the
  // live stream has detail numbers, it is the only live detail writer; the
  // official archive still wins when it arrives.
  const liveSg = sgBoardSanitized(sgLive4d) as Record<string, string> | null;
  const liveSgHasDetails = !!liveSg
    && freshSg(liveSg)
    && checkGrid("table-11", liveSg, today.iso) === null
    && sgBoardHasDetailNumbers(liveSg);
  const sgPartsRaw = (liveSgHasDetails
    ? [liveSg, sgOfficial["table-11"]]
    : [capturedSg(), sgLive4d, liveCards["table-11"], checkSg, sgOfficial["table-11"]]
  ) as (Record<string, string> | null)[];
  const sgParts = sgPartsRaw
    .map((b) => sgBoardSanitized(b) as Record<string, string> | null)
    .filter((b): b is Record<string, string> =>
      !!b && freshSg(b) && checkGrid("table-11", b, today.iso) === null
    );
  if (sgParts.length) {
    const isDashVal = (v: string) => /^----+$/.test(String(v || "").trim());
    /**
     * A newer DATE is a live draw as soon as ANY prize group has a number.
     *
     * live4d.sg opens a new draw entry with today's date, then reveals the
     * starter and consolation groups before it publishes 1st/2nd/3rd. Waiting
     * for a main prize hid that live board and left the previous draw on screen.
     * A date with no numbers at all is still not enough.
     */
    const hasAnyLiveNumber = (b?: Record<string, string>): boolean => {
      return sgBoardHasAnyNumber(b);
    };
    let newest = Math.max(refDay, ...sgParts.map((p) => sgDay(p)));
    if (newest > refDay && !sgParts.some((p) => sgDay(p) === newest && hasAnyLiveNumber(p))) {
      const ready = sgParts.filter((p) => sgDay(p) > refDay && hasAnyLiveNumber(p)).map((p) => sgDay(p));
      newest = ready.length ? Math.max(...ready) : refDay;
    }
    if (newest > 0) {
      // Seed from the reference ONLY when it is the same draw. Seeding from an
      // older one carried its numbers into every slot the new draw had not
      // published yet, and the "blank never replaces a known number" rule then
      // kept them there.
      const finalSg: Record<string, string> = !liveSgHasDetails && sgDay(refSg || undefined) === newest ? { ...refSg } : {};
      for (const p of sgParts) {
        if (sgDay(p) !== newest) continue;
        for (const [k, v] of Object.entries(p)) {
          if (v === undefined || v === null || v === "") continue;
          const cur = finalSg[k];
          if (isDashVal(v) && cur && !isDashVal(cur)) continue;
          finalSg[k] = String(v);
        }
      }
      // Anything today's sources have not published yet is blank, never
      // yesterday's number.
      if (!finalSg.date) {
        finalSg.date = weekdayOf(new Date(newest).toISOString().slice(0, 10));
      }
      for (const k of ["first_prize", "second_prize", "third_prize"]) {
        if (!(k in finalSg)) finalSg[k] = "----";
      }
      for (let i = 1; i <= 15; i++) {
        if (!("special-" + i in finalSg)) finalSg["special-" + i] = "----";
      }
      for (let i = 1; i <= 10; i++) {
        if (!("consolation-" + i in finalSg)) finalSg["consolation-" + i] = "----";
      }
      // Live4D.sg publishes the new draw before it knows the official draw
      // number. Never keep the previous draw's number with the new date.
      const anyDrawNo = sgParts.some((p) => sgDay(p) === newest && p.draw_no && !isDashVal(p.draw_no));
      if (!anyDrawNo && newest > Math.max(0, ...sgParts.filter((p) => sgDay(p) < newest).map((p) => sgDay(p)))) {
        finalSg.draw_no = "----";
      }
      const cleanFinal = sgBoardSanitized(finalSg) as Record<string, string> | null;
      if (cleanFinal && checkGrid("table-11", cleanFinal, today.iso) === null) {
        cards["table-11"] = cleanFinal;
      } else {
        const fallback = [...sgParts].reverse().find((p) => sgDay(p) === newest && hasAnyLiveNumber(p));
        if (fallback) cards["table-11"] = { ...fallback };
      }
    } else {
      // No usable date at all: keep the newest complete board rather than the
      // partial new-draw card that started this.
      const start = sgParts.filter(hasAnyLiveNumber).sort((a, b) => sgDay(b) - sgDay(a))[0];
      if (start) cards["table-11"] = { ...start };
    }
  }
  // Never let this build take the card behind the shared high-water mark, and
  // publish today's board there as soon as its main prizes are known.
  {
    const c = cards["table-11"] as Record<string, string> | undefined;
    const storedDay = sgDay(storedSg || undefined);
    if (storedSg && sgHasAnyLive(storedSg) && freshSg(storedSg) && storedDay > sgDay(c || undefined)) {
      cards["table-11"] = { ...storedSg };
    }
    const final = cards["table-11"] as Record<string, string> | undefined;
    const newerDraw = !!final && sgDay(final) > storedDay;
    const moreNumbers = !!final && sgDay(final) === storedDay && sgCount(final) >= (storedSg ? sgCount(storedSg) : -1);
    if (final && sgHasAnyLive(final) && (newerDraw || moreNumbers) && !sgSame(storedSg, final)) {
      await writeSgGuard(final);
    }
  }
  // 9lotto.com is the authority for this card and is used whenever it has
  // anything at all; otherwise the live archive's own board is kept. Never
  // fall back to the previous snapshot: that put yesterday's finished draw
  // back on screen in the middle of today's live reveal.
  /*
   * 9lotto.com is the authority for this card - but its gaps must not ERASE a
   * number the mirror already published. This used a plain spread, so a blank
   * cell on the operator page overwrote a good value and a special number
   * simply vanished from the middle of the grid (reported 04-10-2026).
   *
   * Same rule as everywhere else: a blank never replaces a known number. The
   * positions the prizes were drawn from are still cleared by the final pass
   * below, so this cannot reintroduce a duplicate.
   */
  /*
   * 9lotto.com's board is the truth - shown EXACTLY as published, blanks and
   * all.
   *
   * This used to be a guarded merge that kept any value the mirror had when the
   * operator showed a blank. That is wrong here: the operator's blanks are
   * deliberate, and merging left a stale number sitting in cell 13 where their
   * board has nothing (and earlier erased 4538 from cell 5). The official board
   * is never second-guessed.
   */
  if (nineOfficial.four) cards["table-17"] = { ...(cards["table-17"] || {}), ...nineOfficial.four };
  /*
   * Nine Lotto 6+1D rides on the 6D card's class so the inline writer fills it
   * too; only the 6+1D card carries cells with these data-ids.
   */
  if (nineOfficial.six61) {
    cards["table-18"] = {
      ...(cards["table-18"] || {}),
      ...(nineOfficial.four && nineOfficial.four.date ? { date: nineOfficial.four.date } : {}),
      n9_61_result: nineOfficial.six61.number,
      n9_61_prize: nineOfficial.six61.prize || "----",
    };
  }

  const perdana: Record<string, PrizeSet | null> = { "15:30": null, "19:30": null };
  for (const [html, d] of [[perToday, today], [perYest, yest]] as [string | null, { iso: string; noPad: string }][]) {
    if (!html) continue;
    const sets = parsePerdana(html, d.iso);
    for (const time of ["15:30", "19:30"]) {
      const s = sets[time];
      if (hasAnyNumber(s) && !perdana[time]) perdana[time] = s;
    }
  }

  // Official draws collected by the GitHub job, for hosts that cannot reach
  // perdana4d.com themselves. This is read BEFORE the reader below: the
  // operator page answers our server in ~14s, so calling the reader first put
  // that wait on every build that still had an empty slot.
  const fileDays = (perdanaOfficial as unknown as { days?: Record<string, Record<string, PrizeSet>> }).days || {};
  for (const [time, set] of Object.entries(fileDays[today.iso] || {})) {
    if (!(time in perdana)) continue;   // only the two live draw times
    if (!perdana[time] && set && set.prize.length && set.prize.some((v) => !isDash(v))) {
      perdana[time] = { ...set, date: weekdayOf(today.iso) };
    }
  }
  // Official page first, then the collected copy, then the shared live feed - so
  // a draw is shown as soon as any of them has it. The public text reader that
  // used to sit between them is gone: the server answers perdana4d.com itself
  // (measured 15 Oct 2026).
  /* The shared feed carries one Perdana draw with no time on it; perdanaFromFeed
     decides which session that is from the clock. */
  const feedPerdana = perdanaFromFeed(feed);
  for (const t of ["15:30", "19:30"]) {
    if (!perdana[t] && feedPerdana[t]) perdana[t] = feedPerdana[t];
  }
  /*
   * A session that is due today but not published yet shows today's date and
   * an empty board, never yesterday's result.
   *
   * The operator opens the new Perdana draw late, and until it does every
   * source still returns the previous draw - so the 3:30PM card kept showing
   * yesterday's numbers under yesterday's date right through the new slot, and
   * the page read as "no live result" once the new draw was due (reported
   * 13 Oct 2026). Lucky HariHari already behaves this way on the card; Perdana
   * gets the same rule here so the page's inline writer and React agree.
   */
  const slotMinutes: Record<string, number> = { "15:30": 15 * 60 + 30, "19:30": 19 * 60 + 30 };
  const myNow = new Date(Date.now() + 8 * 60 * 60 * 1000);
  const nowMins = myNow.getUTCHours() * 60 + myNow.getUTCMinutes();
  const dash = (n: number) => Array(n).fill("----");
  for (const t of ["15:30", "19:30"]) {
    const s = perdana[t];
    if (!s || !s.date) continue;
    if (!s.prize.some((v) => !!v && !/^----+$/.test(v))) continue;   // a real draw is on the board
    if (nowMins < slotMinutes[t]) continue;            // this session has not started
    const sm = /(\d{2})-(\d{2})-(\d{4})/.exec(s.date);
    if (!sm) continue;
    if (`${sm[3]}-${sm[2]}-${sm[1]}` === today.iso) continue;   // already today
    perdana[t] = { prize: dash(3), special: dash(13), cons: dash(10), date: weekdayOf(today.iso) };
  }

  /*
   * Perdana's jackpot rows live on their own card values, not in the draw
   * slots: the operator publishes one current pool / letter / units set, shown
   * the same on both draw times. The fetch is kicked off rather than awaited so
   * a slow jackpot page never holds a snapshot build; the build after it lands
   * picks the values up from the cache.
   */
  void perdanaJackpotValues();
  if (Object.keys(perdanaJpCache).length) {
    cards["table-16"] = { ...(cards["table-16"] || {}), ...perdanaJpCache };
  }

  // A source that drops out for one round must not wipe the cards we already
  // had: blank cards were being served until the next successful rebuild.
  if (cache) {
    for (const [cls, vals] of Object.entries(cache.cards || {})) {
      if (!cards[cls]) cards[cls] = vals;
    }
  }

  const hari: Record<string, HariEntry> = { "15:30": h15 || h15y, "19:30": h19 || h19y };

  /**
   * A card never moves backwards to an older draw.
   *
   * While a draw is being revealed the sources keep handing the previous one
   * back for a few seconds. That is what made cards flip to yesterday mid-draw
   * - reported first on Nine Lotto and then on Perdana, and it could happen to
   * any of the eleven. Every writer on the phone has its own guard, but the
   * surest place to stop it is here, once, for every game: if a source is
   * behind what we already published, the older value is dropped.
   */
  const dayScore = (label?: string): number => {
    const m = /(\d{2})-(\d{2})-(\d{4})/.exec(label || "");
    return m ? Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1])) : 0;
  };
  const isOlder = (nextDate?: string, prevDate?: string): boolean => {
    const a = dayScore(nextDate), b = dayScore(prevDate);
    return !!(a && b && a < b);
  };
  const isDash = (v?: string) => !v || /^----+$/.test(String(v).trim());
  /** Same draw: keep every number we have already shown, add the new ones. */
  const addNew = (before: Record<string, string>, now: Record<string, string>): Record<string, string> => {
    if (drawHasMoved(before, now)) return resetInheritedDrawFields(before, { ...now });
    const out: Record<string, string> = { ...before, ...now };
    for (const k of Object.keys(before)) if (isDash(now[k]) && !isDash(before[k])) out[k] = before[k];
    return out;
  };
  const resetPrizeSet = (before: PrizeSet, after: PrizeSet): PrizeSet => {
    if (!drawHasMoved(before, after)) return after;
    const resetArray = (oldValues?: string[], nextValues?: string[]): string[] => {
      const count = Math.max(oldValues?.length || 0, nextValues?.length || 0);
      return Array.from({ length: count }, (_, i) => {
        const oldValue = String(oldValues?.[i] || "").trim();
        const nextValue = String(nextValues?.[i] || "").trim();
        if (!oldValue || isDash(oldValue)) return nextValue || "----";
        if (!nextValue || isDash(nextValue) || nextValue === oldValue) return "----";
        return nextValue;
      });
    };
    const out: PrizeSet = {
      ...after,
      prize: resetArray(before.prize, after.prize),
      special: resetArray(before.special, after.special),
      cons: resetArray(before.cons, after.cons),
    };
    const beforeDay = drawDay(before.date), afterDay = drawDay(after.date);
    if (beforeDay && afterDay && afterDay > beforeDay && before.drawNo && before.drawNo === after.drawNo) {
      out.drawNo = "----";
    }
    return out;
  };
  const resetSix = (before: SixEntry, after: SixEntry): SixEntry => {
    if (!before || !after) return after;
    const out: SixEntry = { ...after, subs: { ...after.subs } };
    if (before.main && (!after.main || isDash(after.main) || after.main === before.main)) out.main = "----";
    for (const key of new Set([...Object.keys(before.subs || {}), ...Object.keys(after.subs || {})])) {
      const oldValue = String(before.subs?.[key] || "").trim();
      const nextValue = String(after.subs?.[key] || "").trim();
      if (oldValue && !isDash(oldValue) && (!nextValue || isDash(nextValue) || nextValue === oldValue)) {
        out.subs[key] = "----";
      }
    }
    return out;
  };
  const resetInheritedMap = (before: Record<string, string>, after: Record<string, string>): Record<string, string> => {
    const out = { ...after };
    for (const [key, value] of Object.entries(before)) {
      const oldValue = String(value || "").trim();
      const nextValue = String(after[key] || "").trim();
      if (oldValue && !isDash(oldValue) && (!nextValue || isDash(nextValue) || nextValue === oldValue)) {
        out[key] = "----";
      }
    }
    return out;
  };
  /*
   * Sports Toto: the official live board first, the after-draw archive as the
   * final authority. The live page prints specials and consolations as they
   * are drawn, and the three top prizes only at the end - exactly the order
   * the card shows them in.
   */
  await scheduleTotoLive();
  const toto = totoCards(totoRes);
  const liveFour = totoLiveCache?.four;
  const officialFour = toto.four;
  const mirrorZodiac = totoMirrorZodiac(feed);
  let four: Record<string, string> | undefined;
  if (officialFour && liveFour) {
    if (isOlder(officialFour.date, liveFour.date)) four = liveFour;
    else if (isOlder(liveFour.date, officialFour.date)) four = officialFour;
    else four = addNew(liveFour, officialFour);
  } else {
    four = officialFour || liveFour;
  }
  // Every Vercel instance has its own totoLiveCache. A cold instance otherwise
  // serves the previous archive draw while another serves the live draw, which
  // makes the card jump back and forth. Share the newest board through Firestore.
  const totoParts = [
    totoStored?.four || null,
    homeCards["table-6"] || null,
    liveCards["table-6"] || null,
    cache?.cards?.["table-6"] || null,
    mirrorZodiac,
    four,
  ]
    .filter((b): b is Record<string, string> => !!b && dayScore(b.date) > 0);
  if (totoParts.length) {
    const newest = Math.max(...totoParts.map((b) => dayScore(b.date)));
    let stable: Record<string, string> = {};
    for (const part of totoParts) {
      if (dayScore(part.date) === newest) stable = addNew(stable, part);
    }
    four = stable;
  }
  if (four) {
    cards["table-6"] = { ...(cards["table-6"] || {}), ...four };
    noteSource("sports-toto", "Sports Toto 多多（官方）", { ok: true });
  }
  const liveFiveSix = totoLiveCache?.fiveSix;
  let fiveSix = toto.fiveSix;
  if (liveFiveSix) {
    if (!fiveSix || isOlder(fiveSix.date, liveFiveSix.date)) fiveSix = liveFiveSix;
    else if (!isOlder(liveFiveSix.date, fiveSix.date)) fiveSix = addNew(fiveSix, liveFiveSix);
  }
  if (fiveSix) cards["table-7"] = fiveSix;
  const prev = cache;
  if (prev) {
    for (const [cls, vals] of Object.entries(cards)) {
      const before = prev.cards ? prev.cards[cls] : undefined;
      if (!before) continue;
      if (isOlder(vals.date, before.date)) { cards[cls] = before; continue; }
      if (dayScore(vals.date) && dayScore(vals.date) === dayScore(before.date)) cards[cls] = addNew(before, vals);
    }
    for (const t of ["15:30", "19:30"]) {
      // `in` keeps a 15:30 entry from an older snapshot out of the record now
      // that Perdana runs a single draw.
      if (t in perdana) {
        const pBefore = prev.perdana ? prev.perdana[t] : null;
        const pNow = perdana[t];
        if (pBefore && pNow && isOlder(pNow.date, pBefore.date)) perdana[t] = pBefore;
        else if (pBefore && !pNow) perdana[t] = pBefore;
      }

      const hBefore = prev.hari ? prev.hari[t] : null;
      const hNow = hari[t];
      const hWas = hBefore && hBefore.set ? hBefore.set.date : undefined;
      const hIs = hNow && hNow.set ? hNow.set.date : undefined;
      if (hBefore && hWas && hIs && isOlder(hIs, hWas)) hari[t] = hBefore;
      else if (hBefore && !hNow) hari[t] = hBefore;
    }
  }
  /*
   * The same-draw cache pass above preserves every non-blank value it saw.
   * Sabah's official blanks are real result holes, so reassert the official
   * board afterwards; otherwise old values return to the three holes and make
   * special numbers appear twice.
   */
  if (officialSabah) {
    for (const cls of ["table-10", "table-10-lotto"]) {
      const current = cards[cls] as Record<string, string> | undefined;
      if (current && dayScore(current.date) === dayScore(officialSabah.date)) {
        cards[cls] = applySabahOfficial(current, officialSabah);
      }
    }
  }
  if (liveSgHasDetails && liveSg) {
    const officialSg = sgBoardSanitized(sgOfficial["table-11"]) as Record<string, string> | null;
    const currentSg = cards["table-11"] as Record<string, string> | undefined;
    const officialIsSameDraw = !!officialSg && dayScore(officialSg.date) === dayScore(liveSg.date);
    if (currentSg && dayScore(currentSg.date) === dayScore(liveSg.date) && !officialIsSameDraw) {
      cards["table-11"] = { ...liveSg };
    }
  }
  const finalToto = cards["table-6"];
  if (finalToto && finalToto.date) {
    const stored = totoStored?.four;
    if (!stored || dayScore(finalToto.date) > dayScore(stored.date) ||
      (dayScore(finalToto.date) === dayScore(stored.date) && !sgSame(stored, finalToto))) {
      await writeTotoGuard(finalToto);
    }
  }
  /*
   * Firestore is a fallback for Sports Toto's two jackpot figures, not a
   * replacement for the 4D board. Only fill an existing complete card; a
   * temporary official-API miss must not create a jackpot-only table-6.
   */
  const totoCard = cards["table-6"];
  const fallbackToto = officialJackpots["table-6"];
  if (totoCard) {
    if (!isDash(fallbackToto.first_jackpot_prize)) {
      totoCard.first_jackpot_prize = fallbackToto.first_jackpot_prize;
      totoCard.first_jackpot_status = "";
    }
    if (!isDash(fallbackToto.second_jackpot_prize)) {
      totoCard.second_jackpot_prize = fallbackToto.second_jackpot_prize;
      totoCard.second_jackpot_status = "";
    }
  }

  /*
   * 9lotto.com's board is the truth for Nine Lotto, INCLUDING its blanks.
   *
   * The official values are merged into the card further up, but the cache
   * pass above runs after that, and its "a blank never replaces a known
   * number" rule puts the three prize numbers straight back into the special
   * grid. The operator blanks the three positions its prizes were drawn
   * from, so the card then disagreed with the operator and the two fought
   * each other - reported 08-10-2026 as the Nine Lotto special column
   * flickering between the right and the wrong value.
   *
   * Re-applied here, after the cache pass, and only when the official board
   * is for the SAME draw the card is already showing. If the operator is
   * still serving yesterday's page while today's draw is on the card, the
   * cache pass is right to keep today's, so that case is left alone.
   */
  {
    const off = nineOfficial.four;
    const c = cards["table-17"] as Record<string, string> | undefined;
    if (off && c && dayScore(off.date) && dayScore(off.date) === dayScore(c.date)) {
      cards["table-17"] = { ...c, ...off };
    }
  }

  /*
   * Magnum, Grand Dragon and Nine Lotto draw their 1st/2nd/3rd prizes OUT of
   * their special numbers, so the operator blanks those three positions on its
   * own board. If any writer leaves the winning number in the grid as well, the
   * same number shows twice - once as the prize and again as a "special", which
   * is what Magnum showed on 04-10-2026 (1st prize 2306 and special-1 2306).
   *
   * Done here, at the very END, because the merge and "never move backwards"
   * passes above both treat a blank as "no news" and would put the duplicate
   * back. Only these three games are touched: for Singapore or Da Ma Cai a
   * number may legitimately appear as both a prize and a starter.
   */
  /*
   * NOTE: only Magnum and Grand Dragon are listed here.
   *
   * Nine Lotto was in this list and it was WRONG: its operator shows the
   * winning number in the special grid AS WELL as in the prize row - on
   * 04-10-2026 the 3rd prize and special E were both 4538. Blanking it removed a
   * number the player can see on the operator's own board. Each operator does it
   * differently, so this can only be applied where it has been checked.
   */
  /*
   * These checks apply ONLY to the cards still fed by a mirror.
   *
   * The official boards sometimes publish the same number twice, and that is a
   * real result - not a mistake. Rewriting an official board would hide a number
   * the player can see on the operator's own page, which is worse than the
   * duplicate. Only mirror-sourced cards are sanity-checked, because the
   * mid-reveal glitches come from there: Magnum Jackpot Gold.
   */
  /*
   * The restored East Malaysia and Singapore mirror pages are early writers,
   * like Grand Dragon 4D. They all need the date roll-over guard; only
   * table-13 also needs the older duplicate-cell cleanup below.
   */
  const MIRROR_BACKED = ["table-8", "table-9", "table-10", "table-12", "table-13"];
  const MIRROR_ONLY = ["table-13"];
  /*
   * When a mirror turns the date over, clear the old board immediately.
   *
   * Keeping the previous draw's date until its first number was published
   * contradicted the live presentation: the operator had already opened the new
   * draw. Values that changed belong to the new draw; values inherited from the
   * old one are cleared until their replacements arrive.
   */
  for (const cls of MIRROR_BACKED) {
    const c = cards[cls] as Record<string, string> | undefined;
    const prev = cache?.cards?.[cls] as Record<string, string> | undefined;
    if (!c || !prev) continue;
    if (drawHasMoved(prev, c)) cards[cls] = resetInheritedDrawFields(prev, c);
  }
  for (const cls of MIRROR_ONLY) {
    const c = cards[cls] as Record<string, string> | undefined;
    if (!c) continue;
    const prizes = [c.first_prize, c.second_prize, c.third_prize].filter((v) => v && !/^----+$/.test(v));
    if (!prizes.length) continue;
    for (let i = 1; i <= 15; i++) {
      const v = c["special-" + i];
      if (v && !/^----+$/.test(v) && prizes.includes(v)) c["special-" + i] = "----";
    }
  }
  /*
   * Grand Dragon 6D from the operator's own page as well.
   *
   * The card used to be blank unless the owner typed it, because no machine of
   * ours could read this board (15 Oct 2026). gdlotto answers now: checked
   * 16 Oct 2026, gdlotto.com and gdlotto.net return the same board - the 4D
   * board and the 6D number together, for the day's draw - so the 6D comes
   * from there with its own date, and the card can no longer wear yesterday's
   * date over today's number. A typed board still wins for the draw it was
   * typed for; it stops winning once the feed has a newer draw (see the pass
   * below, which refuses a typed board older than the card).
   */
  const liveGd6 = (gdLiveState?.six || gd?.six || null) as SixEntry;
  const liveGdJp = (gdLiveState?.jp7 || gd?.jp || {}) as Record<string, string>;
  if (gdSocketParts.six) noteSource("fourdking:gd6", "4DKing Socket 豪龙 6D", { ok: true });
  if (liveGd6?.date && drawNotOlder(liveGd6.date, (cards["table-14"] as Record<string, string> | undefined)?.date)) {
    const base = (cards["table-14"] || {}) as Record<string, string>;
    cards["table-14"] = mergeCardPayload(base, { date: liveGd6.date, six_main: liveGd6.main, ...liveGd6.subs });
  } else {
    /*
     * The operator's API is the only place the 6D comes from, and it refuses us
     * for long stretches. Rather than leave yesterday's number under yesterday's
     * date for ever, the card reads today with "----" until a real value lands -
     * the same "waiting for the draw" state the 4D board uses.
     */
    const t14 = (cards["table-14"] || {}) as Record<string, string>;
    const todayLabel = weekdayOf(today.iso);
    if (drawDay(t14.date) < drawDay(todayLabel)) {
      cards["table-14"] = {
        ...t14,
        date: todayLabel,
        six_main: "----", jp7_pool: "----", jp7_grand: "----",
        jp_letter: "----", jp_units: "----",
      };
    }
  }

  /*
   * The boards the owner typed in from the operator's own page.
   *
   * Applied last, so a typed board beats every automatic source for that card:
   * it came off the operator's page, which is the best copy there is. The order
   * the numbers are typed in is fixed per card (MANUAL_FIELDS) and shown in the
   * admin panel next to the box.
   */
  const manual = (await getSiteContent()).manual || {};
  /*
   * Perdana and HariHari 4D, typed by letter.
   *
   * Those two cards are drawn by position and carry no data-ids, but the
   * operator's board - and ours - labels the boxes A-M (special) and N-W
   * (consolation), with the 1st/2nd/3rd prize taken out of three of them. So
   * the owner types the same thing here: 1ST=, 2ND=, 3RD= and the letters.
   * The entry lands in the slot it belongs to, and only when it is not older
   * than the draw already on that slot.
   */
  for (const [key, entry] of Object.entries(manual)) {
    const m = /^(perdana|hari):(\d{2}:\d{2})$/.exec(key);
    if (!m) continue;
    const text = String((entry as { text?: string } | undefined)?.text || "");
    const lettered: Record<string, string> = {};
    for (const mm of text.matchAll(/([A-Z])\s*=\s*(\d{1,4})/g)) lettered[mm[1]] = mm[2];
    const prizeOf = (n: string) => {
      const mm = new RegExp(n + "\\s*=\\s*(\\d{1,4})", "i").exec(text);
      return mm ? mm[1] : "----";
    };
    const prize = [prizeOf("1st"), prizeOf("2nd"), prizeOf("3rd")];
    const special = [..."ABCDEFGHIJKLM"].map((L) => lettered[L] || "----");
    const cons = [..."NOPQRSTUVW"].map((L) => lettered[L] || "----");
    const hasAny = [...prize, ...special, ...cons].some((v) => /^\d{1,4}$/.test(v));
    if (!hasAny) continue;
    const typedDate = (entry as { date?: string } | undefined)?.date;
    const label = typedDate ? weekdayOf(typedDate) : weekdayOf(today.iso);
    const set: PrizeSet = { prize, special, cons, date: label, drawNo: (entry as { drawNo?: string } | undefined)?.drawNo || undefined };
    if (m[1] === "perdana") {
      const cur = perdana[m[2]];
      if (drawNotOlder(label, cur?.date)) perdana[m[2]] = set;
    } else {
      const cur: NonNullable<HariEntry> = hari[m[2]] || { set: null, six: null, jp: null };
      if (drawNotOlder(label, cur.set?.date)) hari[m[2]] = { ...cur, set };
    }
  }
  for (const [cls, entry] of Object.entries(manual)) {
    const fields = MANUAL_FIELDS[cls];
    const text = String(entry?.text || "");
    const keys = MANUAL_KEYS[cls];
    /*
     * "I=1912" targets one box, so a single cell can be corrected without
     * touching the rest of the board. A plain list of numbers still fills a card
     * in order, which is what Sports Toto's board wants.
     */
    const typed: Record<string, string> = {};
    /*
     * The admin grid sends the cell's own data-id: first_prize=1234,
     * special-1=1234, d5_number_1=12345. Those names are longer than the
     * short aliases, and Toto's d5_/d6_ keys were being dropped entirely -
     * the board was saved but never applied. Read the data-id form for every
     * card first, regardless of whether it also has short aliases.
     */
    for (const m of text.matchAll(/([A-Za-z][A-Za-z0-9_-]{0,48})\s*[:=]\s*(\d{1,7})/g)) {
      if (/^[A-Z0-9]{1,3}$/.test(m[1])) continue;   // S1 / C1 / A are mapped below
      typed[m[1]] = m[2];
    }
    /*
     * Short aliases still work: S1 / C1 / A-W / 1ST / 2ND / 3RD / 6D.
     */
    if (keys) {
      for (const m of text.matchAll(/([A-Za-z0-9]{1,3})\s*[:=]\s*(\d{1,6})/g)) {
        const id = keys[m[1].toUpperCase()];
        /*
         * The short alias must not overwrite a value the box name already
         * provided. A board saved as "6D=117749 ... six_main=785527" holds the
         * old short form and the new exact one, and the short form used to win
         * simply by being read last - so the card kept the old 6D.
         */
        if (id && typed[id] === undefined) typed[id] = m[2];
      }
    }
    /*
     * Everything the two passes above could not read, read as plain text.
     *
     * They only accept digits, so a letter ("jp_letter=B"), a money figure
     * ("jp_pool=USD 1,741,072.81"), a status ("first_jackpot_status=Partially
     * Won") or a star pattern ("d6_first_number_2=85463*") was silently dropped
     * and the cell on the card stayed empty. This fills any box that earlier
     * passes did not, and never overwrites one they did.
     */
    for (const line of text.split(/\r?\n/)) {
      const m = /^\s*([A-Za-z][A-Za-z0-9_-]{0,48})\s*[:=]\s*(.+?)\s*$/.exec(line);
      if (!m) continue;
      if (/^[A-Z0-9]{1,3}$/.test(m[1])) continue; // short aliases handled above
      if (typed[m[1]] === undefined) typed[m[1]] = m[2];
    }
    /*
     * "1st = D 2890" - the operator prints the prize letter in front of the
     * number, so the digit reader above saw "D" and skipped the line. Take the
     * number at the end.
     */
    for (const m of text.matchAll(/^\s*(1st|2nd|3rd)\s*[:=]\s*([A-W])?\s*(\d{1,4})\s*$/gim)) {
      const ord = m[1].toLowerCase() as "1st" | "2nd" | "3rd";
      const id = { "1st": "first_prize", "2nd": "second_prize", "3rd": "third_prize" }[ord];
      const which = { "1st": 1, "2nd": 2, "3rd": 3 }[ord];
      if (id && typed[id] === undefined) typed[id] = m[3];
      /* "1st = D 2890" - remember the booth so the card can print "D 2890". */
      if (m[2] && typed["__prizeLetter" + which] === undefined) typed["__prizeLetter" + which] = m[2].toUpperCase();
    }
    /*
     * A plain list of numbers still fills a card in order, but only when no
     * named cell was given.
     */
    if (!Object.keys(typed).length && fields) {
      const nums = text.split(/[^0-9]+/).filter((v) => /^\d{1,6}$/.test(v));
      fields.forEach((id, i) => { if (i < nums.length) typed[id] = nums[i]; });
    }
    /*
     * The 6D board is a single number, so typing it bare is the natural thing
     * to do: accept "117749" exactly as readily as "6D=117749".
     */
    if (!Object.keys(typed).length && cls === "table-14") {
      const bare = text.match(/\d{6,7}/);
      if (bare) typed.six_main = bare[0].slice(0, 6);
    }
    /*
     * The 6D card's own figures, typed the way they are printed.
     *
     * The generic reader above only accepts bare digits, so "JPPOOL=USD
     * 6,644,162.00" lost its currency and its commas, and "JPGRAND=153816 + 7"
     * or "JPLETTER=B" were dropped completely. Each of the four has its own
     * shape, so each is read on its own here.
     */
    /*
     * Both Grand Dragon cards carry a jackpot block: the 4D board (table-13)
     * has "Jackpot Pool / 积宝字母 / 中奖注数" underneath its numbers, and the 6D
     * board (table-14) has the 6+1D figures. The same four boxes exist on each,
     * so they are read for both.
     */
    if (cls === "table-13" || cls === "table-14") {
      /*
       * The 4D card prints this block from jp4_pool / jp4_letter / jp4_units.
       * The 6D card uses jp7_pool and jp7_grand. Typed aliases are normalised
       * below so only ids that exist on the rendered card leave this function.
       */
      const pool = /(?:jppool|jp7_pool|jp_pool|jp4_pool)\s*[:=]\s*(?:usd|rm)?\s*([\d,]+(?:\.\d+)?)/i.exec(text);
      if (pool) {
        const n = Number(pool[1].replace(/,/g, ""));
        if (Number.isFinite(n) && n > 0) {
          const money = "USD " + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
          if (cls === "table-13") typed.jp4_pool = money;
          else typed.jp7_pool = money;
        }
      }
      const grand = /(?:jpgrand|jp7_grand)\s*[:=]\s*([0-9]{1,6}\s*\+\s*[0-9])/i.exec(text);
      if (grand) typed.jp7_grand = grand[1].replace(/\s+/g, " ");
      const letter = /(?:jpletter|jp_letter|jp4_letter)\s*[:=]\s*([A-M])\b/i.exec(text);
      if (letter && cls === "table-13") typed.jp4_letter = letter[1].toUpperCase();
      const units = /(?:jpunits|jp_units|jp4_units)\s*[:=]\s*([\d,]+)/i.exec(text);
      if (units && cls === "table-13") typed.jp4_units = units[1].replace(/,/g, "");
    }
    if (cls === "table-13") {
      if (!typed.jp4_pool && typed.jp_pool) typed.jp4_pool = typed.jp_pool;
      for (const key of ["jp_pool", "jp7_pool", "jp_letter", "jp_units"]) delete typed[key];
    }
    if (cls === "table-14") {
      if (!typed.jp7_pool && typed.jp_pool) typed.jp7_pool = typed.jp_pool;
      for (const key of ["jp_pool", "jp_letter", "jp_units"]) delete typed[key];
    }
    /*
     * Perdana's 4D Jackpot card, same treatment.
     *
     * "jp4_pool=17410726.81" used to be cut to seven digits by the generic
     * reader and "jp4_letter=B" was dropped outright, because that reader only
     * takes numbers.
     */
    if (cls === "table-16") {
      const pool = /(?:pool4|jp4_pool)\s*[:=]\s*(?:usd|rm)?\s*([\d,]+(?:\.\d+)?)/i.exec(text);
      if (pool) {
        const n = Number(pool[1].replace(/,/g, ""));
        if (Number.isFinite(n) && n > 0) {
          typed.jp4_pool = "USD " + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        }
      }
      const letter = /(?:letter4|jp4_letter)\s*[:=]\s*([A-Z])\b/i.exec(text);
      if (letter) typed.jp4_letter = letter[1].toUpperCase();
      const units = /(?:units4|jp4_units)\s*[:=]\s*([\d,]+)/i.exec(text);
      if (units) typed.jp4_units = units[1].replace(/,/g, "");
    }
    if (!Object.keys(typed).length) continue;
    /*
     * A typed board is only used while the card has not moved past it.
     *
     * Without this, one evening's entry would sit on the card for ever: the
     * automatic source has the newer draw but the typed copy was applied last,
     * so the card would keep showing last night's numbers under last night's
     * date (found 15 Oct 2026, before the owner had typed anything). Once the
     * card has a newer draw the typed copy is simply ignored - paste again and
     * it takes over once more.
     */
    const typedDay = entry.date ? dayScore(weekdayOf(entry.date)) : 0;
    const cardDay = dayScore((cards[cls] as Record<string, string> | undefined)?.date);
    if (typedDay && cardDay && typedDay < cardDay) continue;
    /*
     * Toto 5D/6D: the operator prints the 4th-6th (and 2nd-5th) as slices of
     * the first number. Derive them here too, so a board typed with only
     * d5_number_1 / d6_number_1 is still complete on the card.
     */
    if (cls === "table-7") {
      const five = String(typed["d5_number_1"] || "").trim();
      if (/^\d{5}$/.test(five)) {
        typed["d5_number_4"] = five.slice(-4);
        typed["d5_number_5"] = five.slice(-3);
        typed["d5_number_6"] = five.slice(-2);
      }
      const six = String(typed["d6_number_1"] || "").trim();
      if (/^\d{6}$/.test(six)) {
        for (const n of [2, 3, 4, 5]) {
          typed["d6_first_number_" + n] = six.slice(0, 7 - n) + "*".repeat(n - 1);
          typed["d6_second_number_" + n] = "*".repeat(n - 1) + six.slice(n - 1);
        }
      }
    }
    const next: Record<string, string> = { ...(cards[cls] || {}) };
    if (entry.date) {
      const label = weekdayOf(entry.date);
      /*
       * Only a typing for a NEWER draw clears the board. It used to clear
       * whenever the label merely differed - including when the card had no
       * date yet - so a correction for the same evening wiped every special and
       * consolation the automatic feed had just filled (reported 19 Oct 2026).
       */
      const typedDay = dayScore(label);
      const cardDay = dayScore(next.date);
      if (typedDay && cardDay && typedDay > cardDay) {
        for (const id of MANUAL_CLEAR[cls] || []) next[id] = "----";
      }
      next.date = label;
    }
    if (entry.drawNo) next.draw_no = String(entry.drawNo).trim();
    Object.assign(next, typed);
    if (cls === "table-14" && /^\d{6}$/.test(typed.six_main || "")) {
      const six = typed.six_main;
      for (const k of [5, 4, 3, 2]) {
        next["six_" + k + "a"] = six.slice(0, k);
        next["six_" + k + "b"] = six.slice(-k);
      }
    }
    cards[cls] = next;
    noteSource("manual:" + cls, "手动输入 " + cls, { ok: true });
  }
  /*
   * When nothing has a 6D figure, the card KEEPS the last one it showed.
   *
   * It used to be blanked here, so one refused read emptied the card and left
   * the owner staring at "----" all evening (reported 19 Oct 2026). Keeping the
   * previous board means a refused feed costs freshness, never a blank - and the
   * date on the card is still the date that board belongs to, so nothing is
   * passed off as today's.
   */

  /*
   * The three main prizes are ALWAYS three different numbers in a real draw.
   *
   * While a draw is being revealed the feeds sometimes push the first number
   * they have into all three prize cells - Magnum showed 2306 as 1st, 2nd and
   * 3rd at 19:21 on 04-10-2026, then corrected itself a minute later. We were
   * passing that straight through, so the app showed a result that cannot
   * happen.
   *
   * A repeated prize therefore means "this board is not finished yet", and the
   * three cells are held blank rather than showing a number that may be wrong.
   * They fill in the moment the real values differ. Checked for every game: a
   * draw never repeats a number across 1st, 2nd and 3rd.
   */
  for (const cls of MIRROR_ONLY) {
    const c = cards[cls] as Record<string, string> | undefined;
    if (!c) continue;
    const p = [c.first_prize, c.second_prize, c.third_prize];
    const real = p.filter((v) => v && !/^----+$/.test(v));
    if (real.length >= 2 && new Set(real).size < real.length) {
      c.first_prize = "----";
      c.second_prize = "----";
      c.third_prize = "----";
    }
  }
  /*
   * Grand Dragon prints its prizes as the booth plus the number: "D 2890".
   *
   * The number came up in one of the lettered special boxes (A-M), and the
   * operator writes that letter in front of the prize while blanking the box it
   * came from. The card was showing the bare number, so a player could not tell
   * which booth it belonged to (reported 19 Oct 2026). The letter is taken from
   * the board itself first - a box still holding that number - and otherwise
   * from the letter the operator published beside the prize.
   *
   * Done after the duplicate check above, which compares bare numbers: adding
   * the letter first would have hidden a genuinely repeated prize.
   */
  {
    const g13 = cards["table-13"] as Record<string, string> | undefined;
    if (g13) {
      /*
       * A blank booth is data, not "no news".
       *
       * Grand Dragon blanks the three boxes whose numbers became 1st/2nd/3rd.
       * Leaving those keys out let the phone keep whatever it had shown before
       * (the previous draw's number sat in B and E all evening - reported
       * 19 Oct 2026). Once the board carries any number, the empty boxes are
       * written as "----" so the card is cleared with it.
       */
      const anyShown = [...Array.from({ length: 13 }, (_, i) => g13["special-" + (i + 1)]),
        ...Array.from({ length: 10 }, (_, i) => g13["consolation-" + (i + 1)]),
        g13.first_prize, g13.second_prize, g13.third_prize]
        // "E 9162" counts as a number on the board just as "9162" does.
        .some((v) => /\d{3,}/.test(String(v || "").trim()));
      if (anyShown) {
        for (let i = 1; i <= 13; i++) {
          if (g13["special-" + i] === undefined || String(g13["special-" + i]).trim() === "") g13["special-" + i] = "----";
        }
        for (let i = 1; i <= 10; i++) {
          if (g13["consolation-" + i] === undefined || String(g13["consolation-" + i]).trim() === "") g13["consolation-" + i] = "----";
        }
      // The card prints its date as "20-10-2026 (Tue)", not ISO.
      } else if (/^\d{2}-\d{2}-\d{4}/.test(String(g13.date || "").trim())) {
        /*
         * The mirror has rolled to today's date but not a single number is out
         * yet. Publishing that card would put today's date over yesterday's
         * numbers on the phone (reported 20 Oct 2026, right after the 19:00
         * open). Every box is written as "----" so the phone clears yesterday
         * and shows today as pending until the first number lands.
         */
        g13.first_prize = "----";
        g13.second_prize = "----";
        g13.third_prize = "----";
        for (let i = 1; i <= 13; i++) g13["special-" + i] = "----";
        for (let i = 1; i <= 10; i++) g13["consolation-" + i] = "----";
      }
      if (gdBooths.iso !== today.iso) gdBooths = { iso: today.iso, map: {} };
      let learned = false;
      for (let i = 1; i <= 13; i++) {
        const v = String(g13["special-" + i] || "").trim();
        if (/^\d{4}$/.test(v) && gdBooths.map["special-" + i] !== v) {
          gdBooths.map["special-" + i] = v;
          learned = true;
        }
      }
      if (learned) saveGdBooths();
    }
  }
  for (const cls of ["table-13", "table-14"]) {
    const c = cards[cls] as Record<string, string> | undefined;
    if (!c) continue;
    const ids = ["first_prize", "second_prize", "third_prize"];
    ids.forEach((id, i) => {
      const raw = String(c[id] || "").trim();
      if (!/^\d{4}$/.test(raw)) return;                 // already has a letter, or empty
      let letter = String(c["__prizeLetter" + (i + 1)] || "").trim().toUpperCase();
      if (!/^[A-W]$/.test(letter)) {
        const idx = [..."ABCDEFGHIJKLM"].findIndex((_, j) => String(c["special-" + (j + 1)] || "").trim() === raw);
        letter = idx >= 0 ? "ABCDEFGHIJKLM"[idx] : "";
      }
      // The booth it was seen in before the mirror blanked it.
      if (!letter) {
        const seen = Object.entries(gdBooths.map).find(([, v]) => v === raw);
        letter = seen ? "ABCDEFGHIJKLM"[Number(seen[0].replace("special-", "")) - 1] || "" : "";
      }
      if (letter) c[id] = letter + " " + raw;
    });
  }

  /*
   * A draw never repeats a number INSIDE the same grid.
   *
   * Several feeds publish thirteen special numbers into a fifteen-cell grid and
   * leave the last one sitting in the spare cell too - Sports Toto 4D showed
   * 9184 in both cell 13 and cell 14 on 04-10-2026, exactly the fault Grand
   * Dragon and Nine Lotto had. That fix named only those two games, which is
   * why it came back on a third.
   *
   * This runs for EVERY card instead. The first occurrence is kept and the
   * repeat is blanked: if the value genuinely belongs in that slot it stays, and
   * if the feed was one cell out the duplicate disappears rather than showing
   * twice. Same rule for the consolation row.
   */
  for (const cls of MIRROR_ONLY) {
    const c = cards[cls] as Record<string, string> | undefined;
    if (!c) continue;
    for (const [prefix, count] of [["special-", 15], ["consolation-", 10]] as [string, number][]) {
      const seenNums = new Set<string>();
      for (let i = 1; i <= count; i++) {
        const k = prefix + i;
        const v = c[k];
        if (!v || /^----+$/.test(v)) continue;
        if (seenNums.has(v)) c[k] = "----";
        else seenNums.add(v);
      }
    }
  }

  /*
   * A cell in these grids holds a four-digit number or nothing at all.
   *
   * Sports Toto marks its empty special cells with "****", and that was landing
   * on the card as though it were one of the winning numbers (reported 4 Oct
   * 2026). Anything that is not a number is blanked here, so the card shows the
   * same empty cell the operator does. Only the mirror-fed cards are touched -
   * an operator's own board is never rewritten.
   */
  for (const cls of MIRROR_ONLY) {
    const c = cards[cls] as Record<string, string> | undefined;
    if (!c) continue;
    for (const [prefix, count] of [["special-", 15], ["consolation-", 10]] as [string, number][]) {
      for (let i = 1; i <= count; i++) {
        const k = prefix + i;
        const v = c[k];
        if (!v || /^----+$/.test(v)) continue;
        if (!/^\d{3,4}$/.test(v.trim())) c[k] = "----";
      }
    }
  }

  /*
   * Magnum draws its 1st, 2nd and 3rd prizes OUT of the thirteen special
   * numbers, and the operator's own board leaves those three positions empty.
   * The mirror can still show the number sitting in the grid beside the prize -
   * the "same number twice" report - and so does the card whenever Magnum's own
   * (4-second, no-retry) feed happens to be slow, because the blank the feed
   * sends is refused by the "never blank a known number" rule.
   *
   * So the rule is applied to the finished card instead, whichever source
   * supplied the numbers: a special cell holding one of the three prizes IS the
   * cell that prize was drawn from and is cleared. Only the first match per
   * prize, so a genuinely repeated special is never thrown away.
   */
  {
    const c = cards["table-1"] as Record<string, string> | undefined;
    if (c) {
      /*
       * During the live draw the mirror has repeatedly copied column 12 into
       * column 13 while the operator still has S13 blank. Legitimate duplicate
       * numbers elsewhere in Magnum's grid are preserved; only this known
       * adjacent copy is refused.
       */
      if (c["special-13"] && c["special-13"] === c["special-12"]) c["special-13"] = "----";
      for (const k of ["first_prize", "second_prize", "third_prize"]) {
        const won = (c[k] || "").trim();
        if (!/^\d{4}$/.test(won)) continue;
        for (let i = 1; i <= 13; i++) {
          const cell = "special-" + i;
          if ((c[cell] || "").trim() === won) { c[cell] = "----"; break; }
        }
      }
    }
  }

  /*
   * Sports Toto also draws its three main prizes out of the thirteen special
   * cells. The live feed marks those cells with "****" until the top prizes are
   * picked, then some mirrors repeat the chosen numbers in both rows. Clear the
   * matching special cells once so the card shows the same three holes as the
   * operator.
   */
  {
    const c = cards["table-6"] as Record<string, string> | undefined;
    if (c) {
      const seen = new Set<string>();
      for (let i = 1; i <= 15; i++) {
        const key = "special-" + i;
        const value = String(c[key] || "").trim();
        if (i > 13 || !/^\d{4}$/.test(value) || seen.has(value)) {
          c[key] = "----";
          continue;
        }
        seen.add(value);
      }
      for (const k of ["first_prize", "second_prize", "third_prize"]) {
        const won = (c[k] || "").trim();
        if (!/^\d{4}$/.test(won)) continue;
        for (let i = 1; i <= 13; i++) {
          const cell = "special-" + i;
          if ((c[cell] || "").trim() === won) { c[cell] = "----"; break; }
        }
      }
    }
  }

  /*
   * Final draw-rollover guard for every live card.
   *
   * All writers above may have contributed fields. Once the date or draw number
   * moves, any field still equal to the previous draw (or absent from the new
   * payload) is the old result and must not survive under the new heading.
   * This covers 4D, 3D, 5D/6D, jackpot and Lotto fields without maintaining a
   * second per-game list.
   */
  if (cache?.cards) {
    for (const [cls, vals] of Object.entries(cards)) {
      const before = cache.cards[cls];
      if (before && drawHasMoved(before, vals)) cards[cls] = resetInheritedDrawFields(before, vals);
    }
  }

  /*
   * Perdana and HariHari keep their 4D rows in prize sets rather than card
   * values. Apply the same roll-over rule there, including their 6D and jackpot
   * blocks, so the new date never appears above the previous draw's numbers.
   */
  if (cache) {
    for (const t of ["15:30", "19:30"]) {
      const pBefore = cache.perdana?.[t], pNow = perdana[t];
      if (pBefore && pNow && drawHasMoved(pBefore, pNow)) perdana[t] = resetPrizeSet(pBefore, pNow);
      const hBefore = cache.hari?.[t], hNow = hari[t];
      if (hBefore?.set && hNow?.set && drawHasMoved(hBefore.set, hNow.set)) {
        hari[t] = {
          ...hNow,
          set: resetPrizeSet(hBefore.set, hNow.set),
          six: hBefore.six && hNow.six ? resetSix(hBefore.six, hNow.six) : hNow.six,
          jp: hBefore.jp && hNow.jp ? resetInheritedMap(hBefore.jp, hNow.jp) : hNow.jp,
        };
      }
    }
  }

  const gdjp7 = Object.keys(liveGdJp).length
    ? Object.fromEntries(Object.entries(liveGdJp).filter(([key]) => key === "jp7_pool" || key === "jp7_grand"))
    : null;
  assertCardBindings(cards);
  const snap: Snapshot = {
    at: Date.now(), cards, perdana,
    hari,
    gd6: liveGd6, gdjp7, nine6: nineOfficial.six, nineJp: nineOfficial.jp,
  };
  // Store any source that just changed state (one write per change, not one per
  // rebuild - this runs every few seconds).
  /*
   * Recorded after the answer is sent. It only does anything when a source has
   * just changed state, and on those cycles it was putting a Firestore round
   * trip in front of the numbers - measured as part of every rebuild.
   */
  if (process.env.NEXT_PHASE !== "phase-production-build") {
    void flushSourceHealth();
  }
  cache = snap;
  /*
   * Keep a copy of every settled board in the app's own history store. The
   * past-results page reads this copy first, so an unrelated results website
   * going down cannot erase the dates this app has already captured.
   */
  if (process.env.NEXT_PHASE !== "phase-production-build") {
    void archiveLiveSnapshot(snap);
  }
  return snap;
}

/**
 * Cached snapshot.
 *
 * A stale copy is handed over straight away and refreshed in the background.
 * Waiting for the rebuild blocked every page render for 2-3 seconds whenever
 * the 5 second TTL had lapsed - which, on a server that only wakes when
 * someone opens the app, was most page loads. The numbers are still refreshed
 * just as often; they are simply never made to hold up the page.
 */
/**
 * @param opts.wait  Wait for a fresh build when the cached copy is older than
 *   the freshness limit. The data endpoints the phone polls every few seconds
 *   pass true so they always answer with current numbers. Page renders pass
 *   false (the default) and take whatever is cached: waiting there was making
 *   the app take 5.6 seconds just to receive its HTML, and the page corrects
 *   itself a second later anyway from the polling endpoint.
 */
export async function getSnapshot(opts: { wait?: boolean; force?: boolean } = {}): Promise<Snapshot> {
  startWarmer();
  const cached = cache;
  if (!opts.force && cached && Date.now() - cached.at < FRESH_MS) return cached;
  const usable = cached && Object.keys(cached.cards || {}).length > 0;
  const age = cached ? Date.now() - cached.at : Number.POSITIVE_INFINITY;
  // Page renders (wait: false) still take a copy up to MAX_STALE_MS old and
  // refresh behind it. Blocking a render on a rebuild once made the homepage
  // take 11 seconds to open, which is worse than a number that is a second late.
  if (!opts.wait && cached && usable && age < MAX_STALE_MS) {
    void rebuildOnce().catch(() => {});
    return cached;
  }
  // Polling endpoints wait: a copy older than FRESH_MS is not worth sending.
  try {
    return await within(
      rebuildOnce(),
      SNAPSHOT_WAIT_MS,
      "snapshot refresh timed out"
    );
  }
  catch (e) {
    // A failed sweep must not turn into a blank page - keep the last good copy.
    if (cached && usable) return cached;
    throw e;
  }
}

/** A snapshot with no numbers in it, for a render that has nothing cached yet. */
function emptySnapshot(): Snapshot {
  return { at: 0, cards: {}, perdana: {}, hari: {} } as Snapshot;
}

/**
 * The copy a page render may use.
 *
 * It NEVER waits at runtime. A render that did wait had to run the whole sweep
 * of ~13 upstream pages before it could send its first byte, so tapping the app
 * icon sat on the splash for 1-5 seconds (measured 11 Oct 2026: 5.29s, 3.11s,
 * 2.85s, 2.35s, 1.29s, 0.87s on six requests in a row, every one of them a
 * cache MISS). Whatever is in memory goes into the HTML and the page corrects
 * itself from /api/home-live a moment later - which is exactly what the boot
 * script and the live-pending mask are for.
 *
 * The build is the one place that still waits: the pre-rendered HTML is what a
 * search engine reads, so it has to carry the numbers.
 */
export async function getSnapshotForRender(): Promise<Snapshot> {
  const cached = cache;
  if (cached && Object.keys(cached.cards || {}).length > 0) {
    // The page's first /api/home-live poll starts the warmer. Starting or
    // rebuilding it here attaches no-store upstream reads to a statically
    // rendered route, which makes Next switch that route to dynamic at runtime.
    return cached;
  }
  if (process.env.NEXT_PHASE === "phase-production-build") return await rebuildOnce();
  // Nothing cached: hand over an empty snapshot, build for the next request.
  return emptySnapshot();
}

export function startWarmer() {
  if (warmer) return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  warmer = setInterval(() => {
    if (inflight && inflightStarted && Date.now() - inflightStarted > SNAPSHOT_BUILD_LIMIT_MS) {
      console.error("snapshot build exceeded 45 seconds; restarting service");
      process.exit(1);
    }
    void rebuildOnce().catch(() => {});
  }, SNAPSHOT_TTL);
  (warmer as unknown as { unref?: () => void }).unref?.();
}
