import { NextResponse } from "next/server";
import { db, RID, ensureDailyBackup } from "@/lib/db";
import { ensureSeed } from "@/lib/seed";
import { currentUser, hasModule } from "@/lib/auth";
import { autoCompleteDue } from "@/lib/timing";
import { buildAggregates } from "@/lib/aggregates";
/* eslint-disable @typescript-eslint/no-explicit-any */
export async function GET() { try { return await handleGet(); } catch (e) { console.error("bootstrap failed", e); return NextResponse.json({ error: "Failed to load data — please retry." }, { status: 500 }); } }
async function handleGet() {
  await ensureSeed();
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  await autoCompleteDue();
  await ensureDailyBackup().catch(e => console.error("daily backup failed", e));
  const can = (m: string) => hasModule(user, m);
  const [setting, heldOrders, roles, users, categories, menuItems, tables, customers, inventory, staff, allOrders, allPayments, notifications, activity, myReads] = await Promise.all([
    db.setting.findUnique({ where: { restaurantId: RID } }),
    can("pos") ? db.heldOrder.findMany({ where: { restaurantId: RID }, orderBy: { createdAt: "desc" } }) : [],
    can("staff") ? db.role.findMany({ where: { restaurantId: RID }, orderBy: { createdAt: "asc" } }) : [],
    can("staff") ? db.user.findMany({ where: { restaurantId: RID }, orderBy: { name: "asc" } }) : [],
    (can("pos") || can("menu") || can("dashboard") || can("reports")) ? db.category.findMany({ where: { restaurantId: RID, isActive: true }, orderBy: { sortOrder: "asc" } }) : [],
    (can("pos") || can("menu") || can("dashboard") || can("reports")) ? db.menuItem.findMany({ where: { restaurantId: RID, isActive: true }, include: { category: true, recipe: { include: { inventoryItem: true } } }, orderBy: { name: "asc" } }) : [],
    (can("dashboard") || can("pos") || can("tables")) ? db.diningTable.findMany({ where: { restaurantId: RID }, orderBy: { name: "asc" } }) : [],
    (can("customers") || can("pos")) ? db.customer.findMany({ where: { restaurantId: RID }, orderBy: { name: "asc" } }) : [],
    (can("inventory") || can("menu") || can("dashboard") || can("pos")) ? db.inventoryItem.findMany({ where: { restaurantId: RID, isActive: true }, orderBy: { name: "asc" } }) : [],
    can("staff") ? db.staff.findMany({ where: { restaurantId: RID }, orderBy: { name: "asc" } }) : [],
    (can("orders") || can("kitchen") || can("pos") || can("dashboard") || can("payments") || can("reports") || can("customers"))
      ? db.order.findMany({ where: { restaurantId: RID }, include: { items: true, payments: true, table: true, customer: true }, orderBy: { createdAt: "desc" } }) : [],
    (can("payments") || can("reports") || can("dashboard")) ? db.payment.findMany({ where: { restaurantId: RID }, include: { order: true }, orderBy: { createdAt: "desc" } }) : [],
    can("notifications") ? db.notification.findMany({ where: { restaurantId: RID }, orderBy: { createdAt: "desc" }, take: 50 }) : [],
    (can("settings") || can("reports")) ? db.activityLog.findMany({ where: { restaurantId: RID }, orderBy: { createdAt: "desc" }, take: 100 })
      : can("dashboard") ? db.activityLog.findMany({ where: { restaurantId: RID }, orderBy: { createdAt: "desc" }, take: 10 }) : [],
    db.notificationRead.findMany({ where: { userId: user.id } }).catch(() => []),
  ]);

  // Slim setting for everyone (same fields the public order page exposes);
  // full settings only with the settings module.
  const slimSetting = setting ? {
    restaurantName: setting.restaurantName, currency: setting.currency || "PKR",
    taxEnabled: !!setting.taxEnabled, taxRate: setting.taxRate,
    serviceChargeRate: setting.serviceChargeRate, receiptFooter: setting.receiptFooter,
    orderPrefix: setting.orderPrefix, stockPolicy: setting.stockPolicy || "WARN",
  } : null;

  const seeCustomers = can("customers") || can("pos");
  const seePayments = can("payments") || can("reports") || can("pos");
  const slimOrder = (o: any) => ({
    id: o.id, number: o.number, channel: o.channel, status: o.status, paymentStatus: o.paymentStatus,
    tableId: o.tableId || null, customerId: seeCustomers ? (o.customerId || null) : null,
    subtotal: o.subtotal, discountType: o.discountType || null, discountValue: o.discountValue || 0,
    discountAmount: o.discountAmount || 0, taxRate: o.taxRate || 0, taxAmount: o.taxAmount || 0,
    serviceCharge: o.serviceCharge || 0, total: o.total, paidAmount: o.paidAmount || 0,
    note: o.note || null, cancelReason: o.cancelReason || null, createdByName: o.createdByName || null,
    createdAt: o.createdAt, completedAt: o.completedAt || null,
    estimatedReadyAt: o.estimatedReadyAt || null, estimatedCompleteAt: o.estimatedCompleteAt || null,
    items: (o.items || []).map((i: any) => ({ id: i.id, menuItemId: i.menuItemId, nameSnapshot: i.nameSnapshot, priceSnapshot: i.priceSnapshot, quantity: i.quantity, note: i.note || null, station: i.station, status: i.status })),
    payments: seePayments ? (o.payments || []).map((p: any) => ({ id: p.id, method: p.method, amount: p.amount, isRefund: !!p.isRefund, reason: p.reason || null, reference: p.reference || null, createdByName: p.createdByName || null, createdAt: p.createdAt })) : [],
    table: o.table ? { id: o.table.id, name: o.table.name, zone: o.table.zone } : null,
    customer: seeCustomers && o.customer ? { id: o.customer.id, name: o.customer.name, phone: o.customer.phone || null } : null,
  });
  // Trimmed list for speed: latest 150 + every active/unpaid order (never
  // hide work in progress). Reports use server aggregates over ALL orders.
  const keepIds = new Set<string>();
  allOrders.slice(0, 150).forEach((o: any) => keepIds.add(o.id));
  allOrders.forEach((o: any) => {
    if (["CONFIRMED", "PREPARING", "READY", "SERVED"].includes(o.status)) keepIds.add(o.id);
    if (can("payments") && o.status !== "CANCELLED" && o.paymentStatus !== "PAID") keepIds.add(o.id);
  });
  const orders = allOrders.filter((o: any) => keepIds.has(o.id)).map(slimOrder);
  const payments = can("payments") || can("reports")
    ? allPayments.slice(0, 150).map((p: any) => ({ id: p.id, orderId: p.orderId, method: p.method, amount: p.amount, isRefund: !!p.isRefund, reason: p.reason || null, reference: p.reference || null, createdByName: p.createdByName || null, createdAt: p.createdAt, order: p.order ? { number: p.order.number } : null }))
    : [];
  const aggregates = (can("dashboard") || can("reports") || can("payments") || can("customers"))
    ? buildAggregates(allOrders, allPayments, menuItems) : null;
  if (aggregates && !can("customers")) delete (aggregates as any).customerStats;
  if (aggregates && !can("dashboard") && !can("reports") && !can("payments")) {
    delete (aggregates as any).ranges; delete (aggregates as any).dashboard;
  }

  const readSet = new Set((myReads || []).map((r: any) => r.notificationId));
  const scrub = !seeCustomers;
  const slimNotifications = notifications
    .filter((n: any) => can("payments") || can("dashboard") || n.type !== "PAYMENT")
    .map((n: any) => ({
      id: n.id, type: n.type, title: n.title,
      body: scrub ? String(n.body || "").replace(/\([^)]*\d{7,}[^)]*\)/g, "").replace(/\b\d{10,}\b/g, "") : n.body,
      createdAt: n.createdAt,
      isRead: !!n.isRead || readSet.has(n.id), // per-user read state (legacy global read kept)
    }));

  return NextResponse.json({
    user,
    setting: can("settings") ? { ...setting, stockPolicy: setting?.stockPolicy || "WARN" } : slimSetting,
    heldOrders,
    roles: can("staff") ? roles : [],
    users: can("staff") ? users.map((u: any) => ({ id: u.id, name: u.name, email: u.email, roleId: u.roleId || null, isActive: u.isActive })) : [],
    categories: categories.map((c: any) => ({ id: c.id, name: c.name, sortOrder: c.sortOrder })),
    menuItems: menuItems.map((m: any) => ({
      id: m.id, name: m.name, price: m.price, categoryId: m.categoryId,
      category: m.category ? { id: m.category.id, name: m.category.name } : null,
      station: m.station, dietaryTags: m.dietaryTags, prepMinutes: m.prepMinutes,
      description: m.description || null, isAvailable: m.isAvailable,
      recipe: (m.recipe || []).map((r: any) => ({ id: r.id, inventoryItemId: r.inventoryItemId, quantity: r.quantity, inventoryItem: r.inventoryItem ? { id: r.inventoryItem.id, name: r.inventoryItem.name, unit: r.inventoryItem.unit } : null })),
    })),
    tables,
    customers: seeCustomers ? customers.map((c: any) => ({ id: c.id, name: c.name, phone: c.phone || null, email: c.email || null, notes: c.notes || null, createdAt: c.createdAt })) : [],
    inventory: inventory.map((i: any) => ({
      id: i.id, name: i.name, unit: i.unit, stockQty: i.stockQty, reorderLevel: i.reorderLevel,
      costPerUnit: (can("inventory") || can("dashboard")) ? i.costPerUnit : 0,
    })),
    staff: can("staff") ? staff : [],
    orders, payments,
    notifications: slimNotifications,
    activity,
    aggregates,
  });
}
