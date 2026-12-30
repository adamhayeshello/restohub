import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV === "development";
/* CSP kept compatible with this app: Next.js needs inline scripts/styles
   (hydration + styled-jsx/Tailwind), menu photos may be data:/blob:
   previews or https: URLs (Vercel Blob), uploads preview via blob:.
   'unsafe-eval' + ws: are dev-only (Turbopack HMR); production stays
   eval-free. No external script/style/font origins are used (Geist is
   self-hosted by next/font), so everything else locks to 'self'. */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  `connect-src 'self'${isDev ? " ws: wss:" : ""}`,
  "media-src 'self' data: blob: https:",
  "worker-src 'self' blob:",
  "frame-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const nextConfig: NextConfig = {
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), browsing-topics=()" },
          { key: "Content-Security-Policy", value: csp },
        ],
      },
    ];
  },
  async redirects() {
    const modules = ["pos","orders","kitchen","menu","customers","inventory","staff","payments","reports","notifications","settings","cash","expenses","purchases","reservations","delivery","offers"];
    return [
      { source: "/order", destination: "/", permanent: false },
      { source: "/login", destination: "/admin/login", permanent: false },
      { source: "/tables", destination: "/admin#tables", permanent: false },
      { source: "/admin/tables", destination: "/admin#tables", permanent: false },
      ...modules.map(m => ({ source: "/" + m, destination: "/admin/" + m, permanent: false })),
    ];
  },
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
