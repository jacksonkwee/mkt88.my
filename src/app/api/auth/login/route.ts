import { NextRequest, NextResponse } from "next/server";
import { COOKIE_NAME, adminAuthConfigured, createToken, verifyAdminCredentials } from "../../../../lib/auth";
import { takeRateLimit } from "../../../../lib/request-security.mjs";

export async function POST(req: NextRequest) {
  if (!adminAuthConfigured()) {
    return NextResponse.json({ error: "admin authentication is not configured" }, { status: 503 });
  }
  const declaredLength = Number(req.headers.get("content-length") || 0);
  if (Number.isFinite(declaredLength) && declaredLength > 4096) {
    return NextResponse.json({ error: "request too large" }, { status: 413 });
  }
  const limit = takeRateLimit(req, "admin-login", 8, 10 * 60 * 1000);
  if (!limit.ok) {
    return NextResponse.json(
      { error: "too many login attempts" },
      { status: 429, headers: { "retry-after": String(limit.retryAfter) } }
    );
  }
  try {
    const { user, password } = (await req.json()) as { user?: string; password?: string };
    if (verifyAdminCredentials(user, password)) {
      const res = NextResponse.json({ ok: true });
      res.cookies.set(COOKIE_NAME, createToken(), {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "strict",
        path: "/",
        maxAge: 7 * 24 * 60 * 60,
      });
      return res;
    }
    return NextResponse.json({ error: "invalid credentials" }, { status: 401 });
  } catch {
    return NextResponse.json({ error: "bad request" }, { status: 400 });
  }
}
