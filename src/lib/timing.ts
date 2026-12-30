import { db, RID, withBatch } from "@/lib/db";

/* Per-order timing (queue-aware).
   Base prep = longest item prep time + 2 min for each extra unit
   (quantity beyond the first of any item), capped at +20 min extra.
   Queue delay: orders already CONFIRMED/PREPARING ahead are grouped by
   kitchen station; remaining work per station = sum over unfinished items
   (prep + 2/extra unit; PREPARING items count half, already partly done).
   Stations work in parallel, so only the busiest station relevant to the
   new order counts, discounted 50% (station handles ~2 items at once),
   capped at 45 min. READY/SERVED/COMPLETED orders add no delay.
   Ready estimate = base prep + queue delay.
   Complete estimate = ready estimate + 5 min serving/eating buffer.
   Auto-complete: time reached AND fully paid -> COMPLETED, table freed (AVAILABLE) if no other open order on it.
   Unpaid orders never auto-complete. */
export function estimateMinutes(lines: { prepMinutes?: number; quantity: number }[]) {
  const maxPrep = Math.max(5, ...lines.map(l => l.prepMinutes || 10));
  const extraUnits = lines.reduce((s, l) => s + Math.max(0, l.quantity - 1), 0);
  const ready = maxPrep + Math.min(20, extraUnits * 2);
  return { readyMinutes: ready, completeMinutes: ready + 5 };
}
export function estimateTimes(lines: { prepMinutes?: number; quantity: number }[], from = new Date(), queueDelayMinutes = 0) {
  const { readyMinutes: prepMinutes } = estimateMinutes(lines);
  const readyMinutes = prepMinutes + queueDelayMinutes;
  const completeMinutes = readyMinutes + 5;
  return {
    estimatedReadyAt: new Date(from.getTime() + readyMinutes * 60000).toISOString(),
    estimatedCompleteAt: new Date(from.getTime() + completeMinutes * 60000).toISOString(),
    estimatedMinutes: completeMinutes,
    prepMinutes,
    queueDelayMinutes,
  };
}

/* Minutes the new order waits behind orders already running, based on the
   busiest kitchen station its items need. excludeOrderId: when editing an
   order, its own items are not queue ahead of itself. */
export async function queueDelayFor(stations: string[], excludeOrderId?: string) {
  const relevant = new Set(stations.filter(Boolean));
  if (!relevant.size) return 0;
  const [orders, menu] = await Promise.all([
    db.order.findMany({ where: { restaurantId: RID, status: { in: ["CONFIRMED", "PREPARING"] } }, include: { items: true } }),
    db.menuItem.findMany({ where: { restaurantId: RID } }),
  ]);
  const prepById = Object.fromEntries(menu.map((m: any) => [m.id, m.prepMinutes || 10]));
  const workByStation: Record<string, number> = {};
  for (const o of orders as any[]) {
    if (excludeOrderId && o.id === excludeOrderId) continue;
    for (const i of o.items || []) {
      if (!relevant.has(i.station)) continue;
      if (["READY", "SERVED", "CANCELLED"].includes(i.status)) continue;
      const work = (prepById[i.menuItemId] || 10) + Math.min(20, Math.max(0, i.quantity - 1) * 2);
      const remaining = i.status === "PREPARING" ? work / 2 : work;
      workByStation[i.station] = (workByStation[i.station] || 0) + remaining;
    }
  }
  const busiest = Math.max(0, ...Object.values(workByStation));
  return Math.min(45, Math.ceil(busiest * 0.5));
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
    if (o.tableId) {
      const open = await db.order.count({ where: { tableId: o.tableId, status: { in: ["CONFIRMED", "PREPARING", "READY", "SERVED"] } } });
      if (open === 0) await db.diningTable.update({ where: { id: o.tableId }, data: { status: "AVAILABLE" } });
    }
    await db.notification.create({ data: { restaurantId: RID, type: "ORDER", title: "Order auto-completed " + o.number, body: "Estimated time reached and payment received — order completed automatically." } });
    await db.activityLog.create({ data: { restaurantId: RID, actorName: "System", action: "ORDER_AUTO_COMPLETED", detail: o.number } });
  }
}
