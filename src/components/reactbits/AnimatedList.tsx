"use client";
// React Bits style AnimatedList (manual copy-in adaptation, TS-TW flavour)
import { ReactNode } from "react";
import { motion, AnimatePresence } from "framer-motion";
export default function AnimatedList({ children }: { children: ReactNode }) {
  return <div className="flex flex-col gap-2"><AnimatePresence initial={false}>{children}</AnimatePresence></div>;
}
export function AnimatedItem({ children, index = 0 }: { children: ReactNode; index?: number }) {
  return (
    <motion.div layout initial={{ opacity: 0, y: 14, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, x: -24 }}
      transition={{ duration: 0.35, delay: Math.min(index * 0.05, 0.4), ease: "easeOut" }}>{children}</motion.div>
  );
}
