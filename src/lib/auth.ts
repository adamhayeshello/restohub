import crypto from "crypto";
import { cookies } from "next/headers";
import { db } from "./db";
const SECRET = process.env.SESSION_SECRET || "restohub-local-demo-secret-change-in-production";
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
  return { id: u.id, name: u.name, email: u.email, role: u.role };
}
export const ROLE_ACCESS: Record<string, string[]> = {
  OWNER: ["dashboard","pos","orders","kitchen","menu","tables","customers","inventory","staff","payments","reports","notifications","settings"],
  MANAGER: ["dashboard","pos","orders","kitchen","menu","tables","customers","inventory","staff","payments","reports","notifications","settings"],
  CASHIER: ["dashboard","pos","orders","tables","customers","payments","notifications"],
  KITCHEN: ["kitchen","orders","notifications"],
};
export const canAccess = (role: string, key: string) => (ROLE_ACCESS[role] || []).includes(key);
