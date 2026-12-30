import { db, RID, withBatch } from "@/lib/db";

/* Per-order timing.
   Ready estimate = longest item prep time + 2 min for each extra unit
   (quantity beyond the first of any item), capped at +20 min extra.
   Complete estimate = ready estimate + 5 min serving/eating buffer.
   Auto-complete: time reached AND fully paid -> COMPLETED, table CLEANING.
   Unpaid orders never auto-complete. */
export function estimateMinutes(lines: { prepMinutes?: number; quantity: number }[]) {
  const maxPrep = Math.max(5, ...lines.map(l => l.prepMinutes || 10));
  const extraUnits = lines.reduce((s, l) => s + Math.max(0, l.quantity - 1), 0);
  const ready = maxPrep + Math.min(20, extraUnits * 2);
  return { readyMinutes: ready, completeMinutes: ready + 5 };
}
export function estimateTimes(lines: { prepMinutes?: number; quantity: number }[], from = new Date()) {
  const { readyMinutes, completeMinutes } = estimateMinutes(lines);
  return {
    estimatedReadyAt: new Date(from.getTime() + readyMinutes * 60000).toISOString(),
    estimatedCompleteAt: new Date(from.getTime() + completeMinutes * 60000).toISOString(),
    estimatedMinutes: completeMinutes,
  };
}

const ACTIVE = ["CONFIRMED", "PREPARING", "READY", "SERVED"];

/* Lazy serverless-safe auto-complete, called on API reads/writes.
   Read-mostly: a cheap cached pre-check runs first; only when an order
   actually needs a transition (due+paid, or missing estimate backfill)
   do we enter the serialized write transaction. Previously EVERY
   bootstrap/public poll queued a fresh-read transaction, which under
   polling from several tabs could hang the dashboard skeleton. */
export async function autoCompleteDue() {
  const now = Date.now();
  const orders = await db.order.findMany({ where: { restaurantId: RID } });
  const needsWork = (orders as any[]).some(o =>
    ACTIVE.includes(o.status) &&
    (!o.estimatedCompleteAt ||
      (o.paymentStatus === "PAID" && new Date(o.estimatedCompleteAt).getTime() <= now)));
  if (!needsWork) return;
  return withBatch(autoCompleteDueInner);
}
async function autoCompleteDueInner() {
  const now = Date.now();
  const orders = await db.order.findMany({ where: { restaurantId: RID }, include: { items: true } });
  for (const o of orders as any[]) {
    if (!ACTIVE.includes(o.status)) continue;
    let completeAt = o.estimatedCompleteAt ? new Date(o.estimatedCompleteAt).getTime() : 0;
    if (!completeAt) {
      // Backfill estimate for orders placed before timing existed
      const menu = await db.menuItem.findMany({ where: { restaurantId: RID } });
      const byId = Object.fromEntries(menu.map((m: any) => [m.id, m]));
      const est = estimateTimes(o.items.map((i: any) => ({ prepMinutes: byId[i.menuItemId]?.prepMinutes, quantity: i.quantity })), new Date(o.createdAt));
      await db.order.update({ where: { id: o.id }, data: est });
      completeAt = new Date(est.estimatedCompleteAt).getTime();
    }
    if (now < completeAt) continue;
    if (o.paymentStatus !== "PAID") continue; // awaiting payment — never auto-complete
    await db.orderItem.updateMany({ where: { orderId: o.id, status: { not: "CANCELLED" } }, data: { status: "SERVED" } });
    await db.order.update({ where: { id: o.id }, data: { status: "COMPLETED", completedAt: new Date().toISOString() } });
    if (o.tableId) await db.diningTable.update({ where: { id: o.tableId }, data: { status: "CLEANING" } });
    await db.notification.create({ data: { restaurantId: RID, type: "ORDER", title: "Order auto-completed " + o.number, body: "Estimated time reached and payment received — order completed automatically." } });
    await db.activityLog.create({ data: { restaurantId: RID, actorName: "System", action: "ORDER_AUTO_COMPLETED", detail: o.number } });
  }
}
