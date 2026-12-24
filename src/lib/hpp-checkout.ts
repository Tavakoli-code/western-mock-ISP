import { Prisma, type IspHppCheckout } from "@prisma/client";
import { randomUUID } from "node:crypto";

import { hppConfig, hppRequest } from "./hpp";
import { HttpError } from "./http-error";
import { prisma } from "./prisma";
import { optionalDate, optionalString } from "./values";

export const payableStatuses = ["unpaid", "overdue"] as const;
const unsuccessful = new Set(["failed", "declined", "expired", "voided", "cancelled", "canceled"]);
const successful = new Set(["captured", "succeeded", "success", "approved"]);

export async function checkCheckout(checkout: IspHppCheckout): Promise<string> {
  if (checkout.status !== "pending" || !checkout.paymentId) return checkout.status;

  const paymentId = checkout.paymentId;
  const result = await hppRequest(`/sessions/payments/${encodeURIComponent(paymentId)}/status`);
  const status = optionalString(result.status)?.toLowerCase();
  if (result.paymentId !== paymentId || !status) {
    throw new HttpError(502, "HPP_INVALID_STATUS", "The gateway returned an invalid payment status.");
  }
  if (unsuccessful.has(status)) {
    await prisma.ispHppCheckout.updateMany({
      where: { id: checkout.id, status: "pending" },
      data: { status: "closed" },
    });
    return "closed";
  }
  if (!successful.has(status)) return "pending";

  const amount = optionalString(result.amount);
  if (!amount || !/^\d+(\.\d+)?$/.test(amount) ||
      !checkout.amount.equals(new Prisma.Decimal(amount)) || result.currency !== checkout.currency) {
    throw new HttpError(409, "HPP_PAYMENT_MISMATCH", "The captured payment does not match the bill.");
  }
  const paidAt = optionalDate(result.dateTime) ?? new Date();
  await prisma.$transaction(async (tx) => {
    const claimed = await tx.ispHppCheckout.updateMany({
      where: { id: checkout.id, status: "pending" },
      data: { status: "paid" },
    });
    if (!claimed.count) {
      const current = await tx.ispHppCheckout.findUnique({ where: { id: checkout.id } });
      if (current?.status === "paid") return;
      throw new HttpError(409, "HPP_CHECKOUT_CHANGED", "The checkout changed during confirmation.");
    }

    const bill = await tx.ispBill.findUniqueOrThrow({ where: { id: checkout.billId } });
    const updated = await tx.ispBill.updateMany({
      where: {
        id: bill.id,
        status: { in: [...payableStatuses] },
        amount: checkout.amount,
        currency: checkout.currency,
      },
      data: { status: "paid", paidAt },
    });
    if (!updated.count) {
      throw new HttpError(409, "HPP_BILL_CHANGED", "The gateway captured payment, but the bill changed. Contact the administrator.");
    }

    await tx.ispPayment.create({
      data: {
        customerId: bill.customerId,
        billId: bill.id,
        paymentIntentId: checkout.id,
        providerPaymentRef: `WISP-HPP-${checkout.id}`,
        amount: checkout.amount,
        currency: checkout.currency,
        gateway: "shafafhub_hpp",
        gatewayReference: optionalString(result.providerReference) ?? paymentId,
        paidAt,
        requestPayload: { source: "shafafhub_hpp", paymentId, status },
      },
    });
  });
  return "paid";
}

export async function startCheckout(customerId: string, billId: string) {
  const { app, web, webhookSecret } = hppConfig();
  const bill = await prisma.ispBill.findFirst({
    where: { id: billId, customerId, status: { in: [...payableStatuses] } },
  });
  if (!bill) throw new HttpError(404, "BILL_NOT_PAYABLE", "This bill is not available for payment.");
  const amount = bill.amount.toNumber();
  if (amount <= 0 || !bill.amount.equals(new Prisma.Decimal(String(amount)))) {
    throw new HttpError(400, "HPP_INVALID_AMOUNT", "The bill amount cannot be sent to hosted checkout.");
  }

  await prisma.ispHppCheckout.createMany({
    data: { billId, amount: bill.amount, currency: bill.currency },
    skipDuplicates: true,
  });
  let checkout = await prisma.ispHppCheckout.findUniqueOrThrow({ where: { billId } });
  if (checkout.paymentId && checkout.status === "pending") {
    await checkCheckout(checkout);
    checkout = await prisma.ispHppCheckout.findUniqueOrThrow({ where: { billId } });
  }

  if (checkout.status === "closed") {
    await prisma.ispHppCheckout.updateMany({
      where: { id: checkout.id, status: "closed" },
      data: {
        id: randomUUID(), status: "pending", paymentId: null, redirectUrl: null,
        amount: bill.amount, currency: bill.currency,
      },
    });
    checkout = await prisma.ispHppCheckout.findUniqueOrThrow({ where: { billId } });
  }
  if (checkout.status === "paid") return null;
  if (!checkout.amount.equals(bill.amount) || checkout.currency !== bill.currency) {
    throw new HttpError(409, "HPP_BILL_CHANGED", "The bill amount changed during checkout.");
  }
  if (checkout.redirectUrl) return checkout.redirectUrl;

  const returnUrl = `${app}/customer/return?reference=${checkout.id}`;
  const session = await hppRequest("/sessions", {
    amount,
    currency: checkout.currency,
    reference: checkout.id,
    description: `Western ISP bill ${bill.billNumber}`,
    merchantDisplayName: "Western ISP",
    returnUrl,
    returnUrlSuccess: returnUrl,
    returnUrlFailure: returnUrl,
    returnUrlCancel: returnUrl,
    ...(webhookSecret && { callbackUrl: `${app}/api/hpp/webhook`, callbackSecret: webhookSecret }),
  }, checkout.id);

  const paymentId = optionalString(session.paymentId);
  const token = optionalString(session.sessionToken);
  const redirect = optionalString(session.redirectUrl) ?? (token && `${web}/hpp/${encodeURIComponent(token)}`);
  if (!paymentId || !redirect) {
    throw new HttpError(502, "HPP_INVALID_SESSION", "The gateway returned an incomplete checkout session.");
  }
  const target = new URL(redirect, web);
  if (target.origin !== new URL(web).origin || target.username || target.password) {
    throw new HttpError(502, "HPP_INVALID_REDIRECT", "The gateway returned an unexpected checkout address.");
  }

  const saved = await prisma.ispHppCheckout.updateMany({
    where: { id: checkout.id, paymentId: null, status: "pending" },
    data: { paymentId, redirectUrl: target.href },
  });
  if (saved.count) return target.href;

  const current = await prisma.ispHppCheckout.findUnique({ where: { id: checkout.id } });
  return current?.status === "pending" ? current.redirectUrl : null;
}
