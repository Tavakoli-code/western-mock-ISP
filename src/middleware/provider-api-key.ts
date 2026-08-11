import type { RequestHandler } from "express";
import { createHash, timingSafeEqual } from "node:crypto";

import { prisma } from "../lib/prisma";

function hashApiKey(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function hashesMatch(receivedHash: string, expectedHash: string): boolean {
  const received = Buffer.from(receivedHash, "hex");
  const expected = Buffer.from(expectedHash, "hex");

  if (received.length !== expected.length) {
    return false;
  }

  return timingSafeEqual(received, expected);
}

export const requireProviderApiKey: RequestHandler = async (req, res, next) => {
  try {
    const setting = await prisma.providerApiKeySetting.findUnique({
      where: {
        id: "default",
      },
    });

    /*
     * Fail closed.
     *
     * Provider authentication must never be silently disabled
     * because configuration is missing.
     */
    if (!setting) {
      return res.status(503).json({
        success: false,
        code: "PROVIDER_API_KEY_NOT_CONFIGURED",
        message: "Provider API key authentication is not configured",
        data: null,
      });
    }

    const headerName = setting.headerName.trim();

    if (!headerName) {
      return res.status(503).json({
        success: false,
        code: "PROVIDER_API_KEY_HEADER_NOT_CONFIGURED",
        message: "Provider API key header is not configured",
        data: null,
      });
    }

    const receivedApiKey = req.header(headerName)?.trim();

    if (!receivedApiKey) {
      return res.status(401).json({
        success: false,
        code: "INVALID_API_KEY",
        message: "Invalid or missing provider API key",
        data: null,
      });
    }

    const receivedHash = hashApiKey(receivedApiKey);

    if (!hashesMatch(receivedHash, setting.apiKeyHash)) {
      return res.status(401).json({
        success: false,
        code: "INVALID_API_KEY",
        message: "Invalid or missing provider API key",
        data: null,
      });
    }

    return next();
  } catch (error) {
    return next(error);
  }
};
