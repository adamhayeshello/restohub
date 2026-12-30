import { redirect } from "next/navigation";
// Tables & Floor lives inside the Dashboard now — no separate page.
export default function TablesRedirect() { redirect("/admin#tables"); }
