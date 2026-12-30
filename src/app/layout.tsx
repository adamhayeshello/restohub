import type { Metadata } from "next";
import { Geist } from "next/font/google";
import "./globals.css";
const geist = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
export const metadata: Metadata = { title: "RestoHub — Restaurant Management", description: "RestoHub restaurant operations system: POS, kitchen, tables, payments, inventory and reports." };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en" className={`${geist.variable} h-full antialiased`} suppressHydrationWarning><body className="min-h-full">{children}</body></html>;
}
