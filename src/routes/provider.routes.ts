import {
  IspBillStatus,
  IspCustomerStatus,
  IspPaymentStatus,
  Prisma,
} from "@prisma/client";
import { Router } from "express";
import { createHash } from "node:crypto";

import { asyncHandler } from "../lib/async-handler";
import { HttpError } from "../lib/http-error";
import { prisma } from "../lib/prisma";
import {
  optionalDate,
  optionalString,
  requiredPositiveAmount,
  requiredString,
  toRecord,
} from "../lib/values";

export const providerRouter = Router();

function serializePayment(payment: {
  id: string;
  paymentIntentId: string;
  transactionId: string | null;
  providerPaymentRef: string;
  amount: Prisma.Decimal;
  currency: string;
  status: IspPaymentStatus;
  gateway: string | null;
  gatewayReference: string | null;
  paidAt: Date;
  createdAt: Date;
}) {
  return {
    id: payment.id,
    paymentIntentId: payment.paymentIntentId,
    transactionId: payment.transactionId,
    providerPaymentRef: payment.providerPaymentRef,
    amount: payment.amount.toFixed(2),
    currency: payment.currency,
    status: payment.status,
    gateway: payment.gateway,
    gatewayReference: payment.gatewayReference,
    paidAt: payment.paidAt.toISOString(),
    createdAt: payment.createdAt.toISOString(),
  };
}

providerRouter.get(
  "/customers/:customerId/bill",
  asyncHandler(async (req, res) => {
    const customerIdParam = req.params.customerId;

    const customerNumber = Array.isArray(customerIdParam)
      ? customerIdParam[0]?.trim()
      : customerIdParam?.trim();

    if (!customerNumber) {
      return res.status(400).json({
        success: false,
        code: "CUSTOMER_ID_REQUIRED",
        message: "Customer ID is required",
        data: null,
      });
    }

    const customer = await prisma.ispCustomer.findFirst({
      where: {
        customerNumber,
        deletedAt: null,
      },
      include: {
        bills: {
          where: {
            status: {
              in: [IspBillStatus.unpaid, IspBillStatus.overdue],
            },
          },
          orderBy: [{ issuedAt: "desc" }, { createdAt: "desc" }],
          take: 1,
        },
      },
    });

    if (!customer) {
      throw new HttpError(404, "CUSTOMER_NOT_FOUND", "Customer was not found");
    }

    if (customer.status !== IspCustomerStatus.active) {
      throw new HttpError(
        409,
        "CUSTOMER_NOT_ACTIVE",
        "Customer account is not active",
        {
          status: customer.status,
        },
      );
    }

    const bill = customer.bills[0];

    if (!bill) {
      throw new HttpError(
        404,
        "BILL_NOT_FOUND",
        "No outstanding bill was found",
      );
    }

    const effectiveStatus =
      bill.status === IspBillStatus.unpaid &&
      bill.dueDate.getTime() < Date.now()
        ? IspBillStatus.overdue
        : bill.status;

    return res.status(200).json({
      success: true,
      data: {
        customer: {
          customerId: customer.customerNumber,
          customerNumber: customer.customerNumber,
          fullName: customer.fullName,
          phone: customer.phone,
          email: customer.email,
          address: customer.address,
          status: customer.status,
          packageName: customer.packageName,
          bandwidthMbps: customer.bandwidthMbps,
        },
        bill: {
          billNumber: bill.billNumber,
          statementRef: bill.billNumber,
          period: bill.period,
          amount: bill.amount.toFixed(2),
          totalAmount: bill.amount.toFixed(2),
          currency: bill.currency,
          dueDate: bill.dueDate.toISOString(),
          issuedAt: bill.issuedAt.toISOString(),
          status: effectiveStatus,
          items: [
            {
              description: bill.description,
              amount: bill.amount.toFixed(2),
            },
          ],
        },
      },
    });
  }),
);

providerRouter.post(
  "/payments",
  asyncHandler(async (req, res) => {
    const body = toRecord(req.body);

    if (body.test === true) {
      return res.status(200).json({
        success: true,
        data: {
          providerPaymentRef: `WISP-HEALTH-${Date.now()}`,
          transactionId: optionalString(body.transactionId) ?? "HEALTH-CHECK",
          amount: optionalString(body.amount) ?? "100.00",
          currency: optionalString(body.currency) ?? "AFN",
          status: "test_accepted",
          mutated: false,
          acceptedAt: new Date().toISOString(),
        },
      });
    }

    const paymentObject = toRecord(body.payment);
    const billObject = toRecord(body.bill);
    const customerObject = toRecord(body.customer);
    const inquiryObject = toRecord(body.inquiry);

    const paymentIntentId = requiredString(
      body.paymentIntentId ?? paymentObject.paymentIntentId,
      "paymentIntentId",
    );
    const transactionId = optionalString(
      body.transactionId ?? paymentObject.transactionId,
    );
    const customerNumber = requiredString(
      body.customerNumber ??
        body.customerId ??
        customerObject.referenceValue ??
        inquiryObject.referenceValue,
      "customerNumber",
    );
    const billNumber = requiredString(
      body.billNumber ??
        body.statementRef ??
        billObject.billNumber ??
        billObject.statementRef,
      "billNumber",
    );
    const amount = requiredPositiveAmount(
      body.amount ?? billObject.amount ?? paymentObject.amount,
      "amount",
    );
    const currency = requiredString(
      body.currency ?? billObject.currency ?? paymentObject.currency,
      "currency",
    ).toUpperCase();
    const status = requiredString(
      body.status ?? paymentObject.status,
      "status",
    ).toLowerCase();
    const gateway = optionalString(body.gateway ?? paymentObject.gateway);
    const gatewayReference = optionalString(
      body.gatewayReference ?? paymentObject.gatewayReference,
    );
    const paidAt =
      optionalDate(body.paidAt ?? paymentObject.paidAt) ?? new Date();

    const successfulStatuses = new Set([
      "succeeded",
      "success",
      "paid",
      "captured",
      "approved",
    ]);

    if (!successfulStatuses.has(status)) {
      throw new HttpError(
        400,
        "PAYMENT_STATUS_NOT_SUCCESSFUL",
        "Payment status is not successful",
        {
          status,
        },
      );
    }

    const existingPayment = await prisma.ispPayment.findUnique({
      where: { paymentIntentId },
    });

    if (existingPayment) {
      return res.status(200).json({
        success: true,
        idempotent: true,
        data: serializePayment(existingPayment),
      });
    }

    const customer = await prisma.ispCustomer.findFirst({
      where: {
        customerNumber,
        deletedAt: null,
      },
    });

    if (!customer) {
      throw new HttpError(404, "CUSTOMER_NOT_FOUND", "Customer was not found");
    }

    const bill = await prisma.ispBill.findFirst({
      where: {
        customerId: customer.id,
        billNumber,
      },
    });

    if (!bill) {
      throw new HttpError(
        404,
        "BILL_NOT_FOUND",
        "Bill was not found for this customer",
      );
    }

    const receivedAmount = new Prisma.Decimal(amount);

    if (!bill.amount.equals(receivedAmount)) {
      throw new HttpError(
        400,
        "AMOUNT_MISMATCH",
        "Payment amount does not match bill amount",
        {
          expectedAmount: bill.amount.toFixed(2),
          receivedAmount: receivedAmount.toFixed(2),
        },
      );
    }

    if (bill.currency !== currency) {
      throw new HttpError(
        400,
        "CURRENCY_MISMATCH",
        "Payment currency does not match bill currency",
        {
          expectedCurrency: bill.currency,
          receivedCurrency: currency,
        },
      );
    }

    const providerPaymentRef = `WISP-PAY-${createHash("sha256")
      .update(paymentIntentId)
      .digest("hex")
      .slice(0, 20)
      .toUpperCase()}`;

    try {
      const payment = await prisma.$transaction(async (tx) => {
        const updated = await tx.ispBill.updateMany({
          where: { id: bill.id, status: { not: IspBillStatus.paid } },
          data: { status: IspBillStatus.paid, paidAt },
        });
        if (!updated.count) {
          throw new HttpError(409, "BILL_ALREADY_PAID", "Bill is already paid");
        }

        return tx.ispPayment.create({
          data: {
            customerId: customer.id,
            billId: bill.id,
            paymentIntentId,
            transactionId,
            providerPaymentRef,
            amount: receivedAmount,
            currency,
            status: IspPaymentStatus.accepted,
            gateway,
            gatewayReference,
            paidAt,
            requestPayload: body as Prisma.InputJsonObject,
          },
        });
      });

      return res.status(200).json({
        success: true,
        idempotent: false,
        data: serializePayment(payment),
      });
    } catch (error) {
      const duplicateReference =
        error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
      if (duplicateReference || (error instanceof HttpError && error.code === "BILL_ALREADY_PAID")) {
        const duplicate = await prisma.ispPayment.findUnique({
          where: { paymentIntentId },
        });

        if (duplicate) {
          return res.status(200).json({
            success: true,
            idempotent: true,
            data: serializePayment(duplicate),
          });
        }

        if (duplicateReference) {
          throw new HttpError(
            409,
            "PAYMENT_REFERENCE_EXISTS",
            "A provider payment already uses one of these references",
          );
        }
      }

      throw error;
    }
  }),
);
