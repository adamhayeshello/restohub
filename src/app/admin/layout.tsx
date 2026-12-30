"use client";
import { ReactNode } from "react";
import { usePathname } from "next/navigation";
import Wrap from "@/components/wrap";

/* Shared admin layout: AppProvider + Shell mount ONCE and persist across
   tab switches, so navigation renders instantly from cached bootstrap
   data instead of remounting per page and flashing skeleton cards.
   Login stays outside the shell/provider. */
export default function AdminLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  if (pathname === "/admin/login") return <>{children}</>;
  return <Wrap>{children}</Wrap>;
}
