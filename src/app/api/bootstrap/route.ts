import { NextResponse } from "next/server";
import { db, RID } from "@/lib/db";
import { ensureSeed } from "@/lib/seed";
import { currentUser } from "@/lib/auth";
import { autoCompleteDue } from "@/lib/timing";
export async function GET() {
  await ensureSeed();
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  await autoCompleteDue();
  const [setting, categories, menuItems, tables, customers, inventory, staff, orders, payments, notifications, activity] = await Promise.all([
    db.setting.findUnique({ where: { restaurantId: RID } }),
    db.category.findMany({ where: { restaurantId: RID, isActive: true }, orderBy: { sortOrder: "asc" } }),
    db.menuItem.findMany({ where: { restaurantId: RID, isActive: true }, include: { category: true, recipe: { include: { inventoryItem: true } } }, orderBy: { name: "asc" } }),
    db.diningTable.findMany({ where: { restaurantId: RID }, orderBy: { name: "asc" } }),
    db.customer.findMany({ where: { restaurantId: RID }, orderBy: { name: "asc" } }),
    db.inventoryItem.findMany({ where: { restaurantId: RID, isActive: true }, orderBy: { name: "asc" } }),
    db.staff.findMany({ where: { restaurantId: RID }, orderBy: { name: "asc" } }),
    db.order.findMany({ where: { restaurantId: RID }, include: { items: true, payments: true, table: true, customer: true }, orderBy: { createdAt: "desc" }, take: 300 }),
    db.payment.findMany({ where: { restaurantId: RID }, include: { order: { select: { number: true } } }, orderBy: { createdAt: "desc" }, take: 300 }),
    db.notification.findMany({ where: { restaurantId: RID }, orderBy: { createdAt: "desc" }, take: 100 }),
    db.activityLog.findMany({ where: { restaurantId: RID }, orderBy: { createdAt: "desc" }, take: 30 }),
  ]);
  return NextResponse.json({ user, setting, categories, menuItems, tables, customers, inventory, staff, orders, payments, notifications, activity });
}
