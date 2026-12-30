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


// Public customer ordering API — same database as the staff dashboard.
export async function GET(req: NextRequest) { try { return await handleGet(req); } catch (e) { console.error("public GET failed", e); return NextResponse.json({ error: "Something went wrong — please retry." }, { status: 500 }); } }
async function handleGet(req: NextRequest) {
  await ensureSeed();
  await autoCompleteDue();
  // Safe public order tracking: only order facts, never customer name/phone.
  const safeOrder = (o: any) => ({ id: o.id, number: o.number, status: o.status, paymentStatus: o.paymentStatus, total: o.total, subtotal: o.subtotal, paidAmount: o.paidAmount || 0,
    balanceDue: Math.max(0, money(o.total - (o.paidAmount || 0))), overpaidAmount: Math.max(0, money((o.paidAmount || 0) - o.total)),
    channel: o.channel, tableId: o.tableId || null, tableName: o.table?.name || null,
    note: o.channel === "DELIVERY" ? null : (o.note || null),
    editable: ["CONFIRMED", "PREPARING"].includes(o.status), itemsEditable: o.status === "CONFIRMED",
    createdAt: o.createdAt, estimatedReadyAt: o.estimatedReadyAt || null, estimatedCompleteAt: o.estimatedCompleteAt || null, estimatedMinutes: o.estimatedMinutes || null, prepMinutes: o.prepMinutes || null, queueDelayMinutes: o.queueDelayMinutes || 0,
    items: o.items.filter((i: any) => i.status !== "CANCELLED").map((i: any) => ({ menuItemId: i.menuItemId, name: i.nameSnapshot, quantity: i.quantity, price: i.priceSnapshot, status: i.status })) });
  // ALL active orders (pinned Recent orders on /order) — safe fields only, newest first, no cap.
  const activeOrders = async () => {
    const rows = await db.order.findMany({ where: { restaurantId: RID, status: { in: ["CONFIRMED", "PREPARING", "READY", "SERVED"] } }, include: { items: true, table: true }, orderBy: { createdAt: "desc" } });
    // Pin expiration: 1 hour from placement — display only, order data stays in dashboard.
    const cutoff = Date.now() - 60 * 60 * 1000;
    return rows.filter((o: any) => new Date(o.createdAt).getTime() >= cutoff)
      .map((o: any) => ({ ...safeOrder(o), pinExpiresAt: new Date(new Date(o.createdAt).getTime() + 60 * 60 * 1000).toISOString() }));
  };
  if (req.nextUrl.searchParams.get("active")) {
    return NextResponse.json({ activeOrders: await activeOrders() });
  }
  const orderIds = req.nextUrl.searchParams.get("orderIds");
  if (orderIds) {
    const ids = orderIds.split(",").filter(Boolean);
    const orders = [];
    for (const id of ids) {
      const o = await db.order.findUnique({ where: { id }, include: { items: true, table: true } });
      if (o) orders.push(safeOrder(o));
    }
    return NextResponse.json({ orders });
  }
  const orderId = req.nextUrl.searchParams.get("orderId");
  if (orderId) {
    const o = await db.order.findUnique({ where: { id: orderId }, include: { items: true, table: true } });
    if (!o) return NextResponse.json({ error: "Order not found" }, { status: 404 });
    return NextResponse.json({ order: safeOrder(o) });
  }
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
    categories: categories.map((c: any) => ({ id: c.id, name: c.name })),
    menuItems: menuItems.map((m: any) => ({ id: m.id, name: m.name, price: m.price, categoryId: m.categoryId, description: m.description, dietaryTags: m.dietaryTags, prepMinutes: m.prepMinutes })),
    tables: tables.map((t: any) => ({ id: t.id, name: t.name, seats: t.seats, zone: t.zone, status: t.status })),
    activeOrders: await activeOrders(),
  });
}


async function adjustRecipeStock(lines: { menuItemId: string; quantity: number }[], restore: boolean) {
  for (const line of lines) {
    const recipe = await db.recipeIngredient.findMany({ where: { menuItemId: line.menuItemId }, include: { inventoryItem: true } });
    for (const r of recipe) {
      const next = Math.max(0, money(r.inventoryItem.stockQty + r.quantity * line.quantity * (restore ? 1 : -1)));
      await db.inventoryItem.update({ where: { id: r.inventoryItemId }, data: { stockQty: next } });
      if (!restore && next <= r.inventoryItem.reorderLevel)
        await db.notification.create({ data: { restaurantId: RID, type: "STOCK", title: "Low stock: " + r.inventoryItem.name, body: `${r.inventoryItem.name} is at ${next} ${r.inventoryItem.unit} (reorder level ${r.inventoryItem.reorderLevel}).` } });
    }
  }
}

async function stockShortages(lines: { menuItemId: string; quantity: number }[], restoreLines: { menuItemId: string; quantity: number }[] = []) {
  const map = new Map<string, { name: string; unit: string; required: number; available: number }>();
  const add = async (ls: { menuItemId: string; quantity: number }[], sign: number) => {
    for (const line of ls) {
      const recipe = await db.recipeIngredient.findMany({ where: { menuItemId: line.menuItemId }, include: { inventoryItem: true } });
      for (const r of recipe) {
        const cur = map.get(r.inventoryItemId) || { name: r.inventoryItem.name, unit: r.inventoryItem.unit, required: 0, available: r.inventoryItem.stockQty };
        if (sign > 0) cur.required = money(cur.required + r.quantity * line.quantity);
        else cur.available = money(cur.available + r.quantity * line.quantity);
        map.set(r.inventoryItemId, cur);
      }
    }
  };
  await add(lines, 1); await add(restoreLines, -1);
  return [...map.values()].filter(x => x.required > x.available);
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
    crypto.timingSafeEqual(Buffer.from(editTokenHash(d.editToken)), Buffer.from(o.editTokenHash));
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
    if (!table) return NextResponse.json({ error: "That table no longer exists." }, { status: 400 });
    if (table.status === "CLEANING") return NextResponse.json({ error: `Table ${table.name} is being cleaned.` }, { status: 400 });
    if (table.status === "RESERVED") return NextResponse.json({ error: `Table ${table.name} is reserved.` }, { status: 400 });
    newTableId = d.tableId;
  }

  const setting = await db.setting.findUnique({ where: { restaurantId: RID } });
  let totals: any = {};
  let est: any = {};
  if (itemsChanged) {
    const menu = await db.menuItem.findMany({ where: { id: { in: d.items!.map(i => i.menuItemId) }, isActive: true, isAvailable: true } });
    const byId = Object.fromEntries(menu.map((m: any) => [m.id, m]));
    for (const i of d.items!) if (!byId[i.menuItemId]) return NextResponse.json({ error: "An item is no longer available." }, { status: 400 });
    const oldLines = o.items.filter((i: any) => i.status !== "CANCELLED" && i.menuItemId)
      .map((i: any) => ({ menuItemId: i.menuItemId, quantity: i.quantity }));
    const shortages = await stockShortages(d.items!, oldLines);
    if (shortages.length && (setting?.stockPolicy || "WARN") === "BLOCK")
      return NextResponse.json({ error: "Sorry, an item just sold out. Please adjust your order or ask at the counter." }, { status: 409 });
    if (shortages.length)
      await db.notification.create({ data: { restaurantId: RID, type: "STOCK", title: "Stock short on edited order " + o.number, body: shortages.map(x => `${x.name}: needed ${x.required} ${x.unit}, had ${x.available}`).join("; ") + ". Edit was still saved (warn mode)." } });
    // Restore old recipe stock, replace items, deduct new stock
    await adjustRecipeStock(oldLines, true);
    await db.orderItem.deleteMany({ where: { orderId: o.id } });
    for (const i of d.items!)
      await db.orderItem.create({ data: { orderId: o.id, menuItemId: i.menuItemId, nameSnapshot: byId[i.menuItemId].name, priceSnapshot: byId[i.menuItemId].price, quantity: i.quantity, station: byId[i.menuItemId].station, status: "QUEUED" } });
    await adjustRecipeStock(d.items!, false);
    const subtotal = money(d.items!.reduce((sum, i) => sum + byId[i.menuItemId].price * i.quantity, 0));
    let discountAmount = o.discountType === "PERCENT" ? subtotal * Math.min(100, o.discountValue || 0) / 100
      : o.discountType === "FIXED" ? (o.discountValue || 0) : 0;
    discountAmount = money(Math.min(subtotal, discountAmount));
    const taxRate = setting?.taxEnabled ? setting.taxRate : 0;
    const taxAmount = money((subtotal - discountAmount) * taxRate / 100);
    const serviceCharge = money((subtotal - discountAmount) * (setting?.serviceChargeRate || 0) / 100);
    const total = money(subtotal - discountAmount + taxAmount + serviceCharge);
    totals = { subtotal, discountAmount, taxRate, taxAmount, serviceCharge, total };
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
  const p = z.object({
    name: z.string().trim().min(1).max(80), phone: z.string().trim().regex(/^[+0-9][0-9\s-]{6,19}$/),
    channel: z.enum(["DINE_IN", "DELIVERY", "TAKEAWAY"]),
    tableId: z.string().nullable().optional(), address: z.string().max(300).optional(), note: z.string().max(300).optional(),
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
    if (!table) return NextResponse.json({ error: "That table no longer exists. Please choose another table." }, { status: 400 });
    if (table.status === "CLEANING") return NextResponse.json({ error: `Table ${table.name} is being cleaned. Please choose another table.` }, { status: 400 });
    if (table.status === "RESERVED") return NextResponse.json({ error: `Table ${table.name} is reserved. Please choose another table.` }, { status: 400 });
  }

  const setting = await db.setting.findUnique({ where: { restaurantId: RID } });
  const menu = await db.menuItem.findMany({ where: { id: { in: d.items.map(i => i.menuItemId) }, isActive: true, isAvailable: true } });
  const byId = Object.fromEntries(menu.map((m: any) => [m.id, m]));
  for (const i of d.items) if (!byId[i.menuItemId]) return NextResponse.json({ error: "An item is no longer available." }, { status: 400 });

  // Spam protection: generous limits (shared restaurant Wi-Fi = one IP),
  // tighter per phone number.
  const WINDOW = 10 * 60 * 1000;
  if (await rateLimitCount(`pub-phone:${d.phone.replace(/[^0-9]/g, "")}`, WINDOW) >= 6 ||
      await rateLimitCount(`pub-ip:${ip}`, WINDOW) >= 30)
    return NextResponse.json({ error: "Too many orders in a short time. Please wait a few minutes or order at the counter." }, { status: 429 });
  const shortages = await stockShortages(d.items);
  if (shortages.length && (setting?.stockPolicy || "WARN") === "BLOCK")
    return NextResponse.json({ error: "Sorry, an item just sold out. Please adjust your order or ask at the counter." }, { status: 409 });
  await rateLimitHit(`pub-phone:${d.phone.replace(/[^0-9]/g, "")}`, WINDOW);
  await rateLimitHit(`pub-ip:${ip}`, WINDOW);

  // Customer record: reuse by phone, else create — shows in dashboard Customers.
  let customer = await db.customer.findUnique({ where: { phone: d.phone } });
  if (!customer) customer = await db.customer.create({ data: { restaurantId: RID, name: d.name, phone: d.phone, notes: d.address || null } });
  else if (customer.name !== d.name) customer = await db.customer.update({ where: { id: customer.id }, data: { name: d.name } });

  const subtotal = money(d.items.reduce((s, i) => s + byId[i.menuItemId].price * i.quantity, 0));
  const taxRate = setting?.taxEnabled ? setting.taxRate : 0;
  const taxAmount = money(subtotal * taxRate / 100);
  const serviceCharge = money(subtotal * (setting?.serviceChargeRate || 0) / 100);
  const total = money(subtotal + taxAmount + serviceCharge);
  const number = await nextOrderNumber(setting?.orderPrefix);
  const noteParts = [d.channel === "DELIVERY" ? "Delivery: " + d.address : null, d.note || null].filter(Boolean).join(" | ");
  const est = estimateTimes(d.items.map(i => ({ prepMinutes: byId[i.menuItemId].prepMinutes, quantity: i.quantity })), new Date(), await queueDelayFor(d.items.map(i => byId[i.menuItemId].station)));
  const orderId = "c" + crypto.randomBytes(12).toString("hex");
  const editToken = await orderEditToken(orderId);
  const order = await db.order.create({ data: {
    ...est, id: orderId, editTokenHash: editTokenHash(editToken),
    restaurantId: RID, number, channel: d.channel === "DELIVERY" ? "DELIVERY" : d.channel,
    tableId: d.channel === "DINE_IN" ? d.tableId : null, customerId: customer.id,
    status: "CONFIRMED", subtotal, taxRate, taxAmount, serviceCharge, total,
    clientKey: d.clientKey || null, note: noteParts || null, createdByName: "Online order — " + d.name,
    items: { create: d.items.map(i => ({ menuItemId: i.menuItemId, nameSnapshot: byId[i.menuItemId].name, priceSnapshot: byId[i.menuItemId].price, quantity: i.quantity, station: byId[i.menuItemId].station })) },
  }});
  // Stock deduction via recipes (same rule as POS)
  const items = await db.orderItem.findMany({ where: { orderId: order.id } });
  for (const it of items) {
    const recipe = await db.recipeIngredient.findMany({ where: { menuItemId: it.menuItemId }, include: { inventoryItem: true } });
    for (const r of recipe) {
      const next = Math.max(0, money(r.inventoryItem.stockQty - r.quantity * it.quantity));
      await db.inventoryItem.update({ where: { id: r.inventoryItemId }, data: { stockQty: next } });
      if (next <= r.inventoryItem.reorderLevel) await db.notification.create({ data: { restaurantId: RID, type: "STOCK", title: "Low stock: " + r.inventoryItem.name, body: `${r.inventoryItem.name} is at ${next} ${r.inventoryItem.unit} (reorder level ${r.inventoryItem.reorderLevel}).` } });
    }
  }
  if (d.channel === "DINE_IN" && d.tableId) await db.diningTable.update({ where: { id: d.tableId }, data: { status: "OCCUPIED" } });
  await db.notification.create({ data: { restaurantId: RID, type: "ORDER", title: "Online order " + number, body: `${d.channel.replace("_", " ")} order — ${currencySymbol(setting?.currency)}${Math.round(total).toLocaleString()}.` } });
  if (shortages.length)
    await db.notification.create({ data: { restaurantId: RID, type: "STOCK", title: "Stock short on order " + number, body: shortages.map(x => `${x.name}: needed ${x.required} ${x.unit}, had ${x.available}`).join("; ") + ". Order was still placed (warn mode)." } });
  await db.activityLog.create({ data: { restaurantId: RID, actorName: d.name, action: "ONLINE_ORDER", detail: number } });
  return NextResponse.json({ ok: true, orderId: order.id, number, total, editToken, ...est });
}
