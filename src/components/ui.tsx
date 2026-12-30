"use client";
import { ReactNode, useState } from "react";
import { motion } from "framer-motion";
import { X } from "lucide-react";
export const card = "rounded-2xl border border-amber-900/10 dark:border-white/10 bg-white dark:bg-[#241a12] shadow-sm";
export const input = "w-full rounded-xl border border-amber-900/15 dark:border-white/15 bg-white dark:bg-[#2d2015] px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-amber-500 text-stone-900 dark:text-amber-50";
export const label = "block text-xs font-semibold uppercase tracking-wide text-stone-500 dark:text-amber-200/60 mb-1";
export const btnPrimary = "rounded-xl bg-amber-600 hover:bg-amber-700 active:scale-[.98] transition text-white px-4 py-2 text-sm font-semibold disabled:opacity-50";
export const btnGhost = "rounded-xl border border-amber-900/15 dark:border-white/15 px-3 py-2 text-sm font-medium hover:bg-amber-50 dark:hover:bg-white/5 active:scale-[.98] transition disabled:opacity-50";
export function Page({ title, sub, children, actions }: { title: string; sub?: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35 }} className="mx-auto max-w-[1400px] p-4 sm:p-6">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="text-2xl font-bold tracking-tight">{title}</h1>{sub && <p className="text-sm text-stone-500 dark:text-amber-200/60 mt-1">{sub}</p>}</div>
        {actions}
      </div>
      {children}
    </motion.div>
  );
}
export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  return (
    <div className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4" onClick={onClose}>
      <motion.div initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} onClick={e => e.stopPropagation()}
        className={`max-h-[92vh] w-full overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-[#fffaf2] dark:bg-[#241a12] p-5 shadow-2xl ${wide ? "sm:max-w-2xl" : "sm:max-w-md"}`}>
        <div className="mb-4 flex items-center justify-between"><h2 className="text-lg font-bold">{title}</h2>
          <button onClick={onClose} className="rounded-full p-1.5 hover:bg-black/5 dark:hover:bg-white/10" aria-label="Close"><X size={18} /></button></div>
        {children}
      </motion.div>
    </div>
  );
}
export function Confirm({ title, body, confirmLabel = "Confirm", onCancel, onConfirm }: { title: string; body: string; confirmLabel?: string; onCancel: () => void; onConfirm: () => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <Modal title={title} onClose={onCancel}>
      <p className="text-sm text-stone-600 dark:text-amber-100/80">{body}</p>
      <div className="mt-5 flex justify-end gap-2">
        <button className={btnGhost} onClick={onCancel}>Cancel</button>
        <button disabled={busy} className="rounded-xl bg-red-600 hover:bg-red-700 text-white px-4 py-2 text-sm font-semibold disabled:opacity-50"
          onClick={async () => { setBusy(true); try { await onConfirm(); } finally { setBusy(false); } }}>{confirmLabel}</button>
      </div>
    </Modal>
  );
}
export function Empty({ title, body }: { title: string; body: string }) {
  return <div className={`${card} p-10 text-center`}><p className="font-semibold">{title}</p><p className="mt-1 text-sm text-stone-500 dark:text-amber-200/60">{body}</p></div>;
}
export function Loading() {
  return <div className="mx-auto max-w-[1400px] p-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{[1,2,3,4].map(i => <div key={i} className="h-32 animate-pulse rounded-2xl bg-amber-900/10 dark:bg-white/10" />)}</div>;
}
const statusColors: Record<string, string> = {
  CONFIRMED: "bg-blue-100 text-blue-800", PREPARING: "bg-amber-100 text-amber-800", READY: "bg-emerald-100 text-emerald-800",
  SERVED: "bg-teal-100 text-teal-800", COMPLETED: "bg-stone-200 text-stone-700", CANCELLED: "bg-red-100 text-red-800",
  UNPAID: "bg-red-100 text-red-800", PARTIAL: "bg-amber-100 text-amber-800", PAID: "bg-emerald-100 text-emerald-800", REFUNDED: "bg-purple-100 text-purple-800",
  AVAILABLE: "bg-emerald-100 text-emerald-800", OCCUPIED: "bg-amber-100 text-amber-800", RESERVED: "bg-blue-100 text-blue-800", CLEANING: "bg-stone-200 text-stone-700",
  ACTIVE: "bg-emerald-100 text-emerald-800", INACTIVE: "bg-stone-200 text-stone-600",
  OPEN: "bg-emerald-100 text-emerald-800", CLOSED: "bg-stone-200 text-stone-700",
  PENDING: "bg-amber-100 text-amber-800", APPROVED: "bg-emerald-100 text-emerald-800",
  REJECTED: "bg-red-100 text-red-800", RECEIVED: "bg-emerald-100 text-emerald-800",
  BOOKED: "bg-blue-100 text-blue-800", SEATED: "bg-teal-100 text-teal-800", NO_SHOW: "bg-red-100 text-red-800",
  ASSIGNED: "bg-blue-100 text-blue-800", OUT_FOR_DELIVERY: "bg-amber-100 text-amber-800", DELIVERED: "bg-emerald-100 text-emerald-800",
};
export function Pill({ value }: { value: string }) {
  return <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${statusColors[value] || "bg-stone-100 text-stone-700"}`}>
    {value === "PREPARING" && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-600" />}{value === "OCCUPIED" ? "BUSY" : value.replace(/_/g, " ")}</span>;
}
export function Pills({ options, value, onChange }: { options: string[]; value: string; onChange: (v: string) => void }) {
  return (
    <div className="flex gap-2 overflow-x-auto pb-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {options.map(o => (
        <button key={o} onClick={() => onChange(o)} className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${value === o ? "bg-amber-600 text-white" : "bg-white dark:bg-white/10 border border-amber-900/10 dark:border-white/10 hover:bg-amber-50 dark:hover:bg-white/15"}`}>{o}</button>
      ))}
    </div>
  );
}
