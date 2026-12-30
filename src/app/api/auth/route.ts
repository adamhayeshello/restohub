import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { db } from "@/lib/db";
import { ensureSeed } from "@/lib/seed";
import { setSession, clearSession, currentUser, sessionUserFor } from "@/lib/auth";
import { rateLimitCount, rateLimitHitTx, rateLimitClear, clientIp } from "@/lib/ratelimit";
/* Seed still runs on the first auth request of an instance; after that
   this module-level promise makes repeat logins skip it entirely
   (seed.ts also caches internally — this avoids even that check path
   being on the hot login route more than once per instance). */
let seedPromise: Promise<void> | null = null;
function ensureSeedOnce(): Promise<void> {
  if (!seedPromise) seedPromise = ensureSeed().catch((e) => { seedPromise = null; throw e; });
  return seedPromise;
}
export async function GET() { try { return await handleGet(); } catch (e) { console.error("auth GET failed", e); return NextResponse.json({ error: "Something went wrong — please retry." }, { status: 500 }); } }
async function handleGet() {
  await ensureSeedOnce();
  const user = await currentUser();
  return NextResponse.json({ user });
}
export async function POST(req: NextRequest) { try { return await handlePost(req); } catch (e) { console.error("auth POST failed", e); return NextResponse.json({ error: "Sign in failed — please try again." }, { status: 500 }); } }
async function handlePost(req: NextRequest) {
  await ensureSeedOnce();
  const body = await req.json().catch(() => ({}));
  if (body.action === "logout") { await clearSession(); return NextResponse.json({ ok: true }); }
  const parsed = z.object({ email: z.string().trim().regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/), password: z.string().min(1) }).safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid email or password." }, { status: 401 });
  const email = parsed.data.email.toLowerCase().trim();
  // Lenient lockout: 10 failed attempts per email+IP in 10 minutes.
  const key = `login:${email}|${clientIp(req)}`;
  const WINDOW = 10 * 60 * 1000;
  // Rate-limit count and user row in parallel (both share the store's
  // read cache / in-flight dedupe); lockout is still checked before
  // any password comparison.
  const [failures, u] = await Promise.all([
    rateLimitCount(key, WINDOW),
    db.user.findUnique({ where: { email } }),
  ]);
  if (failures >= 10)
    return NextResponse.json({ error: "Too many sign-in attempts. Please wait a few minutes and try again." }, { status: 429 });
  if (!u || !u.isActive || !(await bcrypt.compare(parsed.data.password, u.passwordHash))) {
    await rateLimitHitTx(key, WINDOW).catch(() => null);
    return NextResponse.json({ error: "Invalid email or password." }, { status: 401 });
  }
  /* Success path, no wasted store round-trips:
     - rateLimitClear only when there were failures to clear (count 0
       previously still did a fresh Blob read + whole-store Blob write
       on every single login — the main ~2s cost in production).
     - session user built from the row already fetched + one role
       lookup, instead of currentUser() re-reading user + role. */
  const [, , sessionUser] = await Promise.all([
    failures > 0 ? rateLimitClear(key) : Promise.resolve(),
    setSession(u.id),
    sessionUserFor(u),
  ]);
  return NextResponse.json({ ok: true, user: sessionUser });
}
