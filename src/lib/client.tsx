"use client";
import { createContext, useContext, useCallback, useEffect, useRef, useState, ReactNode } from "react";
import { useRouter } from "next/navigation";
import { setActiveCurrency } from "./currency";
/* eslint-disable @typescript-eslint/no-explicit-any */
export type Data = any;
type ActOpts = { optimistic?: (data: Data) => Data };
type Ctx = { data: Data | null; loading: boolean; error: string; refresh: () => Promise<void>; act: (action: string, payload?: any, opts?: ActOpts) => Promise<any>; toast: (msg: string, ok?: boolean) => void; dark: boolean; setDark: (d: boolean) => void;
  branchId: string; setBranchId: (id: string) => void };
/* Branch selector helpers: "ALL" = every branch (viewing). Rows with no
   branchId are legacy/main-branch rows. Menu items with no branchId are
   sold at every branch. */
export const inBranch = (row: any, branchId: string, mainId?: string | null) =>
  branchId === "ALL" || !row?.branchId || row.branchId === branchId || (!row?.branchId && branchId === mainId);
export const menuInBranch = (item: any, branchId: string) =>
  branchId === "ALL" || !item?.branchId || item.branchId === branchId;
const AppCtx = createContext<Ctx | null>(null);
export const useApp = () => { const c = useContext(AppCtx); if (!c) throw new Error("useApp outside provider"); return c; };

/* Module-level bootstrap cache: survives provider remounts, so switching
   admin tabs renders instantly from cache (no skeleton flash) while a
   silent background refresh keeps data fresh. Skeleton = first load only. */
let cachedData: Data | null = null;
async function safeJson(r: Response): Promise<any> { const t = await r.text().catch(() => ""); if (!t) return {}; try { return JSON.parse(t); } catch { return {}; } }
export function clearAppCache() { cachedData = null; }

export function AppProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [data, setData] = useState<Data | null>(cachedData);
  const [loading, setLoading] = useState(!cachedData);
  const [error, setError] = useState("");
  const [dark, setDarkState] = useState(false);
  const [branchId, setBranchIdState] = useState<string>(() => {
    try { return localStorage.getItem("rh-branch") || ""; } catch { return ""; }
  });
  const setBranchId = useCallback((id: string) => {
    setBranchIdState(id);
    try { localStorage.setItem("rh-branch", id); } catch { /* ignore */ }
  }, []);
  const [toasts, setToasts] = useState<{ id: number; msg: string; ok: boolean }[]>([]);
  const inFlight = useRef(false);
  const epoch = useRef(0); // bumped by mutations so stale polls never overwrite optimistic UI
  const toast = useCallback((msg: string, ok = true) => {
    const id = Date.now() + Math.random();
    setToasts(t => [...t, { id, msg, ok }]);
    setTimeout(() => setToasts(t => t.filter(x => x.id !== id)), 3800);
  }, []);
  const setDark = (d: boolean) => { setDarkState(d); document.documentElement.classList.toggle("dark", d); localStorage.setItem("rh-theme", d ? "dark" : "light"); };
  useEffect(() => { const d = localStorage.getItem("rh-theme") === "dark"; setDarkState(d); document.documentElement.classList.toggle("dark", d); }, []);
  const refresh = useCallback(async () => {
    if (inFlight.current) return; // polls/navigation never pile up
    inFlight.current = true;
    const myEpoch = epoch.current;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 12000); // never hang on skeleton
    try {
      const r = await fetch("/api/bootstrap", { cache: "no-store", signal: ctrl.signal });
      if (r.status === 401) { clearAppCache(); setData(null); router.replace("/admin/login"); return; }
      const j = await safeJson(r);
      if (!r.ok || !j || !j.user) throw new Error(j?.error || "Failed to load data — please retry.");
      if (epoch.current !== myEpoch) { inFlight.current = false; return refresh(); } // mutation landed mid-fetch: refetch fresh
      setActiveCurrency(j.setting?.currency);
      cachedData = j; setData(j); setError("");
    } catch (e) {
      const msg = e instanceof Error && e.name === "AbortError"
        ? "Loading timed out — please check your connection and retry."
        : e instanceof Error ? e.message : "Failed to load";
      setError(msg);
    } finally { clearTimeout(timer); inFlight.current = false; setLoading(false); }
  }, [router]);
  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => {
    const branches = data?.branches || [];
    if (!branches.length) return;
    if (branchId === "ALL") return;
    if (!branches.some((b: any) => b.id === branchId && b.isActive)) {
      const main = branches.find((b: any) => b.isMain) || branches[0];
      if (main) setBranchId(main.id);
    }
  }, [data, branchId, setBranchId]);
  // Live updates: online orders / kitchen changes appear without manual refresh.
  useEffect(() => { const t = setInterval(() => { if (!document.hidden) refresh(); }, 9000); return () => clearInterval(t); }, [refresh]);
  const act = useCallback(async (action: string, payload: any = {}, opts?: ActOpts) => {
    // Optimistic UI: key clicks update the screen instantly; the server
    // round-trip + background refresh confirm it without blocking.
    epoch.current++;
    const snapshot = cachedData;
    if (opts?.optimistic && cachedData) {
      try { const next = opts.optimistic(cachedData); cachedData = next; setData(next); } catch { /* optimistic is best-effort */ }
    }
    try {
      const r = await fetch("/api/actions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, payload }) });
      const j = await safeJson(r);
      if (!r.ok) throw new Error(j.error || "Something went wrong — please try again.");
      void refresh(); // background, never blocks the click
      return j;
    } catch (e) {
      if (opts?.optimistic && snapshot) { cachedData = snapshot; setData(snapshot); }
      const m = e instanceof Error ? e.message : "Something went wrong — please try again.";
      toast(m, false);
      void refresh();
      throw e instanceof Error ? e : new Error(m);
    }
  }, [refresh, toast]);
  return (
    <AppCtx.Provider value={{ data, loading, error, refresh, act, toast, dark, setDark, branchId, setBranchId }}>
      {children}
      <div className="fixed bottom-4 right-4 z-[100] flex flex-col gap-2 max-w-[90vw]">
        {toasts.map(t => (
          <div key={t.id} className={`rounded-xl px-4 py-3 text-sm shadow-lg text-white ${t.ok ? "bg-emerald-700" : "bg-red-700"}`}>{t.msg}</div>
        ))}
      </div>
    </AppCtx.Provider>
  );
}
