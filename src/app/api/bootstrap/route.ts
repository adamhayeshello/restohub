import { NextResponse } from "next/server";
import { db, RID, ensureDailyBackup } from "@/lib/db";
import { ensureSeed } from "@/lib/seed";
import { currentUser, hasModule } from "@/lib/auth";
import { autoCompleteDue } from "@/lib/timing";
import { buildAggregates } from "@/lib/aggregates";
import { paymentVerificationOf } from "@/lib/order-helpers";
/* eslint-disable @typescript-eslint/no-explicit-any */
export async function GET() { try { return await handleGet(); } catch (e) { console.error("bootstrap failed", e); return NextResponse.json({ error: "Failed to load data — please retry." }, { status: 500 }); } }
async function handleGet() {
  await ensureSeed();
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  await autoCompleteDue();
  await ensureDailyBackup().catch(e => console.error("daily backup failed", e));
  const can = (m: string) => hasModule(user, m);
  const [setting, heldOrders, roles, users, categories, menuItems, tables, customers, inventory, staff, allOrders, allPayments, notifications, activity, myReads, cashShifts, cashEntries, expenses, suppliers, purchases, wasteLogs, reservations, promos, branches, loyaltyEntries] = await Promise.all([
    db.setting.findUnique({ where: { restaurantId: RID } }),
    can("pos") ? db.heldOrder.findMany({ where: { restaurantId: RID }, orderBy: { createdAt: "desc" } }) : [],
    can("staff") ? db.role.findMany({ where: { restaurantId: RID }, orderBy: { createdAt: "asc" } }) : [],
    can("staff") ? db.user.findMany({ where: { restaurantId: RID }, orderBy: { name: "asc" } }) : [],
    (can("pos") || can("menu") || can("dashboard") || can("reports")) ? db.category.findMany({ where: { restaurantId: RID, isActive: true }, orderBy: { sortOrder: "asc" } }) : [],
    (can("pos") || can("menu") || can("dashboard") || can("reports")) ? db.menuItem.findMany({ where: { restaurantId: RID, isActive: true }, include: { category: true, recipe: { include: { inventoryItem: true } } }, orderBy: { name: "asc" } }) : [],
    (can("dashboard") || can("pos") || can("tables") || can("reservations")) ? db.diningTable.findMany({ where: { restaurantId: RID }, orderBy: { name: "asc" } }) : [],
    (can("customers") || can("pos") || can("offers")) ? db.customer.findMany({ where: { restaurantId: RID }, orderBy: { name: "asc" } }) : [],
    (can("inventory") || can("menu") || can("dashboard") || can("pos") || can("purchases")) ? db.inventoryItem.findMany({ where: { restaurantId: RID, isActive: true }, orderBy: { name: "asc" } }) : [],
    can("staff") ? db.staff.findMany({ where: { restaurantId: RID }, orderBy: { name: "asc" } }) : [],
    (can("orders") || can("kitchen") || can("pos") || can("dashboard") || can("payments") || can("reports") || can("customers"))
      ? db.order.findMany({ where: { restaurantId: RID }, include: { items: true, payments: true, table: true, customer: true }, orderBy: { createdAt: "desc" } }) : [],
    (can("payments") || can("reports") || can("dashboard") || can("cash")) ? db.payment.findMany({ where: { restaurantId: RID }, include: { order: true }, orderBy: { createdAt: "desc" } }) : [],
    can("notifications") ? db.notification.findMany({ where: { restaurantId: RID }, orderBy: { createdAt: "desc" }, take: 200 }) : [],
    (can("settings") || can("reports")) ? db.activityLog.findMany({ where: { restaurantId: RID }, orderBy: { createdAt: "desc" }, take: 100 })
      : can("dashboard") ? db.activityLog.findMany({ where: { restaurantId: RID }, orderBy: { createdAt: "desc" }, take: 10 }) : [],
    db.notificationRead.findMany({ where: { userId: user.id } }).catch(() => []),
    can("cash") ? db.cashShift.findMany({ where: { restaurantId: RID }, orderBy: { createdAt: "desc" }, take: 60 }) : [],
    can("cash") ? db.cashEntry.findMany({ where: { restaurantId: RID }, orderBy: { createdAt: "desc" }, take: 300 }) : [],
    (can("expenses") || can("reports") || can("dashboard") || can("cash")) ? db.expense.findMany({ where: { restaurantId: RID }, orderBy: { date: "desc" } }) : [],
    can("purchases") ? db.supplier.findMany({ where: { restaurantId: RID }, orderBy: { name: "asc" } }) : [],
    can("purchases") ? db.purchase.findMany({ where: { restaurantId: RID }, orderBy: { createdAt: "desc" }, take: 200 }) : [],
    (can("inventory") || can("reports") || can("dashboard")) ? db.wasteLog.findMany({ where: { restaurantId: RID }, orderBy: { createdAt: "desc" }, take: 200 }) : [],
    (can("reservations") || can("dashboard") || can("tables")) ? db.reservation.findMany({ where: { restaurantId: RID }, orderBy: { date: "asc" }, take: 300 }) : [],
    (can("offers") || can("pos")) ? db.promoCode.findMany({ where: { restaurantId: RID }, orderBy: { createdAt: "desc" } }) : [],
    db.branch.findMany({ where: { restaurantId: RID }, orderBy: { createdAt: "asc" } }),
    can("offers") ? db.loyaltyEntry.findMany({ where: { restaurantId: RID }, orderBy: { createdAt: "desc" }, take: 100 }) : [],
  ]);
  // Riders: slim staff list for delivery assignment (names only), wider
  // than the full staff module so cashiers can assign riders.
  const riders = (can("delivery") || can("orders"))
    ? (await db.staff.findMany({ where: { restaurantId: RID, status: "ACTIVE" }, orderBy: { name: "asc" } }))
        .map((st: any) => ({ id: st.id, name: st.name, role: st.role }))
    : [];

  // Slim setting for everyone (same fields the public order page exposes);
  // full settings only with the settings module.
  const slimSetting = setting ? {
    restaurantName: setting.restaurantName, currency: setting.currency || "PKR",
    taxEnabled: !!setting.taxEnabled, taxRate: setting.taxRate,
    serviceChargeRate: setting.serviceChargeRate, receiptFooter: setting.receiptFooter,
    orderPrefix: setting.orderPrefix, stockPolicy: setting.stockPolicy || "WARN",
    deliveryCharge: setting.deliveryCharge ?? 150, deliveryFreeAbove: setting.deliveryFreeAbove ?? 2000,
    loyaltyPointsPer100: setting.loyaltyPointsPer100 ?? 1, loyaltyPointValue: setting.loyaltyPointValue ?? 1,
    paymentMethods: setting.paymentMethods || null,
  } : null;

  const seeCustomers = can("customers") || can("pos") || can("offers");
  const seePayments = can("payments") || can("reports") || can("pos");
  // Kitchen-scoped view: kitchen display without the wider modules. Such
  // users must not receive delivery addresses, payment references,
  // customer identity or non-kitchen notifications (see below).
  const kitchenScoped = !user.isSuperAdmin && user.roleKey !== "ADMIN" && can("kitchen")
    && !can("payments") && !can("customers") && !can("pos") && !can("dashboard") && !can("reports");
  // Recipe/inventory cost is margin data: inventory/menu/reports only
  // (a cashier with POS/dashboard/purchases does not see costs).
  const seeCost = can("inventory") || can("menu") || can("reports");
  const slimOrder = (o: any) => ({
    id: o.id, number: o.number, channel: o.channel, status: o.status, paymentStatus: o.paymentStatus,
    tableId: o.tableId || null, customerId: seeCustomers ? (o.customerId || null) : null,
    subtotal: o.subtotal, discountType: o.discountType || null, discountValue: o.discountValue || 0,
    discountAmount: o.discountAmount || 0, taxRate: o.taxRate || 0, taxAmount: o.taxAmount || 0,
    serviceCharge: o.serviceCharge || 0, total: o.total, paidAmount: o.paidAmount || 0,
    branchId: o.branchId || null,
    deliveryAddress: kitchenScoped ? null : (o.deliveryAddress || null), deliveryCharge: o.deliveryCharge || 0,
    deliveryStatus: o.deliveryStatus || null, riderId: o.riderId || null, riderName: o.riderName || null,
    paymentMethod: o.paymentMethod || null, paymentReference: kitchenScoped ? null : (o.paymentReference || null),
    paymentVerification: paymentVerificationOf(o),
    paymentVerifiedBy: kitchenScoped ? null : (o.paymentVerifiedBy || null),
    paymentVerifiedAt: o.paymentVerifiedAt || null,
    paymentVerificationNote: kitchenScoped ? null : (o.paymentVerificationNote || null),
    serviceChargeApplied: o.serviceChargeApplied !== undefined && o.serviceChargeApplied !== null ? !!o.serviceChargeApplied : null,
    promoCode: o.promoCode || null, promoDiscount: o.promoDiscount || 0,
    loyaltyPointsRedeemed: o.loyaltyPointsRedeemed || 0, loyaltyDiscount: o.loyaltyDiscount || 0,
    loyaltyPointsEarned: o.loyaltyPointsEarned || 0,
    note: o.note || null, cancelReason: o.cancelReason || null,
    // "Online order — <customer name>" must not leak the name to kitchen.
    createdByName: kitchenScoped ? String(o.createdByName || "").replace(/^Online order — .*$/, "Online order") || null : (o.createdByName || null),
    createdAt: o.createdAt, completedAt: o.completedAt || null,
    estimatedReadyAt: o.estimatedReadyAt || null, estimatedCompleteAt: o.estimatedCompleteAt || null,
    items: (o.items || []).map((i: any) => ({ id: i.id, menuItemId: i.menuItemId, nameSnapshot: i.nameSnapshot, priceSnapshot: i.priceSnapshot, quantity: i.quantity, note: i.note || null, station: i.station, status: i.status })),
    payments: seePayments ? (o.payments || []).map((p: any) => ({ id: p.id, method: p.method, amount: p.amount, isRefund: !!p.isRefund, reason: p.reason || null, reference: p.reference || null, createdByName: p.createdByName || null, createdAt: p.createdAt })) : [],
    table: o.table ? { id: o.table.id, name: o.table.name, zone: o.table.zone } : null,
    customer: !kitchenScoped && seeCustomers && o.customer ? { id: o.customer.id, name: o.customer.name, phone: o.customer.phone || null } : null,
  });
  // Trimmed list for speed: latest 150 + every active/unpaid order (never
  // hide work in progress). Reports use server aggregates over ALL orders.
  const keepIds = new Set<string>();
  allOrders.slice(0, 150).forEach((o: any) => keepIds.add(o.id));
  allOrders.forEach((o: any) => {
    if (["CONFIRMED", "PREPARING", "READY", "SERVED"].includes(o.status)) keepIds.add(o.id);
    if (o.channel === "DELIVERY" && o.deliveryStatus && o.deliveryStatus !== "DELIVERED" && o.status !== "CANCELLED") keepIds.add(o.id);
    if (can("payments") && o.status !== "CANCELLED" && o.paymentStatus !== "PAID") keepIds.add(o.id);
    if (can("payments") && paymentVerificationOf(o) === "PENDING") keepIds.add(o.id);
  });
  const orders = allOrders.filter((o: any) => keepIds.has(o.id)).map(slimOrder);
  const payments = can("payments") || can("reports")
    ? allPayments.slice(0, 150).map((p: any) => ({ id: p.id, orderId: p.orderId, method: p.method, amount: p.amount, isRefund: !!p.isRefund, reason: p.reason || null, reference: p.reference || null, createdByName: p.createdByName || null, createdAt: p.createdAt, order: p.order ? { number: p.order.number } : null }))
    : [];
  const aggregates = (can("dashboard") || can("reports") || can("payments") || can("customers"))
    ? buildAggregates(allOrders, allPayments, menuItems, expenses, wasteLogs) : null;
  if (aggregates && !can("customers")) delete (aggregates as any).customerStats;
  if (aggregates && !can("expenses") && !can("reports")) {
    for (const r of Object.values((aggregates as any).ranges || {})) { delete (r as any).expenses; delete (r as any).netProfit; delete (r as any).expenseByCategory; }
  }
  if (aggregates && !can("dashboard") && !can("reports") && !can("payments")) {
    delete (aggregates as any).ranges; delete (aggregates as any).dashboard;
  }

  const readSet = new Set((myReads || []).map((r: any) => r.notificationId));
  const scrub = !seeCustomers;
  // Notifications scoped by the modules each type belongs to. Kitchen
  // (kitchen-scoped) sees ORDER/STOCK/DELIVERY only, with address, phone
  // and payment reference stripped from bodies.
  const NOTIF_MODULES: Record<string, string[]> = {
    ORDER: ["orders", "kitchen", "pos", "dashboard"], STOCK: ["inventory", "kitchen", "menu"],
    DELIVERY: ["delivery", "orders", "kitchen"], TABLE: ["tables", "pos", "orders", "dashboard"],
    PAYMENT: ["payments", "cash"], RESERVATION: ["reservations", "tables"],
    CASH: ["cash"], EXPENSE: ["expenses"], PURCHASE: ["purchases", "inventory"],
  };
  const notifAllowed = (type: string) => {
    if (user.isSuperAdmin || user.roleKey === "ADMIN") return true;
    if (kitchenScoped) return ["ORDER", "STOCK", "DELIVERY"].includes(type);
    const mods = NOTIF_MODULES[type];
    return !mods || mods.some(m => can(m));
  };
  const stripKitchenBody = (body: string) => String(body || "")
    .replace(/\(ref [^)]*\)/gi, "")                       // payment reference
    .replace(/\bref(?:erence)?[:#]?\s*\S+/gi, "")
    .replace(/will deliver to .+$/i, "will deliver this order.")
    .replace(/\([^)]*\d{7,}[^)]*\)/g, "")                  // (phone)
    .replace(/(\+?\d[\d\s-]{8,}\d)/g, "")                // bare phone
    .replace(/\s{2,}/g, " ").trim();
  const slimNotifications = notifications
    .filter((n: any) => notifAllowed(n.type))
    .slice(0, 50)
    .map((n: any) => ({
      id: n.id, type: n.type, title: n.title,
      body: kitchenScoped ? stripKitchenBody(n.body)
        : scrub ? String(n.body || "").replace(/\([^)]*\d{7,}[^)]*\)/g, "").replace(/\b\d{10,}\b/g, "") : n.body,
      createdAt: n.createdAt,
      isRead: !!n.isRead || readSet.has(n.id), // per-user read state (legacy global read kept)
    }));

  // Cash shift totals: live for the open shift, stored snapshot for closed.
  const slimShifts = (cashShifts || []).map((sh: any) => {
    if (sh.status === "CLOSED") return sh;
    const cashSales = allPayments.filter((x: any) => x.shiftId === sh.id && x.method === "CASH")
      .reduce((sum: number, x: any) => sum + (x.isRefund ? -x.amount : x.amount), 0);
    const entries = (cashEntries || []).filter((e: any) => e.shiftId === sh.id);
    const cashIn = entries.filter((e: any) => e.type === "IN").reduce((sum: number, e: any) => sum + e.amount, 0);
    const cashOut = entries.filter((e: any) => e.type === "OUT").reduce((sum: number, e: any) => sum + e.amount, 0);
    const cashExpenses = (expenses || []).filter((e: any) => e.shiftId === sh.id && e.status === "APPROVED" && e.method === "CASH")
      .reduce((sum: number, e: any) => sum + e.amount, 0);
    return { ...sh, cashSales, cashIn, cashOut, cashExpenses,
      expectedCash: sh.openingCash + cashSales + cashIn - cashOut - cashExpenses };
  });
  const slimSuppliers = (suppliers || []).filter((x: any) => x.isActive !== false).map((sup: any) => {
    const mine = (purchases || []).filter((x: any) => x.supplierId === sup.id);
    return { ...sup, purchaseCount: mine.length,
      totalSpent: mine.filter((x: any) => x.status === "RECEIVED").reduce((sum: number, x: any) => sum + x.total, 0),
      pendingTotal: mine.filter((x: any) => x.status !== "RECEIVED").reduce((sum: number, x: any) => sum + x.total, 0) };
  });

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
      imageUrl: m.imageUrl || null, branchId: m.branchId || null,
      recipe: (m.recipe || []).map((r: any) => ({ id: r.id, inventoryItemId: r.inventoryItemId, quantity: r.quantity, inventoryItem: r.inventoryItem ? { id: r.inventoryItem.id, name: r.inventoryItem.name, unit: r.inventoryItem.unit, costPerUnit: seeCost ? r.inventoryItem.costPerUnit : 0 } : null })),
    })),
    tables,
    customers: seeCustomers ? customers.map((c: any) => ({ id: c.id, name: c.name, phone: c.phone || null, email: c.email || null, notes: c.notes || null, loyaltyPoints: c.loyaltyPoints || 0, hasLoyaltyCode: !!c.loyaltyCodeHash, createdAt: c.createdAt })) : [],
    inventory: inventory.map((i: any) => ({
      id: i.id, name: i.name, unit: i.unit, stockQty: i.stockQty, reorderLevel: i.reorderLevel,
      costPerUnit: seeCost ? i.costPerUnit : 0,
    })),
    staff: can("staff") ? staff : [],
    orders, payments,
    notifications: slimNotifications,
    activity,
    aggregates,
    cashShifts: slimShifts,
    cashEntries: can("cash") ? cashEntries : [],
    expenses: (can("expenses") || can("reports")) ? expenses : [],
    suppliers: slimSuppliers,
    purchases: can("purchases") ? purchases : [],
    wasteLogs: (can("inventory") || can("reports")) ? wasteLogs : [],
    reservations: (can("reservations") || can("dashboard") || can("tables")) ? reservations : [],
    promos: (can("offers") || can("pos")) ? promos : [],
    branches: branches.map((b: any) => ({ id: b.id, name: b.name, address: b.address || null, phone: b.phone || null, isMain: !!b.isMain, isActive: b.isActive !== false })),
    riders,
    loyaltyEntries: can("offers") ? loyaltyEntries : [],
  });
}
