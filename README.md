# KrishiHaat API

The Express backend for KrishiHaat, a farm-to-home harvest pre-order marketplace in Bangladesh. It owns the domain data (crops, batches, orders, payments), enforces every authorization rule, and is the only place that talks to Stripe and Google Gemini.

The frontend lives in `../web` and handles identity through BetterAuth. This API trusts only the signed JWT that the web app issues.

## Features

- JWT authentication with role checks read from MongoDB on every request.
- Buyer, operator and admin APIs, scoped so each role only sees its own data.
- Harvest batch marketplace with search, category/district filters, sort and pagination.
- Pre-orders with server-calculated totals and Stripe Checkout.
- Signature-verified Stripe webhook plus a success-page session verification.
- Atomic stock reduction, so a batch can never be oversold.
- AI harvest assistant and AI batch description writer powered by Gemini.
- Shared profile API for every role.
- Admin oversight: statistics, users, crops, batches, orders and payments.

## Technology stack

| Layer | Choice |
|---|---|
| Runtime | Node.js 20+ |
| Language | TypeScript 7 (strict), ES modules |
| Server | Express 5 |
| Database | MongoDB with Mongoose 9 |
| Auth | `jsonwebtoken` (tokens issued by the web app) |
| Payments | Stripe SDK |
| AI | `@google/genai` (Gemini) |
| Dev runner | `tsx watch` |

## Folder structure

```text
API/
├── src/
│   ├── app.ts               # Express app, CORS, route mounting, 404 + error handler
│   ├── server.ts            # Entry point: env check, DB connect, listen
│   ├── config/              # env, database, Stripe client
│   ├── middlewares/         # verifyToken, verifyUser, verifyOperator, verifyAdmin, errorHandler
│   ├── modules/
│   │   ├── admin/           # stats and read-only order oversight
│   │   ├── ai/              # Gemini service, controller, routes
│   │   ├── batch/           # batches + operator batch management
│   │   ├── crop/            # crop master data
│   │   ├── operator/        # operator stats and own-batch views
│   │   ├── order/           # buyer pre-orders
│   │   ├── payment/         # Stripe checkout, webhook, verify
│   │   └── user/            # profile + admin user management
│   ├── types/               # Express Request augmentation (user)
│   └── utils/               # JWT, transaction id, HTTP error helper
├── .env                     # local only, never committed
├── package.json
└── tsconfig.json
```

Each module follows the same pattern: `*.model.ts`, `*.service.ts`, `*.controller.ts`, `*.routes.ts`.

## Installation and setup

```bash
cd API
npm install
# create API/.env (see the table below)
npm run dev
```

The server starts on `PORT` and connects to MongoDB before accepting requests. A health check is available at `GET /` and `GET /api/health`.

## Environment variables

Only variables the API actually reads are listed. Values are examples, not real credentials.

| Variable | Required | Purpose |
|---|---|---|
| `PORT` | Yes | HTTP port, for example `8000` |
| `MONGODB_URI` | Yes | MongoDB connection string |
| `JWT_SECRET` | Yes | Verifies the bearer tokens issued by the web app (must match the web app) |
| `CLIENT_URL` | Yes | Primary frontend origin (CORS + Stripe redirect URLs) |
| `CORS_ORIGINS` | No | Extra comma-separated origins allowed by CORS |
| `STRIPE_SECRET_KEY` | Payments | Stripe secret key (test mode locally) |
| `STRIPE_WEBHOOK_SECRET` | Webhook | Signing secret of the webhook endpoint |
| `STRIPE_CURRENCY` | No | Checkout currency, defaults to `bdt`. Every price and order total is BDT. |
| `GEMINI_API_KEY` | AI | Server-only Gemini key |
| `GEMINI_API_MODEL` | No | Gemini model, defaults to `gemini-3.8-flash` |
| `IMGBB_API_KEY` | Uploads | Server-only ImgBB key used by `POST /api/uploads/image` |

`checkEnv()` stops the server with a clear message when a required value is missing.

## MongoDB configuration

- `src/config/db.ts` connects with Mongoose and pins the database name to `krishihat` with `dbName`, so a URI without a database path never falls back to `test`.
- The web app's BetterAuth adapter uses the same database, so login users and API users are one record set.
- Collections: `user` (plus BetterAuth `session`, `account`, `verification`), `crops`, `batches`, `orders`, `payments`.
- Indexes are declared in the models, for example `{ status: 1, harvestDate: 1 }` on batches and `{ buyerEmail: 1, createdAt: -1 }` on orders.

## Authentication and authorization

```text
BetterAuth (web app) -> session cookie -> /api/token -> HS256 JWT { email }
Client -> Authorization: Bearer <JWT> -> Express verifyToken -> role middleware -> controller
```

The token proves identity only. The role and verification state are read from MongoDB on each request, so an admin change applies immediately.

| Middleware | Checks | Failure |
|---|---|---|
| `verifyToken` | Valid, unexpired JWT, sets `req.user.email` | `401` |
| `verifyUser` | Role is `user` | `403` |
| `verifyOperator` | Role is `operator`; `isVerified` for writes | `403` |
| `verifyAdmin` | Role is `admin` | `403` |

Admin accounts are provisioned outside the public registration flow. Registration can only create buyers or operators.

## API endpoints

Response envelope: `{ success: boolean, message: string, data?: ... }`.

List endpoints are paginated: `data: { <resource>, total, page, totalPages }` (default 10, maximum 50). Invalid `page`/`limit` values and unknown `status`/`role` enums return `400`.

### Public

| Method | Endpoint |
|---|---|
| GET | `/` and `/api/health` |
| GET | `/api/crops` (active crops) |
| GET | `/api/batches` (`search`, `category`, `district`, `sort`, `page`, `limit`) |
| GET | `/api/batches/:id` |

### Profile (`verifyToken`)

| Method | Endpoint |
|---|---|
| GET | `/api/users/me` |
| PATCH | `/api/users/me` |
| POST | `/api/uploads/image` |

### Buyer (`verifyToken`, `verifyUser`)

| Method | Endpoint |
|---|---|
| POST | `/api/orders` |
| GET | `/api/orders/my`, `/api/orders/:id` |
| POST | `/api/payments/checkout` |
| GET | `/api/payments/verify/:sessionId`, `/api/payments/my` |
| GET | `/api/user/stats` |
| POST | `/api/ai/harvest-assistant` |

### Operator (`verifyToken`, `verifyOperator`)

| Method | Endpoint |
|---|---|
| POST | `/api/batches` |
| PATCH | `/api/batches/:id`, `/api/batches/:id/status` |
| DELETE | `/api/batches/:id` |
| GET | `/api/batches/:id/orders` (owner operator or admin) |
| GET | `/api/operator/batches` (`status`, `search`, `sort`, `page`, `limit`), `/api/operator/batches/:id`, `/api/operator/stats` |
| POST | `/api/ai/batch-description` |

### Admin (`verifyToken`, `verifyAdmin`)

| Method | Endpoint |
|---|---|
| GET | `/api/admin/stats` |
| GET | `/api/admin/users`, PATCH `/api/admin/users/:id/verify` |
| GET | `/api/admin/crops`, POST `/api/crops`, PATCH `/api/crops/:id`, DELETE `/api/crops/:id` |
| GET | `/api/admin/batches` |
| GET | `/api/admin/orders`, `/api/admin/orders/:id` (read-only) |
| GET | `/api/admin/payments` |

### Payment webhook

| Method | Endpoint | Notes |
|---|---|---|
| POST | `/api/payments/webhook` | No JWT. Stripe signature is verified on the raw body. |

## Middleware and validation

- `cors` allows only `CLIENT_URL`.
- `express.json()` parses bodies, except the Stripe webhook, which keeps its raw body.
- Controllers validate manually: required strings are trimmed, enums are checked, numbers must be finite and positive, and invalid ids return `404`.
- List queries cap `limit` at 50, force `page >= 1`, whitelist sort keys and escape search text before building a RegExp.
- Ownership always comes from `req.user.email`, never from the request body.
- `errorHandler` turns thrown errors into one JSON shape using an optional `statusCode`.

## AI integration

Code lives in `src/modules/ai`.

- `ai.service.ts` builds the prompt: a system instruction plus real marketplace context (open, in-stock batches and active crops), then calls `ai.models.generateContent({ model, contents, config: { systemInstruction } })` and reads `response.text`.
- `POST /api/ai/harvest-assistant` (buyer): answers a buyer question, body `{ message }`, max 1000 characters.
- `POST /api/ai/batch-description` (operator): drafts a batch description from `{ cropName, district, quality? }`.
- Gemini failures, quota limits or a missing key return `502` with a friendly message. The upstream detail is only logged on the server.
- The key stays server-side. The client only calls these endpoints.

## Stripe payment and webhook setup

1. Add `STRIPE_SECRET_KEY` to `API/.env`.
2. Create a webhook endpoint pointing at `<API_URL>/api/payments/webhook` and subscribe to `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed` and `checkout.session.expired`. Copy its signing secret to `STRIPE_WEBHOOK_SECRET`.
3. Locally, forward events with `stripe listen --forward-to localhost:8000/api/payments/webhook`.
4. Checkout redirects to `CLIENT_URL/payment/success?session_id=...` and `CLIENT_URL/payment/cancel?order_id=...`.

Flow: the buyer creates an order (`pending`/`unpaid`, unique `tranId`), and the server **reserves** the kg with one atomic conditional update (`availableKg` decreases, the order id enters `reservedOrderIds`) before opening a Checkout Session. The webhook or the success-page verify call then confirms it: idempotent, amount matched against the stored total, order `confirmed`/`paid`, a `VALID` payment record, and the reservation moved to `consumedOrderIds` **without a second kg deduction**. Expired sessions close the order as `failed` with a CANCELLED record and release the reservation; failed delayed payments write a FAILED record and release it too.

`config/stripe.ts` creates the client lazily so the API still boots without Stripe keys.

## Development and production scripts

| Script | Command | Purpose |
|---|---|---|
| `npm run dev` | `tsx watch src/server.ts` | Hot-reloading dev server |
| `npm run build` | `tsc` | Compile to `dist/` |
| `npm start` | `node dist/server.js` | Run the compiled server |
| `npm run seed` | `tsx src/scripts/seed.ts` | Seed helper (dry run by default, `--apply` to write) |
| `npm run migrate:inventory` | `tsx src/scripts/migrate-inventory.ts` | Backfill the reservation ledgers for legacy paid orders (dry run by default; needs approval) |
| `npm test` | `tsx --test tests/*.test.ts` | Unit tests (Node test runner) |
| `npm run test:types` | `tsc --noEmit -p tsconfig.test.json` | Typecheck the tests too |

## Deployment

Production: **https://krishi-s.vercel.app** (API) and **https://krishihaat-c.vercel.app** (web).

- Requires Node.js 20+ and outbound access to MongoDB Atlas, Stripe and Gemini.
- Any Node host works (Vercel, Render, Railway, a VPS). Build with `npm ci && npm run build`, then start with `npm start`.
- For Vercel, add a serverless entry that exports the Express app if the project preset does not already do that. `src/server.ts` calls `app.listen`, and the repo has no `vercel.json`.

Vercel environment variables for the API project (values, not secrets, are shown):

| Variable | Value / source |
|---|---|
| `PORT` | Port the host expects, for example `8000` |
| `MONGODB_URI` | Atlas connection string (secret) |
| `JWT_SECRET` | Secret, identical to the web project |
| `CLIENT_URL` | `https://krishihaat-c.vercel.app` |
| `CORS_ORIGINS` | Optional extra origins (comma-separated) |
| `STRIPE_SECRET_KEY` | Stripe secret key |
| `STRIPE_WEBHOOK_SECRET` | Signing secret of `https://krishi-s.vercel.app/api/payments/webhook` |
| `STRIPE_CURRENCY` | `bdt` |
| `GEMINI_API_KEY` | Gemini key |
| `GEMINI_API_MODEL` | Optional, defaults to `gemini-3.8-flash` |
| `IMGBB_API_KEY` | ImgBB key (a valid one is required for uploads) |

The local `API/.env` keeps localhost values for development. Vercel uses its own dashboard values, so the two never conflict.

Manual steps: allow Vercel in Atlas network access, register the webhook URL with Stripe, and redeploy after changing env values.

## Testing

`npm test` runs the Node test runner through `tsx`: query validation, batch status rules, order rules, JWT middleware and Stripe error classification. `npm run test:types` typechecks the test files.

Database-backed scenarios (reservation/release, concurrent orders, webhook replay, payment idempotency) are not covered yet: they need a working MongoDB test instance. No production data is ever used by the tests.

## Known limitations

- No integration/e2e tests yet (unit tests cover the pure rules).
- The reservation ledgers are backward compatible, but the one-time `migrate:inventory` backfill should run after a backup and explicit approval.
- Rate limiting and security headers are implemented in-memory: on serverless hosts the counters are per instance, so a shared store is required for strict global limits.
- Checkout charges BDT, matching the stored totals. `STRIPE_CURRENCY` must stay `bdt`; the API refuses to create a Checkout session in any other currency.
- Stripe upstream errors surface as `500`; only the AI endpoints map to `502`.
- Admin accounts must be provisioned manually; there is no admin registration.
- Image uploads are proxied through the API (the ImgBB key stays on the server).
