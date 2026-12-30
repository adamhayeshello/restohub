/* eslint-disable @typescript-eslint/no-explicit-any */
// Persistent store: Vercel Blob (private) in production — data survives
// deploys/restarts and is shared across serverless instances.
// Local dev without BLOB_READ_WRITE_TOKEN falls back to data/db.json.
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { put, get, list, del } from "@vercel/blob";
import { AsyncLocalStorage } from "async_hooks";

const FILE = path.join(process.cwd(), "data", "db.json");
const BLOB_PATH = "restohub/db.json";
const useBlob = () => !!process.env.BLOB_READ_WRITE_TOKEN;
type Row = Record<string, any>;
type Store = Record<string, Row[]>;
const TABLES = ["meta","role","restaurant","branch","user","staff","category","menuItem","inventoryItem","recipeIngredient","diningTable","customer","order","orderItem","payment","notification","setting","activityLog","heldOrder","notificationRead","rateLimit","cashShift","cashEntry","expense","supplier","purchase","wasteLog","reservation","promoCode","loyaltyEntry"];
const RELATIONS: Record<string, Record<string, { table: string; fk: string; many?: boolean }>> = {
  category: { items: { table: "menuItem", fk: "categoryId", many: true } },
  menuItem: { category: { table: "category", fk: "categoryId" }, recipe: { table: "recipeIngredient", fk: "menuItemId", many: true } },
  recipeIngredient: { menuItem: { table: "menuItem", fk: "menuItemId" }, inventoryItem: { table: "inventoryItem", fk: "inventoryItemId" } },
  inventoryItem: { recipe: { table: "recipeIngredient", fk: "inventoryItemId", many: true } },
  diningTable: { orders: { table: "order", fk: "tableId", many: true }, reservations: { table: "reservation", fk: "tableId", many: true } },
  customer: { orders: { table: "order", fk: "customerId", many: true }, loyaltyEntries: { table: "loyaltyEntry", fk: "customerId", many: true } },
  order: { items: { table: "orderItem", fk: "orderId", many: true }, payments: { table: "payment", fk: "orderId", many: true }, table: { table: "diningTable", fk: "tableId" }, customer: { table: "customer", fk: "customerId" } },
  orderItem: { order: { table: "order", fk: "orderId" } },
  payment: { order: { table: "order", fk: "orderId" } },
  user: { roleRef: { table: "role", fk: "roleId" } },
  staff: { roleRef: { table: "role", fk: "roleId" } },
};
let store: Store | null = null;
let loadedAt = 0;
let dirty = false;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let saveWaiters: (() => void)[] = [];
let saving: Promise<void> | null = null;
let etag: string | null = null;
let txActive = false;
// Blob get() returns the raw HTTP ETag header (quoted, sometimes weak:
// W/"abc"), while put({ifMatch}) expects the API etag value (abc).
// Passing the header verbatim made EVERY conditional write fail live with
// "Precondition failed: ETag mismatch" (local filesystem path never hit it).
const normEtag = (e: any): string | null => {
  if (!e) return null;
  const v = String(e).trim().replace(/^W\//i, "").replace(/^"|"$/g, "");
  return v || null;
};
const txContext = new AsyncLocalStorage<boolean>();
let txQueue: Promise<unknown> = Promise.resolve();

function normalize(s: Store): Store {
  for (const t of TABLES) s[t] ??= [];
  return s;
}
async function loadFresh(): Promise<Store> {
  if (useBlob()) {
    try {
      // useCache:false — CDN-cached reads were the kitchen revert bug:
      // an instance loaded a stale whole-store snapshot, mutated one item,
      // and overwrote newer item statuses written by another instance.
      const res: any = await get(BLOB_PATH, { access: "private", useCache: false });
      if (res?.stream) {
        const text = await new Response(res.stream).text();
        if (text) { etag = normEtag(res.blob?.etag); return normalize(JSON.parse(text)); }
      }
    } catch { /* first run: fall through to seed */ }
    const seeded = normalize({} as Store);
    store = seeded; loadedAt = Date.now();
    await persistNow();
    return seeded;
  }
  try { return normalize(JSON.parse(fs.readFileSync(FILE, "utf8"))); }
  catch { return normalize({} as Store); }
}
let loadPromise: Promise<Store> | null = null;
async function load(): Promise<Store> {
  // Read cache 5s + in-flight dedupe: bootstrap fires ~14 parallel queries;
  // without dedupe each one started its own fresh Blob read (stampede),
  // churning the global store/etag and starving the mutation queue.
  // Mutations are unaffected — withBatch always starts from loadFresh().
  if (store && (dirty || txActive || txContext.getStore() || Date.now() - loadedAt < 5000)) return store;
  if (loadPromise) return loadPromise;
  loadPromise = (async () => {
    store = await loadFresh();
    loadedAt = Date.now();
    return store;
  })().finally(() => { loadPromise = null; });
  return loadPromise;
}
async function persistNow(force = false): Promise<void> {
  if (!store) return;
  const snapshot = JSON.stringify(store);
  if (useBlob()) {
    const res: any = await put(BLOB_PATH, snapshot, { access: "private", allowOverwrite: true, contentType: "application/json", cacheControlMaxAge: 0, ...(!force && etag ? { ifMatch: etag } : {}) });
    etag = normEtag(res?.etag) || etag;
  } else {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    const tmp = FILE + ".tmp";
    fs.writeFileSync(tmp, snapshot);
    fs.renameSync(tmp, FILE);
  }
  dirty = false;
  loadedAt = Date.now();
}
// Coalesce bursts of writes (one order = many row writes) into one persist,
// but every caller awaits until its write is durably saved.
let batchDepth = 0;
// Transaction: serialize in-process, always start from a FRESH origin read,
// persist with ETag ifMatch (optimistic concurrency). If another instance
// wrote meanwhile, reload and re-run the whole mutation on fresh data —
// so rapid kitchen Ready clicks can never overwrite each other.
export async function withBatch<T>(fn: () => Promise<T>): Promise<T> {
  if (txContext.getStore()) { batchDepth++; try { return await fn(); } finally { batchDepth--; } }
  const run = async (): Promise<T> => txContext.run(true, async () => {
    txActive = true;
    try {
    for (let attempt = 0; attempt < 13; attempt++) {
      store = await loadFresh(); loadedAt = Date.now(); dirty = false;
      batchDepth = 1;
      try {
        const result = await fn();
        batchDepth = 0;
        if (dirty) await persistNow(attempt === 12); // last resort: never lose an order to a conflict loop
        return result;
      } catch (e: any) {
        batchDepth = 0;
        const conflict = e?.name === "BlobPreconditionFailedError" || /precondition|etag/i.test(String(e?.message || e));
        dirty = false;
        if (conflict && attempt < 12) { await new Promise(r => setTimeout(r, 40 + attempt * 60)); continue; }
        store = await loadFresh().catch(() => store); loadedAt = Date.now();
        throw e;
      }
    }
    throw new Error("Database busy — please retry.");
    } finally { txActive = false; }
  });
  const result = txQueue.then(run, run);
  txQueue = result.catch(() => undefined);
  return result;
}
function save(): Promise<void> {
  dirty = true;
  if (batchDepth > 0) return Promise.resolve();
  return new Promise<void>((resolve) => {
    saveWaiters.push(resolve);
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(async () => {
      saveTimer = null;
      const waiters = saveWaiters; saveWaiters = [];
      try {
        if (saving) await saving;
        saving = persistNow();
        await saving;
      } catch (e) { console.error("persist failed", e); }
      finally { saving = null; waiters.forEach(w => w()); }
    }, 60);
  });
}
const id = () => "c" + crypto.randomBytes(12).toString("hex");
function match(row: Row, where: Row = {}): boolean {
  for (const [k, v] of Object.entries(where)) {
    if (v && typeof v === "object" && !(v instanceof Date)) {
      if ("in" in v && !v.in.includes(row[k])) return false;
      if ("not" in v && row[k] === v.not) return false;
      if ("startsWith" in v && !String(row[k] || "").startsWith(v.startsWith)) return false;
      if ("gte" in v && !(new Date(row[k]) >= new Date(v.gte))) return false;
    } else if (row[k] !== v) return false;
  }
  return true;
}
function withInclude(s: Store, table: string, row: Row, include?: Row): Row {
  const out = { ...row };
  if (!include) return out;
  for (const [rel, spec] of Object.entries(include)) {
    if (!spec) continue;
    const r = RELATIONS[table]?.[rel];
    if (!r) continue;
    const nested = typeof spec === "object" ? spec.include : undefined;
    if (r.many) out[rel] = s[r.table].filter(x => x[r.fk] === row.id).map(x => withInclude(s, r.table, x, nested));
    else { const found = s[r.table].find(x => x.id === row[r.fk]); out[rel] = found ? withInclude(s, r.table, found, nested) : null; }
  }
  return out;
}
function sortRows(rows: Row[], orderBy?: Row) {
  if (!orderBy) return rows;
  const [field, dir] = Object.entries(orderBy)[0] as [string, string];
  return rows.sort((a, b) => {
    const x = a[field], y = b[field];
    const c = typeof x === "number" && typeof y === "number" ? x - y : String(x ?? "").localeCompare(String(y ?? ""));
    return dir === "desc" ? -c : c;
  });
}
function model(table: string) {
  return {
    async findUnique({ where, include }: any) {
      const s = await load(); const row = s[table].find(r => match(r, where));
      return row ? withInclude(s, table, row, include) : null;
    },
    async findMany({ where = {}, include, orderBy, take }: any = {}) {
      const s = await load(); let rows = s[table].filter(r => match(r, where));
      rows = sortRows([...rows], orderBy);
      if (take) rows = rows.slice(0, take);
      return rows.map(r => withInclude(s, table, r, include));
    },
    async create({ data }: any) {
      const s = await load();
      const { items, ...rest } = data;
      const defaults: Record<string, Row> = {
        user: { isActive: true }, staff: { status: "ACTIVE" }, category: { sortOrder: 0, isActive: true },
        menuItem: { station: "Grill", dietaryTags: "", prepMinutes: 10, isAvailable: true, isActive: true },
        inventoryItem: { unit: "pcs", stockQty: 0, reorderLevel: 0, costPerUnit: 0, isActive: true },
        diningTable: { seats: 4, zone: "Main Hall", status: "AVAILABLE", posX: 0, posY: 0, mergedWithId: null },
        order: { channel: "DINE_IN", status: "CONFIRMED", paymentStatus: "UNPAID", discountValue: 0, discountAmount: 0, taxRate: 0, taxAmount: 0, serviceCharge: 0, paidAmount: 0 },
        payment: { isRefund: false }, notification: { isRead: false },
        setting: { restaurantName: "RestoHub", currency: "PKR", taxEnabled: false, taxRate: 5, serviceChargeRate: 0, receiptFooter: "Thank you for dining with us!", orderPrefix: "RH", deliveryCharge: 150, deliveryFreeAbove: 2000, loyaltyPointsPer100: 1, loyaltyPointValue: 1 },
        customer: { loyaltyPoints: 0 },
        reservation: { status: "BOOKED", durationMinutes: 90, source: "ADMIN" },
        promoCode: { type: "PERCENT", minOrder: 0, usageLimit: 0, usedCount: 0, isActive: true },
        branch: { isMain: false, isActive: true },
      };
      // `items: {create:[...]}` is the order nested-create; a plain array
      // (e.g. purchase lines) is a real column and must be kept.
      const row: Row = { id: data.id || id(), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), ...(defaults[table] || {}), ...rest, ...(items && !items.create ? { items } : {}) };
      if (row.createdAt instanceof Date) row.createdAt = row.createdAt.toISOString();
      if (row.completedAt instanceof Date) row.completedAt = row.completedAt.toISOString();
      s[table].push(row);
      if (items?.create) for (const it of items.create) s.orderItem.push({ id: id(), orderId: row.id, status: "QUEUED", ...it });
      await save();
      return { ...row };
    },
    async createMany({ data }: any) {
      const s = await load();
      for (const d of data) s[table].push({ id: id(), createdAt: new Date().toISOString(), isRead: false, ...d });
      await save();
      return { count: data.length };
    },
    async update({ where, data }: any) {
      const s = await load();
      const row = s[table].find(r => match(r, where));
      if (!row) throw new Error(table + " not found");
      Object.assign(row, data, { updatedAt: new Date().toISOString() });
      if (row.completedAt instanceof Date) row.completedAt = row.completedAt.toISOString();
      await save();
      return { ...row };
    },
    async updateMany({ where = {}, data }: any) {
      const s = await load();
      let count = 0;
      for (const row of s[table]) if (match(row, where)) { Object.assign(row, data); count++; }
      await save();
      return { count };
    },
    async delete({ where }: any) {
      const s = await load();
      const i = s[table].findIndex(r => match(r, where));
      if (i < 0) throw new Error(table + " not found");
      const [row] = s[table].splice(i, 1);
      await save();
      return row;
    },
    async deleteMany({ where = {} }: any = {}) {
      const s = await load();
      const before = s[table].length;
      s[table] = s[table].filter(r => !match(r, where));
      await save();
      return { count: before - s[table].length };
    },
    async count({ where = {} }: any = {}) { const s = await load(); return s[table].filter(r => match(r, where)).length; },
  };
}

// ---- Backup / export / import helpers (Batch 1 audit fixes) ----
// Export: deep copy of every table except volatile rate-limit rows and the
// session secret (never leaves the server in a downloadable file).
export async function exportTables(): Promise<Record<string, Row[]>> {
  const s = await loadFresh(); store = s; loadedAt = Date.now();
  const out: Record<string, Row[]> = {};
  for (const t of TABLES) {
    if (t === "rateLimit") continue;
    out[t] = JSON.parse(JSON.stringify(s[t] || []));
  }
  out.meta = (out.meta || []).filter(r => r.id !== "sessionSecret");
  return out;
}
// Import: replace all tables with the uploaded snapshot. The current
// session secret is preserved so signed-in sessions survive a restore.
export function replaceTables(tables: Record<string, any>) {
  if (!store) throw new Error("Store not loaded");
  const secret = (store.meta || []).find(r => r.id === "sessionSecret");
  for (const t of TABLES) {
    if (t === "rateLimit") { store[t] = []; continue; }
    store[t] = Array.isArray(tables[t]) ? JSON.parse(JSON.stringify(tables[t])) : [];
  }
  normalize(store);
  if (secret) {
    store.meta = store.meta.filter(r => r.id !== "sessionSecret");
    store.meta.push(secret);
  }
  dirty = true;
}
let backupCheckAt = 0;
// Automatic daily snapshot: lazy, once per day, triggered from bootstrap.
// Blob: restohub/backups/YYYY-MM-DD.json, keep last 7. Local: data/backups/.
export async function ensureDailyBackup(): Promise<void> {
  const today = new Date().toISOString().slice(0, 10);
  if (Date.now() - backupCheckAt < 60_000) return;
  backupCheckAt = Date.now();
  const s = await load();
  const marker = (s.meta || []).find(r => r.id === "dailyBackup");
  if (marker?.date === today) return;
  await withBatch(async () => {
    const again = await db.meta.findUnique({ where: { id: "dailyBackup" } }).catch(() => null);
    if (again?.date === today) return;
    const snapshot = JSON.stringify(store);
    if (useBlob()) {
      await put(`restohub/backups/${today}.json`, snapshot, { access: "private", allowOverwrite: true, contentType: "application/json", cacheControlMaxAge: 0 });
      try {
        const listed: any = await list({ prefix: "restohub/backups/" });
        const blobs = (listed?.blobs || []).sort((a: any, b: any) => String(b.pathname).localeCompare(String(a.pathname)));
        for (const b of blobs.slice(7)) await del(b.url).catch(() => null);
      } catch { /* pruning is best-effort */ }
    } else {
      const dir = path.join(process.cwd(), "data", "backups");
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, today + ".json"), snapshot);
      const files = fs.readdirSync(dir).filter(f => f.endsWith(".json")).sort().reverse();
      for (const f of files.slice(7)) fs.unlinkSync(path.join(dir, f));
    }
    if (again) await db.meta.update({ where: { id: "dailyBackup" }, data: { date: today } });
    else await db.meta.create({ data: { id: "dailyBackup", date: today } });
  });
}
export const db: any = Object.fromEntries(TABLES.map(t => [t, model(t)]));
export const RID = "restohub-main";
export const money = (n: number) => Math.round(n * 100) / 100;
