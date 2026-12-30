import bcrypt from "bcryptjs";
import { db, RID, withBatch } from "./db";

// Fresh-system seed only: owner access account + default settings.
// No menu, orders, customers, staff, inventory, tables or notifications —
// everything else is created by the owner and flows dynamically everywhere.
const OWNER = { name: "Ahmad Raza (Owner)", email: "owner@restohub.local", password: "owner123", role: "OWNER" };
const SEED_VERSION = 2;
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
    if (restaurant) {
      // One-time reset of the old demo dataset: wipe all content,
      // keep only the owner account, restore fresh default settings.
      for (const t of CONTENT_TABLES) await db[t].deleteMany({ where: {} });
      const users = await db.user.findMany({ where: { restaurantId: RID } });
      const owner = users.find((u: any) => u.email === OWNER.email) || users.find((u: any) => u.role === "OWNER");
      for (const u of users) if (!owner || u.id !== owner.id) await db.user.delete({ where: { id: u.id } });
      if (!owner) await createOwner();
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
      await createOwner();
    }
    if (again) await db.meta.update({ where: { id: "seed" }, data: { version: SEED_VERSION } });
    else await db.meta.create({ data: { id: "seed", version: SEED_VERSION } });
  });
  done = true;
}

async function createOwner() {
  await db.user.create({
    data: { restaurantId: RID, name: OWNER.name, email: OWNER.email, role: OWNER.role, passwordHash: await bcrypt.hash(OWNER.password, 10) },
  });
}
