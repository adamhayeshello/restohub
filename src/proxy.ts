import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

// /admin is the staff area: without a session cookie, go to login first.
// (Cookie validity + role permissions are enforced by the APIs/shell.)
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (pathname === "/admin/login") return NextResponse.next();
  if (!request.cookies.get("rh_session")?.value) {
    return NextResponse.redirect(new URL("/admin/login", request.url));
  }
  return NextResponse.next();
}
export const config = { matcher: "/admin/:path*" };
