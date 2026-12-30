import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db, RID, money, withBatch } from "@/lib/db";
import { ensureSeed } from "@/lib/seed";
import { estimateTimes, autoCompleteDue } from "@/lib/timing";


// Public customer ordering API — same database as the staff dashboard.
export async function GET(req: NextRequest) {
  await ensureSeed();
  await autoCompleteDue();
  // Safe public order tracking: only order facts, never customer name/phone.
  const safeOrder = (o: any) => ({ id: o.id, number: o.number, status: o.status, paymentStatus: o.paymentStatus, total: o.total, channel: o.channel, tableName: o.table?.name || null, createdAt: o.createdAt, estimatedReadyAt: o.estimatedReadyAt || null, estimatedCompleteAt: o.estimatedCompleteAt || null, estimatedMinutes: o.estimatedMinutes || null, items: o.items.map((i: any) => ({ name: i.nameSnapshot, quantity: i.quantity, price: i.priceSnapshot, status: i.status })) });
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

export async function POST(req: NextRequest) { return withBatch(() => handlePost(req)); }
async function handlePost(req: NextRequest) {
  await ensureSeed();
  const body = await req.json().catch(() => ({}));
  const p = z.object({
    name: z.string().min(1), phone: z.string().min(7),
    channel: z.enum(["DINE_IN", "DELIVERY", "TAKEAWAY"]),
    tableId: z.string().nullable().optional(), address: z.string().optional(), note: z.string().optional(),
    items: z.array(z.object({ menuItemId: z.string(), quantity: z.number().int().min(1).max(50) })).min(1),
  }).safeParse(body);
  if (!p.success) return NextResponse.json({ error: "Please fill name, phone and add at least one item." }, { status: 400 });
  const d = p.data;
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

  // Customer record: reuse by phone, else create — shows in dashboard Customers.
  let customer = await db.customer.findUnique({ where: { phone: d.phone } });
  if (!customer) customer = await db.customer.create({ data: { restaurantId: RID, name: d.name, phone: d.phone, notes: d.address || null } });
  else if (customer.name !== d.name) customer = await db.customer.update({ where: { id: customer.id }, data: { name: d.name } });

  const subtotal = money(d.items.reduce((s, i) => s + byId[i.menuItemId].price * i.quantity, 0));
  const taxRate = setting?.taxEnabled ? setting.taxRate : 0;
  const taxAmount = money(subtotal * taxRate / 100);
  const serviceCharge = money(subtotal * (setting?.serviceChargeRate || 0) / 100);
  const total = money(subtotal + taxAmount + serviceCharge);
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const countToday = await db.order.count({ where: { restaurantId: RID, number: { startsWith: `${setting?.orderPrefix || "RH"}-${stamp}-` } } });
  const number = `${setting?.orderPrefix || "RH"}-${stamp}-${String(countToday + 1).padStart(4, "0")}`;
  const noteParts = [d.channel === "DELIVERY" ? "Delivery: " + d.address : null, d.note || null].filter(Boolean).join(" | ");
  const est = estimateTimes(d.items.map(i => ({ prepMinutes: byId[i.menuItemId].prepMinutes, quantity: i.quantity })));
  const order = await db.order.create({ data: {
    ...est,
    restaurantId: RID, number, channel: d.channel === "DELIVERY" ? "DELIVERY" : d.channel,
    tableId: d.channel === "DINE_IN" ? d.tableId : null, customerId: customer.id,
    status: "CONFIRMED", subtotal, taxRate, taxAmount, serviceCharge, total,
    note: noteParts || null, createdByName: "Online order — " + d.name,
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
  await db.notification.create({ data: { restaurantId: RID, type: "ORDER", title: "Online order " + number, body: `${d.name} (${d.phone}) — ${d.channel.replace("_", " ")} — Rs. ${Math.round(total).toLocaleString()}.` } });
  await db.activityLog.create({ data: { restaurantId: RID, actorName: d.name, action: "ONLINE_ORDER", detail: number } });
  return NextResponse.json({ ok: true, orderId: order.id, number, total, ...est });
}
