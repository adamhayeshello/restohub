import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { db } from "@/lib/db";
import { ensureSeed } from "@/lib/seed";
import { setSession, clearSession, currentUser } from "@/lib/auth";
import { rateLimitCount, rateLimitHitTx, rateLimitClear, clientIp } from "@/lib/ratelimit";
export async function GET() { try { return await handleGet(); } catch (e) { console.error("auth GET failed", e); return NextResponse.json({ error: "Something went wrong — please retry." }, { status: 500 }); } }
async function handleGet() {
  await ensureSeed();
  const user = await currentUser();
  return NextResponse.json({ user });
}
export async function POST(req: NextRequest) { try { return await handlePost(req); } catch (e) { console.error("auth POST failed", e); return NextResponse.json({ error: "Sign in failed — please try again." }, { status: 500 }); } }
async function handlePost(req: NextRequest) {
  await ensureSeed();
  const body = await req.json().catch(() => ({}));
  if (body.action === "logout") { await clearSession(); return NextResponse.json({ ok: true }); }
  const parsed = z.object({ email: z.string().trim().regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/), password: z.string().min(1) }).safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid email or password." }, { status: 401 });
  const email = parsed.data.email.toLowerCase().trim();
  // Lenient lockout: 10 failed attempts per email+IP in 10 minutes.
  const key = `login:${email}|${clientIp(req)}`;
  const WINDOW = 10 * 60 * 1000;
  if (await rateLimitCount(key, WINDOW) >= 10)
    return NextResponse.json({ error: "Too many sign-in attempts. Please wait a few minutes and try again." }, { status: 429 });
  const u = await db.user.findUnique({ where: { email } });
  if (!u || !u.isActive || !(await bcrypt.compare(parsed.data.password, u.passwordHash))) {
    await rateLimitHitTx(key, WINDOW).catch(() => null);
    return NextResponse.json({ error: "Invalid email or password." }, { status: 401 });
  }
  await rateLimitClear(key);
  await setSession(u.id);
  const sessionUser = await currentUser();
  return NextResponse.json({ ok: true, user: sessionUser });
}
