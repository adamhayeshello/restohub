import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db, RID, money, withBatch } from "@/lib/db";
import { ensureSeed } from "@/lib/seed";
import { currentUser, hasModule, hasAction } from "@/lib/auth";
import bcrypt from "bcryptjs";
import { sanitizePermissions, MODULE_KEYS, ACTION_KEYS } from "@/lib/permissions";
import { currencySymbol } from "@/lib/currency";
import crypto from "crypto";
import { estimateTimes, autoCompleteDue, queueDelayFor } from "@/lib/timing";
import { nextOrderNumber } from "@/lib/order-number";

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
// Recipe stock check: returns lines where required stock exceeds available.
async function stockShortages(lines: { menuItemId: string; quantity: number }[]) {
  const need = new Map<string, { name: string; unit: string; required: number; available: number }>();
  for (const line of lines) {
    const recipe = await db.recipeIngredient.findMany({ where: { menuItemId: line.menuItemId }, include: { inventoryItem: true } });
    for (const r of recipe) {
      const cur = need.get(r.inventoryItemId) || { name: r.inventoryItem.name, unit: r.inventoryItem.unit, required: 0, available: r.inventoryItem.stockQty };
      cur.required = money(cur.required + r.quantity * line.quantity);
      need.set(r.inventoryItemId, cur);
    }
  }
  return [...need.values()].filter(x => x.required > x.available);
}
async function syncPayment(orderId: string) {
  const o = await db.order.findUnique({ where: { id: orderId }, include: { payments: true } });
  if (!o) return null;
  const paid = money(o.payments.reduce((s: number, p: any) => s + (p.isRefund ? -p.amount : p.amount), 0));
  const refunded = o.payments.filter((p: any) => p.isRefund).reduce((s: number, p: any) => s + p.amount, 0);
  const gross = o.payments.filter((p: any) => !p.isRefund).reduce((s: number, p: any) => s + p.amount, 0);
  const paymentStatus = refunded > 0 && refunded >= gross && gross > 0 ? "REFUNDED" : paid >= o.total ? "PAID" : paid > 0 ? "PARTIAL" : "UNPAID";
  return db.order.update({ where: { id: orderId }, data: { paidAmount: Math.max(0, paid), paymentStatus } });
}
async function deductStock(orderId: string, restore = false) {
  const items = await db.orderItem.findMany({ where: { orderId } });
  for (const it of items) {
    if (!it.menuItemId) continue;
    const recipe = await db.recipeIngredient.findMany({ where: { menuItemId: it.menuItemId }, include: { inventoryItem: true } });
    for (const r of recipe) {
      const delta = r.quantity * it.quantity * (restore ? 1 : -1);
      const next = money(r.inventoryItem.stockQty + delta);
      await db.inventoryItem.update({ where: { id: r.inventoryItemId }, data: { stockQty: Math.max(0, next) } });
      if (!restore && next <= r.inventoryItem.reorderLevel)
        await notify("STOCK", "Low stock: " + r.inventoryItem.name, `${r.inventoryItem.name} is at ${Math.max(0, next)} ${r.inventoryItem.unit} (reorder level ${r.inventoryItem.reorderLevel}).`);
    }
  }
}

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
          channel: z.enum(["DINE_IN", "TAKEAWAY"]), tableId: z.string().nullable().optional(),
          customerId: z.string().nullable().optional(), note: z.string().optional(),
          serviceChargeEnabled: z.boolean().default(true),
          discountType: z.enum(["PERCENT", "FIXED"]).nullable().optional(), discountValue: z.number().min(0).default(0),
          items: z.array(z.object({ menuItemId: z.string(), quantity: z.number().int().min(1), note: z.string().optional() })).min(1),
        }).parse(payload);
        if (p.channel === "DINE_IN" && !p.tableId) return err("Select a table for a dine-in order.");
        const setting = await db.setting.findUnique({ where: { restaurantId: RID } });
        const menu = await db.menuItem.findMany({ where: { id: { in: p.items.map(i => i.menuItemId) }, isActive: true } });
        const byId = Object.fromEntries(menu.map((m: any) => [m.id, m]));
        for (const i of p.items) { if (!byId[i.menuItemId]) return err("A menu item no longer exists."); if (!byId[i.menuItemId].isAvailable) return err(byId[i.menuItemId].name + " is unavailable."); }
        const subtotal = money(p.items.reduce((s, i) => s + byId[i.menuItemId].price * i.quantity, 0));
        let discountAmount = p.discountType === "PERCENT" ? subtotal * Math.min(100, p.discountValue) / 100 : p.discountType === "FIXED" ? p.discountValue : 0;
        discountAmount = money(Math.min(subtotal, discountAmount));
        if (discountAmount > 0 && !can("discount")) return err("Your role cannot give discounts.", 403);
        const taxRate = setting?.taxEnabled ? setting.taxRate : 0;
        const taxAmount = money((subtotal - discountAmount) * taxRate / 100);
        const serviceCharge = p.serviceChargeEnabled ? money((subtotal - discountAmount) * (setting?.serviceChargeRate || 0) / 100) : 0;
        const total = money(subtotal - discountAmount + taxAmount + serviceCharge);
        const shortages = await stockShortages(p.items);
        if (shortages.length && (setting?.stockPolicy || "WARN") === "BLOCK")
          return err("Not enough stock: " + shortages.map(x => `${x.name} needs ${x.required} ${x.unit}, only ${x.available} left`).join("; ") + ".", 409);
        const number = await nextOrderNumber(setting?.orderPrefix);
        const est = estimateTimes(p.items.map(i => ({ prepMinutes: byId[i.menuItemId].prepMinutes, quantity: i.quantity })), new Date(), await queueDelayFor(p.items.map(i => byId[i.menuItemId].station)));
        const order = await db.order.create({ data: {
          ...est,
          restaurantId: RID, number, channel: p.channel, tableId: p.tableId || null, customerId: p.customerId || null,
          status: "CONFIRMED", subtotal, discountType: p.discountType || null, discountValue: p.discountValue, discountAmount,
          taxRate, taxAmount, serviceCharge, total, note: p.note || null, createdByName: user.name,
          editTokenHash: crypto.createHash("sha256").update(crypto.randomBytes(32).toString("base64url")).digest("hex"),
          items: { create: p.items.map(i => ({ menuItemId: i.menuItemId, nameSnapshot: byId[i.menuItemId].name, priceSnapshot: byId[i.menuItemId].price, quantity: i.quantity, note: i.note || null, station: byId[i.menuItemId].station })) },
        }});
        await deductStock(order.id);
        if (p.tableId) await db.diningTable.update({ where: { id: p.tableId }, data: { status: "OCCUPIED" } });
        await notify("ORDER", "New order " + number, `${p.channel === "DINE_IN" ? "Dine-in" : "Takeaway"} order placed — ${await sym()}${Math.round(total).toLocaleString()}.`);
        if (shortages.length) await notify("STOCK", "Stock short on order " + number, shortages.map(x => `${x.name}: needed ${x.required} ${x.unit}, had ${x.available}`).join("; ") + ". Order was still placed (warn mode).");
        await log(user.name, "ORDER_CREATED", number);
        if (discountAmount > 0) await log(user.name, "DISCOUNT", `${number} discount ${await sym()}${Math.round(discountAmount)} (${p.discountType} ${p.discountValue})`);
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
        await db.order.update({ where: { id: o.id }, data: { status: "CANCELLED", cancelReason: payload.reason || null } });
        await db.orderItem.updateMany({ where: { orderId: o.id }, data: { status: "CANCELLED" } });
        if (restore) await deductStock(o.id, true);
        if (o.tableId) {
          const open = await db.order.count({ where: { tableId: o.tableId, status: { in: ["CONFIRMED", "PREPARING", "READY", "SERVED"] } } });
          if (open === 0) await db.diningTable.update({ where: { id: o.tableId }, data: { status: "AVAILABLE" } });
        }
        await log(user.name, "ORDER_CANCELLED", o.number + (payload.reason ? " — " + payload.reason : ""));
        return NextResponse.json({ ok: true });
      }
      case "recordPayment": {
        if (!need("payments")) return err("Your role cannot record payments.", 403);
        const p = z.object({ orderId: z.string(), method: z.enum(["CASH", "CARD", "BANK", "OTHER"]), amount: z.number().positive(), reference: z.string().optional(), isRefund: z.boolean().default(false), reason: z.string().optional() }).parse(payload);
        const o = await db.order.findUnique({ where: { id: p.orderId } });
        if (!o) return err("Order not found.", 404);
        if (p.isRefund) {
          if (!can("refund")) return err("Your role cannot record refunds.", 403);
          if (!p.reason) return err("Refund reason is required.");
          if (p.amount > o.paidAmount) return err("Refund cannot exceed paid amount.");
        } else if (p.amount > money(o.total - o.paidAmount) + 0.01) return err("Amount exceeds balance " + (await sym()) + Math.round(o.total - o.paidAmount).toLocaleString());
        await db.payment.create({ data: { restaurantId: RID, orderId: p.orderId, method: p.method, amount: money(p.amount), reference: p.reference || null, isRefund: p.isRefund, reason: p.reason || null, createdByName: user.name } });
        const updated = await syncPayment(p.orderId);
        await notify("PAYMENT", (p.isRefund ? "Refund" : "Payment") + " — " + o.number, `${await sym()}${Math.round(p.amount).toLocaleString()} via ${p.method}. Status: ${updated?.paymentStatus}.`);
        await log(user.name, p.isRefund ? "REFUND" : "PAYMENT", `${o.number} ${await sym()}${Math.round(p.amount)} ${p.method}${p.isRefund && p.reason ? " — reason: " + p.reason : ""}`);
        await autoCompleteDue();
        const after = await db.order.findUnique({ where: { id: p.orderId } });
        return NextResponse.json({ ok: true, paymentStatus: updated?.paymentStatus, paidAmount: updated?.paidAmount, orderStatus: after?.status });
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
          recipe: z.array(z.object({ inventoryItemId: z.string(), quantity: z.number().positive() })).default([]) }).parse(payload);
        const data = { restaurantId: RID, name: p.name, categoryId: p.categoryId, price: p.price, station: p.station, dietaryTags: p.dietaryTags, prepMinutes: p.prepMinutes, description: p.description || null, isAvailable: p.isAvailable };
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
        const p = z.object({ id: z.string().optional(), name: z.string().min(1), seats: z.number().int().min(1), zone: z.string().default("Main Hall") }).parse(payload);
        const t = p.id ? await db.diningTable.update({ where: { id: p.id }, data: { name: p.name, seats: p.seats, zone: p.zone } })
          : await db.diningTable.create({ data: { restaurantId: RID, name: p.name, seats: p.seats, zone: p.zone, posX: 10 + Math.random() * 75, posY: 10 + Math.random() * 75 } });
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
        const p = z.object({ id: z.string().optional(), name: z.string().min(1), phone: z.string().optional(), email: z.string().optional(), notes: z.string().optional() }).parse(payload);
        const c = p.id ? await db.customer.update({ where: { id: p.id }, data: { name: p.name, phone: p.phone || null, email: p.email || null, notes: p.notes || null } })
          : await db.customer.create({ data: { restaurantId: RID, name: p.name, phone: p.phone || null, email: p.email || null, notes: p.notes || null } });
        return NextResponse.json({ ok: true, id: c.id });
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
        // Privilege-escalation block: only Super Admin assigns Super
        // Admin/Admin (or an all-permissions role), edits such accounts,
        // or changes their own role. Others may only assign roles whose
        // permissions are a subset of their own.
        if (!user.isSuperAdmin) {
          const targetPerms = roleRow ? sanitizePermissions(roleRow.permissions) : null;
          const fullAccess = targetPerms && MODULE_KEYS.every(m => targetPerms.modules.includes(m)) && ACTION_KEYS.every(a => targetPerms.actions.includes(a));
          if (roleRow && (roleRow.key === "SUPER_ADMIN" || roleRow.key === "ADMIN" || fullAccess))
            return err("Only Super Admin can assign Super Admin or Admin roles.", 403);
          if (targetPerms && (!targetPerms.modules.every(m => user.permissions.modules.includes(m)) || !targetPerms.actions.every(a => user.permissions.actions.includes(a))))
            return err("You cannot assign a role with more access than your own.", 403);
          if (existing?.roleId) {
            const curRole = await db.role.findUnique({ where: { id: existing.roleId } });
            if (curRole && (curRole.key === "SUPER_ADMIN" || curRole.key === "ADMIN"))
              return err("Only Super Admin can edit Super Admin or Admin accounts.", 403);
          }
          if (existing?.userId && existing.userId === user.id && (p.roleId || null) !== (existing.roleId || null))
            return err("You cannot change your own role.", 403);
          if (p.email) {
            const acctByEmail = await db.user.findUnique({ where: { email: p.email.toLowerCase().trim() } });
            if (acctByEmail && acctByEmail.id !== existing?.userId) {
              const acctRole = acctByEmail.roleId ? await db.role.findUnique({ where: { id: acctByEmail.roleId } }) : null;
              if (acctRole && (acctRole.key === "SUPER_ADMIN" || acctRole.key === "ADMIN"))
                return err("Only Super Admin can edit Super Admin or Admin accounts.", 403);
            }
          }
        }
        const s = p.id ? await db.staff.update({ where: { id: p.id }, data: { name: p.name, role: roleName, roleId: p.roleId || null, phone: p.phone || null, status: p.status } })
          : await db.staff.create({ data: { restaurantId: RID, name: p.name, role: roleName, roleId: p.roleId || null, phone: p.phone || null, status: p.status } });
        // Optional login account linked to this staff member
        if (p.email) {
          const email = p.email.toLowerCase().trim();
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return err("Enter a valid login email.");
          let acct = existing?.userId ? await db.user.findUnique({ where: { id: existing.userId } }) : await db.user.findUnique({ where: { email } });
          if (acct && existing?.userId && acct.id !== existing.userId) return err("That email already belongs to another account.");
          if (!acct) {
            if (!p.password || p.password.length < 6) return err("Set a login password (at least 6 characters) for the new account.");
            acct = await db.user.create({ data: { restaurantId: RID, name: p.name, email, role: roleRow?.key || "CUSTOM", roleId: p.roleId || null, passwordHash: await bcrypt.hash(p.password, 10) } });
          } else {
            const data: any = { name: p.name, email, roleId: p.roleId || null, isActive: p.status === "ACTIVE" };
            if (p.password) { if (p.password.length < 6) return err("Password must be at least 6 characters."); data.passwordHash = await bcrypt.hash(p.password, 10); }
            acct = await db.user.update({ where: { id: acct.id }, data });
          }
          await db.staff.update({ where: { id: s.id }, data: { userId: acct.id, email } });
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
        if (!user.isSuperAdmin && st?.roleId) {
          const curRole = await db.role.findUnique({ where: { id: st.roleId } });
          if (curRole && (curRole.key === "SUPER_ADMIN" || curRole.key === "ADMIN"))
            return err("Only Super Admin can deactivate Super Admin or Admin accounts.", 403);
        }
        if (st?.userId && st.userId === user.id) return err("You cannot deactivate your own account.", 403);
        await db.staff.update({ where: { id: payload.id }, data: { status: "INACTIVE" } });
        if (st?.userId) await db.user.update({ where: { id: st.userId }, data: { isActive: false } }).catch(() => null);
        return NextResponse.json({ ok: true });
      }
      case "saveSettings": {
        if (!need("settings")) return err("Not allowed.", 403);
        const p = z.object({ restaurantName: z.string().min(1), currency: z.string().min(1), taxEnabled: z.boolean(), taxRate: z.number().min(0).max(100), serviceChargeRate: z.number().min(0).max(100), receiptFooter: z.string(), orderPrefix: z.string().min(1).max(6), stockPolicy: z.enum(["WARN", "BLOCK"]).default("WARN") }).parse(payload);
        const prevSetting = await db.setting.findUnique({ where: { restaurantId: RID } });
        await db.setting.update({ where: { restaurantId: RID }, data: p });
        const changes = prevSetting ? Object.entries(p).filter(([k, v]) => (prevSetting as any)[k] !== v).map(([k, v]) => `${k}=${v}`) : [];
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
      default: return err("Unknown action: " + action);
    }
  } catch (e) {
    if (e instanceof z.ZodError) return err("Validation failed: " + e.issues.map(i => i.message).join(", "));
    console.error(e);
    return err(e instanceof Error ? e.message : "Server error", 500);
  }
}
