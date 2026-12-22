import { promises as fs } from "node:fs";
import path from "node:path";
import {
  firestoreGetFieldsSnapshot,
  firestorePutIfUnchanged,
  pushConfigured,
} from "./fcm";

export type ActivitySnapshot = {
  fields: Record<string, string>;
  updateTime: string;
};

const PAST_FILE = process.env.MKT88_PAST_STORE || path.join(process.cwd(), "data", "past-archive.json");
const DIR = process.env.MKT88_ACTIVITY_STORE || path.join(path.dirname(PAST_FILE), "lucky-draw-activity");
const queues = new Map<string, Promise<void>>();

function fileFor(remotePath: string): string | null {
  const match = /^luckyDrawActivity\/([A-Za-z0-9_-]{1,128})$/.exec(remotePath);
  return match ? path.join(DIR, match[1] + ".json") : null;
}

async function readLocal(file: string): Promise<{ found: boolean; value: ActivitySnapshot | null }> {
  try {
    const parsed = JSON.parse(await fs.readFile(file, "utf8")) as Partial<ActivitySnapshot>;
    if (!parsed.fields || typeof parsed.fields !== "object" || !parsed.updateTime) {
      return { found: false, value: null };
    }
    return { found: true, value: { fields: parsed.fields, updateTime: parsed.updateTime } };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { found: false, value: null };
    throw error;
  }
}

async function writeLocal(file: string, snapshot: ActivitySnapshot): Promise<void> {
  await fs.mkdir(DIR, { recursive: true });
  const temp = file + "." + process.pid + "." + Date.now() + ".tmp";
  try {
    await fs.writeFile(temp, JSON.stringify(snapshot), { encoding: "utf8", mode: 0o600 });
    await fs.rename(temp, file);
  } catch (error) {
    await fs.unlink(temp).catch(() => {});
    throw error;
  }
}

function serialize<T>(key: string, work: () => Promise<T>): Promise<T> {
  const previous = queues.get(key) || Promise.resolve();
  const next = previous.catch(() => {}).then(work);
  const marker = next.then(() => {}, () => {});
  queues.set(key, marker);
  void marker.finally(() => {
    if (queues.get(key) === marker) queues.delete(key);
  });
  return next;
}

export async function activityGet(remotePath: string): Promise<ActivitySnapshot | null> {
  const file = fileFor(remotePath);
  if (file) {
    try {
      const local = await readLocal(file);
      if (local.found) return local.value;
    } catch {
      /* fall back to Firestore when the local disk is unavailable */
    }
  }
  if (!pushConfigured()) return null;
  const remote = await firestoreGetFieldsSnapshot(remotePath);
  if (remote && file) {
    await writeLocal(file, remote).catch(() => {});
  }
  return remote;
}

export async function activityPutIfUnchanged(
  remotePath: string,
  fields: Record<string, string>,
  updateTime: string | null,
): Promise<boolean> {
  const file = fileFor(remotePath);
  if (!file) return false;
  return serialize(file, async () => {
    try {
      const local = await readLocal(file);
      if (updateTime === null) {
        if (local.found) return false;
      } else if (!local.found || local.value?.updateTime !== updateTime) {
        return false;
      }
      const previousMs = local.value ? Date.parse(local.value.updateTime) || 0 : 0;
      const nextMs = Math.max(Date.now(), previousMs + 1);
      await writeLocal(file, { fields, updateTime: new Date(nextMs).toISOString() });
      return true;
    } catch {
      return firestorePutIfUnchanged(remotePath, fields, updateTime);
    }
  });
}
