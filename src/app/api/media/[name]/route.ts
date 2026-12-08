import { NextRequest, NextResponse } from "next/server";
import path from "path";
import { promises as fs } from "fs";

const UPLOAD_DIR = path.join(process.cwd(), "public", "sites", "mkt88", "app", "custom");
const MIME: Record<string, string> = {
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif",
  ".webp": "image/webp",
};

export async function GET(_req: NextRequest, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  const safe = (name || "").replace(/[^a-zA-Z0-9._-]/g, "");
  if (!safe || /\.\./.test(safe)) return new NextResponse("bad name", { status: 400 });
  if (path.extname(safe).toLowerCase() === ".svg") {
    return new NextResponse("unsupported image type", { status: 415 });
  }
  try {
    const file = path.join(UPLOAD_DIR, safe);
    const buf = await fs.readFile(file);
    const ext = path.extname(safe).toLowerCase();
    return new NextResponse(new Uint8Array(buf), {
      headers: {
        "content-type": MIME[ext] || "application/octet-stream",
        "cache-control": "public, max-age=60, stale-while-revalidate=86400",
        "content-security-policy": "sandbox; default-src 'none'",
        "x-content-type-options": "nosniff",
      },
    });
  } catch {
    return new NextResponse("not found", { status: 404 });
  }
}
