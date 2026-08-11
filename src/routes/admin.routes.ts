import { IspBillStatus, IspCustomerStatus, Prisma } from "@prisma/client";
import { Router } from "express";

import { asyncHandler } from "../lib/async-handler";
import { HttpError } from "../lib/http-error";
import { prisma } from "../lib/prisma";
import {
  optionalDate,
  optionalInteger,
  optionalString,
  requiredDate,
  requiredPositiveAmount,
  requiredString,
  toRecord,
} from "../lib/values";
import { createHash } from "node:crypto";

export const adminRouter = Router();

const FORBIDDEN_API_KEY_HEADERS = new Set([
  "authorization",
  "host",
  "content-length",
  "connection",
  "transfer-encoding",
  "proxy-authorization",
  "proxy-authenticate",
  "upgrade",
]);

function hashApiKey(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function validateApiKeyHeaderName(value: string): string {
  const headerName = value.trim();

  if (!headerName) {
    throw new HttpError(
      400,
      "VALIDATION_ERROR",
      "API key header name is required",
      {
        field: "headerName",
      },
    );
  }

  /*
   * RFC-style HTTP token validation.
   *
   * Examples allowed:
   * X-API-Key
   * X-Western-API-Key
   */
  if (!/^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/.test(headerName)) {
    throw new HttpError(
      400,
      "VALIDATION_ERROR",
      "API key header name is invalid",
      {
        field: "headerName",
      },
    );
  }

  if (FORBIDDEN_API_KEY_HEADERS.has(headerName.toLowerCase())) {
    throw new HttpError(
      400,
      "API_KEY_HEADER_NOT_ALLOWED",
      "This header cannot be used for API key authentication",
      {
        field: "headerName",
      },
    );
  }

  return headerName;
}

function serializeBill(bill: {
  id: string;
  customerId: string;
  billNumber: string;
  period: string;
  description: string;
  amount: Prisma.Decimal;
  currency: string;
  status: IspBillStatus;
  issuedAt: Date;
  dueDate: Date;
  paidAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    ...bill,
    amount: bill.amount.toFixed(2),
    issuedAt: bill.issuedAt.toISOString(),
    dueDate: bill.dueDate.toISOString(),
    paidAt: bill.paidAt?.toISOString() ?? null,
    createdAt: bill.createdAt.toISOString(),
    updatedAt: bill.updatedAt.toISOString(),
  };
}

function serializeCustomer(customer: {
  id: string;
  customerNumber: string;
  fullName: string;
  phone: string;
  email: string | null;
  address: string | null;
  packageName: string;
  bandwidthMbps: number;
  status: IspCustomerStatus;
  createdAt: Date;
  updatedAt: Date;
  bills?: Array<Parameters<typeof serializeBill>[0]>;
}) {
  const latestBill = customer.bills?.[0];

  return {
    id: customer.id,
    customerNumber: customer.customerNumber,
    fullName: customer.fullName,
    phone: customer.phone,
    email: customer.email,
    address: customer.address,
    packageName: customer.packageName,
    bandwidthMbps: customer.bandwidthMbps,
    status: customer.status,
    createdAt: customer.createdAt.toISOString(),
    updatedAt: customer.updatedAt.toISOString(),
    bills: customer.bills?.map(serializeBill) ?? [],
    latestBill: latestBill ? serializeBill(latestBill) : null,
  };
}

function parseCustomerBody(
  body: unknown,
  existing?: {
    customerNumber: string;
    fullName: string;
    phone: string;
    email: string | null;
    address: string | null;
    packageName: string;
    bandwidthMbps: number;
    status: IspCustomerStatus;
  },
) {
  const input = toRecord(body);
  const bandwidth = optionalInteger(input.bandwidthMbps, "bandwidthMbps");
  const status = (optionalString(input.status) ??
    existing?.status ??
    IspCustomerStatus.active) as IspCustomerStatus;

  if (!Object.values(IspCustomerStatus).includes(status)) {
    throw new HttpError(400, "VALIDATION_ERROR", "status is invalid", {
      field: "status",
    });
  }

  return {
    customerNumber: requiredString(
      input.customerNumber ?? existing?.customerNumber,
      "customerNumber",
    ),
    fullName: requiredString(input.fullName ?? existing?.fullName, "fullName"),
    phone: requiredString(input.phone ?? existing?.phone, "phone"),
    email:
      input.email === undefined
        ? (existing?.email ?? null)
        : optionalString(input.email),
    address:
      input.address === undefined
        ? (existing?.address ?? null)
        : optionalString(input.address),
    packageName: requiredString(
      input.packageName ?? existing?.packageName,
      "packageName",
    ),
    bandwidthMbps: bandwidth ?? existing?.bandwidthMbps ?? 0,
    status,
  };
}

adminRouter.get(
  "/provider-api-key",
  asyncHandler(async (_req, res) => {
    const setting = await prisma.providerApiKeySetting.findUnique({
      where: {
        id: "default",
      },
    });

    if (!setting) {
      throw new HttpError(
        404,
        "PROVIDER_API_KEY_NOT_CONFIGURED",
        "Provider API key authentication is not configured",
      );
    }

    return res.json({
      success: true,
      data: {
        headerName: setting.headerName,
        apiKeyConfigured: Boolean(setting.apiKeyHash),
        apiKeyLast4: setting.apiKeyLast4,
        updatedAt: setting.updatedAt.toISOString(),
      },
    });
  }),
);

adminRouter.put(
  "/provider-api-key",
  asyncHandler(async (req, res) => {
    const body = toRecord(req.body);

    const existing = await prisma.providerApiKeySetting.findUnique({
      where: {
        id: "default",
      },
    });

    if (!existing) {
      throw new HttpError(
        404,
        "PROVIDER_API_KEY_NOT_CONFIGURED",
        "Provider API key authentication is not configured",
      );
    }

    const rawHeaderName = optionalString(body.headerName);
    const rawApiKey = optionalString(body.apiKey);

    if (!rawHeaderName && !rawApiKey) {
      throw new HttpError(
        400,
        "VALIDATION_ERROR",
        "Provide headerName or apiKey",
      );
    }

    const headerName = rawHeaderName
      ? validateApiKeyHeaderName(rawHeaderName)
      : existing.headerName;

    if (rawApiKey && rawApiKey.length < 12) {
      throw new HttpError(
        400,
        "VALIDATION_ERROR",
        "API key must contain at least 12 characters",
        {
          field: "apiKey",
        },
      );
    }

    const setting = await prisma.providerApiKeySetting.update({
      where: {
        id: "default",
      },
      data: {
        headerName,

        ...(rawApiKey
          ? {
              apiKeyHash: hashApiKey(rawApiKey),
              apiKeyLast4: rawApiKey.slice(-4),
            }
          : {}),
      },
    });

    return res.json({
      success: true,
      data: {
        headerName: setting.headerName,
        apiKeyConfigured: Boolean(setting.apiKeyHash),
        apiKeyLast4: setting.apiKeyLast4,
        updatedAt: setting.updatedAt.toISOString(),
      },
    });
  }),
);

adminRouter.get(
  "/customers",
  asyncHandler(async (req, res) => {
    const search = optionalString(req.query.search);
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 25));
    const skip = (page - 1) * limit;

    const where: Prisma.IspCustomerWhereInput = {
      deletedAt: null,
      ...(search
        ? {
            OR: [
              { customerNumber: { contains: search, mode: "insensitive" } },
              { fullName: { contains: search, mode: "insensitive" } },
              { phone: { contains: search, mode: "insensitive" } },
              { packageName: { contains: search, mode: "insensitive" } },
            ],
          }
        : {}),
    };

    const [items, total] = await prisma.$transaction([
      prisma.ispCustomer.findMany({
        where,
        include: {
          bills: {
            orderBy: [{ issuedAt: "desc" }, { createdAt: "desc" }],
            take: 1,
          },
        },
        orderBy: [{ createdAt: "desc" }],
        skip,
        take: limit,
      }),
      prisma.ispCustomer.count({ where }),
    ]);

    return res.json({
      success: true,
      data: items.map(serializeCustomer),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    });
  }),
);

adminRouter.get(
  "/customers/:id",
  asyncHandler(async (req, res) => {
    const id = requiredString(req.params.id, "id");
    const customer = await prisma.ispCustomer.findFirst({
      where: { id, deletedAt: null },
      include: {
        bills: {
          orderBy: [{ issuedAt: "desc" }, { createdAt: "desc" }],
        },
      },
    });

    if (!customer) {
      throw new HttpError(404, "CUSTOMER_NOT_FOUND", "Customer was not found");
    }

    return res.json({ success: true, data: serializeCustomer(customer) });
  }),
);

adminRouter.post(
  "/customers",
  asyncHandler(async (req, res) => {
    const data = parseCustomerBody(req.body);

    try {
      const customer = await prisma.ispCustomer.create({ data });
      return res
        .status(201)
        .json({ success: true, data: serializeCustomer(customer) });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        throw new HttpError(
          409,
          "CUSTOMER_NUMBER_EXISTS",
          "Customer number already exists",
        );
      }
      throw error;
    }
  }),
);

adminRouter.put(
  "/customers/:id",
  asyncHandler(async (req, res) => {
    const id = requiredString(req.params.id, "id");
    const existing = await prisma.ispCustomer.findFirst({
      where: { id, deletedAt: null },
    });

    if (!existing) {
      throw new HttpError(404, "CUSTOMER_NOT_FOUND", "Customer was not found");
    }

    const data = parseCustomerBody(req.body, existing);

    try {
      const customer = await prisma.ispCustomer.update({
        where: { id: existing.id },
        data,
      });
      return res.json({ success: true, data: serializeCustomer(customer) });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        throw new HttpError(
          409,
          "CUSTOMER_NUMBER_EXISTS",
          "Customer number already exists",
        );
      }
      throw error;
    }
  }),
);

adminRouter.delete(
  "/customers/:id",
  asyncHandler(async (req, res) => {
    const id = requiredString(req.params.id, "id");
    const existing = await prisma.ispCustomer.findFirst({
      where: { id, deletedAt: null },
    });

    if (!existing) {
      throw new HttpError(404, "CUSTOMER_NOT_FOUND", "Customer was not found");
    }

    await prisma.ispCustomer.update({
      where: { id: existing.id },
      data: {
        deletedAt: new Date(),
        status: IspCustomerStatus.inactive,
      },
    });

    return res.status(204).send();
  }),
);

adminRouter.post(
  "/customers/:id/bills",
  asyncHandler(async (req, res) => {
    const id = requiredString(req.params.id, "id");
    const customer = await prisma.ispCustomer.findFirst({
      where: { id, deletedAt: null },
    });

    if (!customer) {
      throw new HttpError(404, "CUSTOMER_NOT_FOUND", "Customer was not found");
    }

    const input = toRecord(req.body);
    const status = (optionalString(input.status) ??
      IspBillStatus.unpaid) as IspBillStatus;

    if (!Object.values(IspBillStatus).includes(status)) {
      throw new HttpError(400, "VALIDATION_ERROR", "status is invalid", {
        field: "status",
      });
    }

    const data = {
      customerId: customer.id,
      billNumber: requiredString(input.billNumber, "billNumber"),
      period: requiredString(input.period, "period"),
      description: requiredString(input.description, "description"),
      amount: requiredPositiveAmount(input.amount, "amount"),
      currency: (optionalString(input.currency) ?? "AFN").toUpperCase(),
      status,
      issuedAt: requiredDate(input.issuedAt, "issuedAt"),
      dueDate: requiredDate(input.dueDate, "dueDate"),
      paidAt:
        status === IspBillStatus.paid
          ? (optionalDate(input.paidAt) ?? new Date())
          : null,
    };

    try {
      const bill = await prisma.ispBill.create({ data });
      return res.status(201).json({ success: true, data: serializeBill(bill) });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        throw new HttpError(
          409,
          "BILL_NUMBER_EXISTS",
          "Bill number already exists",
        );
      }
      throw error;
    }
  }),
);

adminRouter.put(
  "/bills/:id",
  asyncHandler(async (req, res) => {
    const id = requiredString(req.params.id, "id");
    const existing = await prisma.ispBill.findUnique({ where: { id } });

    if (!existing) {
      throw new HttpError(404, "BILL_NOT_FOUND", "Bill was not found");
    }

    const input = toRecord(req.body);
    const status = (optionalString(input.status) ??
      existing.status) as IspBillStatus;

    if (!Object.values(IspBillStatus).includes(status)) {
      throw new HttpError(400, "VALIDATION_ERROR", "status is invalid", {
        field: "status",
      });
    }

    const bill = await prisma.ispBill.update({
      where: { id: existing.id },
      data: {
        billNumber: optionalString(input.billNumber) ?? existing.billNumber,
        period: optionalString(input.period) ?? existing.period,
        description: optionalString(input.description) ?? existing.description,
        amount:
          input.amount === undefined
            ? existing.amount
            : requiredPositiveAmount(input.amount, "amount"),
        currency: (
          optionalString(input.currency) ?? existing.currency
        ).toUpperCase(),
        status,
        issuedAt:
          input.issuedAt === undefined
            ? existing.issuedAt
            : requiredDate(input.issuedAt, "issuedAt"),
        dueDate:
          input.dueDate === undefined
            ? existing.dueDate
            : requiredDate(input.dueDate, "dueDate"),
        paidAt:
          status === IspBillStatus.paid
            ? (optionalDate(input.paidAt) ?? existing.paidAt ?? new Date())
            : null,
      },
    });

    return res.json({ success: true, data: serializeBill(bill) });
  }),
);
