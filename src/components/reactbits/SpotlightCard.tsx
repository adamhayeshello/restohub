"use client";
// React Bits style SpotlightCard (manual copy-in adaptation, TS-TW flavour)
import { useRef, useState, ReactNode } from "react";
export default function SpotlightCard({ children, className = "" }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x: -200, y: -200, o: 0 });
  return (
    <div ref={ref} className={"relative overflow-hidden " + className}
      onMouseMove={e => { const r = ref.current!.getBoundingClientRect(); setPos({ x: e.clientX - r.left, y: e.clientY - r.top, o: 1 }); }}
      onMouseLeave={() => setPos(p => ({ ...p, o: 0 }))}>
      <div className="pointer-events-none absolute inset-0 transition-opacity duration-300" style={{ opacity: pos.o, background: `radial-gradient(320px circle at ${pos.x}px ${pos.y}px, rgba(217,119,6,0.16), transparent 65%)` }} />
      <div className="relative">{children}</div>
    </div>
  );
}
