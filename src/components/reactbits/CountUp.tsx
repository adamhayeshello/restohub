"use client";
// React Bits style CountUp (manual copy-in adaptation, TS-TW flavour; registry in components.json)
import { useEffect, useRef, useState } from "react";
import { useInView, useMotionValue, useSpring } from "framer-motion";
export default function CountUp({ to, prefix = "", suffix = "", duration = 1.4 }: { to: number; prefix?: string; suffix?: string; duration?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true });
  const mv = useMotionValue(0);
  const spring = useSpring(mv, { duration: duration * 1000, bounce: 0 });
  const [text, setText] = useState("0");
  useEffect(() => { if (inView) mv.set(to); }, [inView, to, mv]);
  useEffect(() => spring.on("change", v => setText(Math.round(v).toLocaleString("en-PK"))), [spring]);
  return <span ref={ref}>{prefix}{text}{suffix}</span>;
}
