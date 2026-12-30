import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async redirects() {
    const modules = ["pos","orders","kitchen","menu","tables","customers","inventory","staff","payments","reports","notifications","settings"];
    return [
      { source: "/order", destination: "/", permanent: false },
      { source: "/login", destination: "/admin/login", permanent: false },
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
