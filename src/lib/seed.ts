import bcrypt from "bcryptjs";
import { db, RID, withBatch } from "./db";

// Fresh-system seed only: the 4 role login accounts + default settings.
// No menu, orders, customers, staff, inventory, tables or notifications —
// everything else is created by the owner and flows dynamically everywhere.
// The 4 logins are access accounts (kept exactly as made), not demo content.
const ACCOUNTS = [
  { name: "Ahmad Raza (Owner)", email: "owner@restohub.local", password: "owner123", role: "OWNER" },
  { name: "Sara Manager", email: "manager@restohub.local", password: "manager123", role: "MANAGER" },
  { name: "Ali Cashier", email: "cashier@restohub.local", password: "cashier123", role: "CASHIER" },
  { name: "Usman Kitchen", email: "kitchen@restohub.local", password: "kitchen123", role: "KITCHEN" },
];
const SEED_VERSION = 3;
const CONTENT_TABLES = [
  "orderItem", "payment", "order", "recipeIngredient", "menuItem", "category",
  "inventoryItem", "diningTable", "customer", "staff", "notification", "activityLog",
];

let done = false;
let running: Promise<void> | null = null;

export async function ensureSeed() {
  if (done) return;
  if (!running) running = init().finally(() => { running = null; });
  await running;
}

async function init() {
  const marker = await db.meta.findUnique({ where: { id: "seed" } }).catch(() => null);
  if (marker && marker.version >= SEED_VERSION) { done = true; return; }
  await withBatch(async () => {
    // Re-check inside the batch: another instance may have migrated already.
    const again = await db.meta.findUnique({ where: { id: "seed" } }).catch(() => null);
    if (again && again.version >= SEED_VERSION) return;

    const restaurant = await db.restaurant.findUnique({ where: { id: RID } });
    if (restaurant && again && again.version >= 2) {
      // Content reset already done (v2): never wipe again.
      // Only make sure all 4 role login accounts exist.
      await ensureAccounts();
    } else if (restaurant) {
      // One-time reset of the old demo dataset: wipe all content,
      // keep only the owner account, restore fresh default settings.
      for (const t of CONTENT_TABLES) await db[t].deleteMany({ where: {} });
      const users = await db.user.findMany({ where: { restaurantId: RID } });
      const keep = new Set(ACCOUNTS.map(a => a.email));
      for (const u of users) if (!keep.has(u.email)) await db.user.delete({ where: { id: u.id } });
      await ensureAccounts();
      await db.restaurant.update({ where: { id: RID }, data: { name: "RestoHub", currency: "PKR" } });
      const branches = await db.branch.findMany({ where: { restaurantId: RID } });
      if (branches.length === 0) await db.branch.create({ data: { restaurantId: RID, name: "Main Branch", isMain: true } });
      else await db.branch.update({ where: { id: branches[0].id }, data: { name: "Main Branch", isMain: true } });
      const setting = await db.setting.findUnique({ where: { restaurantId: RID } });
      const fresh = { restaurantName: "RestoHub", currency: "PKR", taxEnabled: false, taxRate: 5, serviceChargeRate: 0, receiptFooter: "Thank you for dining with us!", orderPrefix: "RH" };
      if (setting) await db.setting.update({ where: { id: setting.id }, data: fresh });
      else await db.setting.create({ data: { restaurantId: RID, ...fresh } });
    } else {
      await db.restaurant.create({ data: { id: RID, name: "RestoHub", currency: "PKR" } });
      await db.branch.create({ data: { restaurantId: RID, name: "Main Branch", isMain: true } });
      await db.setting.create({ data: { restaurantId: RID } });
      await ensureAccounts();
    }
    if (again) await db.meta.update({ where: { id: "seed" }, data: { version: SEED_VERSION } });
    else await db.meta.create({ data: { id: "seed", version: SEED_VERSION } });
  });
  done = true;
}

async function ensureAccounts() {
  for (const a of ACCOUNTS) {
    const existing = await db.user.findUnique({ where: { email: a.email } });
    if (!existing)
      await db.user.create({
        data: { restaurantId: RID, name: a.name, email: a.email, role: a.role, passwordHash: await bcrypt.hash(a.password, 10) },
      });
  }
}
