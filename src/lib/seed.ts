import bcrypt from "bcryptjs";
import { db, RID, withBatch } from "./db";

// Demo logins (local demo only): owner@restohub.local / owner123 etc.
export const DEMO_USERS = [
  { name: "Ahmad Raza (Owner)", email: "owner@restohub.local", password: "owner123", role: "OWNER" },
  { name: "Sara Manager", email: "manager@restohub.local", password: "manager123", role: "MANAGER" },
  { name: "Ali Cashier", email: "cashier@restohub.local", password: "cashier123", role: "CASHIER" },
  { name: "Usman Kitchen", email: "kitchen@restohub.local", password: "kitchen123", role: "KITCHEN" },
];

let seeded = false;
export async function ensureSeed() {
  if (seeded) return;
  const existing = await db.restaurant.findUnique({ where: { id: RID } });
  if (existing) { seeded = true; return; }
  await withBatch(seedAll);
  seeded = true;
}
async function seedAll() {
  await db.restaurant.create({ data: { id: RID, name: "RestoHub Demo Restaurant", currency: "PKR" } });
  await db.branch.create({ data: { restaurantId: RID, name: "Main Branch — Lahore", isMain: true } });
  await db.setting.create({ data: { restaurantId: RID } });
  for (const u of DEMO_USERS)
    await db.user.create({ data: { restaurantId: RID, name: u.name, email: u.email, role: u.role, passwordHash: await bcrypt.hash(u.password, 10) } });

  const staff = [["Ahmad Raza","OWNER","0300-0000001"],["Sara Khan","MANAGER","0300-0000002"],["Ali Ahmed","CASHIER","0300-0000003"],["Usman Tariq","KITCHEN","0300-0000004"],["Fatima Noor","WAITER","0300-0000005"],["Bilal Hussain","WAITER","0300-0000006"]];
  for (const [name, role, phone] of staff) await db.staff.create({ data: { restaurantId: RID, name, role, phone } });

  const inv: Record<string, string> = {};
  const invData: [string,string,number,number,number][] = [
    ["Chicken Breast","kg",25,5,650],["Beef Mince","kg",18,4,1200],["Burger Buns","pcs",120,24,60],
    ["Cheese Slices","pcs",90,20,45],["Potatoes","kg",40,10,120],["Cooking Oil","L",30,8,550],
    ["Pizza Dough","pcs",60,12,90],["Mozzarella","kg",15,3,1400],["Tomato Sauce","L",12,3,400],
    ["Rice Basmati","kg",50,10,320],["Soft Drink Cans","pcs",144,24,90],["Mint Leaves","kg",3,1,300],
    ["Milk","L",20,5,220],["Coffee Beans","kg",4,1,2600],["Chocolate","kg",6,1.5,1800],
  ];
  for (const [name, unit, stockQty, reorderLevel, costPerUnit] of invData) {
    const r = await db.inventoryItem.create({ data: { restaurantId: RID, name, unit, stockQty, reorderLevel, costPerUnit } });
    inv[name] = r.id;
  }

  const cats: Record<string, string> = {};
  for (const [i, name] of ["Burgers","Pizza","Desi & BBQ","Sides","Beverages","Desserts"].entries()) {
    const c = await db.category.create({ data: { restaurantId: RID, name, sortOrder: i } });
    cats[name] = c.id;
  }
  type Item = [string,string,number,string,string,number,[string,number][]];
  const items: Item[] = [
    ["Chicken Burger","Burgers",550,"Grill","Spicy",12,[["Chicken Breast",0.15],["Burger Buns",1],["Cheese Slices",1]]],
    ["Beef Smash Burger","Burgers",850,"Grill","",14,[["Beef Mince",0.18],["Burger Buns",1],["Cheese Slices",2]]],
    ["Zinger Burger","Burgers",650,"Grill","Spicy",13,[["Chicken Breast",0.18],["Burger Buns",1]]],
    ["Chicken Tikka Pizza (M)","Pizza",1450,"Pizza/Oven","Spicy",20,[["Pizza Dough",1],["Mozzarella",0.2],["Chicken Breast",0.12],["Tomato Sauce",0.08]]],
    ["Cheese Lovers Pizza (M)","Pizza",1250,"Pizza/Oven","Vegetarian",18,[["Pizza Dough",1],["Mozzarella",0.3],["Tomato Sauce",0.08]]],
    ["Chicken Biryani","Desi & BBQ",450,"Grill","Spicy, Gluten-Free",15,[["Rice Basmati",0.25],["Chicken Breast",0.15],["Cooking Oil",0.03]]],
    ["Chicken Karahi (Half)","Desi & BBQ",1650,"Grill","Spicy, Gluten-Free",25,[["Chicken Breast",0.5],["Cooking Oil",0.06]]],
    ["Seekh Kebab (4 pc)","Desi & BBQ",750,"Grill","Spicy",16,[["Beef Mince",0.3]]],
    ["Loaded Fries","Sides",500,"Grill","Vegetarian",10,[["Potatoes",0.3],["Cheese Slices",2],["Cooking Oil",0.05]]],
    ["Crispy Fries","Sides",300,"Grill","Vegetarian",8,[["Potatoes",0.25],["Cooking Oil",0.04]]],
    ["Mint Margarita","Beverages",250,"Beverage","Vegetarian, Gluten-Free",5,[["Mint Leaves",0.02]]],
    ["Cold Coffee","Beverages",400,"Beverage","Vegetarian",6,[["Milk",0.2],["Coffee Beans",0.02]]],
    ["Soft Drink","Beverages",120,"Beverage","",2,[["Soft Drink Cans",1]]],
    ["Chocolate Lava Cake","Desserts",450,"Dessert","Vegetarian",12,[["Chocolate",0.08],["Milk",0.05]]],
  ];
  const itemIds: Record<string,string> = {};
  for (const [name, cat, price, station, tags, prep, recipe] of items) {
    const m = await db.menuItem.create({ data: { restaurantId: RID, categoryId: cats[cat], name, price, station, dietaryTags: tags, prepMinutes: prep, description: "Demo item — " + name } });
    itemIds[name] = m.id;
    for (const [ing, qty] of recipe)
      await db.recipeIngredient.create({ data: { menuItemId: m.id, inventoryItemId: inv[ing], quantity: qty } });
  }

  const tables: [string,number,string,string,number,number][] = [
    ["T1",2,"Main Hall","AVAILABLE",8,12],["T2",4,"Main Hall","OCCUPIED",30,12],["T3",4,"Main Hall","AVAILABLE",52,12],
    ["T4",6,"Main Hall","RESERVED",74,12],["T5",4,"Window","OCCUPIED",8,45],["T6",2,"Window","AVAILABLE",30,45],
    ["T7",8,"Family","CLEANING",52,45],["T8",4,"Family","AVAILABLE",74,45],["T9",4,"Outdoor","AVAILABLE",18,78],
    ["T10",6,"Outdoor","AVAILABLE",45,78],["T11",2,"Outdoor","AVAILABLE",70,78],["T12",10,"Family","AVAILABLE",88,70],
  ];
  const tableIds: Record<string,string> = {};
  for (const [name, seats, zone, status, posX, posY] of tables) {
    const t = await db.diningTable.create({ data: { restaurantId: RID, name, seats, zone, status, posX, posY } });
    tableIds[name] = t.id;
  }

  const cust: Record<string,string> = {};
  for (const [name, phone] of [["Ahmed Khan","0321-5550101"],["Ayesha Malik","0333-5550102"],["Hamza Sheikh","0301-5550103"],["Maryam Aslam","0345-5550104"]]) {
    const c = await db.customer.create({ data: { restaurantId: RID, name, phone } });
    cust[name] = c.id;
  }

  // Demo orders today (labelled demo in UI)
  const today = new Date(); const stamp = today.toISOString().slice(0,10).replace(/-/g,"");
  let seq = 1;
  async function demoOrder(channel: string, table: string|null, customer: string|null, status: string, lines: [string,number][], paidRatio: number, method: string, hoursAgo: number) {
    const menu = await db.menuItem.findMany({ where: { restaurantId: RID } });
    const byName = Object.fromEntries(menu.map((m: any) => [m.name, m]));
    const subtotal = lines.reduce((s,[n,q]) => s + byName[n].price * q, 0);
    const paid = Math.round(subtotal * paidRatio);
    const created = new Date(Date.now() - hoursAgo * 3600_000);
    const o = await db.order.create({ data: {
      restaurantId: RID, number: `RH-${stamp}-${String(seq++).padStart(4,"0")}`, channel,
      tableId: table ? tableIds[table] : null, customerId: customer ? cust[customer] : null,
      status, subtotal, total: subtotal, paidAmount: paid,
      paymentStatus: paid >= subtotal ? "PAID" : paid > 0 ? "PARTIAL" : "UNPAID",
      createdByName: "Demo seed", createdAt: created,
      completedAt: status === "COMPLETED" ? created : null,
      items: { create: lines.map(([n,q]) => ({ menuItemId: byName[n].id, nameSnapshot: n, priceSnapshot: byName[n].price, quantity: q, station: byName[n].station,
        status: status === "COMPLETED" || status === "SERVED" ? "SERVED" : status === "READY" ? "READY" : status === "PREPARING" ? "PREPARING" : "QUEUED" })) },
    }});
    if (paid > 0) await db.payment.create({ data: { restaurantId: RID, orderId: o.id, method, amount: paid, createdByName: "Demo seed", createdAt: created } });
    return o;
  }
  await demoOrder("DINE_IN","T2","Ahmed Khan","PREPARING",[["Chicken Burger",2],["Crispy Fries",1],["Soft Drink",2]],0.5,"CASH",0.4);
  await demoOrder("DINE_IN","T5","Ayesha Malik","READY",[["Chicken Tikka Pizza (M)",1],["Mint Margarita",2]],0,"CASH",0.7);
  await demoOrder("TAKEAWAY",null,"Hamza Sheikh","CONFIRMED",[["Beef Smash Burger",1],["Loaded Fries",1]],1,"CARD",0.2);
  await demoOrder("DINE_IN",null,"Maryam Aslam","COMPLETED",[["Chicken Biryani",3],["Soft Drink",3]],1,"CASH",3);
  await demoOrder("TAKEAWAY",null,null,"COMPLETED",[["Zinger Burger",2],["Cold Coffee",1]],1,"CARD",5);
  await demoOrder("DINE_IN",null,"Ahmed Khan","COMPLETED",[["Chicken Karahi (Half)",1],["Seekh Kebab (4 pc)",1]],1,"BANK",26);
  await demoOrder("TAKEAWAY",null,"Ayesha Malik","COMPLETED",[["Cheese Lovers Pizza (M)",1],["Chocolate Lava Cake",2]],1,"CASH",50);

  await db.notification.createMany({ data: [
    { restaurantId: RID, type: "ORDER", title: "Demo data loaded", body: "Seed demo orders, menu, tables and staff are ready. This is demo data." },
    { restaurantId: RID, type: "STOCK", title: "Check low stock", body: "Inventory alerts appear here when stock reaches reorder level." },
  ]});
  await db.activityLog.create({ data: { restaurantId: RID, actorName: "System", action: "SEED", detail: "Demo data seeded" } });
}
