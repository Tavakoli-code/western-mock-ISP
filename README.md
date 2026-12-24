# Western ISP Mock Provider

Standalone external provider application for ShafafPay issue **#91**.

It simulates an ISP billing system with persistent customers, bills, and provider-side payment records. It also includes a browser-based admin UI for customer CRUD and test-bill management.

## Features

- PostgreSQL persistence through Prisma
- Customer and outstanding-bill inquiry API
- Idempotent payment synchronization endpoint
- Non-mutating integration health-check mode
- Customer CRUD UI
- Bill creation and status controls in the UI
- Seed scenarios for unpaid, overdue, paid, suspended, and no-bill customers
- Docker and Docker Compose support
- Render deployment with Neon PostgreSQL
- Provider API key authentication
- Demo customer portal with ShafafHub hosted checkout
- HTTP Basic authentication for the admin UI

## API endpoints

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | `/health` | Service and database health |
| GET | `/api/v1/customers/:customerId/bill` | Customer and outstanding-bill inquiry |
| POST | `/api/v1/payments` | Mark a bill paid; idempotent by payment intent ID |
| GET | `/customer` | Demo customer profile and bills with hosted checkout |
| POST | `/api/hpp/webhook` | Signed ShafafHub payment callbacks when configured |
| GET | `/admin` | Customer and bill administration UI |

Admin REST endpoints are available under `/api/admin` and protected by the same Basic authentication as the UI.

## Local setup

### Docker Compose

```bash
cp .env.example .env
docker compose up -d db
npm install
npm run prisma:migrate:deploy
npm run prisma:seed
npm run dev
```

Open:

```text
http://localhost:3000/admin
```

Default local credentials:

```text
username: admin
password: change-me-now
```

Change them before exposing the service publicly.

### Run everything in Docker

```bash
docker compose up --build -d
```

Apply seed data once:

```bash
docker compose exec app npm run prisma:seed
```

## Test hosted checkout

1. Copy `.env.example` to `.env`, deploy the Prisma migrations, and seed the database using the local setup above.
2. Configure `SHAFAFHUB_SECRET_KEY` with a test credential issued for the configured API and checkout hosts. The environment example points to staging. The server signs checkout and status requests with the secret key. The publishable key is unnecessary for this server-created redirect flow.
3. Open `http://localhost:3000/customer` and use the browser login prompt.

   | Field | Demo value |
   | --- | --- |
   | Username | `WISP-10001` |
   | Password | `western-demo-123` |

4. Select **Pay with ShafafHub** on the outstanding bill. Complete payment on the hosted page using ShafafHub-issued test payment details. On return, the ISP checks the payment through the signed status API. Use **Check payment** from the portal if the gateway is still processing it. A captured payment with the expected amount and currency marks the bill paid and creates an ISP payment record. A failed, expired, or cancelled attempt can be retried once the gateway reports that state.

Set `HPP_APP_URL` to the browser-facing origin. If ShafafHub requires an approved HTTPS return URL or you want background confirmation, use a publicly reachable HTTPS origin and register it with ShafafHub. To enable callbacks, set `SHAFAFHUB_WEBHOOK_SECRET` and use `/api/hpp/webhook` on that origin. Keep credentials in the local env file or deployment secrets. Clear `CUSTOMER_DEMO_PASSWORD` to disable the customer portal.

Use separate bills when testing hosted checkout and the existing provider synchronization API. If the same bill has already been settled through the provider API when HPP captures, confirmation reports a conflict for manual reconciliation.

## Seed customers

| Customer | Scenario |
| --- | --- |
| `test-customer-id` | Integration health-check customer |
| `WISP-10001` | Active customer with unpaid bill |
| `WISP-10002` | Active customer with overdue bill |
| `WISP-10003` | Active customer with paid bill |
| `WISP-10004` | Suspended customer |
| `WISP-10005` | Active customer without outstanding bill |

## ShafafPay integration configuration

Use the deployed public URL as `baseUrl`.

```json
{
  "integrationType": "api",
  "baseUrl": "https://YOUR-WESTERN-ISP-DOMAIN",
  "getCustomerPath": "/api/v1/customers/{customerId}/bill",
  "updateCustomerPath": "/api/v1/payments",
  "authType": "none",
  "allowedIps": [],
  "requestMapping": {
    "paymentIntentId": "$.payment.paymentIntentId",
    "transactionId": "$.payment.transactionId",
    "customerNumber": "$.inquiry.referenceValue",
    "billNumber": "$.bill.statementRef",
    "amount": "$.bill.amount",
    "currency": "$.bill.currency",
    "status": "$.payment.status",
    "gateway": "$.payment.gateway",
    "gatewayReference": "$.payment.gatewayReference",
    "paidAt": "$.payment.paidAt"
  },
  "responseMapping": {
    "statementRef": "data.bill.billNumber",
    "totalAmount": "data.bill.amount",
    "currency": "data.bill.currency",
    "dueDate": "data.bill.dueDate",
    "issuedAt": "data.bill.issuedAt",
    "status": "data.bill.status",
    "items": "data.bill.items"
  }
}
```

The integration health check sends this non-mutating request to `/api/v1/payments`:

```json
{
  "transactionId": "HEALTH-CHECK",
  "amount": 100,
  "currency": "AFN",
  "test": true
}
```

## Inquiry example

```bash
curl http://localhost:3000/api/v1/customers/WISP-10001/bill
```

Example response:

```json
{
  "success": true,
  "data": {
    "customer": {
      "customerId": "WISP-10001",
      "fullName": "Ahmad Wali",
      "status": "active",
      "packageName": "Home 5 Mbps",
      "bandwidthMbps": 5
    },
    "bill": {
      "billNumber": "WISP-BILL-202608-10001",
      "amount": "1500.00",
      "currency": "AFN",
      "status": "unpaid",
      "items": [
        {
          "description": "Monthly internet subscription — Home 5 Mbps",
          "amount": "1500.00"
        }
      ]
    }
  }
}
```

## Payment synchronization example

```bash
curl -X POST http://localhost:3000/api/v1/payments \
  -H 'Content-Type: application/json' \
  -d '{
    "paymentIntentId": "8b2b1a76-93c2-4f93-88fc-4ec8b85322de",
    "transactionId": "b7ccbeea-514c-4efe-a09c-32b775cd3f70",
    "customerNumber": "WISP-10001",
    "billNumber": "WISP-BILL-202608-10001",
    "amount": "1500.00",
    "currency": "AFN",
    "status": "succeeded",
    "gateway": "hpp_primary",
    "gatewayReference": "HPP-REF-001",
    "paidAt": "2026-08-02T09:00:00.000Z"
  }'
```

Sending the same `paymentIntentId` again returns the existing provider payment with `idempotent: true`.

## Optional provider API key

When `PROVIDER_API_KEY` is set, all `/api/v1/*` requests require:

```http
x-api-key: YOUR_KEY
```

Keep this variable empty while the ShafafPay integration uses `authType: none` and does not attach provider credentials to outbound requests.

## Existing Render deployment with Neon

In your existing Render web service, open **Environment** and use these values. [Render environment variables](https://render.com/docs/configure-environment-variables)

| Variable | Value |
| --- | --- |
| `DATABASE_URL` | Pooled Neon PostgreSQL connection string with TLS |
| `DIRECT_URL` | Direct Neon connection string with TLS for Prisma migrations. Use the same Neon branch, database, and schema as `DATABASE_URL`. |
| `HPP_APP_URL` | Your Render service's public HTTPS origin or HTTPS custom domain, without a path |
| `SHAFAFHUB_HPP_API_BASE_URL` | ShafafHub API URL ending in `/hpp/api/v1`, from the same environment as your credential |
| `SHAFAFHUB_HPP_WEB_URL` | ShafafHub hosted checkout origin for that environment |
| `SHAFAFHUB_SECRET_KEY` | Server-side HPP credential for that environment |
| `SHAFAFHUB_WEBHOOK_SECRET` | Optional shared callback secret. The callback URL is `<HPP_APP_URL>/api/hpp/webhook`. |
| `CUSTOMER_DEMO_PASSWORD` | A unique password for the demo account on this public service |

Copy the connection strings from **Connect** in Neon and keep the TLS parameters Neon provides. [Neon and Prisma](https://neon.com/docs/guides/prisma)

Deploy the commit that includes the HPP migration. For a Docker service, the included Dockerfile runs `prisma migrate deploy` at startup. For a native Node service, use Node 22, build with `npm ci && npm run build`, and start with `npm run start:prod` to apply pending migrations before the app starts. Use `/health` as the health check path.

If `WISP-10001` is already active and has an outstanding bill, open `<HPP_APP_URL>/customer` and sign in with that username and the password set in Render. On an empty Neon test database, run `npm run prisma:seed` once in the deployed environment. The seed upserts existing fixtures and resets the fixture bills and provider API key setting, so use the admin UI to create an unpaid test bill for an existing demo customer.
