"use client";
import { createContext, useContext, useCallback, useEffect, useState, ReactNode } from "react";
import { useRouter } from "next/navigation";
/* eslint-disable @typescript-eslint/no-explicit-any */
export type Data = any;
type Ctx = { data: Data | null; loading: boolean; error: string; refresh: () => Promise<void>; act: (action: string, payload?: any) => Promise<any>; toast: (msg: string, ok?: boolean) => void; dark: boolean; setDark: (d: boolean) => void };
const AppCtx = createContext<Ctx | null>(null);
export const useApp = () => { const c = useContext(AppCtx); if (!c) throw new Error("useApp outside provider"); return c; };

export function AppProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [dark, setDarkState] = useState(false);
  const [toasts, setToasts] = useState<{ id: number; msg: string; ok: boolean }[]>([]);
  const toast = useCallback((msg: string, ok = true) => {
    const id = Date.now() + Math.random();
    setToasts(t => [...t, { id, msg, ok }]);
    setTimeout(() => setToasts(t => t.filter(x => x.id !== id)), 3800);
  }, []);
  const setDark = (d: boolean) => { setDarkState(d); document.documentElement.classList.toggle("dark", d); localStorage.setItem("rh-theme", d ? "dark" : "light"); };
  useEffect(() => { const d = localStorage.getItem("rh-theme") === "dark"; setDarkState(d); document.documentElement.classList.toggle("dark", d); }, []);
  const refresh = useCallback(async () => {
    try {
      const r = await fetch("/api/bootstrap", { cache: "no-store" });
      if (r.status === 401) { router.replace("/login"); return; }
      if (!r.ok) throw new Error("Failed to load data");
      setData(await r.json()); setError("");
    } catch (e) { setError(e instanceof Error ? e.message : "Failed to load"); }
    finally { setLoading(false); }
  }, [router]);
  useEffect(() => { refresh(); }, [refresh]);
  // Live updates: online orders / kitchen changes appear without manual refresh.
  useEffect(() => { const t = setInterval(() => { if (!document.hidden) refresh(); }, 5000); return () => clearInterval(t); }, [refresh]);
  const act = useCallback(async (action: string, payload: any = {}) => {
    const r = await fetch("/api/actions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, payload }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { toast(j.error || "Something went wrong", false); throw new Error(j.error || "Failed"); }
    await refresh();
    return j;
  }, [refresh, toast]);
  return (
    <AppCtx.Provider value={{ data, loading, error, refresh, act, toast, dark, setDark }}>
      {children}
      <div className="fixed bottom-4 right-4 z-[100] flex flex-col gap-2 max-w-[90vw]">
        {toasts.map(t => (
          <div key={t.id} className={`rounded-xl px-4 py-3 text-sm shadow-lg text-white ${t.ok ? "bg-emerald-700" : "bg-red-700"}`}>{t.msg}</div>
        ))}
      </div>
    </AppCtx.Provider>
  );
}
export const ROLE_ACCESS: Record<string, string[]> = {
  OWNER: ["dashboard","pos","orders","kitchen","menu","tables","customers","inventory","staff","payments","reports","notifications","settings"],
  MANAGER: ["dashboard","pos","orders","kitchen","menu","tables","customers","inventory","staff","payments","reports","notifications","settings"],
  CASHIER: ["dashboard","pos","orders","tables","customers","payments","notifications"],
  KITCHEN: ["kitchen","orders","notifications"],
};
