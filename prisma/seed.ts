import {
  IspBillStatus,
  IspCustomerStatus,
  IspPaymentStatus,
  PrismaClient,
} from "@prisma/client";
import { createHash } from "crypto";

const prisma = new PrismaClient();

function monthDate(monthOffset: number, day: number): Date {
  const now = new Date();
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + monthOffset, day),
  );
}

function periodFor(date: Date): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

function billNumber(customerNumber: string, date: Date): string {
  return `WISP-BILL-${periodFor(date).replace("-", "")}-${customerNumber.replace("WISP-", "")}`;
}

async function upsertCustomer(input: {
  customerNumber: string;
  fullName: string;
  phone: string;
  email?: string;
  address: string;
  packageName: string;
  bandwidthMbps: number;
  status: IspCustomerStatus;
}) {
  return prisma.ispCustomer.upsert({
    where: { customerNumber: input.customerNumber },
    create: input,
    update: { ...input, deletedAt: null },
  });
}

async function upsertBill(input: {
  customerId: string;
  customerNumber: string;
  periodDate: Date;
  description: string;
  amount: string;
  status: IspBillStatus;
  dueDate: Date;
  paidAt?: Date;
}) {
  const number = billNumber(input.customerNumber, input.periodDate);

  return prisma.ispBill.upsert({
    where: { billNumber: number },
    create: {
      customerId: input.customerId,
      billNumber: number,
      period: periodFor(input.periodDate),
      description: input.description,
      amount: input.amount,
      currency: "AFN",
      status: input.status,
      issuedAt: input.periodDate,
      dueDate: input.dueDate,
      paidAt: input.paidAt,
    },
    update: {
      customerId: input.customerId,
      period: periodFor(input.periodDate),
      description: input.description,
      amount: input.amount,
      currency: "AFN",
      status: input.status,
      issuedAt: input.periodDate,
      dueDate: input.dueDate,
      paidAt: input.paidAt ?? null,
    },
  });
}

function hashApiKey(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

async function seed() {
  const providerApiKey =
    process.env.PROVIDER_API_KEY?.trim() || "western-isp-secret-123";

  const providerApiKeyHeader =
    process.env.PROVIDER_API_KEY_HEADER?.trim() || "X-API-Key";

  await prisma.providerApiKeySetting.upsert({
    where: {
      id: "default",
    },
    create: {
      id: "default",
      headerName: providerApiKeyHeader,
      apiKeyHash: hashApiKey(providerApiKey),
      apiKeyLast4: providerApiKey.slice(-4),
    },
    update: {
      headerName: providerApiKeyHeader,
      apiKeyHash: hashApiKey(providerApiKey),
      apiKeyLast4: providerApiKey.slice(-4),
    },
  });

  const currentMonth = monthDate(0, 1);
  const previousMonth = monthDate(-1, 1);

  const health = await upsertCustomer({
    customerNumber: "test-customer-id",
    fullName: "Western ISP Health Check",
    phone: "0700000000",
    address: "Kabul",
    packageName: "Health Check Package",
    bandwidthMbps: 1,
    status: IspCustomerStatus.active,
  });

  await upsertBill({
    customerId: health.id,
    customerNumber: health.customerNumber,
    periodDate: currentMonth,
    description: "Health-check test bill",
    amount: "100.00",
    status: IspBillStatus.unpaid,
    dueDate: monthDate(0, 28),
  });

  const customer1 = await upsertCustomer({
    customerNumber: "WISP-10001",
    fullName: "Ahmad Wali",
    phone: "0781234567",
    email: "ahmad.wali@example.test",
    address: "Kabul, Karte Char",
    packageName: "Home 5 Mbps",
    bandwidthMbps: 5,
    status: IspCustomerStatus.active,
  });

  await upsertBill({
    customerId: customer1.id,
    customerNumber: customer1.customerNumber,
    periodDate: currentMonth,
    description: "Monthly internet subscription — Home 5 Mbps",
    amount: "1500.00",
    status: IspBillStatus.unpaid,
    dueDate: monthDate(0, 15),
  });

  const customer2 = await upsertCustomer({
    customerNumber: "WISP-10002",
    fullName: "Fatima Rahimi",
    phone: "0792345678",
    email: "fatima.rahimi@example.test",
    address: "Kabul, Dasht-e-Barchi",
    packageName: "Family 10 Mbps",
    bandwidthMbps: 10,
    status: IspCustomerStatus.active,
  });

  await upsertBill({
    customerId: customer2.id,
    customerNumber: customer2.customerNumber,
    periodDate: previousMonth,
    description: "Monthly internet subscription — Family 10 Mbps",
    amount: "2500.00",
    status: IspBillStatus.overdue,
    dueDate: monthDate(-1, 15),
  });

  const customer3 = await upsertCustomer({
    customerNumber: "WISP-10003",
    fullName: "Samiullah Hamidi",
    phone: "0773456789",
    address: "Kabul, Khair Khana",
    packageName: "Home 4 Mbps",
    bandwidthMbps: 4,
    status: IspCustomerStatus.active,
  });

  const paidAt = monthDate(0, 2);
  const paidBill = await upsertBill({
    customerId: customer3.id,
    customerNumber: customer3.customerNumber,
    periodDate: currentMonth,
    description: "Monthly internet subscription — Home 4 Mbps",
    amount: "1200.00",
    status: IspBillStatus.paid,
    dueDate: monthDate(0, 15),
    paidAt,
  });

  await prisma.ispPayment.upsert({
    where: { paymentIntentId: "seed-payment-wisp-10003" },
    create: {
      customerId: customer3.id,
      billId: paidBill.id,
      paymentIntentId: "seed-payment-wisp-10003",
      transactionId: "seed-transaction-wisp-10003",
      providerPaymentRef: "WISP-PAY-SEED-10003",
      amount: "1200.00",
      currency: "AFN",
      status: IspPaymentStatus.accepted,
      gateway: "seed",
      gatewayReference: "SEED-GATEWAY-REFERENCE",
      paidAt,
      requestPayload: { source: "seed" },
    },
    update: {
      customerId: customer3.id,
      billId: paidBill.id,
      amount: "1200.00",
      currency: "AFN",
      status: IspPaymentStatus.accepted,
      paidAt,
    },
  });

  const customer4 = await upsertCustomer({
    customerNumber: "WISP-10004",
    fullName: "Maryam Mohammadi",
    phone: "0764567890",
    address: "Kabul, Taimani",
    packageName: "Business 20 Mbps",
    bandwidthMbps: 20,
    status: IspCustomerStatus.suspended,
  });

  await upsertBill({
    customerId: customer4.id,
    customerNumber: customer4.customerNumber,
    periodDate: currentMonth,
    description: "Monthly internet subscription — Business 20 Mbps",
    amount: "4500.00",
    status: IspBillStatus.unpaid,
    dueDate: monthDate(0, 15),
  });

  await upsertCustomer({
    customerNumber: "WISP-10005",
    fullName: "Omid Noori",
    phone: "0755678901",
    address: "Kabul, Shahr-e-Naw",
    packageName: "Home 8 Mbps",
    bandwidthMbps: 8,
    status: IspCustomerStatus.active,
  });

  console.log("Western ISP seed completed");
}

seed()
  .catch((error) => {
    console.error("Western ISP seed failed", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
