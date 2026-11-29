import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  compress: true,
  experimental: {
    optimizePackageImports: ["lucide-react", "recharts"],
  },
  // 本机 127.0.0.1:3000 常被其它项目占用，dev server 实际监听在 [::] / 0.0.0.0。
  // Next 16 默认只放行 localhost，不放行 [::1] / 127.0.0.1 的话，
  // 浏览器会拦截 /_next/* dev 资源，页面能出 SSR HTML 但客户端不 hydrate。
  allowedDevOrigins: ["localhost", "127.0.0.1", "[::1]"],
  async rewrites() {
    const apiUrl = process.env.API_URL;
    if (!apiUrl) {
      return [];
    }
    return [
      {
        source: "/api/:path*",
        destination: `${apiUrl}/api/:path*`,
      },
    ];
  },
};

export default nextConfig;
