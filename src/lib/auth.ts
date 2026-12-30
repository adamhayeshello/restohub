import crypto from "crypto";
import { cookies } from "next/headers";
import { db } from "./db";
import { ALL_PERMISSIONS, LEGACY_ROLE_MAP, SYSTEM_ROLES, sanitizePermissions, type Permissions } from "./permissions";
const SECRET = process.env.SESSION_SECRET || "restohub-local-secret-change-in-production";
const sign = (v: string) => crypto.createHmac("sha256", SECRET).update(v).digest("hex");
export async function setSession(userId: string) {
  const c = await cookies();
  c.set("rh_session", `${userId}.${sign(userId)}`, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 7 });
}
export async function clearSession() { (await cookies()).delete("rh_session"); }
export async function currentUser() {
  const raw = (await cookies()).get("rh_session")?.value;
  if (!raw) return null;
  const [id, sig] = raw.split(".");
  if (!id || sign(id) !== sig) return null;
  const u = await db.user.findUnique({ where: { id } });
  if (!u || !u.isActive) return null;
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
