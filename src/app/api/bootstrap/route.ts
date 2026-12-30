import { NextResponse } from "next/server";
import { db, RID } from "@/lib/db";
import { ensureSeed } from "@/lib/seed";
import { currentUser, hasModule } from "@/lib/auth";
import { autoCompleteDue } from "@/lib/timing";
export async function GET() { try { return await handleGet(); } catch (e) { console.error("bootstrap failed", e); return NextResponse.json({ error: "Failed to load data — please retry." }, { status: 500 }); } }
async function handleGet() {
  await ensureSeed();
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  await autoCompleteDue();
  const [setting, heldOrders, roles, users, categories, menuItems, tables, customers, inventory, staff, orders, payments, notifications, activity] = await Promise.all([
    db.setting.findUnique({ where: { restaurantId: RID } }),
    db.heldOrder.findMany({ where: { restaurantId: RID }, orderBy: { createdAt: "desc" } }),
    db.role.findMany({ where: { restaurantId: RID }, orderBy: { createdAt: "asc" } }),
    db.user.findMany({ where: { restaurantId: RID }, orderBy: { name: "asc" } }),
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
  const safeUsers = hasModule(user, "staff") ? users.map((u: any) => ({ id: u.id, name: u.name, email: u.email, roleId: u.roleId || null, isActive: u.isActive })) : [];
  return NextResponse.json({ user, setting, heldOrders, roles, users: safeUsers, categories, menuItems, tables, customers, inventory, staff, orders, payments, notifications, activity });
}
