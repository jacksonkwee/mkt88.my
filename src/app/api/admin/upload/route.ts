import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import path from "path";
import { promises as fs } from "fs";
import { verifyToken, COOKIE_NAME } from "../../../../lib/auth";

const UPLOAD_DIR = path.join(process.cwd(), "public", "sites", "mkt88", "app", "custom");
const PUBLIC_BASE = "/sites/mkt88/app/custom";
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const MAX_REQUEST_BYTES = Math.ceil(MAX_UPLOAD_BYTES * 4 / 3) + 16_384;
const MIME_BY_EXT: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
};

async function isAuthed(): Promise<boolean> {
  const store = await cookies();
  return await verifyToken(store.get(COOKIE_NAME)?.value);
}

export async function POST(req: NextRequest) {
  if (!(await isAuthed())) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const declaredLength = Number(req.headers.get("content-length") || 0);
  if (Number.isFinite(declaredLength) && declaredLength > MAX_REQUEST_BYTES) {
    return NextResponse.json({ error: "file too large" }, { status: 413 });
  }
  try {
    const { name, data } = (await req.json()) as { name?: string; data?: string };
    if (!name || !data) return NextResponse.json({ error: "missing file" }, { status: 400 });
    const safe = name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const ext = path.extname(safe).toLowerCase();
    const expectedMime = MIME_BY_EXT[ext];
    if (!expectedMime) return NextResponse.json({ error: "unsupported type" }, { status: 400 });
    const comma = data.indexOf(",");
    if (comma < 0) return NextResponse.json({ error: "bad data" }, { status: 400 });
    const meta = data.slice(0, comma);
    const b64 = data.slice(comma + 1);
    if (meta.toLowerCase() !== `data:${expectedMime};base64`) return NextResponse.json({ error: "bad data" }, { status: 400 });
    const buf = Buffer.from(b64, "base64");
    if (!buf.length || buf.length > MAX_UPLOAD_BYTES) return NextResponse.json({ error: "file too large" }, { status: 413 });
    await fs.mkdir(UPLOAD_DIR, { recursive: true });
    const file = path.join(UPLOAD_DIR, safe);
    await fs.writeFile(file, buf);
    return NextResponse.json({ url: "/api/media/" + safe });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 400 });
  }
}

