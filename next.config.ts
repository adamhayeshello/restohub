import type { NextConfig } from "next";

const nextConfig: NextConfig = {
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
