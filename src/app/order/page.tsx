"use client";
import { useCallback, useEffect, useMemo, useState } from "react";

/* eslint-disable @typescript-eslint/no-explicit-any */
const rs = (n: number) => "Rs. " + Math.round(n).toLocaleString();

export default function OrderPage() {
  const [data, setData] = useState<any>(null);
  const [cat, setCat] = useState("All");
  const [cart, setCart] = useState<Record<string, number>>({});
  const [name, setName] = useState(""); const [phone, setPhone] = useState("");
  const [channel, setChannel] = useState("DINE_IN"); const [tableId, setTableId] = useState("");
  const [address, setAddress] = useState(""); const [note, setNote] = useState("");
  const [placing, setPlacing] = useState(false); const [error, setError] = useState("");
  const [placed, setPlaced] = useState<any>(null);
  const [recent, setRecent] = useState<any[]>([]); // ALL active orders pinned
  const [myIds, setMyIds] = useState<string[]>([]);
  const [, setTick] = useState(0);
  useEffect(() => { const t = setInterval(() => setTick(x => x + 1), 30000); return () => clearInterval(t); }, []);

  const load = useCallback(async () => {
    const r = await fetch("/api/public", { cache: "no-store" });
    if (r.ok) setData(await r.json());
  }, []);
  useEffect(() => { load(); }, [load]);

  // Pinned Recent orders: EVERY active order (any device/POS) stays pinned until complete.
  // Only this device's own order IDs are stored (never name/phone) to tag "Your order".
  const fetchRecent = useCallback(async () => {
    let ids: string[] = [];
    try { ids = JSON.parse(localStorage.getItem("rh-recent-orders") || "[]"); } catch { ids = []; }
    const r = await fetch("/api/public?active=1", { cache: "no-store" });
    if (!r.ok) return;
    const j = await r.json();
    const active = j.activeOrders || [];
    const activeIdSet = new Set(active.map((o: any) => o.id));
    const mine = ids.filter(id => activeIdSet.has(id));
    if (mine.length !== ids.length) localStorage.setItem("rh-recent-orders", JSON.stringify(mine));
    setMyIds(mine);
    setRecent(active);
  }, []);
  useEffect(() => { fetchRecent(); const t = setInterval(fetchRecent, 4000); return () => clearInterval(t); }, [fetchRecent]);

  // Live order tracking after placing
  useEffect(() => {
    if (!placed?.orderId) return;
    const t = setInterval(async () => {
      const r = await fetch("/api/public?orderId=" + placed.orderId, { cache: "no-store" });
      if (r.ok) { const j = await r.json(); setPlaced((p: any) => ({ ...p, ...j.order })); }
    }, 4000);
    return () => clearInterval(t);
  }, [placed?.orderId]);

  const items = useMemo(() => (data?.menuItems || []).filter((m: any) =>
    cat === "All" || data.categories.find((c: any) => c.id === m.categoryId)?.name === cat), [data, cat]);
  const cartLines = Object.entries(cart).filter(([, q]) => q > 0)
    .map(([id, q]) => ({ item: data?.menuItems.find((m: any) => m.id === id), q })).filter(l => l.item);
  const subtotal = cartLines.reduce((s, l) => s + l.item.price * l.q, 0);
  const taxAmount = Math.round(subtotal * (data?.taxRate || 0)) / 100;
  const serviceCharge = Math.round(subtotal * (data?.serviceChargeRate || 0)) / 100;
  const total = subtotal + taxAmount + serviceCharge;
  const setQty = (id: string, q: number) => setCart(c => ({ ...c, [id]: Math.max(0, q) }));

  // Clear every customer field so a new order never shows the previous customer
  const resetForm = useCallback(() => {
    setCart({}); setName(""); setPhone(""); setTableId("");
    setAddress(""); setNote(""); setChannel("DINE_IN"); setError("");
  }, []);

  async function place() {
    setError(""); setPlacing(true);
    try {
      const r = await fetch("/api/public", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, phone, channel, tableId: tableId || null, address, note,
          items: cartLines.map(l => ({ menuItemId: l.item.id, quantity: l.q })) }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "Order failed");
      setPlaced({ orderId: j.orderId, number: j.number, total: j.total, status: "CONFIRMED" });
      try {
        const ids = JSON.parse(localStorage.getItem("rh-recent-orders") || "[]");
        localStorage.setItem("rh-recent-orders", JSON.stringify([j.orderId, ...ids.filter((x: string) => x !== j.orderId)]));
      } catch { /* storage unavailable */ }
      fetchRecent();
      resetForm();
      load(); // refresh live table statuses for the next order
    } catch (e) { setError(e instanceof Error ? e.message : "Order failed"); }
    finally { setPlacing(false); }
  }

  if (!data) return <main className="min-h-screen grid place-items-center bg-[#faf6ef] text-[#3b2a1e]">Loading menu…</main>;

  const statusLabel: Record<string, string> = { CONFIRMED: "Order received — kitchen queue", PREPARING: "Being prepared in the kitchen", READY: "Ready! Please collect / it is on its way to your table", SERVED: "Served", COMPLETED: "Completed — thank you!", CANCELLED: "Cancelled" };

  return (
    <main className="min-h-screen bg-[#faf6ef] text-[#3b2a1e]">
      <header className="bg-[#2b1d12] text-[#f5ead9]">
        <div className="max-w-6xl mx-auto px-4 py-10 text-center">
          <p className="tracking-[0.35em] text-xs text-[#c9a86a]">ORDER ONLINE</p>
          <h1 className="font-serif text-4xl md:text-5xl mt-2">{data.restaurantName}</h1>
          <p className="mt-2 text-sm opacity-80">Fresh from our kitchen — dine in, takeaway or delivery. Pay at the counter or on delivery.</p>
        </div>
      </header>

      <div className="max-w-[1600px] mx-auto px-4 py-6 grid md:grid-cols-[minmax(0,1fr)_360px] xl:grid-cols-[minmax(0,1fr)_370px_350px] gap-6 items-start">
        <section className="min-w-0">
          <div className="flex gap-2 overflow-x-auto pb-2 -mx-1 px-1">
            {["All", ...data.categories.map((c: any) => c.name)].map((c: string) => (
              <button key={c} onClick={() => setCat(c)}
                className={`shrink-0 rounded-full px-4 py-2 text-sm font-medium border ${cat === c ? "bg-[#2b1d12] text-[#f5ead9] border-[#2b1d12]" : "bg-white border-[#e3d5bd]"}`}>{c}</button>
            ))}
          </div>
          <div className="grid sm:grid-cols-2 min-[1500px]:grid-cols-3 gap-4 mt-4">
            {items.map((m: any) => (
              <article key={m.id} className="bg-white rounded-2xl border border-[#e9dcc3] p-4 shadow-sm">
                <div className="flex justify-between gap-3">
                  <h2 className="font-serif text-lg leading-snug">{m.name}</h2>
                  <span className="font-semibold text-[#8a5a1e] whitespace-nowrap">{rs(m.price)}</span>
                </div>
                {m.description && <p className="text-sm text-[#6b5844] mt-1">{m.description}</p>}
                {m.dietaryTags && <p className="text-xs text-[#8a7a5f] mt-1">{m.dietaryTags} · ~{m.prepMinutes} min</p>}
                <div className="mt-3 flex items-center justify-between">
                  <span className="text-xs text-[#8a7a5f]">{data.categories.find((c: any) => c.id === m.categoryId)?.name}</span>
                  {(cart[m.id] || 0) === 0 ? (
                    <button onClick={() => setQty(m.id, 1)} className="rounded-full bg-[#8a5a1e] text-white px-4 py-2 text-sm font-medium">Add +</button>
                  ) : (
                    <div className="flex items-center gap-2">
                      <button aria-label="Remove one" onClick={() => setQty(m.id, cart[m.id] - 1)} className="w-9 h-9 rounded-full border border-[#e3d5bd] bg-white text-lg">−</button>
                      <span className="w-6 text-center font-semibold">{cart[m.id]}</span>
                      <button aria-label="Add one" onClick={() => setQty(m.id, cart[m.id] + 1)} className="w-9 h-9 rounded-full bg-[#8a5a1e] text-white text-lg">+</button>
                    </div>
                  )}
                </div>
              </article>
            ))}
          </div>
          {items.length === 0 && <div className="text-center py-14"><p className="font-serif text-2xl">Menu is being set up</p><p className="mt-2 text-sm text-[#8a7a5f]">{(data.menuItems || []).length === 0 ? "No dishes are available yet — please check back soon." : "No items in this category right now."}</p></div>}
        </section>

        <aside className="bg-white rounded-2xl border border-[#e9dcc3] p-5 shadow-sm md:sticky md:top-4">
          {placed ? (
            <div>
              <p className="text-xs tracking-widest text-[#8a5a1e]">YOUR ORDER</p>
              <h2 className="font-serif text-3xl mt-1">{placed.number}</h2>
              <p className="mt-3 rounded-xl bg-[#faf6ef] border border-[#e9dcc3] px-4 py-3 text-sm font-medium">{statusLabel[placed.status] || placed.status}</p>
              <p className="mt-3 text-sm">Total: <b>{rs(placed.total)}</b> · Payment: <b>{placed.paymentStatus || "UNPAID"}</b></p>
              {placed.items && <ul className="mt-3 text-sm space-y-1">{placed.items.map((i: any, k: number) => <li key={k} className="flex justify-between"><span>{i.quantity} × {i.name}</span><span>{rs(i.price * i.quantity)}</span></li>)}</ul>}
              <p className="mt-3 text-xs text-[#8a7a5f]">This page updates live as the kitchen works on your order.</p>
              <button onClick={() => { setPlaced(null); resetForm(); load(); }} className="mt-4 w-full rounded-full border border-[#2b1d12] py-3 font-medium">Place another order</button>
            </div>
          ) : (
            <div>
              <h2 className="font-serif text-2xl">Your order</h2>
              {cartLines.length === 0
                ? <p className="text-sm text-[#8a7a5f] mt-2">Your cart is empty — add something delicious.</p>
                : <ul className="mt-3 space-y-2 text-sm">{cartLines.map(l => (
                    <li key={l.item.id} className="flex justify-between gap-2"><span>{l.q} × {l.item.name}</span><span className="font-medium">{rs(l.item.price * l.q)}</span></li>))}
                  </ul>}
              <div className="border-t border-dashed border-[#e3d5bd] mt-4 pt-3 space-y-1 text-sm">
                <div className="flex justify-between"><span>Subtotal</span><span>{rs(subtotal)}</span></div>
                {taxAmount > 0 && <div className="flex justify-between"><span>Tax ({data.taxRate}%)</span><span>{rs(taxAmount)}</span></div>}
                {serviceCharge > 0 && <div className="flex justify-between"><span>Service charge ({data.serviceChargeRate}%)</span><span>{rs(serviceCharge)}</span></div>}
                <div className="flex justify-between font-semibold text-base pt-1"><span>Total</span><span>{rs(total)}</span></div>
              </div>

              <div className="grid grid-cols-3 gap-2 mt-5">
                {[["DINE_IN", "Dine in"], ["TAKEAWAY", "Takeaway"], ["DELIVERY", "Delivery"]].map(([v, label]) => (
                  <button key={v} onClick={() => setChannel(v)}
                    className={`rounded-xl py-2.5 text-sm font-medium border ${channel === v ? "bg-[#2b1d12] text-[#f5ead9] border-[#2b1d12]" : "bg-white border-[#e3d5bd]"}`}>{label}</button>
                ))}
              </div>
              <div className="space-y-3 mt-4">
                <input autoComplete="off" value={name} onChange={e => setName(e.target.value)} placeholder="Your name" className="w-full rounded-xl border border-[#e3d5bd] px-4 py-3 text-sm outline-none focus:border-[#8a5a1e]" />
                <input autoComplete="off" value={phone} onChange={e => setPhone(e.target.value)} placeholder="Phone number" inputMode="tel" className="w-full rounded-xl border border-[#e3d5bd] px-4 py-3 text-sm outline-none focus:border-[#8a5a1e]" />
                {channel === "DINE_IN" && (data.tables.length === 0 ? <p className="text-sm text-[#8a7a5f]">No tables set up yet — choose takeaway or delivery.</p> : (
                  <select value={tableId} onChange={e => setTableId(e.target.value)} className="w-full rounded-xl border border-[#e3d5bd] px-4 py-3 text-sm bg-white">
                    <option value="">Select your table</option>
                    {data.tables.map((t: any) => <option key={t.id} value={t.id} disabled={t.status === "CLEANING" || t.status === "RESERVED"}>Table {t.name} · {t.zone} · {t.seats} seats · {t.status === "OCCUPIED" ? "occupied — add order" : t.status.toLowerCase()}</option>)}
                  </select>))}
                {channel === "DELIVERY" && (
                  <input autoComplete="off" value={address} onChange={e => setAddress(e.target.value)} placeholder="Delivery address" className="w-full rounded-xl border border-[#e3d5bd] px-4 py-3 text-sm outline-none focus:border-[#8a5a1e]" />)}
                <input autoComplete="off" value={note} onChange={e => setNote(e.target.value)} placeholder="Note (optional) — less spicy, extra cheese…" className="w-full rounded-xl border border-[#e3d5bd] px-4 py-3 text-sm outline-none focus:border-[#8a5a1e]" />
              </div>
              {error && <p className="mt-3 text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-4 py-3">{error}</p>}
              <button disabled={placing || cartLines.length === 0} onClick={place}
                className="mt-5 w-full rounded-full bg-[#8a5a1e] disabled:opacity-40 text-white py-3.5 font-semibold">
                {placing ? "Placing order…" : `Place order · ${rs(total)}`}
              </button>
              <p className="mt-3 text-xs text-center text-[#8a7a5f]">No online payment — pay at the counter or on delivery.</p>
            </div>
          )}
        </aside>

        <aside className="bg-white rounded-2xl border border-[#e9dcc3] p-5 shadow-sm md:col-span-2 xl:col-span-1 xl:sticky xl:top-4">
            <div>
              <div className="flex items-center justify-between mb-3"><h2 className="font-serif text-2xl">📌 Recent orders</h2><span className="rounded-full bg-[#2b1d12] text-[#f5ead9] px-3 py-1 text-xs font-semibold">{recent.length} active</span></div>
              {recent.length === 0 && <p className="text-sm text-[#8a7a5f] bg-[#faf6ef] border border-[#e9dcc3] rounded-2xl p-4">No active orders yet — punched orders will pin here.</p>}
              <div className="space-y-3 max-h-[70vh] xl:max-h-[calc(100vh-190px)] overflow-y-auto pr-1">
                {recent.map((o: any) => (
                  <article key={o.id} className="bg-[#2b1d12] text-[#f5ead9] rounded-2xl p-4 shadow-sm">
                    <div className="flex flex-wrap justify-between gap-2">
                      <b>{o.number}</b>{(myIds.includes(o.id) || placed?.orderId === o.id) && <span className="rounded-full bg-emerald-600 text-white px-2.5 py-1 text-xs font-semibold">Your order</span>}
                      <span className="rounded-full bg-[#c9a86a] text-[#2b1d12] px-3 py-1 text-xs font-semibold">{statusLabel[o.status] || o.status}</span>
                    </div>
                    <ul className="mt-2 text-sm space-y-1 opacity-90">
                      {(o.items || []).map((i: any, k: number) => <li key={k} className="flex justify-between"><span>{i.quantity} × {i.name}</span><span>{rs(i.price * i.quantity)}</span></li>)}
                    </ul>
                    {o.estimatedCompleteAt && (() => {
                      const mins = Math.ceil((new Date(o.estimatedCompleteAt).getTime() - Date.now()) / 60000);
                      const readyMins = o.estimatedReadyAt ? Math.ceil((new Date(o.estimatedReadyAt).getTime() - Date.now()) / 60000) : null;
                      return <p className="mt-2 text-sm font-medium text-[#c9a86a]">{mins > 0
                        ? `${readyMins !== null && readyMins > 0 ? `Ready in ~${readyMins} min · ` : ""}Completes in ~${mins} min (by ${new Date(o.estimatedCompleteAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })})${o.paymentStatus === "PAID" ? " · Paid ✓ auto-completes" : " · Payment pending"}`
                        : o.paymentStatus === "PAID" ? "Completing…" : "Time complete — awaiting payment. Please pay at the counter."}</p>;
                    })()}
                    <p className="mt-2 text-sm flex flex-wrap justify-between gap-2">
                      <span>{o.channel === "DINE_IN" ? `Dine in${o.tableName ? " · Table " + o.tableName : ""}` : o.channel === "DELIVERY" ? "Delivery" : "Takeaway"}{o.createdAt ? " · " + new Date(o.createdAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : ""}</span>
                      <b>Total {rs(o.total)}</b>
                    </p>
                    {o.pinExpiresAt && <p className="mt-1 text-xs opacity-70">📌 Expires in {Math.max(0, Math.ceil((new Date(o.pinExpiresAt).getTime() - Date.now()) / 60000))} min</p>}
                  </article>
                ))}
              </div>
              <p className="mt-2 text-xs text-[#8a7a5f]">Every punched order pins here and stays until it is complete.</p>
            </div>
        </aside>
      </div>
      <footer className="text-center text-xs text-[#8a7a5f] pb-8">Powered by RestoHub · <a className="underline" href="/login">Staff login</a></footer>
    </main>
  );
}
