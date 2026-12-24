import { createHash, createHmac, randomUUID } from "node:crypto";

import { HttpError } from "./http-error";
import { toRecord } from "./values";

export function hppConfig() {
  const secret = process.env.SHAFAFHUB_SECRET_KEY?.trim();
  const api = process.env.SHAFAFHUB_HPP_API_BASE_URL?.trim().replace(/\/$/, "");
  const web = process.env.SHAFAFHUB_HPP_WEB_URL?.trim().replace(/\/$/, "");
  const app = process.env.HPP_APP_URL?.trim().replace(/\/$/, "");
  if (!secret || !api || !web || !app) {
    throw new HttpError(503, "HPP_NOT_CONFIGURED", "Hosted checkout is not configured.");
  }

  for (const value of [api, web, app]) {
    const url = new URL(value);
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (url.username || url.password || url.search || url.hash ||
        (url.protocol !== "https:" && !(local && url.protocol === "http:"))) {
      throw new HttpError(503, "HPP_INVALID_URL", "Hosted checkout URLs must use HTTPS or loopback HTTP.");
    }
  }
  if (new URL(api).pathname !== "/hpp/api/v1" || new URL(app).pathname !== "/") {
    throw new HttpError(503, "HPP_INVALID_URL", "Check the HPP API path and the ISP app origin.");
  }

  return { secret, api, web, app, webhookSecret: process.env.SHAFAFHUB_WEBHOOK_SECRET?.trim() };
}

export async function hppRequest(path: string, body?: object, idempotencyKey?: string) {
  const { api, secret } = hppConfig();
  const method = body ? "POST" : "GET";
  const rawBody = body ? JSON.stringify(body) : "";
  const timestamp = new Date().toISOString();
  const hash = createHash("sha256").update(rawBody).digest("base64url");
  const message = [method, "/hpp/api/v1" + path, timestamp, hash].join("\n");
  const signature = createHmac("sha256", secret).update(message).digest("base64url");

  try {
    const response = await fetch(api + path, {
      method,
      body: body ? rawBody : undefined,
      redirect: "error",
      signal: AbortSignal.timeout(16_000),
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${secret}`,
        "X-Shafaf-Api-Key": secret,
        "X-Shafaf-Timestamp": timestamp,
        "X-Shafaf-Signature": signature,
        "X-Shafaf-Nonce": randomUUID(),
        ...(body && { "Content-Type": "application/json" }),
        ...(idempotencyKey && { "Idempotency-Key": idempotencyKey }),
      },
    });
    if (!response.ok) {
      console.warn(`[WESTERN_ISP] HPP ${method} returned HTTP ${response.status}`);
      throw new Error("HPP request failed");
    }
    return toRecord(await response.json());
  } catch {
    throw new HttpError(502, "HPP_UNAVAILABLE", "ShafafHub could not confirm the request. Try again shortly.");
  }
}
