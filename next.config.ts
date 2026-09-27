import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactCompiler: true,
  serverExternalPackages: ["@prisma/client", ".prisma/client", "@anthropic-ai/sdk"],
  // 26-sep-2026: las pruebas y pautas ya no están en public/ (ver
  // src/lib/storage.ts). Las URLs "/uploads/..." guardadas en la base se
  // atienden en /api/files/..., que verifica sesión y permisos. "beforeFiles"
  // para que ningún archivo que quede en public/uploads/ se sirva directo.
  async rewrites() {
    return {
      beforeFiles: [{ source: "/uploads/:path*", destination: "/api/files/:path*" }],
      afterFiles: [],
      fallback: [],
    };
  },
};

export default nextConfig;
