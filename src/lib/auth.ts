import crypto from "crypto";
import { cookies } from "next/headers";
import { db, withBatch } from "./db";
import { ALL_PERMISSIONS, LEGACY_ROLE_MAP, SYSTEM_ROLES, sanitizePermissions, type Permissions } from "./permissions";

/* Session secret: SESSION_SECRET env wins. Otherwise a strong random
   secret is generated once and stored in the store meta (Blob in prod),
   never a hardcoded fallback — so nobody can forge a session cookie
   from the source code. */
let cachedSecret: string | null = null;
let secretPromise: Promise<string> | null = null;
async function secret(): Promise<string> {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  if (cachedSecret) return cachedSecret;
  // Once-per-instance lookup, deduped: concurrent cold requests share one
  // store read instead of each hitting Blob for the same secret row.
  if (!secretPromise) {
    secretPromise = (async () => {
      const row = await db.meta.findUnique({ where: { id: "sessionSecret" } }).catch(() => null);
      if (row?.value) { cachedSecret = row.value as string; return cachedSecret; }
      const generated = crypto.randomBytes(48).toString("hex");
      await withBatch(async () => {
        const again = await db.meta.findUnique({ where: { id: "sessionSecret" } }).catch(() => null);
        if (again?.value) { cachedSecret = again.value; return; }
        await db.meta.create({ data: { id: "sessionSecret", value: generated } });
        cachedSecret = generated;
      });
      return cachedSecret!;
    })().catch((e) => { secretPromise = null; throw e; });
  }
  return secretPromise;
}
const sign = async (v: string) => crypto.createHmac("sha256", await secret()).update(v).digest("hex");
const SESSION_DAYS = 7;
export async function setSession(userId: string) {
  const exp = Math.floor(Date.now() / 1000) + SESSION_DAYS * 24 * 60 * 60;
  const payload = `${userId}.${exp}`;
  const c = await cookies();
  c.set("rh_session", `${payload}.${await sign(payload)}`, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_DAYS * 24 * 60 * 60,
  });
}
export async function clearSession() { (await cookies()).delete("rh_session"); }
export async function currentUser() {
  const raw = (await cookies()).get("rh_session")?.value;
  if (!raw) return null;
  const parts = raw.split(".");
  if (parts.length !== 3) return null; // legacy tokens: sign in again once
  const [id, expStr, sig] = parts;
  const exp = Number(expStr);
  if (!id || !exp || exp * 1000 <= Date.now()) return null;
  const expected = await sign(`${id}.${expStr}`);
  const a = Buffer.from(sig), b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  const u = await db.user.findUnique({ where: { id } });
  if (!u || !u.isActive) return null;
  return sessionUserFor(u);
}
/* Build the session user from an already-fetched user row (caller checks
   isActive / credentials). Login uses this to avoid re-reading the user
   row + re-verifying the just-set cookie via currentUser(). */
export async function sessionUserFor(u: { id: string; name: string; email: string; role: string; roleId?: string | null }) {
  // Fresh role lookup every request: permission changes apply immediately.
  let roleRow = u.roleId ? await db.role.findUnique({ where: { id: u.roleId } }) : null;
  if (!roleRow) {
    const key = LEGACY_ROLE_MAP[u.role] || "CASHIER";
    roleRow = await db.role.findUnique({ where: { key } });
    if (!roleRow) {
      const def = SYSTEM_ROLES.find(r => r.key === key)!;
      roleRow = { id: null, key, name: def.name, permissions: def.permissions, isSystem: true };
    }
  }
  const isSuperAdmin = roleRow.key === "SUPER_ADMIN";
  const permissions: Permissions = isSuperAdmin ? ALL_PERMISSIONS : sanitizePermissions(roleRow.permissions);
  return { id: u.id, name: u.name, email: u.email, role: roleRow.name, roleKey: roleRow.key, roleId: roleRow.id, isSuperAdmin, permissions };
}
export type SessionUser = NonNullable<Awaited<ReturnType<typeof currentUser>>>;
export const hasModule = (u: SessionUser, key: string) => u.isSuperAdmin || u.permissions.modules.includes(key);
export const hasAction = (u: SessionUser, key: string) => u.isSuperAdmin || u.permissions.actions.includes(key);

/* Public order edit token: derived server-side from the session secret,
   returned only to the customer who placed the order. Only its SHA-256
   hash is stored on the order. */
export async function orderEditToken(orderId: string): Promise<string> {
  return crypto.createHmac("sha256", await secret()).update("order-edit:" + orderId).digest("base64url");
}
export const editTokenHash = (token: string) => crypto.createHash("sha256").update(token).digest("hex");
