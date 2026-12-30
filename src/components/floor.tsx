"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { Pill, Pills } from "./ui";
const Floor3D = dynamic(() => import("./floor3d"), { ssr: false, loading: () => <div className="flex h-72 items-center justify-center text-sm opacity-60">Loading 3D floor…</div> });
export const tableColor: Record<string, string> = { AVAILABLE: "#059669", OCCUPIED: "#d97706", RESERVED: "#2563eb", CLEANING: "#78716c" };
export default function FloorPlan({ tables, orders, onSelect, selectedId }: { tables: any[]; orders: any[]; onSelect?: (t: any) => void; selectedId?: string }) {
  const [mode, setMode] = useState("2D");
  const [layer, setLayer] = useState("Tables");
  const orderByTable = useMemo(() => {
    const m: Record<string, any> = {};
    for (const o of orders) if (o.tableId && ["CONFIRMED","PREPARING","READY","SERVED"].includes(o.status)) m[o.tableId] = o;
    return m;
  }, [orders]);
  const dim = (t: any) => {
    if (layer === "Live Orders") return !orderByTable[t.id];
    if (layer === "Cleaning") return t.status !== "CLEANING";
    if (layer === "Staff") return t.status !== "OCCUPIED";
    return false;
  };
  if (tables.length === 0) return <div className="rounded-2xl border border-dashed border-amber-900/20 dark:border-white/15 p-8 text-center text-sm opacity-70">No tables yet. Add your first table in Tables &amp; Floor — it will appear here, in POS and on the customer order page.</div>;
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <Pills options={["Tables", "Live Orders", "Staff", "Cleaning"]} value={layer} onChange={setLayer} />
        <div className="flex overflow-hidden rounded-full border border-amber-900/15 dark:border-white/15">
          {["2D", "3D"].map(m => <button key={m} onClick={() => setMode(m)} className={`px-4 py-1.5 text-xs font-bold ${mode === m ? "bg-amber-600 text-white" : "bg-white dark:bg-white/10"}`}>{m}</button>)}
        </div>
      </div>
      {mode === "3D" ? (
        <div className="overflow-hidden rounded-2xl bg-[#2a1c11]"><Floor3D tables={tables} dimIds={tables.filter(dim).map(t => t.id)} onSelect={onSelect} selectedId={selectedId} /></div>
      ) : (
        <div className="relative h-72 overflow-hidden rounded-2xl border border-amber-900/10 bg-[linear-gradient(#00000008_1px,transparent_1px),linear-gradient(90deg,#00000008_1px,transparent_1px)] bg-[size:28px_28px] dark:bg-white/5">
          <span className="absolute left-3 top-2 text-[11px] font-bold uppercase tracking-wide opacity-50">Kitchen →</span>
          <span className="absolute bottom-2 right-3 text-[11px] font-bold uppercase tracking-wide opacity-50">Entrance</span>
          {tables.map(t => (
            <button key={t.id} onClick={() => onSelect?.(t)} title={`${t.name} · ${t.seats} seats · ${t.status}`}
              className={`absolute flex -translate-x-1/2 -translate-y-1/2 flex-col items-center justify-center rounded-2xl border-2 text-white shadow transition hover:scale-105 ${selectedId === t.id ? "ring-4 ring-amber-400" : ""} ${dim(t) ? "opacity-25" : ""}`}
              style={{ left: `${t.posX}%`, top: `${t.posY}%`, width: t.seats >= 8 ? 76 : t.seats >= 6 ? 64 : 52, height: t.seats >= 8 ? 56 : 46, background: tableColor[t.status], borderColor: "rgba(255,255,255,.6)" }}>
              <span className="text-xs font-bold leading-none">{t.name}</span>
              <span className="text-[10px] opacity-90">{t.seats} seats</span>
              {layer === "Live Orders" && orderByTable[t.id] && <span className="text-[9px] font-bold">{orderByTable[t.id].number.slice(-4)}</span>}
            </button>
          ))}
        </div>
      )}
      <div className="mt-3 flex flex-wrap gap-2">{["AVAILABLE","OCCUPIED","RESERVED","CLEANING"].map(s => <Pill key={s} value={s} />)}</div>
    </div>
  );
}
export function useNow(intervalMs = 30000) {
  const [, setTick] = useState(0);
  const ref = useRef<ReturnType<typeof setInterval> | null>(null);
  if (typeof window !== "undefined" && !ref.current) ref.current = setInterval(() => setTick(t => t + 1), intervalMs);
  return Date.now();
}
