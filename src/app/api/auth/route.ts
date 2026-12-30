import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { db } from "@/lib/db";
import { ensureSeed } from "@/lib/seed";
import { setSession, clearSession, currentUser } from "@/lib/auth";
export async function GET() {
  await ensureSeed();
  const user = await currentUser();
  return NextResponse.json({ user });
}
export async function POST(req: NextRequest) {
  await ensureSeed();
  const body = await req.json().catch(() => ({}));
  if (body.action === "logout") { await clearSession(); return NextResponse.json({ ok: true }); }
  const parsed = z.object({ email: z.string().trim().regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/), password: z.string().min(1) }).safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Enter a valid email and password." }, { status: 400 });
  const u = await db.user.findUnique({ where: { email: parsed.data.email.toLowerCase().trim() } });
  if (!u || !u.isActive || !(await bcrypt.compare(parsed.data.password, u.passwordHash)))
    return NextResponse.json({ error: "Invalid email or password." }, { status: 401 });
  await setSession(u.id);
  return NextResponse.json({ ok: true, user: { id: u.id, name: u.name, email: u.email, role: u.role } });
}
