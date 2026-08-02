import "dotenv/config";

import { app } from "./app";
import { prisma } from "./lib/prisma";

const port = Number(process.env.PORT ?? "3000");
const host = "0.0.0.0";

if (
  process.env.NODE_ENV === "production" &&
  (!process.env.ADMIN_PASSWORD || process.env.ADMIN_PASSWORD === "change-me-now")
) {
  console.warn("[WESTERN_ISP] Set a strong ADMIN_PASSWORD before exposing the admin UI.");
}

const server = app.listen(port, host, () => {
  console.log(`Western ISP mock provider listening on http://${host}:${port}`);
  console.log(`Admin UI: http://localhost:${port}/admin`);
});

async function shutdown(signal: string) {
  console.log(`[WESTERN_ISP] Received ${signal}; shutting down.`);
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
}

process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
