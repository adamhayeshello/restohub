import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db, RID, money, withBatch } from "@/lib/db";
import { ensureSeed } from "@/lib/seed";
import { currentUser, hasModule, hasAction } from "@/lib/auth";
import bcrypt from "bcryptjs";
import { sanitizePermissions, MODULE_KEYS, ACTION_KEYS, LEGACY_ROLE_MAP, SYSTEM_ROLES } from "@/lib/permissions";
import { currencySymbol } from "@/lib/currency";
import crypto from "crypto";
import { estimateTimes, autoCompleteDue, queueDelayFor } from "@/lib/timing";
import { nextOrderNumber } from "@/lib/order-number";
import { deliveryChargeFor, normalizePaymentMethods, paymentLabel } from "@/lib/features";
import { priceOffers, commitOffers, releaseOffers, syncLoyaltyEarn, reservationConflict, resolveBranchId, loyaltyCodeHash, generateLoyaltyCode, stockShortagesFor, deductRecipeStock, restoreOrderStock, validateReservation, paymentVerificationOf } from "@/lib/order-helpers";

const err = (m: string, s = 400) => NextResponse.json({ error: m }, { status: s });
async function notify(type: string, title: string, body: string) {
  await db.notification.create({ data: { restaurantId: RID, type, title, body } });
}
async function log(actor: string, action: string, detail: string) {
  await db.activityLog.create({ data: { restaurantId: RID, actorName: actor, action, detail } });
}
async function sym(): Promise<string> {
  const s = await db.setting.findUnique({ where: { restaurantId: RID } }).catch(() => null);
  return currencySymbol(s?.currency);
}
// Recipe stock check (shared helper): lines where required exceeds available.
const stockShortages = (lines: { menuItemId: string; quantity: number }[]) => stockShortagesFor(lines);

async function syncPayment(orderId: string) {
  const o = await db.order.findUnique({ where: { id: orderId }, include: { payments: true } });
  if (!o) return null;
  const paid = money(o.payments.reduce((s: number, p: any) => s + (p.isRefund ? -p.amount : p.amount), 0));
  const refunded = o.payments.filter((p: any) => p.isRefund).reduce((s: number, p: any) => s + p.amount, 0);
  const gross = o.payments.filter((p: any) => !p.isRefund).reduce((s: number, p: any) => s + p.amount, 0);
  const paymentStatus = refunded > 0 && refunded >= gross && gross > 0 ? "REFUNDED" : paid >= o.total ? "PAID" : paid > 0 ? "PARTIAL" : "UNPAID";
  return db.order.update({ where: { id: orderId }, data: { paidAmount: Math.max(0, paid), paymentStatus } });
}

// ---- Staff-linked account role resolution (takeover guard) ----
// A staff row's roleId can disagree with its LINKED login account's actual
// role (e.g. staff row demoted, account still Admin). All privilege checks
// must use the account's real role: roleId first, legacy user.role second
// (mirrors currentUser() in lib/auth).
async function accountRole(acct: any): Promise<{ key: string; permissions: { modules: string[]; actions: string[] } } | null> {
  if (!acct) return null;
  let roleRow = acct.roleId ? await db.role.findUnique({ where: { id: acct.roleId } }) : null;
  if (!roleRow) {
    const key = LEGACY_ROLE_MAP[acct.role] || "CASHIER";
    roleRow = await db.role.findUnique({ where: { key } })
      || (() => { const def = SYSTEM_ROLES.find(r => r.key === key)!; return { key, permissions: def.permissions }; })();
  }
  const permissions = roleRow.key === "SUPER_ADMIN"
    ? { modules: [...MODULE_KEYS], actions: [...ACTION_KEYS] }
    : sanitizePermissions(roleRow.permissions);
  return { key: roleRow.key, permissions };
}
const permsCover = (a: { modules: string[]; actions: string[] }, b: { modules: string[]; actions: string[] }) =>
  b.modules.every(m => a.modules.includes(m)) && b.actions.every(x => a.actions.includes(x));

// ---- Batch 2 helpers: cash shifts / expenses ----
async function openShift() {
  const shifts = await db.cashShift.findMany({ where: { restaurantId: RID, status: "OPEN" }, orderBy: { createdAt: "desc" } });
  return shifts[0] || null;
}
// Expected cash = opening + cash payments (net of cash refunds) + cash in
// - cash out - approved cash expenses linked to this shift.
async function shiftTotals(shift: any) {
  const [payments, entries, expenses] = await Promise.all([
    db.payment.findMany({ where: { restaurantId: RID, shiftId: shift.id, method: "CASH" } }),
    db.cashEntry.findMany({ where: { restaurantId: RID, shiftId: shift.id } }),
    db.expense.findMany({ where: { restaurantId: RID, shiftId: shift.id, status: "APPROVED", method: "CASH" } }),
  ]);
  const cashSales = money(payments.reduce((s: number, p: any) => s + (p.isRefund ? -p.amount : p.amount), 0));
  const cashIn = money(entries.filter((e: any) => e.type === "IN").reduce((s: number, e: any) => s + e.amount, 0));
  const cashOut = money(entries.filter((e: any) => e.type === "OUT").reduce((s: number, e: any) => s + e.amount, 0));
  const cashExpenses = money(expenses.reduce((s: number, e: any) => s + e.amount, 0));
  const expectedCash = money(shift.openingCash + cashSales + cashIn - cashOut - cashExpenses);
  return { cashSales, cashIn, cashOut, cashExpenses, expectedCash };
}
const EXPENSE_CATEGORIES = ["Rent", "Utilities", "Salaries", "Supplies", "Transport", "Maintenance", "Marketing", "Other"] as const;

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  try { return await withBatch(() => handlePost(body)); }
  catch (e) { console.error("actions POST failed", e); return NextResponse.json({ error: "Something went wrong — please try again." }, { status: 500 }); }
}
async function handlePost(body: any) {
  await ensureSeed();
  const user = await currentUser();
  if (!user) return err("Not signed in", 401);
  const { action, payload = {} } = body || {};
  const need = (key: string) => hasModule(user, key);
  const can = (key: string) => hasAction(user, key);
  try {
    switch (action) {
      case "createOrder": {
        if (!need("pos")) return err("Your role cannot use POS.", 403);
        const p = z.object({
          channel: z.enum(["DINE_IN", "TAKEAWAY", "DELIVERY"]), tableId: z.string().nullable().optional(),
          customerId: z.string().nullable().optional(), note: z.string().optional(),
          address: z.string().max(300).optional(), branchId: z.string().nullable().optional(),
          promoCode: z.string().max(40).optional(), redeemPoints: z.number().int().min(0).default(0),
          paymentMethod: z.enum(["CASH", "CARD", "BANK", "EASYPAISA", "JAZZCASH"]).default("CASH"),
          serviceChargeEnabled: z.boolean().default(true),
          discountType: z.enum(["PERCENT", "FIXED"]).nullable().optional(), discountValue: z.number().min(0).default(0),
          items: z.array(z.object({ menuItemId: z.string(), quantity: z.number().int().min(1), note: z.string().optional() })).min(1),
        }).parse(payload);
        if (p.channel === "DINE_IN" && !p.tableId) return err("Select a table for a dine-in order.");
        if (p.channel === "DELIVERY" && !p.address?.trim()) return err("Enter the delivery address.");
        const setting = await db.setting.findUnique({ where: { restaurantId: RID } });
        const menu = await db.menuItem.findMany({ where: { id: { in: p.items.map(i => i.menuItemId) }, isActive: true } });
        const byId = Object.fromEntries(menu.map((m: any) => [m.id, m]));
        for (const i of p.items) { if (!byId[i.menuItemId]) return err("A menu item no longer exists."); if (!byId[i.menuItemId].isAvailable) return err(byId[i.menuItemId].name + " is unavailable."); }
        const subtotal = money(p.items.reduce((s, i) => s + byId[i.menuItemId].price * i.quantity, 0));
        let manualDiscount = p.discountType === "PERCENT" ? subtotal * Math.min(100, p.discountValue) / 100 : p.discountType === "FIXED" ? p.discountValue : 0;
        manualDiscount = money(Math.min(subtotal, manualDiscount));
        if (manualDiscount > 0 && !can("discount")) return err("Your role cannot give discounts.", 403);
        const customer = p.customerId ? await db.customer.findUnique({ where: { id: p.customerId } }) : null;
        if (p.customerId && !customer) return err("Selected customer no longer exists.");
        const priced = await priceOffers({ subtotal, manualDiscount, promoCode: p.promoCode, customer, redeemPoints: p.redeemPoints, setting });
        if ("error" in priced) return err(priced.error);
        const discountAmount = money(Math.min(subtotal, manualDiscount + priced.promoDiscount + priced.loyaltyDiscount));
        const taxRate = setting?.taxEnabled ? setting.taxRate : 0;
        const taxAmount = money((subtotal - discountAmount) * taxRate / 100);
        const serviceCharge = p.serviceChargeEnabled ? money((subtotal - discountAmount) * (setting?.serviceChargeRate || 0) / 100) : 0;
        const deliveryCharge = p.channel === "DELIVERY" ? deliveryChargeFor(setting, subtotal - discountAmount) : 0;
        const total = money(subtotal - discountAmount + taxAmount + serviceCharge + deliveryCharge);
        const branchId = await resolveBranchId(p.branchId);
        const shortages = await stockShortages(p.items);
        if (shortages.length && (setting?.stockPolicy || "WARN") === "BLOCK")
          return err("Not enough stock: " + shortages.map(x => `${x.name} needs ${x.required} ${x.unit}, only ${x.available} left`).join("; ") + ".", 409);
        const number = await nextOrderNumber(setting?.orderPrefix);
        const est = estimateTimes(p.items.map(i => ({ prepMinutes: byId[i.menuItemId].prepMinutes, quantity: i.quantity })), new Date(), await queueDelayFor(p.items.map(i => byId[i.menuItemId].station)));
        const order = await db.order.create({ data: {
          ...est,
          restaurantId: RID, number, channel: p.channel, tableId: p.channel === "DINE_IN" ? p.tableId || null : null, customerId: p.customerId || null,
          branchId, deliveryAddress: p.channel === "DELIVERY" ? p.address!.trim() : null,
          deliveryCharge, deliveryStatus: p.channel === "DELIVERY" ? "PENDING" : null, riderId: null, riderName: null,
          paymentMethod: p.paymentMethod, paymentReference: null,
          paymentVerification: "NONE", paymentVerifiedBy: null, paymentVerifiedAt: null,
          serviceChargeApplied: p.serviceChargeEnabled,
          promoCode: priced.promo ? priced.promo.code : null, promoDiscount: priced.promoDiscount,
          loyaltyPointsRedeemed: priced.loyaltyPoints, loyaltyDiscount: priced.loyaltyDiscount,
          status: "CONFIRMED", subtotal, discountType: p.discountType || null, discountValue: p.discountValue, discountAmount,
          taxRate, taxAmount, serviceCharge, total, note: p.note || null, createdByName: user.name,
          editTokenHash: crypto.createHash("sha256").update(crypto.randomBytes(32).toString("base64url")).digest("hex"),
          items: { create: p.items.map(i => ({ menuItemId: i.menuItemId, nameSnapshot: byId[i.menuItemId].name, priceSnapshot: byId[i.menuItemId].price, quantity: i.quantity, note: i.note || null, station: byId[i.menuItemId].station })) },
        }});
        const { deducted, lowStock } = await deductRecipeStock(p.items);
        await db.order.update({ where: { id: order.id }, data: { stockDeducted: deducted } });
        for (const low of lowStock)
          await notify("STOCK", "Low stock: " + low.name, `${low.name} is at ${low.stockQty} ${low.unit} (reorder level ${low.reorderLevel}).`);
        await commitOffers(order.id, customer, priced);
        if (p.channel === "DINE_IN" && p.tableId) await db.diningTable.update({ where: { id: p.tableId }, data: { status: "OCCUPIED" } });
        await notify("ORDER", "New order " + number, `${p.channel === "DINE_IN" ? "Dine-in" : p.channel === "DELIVERY" ? "Delivery" : "Takeaway"} order placed — ${await sym()}${Math.round(total).toLocaleString()}.`);
        if (shortages.length) await notify("STOCK", "Stock short on order " + number, shortages.map(x => `${x.name}: needed ${x.required} ${x.unit}, had ${x.available}`).join("; ") + ". Order was still placed (warn mode).");
        await log(user.name, "ORDER_CREATED", number);
        if (discountAmount > 0) await log(user.name, "DISCOUNT", `${number} discount ${await sym()}${Math.round(discountAmount)}${priced.promo ? " promo " + priced.promo.code : ""}${priced.loyaltyPoints ? " loyalty " + priced.loyaltyPoints + " pts" : ""}${manualDiscount ? ` manual ${p.discountType} ${p.discountValue}` : ""}`);
        return NextResponse.json({ ok: true, orderId: order.id, number, stockWarnings: shortages, ...est });
      }
      case "advanceOrder": {
        if (!need("orders") && !need("kitchen")) return err("Not allowed.", 403);
        const o = await db.order.findUnique({ where: { id: payload.orderId }, include: { items: true } });
        if (!o) return err("Order not found.", 404);
        const flow: Record<string, string> = { CONFIRMED: "PREPARING", PREPARING: "READY", READY: "SERVED", SERVED: "COMPLETED" };
        // Kitchen completion is final even if payment is still due — balance stays tracked in Orders/Payments.
        if (o.status === "COMPLETED") return NextResponse.json({ ok: true, status: "COMPLETED" }); // idempotent
        const next = payload.complete && ["READY", "SERVED"].includes(o.status) ? "COMPLETED" : flow[o.status];
        if (!next) return err("Order cannot advance from " + o.status + ".");
        const itemStatus = next === "PREPARING" ? "PREPARING" : next === "READY" ? "READY" : "SERVED";
        await db.orderItem.updateMany({ where: { orderId: o.id, status: { not: "CANCELLED" } }, data: { status: itemStatus } });
        await db.order.update({ where: { id: o.id }, data: { status: next, completedAt: next === "COMPLETED" ? new Date() : null } });
        if (next === "READY") await notify("ORDER", "Order ready " + o.number, "Kitchen marked this order ready.");
        if (next === "COMPLETED") {
          if (o.tableId) {
            const open = await db.order.count({ where: { tableId: o.tableId, status: { in: ["CONFIRMED", "PREPARING", "READY", "SERVED"] } } });
            if (open === 0) await db.diningTable.update({ where: { id: o.tableId }, data: { status: "AVAILABLE" } }); // completion frees the table
          }
          const balance = money(o.total - o.paidAmount);
          await notify("ORDER", "Order completed " + o.number, balance > 0 ? `Completed from kitchen. Payment balance due: ${await sym()}${Math.round(balance).toLocaleString()}.` : "Order completed and fully paid.");
        }
        await log(user.name, "ORDER_" + next, o.number);
        return NextResponse.json({ ok: true, status: next });
      }
      case "advanceItem": {
        if (!need("kitchen")) return err("Your role cannot use Kitchen Display.", 403);
        const it = await db.orderItem.findUnique({ where: { id: payload.itemId }, include: { order: true } });
        if (!it) return err("Item not found.", 404);
        if (it.status === "READY" || it.status === "SERVED") return NextResponse.json({ ok: true, status: it.status }); // idempotent double-click
        const next = it.status === "QUEUED" ? "PREPARING" : it.status === "PREPARING" ? "READY" : null;
        if (!next) return err("Item cannot advance from " + it.status + ".");
        await db.orderItem.update({ where: { id: it.id }, data: { status: next } });
        const siblings = await db.orderItem.findMany({ where: { orderId: it.orderId, status: { not: "CANCELLED" } } });
        const allReady = siblings.every((s: any) => s.id === it.id ? next === "READY" : s.status === "READY" || s.status === "SERVED");
        const anyPreparing = next === "PREPARING" || siblings.some((s: any) => s.status === "PREPARING" || s.status === "READY");
        if (allReady && it.order.status !== "SERVED" && it.order.status !== "COMPLETED") {
          await db.order.update({ where: { id: it.orderId }, data: { status: "READY" } });
          await notify("ORDER", "Order ready " + it.order.number, "All kitchen items are ready.");
        } else if (anyPreparing && it.order.status === "CONFIRMED") {
          await db.order.update({ where: { id: it.orderId }, data: { status: "PREPARING" } });
        }
        return NextResponse.json({ ok: true });
      }
      case "cancelOrder": {
        if (!need("orders")) return err("Not allowed.", 403);
        if (!can("cancelOrder")) return err("Your role cannot cancel orders.", 403);
        const o = await db.order.findUnique({ where: { id: payload.orderId } });
        if (!o) return err("Order not found.", 404);
        if (["READY", "SERVED", "COMPLETED", "CANCELLED"].includes(o.status)) return err("This order cannot be cancelled now. Use a refund instead.");
        if (o.status === "PREPARING" && !payload.reason) return err("A reason is required to cancel an order already in preparation.");
        const restore = o.status === "CONFIRMED";
        await releaseOffers(o);
        await db.order.update({ where: { id: o.id }, data: { status: "CANCELLED", cancelReason: payload.reason || null } });
        await db.orderItem.updateMany({ where: { orderId: o.id }, data: { status: "CANCELLED" } });
        // Restore exactly what was deducted (stockDeducted), then clear
        // the record so a repeat cancel/edit can never restore twice.
        // PREPARING cancels keep the deduction (food already started).
        if (restore) { await restoreOrderStock(o); await db.order.update({ where: { id: o.id }, data: { stockDeducted: {} } }); }
        if (o.tableId) {
          const open = await db.order.count({ where: { tableId: o.tableId, status: { in: ["CONFIRMED", "PREPARING", "READY", "SERVED"] } } });
          if (open === 0) await db.diningTable.update({ where: { id: o.tableId }, data: { status: "AVAILABLE" } });
        }
        await log(user.name, "ORDER_CANCELLED", o.number + (payload.reason ? " — " + payload.reason : ""));
        return NextResponse.json({ ok: true });
      }
      case "recordPayment": {
        if (!need("payments")) return err("Your role cannot record payments.", 403);
        const p = z.object({ orderId: z.string(), method: z.enum(["CASH", "CARD", "BANK", "EASYPAISA", "JAZZCASH", "OTHER"]), amount: z.number().positive(), reference: z.string().optional(), isRefund: z.boolean().default(false), reason: z.string().optional() }).parse(payload);
        const o = await db.order.findUnique({ where: { id: p.orderId } });
        if (!o) return err("Order not found.", 404);
        // Cancelled orders take no new payments. A refund of money
        // actually received before cancellation is still allowed below
        // (refund permission + reason + amount <= paid).
        if (o.status === "CANCELLED" && !p.isRefund)
          return err("This order is cancelled — payments cannot be recorded against it. Record a refund instead if money was received.", 409);
        if (p.isRefund) {
          if (!can("refund")) return err("Your role cannot record refunds.", 403);
          if (!p.reason) return err("Refund reason is required.");
          if (p.amount > o.paidAmount) return err("Refund cannot exceed paid amount.");
        } else if (p.amount > money(o.total - o.paidAmount) + 0.01) return err("Amount exceeds balance " + (await sym()) + Math.round(o.total - o.paidAmount).toLocaleString());
        // Cash payments/refunds belong to the currently open shift (if any).
        const shift = p.method === "CASH" ? await openShift() : null;
        await db.payment.create({ data: { restaurantId: RID, orderId: p.orderId, method: p.method, amount: money(p.amount), reference: p.reference || null, isRefund: p.isRefund, reason: p.reason || null, createdByName: user.name, shiftId: shift?.id || null } });
        const updated = await syncPayment(p.orderId);
        await syncLoyaltyEarn(p.orderId);
        if (!p.isRefund && o.paymentMethod !== p.method)
          await db.order.update({ where: { id: o.id }, data: { paymentMethod: p.method, paymentReference: p.reference || o.paymentReference || null } });
        else if (!p.isRefund && p.reference)
          await db.order.update({ where: { id: o.id }, data: { paymentReference: p.reference } });
        // Staff recording the money by hand also settles a pending manual
        // verification for this order.
        if (!p.isRefund && paymentVerificationOf(o) === "PENDING")
          await db.order.update({ where: { id: o.id }, data: { paymentVerification: "VERIFIED", paymentVerifiedBy: user.name, paymentVerifiedAt: new Date().toISOString() } });
        await notify("PAYMENT", (p.isRefund ? "Refund" : "Payment") + " — " + o.number, `${await sym()}${Math.round(p.amount).toLocaleString()} via ${paymentLabel(p.method)}${p.reference ? " (ref " + p.reference + ")" : ""}. Status: ${updated?.paymentStatus}.`);
        await log(user.name, p.isRefund ? "REFUND" : "PAYMENT", `${o.number} ${await sym()}${Math.round(p.amount)} ${p.method}${p.isRefund && p.reason ? " — reason: " + p.reason : ""}`);
        await autoCompleteDue();
        const after = await db.order.findUnique({ where: { id: p.orderId } });
        return NextResponse.json({ ok: true, paymentStatus: updated?.paymentStatus, paidAmount: updated?.paidAmount, orderStatus: after?.status });
      }
      case "verifyPayment": {
        if (!need("payments")) return err("Your role cannot verify payments.", 403);
        const p = z.object({ orderId: z.string(), amount: z.number().positive().optional(),
          method: z.enum(["CASH", "CARD", "BANK", "EASYPAISA", "JAZZCASH", "OTHER"]).optional(),
          reference: z.string().max(80).optional() }).parse(payload);
        const o = await db.order.findUnique({ where: { id: p.orderId } });
        if (!o) return err("Order not found.", 404);
        if (o.status === "CANCELLED") return err("This order is cancelled — its payment cannot be verified. Reject it or record a refund instead.", 409);
        const state = paymentVerificationOf(o);
        if (state === "VERIFIED") return err("This payment was already verified" + (o.paymentVerifiedBy ? " by " + o.paymentVerifiedBy : "") + ".", 409);
        if (state === "NONE") return err("This order has no payment awaiting verification. Record a payment instead.", 409);
        const balance = money(o.total - (o.paidAmount || 0));
        const amount = money(p.amount ?? balance);
        if (!(amount > 0)) return err("Nothing left to verify — this order has no balance due.", 409);
        if (amount > balance + 0.01) return err("Amount exceeds balance " + (await sym()) + Math.round(balance).toLocaleString());
        const method = p.method || o.paymentMethod || "CASH";
        const reference = p.reference?.trim() || o.paymentReference || null;
        const shift = method === "CASH" ? await openShift() : null;
        await db.payment.create({ data: { restaurantId: RID, orderId: o.id, method, amount, reference, isRefund: false, reason: null, createdByName: user.name, shiftId: shift?.id || null } });
        const updated = await syncPayment(o.id);
        await syncLoyaltyEarn(o.id);
        await db.order.update({ where: { id: o.id }, data: { paymentMethod: method, paymentReference: reference,
          paymentVerification: "VERIFIED", paymentVerifiedBy: user.name, paymentVerifiedAt: new Date().toISOString(), paymentVerificationNote: null } });
        await notify("PAYMENT", "Payment verified — " + o.number, `${await sym()}${Math.round(amount).toLocaleString()} via ${paymentLabel(method)}${reference ? " (ref " + reference + ")" : ""} verified by ${user.name}. Status: ${updated?.paymentStatus}.`);
        await log(user.name, "PAYMENT_VERIFIED", `${o.number} ${await sym()}${Math.round(amount)} ${method}${reference ? " ref " + reference : ""}`);
        await autoCompleteDue();
        const after = await db.order.findUnique({ where: { id: o.id } });
        return NextResponse.json({ ok: true, paymentVerification: "VERIFIED", paymentStatus: updated?.paymentStatus, paidAmount: updated?.paidAmount, orderStatus: after?.status });
      }
      case "rejectPayment": {
        if (!need("payments")) return err("Your role cannot reject payments.", 403);
        const p = z.object({ orderId: z.string(), reason: z.string().max(300).optional() }).parse(payload);
        const o = await db.order.findUnique({ where: { id: p.orderId } });
        if (!o) return err("Order not found.", 404);
        const state = paymentVerificationOf(o);
        if (state === "REJECTED") return NextResponse.json({ ok: true, paymentVerification: "REJECTED" }); // idempotent
        if (state !== "PENDING") return err("This order has no payment awaiting verification.", 409);
        // No payment row is created: the claimed transfer was not received,
        // so the balance stays due for the customer to pay another way.
        await db.order.update({ where: { id: o.id }, data: { paymentVerification: "REJECTED",
          paymentVerifiedBy: user.name, paymentVerifiedAt: new Date().toISOString(),
          paymentVerificationNote: p.reason?.trim() || null } });
        await notify("PAYMENT", "Payment rejected — " + o.number, `Claimed ${paymentLabel(o.paymentMethod)} payment${o.paymentReference ? " (ref " + o.paymentReference + ")" : ""} was not confirmed by ${user.name}${p.reason ? " — " + p.reason.trim() : ""}. Balance ${await sym()}${Math.round(o.total - (o.paidAmount || 0)).toLocaleString()} is still due.`);
        await log(user.name, "PAYMENT_REJECTED", o.number + (p.reason ? " — " + p.reason.trim() : ""));
        return NextResponse.json({ ok: true, paymentVerification: "REJECTED" });
      }
      case "saveCategory": {
        if (!need("menu")) return err("Not allowed.", 403);
        if (!can("menuEdit")) return err("Your role cannot edit the menu or prices.", 403);
        const p = z.object({ id: z.string().optional(), name: z.string().min(1) }).parse(payload);
        const c = p.id ? await db.category.update({ where: { id: p.id }, data: { name: p.name } })
          : await db.category.create({ data: { restaurantId: RID, name: p.name, sortOrder: await db.category.count({ where: { restaurantId: RID } }) } });
        return NextResponse.json({ ok: true, id: c.id });
      }
      case "deleteCategory": {
        if (!need("menu")) return err("Not allowed.", 403);
        if (!can("menuEdit")) return err("Your role cannot edit the menu or prices.", 403);
        await db.category.update({ where: { id: payload.id }, data: { isActive: false } });
        return NextResponse.json({ ok: true });
      }
      case "saveMenuItem": {
        if (!need("menu")) return err("Not allowed.", 403);
        if (!can("menuEdit")) return err("Your role cannot edit the menu or prices.", 403);
        const p = z.object({ id: z.string().optional(), name: z.string().min(1), categoryId: z.string(), price: z.number().min(0), station: z.string(), dietaryTags: z.string().default(""), prepMinutes: z.number().int().min(1).default(10), description: z.string().optional(), isAvailable: z.boolean().default(true),
          imageUrl: z.string().max(600).nullable().optional(), branchId: z.string().nullable().optional(),
          recipe: z.array(z.object({ inventoryItemId: z.string(), quantity: z.number().positive() })).default([]) }).parse(payload);
        if (p.imageUrl && !/^(https?:\/\/|\/)/.test(p.imageUrl)) return err("Image must be an http(s) URL or an uploaded image.");
        const data = { restaurantId: RID, name: p.name, categoryId: p.categoryId, price: p.price, station: p.station, dietaryTags: p.dietaryTags, prepMinutes: p.prepMinutes, description: p.description || null, isAvailable: p.isAvailable, imageUrl: p.imageUrl || null, branchId: p.branchId || null };
        const beforeItem = p.id ? await db.menuItem.findUnique({ where: { id: p.id } }) : null;
        const item = p.id ? await db.menuItem.update({ where: { id: p.id }, data }) : await db.menuItem.create({ data });
        if (beforeItem && beforeItem.price !== p.price)
          await log(user.name, "PRICE_CHANGED", `${p.name}: ${await sym()}${Math.round(beforeItem.price)} -> ${await sym()}${Math.round(p.price)}`);
        await db.recipeIngredient.deleteMany({ where: { menuItemId: item.id } });
        for (const r of p.recipe) await db.recipeIngredient.create({ data: { menuItemId: item.id, inventoryItemId: r.inventoryItemId, quantity: r.quantity } });
        await log(user.name, "MENU_ITEM_SAVED", p.name);
        return NextResponse.json({ ok: true, id: item.id });
      }
      case "toggleItemAvailability": {
        if (!need("menu")) return err("Not allowed.", 403);
        if (!can("menuEdit")) return err("Your role cannot edit the menu or prices.", 403);
        const m = await db.menuItem.findUnique({ where: { id: payload.id } });
        if (!m) return err("Item not found.", 404);
        await db.menuItem.update({ where: { id: m.id }, data: { isAvailable: !m.isAvailable } });
        return NextResponse.json({ ok: true });
      }
      case "deleteMenuItem": {
        if (!need("menu")) return err("Not allowed.", 403);
        if (!can("menuEdit")) return err("Your role cannot edit the menu or prices.", 403);
        await db.menuItem.update({ where: { id: payload.id }, data: { isActive: false } });
        return NextResponse.json({ ok: true });
      }
      case "saveTable": {
        if (!need("tables") && !need("dashboard")) return err("Not allowed.", 403);
        const p = z.object({ id: z.string().optional(), name: z.string().min(1), seats: z.number().int().min(1), zone: z.string().default("Main Hall"), branchId: z.string().nullable().optional() }).parse(payload);
        const branchId = await resolveBranchId(p.branchId);
        const t = p.id ? await db.diningTable.update({ where: { id: p.id }, data: { name: p.name, seats: p.seats, zone: p.zone, ...(p.branchId !== undefined ? { branchId } : {}) } })
          : await db.diningTable.create({ data: { restaurantId: RID, name: p.name, seats: p.seats, zone: p.zone, branchId, posX: 10 + Math.random() * 75, posY: 10 + Math.random() * 75 } });
        return NextResponse.json({ ok: true, id: t.id });
      }
      case "setTableStatus": {
        if (!need("tables") && !need("dashboard")) return err("Not allowed.", 403);
        const p = z.object({ id: z.string(), status: z.enum(["AVAILABLE", "OCCUPIED", "RESERVED", "CLEANING"]) }).parse(payload);
        const table = await db.diningTable.findUnique({ where: { id: p.id } });
        if (!table) return err("Table not found.", 404);
        if (p.status !== "OCCUPIED") {
          const open = await db.order.count({ where: { tableId: p.id, status: { in: ["CONFIRMED", "PREPARING", "READY", "SERVED"] } } });
          if (open > 0) return err(`${table.name} has an open order — complete or cancel it before marking the table ${p.status.toLowerCase()}.`, 409);
        }
        await db.diningTable.update({ where: { id: p.id }, data: { status: p.status } });
        return NextResponse.json({ ok: true });
      }
      case "mergeTables": {
        if (!need("tables") && !need("dashboard")) return err("Not allowed.", 403);
        await db.diningTable.update({ where: { id: payload.id }, data: { mergedWithId: payload.mergedWithId || null } });
        return NextResponse.json({ ok: true });
      }
      case "saveCustomer": {
        if (!need("customers")) return err("Not allowed.", 403);
        const p = z.object({ id: z.string().optional(), name: z.string().min(1), phone: z.string().optional(), email: z.string().optional(), notes: z.string().optional(),
          loyaltyCode: z.string().trim().min(4).max(40).optional() }).parse(payload);
        const c = p.id ? await db.customer.update({ where: { id: p.id }, data: { name: p.name, phone: p.phone || null, email: p.email || null, notes: p.notes || null } })
          : await db.customer.create({ data: { restaurantId: RID, name: p.name, phone: p.phone || null, email: p.email || null, notes: p.notes || null } });
        if (p.loyaltyCode) {
          await db.customer.update({ where: { id: c.id }, data: { loyaltyCodeHash: loyaltyCodeHash(p.loyaltyCode) } });
          await log(user.name, "LOYALTY_CODE_SET", c.name);
          // Plain code returned once so staff can tell the customer.
          return NextResponse.json({ ok: true, id: c.id, loyaltyCode: p.loyaltyCode });
        }
        return NextResponse.json({ ok: true, id: c.id });
      }
      case "setLoyaltyCode": {
        // Staff set/reset (or clear with code:null) a customer's loyalty
        // code. Only its SHA-256 hash is stored; the plain code is
        // returned exactly once in this response for staff to share.
        if (!need("customers")) return err("Not allowed.", 403);
        const p = z.object({ customerId: z.string().min(1),
          code: z.string().trim().min(4).max(40).nullable().optional() }).parse(payload);
        const c = await db.customer.findUnique({ where: { id: p.customerId } });
        if (!c) return err("Customer not found.", 404);
        if (p.code === null) {
          await db.customer.update({ where: { id: c.id }, data: { loyaltyCodeHash: null } });
          await log(user.name, "LOYALTY_CODE_CLEARED", c.name);
          return NextResponse.json({ ok: true, id: c.id, loyaltyCode: null, hasLoyaltyCode: false });
        }
        const code = p.code || generateLoyaltyCode();
        await db.customer.update({ where: { id: c.id }, data: { loyaltyCodeHash: loyaltyCodeHash(code) } });
        await log(user.name, "LOYALTY_CODE_SET", c.name);
        return NextResponse.json({ ok: true, id: c.id, loyaltyCode: code, hasLoyaltyCode: true });
      }
      case "deleteCustomer": {
        if (!need("customers")) return err("Not allowed.", 403);
        await db.customer.delete({ where: { id: payload.id } }).catch(() => null);
        return NextResponse.json({ ok: true });
      }
      case "saveInventory": {
        if (!need("inventory")) return err("Not allowed.", 403);
        const p = z.object({ id: z.string().optional(), name: z.string().min(1), unit: z.string().min(1), stockQty: z.number().min(0), reorderLevel: z.number().min(0), costPerUnit: z.number().min(0) }).parse(payload);
        const r = p.id ? await db.inventoryItem.update({ where: { id: p.id }, data: p }) : await db.inventoryItem.create({ data: { restaurantId: RID, name: p.name, unit: p.unit, stockQty: p.stockQty, reorderLevel: p.reorderLevel, costPerUnit: p.costPerUnit } });
        return NextResponse.json({ ok: true, id: r.id });
      }
      case "adjustStock": {
        if (!need("inventory")) return err("Not allowed.", 403);
        const p = z.object({ id: z.string(), delta: z.number(), reason: z.string().optional() }).parse(payload);
        const r = await db.inventoryItem.findUnique({ where: { id: p.id } });
        if (!r) return err("Item not found.", 404);
        const next = Math.max(0, money(r.stockQty + p.delta));
        await db.inventoryItem.update({ where: { id: p.id }, data: { stockQty: next } });
        await log(user.name, "STOCK_ADJUST", `${r.name} ${p.delta > 0 ? "+" : ""}${p.delta} ${r.unit}${p.reason ? " — " + p.reason : ""}`);
        return NextResponse.json({ ok: true, stockQty: next });
      }
      case "deleteInventory": {
        if (!need("inventory")) return err("Not allowed.", 403);
        await db.inventoryItem.update({ where: { id: payload.id }, data: { isActive: false } });
        return NextResponse.json({ ok: true });
      }
      case "saveStaff": {
        if (!need("staff")) return err("Not allowed.", 403);
        const p = z.object({ id: z.string().optional(), name: z.string().min(1), role: z.string().optional(), roleId: z.string().nullable().optional(), phone: z.string().optional(), status: z.string().default("ACTIVE"),
          email: z.string().trim().optional(), password: z.string().optional() }).parse(payload);
        let roleRow: any = null;
        if (p.roleId) { roleRow = await db.role.findUnique({ where: { id: p.roleId } }); if (!roleRow) return err("Selected role no longer exists."); }
        const roleName = roleRow ? roleRow.name : (p.role || "Staff");
        const existing = p.id ? await db.staff.findUnique({ where: { id: p.id } }) : null;
        if (p.id && !existing) return err("Staff member not found.", 404);
        // Validate login fields BEFORE mutating anything.
        const email = p.email ? p.email.toLowerCase().trim() : null;
        if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return err("Enter a valid login email.");
        if (p.password && p.password.length < 6) return err("Password must be at least 6 characters.");
        // The LINKED login account (if any) and its ACTUAL role — the
        // staff row's roleId alone is never trusted for these checks,
        // because a demoted staff row can still link to an Admin account
        // (resetting its password would be an account takeover).
        const linkedAcct = existing?.userId ? await db.user.findUnique({ where: { id: existing.userId } }) : null;
        const linkedRole = await accountRole(linkedAcct);
        const acctByEmail = email ? await db.user.findUnique({ where: { email } }) : null;
        if (acctByEmail && linkedAcct && acctByEmail.id !== linkedAcct.id)
          return err("That email already belongs to another account.");
        // Privilege-escalation / takeover block for non-SuperAdmins:
        // - cannot edit/deactivate/reset-password staff linked to an
        //   Admin/SuperAdmin account (actual account role), nor attach
        //   such an account by email;
        // - cannot reset password / change email / deactivate a peer-or-
        //   higher account (permissions covering their own);
        // - cannot assign a role >= their own (Admin/SuperAdmin/full
        //   access, any permission they lack, or an equal role) — an
        //   unchanged role on an existing staff row is not an assignment;
        // - cannot change their own role or deactivate themselves.
        if (!user.isSuperAdmin) {
          const roleChanging = !existing || (p.roleId || null) !== (existing.roleId || null);
          if (roleRow && roleChanging) {
            const targetPerms = roleRow.key === "SUPER_ADMIN"
              ? { modules: [...MODULE_KEYS], actions: [...ACTION_KEYS] }
              : sanitizePermissions(roleRow.permissions);
            const fullAccess = MODULE_KEYS.every(m => targetPerms.modules.includes(m)) && ACTION_KEYS.every(a => targetPerms.actions.includes(a));
            if (roleRow.key === "SUPER_ADMIN" || roleRow.key === "ADMIN" || fullAccess)
              return err("Only Super Admin can assign Super Admin or Admin roles.", 403);
            if (!permsCover(user.permissions, targetPerms))
              return err("You cannot assign a role with more access than your own.", 403);
            if (permsCover(targetPerms, user.permissions))
              return err("You cannot assign a role equal to or higher than your own.", 403);
          }
          const sensitive = !!p.password || p.status !== "ACTIVE" ||
            (!!email && !!linkedAcct && (email !== String(linkedAcct.email || "").toLowerCase() ||
              (p.roleId || null) !== (linkedAcct.roleId || null)));
          // Own profile stays editable (own role change / deactivation
          // are blocked separately below); other Admin/SuperAdmin-linked
          // staff are SuperAdmin-only.
          if (linkedRole && linkedAcct.id !== user.id && (linkedRole.key === "SUPER_ADMIN" || linkedRole.key === "ADMIN"))
            return err("Only Super Admin can edit Super Admin or Admin accounts.", 403);
          if (!linkedAcct && existing?.roleId) {
            // Unlinked staff row: its row role is the only signal.
            const curRole = await db.role.findUnique({ where: { id: existing.roleId } });
            if (curRole && (curRole.key === "SUPER_ADMIN" || curRole.key === "ADMIN"))
              return err("Only Super Admin can edit Super Admin or Admin accounts.", 403);
          }
          if (linkedRole && sensitive && linkedAcct.id !== user.id && permsCover(linkedRole.permissions, user.permissions))
            return err("You cannot reset the password, change the email or deactivate an account with access equal to or higher than your own.", 403);
          if (acctByEmail && acctByEmail.id !== existing?.userId && acctByEmail.id !== user.id) {
            // Attaching an existing account by email (then setting its
            // password/role) is a takeover unless it is strictly below.
            const acctRole = await accountRole(acctByEmail);
            if (acctRole && (acctRole.key === "SUPER_ADMIN" || acctRole.key === "ADMIN" || permsCover(acctRole.permissions, user.permissions)))
              return err("Only Super Admin can edit Super Admin or Admin accounts.", 403);
          }
          if (existing?.userId && existing.userId === user.id) {
            if ((p.roleId || null) !== (existing.roleId || null))
              return err("You cannot change your own role.", 403);
            if (p.status !== "ACTIVE")
              return err("You cannot deactivate your own account.", 403);
          }
        }
        const s = p.id ? await db.staff.update({ where: { id: p.id }, data: { name: p.name, role: roleName, roleId: p.roleId || null, phone: p.phone || null, status: p.status } })
          : await db.staff.create({ data: { restaurantId: RID, name: p.name, role: roleName, roleId: p.roleId || null, phone: p.phone || null, status: p.status } });
        // Optional login account linked to this staff member
        if (email) {
          let acct = linkedAcct || acctByEmail;
          if (!acct) {
            if (!p.password) return err("Set a login password (at least 6 characters) for the new account.");
            acct = await db.user.create({ data: { restaurantId: RID, name: p.name, email, role: roleRow?.key || "CUSTOM", roleId: p.roleId || null, passwordHash: await bcrypt.hash(p.password, 10) } });
          } else {
            // Keep legacy user.role in sync with roleId: clearing roleId
            // must not leave a legacy ADMIN/SUPER_ADMIN role behind
            // (currentUser falls back to it when roleId is null).
            const data: any = { name: p.name, email, role: roleRow?.key || "CUSTOM", roleId: p.roleId || null, isActive: p.status === "ACTIVE" };
            if (p.password) data.passwordHash = await bcrypt.hash(p.password, 10);
            acct = await db.user.update({ where: { id: acct.id }, data });
          }
          await db.staff.update({ where: { id: s.id }, data: { userId: acct.id, email } });
        } else if (linkedAcct) {
          await db.user.update({ where: { id: linkedAcct.id }, data: { isActive: p.status === "ACTIVE" } }).catch(() => null);
        }
        await log(user.name, "STAFF_SAVED", p.name + " — " + roleName);
        if ((existing?.roleId || null) !== (p.roleId || null))
          await log(user.name, "ROLE_ASSIGNED", `${p.name} assigned role ${roleName}`);
        return NextResponse.json({ ok: true, id: s.id });
      }
      case "saveRole": {
        if (!user.isSuperAdmin) return err("Only Super Admin can manage roles.", 403);
        const p = z.object({ id: z.string().optional(), name: z.string().min(1), description: z.string().optional(),
          permissions: z.object({ modules: z.array(z.string()).default([]), actions: z.array(z.string()).default([]) }) }).parse(payload);
        const perms = sanitizePermissions(p.permissions);
        if (p.id) {
          const existing = await db.role.findUnique({ where: { id: p.id } });
          if (!existing) return err("Role not found.", 404);
          if (existing.key === "SUPER_ADMIN") return err("Super Admin always has full access and cannot be restricted.", 403);
          const r = await db.role.update({ where: { id: p.id }, data: { name: p.name, description: p.description || null, permissions: perms } });
          await log(user.name, "ROLE_UPDATED", p.name);
          return NextResponse.json({ ok: true, id: r.id });
        }
        const dupe = await db.role.findMany({ where: { restaurantId: RID, name: p.name } });
        if (dupe.length) return err("A role with this name already exists.");
        const r = await db.role.create({ data: { restaurantId: RID, key: "CUSTOM_" + Date.now().toString(36).toUpperCase(), name: p.name, description: p.description || null, permissions: perms, isSystem: false } });
        await log(user.name, "ROLE_CREATED", p.name);
        return NextResponse.json({ ok: true, id: r.id });
      }
      case "deleteRole": {
        if (!user.isSuperAdmin) return err("Only Super Admin can manage roles.", 403);
        const role = await db.role.findUnique({ where: { id: payload.id } });
        if (!role) return err("Role not found.", 404);
        if (role.key === "SUPER_ADMIN" || role.isSystem) return err("System roles cannot be deleted.", 403);
        const assigned = await db.user.count({ where: { roleId: role.id } });
        if (assigned > 0) return err("This role is assigned to " + assigned + " login account(s). Reassign them first.");
        await db.staff.updateMany({ where: { roleId: role.id }, data: { roleId: null } });
        await db.role.delete({ where: { id: role.id } });
        await log(user.name, "ROLE_DELETED", role.name);
        return NextResponse.json({ ok: true });
      }
      case "deleteStaff": {
        if (!need("staff")) return err("Not allowed.", 403);
        const st = await db.staff.findUnique({ where: { id: payload.id } });
        if (!st) return err("Staff member not found.", 404);
        if (!user.isSuperAdmin) {
          // Linked account's ACTUAL role decides, not the staff row's.
          const linkedAcct = st.userId ? await db.user.findUnique({ where: { id: st.userId } }) : null;
          const linkedRole = await accountRole(linkedAcct);
          if (linkedRole && (linkedRole.key === "SUPER_ADMIN" || linkedRole.key === "ADMIN"))
            return err("Only Super Admin can deactivate Super Admin or Admin accounts.", 403);
          if (linkedRole && linkedAcct.id !== user.id && permsCover(linkedRole.permissions, user.permissions))
            return err("You cannot deactivate an account with access equal to or higher than your own.", 403);
          if (!linkedAcct && st.roleId) {
            const curRole = await db.role.findUnique({ where: { id: st.roleId } });
            if (curRole && (curRole.key === "SUPER_ADMIN" || curRole.key === "ADMIN"))
              return err("Only Super Admin can deactivate Super Admin or Admin accounts.", 403);
          }
        }
        if (st?.userId && st.userId === user.id) return err("You cannot deactivate your own account.", 403);
        await db.staff.update({ where: { id: payload.id }, data: { status: "INACTIVE" } });
        if (st?.userId) await db.user.update({ where: { id: st.userId }, data: { isActive: false } }).catch(() => null);
        return NextResponse.json({ ok: true });
      }
      case "saveSettings": {
        if (!need("settings")) return err("Not allowed.", 403);
        const p = z.object({ restaurantName: z.string().min(1), currency: z.string().min(1), taxEnabled: z.boolean(), taxRate: z.number().min(0).max(100), serviceChargeRate: z.number().min(0).max(100), receiptFooter: z.string(), orderPrefix: z.string().min(1).max(6), stockPolicy: z.enum(["WARN", "BLOCK"]).default("WARN"),
          deliveryCharge: z.number().min(0).max(100000).default(150), deliveryFreeAbove: z.number().min(0).max(10000000).default(2000),
          loyaltyPointsPer100: z.number().min(0).max(1000).default(1), loyaltyPointValue: z.number().min(0).max(10000).default(1),
          paymentMethods: z.record(z.string(), z.object({ enabled: z.boolean(), details: z.string().max(300).default("") })).optional() }).parse(payload);
        const prevSetting = await db.setting.findUnique({ where: { restaurantId: RID } });
        const data = { ...p, paymentMethods: normalizePaymentMethods(p.paymentMethods ?? prevSetting?.paymentMethods) };
        if (!Object.values(data.paymentMethods).some(m => m.enabled)) return err("Enable at least one payment method.");
        await db.setting.update({ where: { restaurantId: RID }, data });
        const changes = prevSetting ? Object.entries(p).filter(([k, v]) => typeof v !== "object" && (prevSetting as any)[k] !== v).map(([k, v]) => `${k}=${v}`) : [];
        await log(user.name, "SETTINGS", "Settings updated" + (changes.length ? ": " + changes.join(", ") : ""));
        return NextResponse.json({ ok: true });
      }
      case "markNotificationsRead": {
        if (!need("notifications")) return err("Not allowed.", 403);
        // Per-user read state: only this user's view changes.
        const all = await db.notification.findMany({ where: { restaurantId: RID }, orderBy: { createdAt: "desc" }, take: 200 });
        const mine = new Set((await db.notificationRead.findMany({ where: { userId: user.id } })).map((r: any) => r.notificationId));
        for (const n of all) if (!n.isRead && !mine.has(n.id))
          await db.notificationRead.create({ data: { userId: user.id, notificationId: n.id } });
        return NextResponse.json({ ok: true });
      }
      case "markNotificationRead": {
        if (!need("notifications")) return err("Not allowed.", 403);
        const p = z.object({ id: z.string().min(1) }).parse(payload);
        const exists = await db.notificationRead.findMany({ where: { userId: user.id, notificationId: p.id } });
        if (!exists.length) await db.notificationRead.create({ data: { userId: user.id, notificationId: p.id } });
        return NextResponse.json({ ok: true });
      }
      case "holdOrder": {
        if (!need("pos")) return err("Your role cannot use POS.", 403);
        const p = z.object({ label: z.string().min(1).max(80), cart: z.any() }).parse(payload);
        const h = await db.heldOrder.create({ data: { restaurantId: RID, label: p.label, cart: p.cart, createdByName: user.name } });
        await log(user.name, "ORDER_HELD", p.label);
        return NextResponse.json({ ok: true, id: h.id });
      }
      case "deleteHeldOrder": {
        if (!need("pos")) return err("Your role cannot use POS.", 403);
        await db.heldOrder.delete({ where: { id: payload.id } }).catch(() => null);
        return NextResponse.json({ ok: true });
      }
      case "quickAddCustomer": {
        if (!need("pos") && !need("customers")) return err("Not allowed.", 403);
        const p = z.object({ name: z.string().min(1), phone: z.string().optional() }).parse(payload);
        const c = await db.customer.create({ data: { restaurantId: RID, name: p.name, phone: p.phone || null } });
        return NextResponse.json({ ok: true, id: c.id, customer: c });
      }
      case "transferOrder": {
        if (!need("pos") && !need("orders")) return err("Not allowed.", 403);
        const p = z.object({ orderId: z.string(), tableId: z.string() }).parse(payload);
        const o = await db.order.findUnique({ where: { id: p.orderId } });
        if (!o) return err("Order not found.", 404);
        if (["COMPLETED", "CANCELLED"].includes(o.status)) return err("Completed/cancelled orders cannot be transferred.");
        const t = await db.diningTable.findUnique({ where: { id: p.tableId } });
        if (!t) return err("Table not found.", 404);
        const oldTableId = o.tableId;
        await db.order.update({ where: { id: o.id }, data: { tableId: p.tableId, channel: "DINE_IN" } });
        await db.diningTable.update({ where: { id: p.tableId }, data: { status: "OCCUPIED" } });
        if (oldTableId && oldTableId !== p.tableId) {
          const open = await db.order.count({ where: { tableId: oldTableId, status: { in: ["CONFIRMED", "PREPARING", "READY", "SERVED"] } } });
          if (open === 0) await db.diningTable.update({ where: { id: oldTableId }, data: { status: "AVAILABLE" } });
        }
        await notify("TABLE", "Order transferred " + o.number, "Moved to table " + t.name + ".");
        await log(user.name, "ORDER_TRANSFERRED", o.number + " -> " + t.name);
        return NextResponse.json({ ok: true });
      }
      // ---------- Batch 2: Cash Register & Shifts ----------
      case "openShift": {
        if (!need("cash")) return err("Your role cannot use the Cash Register.", 403);
        const p = z.object({ openingCash: z.number().min(0), note: z.string().optional() }).parse(payload);
        const existing = await openShift();
        if (existing) return err("A shift is already open (opened by " + existing.openedByName + "). Close it first.", 409);
        const shift = await db.cashShift.create({ data: { restaurantId: RID, status: "OPEN", openingCash: money(p.openingCash), note: p.note || null, openedById: user.id, openedByName: user.name, openedAt: new Date().toISOString() } });
        await notify("CASH", "Shift opened", `${user.name} opened a shift with ${await sym()}${Math.round(p.openingCash).toLocaleString()} opening cash.`);
        await log(user.name, "SHIFT_OPENED", `Opening ${await sym()}${Math.round(p.openingCash)}`);
        return NextResponse.json({ ok: true, id: shift.id });
      }
      case "cashEntry": {
        if (!need("cash")) return err("Your role cannot use the Cash Register.", 403);
        const p = z.object({ type: z.enum(["IN", "OUT"]), amount: z.number().positive(), reason: z.string().min(1) }).parse(payload);
        const shift = await openShift();
        if (!shift) return err("No shift is open. Open a shift first.", 409);
        const entry = await db.cashEntry.create({ data: { restaurantId: RID, shiftId: shift.id, type: p.type, amount: money(p.amount), reason: p.reason.trim(), createdById: user.id, createdByName: user.name } });
        await log(user.name, p.type === "IN" ? "CASH_IN" : "CASH_OUT", `${await sym()}${Math.round(p.amount)} — ${p.reason.trim()}`);
        return NextResponse.json({ ok: true, id: entry.id });
      }
      case "closeShift": {
        if (!need("cash")) return err("Your role cannot use the Cash Register.", 403);
        const p = z.object({ countedCash: z.number().min(0), note: z.string().optional() }).parse(payload);
        const shift = await openShift();
        if (!shift) return err("No shift is open.", 409);
        const totals = await shiftTotals(shift);
        const countedCash = money(p.countedCash);
        const difference = money(countedCash - totals.expectedCash);
        await db.cashShift.update({ where: { id: shift.id }, data: {
          status: "CLOSED", ...totals, countedCash, difference,
          closeNote: p.note || null, closedById: user.id, closedByName: user.name, closedAt: new Date().toISOString(),
        }});
        await notify("CASH", "Shift closed", `Expected ${await sym()}${Math.round(totals.expectedCash).toLocaleString()}, counted ${await sym()}${Math.round(countedCash).toLocaleString()}, difference ${await sym()}${Math.round(difference).toLocaleString()}.`);
        await log(user.name, "SHIFT_CLOSED", `Expected ${await sym()}${Math.round(totals.expectedCash)}, counted ${await sym()}${Math.round(countedCash)}, diff ${await sym()}${Math.round(difference)}`);
        return NextResponse.json({ ok: true, ...totals, countedCash, difference });
      }
      // ---------- Batch 2: Expenses ----------
      case "saveExpense": {
        if (!need("expenses")) return err("Your role cannot manage expenses.", 403);
        const p = z.object({ id: z.string().optional(), category: z.enum(EXPENSE_CATEGORIES), description: z.string().min(1),
          amount: z.number().positive(), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), method: z.enum(["CASH", "CARD", "BANK", "EASYPAISA", "JAZZCASH", "OTHER"]), note: z.string().optional() }).parse(payload);
        const isApprover = user.isSuperAdmin || user.roleKey === "ADMIN";
        const existing = p.id ? await db.expense.findUnique({ where: { id: p.id } }) : null;
        if (p.id && !existing) return err("Expense not found.", 404);
        if (existing && !isApprover && !(existing.createdById === user.id && existing.status === "PENDING"))
          return err("You can only edit your own pending expenses.", 403);
        if (existing?.shiftId && existing.status === "APPROVED") {
          const linked = await db.cashShift.findUnique({ where: { id: existing.shiftId } });
          if (linked?.status === "CLOSED") return err("This cash expense belongs to a closed shift and cannot be changed.", 409);
        }
        const shift = p.method === "CASH" ? await openShift() : null;
        const data = { restaurantId: RID, category: p.category, description: p.description.trim(), amount: money(p.amount),
          date: p.date, method: p.method, note: p.note || null, shiftId: shift?.id || null };
        if (existing) {
          // Editing an approved expense by a non-approver is blocked above;
          // approver edits keep status. Non-approver edit stays pending.
          await db.expense.update({ where: { id: existing.id }, data });
          await log(user.name, "EXPENSE_UPDATED", `${p.category} ${await sym()}${Math.round(p.amount)} — ${p.description.trim()}`);
          return NextResponse.json({ ok: true, id: existing.id, status: existing.status });
        }
        const status = isApprover ? "APPROVED" : "PENDING";
        const exp = await db.expense.create({ data: { ...data, status, createdById: user.id, createdByName: user.name,
          approvedByName: isApprover ? user.name : null, approvedAt: isApprover ? new Date().toISOString() : null } });
        if (status === "PENDING") await notify("EXPENSE", "Expense approval needed", `${user.name}: ${p.category} ${await sym()}${Math.round(p.amount).toLocaleString()} — ${p.description.trim()}`);
        await log(user.name, "EXPENSE_CREATED", `${p.category} ${await sym()}${Math.round(p.amount)} (${status}) — ${p.description.trim()}`);
        return NextResponse.json({ ok: true, id: exp.id, status });
      }
      case "setExpenseStatus": {
        if (!need("expenses")) return err("Your role cannot manage expenses.", 403);
        if (!user.isSuperAdmin && user.roleKey !== "ADMIN") return err("Only Admin or Super Admin can approve or reject expenses.", 403);
        const p = z.object({ id: z.string(), status: z.enum(["APPROVED", "REJECTED"]) }).parse(payload);
        const exp = await db.expense.findUnique({ where: { id: p.id } });
        if (!exp) return err("Expense not found.", 404);
        if (exp.status === p.status) return NextResponse.json({ ok: true, status: exp.status });
        const data: any = { status: p.status, approvedByName: p.status === "APPROVED" ? user.name : null,
          approvedAt: p.status === "APPROVED" ? new Date().toISOString() : null, reviewedByName: user.name };
        // Approving a cash expense whose shift already closed: keep it in
        // reports (by date) but out of that closed shift's totals.
        if (exp.shiftId) {
          const linked = await db.cashShift.findUnique({ where: { id: exp.shiftId } });
          if (linked?.status === "CLOSED" && exp.status !== "APPROVED") data.shiftId = null;
          else if (linked?.status === "CLOSED" && exp.status === "APPROVED") return err("This cash expense belongs to a closed shift and cannot be changed.", 409);
        }
        await db.expense.update({ where: { id: exp.id }, data });
        await notify("EXPENSE", "Expense " + p.status.toLowerCase(), `${exp.category} ${await sym()}${Math.round(exp.amount).toLocaleString()} — ${exp.description} (${p.status.toLowerCase()} by ${user.name})`);
        await log(user.name, "EXPENSE_" + p.status, `${exp.category} ${await sym()}${Math.round(exp.amount)} — ${exp.description}`);
        return NextResponse.json({ ok: true, status: p.status });
      }
      case "deleteExpense": {
        if (!need("expenses")) return err("Your role cannot manage expenses.", 403);
        const exp = await db.expense.findUnique({ where: { id: payload.id } });
        if (!exp) return err("Expense not found.", 404);
        const isApprover = user.isSuperAdmin || user.roleKey === "ADMIN";
        if (!isApprover && !(exp.createdById === user.id && exp.status === "PENDING"))
          return err("You can only delete your own pending expenses.", 403);
        if (exp.shiftId && exp.status === "APPROVED") {
          const linked = await db.cashShift.findUnique({ where: { id: exp.shiftId } });
          if (linked?.status === "CLOSED") return err("This cash expense belongs to a closed shift and cannot be deleted.", 409);
        }
        await db.expense.delete({ where: { id: exp.id } });
        await log(user.name, "EXPENSE_DELETED", `${exp.category} ${await sym()}${Math.round(exp.amount)} — ${exp.description}`);
        return NextResponse.json({ ok: true });
      }
      // ---------- Batch 2: Suppliers & Purchases ----------
      case "saveSupplier": {
        if (!need("purchases")) return err("Your role cannot manage purchases.", 403);
        const p = z.object({ id: z.string().optional(), name: z.string().min(1), phone: z.string().optional(),
          email: z.string().optional(), address: z.string().optional() }).parse(payload);
        const data = { name: p.name.trim(), phone: p.phone || null, email: p.email || null, address: p.address || null };
        const s = p.id ? await db.supplier.update({ where: { id: p.id }, data })
          : await db.supplier.create({ data: { restaurantId: RID, ...data, isActive: true } });
        await log(user.name, "SUPPLIER_SAVED", p.name.trim());
        return NextResponse.json({ ok: true, id: s.id });
      }
      case "deleteSupplier": {
        if (!need("purchases")) return err("Your role cannot manage purchases.", 403);
        const s = await db.supplier.findUnique({ where: { id: payload.id } });
        if (!s) return err("Supplier not found.", 404);
        await db.supplier.update({ where: { id: s.id }, data: { isActive: false } });
        await log(user.name, "SUPPLIER_DELETED", s.name);
        return NextResponse.json({ ok: true });
      }
      case "savePurchase": {
        if (!need("purchases")) return err("Your role cannot manage purchases.", 403);
        const p = z.object({ id: z.string().optional(), supplierId: z.string().min(1),
          date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), note: z.string().optional(),
          items: z.array(z.object({ inventoryItemId: z.string().min(1), quantity: z.number().positive(), unitCost: z.number().min(0) })).min(1) }).parse(payload);
        const supplier = await db.supplier.findUnique({ where: { id: p.supplierId } });
        if (!supplier || supplier.isActive === false) return err("Select a valid supplier.");
        const inv = await db.inventoryItem.findMany({ where: { id: { in: p.items.map(i => i.inventoryItemId) } } });
        const byId = Object.fromEntries(inv.map((i: any) => [i.id, i]));
        for (const i of p.items) if (!byId[i.inventoryItemId]) return err("An inventory item no longer exists.");
        const items = p.items.map(i => ({ inventoryItemId: i.inventoryItemId, name: byId[i.inventoryItemId].name,
          unit: byId[i.inventoryItemId].unit, quantity: i.quantity, unitCost: money(i.unitCost),
          lineTotal: money(i.quantity * i.unitCost) }));
        const total = money(items.reduce((s, i) => s + i.lineTotal, 0));
        if (p.id) {
          const existing = await db.purchase.findUnique({ where: { id: p.id } });
          if (!existing) return err("Purchase not found.", 404);
          if (existing.status === "RECEIVED") return err("A received purchase cannot be edited.", 409);
          await db.purchase.update({ where: { id: p.id }, data: { supplierId: p.supplierId, supplierName: supplier.name, date: p.date, note: p.note || null, items, total } });
          await log(user.name, "PURCHASE_UPDATED", `${supplier.name} ${await sym()}${Math.round(total)}`);
          return NextResponse.json({ ok: true, id: p.id, total });
        }
        const pur = await db.purchase.create({ data: { restaurantId: RID, supplierId: p.supplierId, supplierName: supplier.name,
          date: p.date, note: p.note || null, items, total, status: "PENDING", createdById: user.id, createdByName: user.name } });
        await log(user.name, "PURCHASE_CREATED", `${supplier.name} ${await sym()}${Math.round(total)} (${items.length} item${items.length === 1 ? "" : "s"})`);
        return NextResponse.json({ ok: true, id: pur.id, total });
      }
      case "receivePurchase": {
        if (!need("purchases")) return err("Your role cannot manage purchases.", 403);
        const pur = await db.purchase.findUnique({ where: { id: payload.id } });
        if (!pur) return err("Purchase not found.", 404);
        if (pur.status === "RECEIVED") return err("This purchase was already received — stock was added once.", 409);
        for (const line of pur.items || []) {
          const item = await db.inventoryItem.findUnique({ where: { id: line.inventoryItemId } });
          if (!item) continue;
          const newStock = money(item.stockQty + line.quantity);
          // Weighted-average cost so recipe costing stays accurate.
          const newCost = newStock > 0
            ? money((item.stockQty * item.costPerUnit + line.quantity * line.unitCost) / newStock)
            : money(line.unitCost);
          await db.inventoryItem.update({ where: { id: item.id }, data: { stockQty: newStock, costPerUnit: newCost, isActive: true } });
        }
        await db.purchase.update({ where: { id: pur.id }, data: { status: "RECEIVED", receivedAt: new Date().toISOString(), receivedByName: user.name } });
        await notify("PURCHASE", "Purchase received", `${pur.supplierName} — ${await sym()}${Math.round(pur.total).toLocaleString()} added to stock.`);
        await log(user.name, "PURCHASE_RECEIVED", `${pur.supplierName} ${await sym()}${Math.round(pur.total)}`);
        return NextResponse.json({ ok: true });
      }
      case "deletePurchase": {
        if (!need("purchases")) return err("Your role cannot manage purchases.", 403);
        const pur = await db.purchase.findUnique({ where: { id: payload.id } });
        if (!pur) return err("Purchase not found.", 404);
        if (pur.status === "RECEIVED") return err("A received purchase cannot be deleted (stock already added).", 409);
        await db.purchase.delete({ where: { id: pur.id } });
        await log(user.name, "PURCHASE_DELETED", `${pur.supplierName} ${await sym()}${Math.round(pur.total)}`);
        return NextResponse.json({ ok: true });
      }
      // ---------- Batch 2: Waste log ----------
      case "logWaste": {
        if (!need("inventory")) return err("Your role cannot manage inventory / waste.", 403);
        const p = z.object({ inventoryItemId: z.string().min(1), quantity: z.number().positive(),
          reason: z.enum(["EXPIRY", "SPOILAGE", "OTHER"]), note: z.string().optional(),
          date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }).parse(payload);
        const item = await db.inventoryItem.findUnique({ where: { id: p.inventoryItemId } });
        if (!item) return err("Inventory item not found.", 404);
        if (p.quantity > item.stockQty) return err(`Only ${item.stockQty} ${item.unit} of ${item.name} in stock — waste cannot exceed stock.`, 409);
        const cost = money(p.quantity * item.costPerUnit);
        const waste = await db.wasteLog.create({ data: { restaurantId: RID, inventoryItemId: item.id, itemName: item.name,
          unit: item.unit, quantity: p.quantity, reason: p.reason, note: p.note || null,
          date: p.date || new Date().toISOString().slice(0, 10), unitCost: item.costPerUnit, cost,
          createdById: user.id, createdByName: user.name } });
        await db.inventoryItem.update({ where: { id: item.id }, data: { stockQty: money(item.stockQty - p.quantity) } });
        await log(user.name, "WASTE_LOGGED", `${item.name} ${p.quantity} ${item.unit} (${p.reason}) ${await sym()}${Math.round(cost)}`);
        return NextResponse.json({ ok: true, id: waste.id, cost });
      }
      case "deleteWaste": {
        if (!need("inventory")) return err("Your role cannot manage inventory / waste.", 403);
        const waste = await db.wasteLog.findUnique({ where: { id: payload.id } });
        if (!waste) return err("Waste entry not found.", 404);
        const item = await db.inventoryItem.findUnique({ where: { id: waste.inventoryItemId } });
        if (item) await db.inventoryItem.update({ where: { id: item.id }, data: { stockQty: money(item.stockQty + waste.quantity) } });
        await db.wasteLog.delete({ where: { id: waste.id } });
        await log(user.name, "WASTE_DELETED", `${waste.itemName} ${waste.quantity} ${waste.unit} restored to stock`);
        return NextResponse.json({ ok: true });
      }

      // ---------- Batch 3: Reservations ----------
      case "saveReservation": {
        if (!need("reservations") && !need("dashboard")) return err("Your role cannot manage reservations.", 403);
        const p = z.object({ id: z.string().optional(), tableId: z.string().min(1),
          date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), time: z.string().regex(/^\d{2}:\d{2}$/),
          durationMinutes: z.number().int().min(15).max(480).default(90),
          guests: z.number().int().min(1).max(100), name: z.string().trim().min(1).max(80),
          phone: z.string().trim().min(5).max(25), note: z.string().max(300).optional(),
          status: z.enum(["PENDING", "BOOKED", "SEATED", "COMPLETED", "CANCELLED", "NO_SHOW"]).default("BOOKED") }).parse(payload);
        const table = await db.diningTable.findUnique({ where: { id: p.tableId } });
        if (!table) return err("Select a valid table.");
        // Guests must fit the table; upcoming reservations cannot be in
        // the past (Asia/Karachi). Same rule as the public reserve API.
        const invalid = validateReservation({ table, guests: p.guests, date: p.date, time: p.time, status: p.status });
        if (invalid) return err(invalid);
        if (["PENDING", "BOOKED", "SEATED"].includes(p.status)) {
          const clash = await reservationConflict(p.tableId, p.date, p.time, p.durationMinutes, p.id);
          if (clash) return err(`Table ${table.name} already has a reservation on ${clash.date} at ${clash.time} (${clash.name}, ${clash.guests} guests). Pick another time or table.`, 409);
        }
        const data = { restaurantId: RID, tableId: p.tableId, branchId: table.branchId || await resolveBranchId(null),
          date: p.date, time: p.time, durationMinutes: p.durationMinutes, guests: p.guests,
          name: p.name, phone: p.phone, note: p.note || null, status: p.status };
        const r = p.id ? await db.reservation.update({ where: { id: p.id }, data })
          : await db.reservation.create({ data: { ...data, source: "ADMIN", createdByName: user.name } });
        if (p.status === "SEATED") await db.diningTable.update({ where: { id: p.tableId }, data: { status: "OCCUPIED" } });
        await log(user.name, "RESERVATION_SAVED", `${p.name} · Table ${table.name} · ${p.date} ${p.time} · ${p.guests} guests · ${p.status}`);
        return NextResponse.json({ ok: true, id: r.id });
      }
      case "setReservationStatus": {
        if (!need("reservations") && !need("dashboard")) return err("Your role cannot manage reservations.", 403);
        const p = z.object({ id: z.string(), status: z.enum(["PENDING", "BOOKED", "SEATED", "COMPLETED", "CANCELLED", "NO_SHOW"]) }).parse(payload);
        const r = await db.reservation.findUnique({ where: { id: p.id } });
        if (!r) return err("Reservation not found.", 404);
        if (["PENDING", "BOOKED", "SEATED"].includes(p.status)) {
          const tbl = await db.diningTable.findUnique({ where: { id: r.tableId } });
          const invalid = validateReservation({ table: tbl, guests: r.guests, date: r.date, time: r.time, status: p.status });
          if (invalid) return err(invalid, 409);
        }
        if (["BOOKED", "SEATED"].includes(p.status)) {
          const clash = await reservationConflict(r.tableId, r.date, r.time, r.durationMinutes || 90, r.id);
          if (clash) return err(`Table already reserved at ${clash.time} by ${clash.name}.`, 409);
        }
        await db.reservation.update({ where: { id: r.id }, data: { status: p.status } });
        const table = await db.diningTable.findUnique({ where: { id: r.tableId } });
        if (table && p.status === "SEATED") await db.diningTable.update({ where: { id: table.id }, data: { status: "OCCUPIED" } });
        if (table && ["COMPLETED", "CANCELLED", "NO_SHOW"].includes(p.status) && table.status === "RESERVED")
          await db.diningTable.update({ where: { id: table.id }, data: { status: "AVAILABLE" } });
        await log(user.name, "RESERVATION_" + p.status, `${r.name} · ${r.date} ${r.time}`);
        return NextResponse.json({ ok: true, status: p.status });
      }
      case "deleteReservation": {
        if (!need("reservations")) return err("Your role cannot manage reservations.", 403);
        await db.reservation.delete({ where: { id: payload.id } }).catch(() => null);
        return NextResponse.json({ ok: true });
      }
      // ---------- Batch 3: Delivery ----------
      case "assignRider": {
        if (!need("delivery") && !need("orders")) return err("Your role cannot manage delivery.", 403);
        const p = z.object({ orderId: z.string(), riderId: z.string().nullable() }).parse(payload);
        const o = await db.order.findUnique({ where: { id: p.orderId } });
        if (!o) return err("Order not found.", 404);
        if (o.channel !== "DELIVERY") return err("Only delivery orders get a rider.");
        if (["DELIVERED"].includes(o.deliveryStatus || "")) return err("This order is already delivered.", 409);
        let riderName: string | null = null;
        if (p.riderId) {
          const st = await db.staff.findUnique({ where: { id: p.riderId } });
          if (!st || st.status !== "ACTIVE") return err("Select an active staff member as rider.");
          riderName = st.name;
        }
        const deliveryStatus = p.riderId ? (o.deliveryStatus === "OUT_FOR_DELIVERY" ? "OUT_FOR_DELIVERY" : "ASSIGNED") : "PENDING";
        await db.order.update({ where: { id: o.id }, data: { riderId: p.riderId, riderName, deliveryStatus } });
        await notify("DELIVERY", "Rider " + (riderName ? "assigned" : "unassigned") + " — " + o.number,
          riderName ? `${riderName} will deliver to ${o.deliveryAddress || "the customer"}.` : "Rider assignment removed.");
        await log(user.name, "RIDER_ASSIGNED", `${o.number} -> ${riderName || "unassigned"}`);
        return NextResponse.json({ ok: true, deliveryStatus, riderName });
      }
      case "setDeliveryStatus": {
        if (!need("delivery") && !need("orders")) return err("Your role cannot manage delivery.", 403);
        const p = z.object({ orderId: z.string(), status: z.enum(["PENDING", "ASSIGNED", "OUT_FOR_DELIVERY", "DELIVERED"]) }).parse(payload);
        const o = await db.order.findUnique({ where: { id: p.orderId } });
        if (!o) return err("Order not found.", 404);
        if (o.channel !== "DELIVERY") return err("Only delivery orders have a delivery status.");
        const flow = ["PENDING", "ASSIGNED", "OUT_FOR_DELIVERY", "DELIVERED"];
        const cur = flow.indexOf(o.deliveryStatus || "PENDING"), next = flow.indexOf(p.status);
        if (next === cur) return NextResponse.json({ ok: true, deliveryStatus: p.status });
        if (next !== cur + 1 && !(p.status === "PENDING" && cur <= 1))
          return err(`Delivery moves step by step: Pending → Rider assigned → Out for delivery → Delivered. Current: ${(o.deliveryStatus || "PENDING").replace(/_/g, " ")}.`, 409);
        if (p.status === "ASSIGNED" && !o.riderId) return err("Assign a rider first.", 409);
        const data: any = { deliveryStatus: p.status };
        if (p.status === "DELIVERED" && !["COMPLETED", "CANCELLED"].includes(o.status)) {
          data.status = "COMPLETED"; data.completedAt = new Date().toISOString();
        }
        await db.order.update({ where: { id: o.id }, data });
        await notify("DELIVERY", "Delivery update — " + o.number, `Status: ${p.status.replace(/_/g, " ").toLowerCase()}${o.riderName ? " · Rider " + o.riderName : ""}.`);
        await log(user.name, "DELIVERY_" + p.status, o.number);
        return NextResponse.json({ ok: true, deliveryStatus: p.status });
      }
      // ---------- Batch 3: Promo codes & loyalty ----------
      case "savePromo": {
        if (!need("offers")) return err("Your role cannot manage offers.", 403);
        const p = z.object({ id: z.string().optional(), code: z.string().trim().min(2).max(40),
          type: z.enum(["PERCENT", "FIXED"]), value: z.number().positive(),
          minOrder: z.number().min(0).default(0), expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
          usageLimit: z.number().int().min(0).default(0), isActive: z.boolean().default(true) }).parse(payload);
        if (p.type === "PERCENT" && p.value > 100) return err("Percent discount cannot exceed 100%.");
        const code = p.code.toUpperCase().replace(/\s+/g, "");
        const dupes = (await db.promoCode.findMany({ where: { restaurantId: RID, code } })).filter((x: any) => x.id !== p.id);
        if (dupes.length) return err("A promo code " + code + " already exists.");
        const data = { code, type: p.type, value: money(p.value), minOrder: money(p.minOrder),
          expiryDate: p.expiryDate || null, usageLimit: p.usageLimit, isActive: p.isActive };
        const promo = p.id ? await db.promoCode.update({ where: { id: p.id }, data })
          : await db.promoCode.create({ data: { restaurantId: RID, ...data, usedCount: 0 } });
        await log(user.name, "PROMO_SAVED", `${code} ${p.type === "PERCENT" ? p.value + "%" : await sym() + Math.round(p.value)}`);
        return NextResponse.json({ ok: true, id: promo.id });
      }
      case "deletePromo": {
        if (!need("offers")) return err("Your role cannot manage offers.", 403);
        const promo = await db.promoCode.findUnique({ where: { id: payload.id } });
        if (!promo) return err("Promo code not found.", 404);
        await db.promoCode.update({ where: { id: promo.id }, data: { isActive: false } });
        await log(user.name, "PROMO_DEACTIVATED", promo.code);
        return NextResponse.json({ ok: true });
      }
      case "adjustLoyalty": {
        if (!need("offers")) return err("Your role cannot manage offers.", 403);
        if (!user.isSuperAdmin && user.roleKey !== "ADMIN") return err("Only Admin or Super Admin can adjust loyalty points.", 403);
        const p = z.object({ customerId: z.string(), points: z.number().int().refine(v => v !== 0, "Enter points"), reason: z.string().trim().min(1) }).parse(payload);
        const c = await db.customer.findUnique({ where: { id: p.customerId } });
        if (!c) return err("Customer not found.", 404);
        const balance = (c.loyaltyPoints || 0) + p.points;
        if (balance < 0) return err(`Customer only has ${c.loyaltyPoints || 0} points.`, 409);
        await db.customer.update({ where: { id: c.id }, data: { loyaltyPoints: balance } });
        await db.loyaltyEntry.create({ data: { restaurantId: RID, customerId: c.id, type: "ADJUST", points: p.points, note: p.reason + " (" + user.name + ")" } });
        await log(user.name, "LOYALTY_ADJUST", `${c.name} ${p.points > 0 ? "+" : ""}${p.points} pts — ${p.reason}`);
        return NextResponse.json({ ok: true, balance });
      }
      // ---------- Batch 3: Branches ----------
      case "saveBranch": {
        if (!need("settings")) return err("Your role cannot manage branches.", 403);
        const p = z.object({ id: z.string().optional(), name: z.string().trim().min(1).max(80),
          address: z.string().max(300).optional(), phone: z.string().max(30).optional(),
          isMain: z.boolean().default(false), isActive: z.boolean().default(true) }).parse(payload);
        const branches = await db.branch.findMany({ where: { restaurantId: RID } });
        const existing = p.id ? branches.find((b: any) => b.id === p.id) : null;
        if (p.id && !existing) return err("Branch not found.", 404);
        if (existing?.isMain && !p.isActive) return err("The main branch cannot be deactivated. Make another branch main first.", 409);
        if (existing?.isMain && !p.isMain && branches.length > 1 && !branches.some((b: any) => b.id !== p.id && b.isMain))
          return err("Make another branch the main branch first.", 409);
        const data = { name: p.name, address: p.address || null, phone: p.phone || null,
          isMain: branches.length === 0 ? true : p.isMain, isActive: p.isActive };
        const branch = p.id ? await db.branch.update({ where: { id: p.id }, data })
          : await db.branch.create({ data: { restaurantId: RID, ...data } });
        if (data.isMain)
          for (const b of branches) if (b.id !== branch.id && b.isMain)
            await db.branch.update({ where: { id: b.id }, data: { isMain: false } });
        await log(user.name, "BRANCH_SAVED", p.name + (data.isMain ? " (main)" : ""));
        return NextResponse.json({ ok: true, id: branch.id });
      }
      case "deleteBranch": {
        if (!need("settings")) return err("Your role cannot manage branches.", 403);
        const branch = await db.branch.findUnique({ where: { id: payload.id } });
        if (!branch) return err("Branch not found.", 404);
        if (branch.isMain) return err("The main branch cannot be deleted.", 409);
        const [tables, orders] = await Promise.all([
          db.diningTable.count({ where: { branchId: branch.id } }),
          db.order.count({ where: { branchId: branch.id } }),
        ]);
        if (tables > 0 || orders > 0)
          return err(`"${branch.name}" still has ${tables} table(s) and ${orders} order(s). Deactivate it instead, or move its tables first.`, 409);
        await db.menuItem.updateMany({ where: { branchId: branch.id }, data: { branchId: null } });
        await db.branch.delete({ where: { id: branch.id } });
        await log(user.name, "BRANCH_DELETED", branch.name);
        return NextResponse.json({ ok: true });
      }
      default: return err("Unknown action: " + action);
    }
  } catch (e) {
    if (e instanceof z.ZodError) return err("Validation failed: " + e.issues.map(i => i.message).join(", "));
    console.error(e);
    return err(e instanceof Error ? e.message : "Server error", 500);
  }
}
