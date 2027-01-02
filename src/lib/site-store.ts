import { promises as fs } from "fs";
import path from "path";
import { firestoreGet, firestorePut, pushConfigured } from "./fcm";

export interface AdUnit { enabled: boolean; image: string; link: string; }
export interface DirectAds {
  leftTop: AdUnit;
  leftBottom: AdUnit;
  rightTop: AdUnit;
  rightBottom: AdUnit;
  bottom: AdUnit;
  placeholder: { enabled: boolean; text: string; link: string };
}

/** Older saves had one top slot and then one slot per side; reads fold them into the new positions. */
type StoredDirectAds = Partial<DirectAds> & {
  top?: Partial<AdUnit>;
  left?: Partial<AdUnit>;
  right?: Partial<AdUnit>;
};

export interface SiteContent {
  notice: { enabled: boolean; text: string; bg: string; color: string; fx: string; startsAt: string; endsAt: string };
  copyright: string;
  /** The extra draw dates the operators announce, edited in /admin. */
  specialDraws: string[];
  /**
   * Boards the owner typed in from an operator's own page, keyed by card class.
   *
   * Sports Toto and Grand Dragon are behind bot protection that refuses every
   * machine we have (measured 15 Oct 2026), so the owner reads them in their own
   * browser and types the numbers in /admin. See MANUAL_FIELDS in
   * lib/live-snapshot.ts for the order they are typed in.
   */
  manual: Record<string, { date: string; drawNo?: string; text: string }>;
  settings: {
    primary: string;
    fontSize: number;
    logo: { src: string; size: number };
    banner: { enabled: boolean; src: string; startsAt: string; endsAt: string };
  };
  ads: {
    enabled: boolean;
    client: string;
    topSlot: string;
    inContentSlot: string;
    footerSlot: string;
    direct: DirectAds;
  };
}

const FILE = path.join(process.cwd(), "data", "admin", "site.json");

/**
 * The admin settings also live in Firestore.
 *
 * They used to be written to a file next to the code, which works while the
 * site runs on a machine with a disk - but the site is served by Vercel, whose
 * deployment filesystem is read-only, so every "Save" from the admin panel
 * failed and nothing could be switched on (found 14 Oct 2026). The document is
 * the store now; the committed file is the fallback for a local run without
 * Firebase.
 */
const DOC = "config/site";
const CONTENT_CACHE_MS = 5 * 60_000;
let cachedContent: { at: number; value: SiteContent } | null = null;

const emptyUnit = (): AdUnit => ({ enabled: false, image: "", link: "" });
const mergeUnit = (...parts: (Partial<AdUnit> | undefined)[]): AdUnit =>
  parts.reduce<AdUnit>((unit, part) => ({ ...unit, ...(part || {}) }), emptyUnit());

export const DEFAULTS: SiteContent = {
  /* J's own tint for the announcement: the Bootstrap warning yellow was the one
     place on the site that still looked like a different product. */
  notice: { enabled: false, text: "", bg: "#fff8e6", color: "#7a5b00", fx: "none", startsAt: "", endsAt: "" },
  copyright: "Copyright © 2016 - 2026 mkt88.my. All Rights Reserved.",
  specialDraws: ["2026-10-27", "2026-12-29"],
  manual: {},
  settings: {
    primary: "#cc0000",
    fontSize: 16,
    /*
     * 56, not 70. The header logo is a wide wordmark (720x216), so its height
     * sets its width: at 70 the drawn logo is 234px wide, at 56 it is 187px.
     * This default is what paints for the moment before the stored settings
     * arrive, and a big jump in that moment is what made the app's first open
     * look wrong until a page switch re-painted it (reported 16 Oct 2026).
     */
    logo: { src: "", size: 56 },
    banner: { enabled: false, src: "", startsAt: "", endsAt: "" },
  },
  ads: {
    enabled: false,
    client: "",
    topSlot: "",
    inContentSlot: "",
    footerSlot: "",
    direct: {
      leftTop: emptyUnit(),
      leftBottom: emptyUnit(),
      rightTop: emptyUnit(),
      rightBottom: emptyUnit(),
      bottom: emptyUnit(),
      placeholder: { enabled: false, text: "Advertise Here — contact mkt88.my", link: "" },
    },
  },
};

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** Fill in anything a stored copy leaves out, so old saves keep working. */
function merge(base: Partial<SiteContent>, patch: Partial<SiteContent>): SiteContent {
  const d = clone(DEFAULTS);
  const a = (base.ads || {}) as Partial<SiteContent["ads"]> & { direct?: StoredDirectAds };
  const b = (patch.ads || {}) as Partial<SiteContent["ads"]> & { direct?: StoredDirectAds };
  const da: StoredDirectAds = a.direct || {};
  const db: StoredDirectAds = b.direct || {};
  return {
    ...d, ...base, ...patch,
    copyright: patch.copyright ?? base.copyright ?? d.copyright,
    manual: { ...(base.manual || {}), ...(patch.manual || {}) },
    notice: { ...d.notice, ...(base.notice || {}), ...(patch.notice || {}) },
    settings: {
      ...d.settings, ...(base.settings || {}), ...(patch.settings || {}),
      logo: { ...d.settings.logo, ...((base.settings || {}).logo || {}), ...((patch.settings || {}).logo || {}) },
      banner: { ...d.settings.banner, ...((base.settings || {}).banner || {}), ...((patch.settings || {}).banner || {}) },
    },
    ads: {
      ...d.ads, ...a, ...b,
      direct: {
        leftTop: mergeUnit(d.ads.direct.leftTop, da.leftTop ?? da.left, db.leftTop ?? db.left),
        leftBottom: mergeUnit(d.ads.direct.leftBottom, da.leftBottom, db.leftBottom),
        rightTop: mergeUnit(d.ads.direct.rightTop, da.rightTop ?? da.right, db.rightTop ?? db.right),
        rightBottom: mergeUnit(d.ads.direct.rightBottom, da.rightBottom, db.rightBottom),
        bottom: mergeUnit(d.ads.direct.bottom, da.bottom ?? da.top, db.bottom ?? db.top),
        placeholder: { ...d.ads.direct.placeholder, ...(da.placeholder || {}), ...(db.placeholder || {}) },
      },
    },
  };
}

async function readRemote(): Promise<Partial<SiteContent> | null> {
  if (!pushConfigured()) return null;
  const doc = await firestoreGet<{ fields?: { json?: { stringValue?: string } } }>(DOC);
  const raw = doc?.fields?.json?.stringValue;
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Partial<SiteContent>;
  } catch {
    return null;
  }
}

async function writeRemote(next: SiteContent): Promise<boolean> {
  if (!pushConfigured()) return false;
  return firestorePut(DOC, { json: JSON.stringify(next) });
}

export async function getSiteContent(): Promise<SiteContent> {
  if (cachedContent && Date.now() - cachedContent.at < CONTENT_CACHE_MS) {
    return clone(cachedContent.value);
  }
  const remote = await readRemote();
  if (remote) {
    const value = merge(remote, {});
    cachedContent = { at: Date.now(), value };
    return clone(value);
  }
  try {
    const data = JSON.parse(await fs.readFile(FILE, "utf8")) as Partial<SiteContent>;
    const value = merge(data, {});
    cachedContent = { at: Date.now(), value };
    return clone(value);
  } catch {
    const value = clone(DEFAULTS);
    cachedContent = { at: Date.now(), value };
    return clone(value);
  }
}

export async function saveSiteContent(patch: Partial<SiteContent>): Promise<SiteContent> {
  const cur = await getSiteContent();
  const next = merge(cur, patch);
  if (await writeRemote(next)) {
    cachedContent = { at: Date.now(), value: clone(next) };
    return next;
  }
  // No Firebase here (a local run) - the committed file is still the store.
  await fs.mkdir(path.dirname(FILE), { recursive: true });
  await fs.writeFile(FILE, JSON.stringify(next, null, 2), "utf8");
  cachedContent = { at: Date.now(), value: clone(next) };
  return next;
}
