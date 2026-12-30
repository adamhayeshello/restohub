"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */
// Tables & Floor lives inside the Dashboard (no separate tab/page).
// Compact: floor plan + cleaning chips + status popup on table tap.
import { useApp, inBranch } from "@/lib/client";
import { Pill, Modal, input, label, btnPrimary, btnGhost } from "@/components/ui";
import FloorPlan from "@/components/floor";
import { OrderDetail } from "@/components/orderbits";
import { fmtPKR } from "@/lib/utils";
import { useState } from "react";
import Link from "next/link";
import { Plus } from "lucide-react";

const STATUS_BUTTONS = [
  { status: "AVAILABLE", label: "Available", cls: "bg-emerald-600 hover:bg-emerald-700 text-white" },
  { status: "OCCUPIED", label: "Busy", cls: "bg-amber-600 hover:bg-amber-700 text-white" },
  { status: "RESERVED", label: "Reserved", cls: "bg-blue-600 hover:bg-blue-700 text-white" },
  { status: "CLEANING", label: "Cleaning", cls: "bg-stone-500 hover:bg-stone-600 text-white" },
];

export default function TablesSection() {
  const { data, act, toast, branchId } = useApp();
  const [selected, setSelected] = useState<any>(null);
  const [order, setOrder] = useState<any>(null);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState("");
  const [form, setForm] = useState({ name: "", seats: 4, zone: "Main Hall" });
  const mainId = (data?.branches || []).find((b: any) => b.isMain)?.id;
  const today = new Date().toLocaleDateString("en-CA");
  const todaysReservations = (data?.reservations || [])
    .filter((r: any) => r.date === today && ["PENDING", "BOOKED", "SEATED"].includes(r.status) && inBranch(r, branchId, mainId))
    .sort((a: any, b: any) => a.time.localeCompare(b.time));
  const reservedTableIds = new Set(todaysReservations.filter((r: any) => r.status !== "SEATED").map((r: any) => r.tableId));
  // Floor shows RESERVED when a reservation is due today (unless the
  // table is actually busy/cleaning right now).
  const tables = (data?.tables || []).filter((t: any) => inBranch(t, branchId, mainId))
    .map((t: any) => reservedTableIds.has(t.id) && t.status === "AVAILABLE" ? { ...t, status: "RESERVED", reservedToday: true } : t);
  const cleaning = tables.filter((t: any) => t.status === "CLEANING");
  const fresh = selected ? tables.find((t: any) => t.id === selected.id) : null;
  const openOrder = fresh ? (data?.orders || []).find((o: any) => o.tableId === fresh.id && ["CONFIRMED", "PREPARING", "READY", "SERVED"].includes(o.status)) : null;
  const setStatus = async (table: any, status: string) => {
    setBusy(table.id + status);
    try {
      await act("setTableStatus", { id: table.id, status }, { optimistic: (d: any) => ({ ...d, tables: (d.tables || []).map((t: any) => t.id === table.id ? { ...t, status } : t) }) });
      toast(table.name + " → " + (status === "OCCUPIED" ? "BUSY" : status));
    } catch { /* act() already shows the error toast */ }
    finally { setBusy(""); }
  };
  return (
    <div id="tables" className="scroll-mt-24">
      <div className="mb-3 mt-6 flex items-center justify-between gap-2">
        <h2 className="font-bold">Tables &amp; Floor</h2>
        <button onClick={() => setAdding(true)} className="inline-flex items-center gap-1.5 rounded-full border border-amber-900/15 px-3 py-1.5 text-xs font-bold transition hover:bg-amber-50 dark:border-white/15 dark:hover:bg-white/10">
          <Plus size={14} /> Add Table
        </button>
      </div>
      <FloorPlan tables={tables} orders={data?.orders || []} onSelect={setSelected} selectedId={fresh?.id} />
      <p className="mt-2 text-xs opacity-60">Tap any table — its status panel opens with Available / Busy / Reserved / Cleaning.</p>
      {todaysReservations.length > 0 && (
        <div className="mt-3 rounded-2xl border border-blue-200 bg-blue-50 dark:border-blue-500/30 dark:bg-blue-500/10 p-3">
          <p className="text-xs font-extrabold uppercase tracking-wide text-blue-800 dark:text-blue-200">Today&apos;s reservations</p>
          <div className="mt-1.5 space-y-1">
            {todaysReservations.map((r: any) => (
              <p key={r.id} className="flex flex-wrap items-center gap-2 text-sm">
                <b>{r.time}</b><span>Table {(data?.tables || []).find((t: any) => t.id === r.tableId)?.name || "—"} · {r.name} · {r.guests} guests</span>
                <Pill value={r.status} />
              </p>
            ))}
          </div>
          <Link href="/admin/reservations" className="mt-2 inline-block text-xs font-bold text-blue-700 dark:text-blue-300">Open Reservations →</Link>
        </div>
      )}
      {cleaning.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold uppercase tracking-wide opacity-60">Cleaning:</span>
          {cleaning.map((t: any) => (
            <span key={t.id} className="inline-flex items-center gap-2 rounded-full border border-amber-900/10 py-1 pl-3 pr-1 text-xs font-semibold dark:border-white/10">
              {t.name}
              <button disabled={busy === t.id + "AVAILABLE"} onClick={() => setStatus(t, "AVAILABLE")}
                className="rounded-full bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white transition hover:bg-emerald-700 disabled:opacity-50">
                Mark Available
              </button>
            </span>
          ))}
        </div>
      )}

      {fresh && (
        <Modal title={`Table ${fresh.name}`} onClose={() => setSelected(null)}>
          <div className="flex items-center justify-between">
            <p className="text-sm opacity-70">{fresh.seats} seats · {fresh.zone}</p>
            <Pill value={fresh.status} />
          </div>
          {openOrder ? (
            <div className="mt-4 rounded-2xl bg-amber-50 p-4 text-sm dark:bg-white/5">
              <p className="font-bold">Open order {openOrder.number}</p>
              <p className="opacity-70">{openOrder.items.map((it: any) => `${it.quantity}× ${it.nameSnapshot}`).join(", ")}</p>
              <p className="mt-1"><b>{fmtPKR(openOrder.total)}</b> · Balance {fmtPKR(Math.max(0, openOrder.total - openOrder.paidAmount))} · {openOrder.status}</p>
              <button className={`${btnPrimary} mt-3 w-full`} onClick={() => setOrder(openOrder)}>Open Order</button>
            </div>
          ) : <p className="mt-4 text-sm opacity-60">No open order on this table.</p>}

          <p className={`${label} mt-5`}>Table status</p>
          <div className="grid grid-cols-2 gap-2">
            {STATUS_BUTTONS.map(b => {
              const blocked = !!openOrder && b.status !== "OCCUPIED";
              const current = fresh.status === b.status;
              return (
                <button key={b.status} disabled={blocked || !!busy}
                  onClick={() => setStatus(fresh, b.status)}
                  className={`rounded-xl px-3 py-2.5 text-sm font-bold transition active:scale-[.98] disabled:cursor-not-allowed disabled:opacity-40 ${b.cls} ${current ? "ring-4 ring-amber-300" : ""}`}>
                  {b.label}{current ? " ✓" : ""}
                </button>
              );
            })}
          </div>
          {openOrder
            ? <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">This table has an open order ({openOrder.number}) — Available / Reserved / Cleaning unlock after the order is completed or cancelled.</p>
            : fresh.status === "CLEANING"
              ? <p className="mt-2 text-xs opacity-70">Cleaning finished? Tap <b>Available</b> above — the table turns green and can take orders again.</p>
              : null}

          <Link href="/admin/pos" className={`${btnPrimary} mt-4 block text-center`}>New Order in POS</Link>
          <div className="mt-4">
            <label className={label}>Merge with table (basic)</label>
            <select value={fresh.mergedWithId || ""} className={input} onChange={async e => { try { await act("mergeTables", { id: fresh.id, mergedWithId: e.target.value || null }); toast("Table merge updated"); } catch {} }}>
              <option value="">Not merged</option>
              {tables.filter((t: any) => t.id !== fresh.id).map((t: any) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </div>
        </Modal>
      )}
      {order && <OrderDetail order={order} onClose={() => setOrder(null)} />}
      {adding && (
        <Modal title="Add Table" onClose={() => setAdding(false)}>
          <div className="space-y-3">
            <div><label className={label}>Table Name *</label><input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} className={input} placeholder="T13" /></div>
            <div><label className={label}>Seats</label><input type="number" min={1} value={form.seats} onChange={e => setForm({ ...form, seats: Number(e.target.value) })} className={input} /></div>
            <div><label className={label}>Zone</label><input value={form.zone} onChange={e => setForm({ ...form, zone: e.target.value })} className={input} /></div>
          </div>
          <div className="mt-5 flex justify-end gap-2">
            <button className={btnGhost} onClick={() => setAdding(false)}>Cancel</button>
            <button disabled={!form.name.trim()} className={btnPrimary} onClick={async () => { try { await act("saveTable", form); toast("Table added"); setAdding(false); } catch {} }}>Add Table</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
