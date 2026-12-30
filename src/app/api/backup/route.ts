import { NextRequest, NextResponse } from "next/server";
import { db, RID, withBatch, exportTables, replaceTables } from "@/lib/db";
import { ensureSeed } from "@/lib/seed";
import { currentUser } from "@/lib/auth";
/* eslint-disable @typescript-eslint/no-explicit-any */
// Super Admin only: full JSON backup export + restore.
export async function GET() {
  try {
    await ensureSeed();
    const user = await currentUser();
    if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
    if (!user.isSuperAdmin) return NextResponse.json({ error: "Only Super Admin can export a backup." }, { status: 403 });
    await withBatch(async () => {
      await db.activityLog.create({ data: { restaurantId: RID, actorName: user.name, action: "BACKUP_EXPORT", detail: "Full JSON backup exported" } });
    }).catch(() => null);
    const tables = await exportTables();
    const body = JSON.stringify({ app: "RestoHub", version: 1, exportedAt: new Date().toISOString(), tables }, null, 2);
    const date = new Date().toISOString().slice(0, 10);
    return new NextResponse(body, {
      headers: {
        "Content-Type": "application/json",
        "Content-Disposition": `attachment; filename="restohub-backup-${date}.json"`,
      },
    });
  } catch (e) {
    console.error("backup export failed", e);
    return NextResponse.json({ error: "Backup export failed — please retry." }, { status: 500 });
  }
}
export async function POST(req: NextRequest) {
  try {
    await ensureSeed();
    const user = await currentUser();
    if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
    if (!user.isSuperAdmin) return NextResponse.json({ error: "Only Super Admin can restore a backup." }, { status: 403 });
    const body = await req.json().catch(() => null);
    if (!body || body.app !== "RestoHub" || !body.tables || typeof body.tables !== "object")
      return NextResponse.json({ error: "This file is not a RestoHub backup." }, { status: 400 });
    if (body.confirm !== true)
      return NextResponse.json({ error: "Restore needs explicit confirmation." }, { status: 400 });
    const tables = body.tables;
    for (const required of ["user", "setting", "order", "menuItem", "diningTable"])
      if (!Array.isArray(tables[required]))
        return NextResponse.json({ error: `Backup is missing the ${required} table — restore cancelled, nothing changed.` }, { status: 400 });
    if (!tables.user.some((u: any) => u.email === user.email))
      return NextResponse.json({ error: "This backup does not contain your Super Admin account — restore cancelled so you are not locked out." }, { status: 400 });
    await withBatch(async () => {
      replaceTables(tables);
      await db.activityLog.create({ data: { restaurantId: RID, actorName: user.name, action: "BACKUP_IMPORT", detail: "Data restored from backup exported " + (body.exportedAt || "unknown date") } });
    });
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("backup import failed", e);
    return NextResponse.json({ error: "Restore failed — your current data was not changed. Please retry." }, { status: 500 });
  }
}
