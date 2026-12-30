"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */

import { useApp, inBranch, menuInBranch } from "@/lib/client";
import { Page, card, Pills, input, label, btnPrimary, btnGhost, Confirm, Empty } from "@/components/ui";
import { fmtPKR, moneySymbol } from "@/lib/utils";
import { useMemo, useState } from "react";
import { create } from "zustand";
import { motion, AnimatePresence } from "framer-motion";
import { Plus, Minus, Trash2, Search, ShoppingCart, PauseCircle, PlayCircle, Split, UserPlus, Printer, ArrowRightLeft } from "lucide-react";
import { ReceiptModal } from "@/components/orderbits";
import { PAYMENT_METHODS, deliveryChargeFor, promoDiscount } from "@/lib/features";
import { useRouter } from "next/navigation";

type Line = { menuItemId: string; name: string; price: number; quantity: number; note: string };
const useCart = create<{ lines: Line[]; add: (l: Omit<Line, "quantity" | "note">) => void; setQty: (id: string, q: number) => void; setNote: (id: string, n: string) => void; clear: () => void; setLines: (l: Line[]) => void }>(set => ({
  lines: [],
  add: l => set(s => { const ex = s.lines.find(x => x.menuItemId === l.menuItemId); return { lines: ex ? s.lines.map(x => x.menuItemId === l.menuItemId ? { ...x, quantity: x.quantity + 1 } : x) : [...s.lines, { ...l, quantity: 1, note: "" }] }; }),
  setQty: (id, q) => set(s => ({ lines: q <= 0 ? s.lines.filter(x => x.menuItemId !== id) : s.lines.map(x => x.menuItemId === id ? { ...x, quantity: q } : x) })),
  setNote: (id, n) => set(s => ({ lines: s.lines.map(x => x.menuItemId === id ? { ...x, note: n } : x) })),
  clear: () => set({ lines: [] }),
  setLines: lines => set({ lines }),
}));

function POS() {
  const { data, act, toast, branchId } = useApp();
  const router = useRouter();
  const cart = useCart();
  const [channel, setChannel] = useState("DINE_IN");
  const [tableId, setTableId] = useState("");
  const [customerId, setCustomerId] = useState("");
  const [cat, setCat] = useState("All");
  const [q, setQ] = useState("");
  const [discountType, setDiscountType] = useState("");
  const [discountValue, setDiscountValue] = useState(0);
  const [confirmClear, setConfirmClear] = useState(false);
  const [busy, setBusy] = useState(false);
  const [orderNote, setOrderNote] = useState("");
  const [serviceOn, setServiceOn] = useState(true);
  const [custQ, setCustQ] = useState("");
  const [newCust, setNewCust] = useState({ name: "", phone: "" });
  const [showQuickAdd, setShowQuickAdd] = useState(false);
  const [splitOrderId, setSplitOrderId] = useState("");
  const [splitPersons, setSplitPersons] = useState(2);
  const [splitMethod, setSplitMethod] = useState("CASH");
  const [transferOrderId, setTransferOrderId] = useState("");
  const [transferTableId, setTransferTableId] = useState("");
  const [receiptOrder, setReceiptOrder] = useState<any>(null);
  const [address, setAddress] = useState("");
  const [promoCode, setPromoCode] = useState("");
  const [redeemPoints, setRedeemPoints] = useState(0);
  const [paymentMethod, setPaymentMethod] = useState("CASH");
  const mainId = (data?.branches || []).find((b: any) => b.isMain)?.id;
  const branchTables = (data?.tables || []).filter((t: any) => inBranch(t, branchId, mainId));
  const openOrders = (data?.orders || []).filter((o: any) => ["CONFIRMED", "PREPARING", "READY", "SERVED"].includes(o.status));
  const splitOrder = openOrders.find((o: any) => o.id === splitOrderId) || openOrders[0];
  const splitBalance = splitOrder ? Math.max(0, splitOrder.total - splitOrder.paidAmount) : 0;
  const splitShare = splitPersons > 0 ? Math.ceil(splitBalance / splitPersons) : 0;
  const lastOrder = (data?.orders || [])[0];
  const items = (data?.menuItems || []).filter((m: any) => menuInBranch(m, branchId) && (cat === "All" || m.category?.name === cat) && m.name.toLowerCase().includes(q.toLowerCase()));
  const subtotal = cart.lines.reduce((s, l) => s + l.price * l.quantity, 0);
  const manualDiscount = discountType === "PERCENT" ? Math.min(subtotal, subtotal * Math.min(100, discountValue) / 100) : discountType === "FIXED" ? Math.min(subtotal, discountValue) : 0;
  const promo = promoCode.trim() ? (data?.promos || []).find((x: any) => x.code === promoCode.trim().toUpperCase()) : null;
  const promoResult = promo ? promoDiscount(promo, subtotal) : null;
  const promoAmt = promoResult && "amount" in promoResult ? promoResult.amount : 0;
  const selectedCustomer = (data?.customers || []).find((c: any) => c.id === customerId);
  const pointValue = data?.setting?.loyaltyPointValue ?? 1;
  const loyaltyAmt = Math.min(Math.max(0, subtotal - manualDiscount - promoAmt), Math.max(0, redeemPoints) * pointValue);
  const discount = Math.min(subtotal, manualDiscount + promoAmt + loyaltyAmt);
  const taxRate = data?.setting?.taxEnabled ? data.setting.taxRate : 0;
  const tax = (subtotal - discount) * taxRate / 100;
  const service = serviceOn ? (subtotal - discount) * (data?.setting?.serviceChargeRate || 0) / 100 : 0;
  const deliveryCharge = channel === "DELIVERY" ? deliveryChargeFor(data?.setting, subtotal - discount) : 0;
  const total = subtotal - discount + tax + service + deliveryCharge;
  // Recipe stock pre-check: warn before placing if stock is short.
  const stockWarnings = (() => {
    const need = new Map<string, { name: string; unit: string; required: number; available: number }>();
    for (const l of cart.lines) {
      const mi = (data?.menuItems || []).find((m: any) => m.id === l.menuItemId);
      for (const r of mi?.recipe || []) {
        const inv = (data?.inventory || []).find((i: any) => i.id === r.inventoryItemId);
        if (!inv) continue;
        const cur = need.get(inv.id) || { name: inv.name, unit: inv.unit, required: 0, available: inv.stockQty };
        cur.required = Math.round((cur.required + r.quantity * l.quantity) * 100) / 100;
        need.set(inv.id, cur);
      }
    }
    return [...need.values()].filter(x => x.required > x.available);
  })();
  const place = async () => {
    if (channel === "DINE_IN" && !tableId) { toast("Select a table first", false); return; }
    if (channel === "DELIVERY" && !address.trim()) { toast("Enter the delivery address", false); return; }
    if (promoCode.trim() && promoResult && "error" in promoResult) { toast(promoResult.error, false); return; }
    if (promoCode.trim() && !promo) { toast("Promo code not found", false); return; }
    setBusy(true);
    try {
      const r = await act("createOrder", { channel, tableId: tableId || null, customerId: customerId || null, note: orderNote || undefined,
        address: channel === "DELIVERY" ? address.trim() : undefined,
        branchId: branchId === "ALL" ? null : branchId,
        promoCode: promoCode.trim() || undefined, redeemPoints: Math.max(0, redeemPoints), paymentMethod,
        serviceChargeEnabled: serviceOn, discountType: discountType || null, discountValue, items: cart.lines.map(l => ({ menuItemId: l.menuItemId, quantity: l.quantity, note: l.note || undefined })) });
      toast("Order " + r.number + " placed — sent to kitchen");
      if (r.stockWarnings?.length) toast("Stock warning: " + r.stockWarnings.map((w: any) => `${w.name} needed ${w.required} ${w.unit}, had ${w.available}`).join("; "), false);
      cart.clear(); setDiscountType(""); setDiscountValue(0); setOrderNote(""); setPromoCode(""); setRedeemPoints(0); setAddress("");
      /* stay on POS for split bill / receipt */
    } catch { /* toast */ } finally { setBusy(false); }
  };
  return (
    <Page title="Point of Sale" sub="Dine-in, takeaway and delivery · live menu and prices">
      <div className="grid gap-4 xl:grid-cols-[1fr_380px]">
        <div>
          <div className="mb-3 flex flex-wrap gap-2">
            <Pills options={["Dine-in", "Takeaway", "Delivery"]} value={channel === "DINE_IN" ? "Dine-in" : channel === "DELIVERY" ? "Delivery" : "Takeaway"} onChange={v => setChannel(v === "Dine-in" ? "DINE_IN" : v === "Delivery" ? "DELIVERY" : "TAKEAWAY")} />
            <div className="relative min-w-[200px] flex-1 max-w-xs">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 opacity-50" />
              <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search menu…" className={`${input} pl-9`} />
            </div>
          </div>
          <Pills options={["All", ...(data?.categories || []).map((c: any) => c.name)]} value={cat} onChange={setCat} />
          {items.length === 0 ? <div className="mt-4"><Empty title="No menu items" body="Try another category or add items in Menu." /></div> : (
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {items.map((m: any, i: number) => (
                <motion.button key={m.id} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i * 0.03, 0.3) }}
                  disabled={!m.isAvailable} onClick={() => cart.add({ menuItemId: m.id, name: m.name, price: m.price })}
                  className={`${card} overflow-hidden text-left transition hover:-translate-y-0.5 hover:shadow-md active:scale-[.98] disabled:opacity-45`}>
                  {m.imageUrl && /* eslint-disable-next-line @next/next/no-img-element */ <img src={m.imageUrl} alt="" className="h-28 w-full object-cover" loading="lazy" />}
                  <div className="p-4">
                  <div className="flex items-start justify-between gap-2"><p className="font-bold leading-snug">{m.name}</p><span className="rounded-full bg-amber-100 dark:bg-amber-500/20 px-2 py-0.5 text-[11px] font-bold text-amber-800 dark:text-amber-200">{m.station}</span></div>
                  <p className="mt-1 line-clamp-2 text-xs opacity-60">{m.description || m.category?.name}</p>
                  {m.dietaryTags && <p className="mt-2 flex flex-wrap gap-1">{m.dietaryTags.split(",").map((t: string) => <span key={t} className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">{t.trim()}</span>)}</p>}
                  <div className="mt-3 flex items-center justify-between"><b className="text-amber-700 dark:text-amber-300">{fmtPKR(m.price)}</b>
                    <span className="text-xs font-semibold">{m.isAvailable ? <span className="inline-flex items-center gap-1"><Plus size={14} /> Add</span> : "Unavailable"}</span></div>
                  </div>
                </motion.button>
              ))}
            </div>
          )}
        </div>
        <div className={`${card} h-fit p-5 xl:sticky xl:top-24`}>
          <h2 className="mb-3 flex items-center gap-2 font-bold"><ShoppingCart size={18} /> Current Order</h2>
          {channel === "DINE_IN" ? (
            <div className="mb-3"><label className={label}>Table *</label>
              <select value={tableId} onChange={e => setTableId(e.target.value)} className={input}>
                <option value="">Select table…</option>
                {branchTables.map((t: any) => <option key={t.id} value={t.id}>{t.name} · {t.seats} seats · {t.status === "OCCUPIED" ? "BUSY" : t.status}</option>)}
              </select></div>
          ) : (
            <div className="mb-3"><label className={label}>Customer (optional)</label>
              <select value={customerId} onChange={e => setCustomerId(e.target.value)} className={input}>
                <option value="">Walk-in customer</option>
                {(data?.customers || []).filter((c: any) => !custQ || c.name.toLowerCase().includes(custQ.toLowerCase()) || (c.phone || "").includes(custQ)).map((c: any) => <option key={c.id} value={c.id}>{c.name} {c.phone ? "· " + c.phone : ""}</option>)}
              </select></div>
          )}
          {channel === "DELIVERY" && (
            <div className="mb-3 space-y-2">
              <div><label className={label}>Delivery Address *</label>
                <input value={address} onChange={e => setAddress(e.target.value)} placeholder="House, street, area, city" className={input} /></div>
              <div><label className={label}>Customer (for loyalty / rider call)</label>
                <select value={customerId} onChange={e => setCustomerId(e.target.value)} className={input}>
                  <option value="">Walk-in customer</option>
                  {(data?.customers || []).filter((c: any) => !custQ || c.name.toLowerCase().includes(custQ.toLowerCase()) || (c.phone || "").includes(custQ)).map((c: any) => <option key={c.id} value={c.id}>{c.name} {c.phone ? "· " + c.phone : ""} · {c.loyaltyPoints || 0} pts</option>)}
                </select></div>
            </div>
          )}
          {channel === "DINE_IN" && (
            <div className="mb-3"><label className={label}>Customer (optional)</label>
              <select value={customerId} onChange={e => setCustomerId(e.target.value)} className={input}>
                <option value="">Walk-in guest</option>
                {(data?.customers || []).filter((c: any) => !custQ || c.name.toLowerCase().includes(custQ.toLowerCase()) || (c.phone || "").includes(custQ)).map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select></div>
          )}
          {cart.lines.length === 0 ? <p className="py-8 text-center text-sm opacity-60">Cart is empty — tap a menu item to add it.</p> : (
            <div className="space-y-3">
              <AnimatePresence>{cart.lines.map(l => (
                <motion.div key={l.menuItemId} layout initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} className="rounded-2xl bg-amber-50 dark:bg-white/5 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-semibold">{l.name}</p><b className="text-sm">{fmtPKR(l.price * l.quantity)}</b>
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    <button className="rounded-full bg-white dark:bg-white/10 p-1.5" onClick={() => cart.setQty(l.menuItemId, l.quantity - 1)} aria-label="Decrease"><Minus size={14} /></button>
                    <b className="w-6 text-center text-sm">{l.quantity}</b>
                    <button className="rounded-full bg-white dark:bg-white/10 p-1.5" onClick={() => cart.setQty(l.menuItemId, l.quantity + 1)} aria-label="Increase"><Plus size={14} /></button>
                    <input value={l.note} onChange={e => cart.setNote(l.menuItemId, e.target.value)} placeholder="Note / modifier…" className="min-w-0 flex-1 rounded-lg border border-amber-900/10 dark:border-white/10 bg-white dark:bg-white/10 px-2 py-1.5 text-xs outline-none" />
                    <button className="p-1.5 text-red-600" onClick={() => cart.setQty(l.menuItemId, 0)} aria-label="Remove"><Trash2 size={15} /></button>
                  </div>
                </motion.div>
              ))}</AnimatePresence>
            </div>
          )}
          <div className="mt-4 space-y-2 rounded-2xl border border-amber-900/10 dark:border-white/10 p-3">
            <p className="text-xs font-extrabold uppercase tracking-wide opacity-60">Advanced options</p>
            <input value={custQ} onChange={e => setCustQ(e.target.value)} placeholder="Search customer by name / phone…" className={input} />
            <button className={`${btnGhost} w-full`} onClick={() => setShowQuickAdd(v => !v)}><UserPlus size={15} className="mr-1 inline" /> Quick add customer</button>
            {showQuickAdd && <div className="space-y-2">
              <input value={newCust.name} onChange={e => setNewCust({ ...newCust, name: e.target.value })} placeholder="Customer name *" className={input} />
              <input value={newCust.phone} onChange={e => setNewCust({ ...newCust, phone: e.target.value })} placeholder="Phone" className={input} />
              <button className={`${btnPrimary} w-full`} onClick={async () => { try { const r = await act("quickAddCustomer", newCust); setCustomerId(r.id); setNewCust({ name: "", phone: "" }); setShowQuickAdd(false); toast("Customer added & selected"); } catch {} }}>Add &amp; select customer</button>
            </div>}
            <input value={orderNote} onChange={e => setOrderNote(e.target.value)} placeholder="Order note (e.g. less spicy, birthday)…" className={input} />
            <label className="flex items-center justify-between text-sm font-semibold">Service charge
              <input type="checkbox" checked={serviceOn} onChange={e => setServiceOn(e.target.checked)} className="h-5 w-5 accent-amber-600" /></label>
            <div className="grid grid-cols-2 gap-2">
              <div><label className={label}>Promo Code</label>
                <input value={promoCode} onChange={e => setPromoCode(e.target.value.toUpperCase())} placeholder="e.g. WELCOME10" className={input} /></div>
              <div><label className={label}>Payment Method</label>
                <select value={paymentMethod} onChange={e => setPaymentMethod(e.target.value)} className={input}>
                  {PAYMENT_METHODS.map(m => <option key={m.key} value={m.key}>{m.label}</option>)}
                </select></div>
            </div>
            {promoCode.trim() && (promo
              ? promoResult && "error" in promoResult
                ? <p className="text-xs font-semibold text-red-600">{promoResult.error}</p>
                : <p className="text-xs font-semibold text-emerald-600">Promo applied: −{fmtPKR(promoAmt)}</p>
              : <p className="text-xs font-semibold text-red-600">Promo code not found</p>)}
            {selectedCustomer && (
              <div>
                <label className={label}>Redeem Loyalty Points ({selectedCustomer.loyaltyPoints || 0} available · 1 pt = {fmtPKR(pointValue)})</label>
                <div className="flex gap-2">
                  <input type="number" min={0} max={selectedCustomer.loyaltyPoints || 0} value={redeemPoints}
                    onChange={e => setRedeemPoints(Math.max(0, Math.min(selectedCustomer.loyaltyPoints || 0, Number(e.target.value))))} className={input} />
                  <button className={btnGhost} onClick={() => setRedeemPoints(selectedCustomer.loyaltyPoints || 0)}>Use all</button>
                </div>
                {loyaltyAmt > 0 && <p className="mt-1 text-xs font-semibold text-emerald-600">Loyalty discount: −{fmtPKR(loyaltyAmt)}</p>}
              </div>
            )}
            <button disabled={cart.lines.length === 0} className={`${btnGhost} w-full disabled:opacity-45`} onClick={async () => { try { await act("holdOrder", { label: (channel === "DINE_IN" ? "Table " + ((data?.tables || []).find((t: any) => t.id === tableId)?.name || "?") : "Takeaway") + " · " + cart.lines.reduce((n, l) => n + l.quantity, 0) + " items · " + fmtPKR(total), cart: { lines: cart.lines, channel, tableId, customerId, orderNote, discountType, discountValue, serviceOn } }); cart.clear(); setOrderNote(""); toast("Order held — resume anytime below"); } catch {} }}>
              <PauseCircle size={15} className="mr-1 inline" /> Hold this order</button>
            {(data?.heldOrders || []).length > 0 && <div className="space-y-1.5">
              <p className="text-xs font-bold opacity-60">Held orders</p>
              {(data.heldOrders).map((h: any) => <div key={h.id} className="flex items-center gap-2 rounded-xl bg-amber-50 dark:bg-white/5 px-3 py-2 text-sm">
                <span className="min-w-0 flex-1 truncate font-semibold">{h.label}</span>
                <button className="font-bold text-amber-700" onClick={async () => { cart.setLines(h.cart.lines || []); setChannel(h.cart.channel || "DINE_IN"); setTableId(h.cart.tableId || ""); setCustomerId(h.cart.customerId || ""); setOrderNote(h.cart.orderNote || ""); setDiscountType(h.cart.discountType || ""); setDiscountValue(h.cart.discountValue || 0); setServiceOn(h.cart.serviceOn !== false); await act("deleteHeldOrder", { id: h.id }).catch(() => {}); toast("Held order resumed"); }}><PlayCircle size={15} className="mr-1 inline" />Resume</button>
                <button className="text-red-600" aria-label="Delete held" onClick={() => act("deleteHeldOrder", { id: h.id }).catch(() => {})}><Trash2 size={15} /></button>
              </div>)}
            </div>}
          </div>
          <div className="mt-4 grid grid-cols-2 gap-2">
            <div><label className={label}>Discount</label>
              <select value={discountType} onChange={e => setDiscountType(e.target.value)} className={input}>
                <option value="">None</option><option value="PERCENT">Percent %</option><option value="FIXED">Fixed {moneySymbol().trim()}</option>
              </select></div>
            <div><label className={label}>Value</label><input type="number" min={0} value={discountValue} onChange={e => setDiscountValue(Number(e.target.value))} className={input} disabled={!discountType} /></div>
          </div>
          <div className="mt-4 space-y-1 border-t border-dashed border-amber-900/15 pt-3 text-sm">
            <div className="flex justify-between"><span>Subtotal</span><span>{fmtPKR(subtotal)}</span></div>
            {discount > 0 && <div className="flex justify-between text-emerald-700"><span>Discount{promoAmt > 0 ? ` · promo −${fmtPKR(promoAmt)}` : ""}{loyaltyAmt > 0 ? ` · loyalty −${fmtPKR(loyaltyAmt)}` : ""}</span><span>−{fmtPKR(discount)}</span></div>}
            {tax > 0 && <div className="flex justify-between"><span>Tax ({taxRate}%)</span><span>{fmtPKR(tax)}</span></div>}
            {service > 0 && <div className="flex justify-between"><span>Service charge</span><span>{fmtPKR(service)}</span></div>}
            {channel === "DELIVERY" && <div className="flex justify-between"><span>Delivery charge{deliveryCharge === 0 ? " (free)" : ""}</span><span>{fmtPKR(deliveryCharge)}</span></div>}
            <div className="flex justify-between text-lg font-extrabold"><span>Total</span><span>{fmtPKR(total)}</span></div>
          </div>
          {stockWarnings.length > 0 && (
            <p className="mt-4 rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-900/20 px-3 py-2.5 text-sm font-semibold text-amber-800 dark:text-amber-200">
              Stock warning: {stockWarnings.map(w => `${w.name} needs ${w.required} ${w.unit}, only ${w.available} in stock`).join("; ")}.
              {(data?.setting?.stockPolicy || "WARN") === "BLOCK" ? " Orders are blocked until stock is added (Settings)." : " Order can still be placed; staff will be notified."}
            </p>
          )}
          <button disabled={busy || cart.lines.length === 0} onClick={place} className={`${btnPrimary} mt-4 w-full py-3`}>{busy ? "Placing order…" : "Place Order → Kitchen"}</button>
          {cart.lines.length > 0 && <button onClick={() => setConfirmClear(true)} className={`${btnGhost} mt-2 w-full`}>Clear cart</button>}
          <div className="mt-4 space-y-3 rounded-2xl border border-amber-900/10 dark:border-white/10 p-3">
            <p className="flex items-center gap-2 text-sm font-extrabold"><Split size={16} /> Split bill</p>
            {openOrders.length === 0 ? <p className="text-sm opacity-60">No open orders to split.</p> : <>
              <select value={splitOrder?.id || ""} onChange={e => setSplitOrderId(e.target.value)} className={input}>
                {openOrders.map((o: any) => <option key={o.id} value={o.id}>{o.number} · balance {fmtPKR(Math.max(0, o.total - o.paidAmount))}</option>)}
              </select>
              <div className="grid grid-cols-2 gap-2">
                <div><label className={label}>Persons</label><input type="number" min={1} max={20} value={splitPersons} onChange={e => setSplitPersons(Math.max(1, Number(e.target.value)))} className={input} /></div>
                <div><label className={label}>Method</label><select value={splitMethod} onChange={e => setSplitMethod(e.target.value)} className={input}>{PAYMENT_METHODS.map(m => <option key={m.key} value={m.key}>{m.label}</option>)}<option value="OTHER">Other</option></select></div>
              </div>
              <p className="text-sm">Each person pays <b>{fmtPKR(splitShare)}</b> · balance {fmtPKR(splitBalance)}</p>
              <button disabled={!splitOrder || splitBalance <= 0} className={`${btnPrimary} w-full disabled:opacity-45`} onClick={async () => { try { await act("recordPayment", { orderId: splitOrder.id, method: splitMethod, amount: Math.min(splitShare, splitBalance) }); toast("Split share received"); } catch {} }}>Receive one share</button>
            </>}
            <p className="flex items-center gap-2 pt-1 text-sm font-extrabold"><ArrowRightLeft size={16} /> Transfer order to table</p>
            {openOrders.length === 0 ? <p className="text-sm opacity-60">No open orders.</p> : <>
              <select value={transferOrderId || openOrders[0].id} onChange={e => setTransferOrderId(e.target.value)} className={input}>
                {openOrders.map((o: any) => <option key={o.id} value={o.id}>{o.number} · {o.table?.name || o.channel}</option>)}
              </select>
              <select value={transferTableId} onChange={e => setTransferTableId(e.target.value)} className={input}>
                <option value="">Select new table…</option>
                {(data?.tables || []).map((t: any) => <option key={t.id} value={t.id}>{t.name} · {t.status === "OCCUPIED" ? "BUSY" : t.status}</option>)}
              </select>
              <button disabled={!transferTableId} className={`${btnGhost} w-full disabled:opacity-45`} onClick={async () => { try { await act("transferOrder", { orderId: transferOrderId || openOrders[0].id, tableId: transferTableId }); toast("Order transferred"); } catch {} }}>Transfer order</button>
            </>}
            <button disabled={!lastOrder} className={`${btnGhost} w-full disabled:opacity-45`} onClick={() => setReceiptOrder(lastOrder)}>
              <Printer size={15} className="mr-1 inline" /> Reprint last receipt{lastOrder ? " (" + lastOrder.number + ")" : ""}</button>
          </div>
        </div>
      </div>
      {receiptOrder && <ReceiptModal order={receiptOrder} setting={data?.setting} onClose={() => setReceiptOrder(null)} />}
      {confirmClear && <Confirm title="Clear cart?" body="All items in the current cart will be removed." confirmLabel="Clear cart" onCancel={() => setConfirmClear(false)} onConfirm={() => { cart.clear(); setConfirmClear(false); }} />}
    </Page>
  );
}
export default function POSPage() { return <POS />; }
