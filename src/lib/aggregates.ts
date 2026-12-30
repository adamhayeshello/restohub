/* eslint-disable @typescript-eslint/no-explicit-any */
// Server-side report/dashboard aggregates computed over ALL orders and
// payments, so reports stay correct even though the bootstrap order list
// is trimmed for speed. Mirrors the math the Reports/Dashboard pages used.
const dayKey = (d: Date) => d.toDateString();
function rangeAgg(orders: any[], payments: any[], days: number, range: string, expenses: any[] = [], waste: any[] = [], menuItems: any[] = []) {
  const since = new Date(); since.setHours(0, 0, 0, 0); since.setDate(since.getDate() - (days - 1));
  const inRange = orders.filter(o => o.status !== "CANCELLED" && new Date(o.createdAt) >= since);
  const sales = inRange.reduce((s, o) => s + o.total, 0);
  const collected = payments.filter(p => new Date(p.createdAt) >= since)
    .reduce((s, p) => s + (p.isRefund ? -p.amount : p.amount), 0);
  const prevSince = new Date(since); prevSince.setDate(prevSince.getDate() - days);
  const prevSales = orders.filter(o => o.status !== "CANCELLED" && new Date(o.createdAt) >= prevSince && new Date(o.createdAt) < since)
    .reduce((s, o) => s + o.total, 0);
  const daily = range === "Daily"
    ? Array.from({ length: 24 }, (_, h) => ({ label: `${h}:00`, sales: inRange.filter(o => new Date(o.createdAt).getHours() === h).reduce((s, o) => s + o.total, 0) }))
        .filter((x, i) => x.sales > 0 || i > 8)
    : Array.from({ length: days }, (_, i) => {
        const d = new Date(since); d.setDate(d.getDate() + i);
        return { label: d.toLocaleDateString("en-GB", { day: "numeric", month: "short" }),
          sales: inRange.filter(o => dayKey(new Date(o.createdAt)) === dayKey(d)).reduce((s, o) => s + o.total, 0) };
      });
  const unitCost = (menuItemId: string) => {
    const mi = menuItems.find(m => m.id === menuItemId);
    if (!mi) return 0;
    return (mi.recipe || []).reduce((sum: number, r: any) => sum + r.quantity * (r.inventoryItem?.costPerUnit || 0), 0);
  };
  const itemMap: Record<string, { name: string; qty: number; revenue: number; cost: number }> = {};
  for (const o of inRange) for (const it of o.items || []) {
    itemMap[it.nameSnapshot] ??= { name: it.nameSnapshot, qty: 0, revenue: 0, cost: 0 };
    itemMap[it.nameSnapshot].qty += it.quantity;
    itemMap[it.nameSnapshot].revenue += it.priceSnapshot * it.quantity;
    itemMap[it.nameSnapshot].cost += unitCost(it.menuItemId) * it.quantity;
  }
  // Approved expenses in period (by expense date) -> net profit.
  const expInRange = expenses.filter(e => e.status === "APPROVED" && new Date(e.date) >= since);
  const expensesTotal = expInRange.reduce((sum, e) => sum + e.amount, 0);
  const expCatMap: Record<string, number> = {};
  for (const e of expInRange) expCatMap[e.category] = (expCatMap[e.category] || 0) + e.amount;
  const wasteCost = waste.filter(w => new Date(w.date || w.createdAt) >= since)
    .reduce((sum, w) => sum + (w.cost || 0), 0);
  const payMap: Record<string, number> = {};
  for (const p of payments.filter(x => new Date(x.createdAt) >= since && !x.isRefund))
    payMap[p.method] = (payMap[p.method] || 0) + p.amount;
  return {
    sales, collected, orderCount: inRange.length,
    avgOrderValue: inRange.length ? Math.round(sales / inRange.length) : 0,
    prevSales, salesChange: prevSales > 0 ? Math.round((sales - prevSales) / prevSales * 100) : null,
    daily,
    channels: ["DINE_IN", "TAKEAWAY", "DELIVERY"].map(c => ({
      name: c === "DINE_IN" ? "Dine-in" : c === "TAKEAWAY" ? "Takeaway" : "Delivery",
      value: inRange.filter(o => o.channel === c).reduce((s, o) => s + o.total, 0),
      count: inRange.filter(o => o.channel === c).length,
    })),
    payMix: Object.entries(payMap).map(([name, value]) => ({ name, value })),
    expenses: expensesTotal,
    netProfit: sales - expensesTotal,
    expenseByCategory: Object.entries(expCatMap).map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value),
    wasteCost,
    topItems: Object.values(itemMap).sort((a, b) => b.revenue - a.revenue).slice(0, 8)
      .map(t => ({ ...t, profit: t.revenue - t.cost, marginPct: t.revenue > 0 ? Math.round((t.revenue - t.cost) / t.revenue * 100) : 0 })),
  };
}
export function buildAggregates(orders: any[], payments: any[], menuItems: any[], expenses: any[] = [], waste: any[] = []) {
  const today = dayKey(new Date());
  const todayOrders = orders.filter(o => dayKey(new Date(o.createdAt)) === today && o.status !== "CANCELLED");
  const chartToday = Array.from({ length: 12 }, (_, i) => ({ label: `${10 + i}:00`, sales: 0 }));
  for (const o of todayOrders) { const h = new Date(o.createdAt).getHours() - 10; if (h >= 0 && h < 12) chartToday[h].sales += o.total; }
  const chartWeek = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(); d.setDate(d.getDate() - (6 - i));
    return { label: d.toLocaleDateString("en-GB", { weekday: "short" }),
      sales: orders.filter(o => dayKey(new Date(o.createdAt)) === dayKey(d) && o.status !== "CANCELLED").reduce((s, o) => s + o.total, 0) };
  });
  const catMap: Record<string, number> = {};
  const popMap: Record<string, { name: string; qty: number; revenue: number }> = {};
  for (const o of orders.filter(x => x.status !== "CANCELLED")) for (const it of o.items || []) {
    const mi = menuItems.find(m => m.id === it.menuItemId);
    const cat = mi?.category?.name || "Other";
    catMap[cat] = (catMap[cat] || 0) + it.priceSnapshot * it.quantity;
    popMap[it.nameSnapshot] ??= { name: it.nameSnapshot, qty: 0, revenue: 0 };
    popMap[it.nameSnapshot].qty += it.quantity;
    popMap[it.nameSnapshot].revenue += it.priceSnapshot * it.quantity;
  }
  const customerStats: Record<string, { count: number; spent: number }> = {};
  for (const o of orders) {
    if (!o.customerId || o.status === "CANCELLED") continue;
    customerStats[o.customerId] ??= { count: 0, spent: 0 };
    customerStats[o.customerId].count++;
    customerStats[o.customerId].spent += o.total;
  }
  return {
    totalOrders: orders.length,
    ranges: {
      Daily: rangeAgg(orders, payments, 1, "Daily", expenses, waste, menuItems),
      Weekly: rangeAgg(orders, payments, 7, "Weekly", expenses, waste, menuItems),
      Monthly: rangeAgg(orders, payments, 30, "Monthly", expenses, waste, menuItems),
    },
    dashboard: {
      salesToday: todayOrders.reduce((s, o) => s + o.total, 0),
      ordersToday: todayOrders.length,
      activeCount: orders.filter(o => ["CONFIRMED", "PREPARING", "READY", "SERVED"].includes(o.status)).length,
      chartToday, chartWeek,
      categorySales: Object.entries(catMap).map(([name, value]) => ({ name, value })),
      popular: Object.values(popMap).sort((a, b) => b.qty - a.qty).slice(0, 5),
      collectedToday: payments.filter(p => dayKey(new Date(p.createdAt)) === today)
        .reduce((s, p) => s + (p.isRefund ? -p.amount : p.amount), 0),
      outstanding: orders.filter(o => o.status !== "CANCELLED")
        .reduce((s, o) => s + Math.max(0, o.total - (o.paidAmount || 0)), 0),
      unpaidCount: orders.filter(o => o.status !== "CANCELLED" && o.paymentStatus !== "PAID").length,
    },
    customerStats,
  };
}
