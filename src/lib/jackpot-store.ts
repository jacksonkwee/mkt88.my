import { promises as fs } from "node:fs";
import path from "node:path";
import { firestoreGet, firestorePut, pushConfigured } from "./fcm";
import {
  normalizeJackpotFeed,
  parseStoredJackpotFeed,
  type JackpotFeed,
} from "./jackpot-feed";

const DOC = "state/jackpot";
const CACHE_MS = 30_000;
const MAX_AGE_MS = 20 * 60_000;
const PAST_FILE = process.env.MKT88_PAST_STORE || path.join(process.cwd(), "data", "past-archive.json");
const FILE = process.env.MKT88_JACKPOT_STORE || path.join(path.dirname(PAST_FILE), "jackpot-feed.json");

let cached: { at: number; feed: JackpotFeed | null } | null = null;

function fresh(feed: JackpotFeed | null): boolean {
  if (!feed) return false;
  const at = Date.parse(feed.receivedAt);
  return Number.isFinite(at) && Date.now() - at <= MAX_AGE_MS;
}

async function readFileFeed(): Promise<JackpotFeed | null> {
  try {
    return parseStoredJackpotFeed(await fs.readFile(FILE, "utf8"));
  } catch {
    return null;
  }
}

async function writeFileFeed(feed: JackpotFeed): Promise<boolean> {
  const temp = FILE + "." + process.pid + "." + Date.now() + ".tmp";
  try {
    await fs.mkdir(path.dirname(FILE), { recursive: true });
    await fs.writeFile(temp, JSON.stringify(feed), { encoding: "utf8", mode: 0o600 });
    await fs.rename(temp, FILE);
    return true;
  } catch {
    await fs.unlink(temp).catch(() => {});
    return false;
  }
}

export async function saveJackpotFeed(value: unknown): Promise<JackpotFeed | null> {
  const feed = normalizeJackpotFeed(value, new Date().toISOString());
  if (!feed) return null;
  const saved = await writeFileFeed(feed) || (pushConfigured() && await firestorePut(DOC, { json: JSON.stringify(feed) }));
  if (saved) cached = { at: Date.now(), feed };
  return saved ? feed : null;
}

export async function getJackpotFeed(): Promise<JackpotFeed | null> {
  if (process.env.JACKPOT_TEST_FEED_JSON) {
    return parseStoredJackpotFeed(process.env.JACKPOT_TEST_FEED_JSON);
  }
  if (cached && Date.now() - cached.at < CACHE_MS) {
    return fresh(cached.feed) ? cached.feed : null;
  }
  const fileFeed = await readFileFeed();
  if (fileFeed) {
    cached = { at: Date.now(), feed: fileFeed };
    return fresh(fileFeed) ? fileFeed : null;
  }
  if (!pushConfigured()) {
    cached = { at: Date.now(), feed: null };
    return null;
  }

  const doc = await Promise.race([
    firestoreGet<{ fields?: { json?: { stringValue?: string } } }>(DOC),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), 900)),
  ]);
  const feed = parseStoredJackpotFeed(doc?.fields?.json?.stringValue);
  if (feed) {
    cached = { at: Date.now(), feed };
    return fresh(feed) ? feed : null;
  }
  if (fresh(cached?.feed || null)) {
    cached = { at: Date.now(), feed: cached?.feed || null };
    return cached.feed;
  }
  cached = { at: Date.now(), feed: null };
  return null;
}
