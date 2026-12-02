import { NextRequest, NextResponse } from "next/server";
import { PAST_DATES, getPastEntry } from "../../../components/sites/mkt88/app/past-data";
import { toLocal } from "../../../components/sites/mkt88/app/site-paths";
import deepRaw from "../../../lib/deep-past.json";
import gdNinePastRaw from "../../../lib/gd-nine-past.json";
import { DEEP_CARDS } from "../../../lib/deep-past-cards";
import {
  DB, PRIZE_NAMES, hitsFromDbMany, hitsFromHtmlMany, regionOf,
  fmtIso, todayIso, epochDay, isoFromEpoch, type PrizeName, type RawHit,
} from "../../../components/sites/mkt88/app/number-history/engine";
import { getSnapshotForRender } from "../../../lib/live-snapshot";
import { fetchTextLimited } from "../../../lib/safe-fetch.mjs";
import { takeRateLimit } from "../../../lib/request-security.mjs";

export const dynamic = "force-dynamic";

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";
const ALLOWED_HOSTS = new Set(["live4dresult.net", "www.live4dresult.net"]);
const SG_LOGO = "/sites/mkt88/app/logo_singapore4d.png";
const IMG = "/sites/mkt88/app/theme-assets/images/";

/*
 * Logo for a result that carries no path of its own.
 *
 * Hits built from the local snapshots arrive without a logo - Nine Lotto is the
 * one people search most - so the number-history page showed a bare "4D" tile
 * instead of the game's mark. This maps the game NAME to its logo and covers
 * every game the page can list, including the three the deep archive names but
 * the card table never did (Grand Dragon, Perdana, Lucky HariHari).
 */
const NINELOTTO_LOGO = IMG + "logo_ninelotto.png?v=1";
const LOGO_BY_NAME: [RegExp, string][] = [
  [/nine\s*lotto/i, NINELOTTO_LOGO],
  [/grand\s*dragon/i, IMG + "logo_granddragon.jpg?v=1"],
  [/perdana/i, IMG + "logo_perdana.jpg?v=1"],
  [/hari\s*hari|harihari/i, IMG + "logo_harihari.jpg?v=1"],
  [/sabah/i, IMG + "logo_sabah88.gif?v=1"],
  [/sandakan|stc/i, IMG + "logo_stc4d.gif?v=1"],
  [/cash\s*sweep/i, IMG + "logo_cashsweep.gif?v=1"],
  [/da\s*ma\s*cai|damacai/i, IMG + "logo_damacai.gif?v=1"],
  [/toto/i, IMG + "logo_toto.gif?v=1"],
  [/singapore/i, SG_LOGO],
  [/magnum/i, IMG + "logo_magnum.gif?v=1"],
];
function logoForGame(game: string): string {
  for (const [re, path] of LOGO_BY_NAME) if (re.test(game || "")) return path;
  return "";
}

const SNAPSHOT_GAMES: Record<string, string> = {
  "table-1": "Magnum 4D",
  "table-4": "Da Ma Cai 1+3D",
  "table-6": "SportsToto 4D",
  "table-8": "Sandakan 4D",
  "table-9": "Special CashSweep 4D",
  "table-10": "Sabah 88 4D",
  "table-11": "Singapore 4D",
  "table-13": "Grand Dragon 4D",
  "table-17": "Nine Lotto",
};

function snapshotCardHits(cards: Record<string, Record<string, string>>, nums: Set<string>): RawHit[] {
  const out: RawHit[] = [];
  for (const [table, game] of Object.entries(SNAPSHOT_GAMES)) {
    const card = cards[table];
    if (!card?.date) continue;
    const match = /(\d{2})-(\d{2})-(\d{4})/.exec(card.date);
    if (!match) continue;
    const date = `${match[3]}-${match[2]}-${match[1]}`;
    const day = epochDay(date);
    for (const [key, value] of Object.entries(card)) {
      if (!nums.has(value)) continue;
      let prize: PrizeName | null = null;
      if (key === "first_prize") prize = "1st";
      else if (key === "second_prize") prize = "2nd";
      else if (key === "third_prize") prize = "3rd";
      else if (/^special-(?:[1-9]|1[0-5])$/.test(key)) prize = "Special";
      else if (/^consolation-(?:\d|10)$/.test(key)) prize = "Consolation";
      if (prize) out.push({ num: value, date, day, game, logo: "", table, prize });
    }
  }
  return out;
}

function snapshotSetHits(
  sets: Record<string, { prize?: string[]; special?: string[]; cons?: string[]; date?: string } | null>,
  game: string,
  table: string,
  nums: Set<string>
): RawHit[] {
  const out: RawHit[] = [];
  for (const set of Object.values(sets)) {
    const match = /(\d{2})-(\d{2})-(\d{4})/.exec(set?.date || "");
    if (!set || !match) continue;
    const date = `${match[3]}-${match[2]}-${match[1]}`;
    const day = epochDay(date);
    const rows: [string | undefined, PrizeName][] = [
      [set.prize?.[0], "1st"], [set.prize?.[1], "2nd"], [set.prize?.[2], "3rd"],
      ...(set.special || []).map((value) => [value, "Special"] as [string, PrizeName]),
      ...(set.cons || []).map((value) => [value, "Consolation"] as [string, PrizeName]),
    ];
    for (const [value, prize] of rows) {
      if (value && nums.has(value)) out.push({ num: value, date, day, game, logo: "", table, prize });
    }
  }
  return out;
}

/** The app's own Grand Dragon / Nine Lotto archive, keyed by ISO date. */
function bundledKhHits(nums: Set<string>): RawHit[] {
  const out: RawHit[] = [];
  const bundle = gdNinePastRaw as unknown as Record<string, {
    gd?: { prize?: string[]; special?: string[]; cons?: string[] } | null;
    nine?: { prize?: string[]; special?: string[]; cons?: string[] } | null;
  }>;
  const games = [
    ["gd", "Grand Dragon 4D", "table-13"],
    ["nine", "Nine Lotto", "table-17"],
  ] as const;
  for (const [date, record] of Object.entries(bundle)) {
    const day = epochDay(date);
    for (const [key, game, table] of games) {
      const set = record[key];
      if (!set) continue;
      const rows: [string | undefined, PrizeName][] = [
        [set.prize?.[0], "1st"], [set.prize?.[1], "2nd"], [set.prize?.[2], "3rd"],
        ...(set.special || []).map((value) => [value, "Special"] as [string, PrizeName]),
        ...(set.cons || []).map((value) => [value, "Consolation"] as [string, PrizeName]),
      ];
      for (const [value, prize] of rows) {
        if (value && nums.has(value)) out.push({ num: value, date, day, game, logo: "", table, prize });
      }
    }
  }
  return out;
}

/**
 * Names that differ only in how a source spells the game.
 *
 * The history archive files Nine Lotto's 4D board as "Nine Lotto 4D" while
 * the live page prints "Nine Lotto"; both name the same draw, so the dedupe
 * key put today's Nine Lotto result on two rows - one under each spelling
 * (reported 12 Oct 2026). The 6D board is a different draw and is filed as
 * "Nine Lotto 6D", so only the bare 4D spelling is folded in.
 */
const GAME_ALIASES: Record<string, string> = { "Nine Lotto 4D": "Nine Lotto" };
const MAX_NUMS = 60;

/** Ten minutes: one upstream fetch per date, reused by every lookup. */
const PAGE_TTL = 10 * 60 * 1000;
const LIVE_TTL = 30 * 1000;
const PAGE_TIMEOUT_MS = 12 * 1000;
/** Big enough to hold the whole un-archived window plus the homepage. */
const PAGE_CACHE_MAX = 90;

const pageCache = new Map<string, { at: number; html: string }>();
const pageInflight = new Map<string, Promise<string>>();

/**
 * Finished answers, keyed by the numbers asked for.
 *
 * A search is the same question over and over: Single, then Pau, then
 * Reverse all overlap, people retype the same number, and the newest draws
 * only change every few days. Answering a repeat from here takes no work at
 * all instead of walking the whole archive again.
 */
const ANSWER_TTL = 5 * 60 * 1000;
const ANSWER_CACHE_MAX = 400;
const answerCache = new Map<string, { at: number; body: Record<string, unknown> }>();

/**
 * A day that has already been drawn never changes, so its page is worth
 * keeping far longer than the homepage. The stored archive falls further
 * behind every day it is not rebuilt, and each missing day is one more page
 * a search has to read - this stops that from being paid over and over.
 */
const DAY_TTL = 24 * 60 * 60 * 1000;
async function fetchHtml(url: string, ttl: number = PAGE_TTL): Promise<string> {
  const hit = pageCache.get(url);
  if (hit && Date.now() - hit.at < ttl) return hit.html;
  const pending = pageInflight.get(url);
  if (pending) return pending;
  const request = (async () => {
    try {
      const fetched = await fetchTextLimited(url, {
        allowedHosts: ALLOWED_HOSTS,
        headers: { "User-Agent": UA, Accept: "*/*" },
        maxBytes: 1_048_576,
        timeoutMs: PAGE_TIMEOUT_MS,
      });
      const html = fetched.text;
      pageCache.set(url, { at: Date.now(), html });
      while (pageCache.size > PAGE_CACHE_MAX) {
        const first = pageCache.keys().next().value;
        if (!first) break;
        pageCache.delete(first);
      }
      return html;
    } catch {
      return "";
    }
  })();
  pageInflight.set(url, request);
  try {
    return await request;
  } finally {
    pageInflight.delete(url);
  }
}

/** How far back the on-demand window may reach, so a stale archive cannot
 *  turn one lookup into hundreds of upstream fetches. */
const GAP_LIMIT_DAYS = 120;

/** Dates the offline archive cannot answer for: its own last day backwards. */
function gapDates(today: string): string[] {
  const todayDay = epochDay(today);
  const from = Math.max(epochDay(DB.meta.to) + 1, todayDay - GAP_LIMIT_DAYS);
  const out: string[] = [];
  for (let d = from; d <= todayDay; d++) out.push(isoFromEpoch(d));
  return out;
}

type DeepGame = { n: string; d: string; dn: string; p: [string, string][]; g: [string, string[]][] };
const DEEP = deepRaw as unknown as Record<string, Record<string, DeepGame>>;

/** Deep archive game key -> the card that names, logos and files it. */
const DEEP_DEF: Record<string, { table: string; logo: string; name: string }> = {};
for (const list of Object.values(DEEP_CARDS)) {
  for (const c of list) if (!DEEP_DEF[c.key]) DEEP_DEF[c.key] = { table: c.table, logo: c.logo, name: c.name };
}

const DEEP_PRIZE_RE = /^\s*(1st|2nd|3rd)\b/i;
const DEEP_GROUP_RE = /^\s*(Special|Consolation)\b/i;

/** The date printed on the draw, falling back to the day it is filed under. */
function deepIso(label: string, key: string): string {
  const m = /(\d{2})-(\d{2})-(\d{4})/.exec(label || "");
  if (m) return m[3] + "-" + m[2] + "-" + m[1];
  return /^\d{4}-\d{2}-\d{2}$/.test(key) ? key : "";
}

/**
 * The stored deep archive the game pages already show (2021-09-15 ..
 * 2022-04-20). Number History never looked at it, so every draw in that window
 * - for example Da Ma Cai 6966 on 22-09-2021 - was missing. Only 4-digit
 * prizes count here; the 3D / 5D / 6D rows on the same cards are not 4D draws.
 */
function hitsFromDeepMany(nums: Set<string>): RawHit[] {
  const out: RawHit[] = [];
  for (const [key, games] of Object.entries(DEEP)) {
    for (const [gameKey, g] of Object.entries(games)) {
      const date = deepIso(g.d, key);
      if (!date) continue;
      const day = epochDay(date);
      const def = DEEP_DEF[gameKey];
      const game = def ? def.name : g.n;
      const logo = def ? def.logo : "";
      const table = def ? def.table : "";
      for (const [label, value] of g.p || []) {
        const m = DEEP_PRIZE_RE.exec(label);
        if (m && /^\d{4}$/.test(value)) out.push({ num: value, date, day, game, logo, table, prize: PRIZE_NAMES[Number(m[1][0]) - 1] });
      }
      for (const [label, list] of g.g || []) {
        const m = DEEP_GROUP_RE.exec(label);
        if (!m) continue;
        const prize: PrizeName = /^special/i.test(m[1]) ? "Special" : "Consolation";
        for (const value of list || []) if (/^\d{4}$/.test(value)) out.push({ num: value, date, day, game, logo, table, prize });
      }
    }
  }
  return out.filter((h) => nums.has(h.num));
}

/** Run fn over items with a bounded number of requests in flight. */
async function mapLimit<T, R>(items: T[], limit: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    while (next < items.length) {
      const k = next++;
      out[k] = await fn(items[k]);
    }
  });
  await Promise.all(workers);
  return out;
}

/** Pull the requested 4-digit numbers out of ?num= / ?nums= (comma or space separated). */
function parseNums(req: NextRequest): string[] {
  const sp = req.nextUrl.searchParams;
  const parts = [...sp.getAll("num"), ...sp.getAll("nums")].join(",").split(/[,\s]+/);
  const seen = new Set<string>();
  for (const p of parts) {
    const v = p.trim();
    if (/^\d{4}$/.test(v)) seen.add(v);
    if (seen.size >= MAX_NUMS) break;
  }
  return [...seen];
}

export interface ApiMatch {
  date: string;
  game: string;
  logo: string;
  region: string;
  prize: string;
  num: string;
}

export async function GET(req: NextRequest) {
  const limit = takeRateLimit(req, "number-history", 30, 60_000);
  if (!limit.ok) {
    return NextResponse.json({ error: "too many requests" }, { status: 429, headers: { "retry-after": String(limit.retryAfter) } });
  }
  const nums = parseNums(req);
  if (!nums.length) return NextResponse.json({ nums: [], num: "", matches: [], total: 0 });
  const numSet = new Set(nums);

  const answerKey = nums.slice().sort().join(",") + ":" + Math.floor(Date.now() / LIVE_TTL);
  const remembered = answerCache.get(answerKey);
  if (remembered && Date.now() - remembered.at < ANSWER_TTL) {
    return NextResponse.json(remembered.body);
  }

  const map = new Map<string, ApiMatch>();
  // The full logo path is ~90 characters and there are only a handful of
  // games, so repeating it on every row was over half of a big answer. Send
  // each path once in `logos` and put a short key on the row instead.
  const logoKeys = new Map<string, string>();
  const logos: Record<string, string> = {};
  const logoKey = (path: string): string => {
    if (!path) return "";
    const known = logoKeys.get(path);
    if (known) return known;
    const k = String(logoKeys.size + 1);
    logoKeys.set(path, k);
    logos[k] = toLocal(path);
    return k;
  };
  /** The game's own name without the Chinese label, for comparing sources. */
  const gameKey = (name: string): string => {
    const ascii = (name || "").replace(/[^\x20-\x7e]/g, "").replace(/\s+/g, " ").trim();
    return ascii || (name || "").trim();
  };
  const canonicalGame = (name: string): string => {
    const key = gameKey(name);
    return GAME_ALIASES[key] || key;
  };
  const add = (h: RawHit) => {
    const date = fmtIso(h.date);
    /*
     * The key must not depend on how a source spells the operator.
     *
     * The deep archive files "Magnum 4D 万能" while the scraped boards carry
     * "Magnum 4D 萬能", and the Chinese suffix is only a label - the Latin part
     * names the game. Keeping the whole string in the key meant the same draw
     * was filed twice: 7896 showed as a Magnum 1st prize on 27-11-2021 on two
     * rows (reported 11 Oct 2026). Two draws of the SAME date and prize for
     * different games still stay apart, because their Latin names differ.
     */
    const key = date + "|" + canonicalGame(h.game) + "|" + h.prize + "|" + h.num;
    if (map.has(key)) return;
    // A saved path wins; otherwise fall back to the game's own mark.
    let logo = h.logo || logoForGame(h.game);
    map.set(key, { date, game: h.game, logo: logoKey(logo), region: regionOf(h.table), prize: h.prize, num: h.num });
  };

  // 0) The deep archive the game pages already show.
  for (const h of hitsFromDeepMany(numSet)) add(h);
  for (const h of bundledKhHits(numSet)) add(h);

  // 1) Offline database of archived draws (all years the source keeps).
  for (const h of hitsFromDbMany(numSet)) add(h);

  // 2) Stored local snapshots (adds games the archive omits, e.g. Nine Lotto,
  //    plus any extra Cambodia draw times captured from official pages).
  const today = todayIso();
  for (const iso of PAST_DATES) {
    if (iso > today) continue;
    const e = getPastEntry(iso);
    if (!e) continue;
    const sources = [e.html, e.khHtml].filter(Boolean) as string[];
    for (const src of sources) for (const h of hitsFromHtmlMany(src, numSet, iso)) add(h);
  }
  // The app's own live snapshot already merges every operator source. Use it
  // first for the current draw, including East Malaysia, Singapore and both
  // Cambodia draw times that the archive home page omits.
  try {
    const snapshot = await getSnapshotForRender();
    for (const h of snapshotCardHits(snapshot.cards, numSet)) add(h);
    for (const h of snapshotSetHits(snapshot.perdana, "Perdana Lottery 4D", "table-16", numSet)) add(h);
    const hariSets = Object.fromEntries(
      Object.entries(snapshot.hari).map(([slot, entry]) => [slot, entry?.set || null])
    );
    for (const h of snapshotSetHits(hariSets, "Lucky HariHari 4D", "table-15", numSet)) add(h);
  } catch {
    // The external archive pages below remain the fallback.
  }

  // 3) The current live homepage (freshly drawn numbers appear instantly).
  // 4) Every date the offline archive cannot answer for.
  //    This used to look at only the last three days, which left a hole: the
  //    archive stops at DB.meta.to, so everything drawn between that date and
  //    three days ago was missing from Number History.
  //    These two used to run one after the other, so a slow upstream page
  //    held the whole search up twice. They do not depend on each other, so
  //    ask for both at once.
  const [home, east, singapore, cambodia, pages] = await Promise.all([
    fetchHtml("https://live4dresult.net/", LIVE_TTL),
    fetchHtml("https://live4dresult.net/sabah-sarawak-4d-results/", LIVE_TTL),
    fetchHtml("https://live4dresult.net/singapore-4d-results/", LIVE_TTL),
    fetchHtml("https://live4dresult.net/cambodia-4d-results/", LIVE_TTL),
    mapLimit(gapDates(today), 6, async (d) =>
      [d, await fetchHtml("https://live4dresult.net/past-results/" + d, DAY_TTL)] as const
    ),
  ]);
  for (const live of [home, east, singapore, cambodia]) {
    if (live) for (const h of hitsFromHtmlMany(live, numSet, today)) add(h);
  }
  for (const [iso, html] of pages) {
    if (html) for (const h of hitsFromHtmlMany(html, numSet, iso)) add(h);
  }

  const matches = [...map.values()].sort((a, b) => {
    const ia = a.date.slice(6, 10) + a.date.slice(3, 5) + a.date.slice(0, 2);
    const ib = b.date.slice(6, 10) + b.date.slice(3, 5) + b.date.slice(0, 2);
    return ib.localeCompare(ia) || a.num.localeCompare(b.num) || a.game.localeCompare(b.game);
  });
  /*
   * Every row repeats the same handful of values, so each one is sent once and
   * the row carries a short key. A Pau search returns a couple of thousand rows
   * that only use a few dates, games, regions and prizes; sending them in full
   * measured 281 KB for 2373 rows, which is what made a search feel slow on a
   * phone. With the tables it is about a third of that, and the client puts the
   * values back before it renders.
   */
  const table = (pick: (m: ApiMatch) => string) => {
    const keys = new Map<string, string>();
    const values: Record<string, string> = {};
    for (const m of matches) {
      const v = pick(m);
      if (!keys.has(v)) {
        const k = String(keys.size + 1);
        keys.set(v, k);
        values[k] = v;
      }
    }
    return { keys, values };
  };
  const games = table((m) => m.game);
  const regions = table((m) => m.region);
  const prizeNames = table((m) => m.prize);
  /* The date stays on the row: almost every draw has its own, so a table of
   * them cost more than it saved. The weekday travels with it - the list shows
   * it beside the date. */
  const rows = matches.map((m) => ({
    d: m.date,
    g: games.keys.get(m.game) || "",
    l: m.logo,
    r: regions.keys.get(m.region) || "",
    p: prizeNames.keys.get(m.prize) || "",
    n: m.num,
  }));
  const perNum: Record<string, number> = {};
  for (const m of matches) perNum[m.num] = (perNum[m.num] || 0) + 1;
  const body: Record<string, unknown> = {
    nums,
    num: nums[0],
    rows,
    dict: { games: games.values, regions: regions.values, prizes: prizeNames.values },
    total: matches.length,
    perNum,
    dbDays: DB.meta.days,
    dbFrom: DB.meta.from,
    dbTo: DB.meta.to,
    dbBuilt: DB.meta.built,
    prizes: PRIZE_NAMES,
    logos,
  };
  answerCache.set(answerKey, { at: Date.now(), body });
  while (answerCache.size > ANSWER_CACHE_MAX) {
    const first = answerCache.keys().next().value;
    if (!first) break;
    answerCache.delete(first);
  }
  return NextResponse.json(body);
}
