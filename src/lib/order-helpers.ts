/* eslint-disable @typescript-eslint/no-explicit-any */
// Batch 3 server helpers shared by admin actions + public order API:
// promo/loyalty application at order creation, loyalty earn/reverse on
// payment state, reservation conflict check, branch resolution.
import crypto from "crypto";
import { db, RID, money } from "./db";
import { promoDiscount, loyaltyConfig, pktNow } from "./features";

export async function mainBranch(): Promise<any> {
  const branches = await db.branch.findMany({ where: { restaurantId: RID } });
  return branches.find((b: any) => b.isMain) || branches[0] || null;
}
export async function resolveBranchId(branchId?: string | null): Promise<string | null> {
  if (branchId) {
    const b = await db.branch.findUnique({ where: { id: branchId } });
    if (b && b.restaurantId === RID && b.isActive !== false) return b.id;
  }
  const main = await mainBranch();
  return main?.id || null;
}

// Validate + price promo code and loyalty redemption for an order being
// created. Does NOT mutate yet — call commitOffers() after order creation
// so a failed order never burns a promo use or points.
export async function priceOffers(opts: {
  subtotal: number; manualDiscount?: number; promoCode?: string | null;
  customer?: any; redeemPoints?: number; setting: any;
}): Promise<{ promo: any; promoDiscount: number; loyaltyPoints: number; loyaltyDiscount: number } | { error: string }> {
  let promo: any = null, promoAmt = 0;
  const code = (opts.promoCode || "").trim().toUpperCase();
  if (code) {
    const rows = await db.promoCode.findMany({ where: { restaurantId: RID, code } });
    promo = rows[0] || null;
    if (!promo) return { error: "Promo code not found." };
    const r = promoDiscount(promo, opts.subtotal);
    if ("error" in r) return { error: r.error };
    promoAmt = r.amount;
  }
  let points = Math.max(0, Math.floor(opts.redeemPoints || 0));
  let loyaltyAmt = 0;
  if (points > 0) {
    if (!opts.customer) return { error: "Add a customer (phone) to redeem loyalty points." };
    const balance = opts.customer.loyaltyPoints || 0;
    if (points > balance) return { error: `Only ${balance} loyalty points available.` };
    const { pointValue } = loyaltyConfig(opts.setting);
    const room = Math.max(0, opts.subtotal - (opts.manualDiscount || 0) - promoAmt);
    loyaltyAmt = money(Math.min(room, points * pointValue));
    // Only burn the points that actually bought discount.
    points = pointValue > 0 ? Math.min(points, Math.ceil(loyaltyAmt / pointValue)) : 0;
    if (loyaltyAmt <= 0) points = 0;
  }
  return { promo, promoDiscount: promoAmt, loyaltyPoints: points, loyaltyDiscount: loyaltyAmt };
}

export async function commitOffers(orderId: string, customer: any, priced: { promo: any; loyaltyPoints: number; loyaltyDiscount: number }) {
  if (priced.promo)
    await db.promoCode.update({ where: { id: priced.promo.id }, data: { usedCount: (priced.promo.usedCount || 0) + 1 } });
  if (customer && priced.loyaltyPoints > 0) {
    await db.customer.update({ where: { id: customer.id }, data: { loyaltyPoints: Math.max(0, (customer.loyaltyPoints || 0) - priced.loyaltyPoints) } });
    await db.loyaltyEntry.create({ data: { restaurantId: RID, customerId: customer.id, orderId, type: "REDEEM", points: -priced.loyaltyPoints, note: "Redeemed at order" } });
  }
}

// Give back promo use + redeemed points when an order is cancelled.
export async function releaseOffers(order: any) {
  if (order.promoCode) {
    const rows = await db.promoCode.findMany({ where: { restaurantId: RID, code: order.promoCode } });
    if (rows[0]) await db.promoCode.update({ where: { id: rows[0].id }, data: { usedCount: Math.max(0, (rows[0].usedCount || 0) - 1) } });
  }
  if (order.customerId && order.loyaltyPointsRedeemed > 0) {
    const c = await db.customer.findUnique({ where: { id: order.customerId } });
    if (c) {
      await db.customer.update({ where: { id: c.id }, data: { loyaltyPoints: (c.loyaltyPoints || 0) + order.loyaltyPointsRedeemed } });
      await db.loyaltyEntry.create({ data: { restaurantId: RID, customerId: c.id, orderId: order.id, type: "REDEEM_REVERSAL", points: order.loyaltyPointsRedeemed, note: "Order cancelled — points returned" } });
    }
  }
}

// Earn points once when an order becomes fully PAID; reverse if a refund
// later takes it out of PAID. Called after every payment sync.
export async function syncLoyaltyEarn(orderId: string) {
  const o = await db.order.findUnique({ where: { id: orderId } });
  if (!o || !o.customerId) return;
  const setting = await db.setting.findUnique({ where: { restaurantId: RID } });
  const { pointsPer100 } = loyaltyConfig(setting);
  const c = await db.customer.findUnique({ where: { id: o.customerId } });
  if (!c) return;
  if (o.paymentStatus === "PAID" && !o.loyaltyEarnedAt && pointsPer100 > 0) {
    const points = Math.floor(o.total / 100) * pointsPer100;
    if (points > 0) {
      await db.customer.update({ where: { id: c.id }, data: { loyaltyPoints: (c.loyaltyPoints || 0) + points } });
      await db.loyaltyEntry.create({ data: { restaurantId: RID, customerId: c.id, orderId: o.id, type: "EARN", points, note: `Earned on ${o.number}` } });
    }
    await db.order.update({ where: { id: o.id }, data: { loyaltyPointsEarned: points, loyaltyEarnedAt: new Date().toISOString() } });
  } else if (o.paymentStatus !== "PAID" && o.loyaltyEarnedAt && (o.loyaltyPointsEarned || 0) > 0) {
    const points = o.loyaltyPointsEarned;
    await db.customer.update({ where: { id: c.id }, data: { loyaltyPoints: Math.max(0, (c.loyaltyPoints || 0) - points) } });
    await db.loyaltyEntry.create({ data: { restaurantId: RID, customerId: c.id, orderId: o.id, type: "EARN_REVERSAL", points: -points, note: `Payment reversed on ${o.number}` } });
    await db.order.update({ where: { id: o.id }, data: { loyaltyPointsEarned: 0, loyaltyEarnedAt: null } });
  }
}

const toMinutes = (t: string) => { const [h, m] = String(t || "0:0").split(":").map(Number); return (h || 0) * 60 + (m || 0); };
// Overlapping active reservation for the same table/date, or null.
export async function reservationConflict(tableId: string, date: string, time: string, durationMinutes: number, excludeId?: string) {
  const rows = await db.reservation.findMany({ where: { restaurantId: RID, tableId, date } });
  const start = toMinutes(time), end = start + (durationMinutes || 90);
  return rows.find((r: any) => r.id !== excludeId && ["PENDING", "BOOKED", "SEATED"].includes(r.status) &&
    start < toMinutes(r.time) + (r.durationMinutes || 90) && toMinutes(r.time) < end) || null;
}

// ---- Loyalty code (customer secret) ----
// Only the SHA-256 hash is stored on the customer (loyaltyCodeHash). Staff
// set/reset it from Customers and see the plain code exactly once (the
// action response); the customer must present it to view/redeem points on
// the public order page, so knowing a phone number alone is not enough.
export const loyaltyCodeHash = (code: string) =>
  crypto.createHash("sha256").update(String(code).trim()).digest("hex");
export function verifyLoyaltyCode(customer: any, code?: string | null): boolean {
  if (!customer?.loyaltyCodeHash || !code || !String(code).trim()) return false;
  const a = Buffer.from(loyaltyCodeHash(code)), b = Buffer.from(String(customer.loyaltyCodeHash));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
// 6-digit numeric code, easy to tell a customer at the counter.
export const generateLoyaltyCode = () => String(crypto.randomInt(100000, 1000000));

// ---- Recipe stock: exact deduction tracking (no phantom restore) ----
// order.stockDeducted = { [inventoryItemId]: qtyActuallyDeducted }.
// Deduction clamps at available stock (never below 0), so in WARN mode an
// order that needed 10 but only 4 existed records 4 — cancel/edit later
// restores exactly 4, not the full recipe quantity.
export type StockNeed = { inventoryItemId: string; name: string; unit: string; required: number; available: number; reorderLevel: number };
export async function requiredStock(lines: { menuItemId: string; quantity: number }[]): Promise<Map<string, StockNeed>> {
  const need = new Map<string, StockNeed>();
  for (const line of lines) {
    if (!line.menuItemId) continue;
    const recipe = await db.recipeIngredient.findMany({ where: { menuItemId: line.menuItemId }, include: { inventoryItem: true } });
    for (const r of recipe) {
      const cur = need.get(r.inventoryItemId) || { inventoryItemId: r.inventoryItemId, name: r.inventoryItem.name, unit: r.inventoryItem.unit, required: 0, available: r.inventoryItem.stockQty, reorderLevel: r.inventoryItem.reorderLevel };
      cur.required = money(cur.required + r.quantity * line.quantity);
      need.set(r.inventoryItemId, cur);
    }
  }
  return need;
}
// Shortages vs current stock; `restoreMap` (exact stockDeducted of the order
// being edited) counts as available again because it is restored first.
export async function stockShortagesFor(lines: { menuItemId: string; quantity: number }[], restoreMap?: Record<string, number> | null) {
  const need = await requiredStock(lines);
  return [...need.values()]
    .map(x => ({ ...x, available: money(x.available + (restoreMap?.[x.inventoryItemId] || 0)) }))
    .filter(x => x.required > x.available);
}
// Deduct recipe stock for `lines`; returns the exact deducted map to store
// on the order plus low-stock lines for the caller to notify about.
export async function deductRecipeStock(lines: { menuItemId: string; quantity: number }[]):
  Promise<{ deducted: Record<string, number>; lowStock: { name: string; unit: string; stockQty: number; reorderLevel: number }[] }> {
  const need = await requiredStock(lines);
  const deducted: Record<string, number> = {};
  const lowStock: { name: string; unit: string; stockQty: number; reorderLevel: number }[] = [];
  for (const x of need.values()) {
    const item = await db.inventoryItem.findUnique({ where: { id: x.inventoryItemId } });
    if (!item) continue;
    const actual = money(Math.min(x.required, Math.max(0, item.stockQty)));
    const next = money(item.stockQty - actual);
    if (actual > 0) deducted[x.inventoryItemId] = actual;
    await db.inventoryItem.update({ where: { id: item.id }, data: { stockQty: Math.max(0, next) } });
    if (next <= item.reorderLevel) lowStock.push({ name: item.name, unit: item.unit, stockQty: Math.max(0, next), reorderLevel: item.reorderLevel });
  }
  return { deducted, lowStock };
}
// Restore exactly what was deducted for this order. Legacy orders (placed
// before stockDeducted existed) have no record of the clamp, so best
// effort: restore the full current recipe quantity for the order's items
// (may over-restore if that order originally deducted less in WARN mode —
// unknowable after the fact). Returns the restored map.
export async function restoreOrderStock(order: any): Promise<Record<string, number>> {
  let map: Record<string, number> | null =
    order?.stockDeducted && typeof order.stockDeducted === "object" ? order.stockDeducted : null;
  if (!map) {
    const items = await db.orderItem.findMany({ where: { orderId: order.id } });
    const need = await requiredStock(items.filter((i: any) => i.menuItemId).map((i: any) => ({ menuItemId: i.menuItemId, quantity: i.quantity })));
    map = {};
    for (const x of need.values()) if (x.required > 0) map[x.inventoryItemId] = x.required;
  }
  for (const [inventoryItemId, qty] of Object.entries(map)) {
    if (!(qty > 0)) continue;
    const item = await db.inventoryItem.findUnique({ where: { id: inventoryItemId } });
    if (!item) continue;
    await db.inventoryItem.update({ where: { id: item.id }, data: { stockQty: money(item.stockQty + qty) } });
  }
  return map;
}

// ---- Reservation validation (shared: public + admin) ----
// Guests must fit the table; date/time must not be in the past in
// Asia/Karachi (PKT). A 5-minute grace covers form-filling/clock drift.
// Past-check applies to upcoming states only (PENDING/BOOKED) so staff can
// still close out a SEATED/COMPLETED/CANCELLED/NO_SHOW record; the seats
// check applies to every non-terminal state.
export function validateReservation(opts: { table: any; guests: number; date: string; time: string; status?: string }): string | null {
  const status = opts.status || "PENDING";
  const [h, m] = String(opts.time || "").split(":").map(Number);
  if (!(h >= 0 && h <= 23 && m >= 0 && m <= 59)) return "Please choose a valid time.";
  if (!["CANCELLED", "COMPLETED", "NO_SHOW"].includes(status) && opts.table?.seats && opts.guests > opts.table.seats)
    return `Table ${opts.table.name} seats ${opts.table.seats} — ${opts.guests} guests do not fit. Please choose a bigger table.`;
  if (["PENDING", "BOOKED"].includes(status)) {
    const now = pktNow();
    if (opts.date < now.date) return "Please choose today or a future date.";
    if (opts.date === now.date && h * 60 + m < now.minutes - 5)
      return "That time has already passed today. Please choose a later time.";
  }
  return null;
}

// ---- Manual payment verification state ----
// Stored: NONE | PENDING | VERIFIED | REJECTED (+ paymentVerifiedBy/At).
// Legacy public orders have no field: a non-cash method or a payment
// reference with balance still due counts as PENDING so staff can verify.
export function paymentVerificationOf(order: any): string {
  if (order?.paymentVerification) return order.paymentVerification;
  const balance = money((order?.total || 0) - (order?.paidAmount || 0));
  if (order?.status !== "CANCELLED" && balance > 0 &&
      ((order?.paymentMethod && order.paymentMethod !== "CASH") || order?.paymentReference))
    return "PENDING";
  return "NONE";
}

// Main-branch membership for public ordering: null branchId = all/main.
export const inMainBranch = (row: any, main: any) => !row?.branchId || !main?.id || row.branchId === main.id;
