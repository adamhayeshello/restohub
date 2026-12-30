/* eslint-disable @typescript-eslint/no-explicit-any */
import bcrypt from "bcryptjs";
import { db, RID, withBatch } from "./db";
import { SYSTEM_ROLES, LEGACY_ROLE_MAP } from "./permissions";

// Fresh-system seed only: the 4 role login accounts + default settings.
// No menu, orders, customers, staff, inventory or notifications —
// Tables are floor setting/configuration (12-table layout, owner-editable).
// everything else is created by the owner and flows dynamically everywhere.
// The 4 logins are access accounts (kept exactly as made), not demo content.
const ACCOUNTS = [
  { name: "Ahmad Raza (Owner)", email: "owner@restohub.local", password: "owner123", role: "OWNER" },
  { name: "Sara Manager", email: "manager@restohub.local", password: "manager123", role: "MANAGER" },
  { name: "Ali Cashier", email: "cashier@restohub.local", password: "cashier123", role: "CASHIER" },
  { name: "Usman Kitchen", email: "kitchen@restohub.local", password: "kitchen123", role: "KITCHEN" },
];
const SEED_VERSION = 10;
const CONTENT_TABLES = [
  "orderItem", "payment", "order", "recipeIngredient", "menuItem", "category",
  "inventoryItem", "diningTable", "customer", "staff", "notification", "activityLog",
];

const DEFAULT_TABLES = [
  { name: "T1", seats: 2, zone: "Main Hall", posX: 8, posY: 12 },
  { name: "T2", seats: 4, zone: "Main Hall", posX: 30, posY: 12 },
  { name: "T3", seats: 4, zone: "Main Hall", posX: 52, posY: 12 },
  { name: "T4", seats: 6, zone: "Main Hall", posX: 74, posY: 12 },
  { name: "T5", seats: 4, zone: "Window", posX: 8, posY: 45 },
  { name: "T6", seats: 2, zone: "Window", posX: 30, posY: 45 },
  { name: "T7", seats: 8, zone: "Family", posX: 52, posY: 45 },
  { name: "T8", seats: 4, zone: "Family", posX: 74, posY: 45 },
  { name: "T9", seats: 4, zone: "Outdoor", posX: 18, posY: 78 },
  { name: "T10", seats: 6, zone: "Outdoor", posX: 45, posY: 78 },
  { name: "T11", seats: 2, zone: "Outdoor", posX: 70, posY: 78 },
  { name: "T12", seats: 10, zone: "Family", posX: 88, posY: 70 },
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
      await ensureTables();
      await ensureMenu();
      await migrateMenuPhotos();
      if (again.version < 6) await fillStockRandom();
      await ensureRoles(again.version < 8, again.version < 9);
      if (again.version < 9) await migrateBatch3();
    } else if (restaurant) {
      // One-time reset of the old demo dataset: wipe all content,
      // keep only the owner account, restore fresh default settings.
      for (const t of CONTENT_TABLES) await db[t].deleteMany({ where: {} });
      const users = await db.user.findMany({ where: { restaurantId: RID } });
      const keep = new Set(ACCOUNTS.map(a => a.email));
      for (const u of users) if (!keep.has(u.email)) await db.user.delete({ where: { id: u.id } });
      await ensureAccounts();
      await ensureTables();
      await ensureMenu();
      await migrateMenuPhotos();
      await fillStockRandom();
      await ensureRoles();
      await migrateBatch3();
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
      await ensureTables();
      await ensureMenu();
      await migrateMenuPhotos();
      await fillStockRandom();
      await ensureRoles();
      await migrateBatch3();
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

async function ensureTables() {
  // Floor setting: create the 12-table layout only when no tables exist.
  // Never overwrite, delete or duplicate tables the owner edits/adds.
  const existing = await db.diningTable.findMany({ where: { restaurantId: RID } });
  if (existing.length > 0) return;
  for (const t of DEFAULT_TABLES)
    await db.diningTable.create({ data: { restaurantId: RID, ...t, status: "AVAILABLE" } });
}

const DEFAULT_MENU: [string, string, number, string, string, number, string, [string, number][]][] = [
  ["Chicken Burger","Burgers",550,"Grill","Spicy",12,"Grilled chicken fillet with cheese and house sauce in a toasted bun.",[["Chicken Breast",0.15],["Burger Buns",1],["Cheese Slices",1]]],
  ["Beef Smash Burger","Burgers",850,"Grill","",14,"Double smashed beef patties with melted cheese and pickles.",[["Beef Mince",0.18],["Burger Buns",1],["Cheese Slices",2]]],
  ["Zinger Burger","Burgers",650,"Grill","Spicy",13,"Crispy fried chicken thigh with spicy mayo and lettuce.",[["Chicken Breast",0.18],["Burger Buns",1]]],
  ["Chicken Tikka Pizza (M)","Pizza",1450,"Pizza/Oven","Spicy",20,"Medium pizza with chicken tikka chunks, onions and mozzarella.",[["Pizza Dough",1],["Mozzarella",0.2],["Chicken Breast",0.12],["Tomato Sauce",0.08]]],
  ["Cheese Lovers Pizza (M)","Pizza",1250,"Pizza/Oven","Vegetarian",18,"Medium pizza loaded with extra mozzarella on tomato sauce.",[["Pizza Dough",1],["Mozzarella",0.3],["Tomato Sauce",0.08]]],
  ["Chicken Biryani","Desi & BBQ",450,"Grill","Spicy, Gluten-Free",15,"Layered basmati rice with spiced chicken, served with raita.",[["Rice Basmati",0.25],["Chicken Breast",0.15],["Cooking Oil",0.03]]],
  ["Chicken Karahi (Half)","Desi & BBQ",1650,"Grill","Spicy, Gluten-Free",25,"Half chicken wok-cooked with tomatoes, ginger and green chillies.",[["Chicken Breast",0.5],["Cooking Oil",0.06]]],
  ["Seekh Kebab (4 pc)","Desi & BBQ",750,"Grill","Spicy",16,"Charcoal-grilled beef seekh kebabs, four pieces.",[["Beef Mince",0.3]]],
  ["Loaded Fries","Sides",500,"Grill","Vegetarian",10,"Crispy fries topped with cheese sauce and jalapenos.",[["Potatoes",0.3],["Cheese Slices",2],["Cooking Oil",0.05]]],
  ["Crispy Fries","Sides",300,"Grill","Vegetarian",8,"Golden crispy potato fries with sea salt.",[["Potatoes",0.25],["Cooking Oil",0.04]]],
  ["Mint Margarita","Beverages",250,"Beverage","Vegetarian, Gluten-Free",5,"Fresh mint, lime and soda over crushed ice.",[["Mint Leaves",0.02]]],
  ["Cold Coffee","Beverages",400,"Beverage","Vegetarian",6,"Blended iced coffee with milk and a chocolate drizzle.",[["Milk",0.2],["Coffee Beans",0.02]]],
  ["Soft Drink","Beverages",120,"Beverage","",2,"Chilled soft drink can.",[["Soft Drink Cans",1]]],
  ["Chocolate Lava Cake","Desserts",450,"Dessert","Vegetarian",12,"Warm chocolate cake with a molten centre.",[["Chocolate",0.08],["Milk",0.05]]],
];
const INGREDIENTS: [string, string, number][] = [
  ["Chicken Breast","kg",650],["Beef Mince","kg",1200],["Burger Buns","pcs",60],["Cheese Slices","pcs",45],
  ["Potatoes","kg",120],["Cooking Oil","L",550],["Pizza Dough","pcs",90],["Mozzarella","kg",1400],
  ["Tomato Sauce","L",400],["Rice Basmati","kg",320],["Soft Drink Cans","pcs",90],["Mint Leaves","kg",300],
  ["Milk","L",220],["Coffee Beans","kg",2600],["Chocolate","kg",1800],
];

// Seed v10: appetizing photos for the 14 known default items (public/menu/).
// Migration only fills EMPTY imageUrl — owner-uploaded photos never overwritten.
const MENU_PHOTOS: Record<string, string> = {
  "Chicken Burger": "https://images.unsplash.com/photo-1606755962773-d324e0a13086?auto=format&fit=crop&w=800&q=72",
  "Beef Smash Burger": "https://images.unsplash.com/photo-1568901346375-23c9450c58cd?auto=format&fit=crop&w=800&q=72",
  "Zinger Burger": "https://images.unsplash.com/photo-1610614819513-58e34989848b?auto=format&fit=crop&w=800&q=72",
  "Chicken Tikka Pizza (M)": "https://images.unsplash.com/photo-1565299624946-b28f40a0ae38?auto=format&fit=crop&w=800&q=72",
  "Cheese Lovers Pizza (M)": "https://images.unsplash.com/photo-1513104890138-7c749659a591?auto=format&fit=crop&w=800&q=72",
  "Chicken Biryani": "https://images.unsplash.com/photo-1589302168068-964664d93dc0?auto=format&fit=crop&w=800&q=72",
  "Chicken Karahi (Half)": "https://images.unsplash.com/photo-1565557623262-b51c2513a641?auto=format&fit=crop&w=800&q=72",
  "Seekh Kebab (4 pc)": "https://images.unsplash.com/photo-1555939594-58d7cb561ad1?auto=format&fit=crop&w=800&q=72",
  "Loaded Fries": "https://images.unsplash.com/photo-1573080496219-bb080dd4f877?auto=format&fit=crop&w=800&q=72",
  "Crispy Fries": "https://images.unsplash.com/photo-1576107232684-1279f390859f?auto=format&fit=crop&w=800&q=72",
  "Mint Margarita": "https://images.unsplash.com/photo-1551538827-9c037cb4f32a?auto=format&fit=crop&w=800&q=72",
  "Cold Coffee": "https://images.unsplash.com/photo-1577805947697-89e18249d767?auto=format&fit=crop&w=800&q=72",
  "Soft Drink": "https://images.unsplash.com/photo-1554866585-cd94860890b7?auto=format&fit=crop&w=800&q=72",
  "Chocolate Lava Cake": "https://images.unsplash.com/photo-1606313564200-e75d5e30476c?auto=format&fit=crop&w=800&q=72",
};

async function migrateMenuPhotos() {
  const items = await db.menuItem.findMany({ where: { restaurantId: RID } });
  for (const item of items) {
    const photo = MENU_PHOTOS[item.name];
    if (photo && (!item.imageUrl || item.imageUrl.startsWith("/menu/")))
      await db.menuItem.update({ where: { id: item.id }, data: { imageUrl: photo } });
  }
}

async function ensureMenu() {
  // Previous menu as real editable data: create once only when menu is empty.
  // Never overwrite the owner's later edits, prices or deletions.
  const cats = await db.category.findMany({ where: { restaurantId: RID } });
  const items = await db.menuItem.findMany({ where: { restaurantId: RID } });
  if (cats.length > 0 || items.length > 0) return;
  const inv: Record<string, string> = {};
  for (const [name, unit, costPerUnit] of INGREDIENTS) {
    const found = await db.inventoryItem.findMany({ where: { restaurantId: RID, name } });
    if (found.length) { inv[name] = found[0].id; continue; }
    const r = await db.inventoryItem.create({ data: { restaurantId: RID, name, unit, stockQty: 0, reorderLevel: 0, costPerUnit } });
    inv[name] = r.id;
  }
  const catIds: Record<string, string> = {};
  for (const [i, name] of ["Burgers","Pizza","Desi & BBQ","Sides","Beverages","Desserts"].entries()) {
    const c = await db.category.create({ data: { restaurantId: RID, name, sortOrder: i } });
    catIds[name] = c.id;
  }
  for (const [name, cat, price, station, tags, prep, description, recipe] of DEFAULT_MENU) {
    const m = await db.menuItem.create({ data: { restaurantId: RID, categoryId: catIds[cat], name, price, station, dietaryTags: tags, prepMinutes: prep, description, imageUrl: MENU_PHOTOS[name] || "" } });
    for (const [ing, qty] of recipe)
      await db.recipeIngredient.create({ data: { menuItemId: m.id, inventoryItemId: inv[ing], quantity: qty } });
  }
}

function randomStock(unit: string): number {
  const u = (unit || "").toLowerCase();
  const pick = (min: number, max: number, step: number) =>
    min + step * Math.floor(Math.random() * ((max - min) / step + 1));
  if (u === "pcs" || u === "pc" || u === "pieces") return pick(40, 200, 10);
  if (u === "kg") return pick(15, 80, 5);
  if (u === "l" || u === "litre" || u === "litres" || u === "liter" || u === "liters") return pick(10, 60, 5);
  if (u.includes("pack")) return pick(20, 100, 10);
  return pick(20, 100, 5);
}

async function fillStockRandom() {
  // One-time (seed v6): fill random stock for items sitting at 0.
  // Runs only during the v6 migration (version stamp prevents re-runs),
  // so stock the owner later changes is never re-randomized/overwritten.
  const items = await db.inventoryItem.findMany({ where: { restaurantId: RID } });
  for (const item of items) {
    if (item.stockQty && item.stockQty !== 0) continue;
    const qty = randomStock(item.unit);
    const data: Record<string, number> = { stockQty: qty };
    if (!item.reorderLevel) data.reorderLevel = Math.max(1, Math.round(qty * 0.2));
    await db.inventoryItem.update({ where: { id: item.id }, data });
  }
}

async function ensureRoles(grantBatch2Modules = false, grantBatch3Modules = false) {
  // Seed v7: roles & permissions. Creates system roles once, maps existing
  // accounts (Owner->Super Admin, Manager->Admin, Cashier, Kitchen) by
  // roleId without touching credentials or any content data. Custom roles
  // and edited permissions are never overwritten on later migrations.
  const byKey: Record<string, any> = {};
  for (const def of SYSTEM_ROLES) {
    let row = await db.role.findUnique({ where: { key: def.key } });
    if (!row) row = await db.role.create({ data: { restaurantId: RID, key: def.key, name: def.name, description: def.description, permissions: def.permissions, isSystem: true } });
    else if (grantBatch2Modules || grantBatch3Modules) {
      // Seed v8 (Batch 2) one-time grant, preserving every other edited
      // permission: Admin gets cash+expenses+purchases, Cashier gets
      // cash+expenses, Kitchen gets none. Super Admin is always full.
      // Custom roles are untouched — Super Admin can grant via Staff page.
      const grant: Record<string, string[]> = {};
      if (grantBatch2Modules) { grant.ADMIN = ["cash", "expenses", "purchases"]; grant.CASHIER = ["cash", "expenses"]; }
      if (grantBatch3Modules) {
        // Seed v9 (Batch 3) one-time grant, preserving edited permissions:
        // Admin gets reservations+delivery+offers, Cashier the same three,
        // Kitchen gets delivery status. Custom roles untouched.
        grant.ADMIN = [...(grant.ADMIN || []), "reservations", "delivery", "offers"];
        grant.CASHIER = [...(grant.CASHIER || []), "reservations", "delivery", "offers"];
        grant.KITCHEN = ["delivery"];
      }
      const add = grant[def.key] || [];
      if (add.length) {
        const perms = row.permissions || { modules: [], actions: [] };
        const modules = [...new Set([...(perms.modules || []), ...add])];
        row = await db.role.update({ where: { id: row.id }, data: { permissions: { modules, actions: perms.actions || [] } } });
      }
    }
    byKey[def.key] = row;
  }
  const users = await db.user.findMany({ where: { restaurantId: RID } });
  for (const u of users) {
    if (u.roleId) continue;
    const role = byKey[LEGACY_ROLE_MAP[u.role] || "CASHIER"];
    if (role) await db.user.update({ where: { id: u.id }, data: { roleId: role.id } });
  }
  const staff = await db.staff.findMany({ where: { restaurantId: RID } });
  for (const st of staff) {
    if (st.roleId) continue;
    const role = byKey[LEGACY_ROLE_MAP[st.role] || ""];
    if (role) await db.staff.update({ where: { id: st.id }, data: { roleId: role.id } });
  }
}

async function migrateBatch3() {
  // Seed v9 (Batch 3): additive only — nothing wiped or overwritten.
  // Main Branch backfill, setting defaults for delivery/loyalty/payment
  // methods, customer loyalty balances start at 0.
  let branches = await db.branch.findMany({ where: { restaurantId: RID } });
  if (branches.length === 0)
    branches = [await db.branch.create({ data: { restaurantId: RID, name: "Main Branch", isMain: true, isActive: true } })];
  const main = branches.find((b: any) => b.isMain) || branches[0];
  if (!main.isMain) await db.branch.update({ where: { id: main.id }, data: { isMain: true } });
  for (const b of branches) if (b.isActive === undefined)
    await db.branch.update({ where: { id: b.id }, data: { isActive: true } });
  for (const t of await db.diningTable.findMany({ where: { restaurantId: RID } }))
    if (!t.branchId) await db.diningTable.update({ where: { id: t.id }, data: { branchId: main.id } });
  for (const o of await db.order.findMany({ where: { restaurantId: RID } })) {
    const data: Record<string, unknown> = {};
    if (!o.branchId) data.branchId = main.id;
    if (o.channel === "DELIVERY" && !o.deliveryStatus) data.deliveryStatus = "PENDING";
    if (Object.keys(data).length) await db.order.update({ where: { id: o.id }, data });
  }
  for (const c of await db.customer.findMany({ where: { restaurantId: RID } }))
    if (c.loyaltyPoints === undefined) await db.customer.update({ where: { id: c.id }, data: { loyaltyPoints: 0 } });
  const setting = await db.setting.findUnique({ where: { restaurantId: RID } });
  if (setting) {
    const data: Record<string, unknown> = {};
    if (setting.deliveryCharge === undefined) data.deliveryCharge = 150;
    if (setting.deliveryFreeAbove === undefined) data.deliveryFreeAbove = 2000;
    if (setting.loyaltyPointsPer100 === undefined) data.loyaltyPointsPer100 = 1;
    if (setting.loyaltyPointValue === undefined) data.loyaltyPointValue = 1;
    if (Object.keys(data).length) await db.setting.update({ where: { id: setting.id }, data });
  }
}
