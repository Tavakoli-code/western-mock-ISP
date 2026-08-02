import type { RequestHandler } from "express";

export const requireProviderApiKey: RequestHandler = (req, res, next) => {
  const expected = process.env.PROVIDER_API_KEY?.trim();

  if (!expected) {
    return next();
  }

  const received = req.header("x-api-key")?.trim();

  if (received !== expected) {
    return res.status(401).json({
      success: false,
      code: "INVALID_API_KEY",
      message: "Invalid or missing provider API key",
      data: null,
    });
  }

  return next();
};
