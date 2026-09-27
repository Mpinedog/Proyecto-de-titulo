import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactCompiler: true,
  serverExternalPackages: ["@prisma/client", ".prisma/client", "@anthropic-ai/sdk"],
  // 26-sep-2026: las pruebas y pautas ya no están en public/ (ver
  // src/lib/storage.ts). Las URLs "/uploads/..." guardadas en la base se
  // atienden en /api/files/..., que verifica sesión y permisos. "beforeFiles"
  // para que ningún archivo que quede en public/uploads/ se sirva directo.
  // 27-sep-2026: el panel dejó de estar bajo /dashboard (grupo de rutas
  // src/app/(panel)/). Las URLs viejas redirigen a las nuevas para no romper
  // enlaces ni marcadores. Las más específicas van primero.
  async redirects() {
    return [
      { source: "/dashboard", destination: "/inicio", permanent: false },
      { source: "/dashboard/resultados/:path*", destination: "/entregas/:path*", permanent: false },
      { source: "/dashboard/mis-examenes", destination: "/entregas", permanent: false },
      { source: "/dashboard/nuevo-escaneo", destination: "/cursos", permanent: false },
      { source: "/dashboard/evaluaciones/:id/auditar/:submissionId", destination: "/evaluaciones/:id/revisar/:submissionId", permanent: false },
      { source: "/dashboard/:path*", destination: "/:path*", permanent: false },
    ];
  },
  async rewrites() {
    return {
      beforeFiles: [{ source: "/uploads/:path*", destination: "/api/files/:path*" }],
      afterFiles: [],
      fallback: [],
    };
  },
};

export default nextConfig;
