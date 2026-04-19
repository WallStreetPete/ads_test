/** @type {import('next').NextConfig} */
const apiBase = process.env.STUDIO_API ?? "http://localhost:4000";
export default {
  async rewrites() {
    return [
      { source: "/api/:path*", destination: `${apiBase}/api/:path*` },
      { source: "/files/:path*", destination: `${apiBase}/files/:path*` },
    ];
  },
};
