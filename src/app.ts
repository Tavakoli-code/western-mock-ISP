import cors from "cors";
import express, { type ErrorRequestHandler } from "express";
import path from "node:path";

import { HttpError } from "./lib/http-error";
import { requireAdminAuth } from "./middleware/basic-auth";
import { requireProviderApiKey } from "./middleware/provider-api-key";
import { adminRouter } from "./routes/admin.routes";
import { healthRouter } from "./routes/health.routes";
import { providerRouter } from "./routes/provider.routes";

import { customerRouter } from "./routes/customer.routes";
import { hppWebhookRouter } from "./routes/hpp-webhook.routes";

export const app = express();

app.disable("x-powered-by");
app.use(cors());
app.use("/api/hpp/webhook", hppWebhookRouter);
app.use(express.json({ limit: "1mb" }));

app.use((req, _res, next) => {
  console.log(`[WESTERN_ISP] ${req.method} ${req.path}`);
  next();
});

app.use(healthRouter);
app.use("/customer", customerRouter);
app.use("/api/v1", requireProviderApiKey, providerRouter);
app.use("/api/admin", requireAdminAuth, adminRouter);

const adminDirectory = path.resolve(process.cwd(), "public/admin");
app.use("/admin", requireAdminAuth, express.static(adminDirectory, { index: "index.html" }));

app.get("/", (_req, res) => {
  res.redirect("/admin");
});

app.use((_req, res) => {
  return res.status(404).json({
    success: false,
    code: "NOT_FOUND",
    message: "Route not found",
    data: null,
  });
});

const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  if (error instanceof HttpError) {
    return res.status(error.statusCode).json({
      success: false,
      code: error.code,
      message: error.message,
      details: error.details ?? null,
      data: null,
    });
  }

  console.error("[WESTERN_ISP_ERROR]", error);

  return res.status(500).json({
    success: false,
    code: "INTERNAL_SERVER_ERROR",
    message: "Unexpected server error",
    data: null,
  });
};

app.use(errorHandler);
