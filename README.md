# MSO TECH backend

Node + Express 5 + MongoDB. Customers order gadgets, an admin works out the delivery price, the customer pays with
Paystack, and the shop sends the item on a bus from a park to someone who collects it.

## Who uses it

| Who | How they get in | What they do |
|---|---|---|
| Customer | Signs up (email code), or Google / Apple | Browses, requests orders, pays, calls the bus driver, confirms receipt |
| Admin | Created by the superadmin. `/staff/login` | Products, quotes delivery prices, hands items to buses, support, disputes |
| Superadmin | Created once with `npm run create-superadmin` | Everything an admin does, plus creates/removes admins and resolves disputes |

There are no driver accounts. Customers have no phone number. Staff have one, unique across staff.

## An order's life

1. **Request** `POST /orders/request` -> `awaiting_quote`. The customer's cart and address go to the shop. Nothing is paid.
   Admins get a notification, a live event and an email.
2. **Delivery price** `POST /admin/orders/:id/quote { deliveryFee, note }` -> `awaiting_payment`. The admin works the price out
   from the current bus fare. It can be changed until the customer pays. The customer gets a notification and an email.
3. **Pay** `POST /orders/:id/pay` -> open `payment.authorizationUrl` -> `POST /orders/:id/verify-payment` -> `paid`.
   (Paystack's webhook confirms too, if the app is closed.) Stock is taken here.
4. **Packing** `PATCH /admin/orders/:id/status { status: "processing" }`.
5. **Handover** `POST /admin/orders/:id/handover` -> `out_for_delivery` ("on the bus"). The admin enters the bus/company, plate,
   bus driver's phone (and name), from park, destination park, departure time, travel hours and at least one photo (no limit on the number of photos).
   The customer is notified with the driver's number and an estimated arrival. Send it again to correct a detail (photos are added).
6. **Received** `POST /orders/:id/received` -> `delivered`. The customer taps "I received it". If something is wrong they open a dispute instead.

Cancel: the customer can cancel until the order is on the bus (`POST /orders/:id/cancel`); staff can cancel any open order.
A paid order that is cancelled goes to `refund_pending`; staff mark it refunded after refunding in Paystack.

There is no live map. The estimated arrival is the departure time plus the travel hours the admin entered, and is only an estimate.

## Setup

```bash
npm install
cp .env.example .env      # fill it in
npm run create-superadmin # once
npm start
```

Needs: `LINK` (MongoDB), `jwtSecretKey` (32+ characters), mail (`BREVO_API_KEY` or Gmail `email` + `password`),
Cloudinary (photos), Paystack keys, `MAPBOX_TOKEN` (address search through Mapbox Geocoding),
and for the Help screen `SUPPORT_MAIL` and `WHATSAPP_NUMBER`. Google/Apple sign-in need `GOOGLE_CLIENT_IDS` / `APPLE_CLIENT_IDS`.
Paystack's webhook URL is `POST /payments/paystack/webhook`.

### If you ran the old driver version

```bash
npm run migrate-to-bus-delivery           # shows what it would do
npm run migrate-to-bus-delivery -- --yes  # deletes driver accounts, closes old unpaid orders, cleans old fields
```

## Tests

```bash
npm test                                   # no database needed
TEST_MONGO_URL=mongodb://127.0.0.1:27017/mso-tech-test npm run test:integration
```

The integration run starts the real app against a real MongoDB (email, photos, Paystack and Google are stubbed) and walks every
flow below. It **wipes** the database you give it, so the name must contain `test`.

## API (all JSON: `{ message, data, meta? }`)

Send `Authorization: Bearer <token>`. Chat, support, dispute and notification records have both `id` and `_id`.

**Customer**
- `POST /auth/signup | verify-otp | resend-otp | login | google | apple | forgot-password | verify-reset-otp | reset-password`
- `GET|PATCH /auth/me` · `POST /auth/change-password | logout` · `DELETE /auth/me`
- `GET /products/list | categories | deals | :id`
- `GET|POST|PATCH|DELETE /cart...`
- `GET /locations/search?q=&lng=&lat=` · `GET /locations/reverse?lng=&lat=` · `GET /locations/mine` · `POST /locations/create` · `PATCH|DELETE /locations/:id`
  (`isDefault: true` moves the default; there is always exactly one; the first saved address is the default)
- `POST /orders/request { items?, locationId | newLocation{address,lat,lng,recipientName}, note? }`
  - No phone number is sent. The bus driver's number is entered by an admin at handover.
  - `items` is optional: the server cart is used when it is missing. The cart is emptied by the request.
- `GET /orders` · `GET /orders/:id` · `POST /orders/:id/pay | verify-payment | cancel | received`
- Order JSON: `status`, `items`, `subtotal`, `deliveryFee`, `total`, `quote{by,at,note}`, `address`, `note`, `payment`,
  `handover{transportName,plateNumber,driverName,driverPhone,fromPark,destinationPark,departureAt,travelHours,estimatedArrival,photos[]}`
  (only once handed over), `receivedAt`, `history[]`.

**Chat and calls** (per order, customer <-> staff)
- `GET /chat/orders/:id?limit=&before=` · `POST /chat/orders/:id { content }` · `POST /chat/orders/:id/read`
- `GET /chat/unread` -> `{ total, orders:[{orderId,count}] }` for badges (staff see every order)
- `GET /chat/orders/:id/contacts` -> customer: `{ busDriver }` · staff: `{ customer, recipient, busDriver }` (`busDriver` is `null` until the handover)

**Notifications** (customers and staff)
- `GET /notifications?page=&limit=` (`meta.unread` for the badge) · `PATCH /notifications/:id/read` · `POST /notifications/read-all`
- `DELETE /notifications/:id` · `DELETE /notifications`

**Support** (three ways to reach the shop: email, WhatsApp, or message the admins in the app)
- `GET /support/contact` -> `{ email, mailto, whatsapp, whatsappUrl, inApp }` (from `SUPPORT_MAIL`, `WHATSAPP_NUMBER`; empty = hide that button)
- `POST /support { message }` · `GET /support/mine`

**Disputes** (customer vs the shop; allowed once the order is on the bus or delivered)
- `POST /disputes { orderNumber, reason, description, images? }` · `GET /disputes/mine` · `GET /disputes/order/:orderNumber`
- `POST /disputes/order/:orderNumber/comments | evidence`
- Reasons: Item not received, Item damaged, Wrong item, Missing items, Bus driver unreachable, Delivery took too long, Other.
- Staff: `GET /disputes/all` · `PUT .../review` (admin, superadmin) · `.../escalate` (admin) · `.../resolve` and `DELETE` (superadmin)

**Admin and superadmin**
- `POST /staff/login` · `GET /staff/me | all` · superadmin: `POST /staff/create-admin` · `PATCH /staff/:id/active` · `DELETE /staff/:id`
- `GET /admin/dashboard` (includes `awaitingQuote`) · `GET /admin/orders?status=&q=&needsAttention=1` · `GET /admin/orders/:id`
- `POST /admin/orders/:id/quote` · `POST /admin/orders/:id/handover` · `PATCH /admin/orders/:id/status` (`processing`, `delivered`, `cancelled`)
- `POST /admin/orders/:id/refunded | clear-attention`
- `GET /admin/customers` · `PATCH /admin/users/:id/ban | suspend`
- `GET /support/admin?status=open|replied|resolved` · `POST /support/admin/:id/reply { text } | resolve`
- Products: `POST /products/create` · `PUT /products/:id` · `PATCH /products/:id/stock` · `PUT|DELETE /products/:id/discount` · `DELETE /products/:id`
- `POST /uploads/image`

## Live events (Socket.io)

Connect with `{ auth: { token } }`. Everyone joins `user:<id>`; staff also join `admins`. Emit `joinOrder` with an order id to follow one order.

- Order: `order:requested`, `order:quoted`, `order:paid`, `order:out-for-delivery`, `order:delivered`, `order:cancelled`, `order:updated`,
  `order:attention` (staff). Payload: `{ id, orderNumber, status }`.
- `chat:message` -> `{ id, orderNumber, status, orderId, message }` (bump the badge without refetching).
- `notification:new` -> the notification (bump the bell).
- `dispute:created | updated | deleted`, and for admins `customer:new`, `product:created`, `staff:created`.
