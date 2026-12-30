import { db, RID } from "@/lib/db";

// Short order numbers: RH-1001, RH-1002, ...
// Starts after existing order count so it never collides with old
// long-format numbers (RH-YYYYMMDD-0006), and always continues
// from the highest existing short number. Call inside the write
// transaction (withBatch) so concurrent placements stay unique.
export async function nextOrderNumber(prefix?: string | null): Promise<string> {
  const p = (prefix || "RH").toUpperCase();
  const orders = await db.order.findMany({ where: { restaurantId: RID } });
  let maxShort = 1000;
  for (const o of orders) {
    const m = String(o.number || "").match(/^[A-Za-z]{1,6}-(\d{4,})$/);
    if (m) maxShort = Math.max(maxShort, parseInt(m[1], 10));
  }
  const next = Math.max(1000 + orders.length + 1, maxShort + 1);
  return `${p}-${next}`;
}
