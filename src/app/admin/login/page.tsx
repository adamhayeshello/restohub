"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { motion } from "framer-motion";
import { UtensilsCrossed } from "lucide-react";
const schema = z.object({ email: z.string().trim().regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, "Enter a valid email"), password: z.string().min(1, "Password is required") });
type Form = z.infer<typeof schema>;
export default function LoginPage() {
  const router = useRouter();
  const [error, setError] = useState("");
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<Form>({ resolver: zodResolver(schema) });
  const onSubmit = async (v: Form) => {
    setError("");
    const r = await fetch("/api/auth", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(v) });
    const t = await r.text().catch(() => ""); let j: any = {}; try { j = t ? JSON.parse(t) : {}; } catch { j = {}; }
    if (!r.ok) { setError(j.error || "Login failed"); return; }
    const mods: string[] = j.user?.permissions?.modules || [];
    const first = ["dashboard","pos","orders","kitchen","menu","tables","customers","inventory","staff","payments","reports","notifications","settings"].find(m => mods.includes(m));
    router.replace(!first || first === "dashboard" ? "/admin" : "/admin/" + first);
  };
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#221610] p-4">
      <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="w-full max-w-md rounded-3xl bg-[#fffaf2] p-8 shadow-2xl">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-600 text-white"><UtensilsCrossed /></div>
          <div><h1 className="text-2xl font-bold">RestoHub</h1><p className="text-sm text-stone-500">Restaurant management system</p></div>
        </div>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div><label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-stone-500">Email</label>
            <input {...register("email")} type="text" inputMode="email" autoComplete="email" placeholder="owner@restohub.local" className="w-full rounded-xl border border-amber-900/15 px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-amber-500" />
            {errors.email && <p className="mt-1 text-xs text-red-600">{errors.email.message}</p>}</div>
          <div><label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-stone-500">Password</label>
            <input {...register("password")} type="password" autoComplete="current-password" placeholder="Your password" className="w-full rounded-xl border border-amber-900/15 px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-amber-500" />
            {errors.password && <p className="mt-1 text-xs text-red-600">{errors.password.message}</p>}</div>
          {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
          <button disabled={isSubmitting} className="w-full rounded-xl bg-amber-600 py-3 text-sm font-bold text-white hover:bg-amber-700 disabled:opacity-50">{isSubmitting ? "Signing in…" : "Sign in"}</button>
        </form>

        <p className="mt-5 rounded-xl bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-900">
          Local demo logins — Owner: owner@restohub.local / owner123 · Manager: manager@restohub.local / manager123 ·
          Cashier: cashier@restohub.local / cashier123 · Kitchen: kitchen@restohub.local / kitchen123
        </p>
      </motion.div>
    </div>
  );
}
