import { Router } from "express";

import { asyncHandler } from "../lib/async-handler";
import { hppConfig } from "../lib/hpp";
import { checkCheckout, payableStatuses, startCheckout } from "../lib/hpp-checkout";
import { HttpError } from "../lib/http-error";
import { prisma } from "../lib/prisma";
import { uuidPattern } from "../lib/values";
import { basicAuth } from "../middleware/basic-auth";

export const customerRouter = Router();

function credentials() {
  const password = process.env.CUSTOMER_DEMO_PASSWORD?.trim();
  return password ? { username: "WISP-10001", password } : null;
}

async function customerProfile() {
  const customer = await prisma.ispCustomer.findFirst({
    where: { customerNumber: "WISP-10001", deletedAt: null, status: "active" },
  });
  if (!customer) throw new HttpError(404, "CUSTOMER_NOT_FOUND", "The demo customer is unavailable.");
  return customer;
}

function escapeHtml(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

function page(content: string) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Western ISP Customer Portal</title>
<style>
:root{font:16px/1.5 system-ui;color:#172c30;background:#edf3f3}
body{margin:0}header{background:#112d32;color:white;padding:1.2rem max(1.25rem,calc((100% - 60rem)/2));font-weight:700}
main{max-width:60rem;margin:auto;padding:2rem 1.25rem}h1{margin:0;font-size:clamp(1.8rem,5vw,2.8rem)}
h2{margin:2rem 0 1rem}.profile,.bill,.notice{background:white;border:1px solid #cddcdd;border-radius:.8rem;padding:1.25rem}
.profile p,.bill p{margin:.25rem 0}.bill{margin:.75rem 0;display:flex;flex-wrap:wrap;gap:1rem;align-items:center;justify-content:space-between}
small{color:#475e61}button{font:inherit;color:white;background:#09675e;padding:.65rem 1rem;border:0;border-radius:.45rem;cursor:pointer}
form{display:inline-block;margin:.25rem}a{color:#09675e}.notice{margin-bottom:1rem}
</style></head><body><header>Western ISP</header><main>${content}</main></body></html>`;
}

function paymentMessage(status: string) {
  if (status === "paid") return "Payment confirmed. Your bill has been marked paid.";
  if (status === "closed") return "This checkout ended without payment. You can start a new checkout.";
  return "Payment is pending. Use Check payment to look for an update.";
}

customerRouter.use((_req, res, next) => {
  // Preserve Origin on same-origin form posts while withholding the referrer from HPP.
  res.set({ "Cache-Control": "no-store", "Referrer-Policy": "same-origin" });
  next();
}, basicAuth("Western ISP Customer", credentials));

customerRouter.get("/", asyncHandler(async (_req, res) => {
  const customer = await customerProfile();
  const bills = await prisma.ispBill.findMany({
    where: { customerId: customer.id },
    orderBy: [{ issuedAt: "desc" }, { createdAt: "desc" }],
    include: { hppCheckout: true },
  });
  const hppEnabled = Boolean(process.env.SHAFAFHUB_SECRET_KEY && process.env.HPP_APP_URL &&
    process.env.SHAFAFHUB_HPP_API_BASE_URL && process.env.SHAFAFHUB_HPP_WEB_URL);
  const rows = bills.map((bill) => {
    const checkout = bill.hppCheckout;
    const canPay = hppEnabled && payableStatuses.some((status) => status === bill.status);
    const pending = checkout?.status === "pending" && checkout.paymentId;
    const status = bill.status === "unpaid" && bill.dueDate.getTime() < Date.now() ? "overdue" : bill.status;
    return `<article class="bill"><div><strong>${escapeHtml(bill.description)}</strong>
      <p>${escapeHtml(bill.billNumber)} · Due ${bill.dueDate.toISOString().slice(0, 10)}</p>
      <small>${status.charAt(0).toUpperCase() + status.slice(1)}${bill.paidAt ? ` · ${bill.paidAt.toISOString().slice(0, 10)}` : ""}</small>
      </div><div><strong>${bill.amount.toFixed(2)} ${escapeHtml(bill.currency)}</strong>
      ${canPay ? `<form method="post" action="/customer/bills/${bill.id}/checkout"><button>${pending ? "Resume checkout" : "Pay with ShafafHub"}</button></form>` : ""}
      ${hppEnabled && pending ? `<form method="post" action="/customer/checkouts/${checkout.id}/check"><button>Check payment</button></form>` : ""}
      </div></article>`;
  });
  return res.send(page(`<section class="profile"><h1>${escapeHtml(customer.fullName)}</h1>
    <p>${escapeHtml(customer.customerNumber)} · ${escapeHtml(customer.packageName)} · ${customer.bandwidthMbps} Mbps</p>
    </section><h2>Bills</h2>${hppEnabled ? "" : "<p>Hosted checkout is not configured.</p>"}
    ${rows.join("") || "<p>No bills on this account.</p>"}`));
}));

customerRouter.post("/bills/:billId/checkout", asyncHandler(async (req, res) => {
  if (req.get("origin") !== new URL(hppConfig().app).origin) {
    throw new HttpError(403, "INVALID_ORIGIN", "Open the customer portal to start checkout.");
  }
  const customer = await customerProfile();
  const { billId } = req.params;
  if (typeof billId !== "string" || !uuidPattern.test(billId)) {
    throw new HttpError(404, "BILL_NOT_FOUND", "Bill not found.");
  }
  const redirect = await startCheckout(customer.id, billId);
  return redirect ? res.redirect(303, redirect) : res.redirect(303, "/customer");
}));

async function reconcileCustomerCheckout(customerId: string, reference: unknown) {
  if (typeof reference !== "string" || !uuidPattern.test(reference)) {
    throw new HttpError(404, "CHECKOUT_NOT_FOUND", "Checkout not found.");
  }
  const checkout = await prisma.ispHppCheckout.findFirst({
    where: { id: reference, bill: { customerId } },
  });
  if (!checkout) return "closed";
  return checkCheckout(checkout);
}

customerRouter.get("/return", asyncHandler(async (req, res) => {
  const customer = await customerProfile();
  const status = await reconcileCustomerCheckout(customer.id, req.query.reference);
  return res.send(page(`<h1>Payment status</h1><p class="notice" role="status">${paymentMessage(status)}</p><a href="/customer">Back to bills</a>`));
}));

customerRouter.post("/checkouts/:reference/check", asyncHandler(async (req, res) => {
  if (req.get("origin") !== new URL(hppConfig().app).origin) {
    throw new HttpError(403, "INVALID_ORIGIN", "Open the customer portal to check payment.");
  }
  const customer = await customerProfile();
  const status = await reconcileCustomerCheckout(customer.id, req.params.reference);
  return res.send(page(`<h1>Payment status</h1><p class="notice" role="status">${paymentMessage(status)}</p><a href="/customer">Back to bills</a>`));
}));

customerRouter.use(((error, _req, res, next) => {
  if (!(error instanceof HttpError)) return next(error);
  return res.status(error.statusCode).send(page(`<h1>Customer portal</h1>
    <p role="alert">${escapeHtml(error.message)}</p><a href="/customer">Back to bills</a>`));
}) satisfies import("express").ErrorRequestHandler);
