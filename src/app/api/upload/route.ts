import { NextRequest, NextResponse } from "next/server";
import { put } from "@vercel/blob";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { ensureSeed } from "@/lib/seed";
import { currentUser, hasModule, hasAction } from "@/lib/auth";

// Menu photo upload (admin only, menuEdit). Production: Vercel Blob
// (public, so the order page can display it). Local dev without a Blob
// token falls back to public/uploads. Type + size guarded.
const MAX_BYTES = 3 * 1024 * 1024;
const TYPES: Record<string, string> = {
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp",
};
export async function POST(req: NextRequest) {
  try {
    await ensureSeed();
    const user = await currentUser();
    if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
    if (!hasModule(user, "menu") || !hasAction(user, "menuEdit"))
      return NextResponse.json({ error: "Your role cannot edit the menu." }, { status: 403 });
    const form = await req.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof File)) return NextResponse.json({ error: "Choose an image file." }, { status: 400 });
    const ext = TYPES[file.type];
    if (!ext) return NextResponse.json({ error: "Only JPG, PNG or WebP images are allowed." }, { status: 400 });
    if (file.size === 0 || file.size > MAX_BYTES)
      return NextResponse.json({ error: "Image must be between 1 byte and 3 MB." }, { status: 400 });
    const name = `restohub/menu/${Date.now()}-${crypto.randomBytes(6).toString("hex")}.${ext}`;
    if (process.env.BLOB_READ_WRITE_TOKEN) {
      const blob = await put(name, file, { access: "public", contentType: file.type, addRandomSuffix: false });
      return NextResponse.json({ ok: true, url: blob.url });
    }
    const dir = path.join(process.cwd(), "public", "uploads", "menu");
    fs.mkdirSync(dir, { recursive: true });
    const localName = path.basename(name);
    fs.writeFileSync(path.join(dir, localName), Buffer.from(await file.arrayBuffer()));
    return NextResponse.json({ ok: true, url: "/uploads/menu/" + localName });
  } catch (e) {
    console.error("upload failed", e);
    return NextResponse.json({ error: "Upload failed — please try again, or paste an image URL instead." }, { status: 500 });
  }
}
