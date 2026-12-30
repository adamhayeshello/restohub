"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */
import Wrap from "@/components/wrap";
import { useApp } from "@/lib/client";
import { Page, card, Pills, input, label, btnPrimary, btnGhost, Confirm, Empty } from "@/components/ui";
import { fmtPKR } from "@/lib/utils";
import { useMemo, useState } from "react";
import { create } from "zustand";
import { motion, AnimatePresence } from "framer-motion";
import { Plus, Minus, Trash2, Search, ShoppingCart } from "lucide-react";
import { useRouter } from "next/navigation";

type Line = { menuItemId: string; name: string; price: number; quantity: number; note: string };
const useCart = create<{ lines: Line[]; add: (l: Omit<Line, "quantity" | "note">) => void; setQty: (id: string, q: number) => void; setNote: (id: string, n: string) => void; clear: () => void }>(set => ({
  lines: [],
  add: l => set(s => { const ex = s.lines.find(x => x.menuItemId === l.menuItemId); return { lines: ex ? s.lines.map(x => x.menuItemId === l.menuItemId ? { ...x, quantity: x.quantity + 1 } : x) : [...s.lines, { ...l, quantity: 1, note: "" }] }; }),
  setQty: (id, q) => set(s => ({ lines: q <= 0 ? s.lines.filter(x => x.menuItemId !== id) : s.lines.map(x => x.menuItemId === id ? { ...x, quantity: q } : x) })),
  setNote: (id, n) => set(s => ({ lines: s.lines.map(x => x.menuItemId === id ? { ...x, note: n } : x) })),
  clear: () => set({ lines: [] }),
}));

function POS() {
  const { data, act, toast } = useApp();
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
  const items = (data?.menuItems || []).filter((m: any) => (cat === "All" || m.category?.name === cat) && m.name.toLowerCase().includes(q.toLowerCase()));
  const subtotal = cart.lines.reduce((s, l) => s + l.price * l.quantity, 0);
  const discount = discountType === "PERCENT" ? Math.min(subtotal, subtotal * Math.min(100, discountValue) / 100) : discountType === "FIXED" ? Math.min(subtotal, discountValue) : 0;
  const taxRate = data?.setting?.taxEnabled ? data.setting.taxRate : 0;
  const tax = (subtotal - discount) * taxRate / 100;
  const service = (subtotal - discount) * (data?.setting?.serviceChargeRate || 0) / 100;
  const total = subtotal - discount + tax + service;
  const place = async () => {
    if (channel === "DINE_IN" && !tableId) { toast("Select a table first", false); return; }
    setBusy(true);
    try {
      const r = await act("createOrder", { channel, tableId: tableId || null, customerId: customerId || null, discountType: discountType || null, discountValue, items: cart.lines.map(l => ({ menuItemId: l.menuItemId, quantity: l.quantity, note: l.note || undefined })) });
      toast("Order " + r.number + " placed — sent to kitchen");
      cart.clear(); setDiscountType(""); setDiscountValue(0);
      router.push("/admin/orders");
    } catch { /* toast */ } finally { setBusy(false); }
  };
  return (
    <Page title="Point of Sale" sub="Dine-in and takeaway · live menu and prices">
      <div className="grid gap-4 xl:grid-cols-[1fr_380px]">
        <div>
          <div className="mb-3 flex flex-wrap gap-2">
            <Pills options={["Dine-in", "Takeaway"]} value={channel === "DINE_IN" ? "Dine-in" : "Takeaway"} onChange={v => setChannel(v === "Dine-in" ? "DINE_IN" : "TAKEAWAY")} />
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
                  className={`${card} p-4 text-left transition hover:-translate-y-0.5 hover:shadow-md active:scale-[.98] disabled:opacity-45`}>
                  <div className="flex items-start justify-between gap-2"><p className="font-bold leading-snug">{m.name}</p><span className="rounded-full bg-amber-100 dark:bg-amber-500/20 px-2 py-0.5 text-[11px] font-bold text-amber-800 dark:text-amber-200">{m.station}</span></div>
                  <p className="mt-1 line-clamp-2 text-xs opacity-60">{m.description || m.category?.name}</p>
                  {m.dietaryTags && <p className="mt-2 flex flex-wrap gap-1">{m.dietaryTags.split(",").map((t: string) => <span key={t} className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">{t.trim()}</span>)}</p>}
                  <div className="mt-3 flex items-center justify-between"><b className="text-amber-700 dark:text-amber-300">{fmtPKR(m.price)}</b>
                    <span className="text-xs font-semibold">{m.isAvailable ? <span className="inline-flex items-center gap-1"><Plus size={14} /> Add</span> : "Unavailable"}</span></div>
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
                {(data?.tables || []).map((t: any) => <option key={t.id} value={t.id}>{t.name} · {t.seats} seats · {t.status}</option>)}
              </select></div>
          ) : (
            <div className="mb-3"><label className={label}>Customer (optional)</label>
              <select value={customerId} onChange={e => setCustomerId(e.target.value)} className={input}>
                <option value="">Walk-in customer</option>
                {(data?.customers || []).map((c: any) => <option key={c.id} value={c.id}>{c.name} {c.phone ? "· " + c.phone : ""}</option>)}
              </select></div>
          )}
          {channel === "DINE_IN" && (
            <div className="mb-3"><label className={label}>Customer (optional)</label>
              <select value={customerId} onChange={e => setCustomerId(e.target.value)} className={input}>
                <option value="">Walk-in guest</option>
                {(data?.customers || []).map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}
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
          <div className="mt-4 grid grid-cols-2 gap-2">
            <div><label className={label}>Discount</label>
              <select value={discountType} onChange={e => setDiscountType(e.target.value)} className={input}>
                <option value="">None</option><option value="PERCENT">Percent %</option><option value="FIXED">Fixed Rs.</option>
              </select></div>
            <div><label className={label}>Value</label><input type="number" min={0} value={discountValue} onChange={e => setDiscountValue(Number(e.target.value))} className={input} disabled={!discountType} /></div>
          </div>
          <div className="mt-4 space-y-1 border-t border-dashed border-amber-900/15 pt-3 text-sm">
            <div className="flex justify-between"><span>Subtotal</span><span>{fmtPKR(subtotal)}</span></div>
            {discount > 0 && <div className="flex justify-between text-emerald-700"><span>Discount</span><span>−{fmtPKR(discount)}</span></div>}
            {tax > 0 && <div className="flex justify-between"><span>Tax ({taxRate}%)</span><span>{fmtPKR(tax)}</span></div>}
            {service > 0 && <div className="flex justify-between"><span>Service charge</span><span>{fmtPKR(service)}</span></div>}
            <div className="flex justify-between text-lg font-extrabold"><span>Total</span><span>{fmtPKR(total)}</span></div>
          </div>
          <button disabled={busy || cart.lines.length === 0} onClick={place} className={`${btnPrimary} mt-4 w-full py-3`}>{busy ? "Placing order…" : "Place Order → Kitchen"}</button>
          {cart.lines.length > 0 && <button onClick={() => setConfirmClear(true)} className={`${btnGhost} mt-2 w-full`}>Clear cart</button>}
        </div>
      </div>
      {confirmClear && <Confirm title="Clear cart?" body="All items in the current cart will be removed." confirmLabel="Clear cart" onCancel={() => setConfirmClear(false)} onConfirm={() => { cart.clear(); setConfirmClear(false); }} />}
    </Page>
  );
}
export default function POSPage() { return <Wrap><POS /></Wrap>; }
