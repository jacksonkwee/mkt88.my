import crypto from "crypto";
import path from "path";
import { promises as fs } from "fs";
import { secureEqual } from "./request-security.mjs";

const ADMIN_USER = (process.env.ADMIN_USER || "").trim();
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "";
const SECRET = (process.env.ADMIN_SECRET || "").trim();
const TTL = 7 * 24 * 60 * 60 * 1000; // 7 days
const SESSION_STATE = path.join(process.cwd(), "data", "admin", "session-state.json");
let sessionStateCache: { revokedBefore: number; mtimeMs: number } | null = null;

export const COOKIE_NAME = "mkt88_admin";

export function adminAuthConfigured(): boolean {
  return Boolean(ADMIN_USER && ADMIN_PASSWORD.length >= 12 && SECRET.length >= 32);
}

export function verifyAdminCredentials(user: unknown, password: unknown): boolean {
  if (!adminAuthConfigured() || typeof user !== "string" || typeof password !== "string") return false;
  return secureEqual(user, ADMIN_USER) && secureEqual(password, ADMIN_PASSWORD);
}

export function createToken(): string {
  if (!adminAuthConfigured()) throw new Error("Admin authentication is not configured");
  const ts = Date.now().toString();
  const payload = ADMIN_USER + "." + ts;
  const sig = crypto.createHmac("sha256", SECRET).update(payload).digest("hex");
  return payload + "." + sig;
}

async function revokedBefore(): Promise<number> {
  try {
    const stat = await fs.stat(SESSION_STATE);
    if (sessionStateCache?.mtimeMs === stat.mtimeMs) return sessionStateCache.revokedBefore;
    const parsed = JSON.parse(await fs.readFile(SESSION_STATE, "utf8")) as { revokedBefore?: unknown };
    const value = Number(parsed.revokedBefore);
    sessionStateCache = { revokedBefore: Number.isFinite(value) ? value : 0, mtimeMs: stat.mtimeMs };
    return sessionStateCache.revokedBefore;
  } catch {
    sessionStateCache = { revokedBefore: 0, mtimeMs: 0 };
    return 0;
  }
}

export async function verifyToken(token: string | undefined): Promise<boolean> {
  if (!token || !adminAuthConfigured()) return false;
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  const payload = parts[0] + "." + parts[1];
  const sig = crypto.createHmac("sha256", SECRET).update(payload).digest("hex");
  if (!secureEqual(sig, parts[2])) return false;
  const ts = Number(parts[1]);
  if (!Number.isFinite(ts) || ts <= 0 || ts > Date.now() + 60_000 || Date.now() - ts > TTL) return false;
  return parts[0] === ADMIN_USER && ts > (await revokedBefore());
}

export async function revokeAllSessions(): Promise<void> {
  const revokedBefore = Date.now();
  await fs.mkdir(path.dirname(SESSION_STATE), { recursive: true });
  await fs.writeFile(SESSION_STATE, JSON.stringify({ revokedBefore }), "utf8");
  sessionStateCache = null;
}
