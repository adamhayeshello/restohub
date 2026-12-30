/* eslint-disable @typescript-eslint/no-explicit-any */
// Batch 3 server helpers shared by admin actions + public order API:
// promo/loyalty application at order creation, loyalty earn/reverse on
// payment state, reservation conflict check, branch resolution.
import { db, RID, money } from "./db";
import { promoDiscount, loyaltyConfig } from "./features";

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
