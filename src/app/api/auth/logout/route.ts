import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { COOKIE_NAME, revokeAllSessions, verifyToken } from "../../../../lib/auth";

export async function POST() {
  const store = await cookies();
  const token = store.get(COOKIE_NAME)?.value;
  let revoked = false;
  if (token && await verifyToken(token)) {
    try {
      await revokeAllSessions();
      revoked = true;
    } catch {
      revoked = false;
    }
  }
  const res = NextResponse.json({ ok: true, revoked });
  res.cookies.set(COOKIE_NAME, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: 0,
  });
  return res;
}
