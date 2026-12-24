import { createHmac, timingSafeEqual } from "node:crypto";
import express, { Router } from "express";

import { asyncHandler } from "../lib/async-handler";
import { checkCheckout } from "../lib/hpp-checkout";
import { HttpError } from "../lib/http-error";
import { prisma } from "../lib/prisma";
import { toRecord, uuidPattern } from "../lib/values";

export const hppWebhookRouter = Router();
const terminalEvents = new Set(["payment.captured", "payment.failed", "payment.voided", "payment.expired"]);

hppWebhookRouter.post("/", express.raw({ type: "application/json", limit: "64kb" }), asyncHandler(async (req, res) => {
  const secret = process.env.SHAFAFHUB_WEBHOOK_SECRET?.trim();
  if (!secret) throw new HttpError(503, "HPP_WEBHOOK_DISABLED", "HPP webhook is not configured.");

  const parts = (req.get("x-shafaf-signature") ?? "").split(",").map((part) => part.trim());
  const timestamp = parts.find((part) => /^t=\d+$/.test(part))?.slice(2);
  const signature = parts.find((part) => /^v1=[0-9a-f]{64}$/i.test(part))?.slice(3);
  if (!timestamp || !signature || !Buffer.isBuffer(req.body) ||
      Math.abs(Math.floor(Date.now() / 1000) - Number(timestamp)) > 300) {
    throw new HttpError(401, "INVALID_HPP_SIGNATURE", "Invalid HPP webhook signature.");
  }

  const expected = createHmac("sha256", secret).update(timestamp + ".").update(req.body).digest();
  if (!timingSafeEqual(expected, Buffer.from(signature, "hex"))) {
    throw new HttpError(401, "INVALID_HPP_SIGNATURE", "Invalid HPP webhook signature.");
  }

  let event;
  try {
    event = toRecord(JSON.parse(req.body.toString("utf8")));
  } catch {
    throw new HttpError(400, "INVALID_HPP_EVENT", "Invalid HPP webhook event.");
  }
  const data = toRecord(event.data);
  if (typeof event.type !== "string" || !terminalEvents.has(event.type) ||
      typeof data.paymentId !== "string" || !data.paymentId) {
    return res.sendStatus(204);
  }
  const checkout = await prisma.ispHppCheckout.findUnique({ where: { paymentId: data.paymentId } });
  if (!checkout && typeof data.reference === "string" && uuidPattern.test(data.reference)) {
    const creating = await prisma.ispHppCheckout.findFirst({
      where: { id: data.reference, status: "pending", paymentId: null },
    });
    if (creating) throw new HttpError(503, "HPP_CONFIRMATION_PENDING", "Checkout is still being created.");
  }
  if (checkout && await checkCheckout(checkout) === "pending") {
    throw new HttpError(503, "HPP_CONFIRMATION_PENDING", "Payment status is still pending.");
  }
  return res.sendStatus(204);
}));
