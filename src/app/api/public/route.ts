import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db, RID, money, withBatch } from "@/lib/db";
import { ensureSeed } from "@/lib/seed";
import { estimateTimes, autoCompleteDue, queueDelayFor } from "@/lib/timing";
import { nextOrderNumber } from "@/lib/order-number";
import crypto from "crypto";
import { orderEditToken, editTokenHash } from "@/lib/auth";
import { currencySymbol } from "@/lib/currency";
import { rateLimitCount, rateLimitHit, clientIp } from "@/lib/ratelimit";
import { deliveryChargeFor, enabledPaymentMethods, loyaltyConfig, normalizePaymentMethods, promoDiscount } from "@/lib/features";
import { priceOffers, commitOffers, reservationConflict, mainBranch, verifyLoyaltyCode, stockShortagesFor, deductRecipeStock, restoreOrderStock, validateReservation, paymentVerificationOf, inMainBranch } from "@/lib/order-helpers";


// Public customer ordering API — same database as the staff dashboard.
export async function GET(req: NextRequest) { try { return await handleGet(req); } catch (e) { console.error("public GET failed", e); return NextResponse.json({ error: "Something went wrong — please retry." }, { status: 500 }); } }
async function handleGet(req: NextRequest) {
  await ensureSeed();
  await autoCompleteDue();
  // Safe public order tracking: only order facts, never customer name/phone.
  const safeOrder = (o: any) => ({ id: o.id, number: o.number, status: o.status, paymentStatus: o.paymentStatus, total: o.total, subtotal: o.subtotal, paidAmount: o.paidAmount || 0,
    balanceDue: Math.max(0, money(o.total - (o.paidAmount || 0))), overpaidAmount: Math.max(0, money((o.paidAmount || 0) - o.total)),
    channel: o.channel, tableId: o.tableId || null, tableName: o.table?.name || null,
    deliveryCharge: o.deliveryCharge || 0, deliveryStatus: o.deliveryStatus || null,
    promoCode: o.promoCode || null, promoDiscount: o.promoDiscount || 0,
    loyaltyDiscount: o.loyaltyDiscount || 0, discountAmount: o.discountAmount || 0,
    paymentMethod: o.paymentMethod || null,
    paymentVerification: paymentVerificationOf(o),
    note: o.channel === "DELIVERY" ? null : (o.note || null),
    editable: ["CONFIRMED", "PREPARING"].includes(o.status), itemsEditable: o.status === "CONFIRMED",
    createdAt: o.createdAt, estimatedReadyAt: o.estimatedReadyAt || null, estimatedCompleteAt: o.estimatedCompleteAt || null, estimatedMinutes: o.estimatedMinutes || null, prepMinutes: o.prepMinutes || null, queueDelayMinutes: o.queueDelayMinutes || 0,
    items: o.items.filter((i: any) => i.status !== "CANCELLED").map((i: any) => ({ menuItemId: i.menuItemId, name: i.nameSnapshot, quantity: i.quantity, price: i.priceSnapshot, status: i.status })) });
  // Minimal public order row: the ONLY shape strangers get. No items,
  // note, promo, payment method/reference or customer facts — full detail
  // requires the order's edit token via ?mine=id:token (see below).
  const minimalOrder = (o: any) => ({
    id: o.id, number: o.number, status: o.status, paymentStatus: o.paymentStatus,
    channel: o.channel, tableName: o.table?.name || null, total: o.total,
    createdAt: o.createdAt,
    estimatedReadyAt: o.estimatedReadyAt || null, estimatedCompleteAt: o.estimatedCompleteAt || null,
    estimatedMinutes: o.estimatedMinutes || null, prepMinutes: o.prepMinutes || null,
    queueDelayMinutes: o.queueDelayMinutes || 0,
    pinExpiresAt: new Date(new Date(o.createdAt).getTime() + 60 * 60 * 1000).toISOString(),
    deliveryStatus: o.deliveryStatus || null,
  });
  const tokenValid = (o: any, token?: string | null) => {
    if (!token || !o?.editTokenHash) return false;
    const a = Buffer.from(editTokenHash(token)), b = Buffer.from(String(o.editTokenHash));
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  };
  // ALL active orders (pinned Recent orders on /order) — minimal fields
  // only, newest first. Pin expiration: 1 hour from placement (display).
  const activeOrders = async () => {
    const rows = await db.order.findMany({ where: { restaurantId: RID, status: { in: ["CONFIRMED", "PREPARING", "READY", "SERVED"] } }, include: { table: true }, orderBy: { createdAt: "desc" } });
    const cutoff = Date.now() - 60 * 60 * 1000;
    return rows.filter((o: any) => new Date(o.createdAt).getTime() >= cutoff).map(minimalOrder);
  };
  if (req.nextUrl.searchParams.get("active")) {
    return NextResponse.json({ activeOrders: await activeOrders() });
  }
  // Own orders with proof: ?mine=id:editToken,id2:editToken2 — entries with
  // a valid token get the full safeOrder (+ mine:true); invalid/missing
  // token entries fall back to the minimal row (+ mine:false).
  const mine = req.nextUrl.searchParams.get("mine");
  if (mine) {
    const orders = [];
    for (const entry of mine.split(",").filter(Boolean).slice(0, 50)) {
      const sep = entry.indexOf(":");
      const id = sep >= 0 ? entry.slice(0, sep) : entry;
      const token = sep >= 0 ? entry.slice(sep + 1) : null;
      const o = await db.order.findUnique({ where: { id }, include: { items: true, table: true } });
      if (!o || o.restaurantId !== RID) continue;
      orders.push(tokenValid(o, token) ? { ...safeOrder(o), mine: true } : { ...minimalOrder(o), mine: false });
    }
    return NextResponse.json({ orders });
  }
  const orderIds = req.nextUrl.searchParams.get("orderIds");
  if (orderIds) {
    const orders = [];
    for (const entry of orderIds.split(",").filter(Boolean).slice(0, 50)) {
      const sep = entry.indexOf(":");
      const id = sep >= 0 ? entry.slice(0, sep) : entry;
      const token = sep >= 0 ? entry.slice(sep + 1) : null;
      const o = await db.order.findUnique({ where: { id }, include: { items: true, table: true } });
      if (o && o.restaurantId === RID) orders.push(tokenValid(o, token) ? safeOrder(o) : minimalOrder(o));
    }
    return NextResponse.json({ orders });
  }
  const orderId = req.nextUrl.searchParams.get("orderId");
  if (orderId) {
    const o = await db.order.findUnique({ where: { id: orderId }, include: { items: true, table: true } });
    if (!o || o.restaurantId !== RID) return NextResponse.json({ error: "Order not found" }, { status: 404 });
    const token = req.nextUrl.searchParams.get("editToken");
    return NextResponse.json({ order: tokenValid(o, token) ? safeOrder(o) : minimalOrder(o) });
  }
  const pointsPhone = req.nextUrl.searchParams.get("pointsPhone");
  if (pointsPhone) {
    // Points are private: phone + the customer's loyalty code (set by
    // staff) are both required. Same error for unknown phone / no code
    // set / wrong code, so this cannot probe who is a customer.
    const code = req.nextUrl.searchParams.get("loyaltyCode") || req.nextUrl.searchParams.get("code");
    const c = await db.customer.findUnique({ where: { phone: pointsPhone.trim() } });
    if (!verifyLoyaltyCode(c, code))
      return NextResponse.json({ error: "Enter your loyalty code (given by the restaurant) to view points for this phone number.", codeRequired: true }, { status: 403 });
    const setting0 = await db.setting.findUnique({ where: { restaurantId: RID } });
    return NextResponse.json({ points: c?.loyaltyPoints || 0, pointValue: loyaltyConfig(setting0).pointValue });
  }
  const promoCheck = req.nextUrl.searchParams.get("promo");
  if (promoCheck !== null) {
    const subtotal = Math.max(0, Number(req.nextUrl.searchParams.get("subtotal")) || 0);
    const rows = await db.promoCode.findMany({ where: { restaurantId: RID, code: promoCheck.trim().toUpperCase() } });
    if (!rows[0]) return NextResponse.json({ error: "Promo code not found." }, { status: 404 });
    const { promoDiscount } = await import("@/lib/features");
    const r = promoDiscount(rows[0], subtotal);
    if ("error" in r) return NextResponse.json({ error: r.error }, { status: 400 });
    return NextResponse.json({ ok: true, code: rows[0].code, discount: r.amount });
  }
  const main = await mainBranch();
  const [setting, categories, menuItems, tables] = await Promise.all([
    db.setting.findUnique({ where: { restaurantId: RID } }),
    db.category.findMany({ where: { restaurantId: RID, isActive: true }, orderBy: { sortOrder: "asc" } }),
    db.menuItem.findMany({ where: { restaurantId: RID, isActive: true, isAvailable: true }, orderBy: { name: "asc" } }),
    db.diningTable.findMany({ where: { restaurantId: RID }, orderBy: { name: "asc" } }),
  ]);
  return NextResponse.json({
    restaurantName: setting?.restaurantName || "RestoHub",
    taxEnabled: !!setting?.taxEnabled, taxRate: setting?.taxEnabled ? setting.taxRate : 0,
    serviceChargeRate: setting?.serviceChargeRate || 0, receiptFooter: setting?.receiptFooter || "",
    currency: setting?.currency || "PKR",
    deliveryCharge: setting?.deliveryCharge ?? 150, deliveryFreeAbove: setting?.deliveryFreeAbove ?? 2000,
    paymentMethods: enabledPaymentMethods(setting?.paymentMethods),
    loyalty: loyaltyConfig(setting),
    branchName: main?.name || "Main Branch",
    categories: categories.map((c: any) => ({ id: c.id, name: c.name })),
    // Public ordering is the main branch: items with no branch (all
    // branches) or assigned to main; tables of main (legacy null = main).
    menuItems: menuItems.filter((m: any) => !m.branchId || m.branchId === main?.id)
      .map((m: any) => ({ id: m.id, name: m.name, price: m.price, categoryId: m.categoryId, description: m.description, dietaryTags: m.dietaryTags, prepMinutes: m.prepMinutes, imageUrl: m.imageUrl || null })),
    tables: tables.filter((t: any) => !t.branchId || t.branchId === main?.id)
      .map((t: any) => ({ id: t.id, name: t.name, seats: t.seats, zone: t.zone, status: t.status })),
    activeOrders: await activeOrders(),
  });
}


// Edit a pinned active order from the order page.
// Items only before PREPARING; note/table also while PREPARING; never after.
async function handleEditOrder(body: any) {
  const p = z.object({
    orderId: z.string().min(1),
    editToken: z.string().min(1).optional(),
    tableId: z.string().nullable().optional(),
    note: z.string().max(300).optional(),
    items: z.array(z.object({ menuItemId: z.string(), quantity: z.number().int().min(1).max(50) })).min(1).optional(),
  }).safeParse(body);
  if (!p.success) return NextResponse.json({ error: "Invalid edit request." }, { status: 400 });
  const d = p.data;
  await autoCompleteDue();
  const o = await db.order.findUnique({ where: { id: d.orderId }, include: { items: true, payments: true, table: true } });
  if (!o || o.restaurantId !== RID) return NextResponse.json({ error: "Order not found." }, { status: 404 });
  // Only the device that placed the order (holding its edit token) may
  // edit it. Knowing the order id from the recent list is not enough.
  const tokenOk = !!d.editToken && !!o.editTokenHash &&
    Buffer.from(editTokenHash(d.editToken)).length === Buffer.from(String(o.editTokenHash)).length &&
    crypto.timingSafeEqual(Buffer.from(editTokenHash(d.editToken)), Buffer.from(String(o.editTokenHash)));
  if (!tokenOk) return NextResponse.json({ error: "This order can only be edited from the device that placed it." }, { status: 403 });
  if (!["CONFIRMED", "PREPARING"].includes(o.status))
    return NextResponse.json({ error: "This order can no longer be edited (" + o.status.toLowerCase() + ")." }, { status: 409 });
  if (Date.now() - new Date(o.createdAt).getTime() > 60 * 60 * 1000)
    return NextResponse.json({ error: "This order is no longer in the recent window and cannot be edited here." }, { status: 409 });
  const itemsChanged = !!d.items;
  if (itemsChanged && o.status !== "CONFIRMED")
    return NextResponse.json({ error: "Kitchen has started preparing — items can no longer be changed. Note and table can still be edited." }, { status: 409 });

  // Table change (dine-in only)
  let newTableId = o.tableId || null;
  if (d.tableId !== undefined && d.tableId !== o.tableId) {
    if (o.channel !== "DINE_IN") return NextResponse.json({ error: "Table can only be changed for dine-in orders." }, { status: 400 });
    if (!d.tableId) return NextResponse.json({ error: "Select a table." }, { status: 400 });
    const table = await db.diningTable.findUnique({ where: { id: d.tableId } });
    if (!table || table.restaurantId !== RID) return NextResponse.json({ error: "That table no longer exists." }, { status: 400 });
    // Public ordering is the main branch only (null branchId = main).
    if (!inMainBranch(table, await mainBranch())) return NextResponse.json({ error: "That table is at another branch. Please choose a table here." }, { status: 400 });
    if (table.status === "CLEANING") return NextResponse.json({ error: `Table ${table.name} is being cleaned.` }, { status: 400 });
    if (table.status === "RESERVED") return NextResponse.json({ error: `Table ${table.name} is reserved.` }, { status: 400 });
    newTableId = d.tableId;
  }

  const setting = await db.setting.findUnique({ where: { restaurantId: RID } });
  let totals: any = {};
  let est: any = {};
  if (itemsChanged) {
    const main = await mainBranch();
    const menu = await db.menuItem.findMany({ where: { id: { in: d.items!.map(i => i.menuItemId) }, restaurantId: RID, isActive: true, isAvailable: true } });
    const byId = Object.fromEntries(menu.map((m: any) => [m.id, m]));
    for (const i of d.items!) {
      if (!byId[i.menuItemId]) return NextResponse.json({ error: "An item is no longer available." }, { status: 400 });
      if (!inMainBranch(byId[i.menuItemId], main)) return NextResponse.json({ error: byId[i.menuItemId].name + " is only available at another branch." }, { status: 400 });
    }
    // Shortage check counts this order's exact deducted stock as available
    // again (it is restored below before the new deduction).
    const shortages = await stockShortagesFor(d.items!, o.stockDeducted || null);
    if (shortages.length && (setting?.stockPolicy || "WARN") === "BLOCK")
      return NextResponse.json({ error: "Sorry, an item just sold out. Please adjust your order or ask at the counter." }, { status: 409 });
    if (shortages.length)
      await db.notification.create({ data: { restaurantId: RID, type: "STOCK", title: "Stock short on edited order " + o.number, body: shortages.map(x => `${x.name}: needed ${x.required} ${x.unit}, had ${x.available}`).join("; ") + ". Edit was still saved (warn mode)." } });
    // Restore exactly what this order deducted, replace items, deduct the
    // new lines and record the new exact deduction on the order.
    await restoreOrderStock(o);
    await db.orderItem.deleteMany({ where: { orderId: o.id } });
    for (const i of d.items!)
      await db.orderItem.create({ data: { orderId: o.id, menuItemId: i.menuItemId, nameSnapshot: byId[i.menuItemId].name, priceSnapshot: byId[i.menuItemId].price, quantity: i.quantity, station: byId[i.menuItemId].station, status: "QUEUED" } });
    const { deducted, lowStock } = await deductRecipeStock(d.items!);
    for (const low of lowStock)
      await db.notification.create({ data: { restaurantId: RID, type: "STOCK", title: "Low stock: " + low.name, body: `${low.name} is at ${low.stockQty} ${low.unit} (reorder level ${low.reorderLevel}).` } });
    const subtotal = money(d.items!.reduce((sum, i) => sum + byId[i.menuItemId].price * i.quantity, 0));
    let manualDiscount = o.discountType === "PERCENT" ? subtotal * Math.min(100, o.discountValue || 0) / 100
      : o.discountType === "FIXED" ? (o.discountValue || 0) : 0;
    manualDiscount = money(Math.min(subtotal, manualDiscount));
    // Promo fully re-validated on the new subtotal (expiry, minimum,
    // usage limit excluding this order's own use; percent AND fixed
    // re-price). If it no longer qualifies the discount drops to 0 but
    // the code/use stay on the order, so editing back up can restore it.
    let promoAmt = 0;
    if (o.promoCode) {
      const rows = await db.promoCode.findMany({ where: { restaurantId: RID, code: o.promoCode } });
      if (rows[0]) {
        const r = promoDiscount(rows[0], subtotal, undefined, { usedCountOverride: Math.max(0, (rows[0].usedCount || 0) - 1) });
        promoAmt = "error" in r ? 0 : r.amount;
      }
    }
    // Loyalty discount capped by what is left of the new subtotal; points
    // that no longer buy any discount are returned to the customer.
    const loyaltyAmt = money(Math.min(o.loyaltyDiscount || 0, Math.max(0, subtotal - manualDiscount - promoAmt)));
    let loyaltyPointsRedeemed = o.loyaltyPointsRedeemed || 0;
    const pointValue = loyaltyConfig(setting).pointValue;
    if (pointValue > 0 && loyaltyPointsRedeemed > 0) {
      const needed = loyaltyAmt > 0 ? Math.min(loyaltyPointsRedeemed, Math.ceil(loyaltyAmt / pointValue)) : 0;
      if (needed < loyaltyPointsRedeemed && o.customerId) {
        const back = loyaltyPointsRedeemed - needed;
        const c = await db.customer.findUnique({ where: { id: o.customerId } });
        if (c) {
          await db.customer.update({ where: { id: c.id }, data: { loyaltyPoints: (c.loyaltyPoints || 0) + back } });
          await db.loyaltyEntry.create({ data: { restaurantId: RID, customerId: c.id, orderId: o.id, type: "REDEEM_REVERSAL", points: back, note: "Order edited — unused redeemed points returned" } });
        }
        loyaltyPointsRedeemed = needed;
      }
    }
    const discountAmount = money(Math.min(subtotal, manualDiscount + promoAmt + loyaltyAmt));
    const taxRate = setting?.taxEnabled ? setting.taxRate : 0;
    const taxAmount = money((subtotal - discountAmount) * taxRate / 100);
    // Service charge follows the ORIGINAL order's flag (stored at
    // creation; legacy orders infer from a charged amount or a live
    // setting rate) — never newly imposed / silently dropped on edit.
    const serviceChargeApplied = o.serviceChargeApplied !== undefined && o.serviceChargeApplied !== null
      ? !!o.serviceChargeApplied
      : (o.serviceCharge || 0) > 0 || (setting?.serviceChargeRate || 0) > 0;
    const serviceCharge = serviceChargeApplied ? money((subtotal - discountAmount) * (setting?.serviceChargeRate || 0) / 100) : 0;
    // Delivery charge re-priced against the free-delivery threshold.
    const deliveryCharge = o.channel === "DELIVERY" ? deliveryChargeFor(setting, subtotal - discountAmount) : 0;
    const total = money(subtotal - discountAmount + taxAmount + serviceCharge + deliveryCharge);
    totals = { subtotal, discountAmount, promoDiscount: promoAmt, loyaltyDiscount: loyaltyAmt, loyaltyPointsRedeemed, taxRate, taxAmount, serviceCharge, serviceChargeApplied, deliveryCharge, stockDeducted: deducted, total };
    est = estimateTimes(d.items!.map(i => ({ prepMinutes: byId[i.menuItemId].prepMinutes, quantity: i.quantity })), new Date(), await queueDelayFor(d.items!.map(i => byId[i.menuItemId].station), o.id));
  }
  const total = totals.total ?? o.total;
  const paid = money((o.payments || []).reduce((sum: number, pay: any) => sum + (pay.isRefund ? -pay.amount : pay.amount), 0));
  const paymentStatus = paid >= total && total > 0 ? "PAID" : paid > 0 ? "PARTIAL" : "UNPAID";
  const note = d.note !== undefined && o.channel !== "DELIVERY" ? (d.note.trim() || null) : o.note;
  await db.order.update({ where: { id: o.id }, data: { ...totals, ...est, tableId: newTableId, note, paidAmount: Math.max(0, paid), paymentStatus } });
  if (newTableId !== o.tableId) {
    if (o.tableId) {
      const open = await db.order.count({ where: { tableId: o.tableId, status: { in: ["CONFIRMED", "PREPARING", "READY", "SERVED"] } } });
      if (open === 0) await db.diningTable.update({ where: { id: o.tableId }, data: { status: "AVAILABLE" } });
    }
    if (newTableId) await db.diningTable.update({ where: { id: newTableId }, data: { status: "OCCUPIED" } });
  }
  await db.notification.create({ data: { restaurantId: RID, type: "ORDER", title: "Order updated " + o.number, body: `Customer edited this order — new total ${currencySymbol(setting?.currency)}${Math.round(total).toLocaleString()}${paid > total ? " (overpaid " + currencySymbol(setting?.currency) + Math.round(paid - total).toLocaleString() + ")" : paid > 0 && paid < total ? " (balance " + currencySymbol(setting?.currency) + Math.round(total - paid).toLocaleString() + ")" : ""}.` } });
  await db.activityLog.create({ data: { restaurantId: RID, actorName: "Customer (order page)", action: "ORDER_EDITED", detail: o.number } });
  const fresh = await db.order.findUnique({ where: { id: o.id }, include: { items: true, table: true } });
  return NextResponse.json({ ok: true, order: {
    id: fresh.id, number: fresh.number, status: fresh.status, paymentStatus: fresh.paymentStatus,
    total: fresh.total, paidAmount: fresh.paidAmount || 0,
    balanceDue: Math.max(0, money(fresh.total - (fresh.paidAmount || 0))),
    overpaidAmount: Math.max(0, money((fresh.paidAmount || 0) - fresh.total)),
    tableId: fresh.tableId, tableName: fresh.table?.name || null, note: fresh.channel === "DELIVERY" ? null : fresh.note,
    estimatedReadyAt: fresh.estimatedReadyAt, estimatedCompleteAt: fresh.estimatedCompleteAt, prepMinutes: fresh.prepMinutes || null, queueDelayMinutes: fresh.queueDelayMinutes || 0,
    items: fresh.items.filter((i: any) => i.status !== "CANCELLED").map((i: any) => ({ menuItemId: i.menuItemId, name: i.nameSnapshot, quantity: i.quantity, price: i.priceSnapshot, status: i.status })),
  } });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  try { return await withBatch(() => handlePost(body, clientIp(req))); }
  catch (e) { console.error("public POST failed", e); return NextResponse.json({ error: "Order could not be placed — please try again.", code: /precondition|etag/i.test(String((e as any)?.message || e)) ? "DB_CONFLICT" : "SERVER_ERROR" }, { status: 500 }); }
}
async function handlePost(body: any, ip = "unknown") {
  await ensureSeed();
  if (body.action === "editOrder") return handleEditOrder(body);
  if (body.action === "reserve") return handleReservation(body, ip);
  const p = z.object({
    name: z.string().trim().min(1).max(80), phone: z.string().trim().regex(/^[+0-9][0-9\s-]{6,19}$/),
    channel: z.enum(["DINE_IN", "DELIVERY", "TAKEAWAY"]),
    tableId: z.string().nullable().optional(), address: z.string().max(300).optional(), note: z.string().max(300).optional(),
    paymentMethod: z.enum(["CASH", "CARD", "BANK", "EASYPAISA", "JAZZCASH"]).default("CASH"),
    paymentReference: z.string().max(80).optional(),
    promoCode: z.string().max(40).optional(), redeemPoints: z.number().int().min(0).default(0),
    loyaltyCode: z.string().max(40).optional(),
    items: z.array(z.object({ menuItemId: z.string(), quantity: z.number().int().min(1).max(50) })).min(1),
    clientKey: z.string().max(80).optional(),
  }).safeParse(body);
  if (!p.success) return NextResponse.json({ error: "Please fill name, phone and add at least one item." }, { status: 400 });
  const d = p.data;
  // Idempotency: a retry (or DB conflict re-run) with same clientKey returns
  // the already-created order instead of creating a duplicate.
  if (d.clientKey) {
    const existing = await db.order.findUnique({ where: { clientKey: d.clientKey } });
    if (existing) return NextResponse.json({ ok: true, orderId: existing.id, number: existing.number, total: existing.total, duplicate: true, editToken: await orderEditToken(existing.id) });
  }
  if (d.channel === "DINE_IN" && !d.tableId) return NextResponse.json({ error: "Please select your table." }, { status: 400 });
  if (d.channel === "DELIVERY" && !d.address) return NextResponse.json({ error: "Please enter delivery address." }, { status: 400 });
  // Table must exist live on the floor; cleaning/reserved cannot take orders.
  // Occupied tables CAN add another order (same guests ordering more).
  if (d.channel === "DINE_IN" && d.tableId) {
    const table = await db.diningTable.findUnique({ where: { id: d.tableId } });
    if (!table || table.restaurantId !== RID) return NextResponse.json({ error: "That table no longer exists. Please choose another table." }, { status: 400 });
    if (!inMainBranch(table, await mainBranch())) return NextResponse.json({ error: "That table is at another branch. Please choose a table here." }, { status: 400 });
    if (table.status === "CLEANING") return NextResponse.json({ error: `Table ${table.name} is being cleaned. Please choose another table.` }, { status: 400 });
    if (table.status === "RESERVED") return NextResponse.json({ error: `Table ${table.name} is reserved. Please choose another table.` }, { status: 400 });
  }

  const setting = await db.setting.findUnique({ where: { restaurantId: RID } });
  const main0 = await mainBranch();
  const menu = await db.menuItem.findMany({ where: { id: { in: d.items.map(i => i.menuItemId) }, restaurantId: RID, isActive: true, isAvailable: true } });
  const byId = Object.fromEntries(menu.map((m: any) => [m.id, m]));
  for (const i of d.items) {
    if (!byId[i.menuItemId]) return NextResponse.json({ error: "An item is no longer available." }, { status: 400 });
    if (!inMainBranch(byId[i.menuItemId], main0)) return NextResponse.json({ error: byId[i.menuItemId].name + " is only available at another branch." }, { status: 400 });
  }

  // Spam protection: generous limits (shared restaurant Wi-Fi = one IP),
  // tighter per phone number.
  const WINDOW = 10 * 60 * 1000;
  if (await rateLimitCount(`pub-phone:${d.phone.replace(/[^0-9]/g, "")}`, WINDOW) >= 6 ||
      await rateLimitCount(`pub-ip:${ip}`, WINDOW) >= 30)
    return NextResponse.json({ error: "Too many orders in a short time. Please wait a few minutes or order at the counter." }, { status: 429 });
  const shortages = await stockShortagesFor(d.items);
  if (shortages.length && (setting?.stockPolicy || "WARN") === "BLOCK")
    return NextResponse.json({ error: "Sorry, an item just sold out. Please adjust your order or ask at the counter." }, { status: 409 });
  await rateLimitHit(`pub-phone:${d.phone.replace(/[^0-9]/g, "")}`, WINDOW);
  await rateLimitHit(`pub-ip:${ip}`, WINDOW);

  // Customer record: reuse by phone, else create — shows in dashboard
  // Customers. An existing customer's name is NEVER overwritten from a
  // public order (anyone can type any name with someone else's phone).
  let customer = await db.customer.findUnique({ where: { phone: d.phone } });
  // Redeeming points requires the customer's loyalty code — phone alone
  // must not let a stranger spend someone else's points.
  if (d.redeemPoints > 0 && !verifyLoyaltyCode(customer, d.loyaltyCode))
    return NextResponse.json({ error: "Enter your loyalty code (given by the restaurant) to redeem points for this phone number.", codeRequired: true }, { status: 403 });
  if (!customer) customer = await db.customer.create({ data: { restaurantId: RID, name: d.name, phone: d.phone, notes: d.address || null } });

  // Payment method must be enabled in Settings (manual verification —
  // no gateway, no card numbers; staff confirm in Payments).
  const methods = normalizePaymentMethods(setting?.paymentMethods);
  if (!methods[d.paymentMethod]?.enabled)
    return NextResponse.json({ error: "That payment method is not available. Please choose another." }, { status: 400 });
  const subtotal = money(d.items.reduce((s, i) => s + byId[i.menuItemId].price * i.quantity, 0));
  const priced = await priceOffers({ subtotal, promoCode: d.promoCode, customer, redeemPoints: d.redeemPoints, setting });
  if ("error" in priced) return NextResponse.json({ error: priced.error }, { status: 400 });
  const discountAmount = money(Math.min(subtotal, priced.promoDiscount + priced.loyaltyDiscount));
  const taxRate = setting?.taxEnabled ? setting.taxRate : 0;
  const taxAmount = money((subtotal - discountAmount) * taxRate / 100);
  const serviceCharge = money((subtotal - discountAmount) * (setting?.serviceChargeRate || 0) / 100);
  const deliveryCharge = d.channel === "DELIVERY" ? deliveryChargeFor(setting, subtotal - discountAmount) : 0;
  const total = money(subtotal - discountAmount + taxAmount + serviceCharge + deliveryCharge);
  const main = await mainBranch();
  const number = await nextOrderNumber(setting?.orderPrefix);
  const noteParts = [d.note || null].filter(Boolean).join(" | ");
  const est = estimateTimes(d.items.map(i => ({ prepMinutes: byId[i.menuItemId].prepMinutes, quantity: i.quantity })), new Date(), await queueDelayFor(d.items.map(i => byId[i.menuItemId].station)));
  const orderId = "c" + crypto.randomBytes(12).toString("hex");
  const editToken = await orderEditToken(orderId);
  const order = await db.order.create({ data: {
    ...est, id: orderId, editTokenHash: editTokenHash(editToken),
    restaurantId: RID, number, channel: d.channel === "DELIVERY" ? "DELIVERY" : d.channel,
    tableId: d.channel === "DINE_IN" ? d.tableId : null, customerId: customer.id,
    branchId: main?.id || null,
    deliveryAddress: d.channel === "DELIVERY" ? d.address : null,
    deliveryCharge, deliveryStatus: d.channel === "DELIVERY" ? "PENDING" : null, riderId: null, riderName: null,
    paymentMethod: d.paymentMethod, paymentReference: d.paymentReference?.trim() || null,
    // Manual verification: non-cash (or any reference given) waits for
    // staff to verify in Payments; plain cash needs no verification.
    paymentVerification: d.paymentMethod !== "CASH" || d.paymentReference?.trim() ? "PENDING" : "NONE",
    paymentVerifiedBy: null, paymentVerifiedAt: null,
    serviceChargeApplied: (setting?.serviceChargeRate || 0) > 0,
    promoCode: priced.promo ? priced.promo.code : null, promoDiscount: priced.promoDiscount,
    loyaltyPointsRedeemed: priced.loyaltyPoints, loyaltyDiscount: priced.loyaltyDiscount,
    discountAmount,
    status: "CONFIRMED", subtotal, taxRate, taxAmount, serviceCharge, total,
    clientKey: d.clientKey || null, note: noteParts || null, createdByName: "Online order — " + d.name,
    items: { create: d.items.map(i => ({ menuItemId: i.menuItemId, nameSnapshot: byId[i.menuItemId].name, priceSnapshot: byId[i.menuItemId].price, quantity: i.quantity, station: byId[i.menuItemId].station })) },
  }});
  // Stock deduction via recipes (same rule as POS); the exact deducted
  // quantities are recorded so cancel/edit restore precisely that.
  const { deducted, lowStock } = await deductRecipeStock(d.items);
  await db.order.update({ where: { id: order.id }, data: { stockDeducted: deducted } });
  for (const low of lowStock)
    await db.notification.create({ data: { restaurantId: RID, type: "STOCK", title: "Low stock: " + low.name, body: `${low.name} is at ${low.stockQty} ${low.unit} (reorder level ${low.reorderLevel}).` } });
  await commitOffers(order.id, customer, priced);
  if (d.channel === "DINE_IN" && d.tableId) await db.diningTable.update({ where: { id: d.tableId }, data: { status: "OCCUPIED" } });
  await db.notification.create({ data: { restaurantId: RID, type: "ORDER", title: "Online order " + number, body: `${d.channel.replace("_", " ")} order — ${currencySymbol(setting?.currency)}${Math.round(total).toLocaleString()} · Pay by ${d.paymentMethod.replace("_", " ")}${d.paymentReference ? " (ref " + d.paymentReference.trim() + ")" : ""} — payment pending staff verification.` } });
  if (shortages.length)
    await db.notification.create({ data: { restaurantId: RID, type: "STOCK", title: "Stock short on order " + number, body: shortages.map(x => `${x.name}: needed ${x.required} ${x.unit}, had ${x.available}`).join("; ") + ". Order was still placed (warn mode)." } });
  await db.activityLog.create({ data: { restaurantId: RID, actorName: d.name, action: "ONLINE_ORDER", detail: number } });
  return NextResponse.json({ ok: true, orderId: order.id, number, total, editToken, ...est });
}

// Customer table reservation from the order page. Creates a PENDING
// reservation for staff to confirm (BOOKED) in Reservations; the slot is
// held against conflicts immediately.
async function handleReservation(body: any, ip = "unknown") {
  const p = z.object({
    name: z.string().trim().min(1).max(80), phone: z.string().trim().regex(/^[+0-9][0-9\s-]{6,19}$/),
    tableId: z.string().min(1), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    time: z.string().regex(/^\d{2}:\d{2}$/), guests: z.number().int().min(1).max(100),
    note: z.string().max(300).optional(),
  }).safeParse(body);
  if (!p.success) return NextResponse.json({ error: "Please fill name, phone, table, date, time and guests." }, { status: 400 });
  const d = p.data;
  // Date/time not in the past (Asia/Karachi) — checked with the table
  // below via validateReservation (also enforces guests <= seats).
  const WINDOW = 10 * 60 * 1000;
  if (await rateLimitCount(`res-phone:${d.phone.replace(/[^0-9]/g, "")}`, WINDOW) >= 4 ||
      await rateLimitCount(`res-ip:${ip}`, WINDOW) >= 20)
    return NextResponse.json({ error: "Too many reservation requests. Please wait a few minutes or call the restaurant." }, { status: 429 });
  const table = await db.diningTable.findUnique({ where: { id: d.tableId } });
  if (!table || table.restaurantId !== RID) return NextResponse.json({ error: "That table no longer exists. Please choose another." }, { status: 400 });
  if (!inMainBranch(table, await mainBranch())) return NextResponse.json({ error: "That table is at another branch. Please choose a table here." }, { status: 400 });
  const invalid = validateReservation({ table, guests: d.guests, date: d.date, time: d.time, status: "PENDING" });
  if (invalid) return NextResponse.json({ error: invalid }, { status: 400 });
  const clash = await reservationConflict(d.tableId, d.date, d.time, 90);
  if (clash) return NextResponse.json({ error: `Table ${table.name} is already reserved on ${d.date} around ${clash.time}. Please pick another time or table.` }, { status: 409 });
  await rateLimitHit(`res-phone:${d.phone.replace(/[^0-9]/g, "")}`, WINDOW);
  await rateLimitHit(`res-ip:${ip}`, WINDOW);
  let customer = await db.customer.findUnique({ where: { phone: d.phone } });
  if (!customer) customer = await db.customer.create({ data: { restaurantId: RID, name: d.name, phone: d.phone } });
  const main = await mainBranch();
  const r = await db.reservation.create({ data: {
    restaurantId: RID, tableId: d.tableId, branchId: table.branchId || main?.id || null,
    date: d.date, time: d.time, durationMinutes: 90, guests: d.guests,
    name: d.name, phone: d.phone, note: d.note || null, status: "PENDING", source: "ONLINE",
  }});
  await db.notification.create({ data: { restaurantId: RID, type: "RESERVATION", title: "Reservation request — Table " + table.name,
    body: `${d.name} (${d.phone}) · ${d.date} ${d.time} · ${d.guests} guests. Confirm in Reservations.` } });
  await db.activityLog.create({ data: { restaurantId: RID, actorName: d.name, action: "RESERVATION_REQUEST", detail: `Table ${table.name} ${d.date} ${d.time}` } });
  return NextResponse.json({ ok: true, reservationId: r.id, status: "PENDING", tableName: table.name, date: d.date, time: d.time });
}
