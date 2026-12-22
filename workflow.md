# KrishiHaat API - Backend Development Workflow

> **Historical implementation log.** It records how the API was built, step by
> step; some environment names and statuses are outdated. The current behavior
> is documented in `docs/` and `api/README.md`, and the current source is the
> final authority.
>
> Step-by-step implementation roadmap for the KrishiHaat Express API.
> Written for developers and future AI coding agents: follow it top to bottom,
> one HTTP method at a time, and stop for review after every step.

## Sources of truth

| Source | What it defines |
|---|---|
| `docs/08-api-design/api-endpoints.md` | Endpoints, methods, middlewares, query params, response shapes |
| `docs/07-database-design/database-schema.md` | The 5 collections and every field |
| `docs/02-requirements/functional-requirements.md` | Business rules (BR-01..BR-11), status machines, validations |
| `docs/09-security/security-and-auth.md` | JWT flow, role guards, data scoping, env vars |

**Gateway change:** the assignment says SSLCommerz, but this project uses **Stripe**. Never mix the two. All payment steps below are Stripe-only.

---

## 0. How to use this workflow

1. Pick the next `⬜` step from the tables (respect the prerequisite column).
2. Implement **one HTTP method** (route → controller → service → model if needed).
3. Verify: `npx tsc --noEmit` + a real request (curl or a temporary script kept OUTSIDE the repo).
4. Fill in the review checkpoint at the end of this document.
5. **STOP and wait for approval.** Only after approval may a commit be created.

Status legend: `✅` done · `⬜` todo · `⏸` blocked by a prerequisite.

Every module has the same 4 files:

```
modules/<name>/
├── <name>.model.ts       # Mongoose schema + indexes
├── <name>.service.ts     # business rules + database queries
├── <name>.controller.ts  # HTTP only (req/res), calls the service
└── <name>.routes.ts      # Express router + middlewares
```

Stack: TypeScript, Express 5, Mongoose, BetterAuth + JWT, Stripe, Google Gemini.

---

## 1. Project conventions and shared middleware

### 1.1 Response conventions

Success:

```json
{ "success": true, "message": "Orders fetched", "data": [] }
```

Error:

```json
{ "success": false, "message": "Only 12 kg left in this batch" }
```

Pagination (`GET /api/batches`): `data: { batches, total, page, totalPages }`.

### 1.2 Identity rules

- The client sends `Authorization: Bearer <JWT>`.
- `verifyToken` sets `req.user = { email }` from the token.
- **Never** take `email`, `role`, `buyerEmail` or `operatorEmail` from the URL or body.
- Role middlewares read the CURRENT role from MongoDB on every request.

### 1.3 Shared middleware (all implemented ✅)

| Middleware | File | Behavior on failure |
|---|---|---|
| `verifyToken` | `middlewares/verifyToken.ts` | 401 - missing/invalid token |
| `verifyUser` | `middlewares/verifyUser.ts` | 403 - role is not `user` |
| `verifyOperator` | `middlewares/verifyOperator.ts` | 403 - not `operator`, or not `isVerified` on writes |
| `verifyAdmin` | `middlewares/verifyAdmin.ts` | 403 - role is not `admin` |
| `errorHandler` | `middlewares/errorHandler.ts` | Central JSON errors with the right status |

Next-role middleware order: `verifyToken` first, then exactly ONE role guard.

### 1.4 Registration order in `app.ts`

1. `cors` (CLIENT_URL, credentials)
2. `POST /api/payments/webhook` with `express.raw()` - **before** `express.json()` (Stripe needs the raw body)
3. `express.json()`
4. Module routers
5. 404 handler
6. `errorHandler` (last, 4 arguments)

### 1.5 Environment variables (`API/.env`)

| Variable | Used by | Required now |
|---|---|---|
| `PORT` | server boot | yes |
| `MONGODB_URI` | Mongoose + BetterAuth adapter | yes |
| `JWT_SECRET` | token sign/verify | yes |
| `CLIENT_URL` | CORS, Stripe success/cancel URLs | yes |
| `BETTER_AUTH_SECRET` | BetterAuth | yes |
| `BETTER_AUTH_URL` | BetterAuth | yes |
| `STRIPE_SECRET_KEY` | Stripe Checkout | when testing payments |
| `STRIPE_WEBHOOK_SECRET` | webhook signature check | when testing webhooks |
| `STRIPE_CURRENCY` | checkout currency (must be `bdt`; every price is BDT) | optional, defaults to `bdt` |
| `GEMINI_API_KEY` | AI module only (server-side) | when building AI |
| `IMGBB_API_KEY` | image uploads (client helpers) | optional |

Never put any of these in `NEXT_PUBLIC_*` variables or commit `.env`.

### 1.6 Global implementation order (dependency-safe)

```text
Foundations ✅
   └─► User APIs ✅
          └─► Crop master data (§3) ──► Batch model + public reads (§3)
                                            └─► Operator batch management (§5)
                                                   └─► Buyer order creation (§4)
                                                          └─► Stripe finalize + atomic kg (§8)
                                                                 └─► Admin aggregates (§6)
                                                                        └─► AI assistant (§7)
```

| Round | Section | Why this order |
|---|---|---|
| 1 | §1, §2 | Middleware + identity are prerequisites for everything |
| 2 | §3 (crops first) | Batches copy `cropId`, `cropName`, `category` from a crop |
| 3 | §3 (batch reads) | The public marketplace exists before anything writes to it |
| 4 | §5 (operator) | Only operators create batches; orders need batches |
| 5 | §4 (orders) | Orders copy batch fields at order time |
| 6 | §8 (Stripe) | Payment confirmation updates orders and batch kg |
| 7 | §6 (admin) | Admin stats aggregate over orders and payments |
| 8 | §7 (AI) | AI prompts include batches and crops |

Note: the Admin **crop CRUD** is pulled forward into round 2 because batches depend on it.

---

## 2. Authentication and user profile APIs

BetterAuth runs in the Next.js client (`/api/auth/*`) and issues the JWT. The Express API only verifies tokens - it never handles passwords.

| Step | Method + Path | Middleware | Prerequisite | Key rules | Status |
|---|---|---|---|---|---|
| 2.1 | `GET /api/users/me` | `verifyToken` | JWT flow | Returns only profile fields | ✅ |
| 2.2 | `PATCH /api/users/me` | `verifyToken` | 2.1 | Allow only `name, image, phone, district, address, farmName`; email + role immutable; `farmName` operator-only; never empty name | ✅ |
| 2.3 | `GET /api/admin/users?role=` | `verifyToken`, `verifyAdmin` | 2.1 | Optional role filter | ✅ |
| 2.4 | `PATCH /api/admin/users/:id/verify` | `verifyToken`, `verifyAdmin` | 2.3 | Body `{ isVerified: boolean }`; operator accounts only | ✅ |

Collection: `users` (BetterAuth's user collection + additional fields `role`, `phone`, `district`, `address`, `farmName`, `isVerified`).

---

## 3. Public APIs (batches, crops)

### 3.1 Crop master data (Admin CRUD - needed before batches)

Model: `modules/crop/crop.model.ts` - fields per docs/07: `name` (unique), `category` (Fruit, Vegetable, Rice & Grain, Fish, Honey & Dairy, Spice), `image`, `season`, `description`, `isActive` (default true), `createdAt`.

| Step | Method + Path | Middleware | Prerequisite | Key rules | Status |
|---|---|---|---|---|---|
| 3.1 | `GET /api/crops` | none | crop model | Public list returns ONLY `isActive: true` | ✅ |
| 3.2 | `GET /api/admin/crops` | `verifyToken`, `verifyAdmin` | 3.1 | Admin list returns active AND inactive | ✅ |
| 3.3 | `POST /api/crops` | `verifyToken`, `verifyAdmin` | 3.2 | Validate name (unique), category enum, image URL, season; default `isActive: true`; 409 on duplicate name | ✅ |
| 3.4 | `PATCH /api/crops/:id` | `verifyToken`, `verifyAdmin` | 3.3 | Partial update; also used to Activate/Deactivate (`isActive`) | ✅ |
| 3.5 | `DELETE /api/crops/:id` | `verifyToken`, `verifyAdmin` | 3.4 + batch model | **BR-07**: if any batch uses it → 409 "This crop is used by existing batches. Deactivate it instead." | ✅ |

### 3.2 Batch model + public reads

Model: `modules/batch/batch.model.ts` - fields per docs/07: `cropId`, `cropName`, `category`, `title`, `description`, `image`, `district`, `harvestDate`, `totalKg`, `availableKg`, `pricePerKg`, `minOrderKg`, `deliveryCharge`, `status` (`open`/`dispatched`/`delivered`/`cancelled`), `operatorName`, `operatorEmail`, `farmName`, `createdAt`.

| Step | Method + Path | Middleware | Prerequisite | Key rules | Status |
|---|---|---|---|---|---|
| 3.6 | `GET /api/batches` | none | batch model | Only `status: 'open'`; see query spec below | ✅ |
| 3.7 | `GET /api/batches/:id` | none | 3.6 | Invalid/unknown id → 404 (never a cast crash) | ✅ |

`GET /api/batches` query spec (Challenge 1 + 3):

| Param | Values | Server behavior |
|---|---|---|
| `search` | text | Case-insensitive regex on `title` OR `cropName` (escape input) |
| `category` | crop category | Exact match |
| `district` | one of 64 districts | Exact match |
| `sort` | `price-asc`, `price-desc`, `harvest-soonest` | Whitelist only → `pricePerKg: 1/-1` or `harvestDate: 1` |
| `page` | ≥ 1, default 1 | `skip((page - 1) * limit)` |
| `limit` | default 9 | Cap it (e.g. max 50) |

Implementation shape (Challenge 3):

```ts
const page = Math.max(1, Number(req.query.page) || 1);
const limit = Math.min(50, Number(req.query.limit) || 9);
const [batches, total] = await Promise.all([
  Batch.find(query).sort(sortBy).skip((page - 1) * limit).limit(limit),
  Batch.countDocuments(query),
]);
res.send({ batches, total, page, totalPages: Math.ceil(total / limit) });
```

Sold-out batches stay listed (`availableKg: 0` shows a Sold Out badge on the client).

---

## 5. Operator APIs (batches, orders, stats)

All routes use `verifyToken` + `verifyOperator` (write actions additionally require `isVerified`, already enforced by the middleware).

| Step | Method + Path | Prerequisite | Key rules | Status |
|---|---|---|---|---|
| 5.1 | `POST /api/batches` | 3.5, 3.6 | **BR-01**: crop must be active; `harvestDate` in the future; all numbers positive; `operatorName/Email/farmName` from the token user; `status: 'open'`, `availableKg = totalKg` | ✅ |
| 5.2 | `GET /api/operator/batches` | 5.1 | Own batches only (`operatorEmail: req.user.email`); optional `status` filter | ✅ |
| 5.3 | `GET /api/operator/batches/:id` | 5.2 | Own batch only, else 404 | ✅ |
| 5.4 | `PATCH /api/batches/:id` | 5.3 | **BR-06**: only while `open`; `totalKg` ≥ sold kg (`totalKg - availableKg`); never accepts `operatorEmail` or `availableKg` from the client | ✅ |
| 5.5 | `DELETE /api/batches/:id` | 5.4 | **BR-06**: only if no confirmed orders (409 otherwise) | ✅ |
| 5.6 | `PATCH /api/batches/:id/status` | 5.5 | Status rules below; updates the batch AND its orders | ✅ |
| 5.7 | `GET /api/batches/:id/orders` | 5.3 | Ownership check first; buyer list (name, phone, district, address, kg, amount, order + payment status) + summary (orders, kg sold, kg left, revenue) | ✅ |
| 5.8 | `GET /api/operator/stats` | 5.6 | Aggregation (`$match` + `$group` + `$sum`): total batches, open batches, total kg sold, total revenue from VALID payments of own batches | ✅ |

Batch status rules (BR-09) - only these transitions are allowed:

| From | To | Who | Effect on orders |
|---|---|---|---|
| `open` | `dispatched` | owner | confirmed → `dispatched` |
| `open` | `cancelled` | owner | confirmed → `cancelled`, paymentStatus → `refund_pending` |
| `dispatched` | `delivered` | owner | dispatched → `delivered` |

`delivered` and `cancelled` are final. Any other transition → 400.

---

## 4. Buyer APIs (orders, payments, stats)

Prerequisite: batches exist (5.1) so an order has real kg, price, delivery charge and a min order.

| Step | Method + Path | Middleware | Prerequisite | Key rules | Status |
|---|---|---|---|---|---|
| 4.1 | `POST /api/orders` | `verifyToken`, `verifyUser` | 5.1 | See order creation rules below; creates the order AND the Stripe Checkout session | ✅ |
| 4.2 | `GET /api/orders/my?status=` | `verifyToken`, `verifyUser` | order model | Own orders only (`buyerEmail`) | ✅ |
| 4.3 | `GET /api/orders/:id` | `verifyToken`, `verifyUser` | 4.2 | Own order only; same 404 for "missing" and "not yours" | ✅ |
| 4.4 | `POST /api/payments/checkout` | `verifyToken`, `verifyUser` | 4.1 | Own pending/unpaid order only; returns `checkoutUrl` | ✅ |
| 4.5 | `GET /api/payments/verify/:sessionId` | `verifyToken`, `verifyUser` | 4.4 | Asks Stripe (never trusts the URL id); confirms if paid | ✅ |
| 4.6 | `GET /api/payments/my?status=` | `verifyToken`, `verifyUser` | payments exist | Own records only | ✅ |
| 4.7 | `GET /api/user/stats` | `verifyToken`, `verifyUser` | order model | Aggregation: total orders, active orders (confirmed+dispatched), total kg purchased, total spent (paid only) | ✅ |

Order creation rules (server-side, all re-checked):

1. Batch exists, `status: 'open'`, `harvestDate` not passed (**BR-02**).
2. `quantityKg` is a whole number, ≥ `minOrderKg`, ≤ `availableKg` (**BR-03**).
3. `totalAmount = quantityKg × pricePerKg + deliveryCharge` - computed on the server, the client value is ignored (**BR-04**).
4. Copy batch fields into the order (`batchTitle`, `cropName`, `image`, `harvestDate`, `operatorEmail`, `farmName`, `pricePerKg`, `deliveryCharge`).
5. Buyer fields (`buyerName`, `buyerEmail`) come from the token user; `buyerPhone`, `deliveryDistrict`, `deliveryAddress` from the validated body.
6. Order is saved `pending` / `unpaid` with a unique `tranId`, then a Stripe Checkout session is created (see §8).

---

## 6. Admin APIs (crops, users, batches, payments, stats)

| Step | Method + Path | Middleware | Prerequisite | Key rules | Status |
|---|---|---|---|---|---|
| 6.1 | Crop CRUD (`/api/crops`, `/api/admin/crops`) | `verifyToken`, `verifyAdmin` | §3 | See steps 3.2 - 3.5 | ⬜ |
| 6.2 | `GET /api/admin/users?role=` | `verifyToken`, `verifyAdmin` | users | Role filter | ✅ |
| 6.3 | `PATCH /api/admin/users/:id/verify` | `verifyToken`, `verifyAdmin` | 6.2 | Operator only | ✅ |
| 6.4 | `GET /api/admin/batches?status=` | `verifyToken`, `verifyAdmin` | batch model | Read-only, all operators, status filter | ✅ |
| 6.5 | `GET /api/admin/payments?status=` | `verifyToken`, `verifyAdmin` | payments exist | All payment records, status filter, total valid revenue | ✅ |
| 6.6 | `GET /api/admin/stats` | `verifyToken`, `verifyAdmin` | 6.4, 6.5 | Aggregations: total users, total operators (+ pending verification), total batches, total revenue; plus chart data (e.g. revenue by crop category) | ✅ |

---

## 8. Payment integration and callbacks (Stripe)

> Implemented pieces: webhook, checkout session creation, verify endpoint, and the atomic `availableKg` decrement (Challenge 4).

### 8.1 Configuration

- `config/stripe.ts` - lazy shared client via `getStripe()` (throws a clear error if `STRIPE_SECRET_KEY` is missing).
- `.env`: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_CURRENCY`.
- Local webhook forwarding: `stripe listen --forward-to localhost:8000/api/payments/webhook`.

### 8.2 Flow

```text
Buyer            Client                Express API                 Stripe
  │                 │                      │                        │
  ├─ submit order ─►│ POST /api/orders ───►│ validate + total       │
  │                 │                      ├─ order pending/unpaid │
  │                 │                      │  + tranId              │
  │                 │                      ├─ create Checkout ────►│
  │                 │◄── checkoutUrl ──────│                        │
  │◄─ redirect to Stripe Checkout ─────────────────────────────────►│
  ├─ pay ───────────────────────────────────────────────────────────►│
  │                 │      webhook: checkout.session.completed      │
  │                 │                      │◄───────────────────────│
  │                 │                      ├─ verify signature     │
  │                 │                      ├─ order confirmed/paid │
  │                 │                      ├─ VALID payment record │
  │                 │                      └─ atomic availableKg -= kg
  │◄─ success page (?session_id=) ──► GET /api/payments/verify/:id ──►│ (idempotent re-check)
```

### 8.3 Webhook (secure verification)

| Item | Rule |
|---|---|
| Route | `POST /api/payments/webhook` |
| Body | RAW (`express.raw({ type: "application/json" })`), registered before `express.json()` |
| Signature | Header `stripe-signature`, checked with `stripe.webhooks.constructEvent(rawBody, signature, STRIPE_WEBHOOK_SECRET)` |
| Invalid/missing signature | 400, no processing |
| Missing webhook secret | 500 with a clear message |
| `checkout.session.completed` | If `payment_status === "paid"` → confirm order |
| `checkout.session.expired` | Order `failed` + CANCELLED payment record |
| Other events | Ignored |
| Response | 200 quickly (stop retries) or 500 (let Stripe retry) |

### 8.4 Confirmation rules (idempotent)

1. Load the order by `metadata.orderId`; missing → stop.
2. Already `paymentStatus: "paid"` → do nothing (webhook and success page can both arrive).
3. Compare `session.amount_total` with `Math.round(order.totalAmount * 100)` - mismatch → error, do not confirm.
4. Conditional update `markOrderPaid()` - only one callback can win.
5. Create exactly one VALID payment record.
6. Decrement the batch atomically (**Challenge 4**, once the batch model exists):

```ts
const updated = await Batch.findOneAndUpdate(
  { _id: order.batchId, status: "open", availableKg: { $gte: order.quantityKg } },
  { $inc: { availableKg: -order.quantityKg } },
  { returnDocument: "after" }
);

if (!updated) {
  // The kg is gone: keep the VALID payment for the refund.
  await Order.findByIdAndUpdate(order._id, {
    status: "cancelled",
    paymentStatus: "refund_pending",
  });
}
```

Never read `availableKg`, subtract in JavaScript and save it back.

### 8.5 Success / failure pages

| Page | Data | Behavior |
|---|---|---|
| `/payment/success?session_id=` | Order (batch, kg, amount, tranId) | Calls verify endpoint; shows "sold out, refund pending" when applicable |
| `/payment/cancel?order_id=` | - | "Nothing was charged" + retry button |
| `/payment/fail` | - | "Nothing was charged" + back to batch |

Currency note: Stripe Checkout charges BDT, the currency of every stored total. `STRIPE_CURRENCY` must be `bdt`, and the API refuses to create a session in another currency.

---

## 7. AI APIs

Prerequisite: batches and crops exist so the prompt can include real data.

| Step | Method + Path | Middleware | Rules | Status |
|---|---|---|---|---|
| 7.1 | `POST /api/ai/harvest-assistant` | `verifyToken`, `verifyUser` | Body `{ message }`; module `modules/ai`; system instruction (friendly KrishiHaat farm-produce assistant, stay on topic); inject open batches + crop list from MongoDB; return `{ reply }`; Gemini failures → 502 friendly message | ⬜ |
| 7.2 (optional) | `POST /api/ai/batch-description` | `verifyToken`, `verifyOperator` | Body `{ cropName, district, quality }` → suggested description | ⬜ |

Rules: the Gemini key is used ONLY on the server (`GEMINI_API_KEY`); the client calls our API, never Gemini directly.

---

## 9. Validation, business rules, error handling and dependencies

### 9.1 Validation (manual, no zod)

| Area | Field | Rule |
|---|---|---|
| Register (client) | password | ≥ 6 chars, 1 uppercase, 1 lowercase |
| Register | role | Only `user`/`operator`; server stores `user` for anything else |
| Register | farmName | Required for operators |
| Batch | harvestDate | Future date |
| Batch | numbers | `totalKg`, `pricePerKg`, `minOrderKg`, `deliveryCharge` all positive |
| Batch edit | totalKg | Never below sold kg |
| Order | quantityKg | Whole number, ≥ `minOrderKg`, ≤ `availableKg` |
| Query params | sort, status, role | Whitelist only |
| Search | search text | Escape regex characters |
| Params | `:id` | `mongoose.isValidObjectId` before querying |

### 9.2 Business rules checklist

- **BR-01** Verified operator + active crop to create a batch.
- **BR-02** Order only from `open` batches before `harvestDate`.
- **BR-03** Quantity whole, ≥ min, ≤ available.
- **BR-04** `totalAmount` server-calculated only.
- **BR-05** `availableKg` decreases only after a validated Stripe payment; 0 → Sold Out.
- **BR-06** Edit only while `open` (`totalKg` ≥ sold); delete only without confirmed orders.
- **BR-07** Used crops cannot be deleted - deactivate instead.
- **BR-08** Buyer sees own orders; operator sees own batches and their orders.
- **BR-09** `delivered` and `cancelled` are final batch states.
- **BR-10** Admin is never created through registration.
- **BR-11** Payment confirmation only after Stripe confirms amount + session.

### 9.3 Status machines

```text
Batch:   open ─► dispatched ─► delivered
           └──► cancelled

Order:   pending ─► confirmed ─► dispatched ─► delivered
             ├───► failed
             └───► cancelled (refund_pending when paid)

Payment: unpaid ─► paid ─► refund_pending
Record:  VALID | FAILED | CANCELLED
```

### 9.4 HTTP status codes

| Code | When |
|---|---|
| 200 | Read/update OK |
| 201 | Created (order, batch, crop) |
| 400 | Validation or business-rule violation |
| 401 | Missing/invalid token |
| 403 | Wrong role, unverified operator |
| 404 | Resource missing (or not yours) |
| 409 | Conflict (crop in use, batch has confirmed orders, duplicate crop name) |
| 502 | Stripe/Gemini upstream failure |
| 500 | Unexpected error |

### 9.5 Dependencies

Runtime (server): `express`, `mongoose`, `cors`, `dotenv`, `jsonwebtoken`, `better-auth` (+ `mongodb`), `stripe`, `@google/generative-ai`.
Dev: `typescript`, `tsx`, `@types/node`, `@types/express`, `@types/cors`, `@types/jsonwebtoken`.
Not allowed: `axios`, `zod`, `nodemon` (use native `fetch`, manual validation, `tsx watch`).

### 9.6 5-collection data map

| Collection | Module | Created by |
|---|---|---|
| `users` | `modules/user` | BetterAuth register, profile update, admin |
| `crops` | `modules/crop` | Admin CRUD |
| `batches` | `modules/batch` | Verified operator |
| `orders` | `modules/order` | Buyer |
| `payments` | `modules/payment` | Stripe flow (webhook/verify) |

BetterAuth's `session`, `account` and `verification` collections are auth internals and not among the 5.

### 9.7 Review checkpoint (fill after every step)

```text
Step: ______________________________  (e.g. 3.6 GET /api/batches)
- [ ] npx tsc --noEmit passes
- [ ] Happy path checked (200/201 + expected JSON)
- [ ] No token checked (401)
- [ ] Wrong role checked (403)
- [ ] Invalid input checked (400)
- [ ] Ownership scoping checked (no IDOR)
- [ ] No secrets in code or logs
- [ ] User approved → commit allowed
```

**Never commit without approval.**

### Completed checkpoint - 3.1 `GET /api/crops`

```text
Step: 3.1  GET /api/crops
- [x] npx tsc --noEmit passes
- [x] Happy path checked (200 + expected JSON envelope)
- [x] Inactive crops excluded (verified with 2 active + 1 inactive temp crops)
- [x] Result sorted by name
- [x] No secrets in code or logs
- [ ] No token checked (401) - not applicable, public endpoint
- [ ] Wrong role checked (403) - not applicable, public endpoint
- [ ] User approved -> commit allowed
```

### Completed checkpoint - 3.2 `GET /api/admin/crops`

```text
Step: 3.2  GET /api/admin/crops
- [x] npx tsc --noEmit passes
- [x] Happy path checked (200, includes active AND inactive crops)
- [x] No token checked (401)
- [x] Wrong role checked (403 with a buyer token)
- [x] Public GET /api/crops still excludes inactive crops
- [x] No secrets in code or logs
- [ ] User approved -> commit allowed
```

### Completed checkpoint - 3.3 `POST /api/crops`

```text
Step: 3.3  POST /api/crops
- [x] npx tsc --noEmit passes
- [x] Happy path checked (201, isActive defaults to true)
- [x] No token checked (401)
- [x] Wrong role checked (403 with a buyer token)
- [x] Invalid input checked (400 missing fields, 400 bad category)
- [x] Duplicate name checked (409)
- [x] New crop appears in the public GET /api/crops list
- [x] No secrets in code or logs
- [ ] User approved -> commit allowed
```

### Completed checkpoint - 3.4 `PATCH /api/crops/:id`

```text
Step: 3.4  PATCH /api/crops/:id
- [x] npx tsc --noEmit passes
- [x] Happy path checked (200, fields updated, deactivate keeps it in the admin list)
- [x] No token checked (401)
- [x] Wrong role checked (403 with a buyer token)
- [x] Invalid id checked (404, no cast crash)
- [x] Missing resource checked (404)
- [x] Invalid input checked (400 bad category, 400 isActive, 400 empty body)
- [x] Duplicate name checked (409)
- [x] No secrets in code or logs
- [ ] User approved -> commit allowed
```

### Completed checkpoint - 3.5 `DELETE /api/crops/:id`

```text
Step: 3.5  DELETE /api/crops/:id
Note: BR-07 needs batch data, so batch.model.ts and a minimal
      batch.service.ts (countBatchesByCrop) were created first.
- [x] npx tsc --noEmit passes
- [x] Happy path checked (200 + document really removed)
- [x] No token checked (401)
- [x] Wrong role checked (403 with a buyer token)
- [x] Invalid id checked (404, no cast crash)
- [x] Missing resource checked (404)
- [x] BR-07 checked (409 while a batch uses the crop)
- [x] No secrets in code or logs
- [ ] User approved -> commit allowed
```

### Completed checkpoint - 3.6 `GET /api/batches`

```text
Step: 3.6  GET /api/batches
- [x] npx tsc --noEmit passes
- [x] Happy path checked (200, only status 'open', default limit 9)
- [x] Search checked (title + cropName, case-insensitive, regex escaped)
- [x] Category and district filters checked
- [x] Sort checked (price-asc, price-desc, harvest-soonest)
- [x] Pagination checked (page/limit, total, totalPages, distinct pages)
- [x] No token / role checks - not applicable, public endpoint
- [x] No secrets in code or logs
- [ ] User approved -> commit allowed
```

### Completed checkpoint - 3.7 `GET /api/batches/:id`

```text
Step: 3.7  GET /api/batches/:id
- [x] npx tsc --noEmit passes
- [x] Happy path checked (200, open and dispatched batches both readable)
- [x] Invalid id checked (404, no cast crash)
- [x] Missing resource checked (404)
- [x] No token / role checks - not applicable, public endpoint
- [x] No secrets in code or logs
- [ ] User approved -> commit allowed
```

### Completed checkpoint - 5.1 `POST /api/batches`

```text
Step: 5.1  POST /api/batches
Note: shared utils/httpError.ts created (now used by crop + batch
      services) and crop.service.getCropById() added for BR-01.
- [x] npx tsc --noEmit passes
- [x] Happy path checked (201, operator fields from token, status open,
      availableKg = totalKg, cropName/category copied)
- [x] No token checked (401)
- [x] Wrong role checked (403 buyer, 403 unverified operator)
- [x] Invalid input checked (400 missing fields, past date, negative price)
- [x] BR-01 checked (400 inactive crop, 400 unknown crop)
- [x] Field injection ignored (operatorEmail, farmName, availableKg, status)
- [x] No secrets in code or logs
- [ ] User approved -> commit allowed
```

### Completed checkpoint - 5.2 `GET /api/operator/batches`

```text
Step: 5.2  GET /api/operator/batches
- [x] npx tsc --noEmit passes
- [x] Happy path checked (200, only the token operator's batches)
- [x] Cross-operator isolation checked (operator B never sees A's batches)
- [x] Optional ?status= filter checked
- [x] No token checked (401)
- [x] Wrong role checked (403 with a buyer token)
- [x] No secrets in code or logs
- [ ] User approved -> commit allowed
```

### Completed checkpoint - 5.3 `GET /api/operator/batches/:id`

```text
Step: 5.3  GET /api/operator/batches/:id
- [x] npx tsc --noEmit passes
- [x] Happy path checked (200 for the owner)
- [x] Ownership checked (another operator gets 404, not the batch)
- [x] Invalid id checked (404, no cast crash)
- [x] No token checked (401)
- [x] Wrong role checked (403 with a buyer token)
- [x] No secrets in code or logs
- [ ] User approved -> commit allowed
```

### Completed checkpoint - 5.4 `PATCH /api/batches/:id`

```text
Step: 5.4  PATCH /api/batches/:id
- [x] npx tsc --noEmit passes
- [x] Happy path checked (200, title/price updated)
- [x] Ownership checked (another operator gets 404)
- [x] BR-06 checked (400 on a dispatched batch, 400 when totalKg < sold kg)
- [x] availableKg recalculated (totalKg 150 with 30 sold -> availableKg 120)
- [x] Invalid input checked (400 past date, 400 negative price, 400 empty body)
- [x] Whitelist checked (status/operatorEmail/cropId ignored -> 400 Nothing to update)
- [x] No token checked (401)
- [x] Wrong role checked (403 with a buyer token)
- [x] No secrets in code or logs
- [ ] User approved -> commit allowed
```

### Completed checkpoint - 5.5 `DELETE /api/batches/:id`

```text
Step: 5.5  DELETE /api/batches/:id
Note: the guard counts orders in confirmed, dispatched or delivered
      state (not only "confirmed"), so a delivered batch is never deletable.
- [x] npx tsc --noEmit passes
- [x] Happy path checked (200 + document really removed)
- [x] Ownership checked (another operator gets 404)
- [x] Invalid id checked (404)
- [x] BR-06 checked (409 with a confirmed order, 409 with a delivered order)
- [x] Non-blocking orders (pending, failed) allow deletion
- [x] No token checked (401)
- [x] Wrong role checked (403 with a buyer token)
- [x] No secrets in code or logs
- [ ] User approved -> commit allowed
```

### Completed checkpoint - 5.6 `PATCH /api/batches/:id/status`

```text
Step: 5.6  PATCH /api/batches/:id/status
- [x] npx tsc --noEmit passes
- [x] BR-09 transitions checked (open->dispatched, dispatched->delivered,
      open->cancelled)
- [x] Orders followed the batch (confirmed->dispatched, dispatched->delivered,
      confirmed->cancelled + refund_pending)
- [x] Forbidden transitions checked (dispatch twice, delivered->anything,
      dispatched->cancelled) -> 400
- [x] Invalid target checked (status "open") -> 400
- [x] Ownership checked (another operator gets 404)
- [x] No token checked (401)
- [x] Wrong role checked (403 with a buyer token)
- [x] No secrets in code or logs
- [ ] User approved -> commit allowed
```

### Completed checkpoint - 5.7 `GET /api/batches/:id/orders`

```text
Step: 5.7  GET /api/batches/:id/orders
- [x] npx tsc --noEmit passes
- [x] Happy path checked (200, 3 orders returned for the owner)
- [x] Summary correct (orders 3, kg sold 30, kg left 70, revenue 3720 = paid only)
- [x] Ownership checked (operator B gets 404)
- [x] Invalid id checked (404)
- [x] No token checked (401)
- [x] Wrong role checked (403 with a buyer token)
- [x] No secrets in code or logs
- [ ] User approved -> commit allowed
```

### Completed checkpoint - 5.8 `GET /api/operator/stats`

```text
Step: 5.8  GET /api/operator/stats
- [x] npx tsc --noEmit passes
- [x] Happy path checked (200)
- [x] Aggregation numbers correct (batches 3, open 2, kg sold 80, revenue 1500)
- [x] Revenue counts VALID payments only (FAILED excluded, other operator excluded)
- [x] No token checked (401)
- [x] Wrong role checked (403 with a buyer token)
- [x] No secrets in code or logs
- [ ] User approved -> commit allowed
```

### Completed checkpoint - 4.1 `POST /api/orders`

```text
Step: 4.1  POST /api/orders
Note: the Stripe session call was stubbed in the temp check (no real key
      available); everything else ran against the real database and app.
- [x] npx tsc --noEmit passes
- [x] Happy path checked (201, order saved, checkout URL returned)
- [x] Server-calculated total checked (1260) and injected values ignored
- [x] Buyer identity from token, batch snapshot copied, tranId generated
- [x] BR-02 checked (400 dispatched batch, 400 harvest date passed)
- [x] BR-03 checked (400 non-integer, 400 below minOrderKg, 400 above availableKg)
- [x] Missing resource checked (404 unknown batch)
- [x] No token checked (401)
- [x] Wrong role checked (403 with an operator token)
- [x] No secrets in code or logs
- [ ] User approved -> commit allowed
```

### Completed checkpoint - Challenge 4 (atomic kg decrement)

```text
Step: Challenge 4  no overselling inside confirmPaidOrder
- [x] npx tsc --noEmit passes
- [x] Two parallel signed webhooks for the last kg -> exactly one confirmed
- [x] availableKg never negative (10 available, two 8 kg orders -> 2 left)
- [x] Losing order cancelled/refund_pending with its VALID record kept
- [x] Replayed webhook does not decrement twice
- [ ] User approved -> commit allowed
```

### Completed checkpoint - 6.4 `GET /api/admin/batches`

```text
Step: 6.4  GET /api/admin/batches?status=
- [x] npx tsc --noEmit passes
- [x] Happy path checked (200, all operators, all statuses)
- [x] Status filter checked (?status=dispatched returns only dispatched)
- [x] No token checked (401)
- [x] Wrong role checked (403 with a buyer token)
- [x] No secrets in code or logs
- [ ] User approved -> commit allowed
```

### Completed checkpoint - 6.5 `GET /api/admin/payments`

```text
Step: 6.5  GET /api/admin/payments?status=
- [x] npx tsc --noEmit passes
- [x] Happy path checked (200, all records)
- [x] totalValidRevenue matches an independent sum (VALID only)
- [x] Status filter checked (?status=FAILED) and revenue stays filter-independent
- [x] No token checked (401)
- [x] Wrong role checked (403 with a buyer token)
- [x] No secrets in code or logs
- [ ] User approved -> commit allowed
```

### Completed checkpoint - 6.6 `GET /api/admin/stats`

```text
Step: 6.6  GET /api/admin/stats
- [x] npx tsc --noEmit passes
- [x] Happy path checked (200)
- [x] totalUsers / totalOperators / pendingOperators match independent counts
- [x] totalBatches and totalRevenue match independent counts
- [x] Chart data checked (orders per month, sum equals all orders, months sorted)
- [x] No token checked (401)
- [x] Wrong role checked (403 with a buyer token)
- [x] No secrets in code or logs
- [ ] User approved -> commit allowed
```

