"use client";
import { ReactNode } from "react";
import { AppProvider } from "@/lib/client";
import Shell from "./shell";
export default function Wrap({ children }: { children: ReactNode }) {
  return <AppProvider><Shell>{children}</Shell></AppProvider>;
}
