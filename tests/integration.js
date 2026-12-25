// Full run against a REAL MongoDB. Email, photos, Paystack and Google are stubbed.
//   TEST_MONGO_URL=mongodb://127.0.0.1:27017/mso-tech-test npm run test:integration
// It DROPS that database first, so the name must contain "test".
// Integration test against a real MongoDB. External services are stubbed.
const path = require("path");
const B = path.join(__dirname, "..");
const R = (p) => require(path.join(B, p));
const TEST_URL = process.env.TEST_MONGO_URL;
if (!TEST_URL || !/test/i.test(TEST_URL.split("/").pop().split("?")[0])) {
  console.error('Set TEST_MONGO_URL to a database whose name contains "test" (it is wiped on every run).');
  process.exit(2);
}
Object.assign(process.env, {
  // a real .env must not change this run: dotenv never overrides what is already set
  adminCode: "", BREVO_API_KEY: "", email: "", password: "", TRUST_PROXY: "", CLIENT_URL: "", APPLE_CLIENT_IDS: "",
  NODE_ENV: "test", jwtSecretKey: "x".repeat(40), LINK: TEST_URL,
  PAYSTACK_SECRET_KEY: "sk_test_abc", STORE_LAT: "6.5244", STORE_LNG: "3.3792", STORE_ADDRESS: "Store",
  MAPBOX_TOKEN: "fake", SUPPORT_MAIL: "help@mso.test", SUPPORT_EMAIL: "", WHATSAPP_NUMBER: "+2348000000000",
  cloudname: "x",
});
const codes = {}, notices = [];
const email = R("utils/email");
email.sendOtpEmail = async (to, code) => { codes[to] = code; return true; };
email.sendNoticeEmail = async (to, subject, body) => { notices.push({ to, subject }); return true; };
const cloud = R("utils/cloudinary");
cloud.uploadImage = async (f) => (/^https?:/.test(f) ? f : "https://img.test/" + Math.random().toString(36).slice(2) + ".jpg");
cloud.uploadImages = async (fs, folder, max = 8) => (Array.isArray(fs) ? fs.slice(0, max) : []).map((f) => (/^https?:/.test(f) ? f : "https://img.test/" + Math.random().toString(36).slice(2) + ".jpg"));
const limits = R("middleware/limits");
for (const k of Object.keys(limits)) limits[k] = (req, res, next) => next();
const axios = require(path.join(B, "node_modules/axios"));
const axiosCalls = [];
axios.get = async (url, cfg) => {
  axiosCalls.push({ m: "get", url, cfg });
  if (url.includes("api.mapbox.com/search/geocode/v6/reverse")) return { data: { features: [{ geometry: { coordinates: [3.35, 6.6] }, properties: { name: "Marina Rd", full_address: "Marina Rd, Lagos Island, Lagos" } }] } };
  if (url.includes("api.mapbox.com/search/geocode")) return { data: { features: [{ geometry: { coordinates: [3.35, 6.61] }, properties: { name: "Ikeja City Mall", full_address: "Obafemi Awolowo Way, Ikeja, Lagos" } }] } };
  throw new Error("unexpected GET " + url);
};
axios.post = async (url, body, cfg) => {
  axiosCalls.push({ m: "post", url, body, cfg });
  throw new Error("unexpected POST " + url);
};
const mongoose = require(path.join(B, "node_modules/mongoose"));
const bcrypt = require(path.join(B, "node_modules/bcryptjs"));
const paystack = R("utils/paystack");
const Order = R("models/order");
const attempts = {}; // reference -> the amount that attempt was started for
paystack.initialize = async ({ reference, amountNaira }) => { attempts[reference] = amountNaira; return { authorizationUrl: "https://pay.test/" + reference, accessCode: "ac", reference }; };
paystack.verify = async (ref) => ({ ok: ref in attempts, amountKobo: (attempts[ref] || 0) * 100, currency: "NGN", reference: ref, message: "ok" });

const http = require("http");
const crypto = require("crypto");
const { Server } = require(path.join(B, "node_modules/socket.io"));
const { io: ioc } = require(path.join(B, "node_modules/socket.io-client"));
const createApp = R("app");
const { setupSocket } = R("socket");
const Staff = R("models/staff");
const User = R("models/user");

let pass = 0, fail = 0;
const check = (name, cond, detail) => {
  if (cond) { pass++; console.log("  ok  ", name); }
  else { fail++; console.log("  FAIL", name, detail !== undefined ? "=> " + JSON.stringify(detail).slice(0, 300) : ""); }
};
let base;
const call = async (method, p, body, token) => {
  const r = await fetch(base + p, { method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
  let json = null; try { json = await r.json(); } catch {}
  return { status: r.status, body: json, data: json && json.data };
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const img = "data:image/png;base64,AAAA";

(async () => {
  await mongoose.connect(process.env.LINK);
  await mongoose.connection.dropDatabase();
  await Promise.all([Staff.init(), User.init(), Order.init()]);
  let r; // reused below
  const app = createApp();
  const server = http.createServer(app);
  const io = new Server(server, { cors: { origin: true } });
  app.set("io", io); setupSocket(io);
  await new Promise((r) => server.listen(0, r));
  base = "http://127.0.0.1:" + server.address().port;

  // ---------- staff ----------
  console.log("staff");
  await Staff.create({ email: "super@mso.test", userName: "Super", number: "+2348000000001", password: await bcrypt.hash("password1", 4), role: "superadmin" });
  const sl = await call("POST", "/staff/login", { email: "super@mso.test", password: "password1" });
  check("superadmin login", sl.status === 200, sl.body);
  const S = sl.data.token;
  const ca = await call("POST", "/staff/create-admin", { email: "admin@mso.test", userName: "Admin", number: "+2348000000002", password: "password1" }, S);
  check("superadmin creates an admin", ca.status === 201, ca.body);
  const A = (await call("POST", "/staff/login", { email: "admin@mso.test", password: "password1" })).data.token;
  r = await call("POST", "/staff/create-admin", { email: "admin3@mso.test", userName: "Admin3", number: "+2348000000003", password: "password1" }, A);
  check("an admin cannot create admins (403)", r.status === 403, r.body);
  r = await call("POST", "/staff/create-admin", { email: "admin3@mso.test", userName: "Admin3", number: "+2348000000002", password: "password1" }, S);
  check("admin with a duplicate staff phone -> 409", r.status === 409, r.body);
  r = await call("POST", "/staff/create-driver", { email: "d@x.test" }, A);
  check("drivers are gone: create-driver -> 404", r.status === 404, r.status);
  r = await call("POST", "/auth/driver/signup", { email: "d@x.test" });
  check("drivers are gone: driver signup -> 404", r.status === 404, r.status);
  r = await call("GET", "/admin/drivers", null, A);
  check("drivers are gone: /admin/drivers -> 404", r.status === 404, r.status);
  r = await call("GET", "/driver/orders", null, A);
  check("drivers are gone: /driver/* -> 404", r.status === 404, r.status);

  // ---------- customers ----------
  console.log("customers");
  const signup = (e, n) => call("POST", "/auth/signup", { email: e, userName: n, password: "password1" });
  const verify = async (e) => call("POST", "/auth/verify-otp", { email: e, otp: codes[e] });
  const mkCustomer = async (tag) => { await signup(`${tag}@x.test`, `Cust ${tag}`); return (await verify(`${tag}@x.test`)).data.token; };
  r = await signup("c1@x.test", "Cust One");
  check("customer signup", r.status === 201, r.body);
  r = await verify("c1@x.test");
  const C1 = r.data.token;
  check("customer verify returns a token", !!C1, r.body);
  await signup("c3@x.test", "Cust Three");
  r = await signup("c3@x.test", "Cust Three");
  check("unverified re-signup with the same email works", r.status === 201, r.body);
  // a leftover driver account from the old app can no longer sign in
  await User.collection.insertOne({ email: "old@x.test", userName: "Old Driver", password: await bcrypt.hash("password1", 4), role: "driver", verified: true, tokenVersion: 0 });
  r = await call("POST", "/auth/login", { email: "old@x.test", password: "password1" });
  check("a leftover driver account is refused (403)", r.status === 403, r.body);
  const C2 = await mkCustomer("c9");

  // ---------- product ----------
  r = await call("POST", "/products/create", { name: "Phone X", category: "Phones", basePrice: 100000, stock: 10, image: img }, A);
  check("create product", r.status === 201, r.body);
  const pid = r.data.id;

  // ---------- sockets ----------
  const sock = (token) => new Promise((res, rej) => { const s = ioc(base, { auth: { token }, transports: ["websocket"] }); s.on("connect", () => res(s)); s.on("connect_error", rej); });
  const sA = await sock(A), sC1 = await sock(C1);
  const evA = [], evC = [];
  for (const n of ["order:requested", "order:quoted", "order:paid", "order:out-for-delivery", "order:delivered", "order:cancelled", "chat:message", "notification:new"]) {
    sA.on(n, (p) => evA.push([n, p])); sC1.on(n, (p) => evC.push([n, p]));
  }
  const names = (ev) => ev.map((e) => e[0]);

  // ---------- 1. the customer sends a request ----------
  console.log("request, quote, pay");
  const request = (token, tag, extra = {}) => call("POST", "/orders/request", { items: [{ productId: pid, quantity: 2 }], newLocation: { address: "Ilorin " + tag, lat: 8.5, lng: 4.55 }, note: "Please be quick", ...extra }, token);
  const mailsBefore = notices.length;
  r = await request(C1, "one");
  check("customer sends a request", r.status === 201 && r.data.status === "awaiting_quote", r.body);
  const o1 = r.data;
  check("request: no payment started, no delivery fee, total = items", o1.deliveryFee === 0 && o1.total === 200000 && !o1.payment.reference, o1);
  check("request: comment saved", o1.note === "Please be quick", o1.note);
  r = await call("POST", "/orders/request", { items: [{ productId: pid, quantity: 1 }], newLocation: { address: "No phone", lat: 8.5, lng: 4.55 } }, C2);
  check("request from a second customer works", r.status === 201, r.body);
  const o2c = r.data;
  r = await call("POST", "/orders/request", { items: [], newLocation: { address: "x", lat: 1, lng: 1 } }, C1);
  check("empty request -> 400", r.status === 400, r.body);
  r = await call("POST", `/orders/${o1.id}/pay`, null, C1);
  check("cannot pay before the delivery price is set (400)", r.status === 400 && /delivery price/i.test(r.body.message), r.body);
  await sleep(200);
  check("admins get a request notification + email", notices.slice(mailsBefore).some((n) => /delivery request/i.test(n.subject) && n.to === "super@mso.test") && notices.slice(mailsBefore).some((n) => n.to === "admin@mso.test"), notices.slice(mailsBefore));
  check("admin sockets got order:requested and notification:new", names(evA).includes("order:requested") && names(evA).includes("notification:new"), names(evA));
  r = await call("GET", "/notifications", null, A);
  check("admin notification list has the request, unread", r.data.some((n) => n.type === "order_requested" && n.read === false && n.orderId === o1.id) && r.body.meta.unread >= 1, r.body.meta);
  r = await call("GET", "/orders", null, C1);
  check("customer sees the request in My orders", r.data.some((o) => o.id === o1.id && o.status === "awaiting_quote"), r.data.map((o) => o.status));

  // ---------- 2. the admin sets the delivery price ----------
  r = await call("POST", `/admin/orders/${o1.id}/quote`, { deliveryFee: 4500 }, C1);
  check("a customer cannot set the price (403)", r.status === 403, r.body);
  for (const bad of [-5, 1.5, "abc", 9999999]) {
    r = await call("POST", `/admin/orders/${o1.id}/quote`, { deliveryFee: bad }, A);
    check(`invalid price ${JSON.stringify(bad)} -> 400`, r.status === 400, r.body);
  }
  const mails2 = notices.length;
  r = await call("POST", `/admin/orders/${o1.id}/quote`, { deliveryFee: 4500, note: "Bus fare Ibadan to Ilorin" }, A);
  check("admin sets the delivery price", r.status === 200 && r.data.status === "awaiting_payment" && r.data.deliveryFee === 4500 && r.data.total === 204500 && r.data.quote.by === "Admin", r.body);
  await sleep(200);
  check("customer gets a notification, an email and a socket event", names(evC).includes("order:quoted") && notices.slice(mails2).some((n) => n.to === "c1@x.test" && /delivery price/i.test(n.subject)), { ev: names(evC), mails: notices.slice(mails2) });
  r = await call("GET", "/notifications", null, C1);
  check("customer notification says the price and total", r.data[0].type === "order_quoted" && /4,500/.test(r.data[0].body) && /204,500/.test(r.data[0].body) && r.body.meta.unread === 1, r.data[0]);
  r = await call("POST", `/admin/orders/${o1.id}/quote`, { deliveryFee: 5000, note: "Updated bus price" }, A);
  check("admin can change the price before payment", r.status === 200 && r.data.total === 205000, r.body);
  const firstTotal = 205000;

  // ---------- 3. the customer pays ----------
  r = await call("POST", `/orders/${o1.id}/pay`, null, C2);
  check("another customer cannot pay my order (404)", r.status === 404, r.body);
  r = await call("POST", `/orders/${o1.id}/pay`, null, C1);
  check("customer starts payment", r.status === 200 && /pay\.test/.test(r.data.payment.authorizationUrl) && r.data.payment.amountNaira === firstTotal, r.body);
  const ref1 = r.data.payment.reference;
  r = await call("POST", `/orders/${o1.id}/pay`, null, C1);
  const ref1b = r.data.payment.reference;
  check("a second attempt gets a new reference", ref1b && ref1b !== ref1, [ref1, ref1b]);
  r = await call("POST", `/orders/${o1.id}/verify-payment`, null, C1);
  check("payment confirmed -> paid", r.status === 200 && r.data.status === "paid" && r.data.payment.status === "paid", r.body);
  let prod = await call("GET", `/products/${pid}`);
  check("stock is taken when paid (10 - 2)", prod.data.stock === 8, prod.data.stock);
  r = await call("POST", `/admin/orders/${o1.id}/quote`, { deliveryFee: 1 }, A);
  check("price cannot change after payment (400)", r.status === 400, r.body);
  await sleep(150);
  check("admin told the order is paid", names(evA).includes("order:paid") && (await call("GET", "/notifications", null, A)).data.some((n) => n.type === "order_paid"), names(evA));

  // ---------- 4. packing and the bus handover ----------
  console.log("packing and handover");
  r = await call("POST", `/admin/orders/${o2c.id}/handover`, { transportName: "X", plateNumber: "AB1", driverPhone: "+2348077777777", destinationPark: "Ilorin", photos: [img] }, A);
  check("cannot hand over an order that is not paid (400)", r.status === 400, r.body);
  r = await call("PATCH", `/admin/orders/${o1.id}/status`, { status: "out_for_delivery" }, A);
  check("status endpoint no longer sets out_for_delivery (400)", r.status === 400, r.body);
  r = await call("PATCH", `/admin/orders/${o1.id}/status`, { status: "processing", note: "Packed" }, A);
  check("admin marks it as packing", r.status === 200 && r.data.status === "processing", r.body);
  const bus = { transportName: "Ibadan Express", plateNumber: "lsd-123-xy", driverName: "Mr Tunde", driverPhone: "+2348077777777", fromPark: "Ojo Park", destinationPark: "Ilorin Garage", departureAt: "2026-12-22T09:00:00.000Z", travelHours: 3, photos: [img] };
  for (const [field, label] of [["transportName", "bus"], ["plateNumber", "plate"], ["driverPhone", "phone"], ["destinationPark", "destination"]]) {
    r = await call("POST", `/admin/orders/${o1.id}/handover`, { ...bus, [field]: "" }, A);
    check(`handover without the ${label} -> 400`, r.status === 400, r.body);
  }
  r = await call("POST", `/admin/orders/${o1.id}/handover`, { ...bus, photos: [] }, A);
  check("handover without a photo -> 400", r.status === 400, r.body);
  r = await call("POST", `/admin/orders/${o1.id}/handover`, { ...bus, travelHours: 500 }, A);
  check("absurd travel time -> 400", r.status === 400, r.body);
  r = await call("POST", `/admin/orders/${o1.id}/handover`, bus, C1);
  check("a customer cannot hand over (403)", r.status === 403, r.body);
  const mails3 = notices.length;
  r = await call("POST", `/admin/orders/${o1.id}/handover`, bus, A);
  check("handover saved -> out_for_delivery", r.status === 200 && r.data.status === "out_for_delivery" && r.data.handover.plateNumber === "LSD-123-XY", r.body);
  check("estimated arrival = departure + travel time", new Date(r.data.handover.estimatedArrival).getTime() === new Date("2026-12-22T12:00:00.000Z").getTime(), r.data.handover);
  check("one photo saved", r.data.handover.photos.length === 1, r.data.handover.photos);
  await sleep(200);
  r = await call("GET", "/notifications", null, C1);
  const onway = r.data.find((n) => n.type === "order_on_the_way");
  check("customer notification has the bus driver's number and the estimate", onway && /\+2348077777777/.test(onway.body) && /Expected around/.test(onway.body) && /Ibadan Express/.test(onway.body), onway);
  check("customer emailed the bus details", notices.slice(mails3).some((n) => n.to === "c1@x.test" && /on its way/i.test(n.subject)), notices.slice(mails3));
  check("customer socket got order:out-for-delivery", names(evC).includes("order:out-for-delivery"), names(evC));
  r = await call("GET", `/orders/${o1.id}`, null, C1);
  check("customer sees the handover (bus, phone, photos) on the order", r.data.handover.driverPhone === "+2348077777777" && r.data.handover.photos.length === 1 && r.data.handover.destinationPark === "Ilorin Garage", r.data.handover);
  r = await call("POST", `/admin/orders/${o1.id}/handover`, { ...bus, driverPhone: "+2348088888888", photos: [img] }, A);
  check("handover can be corrected; photos are added", r.status === 200 && r.data.handover.driverPhone === "+2348088888888" && r.data.handover.photos.length === 2 && r.data.status === "out_for_delivery", r.body);

  // ---------- chat + calls ----------
  console.log("chat and calls");
  r = await call("POST", `/chat/orders/${o1.id}`, { content: "Has it left?" }, C1);
  check("customer messages the admin", r.status === 201 && r.data.id && r.data._id, r.body);
  r = await call("GET", "/chat/unread", null, A);
  check("admin unread = 1 on that order", r.data.total === 1 && r.data.orders[0].orderId === o1.id, r.data);
  r = await call("GET", "/chat/unread", null, C1);
  check("sender's own message is not unread", r.data.total === 0, r.data);
  await sleep(150);
  check("chat:message carries the message to the admin", evA.some((e) => e[0] === "chat:message" && e[1].message && e[1].message.content === "Has it left?" && e[1].orderId === o1.id), names(evA));
  r = await call("POST", `/chat/orders/${o1.id}/read`, null, A);
  r = await call("GET", "/chat/unread", null, A);
  check("mark as read clears the admin badge", r.data.total === 0, r.data);
  r = await call("POST", `/chat/orders/${o1.id}`, { content: "Yes, it left at 9am" }, A);
  check("admin replies", r.status === 201, r.body);
  r = await call("GET", "/chat/unread", null, C1);
  check("customer unread = 1", r.data.total === 1, r.data);
  r = await call("GET", `/chat/orders/${o1.id}/contacts`, null, C1);
  check("customer gets only the bus driver to call", r.data.busDriver && r.data.busDriver.number === "+2348088888888" && r.data.busDriver.plate === "LSD-123-XY" && !r.data.customer, r.data);
  r = await call("GET", `/chat/orders/${o1.id}/contacts`, null, A);
  check("admin gets the bus driver only (no customer or recipient number)", r.data.busDriver.number === "+2348088888888" && !r.data.customer && !r.data.recipient, r.data);
  r = await call("GET", `/chat/orders/${o1.id}/contacts`, null, C2);
  check("a stranger cannot get contacts (403)", r.status === 403, r.body);
  r = await call("GET", `/chat/orders/${o2c.id}/contacts`, null, C2);
  check("before the handover there is no bus driver", r.status === 200 && r.data.busDriver === null, r.data);
  for (let i = 0; i < 6; i++) await call("POST", `/chat/orders/${o1.id}`, { content: "msg " + i }, C1);
  r = await call("GET", `/chat/orders/${o1.id}?limit=3`, null, C1);
  const r2 = await call("GET", `/chat/orders/${o1.id}?limit=100&before=${encodeURIComponent(r.body.meta.oldest)}`, null, C1);
  check("chat paging works", r.data.length === 3 && r.body.meta.hasMore === true && r2.data.length === 5 && !r2.data.some((m) => r.data.find((x) => x._id === m._id)), [r.body.meta, r2.data.length]);

  // ---------- 5. the customer confirms receipt ----------
  console.log("receipt");
  r = await call("POST", `/orders/${o2c.id}/received`, null, C2);
  check("cannot confirm receipt before it is on its way (400)", r.status === 400, r.body);
  r = await call("POST", `/orders/${o1.id}/received`, null, C2);
  check("another customer cannot confirm (404)", r.status === 404, r.body);
  r = await call("POST", `/orders/${o1.id}/received`, null, C1);
  check("customer taps 'I received it' -> delivered", r.status === 200 && r.data.status === "delivered" && r.data.receivedAt, r.body);
  r = await call("POST", `/orders/${o1.id}/received`, null, C1);
  check("second tap -> 400", r.status === 400, r.body);
  await sleep(150);
  check("admin told it was received", names(evA).includes("order:delivered") && (await call("GET", "/notifications", null, A)).data.some((n) => n.type === "order_delivered"), names(evA));
  r = await call("POST", `/orders/${o1.id}/cancel`, null, C1);
  check("a delivered order cannot be cancelled (400)", r.status === 400, r.body);

  // ---------- disputes ----------
  console.log("disputes");
  r = await call("POST", "/disputes", { orderNumber: o2c.orderNumber, reason: "Item not received", description: "My order is not here at all" }, C2);
  check("cannot report a problem on an order that is not on its way (400)", r.status === 400, r.body);
  r = await call("POST", "/disputes", { orderNumber: o1.orderNumber, reason: "Rider No-Show", description: "this reason is gone from the list" }, C1);
  check("old ride reasons are refused (400)", r.status === 400, r.body);
  r = await call("POST", "/disputes", { orderNumber: o1.orderNumber, reason: "Item damaged", description: "short" }, C1);
  check("description too short (400)", r.status === 400, r.body);
  r = await call("POST", "/disputes", { orderNumber: o1.orderNumber, reason: "Item damaged", description: "The screen was cracked when I opened it", images: [img] }, C2);
  check("someone else's order cannot be disputed (403)", r.status === 403, r.body);
  r = await call("POST", "/disputes", { orderNumber: o1.orderNumber, reason: "Item damaged", description: "The screen was cracked when I opened it", images: [img] }, C1);
  check("customer opens a dispute against the shop", r.status === 201 && r.data.against.role === "store" && r.data.evidence.length === 1 && r.data.id, r.body);
  r = await call("POST", "/disputes", { orderNumber: o1.orderNumber, reason: "Item damaged", description: "The screen was cracked when I opened it" }, C1);
  check("second dispute on the same order -> 409", r.status === 409, r.body);
  r = await call("POST", `/disputes/order/${o1.orderNumber}/comments`, { message: "Photos attached" }, C1);
  check("customer comments", r.status === 200, r.body);
  r = await call("GET", `/disputes/order/${o1.orderNumber}`, null, C2);
  check("stranger cannot read the dispute (403)", r.status === 403, r.body);
  r = await call("PUT", `/disputes/order/${o1.orderNumber}/review`, { note: "Looking into it" }, A);
  check("admin marks under review", r.status === 200 && r.data.status === "Under Review", r.body);
  await sleep(150);
  r = await call("GET", "/notifications", null, C1);
  check("customer notified of the review", r.data.some((n) => n.type === "dispute_updated" && /Looking into it/.test(n.body)), r.data.map((n) => n.type));
  r = await call("PUT", `/disputes/order/${o1.orderNumber}/resolve`, { status: "Resolved", note: "ok" }, A);
  check("admin cannot resolve (superadmin only, 403)", r.status === 403, r.body);
  r = await call("PUT", `/disputes/order/${o1.orderNumber}/resolve`, { status: "Resolved", note: "Replacement sent" }, S);
  check("superadmin resolves", r.status === 200 && r.data.status === "Resolved", r.body);
  r = await call("GET", "/disputes/all", null, A);
  check("admin lists disputes", r.status === 200 && r.data.length === 1, r.body);
  r = await call("GET", "/disputes/mine", null, C1);
  check("customer sees it in mine", r.data.length === 1, r.body);
  // a problem while it is still on the bus
  const o3 = (await request(C1, "three")).data;
  await call("POST", `/admin/orders/${o3.id}/quote`, { deliveryFee: 3000 }, A);
  await call("POST", `/orders/${o3.id}/pay`, null, C1);
  await call("POST", `/orders/${o3.id}/verify-payment`, null, C1);
  await call("POST", `/admin/orders/${o3.id}/handover`, bus, A);
  r = await call("POST", "/disputes", { orderNumber: o3.orderNumber, reason: "Bus driver unreachable", description: "His phone is switched off" }, C1);
  check("customer can report a problem while it is on the bus", r.status === 201, r.body);

  // ---------- payments: late, mismatch, webhook, cancelled ----------
  console.log("payment edge cases");
  const startPay = async (token, tag, fee) => {
    const o = (await request(token, tag)).data;
    await call("POST", `/admin/orders/${o.id}/quote`, { deliveryFee: fee }, A);
    return o;
  };
  const o4 = await startPay(C1, "four", 2000);
  const p4 = (await call("POST", `/orders/${o4.id}/pay`, null, C1)).data.payment.reference;
  await call("POST", `/admin/orders/${o4.id}/quote`, { deliveryFee: 2500, note: "Bus price went up" }, A);
  r = await call("POST", `/orders/${o4.id}/verify-payment`, null, C1);
  check("paying an out-of-date price is caught (409)", r.status === 409, r.body);
  r = await call("GET", `/admin/orders/${o4.id}`, null, A);
  check("mismatch flags the order for a refund review", r.data.payment.status === "mismatch" && /Review/.test(r.data.needsAttention), r.data.needsAttention);

  const o5 = await startPay(C1, "five", 2000);
  const p5 = (await call("POST", `/orders/${o5.id}/pay`, null, C1)).data.payment.reference;
  const rawBody = JSON.stringify({ event: "charge.success", data: { reference: p5 } });
  let w = await fetch(base + "/payments/paystack/webhook", { method: "POST", headers: { "Content-Type": "application/json", "x-paystack-signature": "bad" }, body: rawBody });
  check("webhook with a bad signature -> 401", w.status === 401, w.status);
  const sig = crypto.createHmac("sha512", process.env.PAYSTACK_SECRET_KEY).update(rawBody).digest("hex");
  w = await fetch(base + "/payments/paystack/webhook", { method: "POST", headers: { "Content-Type": "application/json", "x-paystack-signature": sig }, body: rawBody });
  await sleep(200);
  r = await call("GET", `/orders/${o5.id}`, null, C1);
  check("a signed webhook confirms the payment even if the app never calls verify", w.status === 200 && r.data.status === "paid", r.data.status);

  const o6 = await startPay(C1, "six", 1000);
  const p6 = (await call("POST", `/orders/${o6.id}/pay`, null, C1)).data.payment.reference;
  r = await call("PATCH", `/admin/orders/${o6.id}/status`, { status: "cancelled", note: "Out of stock" }, A);
  check("admin cancels an unpaid order", r.status === 200 && r.data.status === "cancelled", r.body);
  await sleep(150);
  r = await call("GET", "/notifications", null, C1);
  check("customer told it was cancelled", r.data.some((n) => n.type === "order_cancelled" && /Out of stock/.test(n.body)), r.data.map((n) => n.type));
  r = await call("POST", `/orders/${o6.id}/verify-payment`, null, C1);
  check("paying after cancellation is refused and flagged for refund", r.status === 400, r.body);
  r = await call("GET", `/admin/orders/${o6.id}`, null, A);
  check("late payment on a cancelled order -> refund_pending", r.data.payment.status === "refund_pending" && /refund/i.test(r.data.needsAttention), r.data);

  const o7 = (await request(C1, "seven")).data;
  r = await call("POST", `/orders/${o7.id}/cancel`, null, C1);
  check("customer cancels while waiting for the price", r.status === 200 && r.data.status === "cancelled", r.body);
  await sleep(150);
  check("staff told the customer cancelled", (await call("GET", "/notifications", null, A)).data.some((n) => n.type === "order_cancelled"), "");
  const stockBefore = (await call("GET", `/products/${pid}`)).data.stock;
  r = await call("POST", `/orders/${o5.id}/cancel`, null, C1);
  check("cancelling a paid order -> refund pending", r.status === 200 && r.data.payment.status === "refund_pending", r.body);
  r = await call("GET", `/products/${pid}`);
  check("stock is returned when a paid order is cancelled", r.data.stock === stockBefore + 2, [stockBefore, r.data.stock]);
  r = await call("POST", `/admin/orders/${o5.id}/refunded`, null, A);
  check("admin marks the refund", r.status === 200 && r.data.payment.status === "refunded", r.body);

  // an item that sold out cannot be quoted
  const o8 = (await call("POST", "/orders/request", { items: [{ productId: pid, quantity: 5 }], newLocation: { address: "Stock test", lat: 8.5, lng: 4.55 } }, C2)).data;
  await call("PATCH", `/products/${pid}/stock`, { stock: 1 }, A);
  r = await call("POST", `/admin/orders/${o8.id}/quote`, { deliveryFee: 2000 }, A);
  check("cannot quote an order whose item is out of stock (409)", r.status === 409, r.body);
  await call("PATCH", `/products/${pid}/stock`, { stock: 50 }, A);

  // ---------- notifications API ----------
  console.log("notifications");
  await call("POST", `/admin/orders/${o2c.id}/quote`, { deliveryFee: 1000 }, A); // gives customer 2 a notification of their own
  r = await call("GET", "/notifications?limit=2&page=1", null, C1);
  check("notifications are paged, newest first", r.data.length === 2 && r.body.meta.total > 2 && r.data[0].id && Date.parse(r.data[0].createdAt) >= Date.parse(r.data[1].createdAt), r.body.meta);
  const nid = r.data[0].id;
  r = await call("PATCH", `/notifications/${nid}/read`, null, C2);
  check("cannot touch another person's notification (404)", r.status === 404, r.body);
  r = await call("PATCH", `/notifications/${nid}/read`, null, C1);
  check("mark one as read", r.status === 200 && r.data.read === true, r.body);
  r = await call("POST", "/notifications/read-all", null, C1);
  r = await call("GET", "/notifications", null, C1);
  check("read-all clears the unread badge", r.body.meta.unread === 0, r.body.meta);
  r = await call("DELETE", `/notifications/${nid}`, null, C1);
  check("delete one", r.status === 200, r.body);
  r = await call("DELETE", "/notifications", null, C1);
  r = await call("GET", "/notifications", null, C1);
  check("clear all", r.data.length === 0 && r.body.meta.total === 0, r.body.meta);
  r = await call("GET", "/notifications", null, C2);
  check("clearing mine did not touch anyone else's", r.body.meta.total >= 1, r.body.meta);

  // ---------- admin views ----------
  console.log("admin");
  r = await call("GET", "/admin/dashboard", null, A);
  check("dashboard has awaitingQuote and no drivers", r.status === 200 && typeof r.data.awaitingQuote === "number" && r.data.drivers === undefined, r.data);
  r = await call("GET", "/admin/orders?status=awaiting_quote", null, A);
  check("admin filters the requests waiting for a price", r.data.length >= 1 && r.data.every((o) => o.status === "awaiting_quote"), r.data.map((o) => o.status));
  r = await call("GET", "/admin/orders?q=" + o1.orderNumber, null, A);
  check("admin order search", r.data.length === 1, r.body);
  r = await call("GET", "/admin/customers", null, A);
  check("admin lists customers", r.status === 200 && r.data.length >= 3, r.body);
  const c9 = await User.findOne({ email: "c9@x.test" });
  await call("PATCH", `/admin/users/${c9.id}/ban`, { banned: true, reason: "test" }, A);
  r = await call("GET", "/orders", null, C2);
  check("banned customer is blocked on the very next request", r.status === 403 || r.status === 401, r.body);

  // ---------- support ----------
  console.log("support");
  r = await call("GET", "/support/contact", null, C1);
  check("support contact: mail, WhatsApp link, in-app", r.data.email === "help@mso.test" && r.data.mailto === "mailto:help@mso.test" && r.data.whatsappUrl === "https://wa.me/2348000000000" && r.data.inApp === true, r.body);
  r = await call("POST", "/support", { message: "My order is taking long, please help" }, C1);
  check("customer messages support", r.status === 201 && r.data.id, r.body);
  const tid = r.data.id;
  r = await call("GET", "/support/admin?status=open", null, A);
  check("admin inbox lists it", r.status === 200 && r.data.length === 1, r.body);
  r = await call("GET", "/support/admin", null, C1);
  check("customer cannot open the admin inbox (403)", r.status === 403, r.body);
  r = await call("POST", `/support/admin/${tid}/reply`, { text: "On its way, check your order" }, A);
  check("admin replies", r.status === 200 && r.data.status === "replied", r.body);
  r = await call("GET", "/support/mine", null, C1);
  check("customer sees the reply", r.data[0].replies.length === 1, r.body);
  r = await call("POST", `/support/admin/${tid}/resolve`, null, A);
  check("admin resolves", r.status === 200 && r.data.status === "resolved", r.body);
  r = await call("POST", `/support/admin/notanid/reply`, { text: "x" }, A);
  check("bad id -> 400 (not 500)", r.status === 400, r.body);

  // ---------- address search + default address ----------
  console.log("addresses");
  r = await call("GET", "/locations/search?q=ilorin&lng=4.5&lat=8.5", null, C1);
  check("search returns app-shaped results", r.status === 200 && r.data[0].center[0] === 3.35 && r.data[0].place_name, r.body);
  r = await call("GET", "/locations/reverse?lng=3.35&lat=6.6", null, C1);
  check("reverse lookup", r.status === 200 && r.data[0].text === "Marina Rd", r.body);
  r = await call("GET", "/locations/mine", null, C1);
  check("exactly one default address", r.data.length >= 2 && r.data.filter((l) => l.isDefault).length === 1, r.data.map((l) => [l.address, l.isDefault]));
  const notDefault = r.data.find((l) => !l.isDefault);
  await call("PATCH", `/locations/${notDefault.id}`, { isDefault: true }, C1);
  r = await call("GET", "/locations/mine", null, C1);
  check("switching the default moves it", r.data.filter((l) => l.isDefault).length === 1 && r.data.find((l) => l.id === notDefault.id).isDefault, r.data.map((l) => [l.address, l.isDefault]));
  r = await call("POST", "/locations/create", { address: "Third Street", lat: 6.5, lng: 3.3, isDefault: true }, C1);
  check("create with isDefault:true makes it the default", r.status === 201 && r.data.isDefault === true, r.body);

  console.log(`\n${pass} passed, ${fail} failed`);
  sA.close(); sC1.close(); server.close();
  await mongoose.disconnect();
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error("CRASH", e); process.exit(2); });
