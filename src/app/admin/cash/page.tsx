"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */

import { useApp } from "@/lib/client";
import { Page, card, Modal, input, label, btnPrimary, btnGhost } from "@/components/ui";
import { fmtPKR } from "@/lib/utils";
import { useState } from "react";
import { Banknote, ArrowDownCircle, ArrowUpCircle } from "lucide-react";

const dt = (v: string) => v ? new Date(v).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "—";

function Cash() {
  const { data, act, toast } = useApp();
  const shifts: any[] = data?.cashShifts || [];
  const entries: any[] = data?.cashEntries || [];
  const open = shifts.find(s => s.status === "OPEN");
  const history = shifts.filter(s => s.status === "CLOSED");
  const [opening, setOpening] = useState(0);
  const [openNote, setOpenNote] = useState("");
  const [entryType, setEntryType] = useState<"IN" | "OUT">("OUT");
  const [entryAmount, setEntryAmount] = useState(0);
  const [entryReason, setEntryReason] = useState("");
  const [closing, setClosing] = useState(false);
  const [counted, setCounted] = useState(0);
  const [closeNote, setCloseNote] = useState("");
  const [busy, setBusy] = useState(false);
  const openEntries = open ? entries.filter(e => e.shiftId === open.id) : [];
  const diff = open ? counted - (open.expectedCash || 0) : 0;

  const run = async (fn: () => Promise<void>) => { setBusy(true); try { await fn(); } catch {} finally { setBusy(false); } };

  return (
    <Page title="Cash Register & Shifts" sub="Open a shift, record cash in / out, and close with a counted-cash check">
      {!open ? (
        <div className={`${card} p-5 max-w-xl`}>
          <h2 className="font-bold flex items-center gap-2"><Banknote size={19} className="text-amber-700" /> No shift is open</h2>
          <p className="mt-1 text-sm opacity-70">Open a shift with the cash in the drawer. Cash payments, cash expenses and cash in/out will be tracked against this shift until you close it.</p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <div><label className={label}>Opening Cash</label>
              <input type="number" min={0} value={opening} onChange={e => setOpening(Number(e.target.value))} className={input} /></div>
            <div><label className={label}>Note (optional)</label>
              <input value={openNote} onChange={e => setOpenNote(e.target.value)} placeholder="e.g. Morning shift" className={input} /></div>
          </div>
          <button disabled={busy} className={`${btnPrimary} mt-4`} onClick={() => run(async () => {
            await act("openShift", { openingCash: opening, note: openNote || undefined });
            toast("Shift opened"); setOpening(0); setOpenNote("");
          })}>Open Shift</button>
        </div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {[
              ["Opening Cash", open.openingCash, `Opened by ${open.openedByName} · ${dt(open.openedAt)}`],
              ["Cash Sales (net of refunds)", open.cashSales || 0, "Cash payments recorded during this shift"],
              ["Cash In", open.cashIn || 0, "Manual cash added to drawer"],
              ["Cash Out", open.cashOut || 0, "Manual cash taken out"],
              ["Cash Expenses (approved)", open.cashExpenses || 0, "Approved expenses paid in cash"],
              ["Expected Cash in Drawer", open.expectedCash || 0, "Opening + sales + in − out − cash expenses"],
            ].map(([k, v, sub]: any, i) => (
              <div key={k} className={`${card} p-5 ${i === 5 ? "border-amber-500/50 bg-amber-50 dark:bg-amber-900/10" : ""}`}>
                <p className="text-xs font-bold uppercase tracking-wide opacity-60">{k}</p>
                <p className="mt-2 text-3xl font-extrabold">{fmtPKR(v)}</p>
                <p className="mt-1 text-xs opacity-60">{sub}</p>
              </div>
            ))}
          </div>

          <div className="mt-4 grid gap-4 xl:grid-cols-2">
            <div className={`${card} p-5`}>
              <h2 className="font-bold">Cash In / Out</h2>
              <div className="mt-3 flex gap-2">
                <button onClick={() => setEntryType("IN")} className={`flex-1 rounded-xl px-3 py-2 text-sm font-bold ${entryType === "IN" ? "bg-emerald-600 text-white" : "border border-amber-900/15 dark:border-white/15"}`}>
                  <span className="inline-flex items-center gap-1.5"><ArrowDownCircle size={16} /> Cash In</span></button>
                <button onClick={() => setEntryType("OUT")} className={`flex-1 rounded-xl px-3 py-2 text-sm font-bold ${entryType === "OUT" ? "bg-red-600 text-white" : "border border-amber-900/15 dark:border-white/15"}`}>
                  <span className="inline-flex items-center gap-1.5"><ArrowUpCircle size={16} /> Cash Out</span></button>
              </div>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <div><label className={label}>Amount</label>
                  <input type="number" min={0} value={entryAmount} onChange={e => setEntryAmount(Number(e.target.value))} className={input} /></div>
                <div><label className={label}>Reason *</label>
                  <input value={entryReason} onChange={e => setEntryReason(e.target.value)} placeholder="e.g. Bank deposit, change top-up" className={input} /></div>
              </div>
              <button disabled={busy || entryAmount <= 0 || !entryReason.trim()} className={`${btnPrimary} mt-4`}
                onClick={() => run(async () => {
                  await act("cashEntry", { type: entryType, amount: entryAmount, reason: entryReason.trim() });
                  toast(entryType === "IN" ? "Cash in recorded" : "Cash out recorded");
                  setEntryAmount(0); setEntryReason("");
                })}>Record {entryType === "IN" ? "Cash In" : "Cash Out"}</button>
              <div className="mt-5 border-t border-amber-900/10 dark:border-white/10 pt-4">
                <button disabled={busy} className="rounded-xl bg-stone-800 hover:bg-stone-900 text-white px-4 py-2 text-sm font-semibold"
                  onClick={() => { setCounted(Math.round(open.expectedCash || 0)); setClosing(true); }}>Close Shift…</button>
                <p className="mt-2 text-xs opacity-60">Count the drawer cash, then close. Any difference from expected is recorded.</p>
              </div>
            </div>
            <div className={`${card} p-5`}>
              <h2 className="font-bold">This Shift — Cash Entries</h2>
              {openEntries.length === 0 ? <p className="mt-3 text-sm opacity-60">No manual cash in/out yet this shift.</p> : (
                <div className="mt-3 space-y-2">
                  {openEntries.map((e: any) => (
                    <div key={e.id} className="flex items-center gap-3 rounded-2xl bg-amber-50 dark:bg-white/5 px-4 py-3 text-sm">
                      <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${e.type === "IN" ? "bg-emerald-100 text-emerald-800" : "bg-red-100 text-red-800"}`}>{e.type}</span>
                      <span className="flex-1"><b>{e.reason}</b><span className="block text-xs opacity-60">{e.createdByName} · {dt(e.createdAt)}</span></span>
                      <b>{e.type === "IN" ? "+" : "−"}{fmtPKR(e.amount)}</b>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}

      <div className={`${card} mt-4 p-5`}>
        <h2 className="font-bold">Shift History</h2>
        {history.length === 0 ? <p className="mt-2 text-sm opacity-60">Closed shifts will appear here with expected vs counted cash.</p> : (
          <div className="mt-3 overflow-x-auto"><table className="w-full min-w-[820px] text-sm">
            <thead><tr className="border-b border-amber-900/10 dark:border-white/10 text-left text-xs uppercase tracking-wide opacity-60">
              <th className="py-2 pr-3">Opened</th><th className="pr-3">Closed</th><th className="pr-3">Opening</th><th className="pr-3">Cash Sales</th>
              <th className="pr-3">In / Out</th><th className="pr-3">Cash Exp.</th><th className="pr-3">Expected</th><th className="pr-3">Counted</th><th>Difference</th></tr></thead>
            <tbody>{history.map((s: any) => (
              <tr key={s.id} className="border-b border-amber-900/5 dark:border-white/5">
                <td className="py-2.5 pr-3">{dt(s.openedAt)}<span className="block text-xs opacity-60">{s.openedByName}</span></td>
                <td className="pr-3">{dt(s.closedAt)}<span className="block text-xs opacity-60">{s.closedByName}</span></td>
                <td className="pr-3">{fmtPKR(s.openingCash)}</td>
                <td className="pr-3">{fmtPKR(s.cashSales || 0)}</td>
                <td className="pr-3">{fmtPKR(s.cashIn || 0)} / {fmtPKR(s.cashOut || 0)}</td>
                <td className="pr-3">{fmtPKR(s.cashExpenses || 0)}</td>
                <td className="pr-3 font-semibold">{fmtPKR(s.expectedCash || 0)}</td>
                <td className="pr-3 font-semibold">{fmtPKR(s.countedCash || 0)}</td>
                <td><span className={`font-bold ${(s.difference || 0) === 0 ? "text-emerald-600" : (s.difference || 0) > 0 ? "text-blue-600" : "text-red-600"}`}>
                  {(s.difference || 0) > 0 ? "+" : ""}{fmtPKR(s.difference || 0)}</span>
                  {s.closeNote && <span className="block text-xs opacity-60">{s.closeNote}</span>}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </div>

      {closing && open && (
        <Modal title="Close Shift" onClose={() => setClosing(false)}>
          <div className="space-y-2 text-sm">
            {[["Opening cash", open.openingCash], ["+ Cash sales (net)", open.cashSales || 0], ["+ Cash in", open.cashIn || 0],
              ["− Cash out", open.cashOut || 0], ["− Cash expenses (approved)", open.cashExpenses || 0]].map(([k, v]: any) => (
              <div key={k} className="flex justify-between"><span className="opacity-70">{k}</span><b>{fmtPKR(v)}</b></div>
            ))}
            <div className="flex justify-between border-t border-amber-900/10 dark:border-white/10 pt-2 text-base">
              <span className="font-bold">Expected cash</span><b>{fmtPKR(open.expectedCash || 0)}</b></div>
          </div>
          <div className="mt-4 grid gap-3">
            <div><label className={label}>Counted Cash in Drawer</label>
              <input type="number" min={0} value={counted} onChange={e => setCounted(Number(e.target.value))} className={input} /></div>
            <p className={`text-sm font-bold ${diff === 0 ? "text-emerald-600" : diff > 0 ? "text-blue-600" : "text-red-600"}`}>
              Difference: {diff > 0 ? "+" : ""}{fmtPKR(diff)}{diff === 0 ? " — drawer balances exactly" : diff > 0 ? " — over" : " — short"}</p>
            <div><label className={label}>Note (optional)</label>
              <input value={closeNote} onChange={e => setCloseNote(e.target.value)} placeholder="Explain any difference" className={input} /></div>
          </div>
          <div className="mt-5 flex justify-end gap-2">
            <button className={btnGhost} onClick={() => setClosing(false)}>Cancel</button>
            <button disabled={busy} className={btnPrimary} onClick={() => run(async () => {
              const r = await act("closeShift", { countedCash: counted, note: closeNote || undefined });
              toast(`Shift closed — difference ${fmtPKR(r.difference || 0)}`);
              setClosing(false); setCloseNote("");
            })}>Close Shift</button>
          </div>
        </Modal>
      )}
    </Page>
  );
}
export default function CashPage() { return <Cash />; }
