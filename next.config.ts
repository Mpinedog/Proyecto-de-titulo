import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactCompiler: true,
  serverExternalPackages: ["@prisma/client", ".prisma/client", "@anthropic-ai/sdk"],
};

export default nextConfig;
