"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */

import { useApp } from "@/lib/client";
import { Page, card, Pill, Modal, input, label, btnPrimary, btnGhost } from "@/components/ui";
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

function Tables() {
  const { data, act, toast } = useApp();
  const [selected, setSelected] = useState<any>(null);
  const [order, setOrder] = useState<any>(null);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState("");
  const [form, setForm] = useState({ name: "", seats: 4, zone: "Main Hall" });
  const tables = data?.tables || [];
  const fresh = selected ? tables.find((t: any) => t.id === selected.id) : null;
  const openOrder = fresh ? (data?.orders || []).find((o: any) => o.tableId === fresh.id && ["CONFIRMED", "PREPARING", "READY", "SERVED"].includes(o.status)) : null;
  const setStatus = async (table: any, status: string) => {
    setBusy(table.id + status);
    try {
      await act("setTableStatus", { id: table.id, status });
      toast(table.name + " → " + (status === "OCCUPIED" ? "BUSY" : status));
    } catch { /* act() already shows the error toast */ }
    finally { setBusy(""); }
  };
  return (
    <Page title="Tables & Floor" sub="Tap any table to open its status panel · 2D floor plan with Three.js 3D toggle"
      actions={<button className={btnPrimary} onClick={() => setAdding(true)}><span className="inline-flex items-center gap-2"><Plus size={16} /> Add Table</span></button>}>
      <div className={`${card} p-5`}>
        <FloorPlan tables={tables} orders={data?.orders || []} onSelect={setSelected} selectedId={fresh?.id} />
        <p className="mt-3 text-xs opacity-60">Tap a table on the floor plan or in the list below — its status panel opens with Available / Busy / Reserved / Cleaning buttons.</p>
        <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {tables.map((t: any) => (
            <div key={t.id} onClick={() => setSelected(t)} role="button" tabIndex={0}
              onKeyDown={e => { if (e.key === "Enter") setSelected(t); }}
              className={`flex cursor-pointer items-center justify-between gap-2 rounded-2xl border px-4 py-3 text-left text-sm transition hover:shadow ${fresh?.id === t.id ? "border-amber-500 bg-amber-50 dark:bg-amber-500/10" : "border-amber-900/10 dark:border-white/10"}`}>
              <span><b>{t.name}</b> <span className="opacity-60">· {t.seats} seats · {t.zone}</span>{t.mergedWithId && <span className="block text-xs opacity-60">Merged with {tables.find((x: any) => x.id === t.mergedWithId)?.name}</span>}</span>
              <span className="flex shrink-0 items-center gap-2">
                {t.status === "CLEANING" && (
                  <button disabled={busy === t.id + "AVAILABLE"}
                    onClick={e => { e.stopPropagation(); setStatus(t, "AVAILABLE"); }}
                    className="rounded-full bg-emerald-600 px-3 py-1 text-[11px] font-bold text-white transition hover:bg-emerald-700 disabled:opacity-50">
                    Mark Available
                  </button>
                )}
                <Pill value={t.status} />
              </span>
            </div>
          ))}
        </div>
      </div>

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
    </Page>
  );
}
export default function TablesPage() { return <Tables />; }
