const User = require("../models/user");
const Order = require("../models/order");
const Product = require("../models/product");
const orders = require("../services/orders");
const { notifyOrder } = require("../socket");
const { presentOrder, presentUser } = require("../utils/serialize");
const { HttpError } = require("../utils/errors");
const { isObjectId, parsePage, escapeRegex, str } = require("../utils/validate");
const { ROLES, ORDER_STATUS: S, PAYMENT_STATUS: P } = require("../config/constants");

const dashboard = async (req, res) => {
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const weekAgo = new Date(Date.now() - 7 * 24 * 3600 * 1000);
  const paidOrders = { "payment.status": P.PAID, status: { $ne: S.CANCELLED } };
  const paidAt = "$payment.paidAt";

  // One pass over the orders: status counts, paid totals (all time, 7 days, today)
  // and the orders that need attention. Earlier this ran five separate scans.
  const [facets, customers, lowStock, activeDeals] = await Promise.all([
    Order.aggregate([
      {
        $facet: {
          byStatus: [{ $group: { _id: "$status", count: { $sum: 1 } } }],
          paid: [
            { $match: paidOrders },
            {
              $group: {
                _id: null,
                total: { $sum: "$total" },
                count: { $sum: 1 },
                weekTotal: { $sum: { $cond: [{ $gte: [paidAt, weekAgo] }, "$total", 0] } },
                weekCount: { $sum: { $cond: [{ $gte: [paidAt, weekAgo] }, 1, 0] } },
                todayTotal: { $sum: { $cond: [{ $gte: [paidAt, startOfDay] }, "$total", 0] } },
                todayCount: { $sum: { $cond: [{ $gte: [paidAt, startOfDay] }, 1, 0] } },
              },
            },
          ],
          attention: [{ $match: { needsAttention: { $ne: "" } } }, { $count: "n" }],
        },
      },
    ]),
    User.countDocuments({ role: ROLES.CUSTOMER }),
    Product.find({ stock: { $lte: 5 }, isActive: true }).select("name stock").sort({ stock: 1 }).limit(10),
    Product.countDocuments({
      "discount.type": { $exists: true },
      $or: [{ "discount.endsAt": null }, { "discount.endsAt": { $gt: new Date() } }],
    }),
  ]);

  const f = facets[0] || {};
  const counts = Object.fromEntries((f.byStatus || []).map((s) => [s._id, s.count]));
  const paid = f.paid?.[0] || {};
  const attention = f.attention?.[0]?.n || 0;

  res.json({
    message: "ok",
    data: {
      orders: counts,
      awaitingQuote: counts[S.AWAITING_QUOTE] || 0, // requests waiting for a delivery price
      revenue: {
        today: { revenue: paid.todayTotal || 0, orders: paid.todayCount || 0 },
        week: { revenue: paid.weekTotal || 0, orders: paid.weekCount || 0 },
        allTime: { revenue: paid.total || 0, orders: paid.count || 0 },
      },
      customers,
      lowStock: lowStock.map((p) => ({ id: p.id, name: p.name, stock: p.stock })),
      discountedProducts: activeDeals,
      ordersNeedingAttention: attention,
    },
  });
};

// ---------- Orders ----------

const listOrders = async (req, res) => {
  const { page, limit, skip } = parsePage(req.query);
  const filter = {};
  if (req.query.status) filter.status = String(req.query.status);
  if (req.query.needsAttention === "1") filter.needsAttention = { $ne: "" };
  const q = str(req.query.q, 60);
  if (q) {
    const rx = new RegExp(escapeRegex(q), "i");
    filter.$or = [{ orderNumber: rx }, { "customer.name": rx }, { "customer.email": rx }];
  }
  const [data, total] = await Promise.all([
    Order.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
    Order.countDocuments(filter),
  ]);
  res.json({ message: "Orders fetched", data: data.map(presentOrder), meta: { page, limit, total } });
};

const loadOrder = async (id) => {
  if (!isObjectId(id)) throw new HttpError(400, "Invalid order id");
  const order = await Order.findById(id);
  if (!order) throw new HttpError(404, "Order not found");
  return order;
};

const getOrder = async (req, res) => {
  res.json({ message: "Order fetched", data: presentOrder(await loadOrder(req.params.id)) });
};

// Sets (or changes) the delivery price. The customer is notified to pay.
const setQuote = async (req, res) => {
  const order = await loadOrder(req.params.id);
  const done = await orders.setQuote(
    order,
    { fee: req.body.deliveryFee, note: req.body.note, by: req.user.userName },
    req.app.get("io"),
  );
  res.json({ message: "Delivery price sent to the customer", data: presentOrder(done) });
};

// At the park: which bus took the item. Send again to correct it.
const handover = async (req, res) => {
  const order = await loadOrder(req.params.id);
  const done = await orders.recordHandover(order, req.body, req.user.userName, req.app.get("io"));
  res.json({ message: "Handover saved. The customer has been notified.", data: presentOrder(done) });
};

// Staff can move an order along. (Cancelling goes through the same refund + restock logic.)
const setStatus = async (req, res) => {
  const order = await loadOrder(req.params.id);
  const next = req.body.status;
  const allowed = [S.PROCESSING, S.DELIVERED, S.CANCELLED];
  if (!allowed.includes(next)) {
    throw new HttpError(400, `Status must be one of: ${allowed.join(", ")}. Use the handover form to put an order on a bus.`);
  }
  if ([S.DELIVERED, S.CANCELLED].includes(order.status)) throw new HttpError(400, `This order is already ${order.status}`);

  const io = req.app.get("io");
  if (next === S.CANCELLED) {
    const done = await orders.cancelOrder(order, { by: req.user.userName, reason: str(req.body.note, 200) || "Cancelled by staff" }, io);
    return res.json({ message: "Order cancelled", data: presentOrder(done) });
  }
  if (next === S.PROCESSING && order.status !== S.PAID) throw new HttpError(400, "Only a paid order can be marked as packing");
  if (next === S.DELIVERED && order.status !== S.OUT_FOR_DELIVERY) throw new HttpError(400, "Only an order that is on its way can be marked as delivered");

  order.status = next;
  order.history.push({ status: next, note: str(req.body.note, 200), by: req.user.userName });
  if (next === S.DELIVERED) order.receivedAt = new Date();
  await order.save();
  notifyOrder(io, order, next === S.DELIVERED ? "order:delivered" : "order:updated");
  res.json({ message: "Order updated", data: presentOrder(order) });
};

// After the money has been sent back from the Paystack dashboard.
const markRefunded = async (req, res) => {
  const order = await loadOrder(req.params.id);
  if (![P.REFUND_PENDING, P.MISMATCH, P.PAID].includes(order.payment.status)) {
    throw new HttpError(400, "Nothing to refund on this order");
  }
  order.payment.status = P.REFUNDED;
  order.needsAttention = "";
  order.history.push({ status: order.status, note: "Refunded", by: req.user.userName });
  await order.save();
  res.json({ message: "Marked as refunded", data: presentOrder(order) });
};

const clearAttention = async (req, res) => {
  const order = await loadOrder(req.params.id);
  order.needsAttention = "";
  await order.save();
  res.json({ message: "Cleared", data: presentOrder(order) });
};

// ---------- Customers ----------

const listCustomers = async (req, res) => {
  const { page, limit, skip } = parsePage(req.query);
  const filter = { role: ROLES.CUSTOMER };
  const q = str(req.query.q, 60);
  if (q) {
    const rx = new RegExp(escapeRegex(q), "i");
    filter.$or = [{ userName: rx }, { email: rx }];
  }
  const [data, total] = await Promise.all([
    User.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
    User.countDocuments(filter),
  ]);
  res.json({ message: "Customers fetched", data: data.map(presentUser), meta: { page, limit, total } });
};

const loadPerson = async (id) => {
  if (!isObjectId(id)) throw new HttpError(400, "Invalid id");
  const user = await User.findById(id);
  if (!user) throw new HttpError(404, "User not found");
  return user;
};

// { banned: true|false, reason }. Takes effect on the person's very next request.
const setBanned = async (req, res) => {
  const user = await loadPerson(req.params.id);
  user.banned = req.body.banned !== false;
  user.bannedReason = user.banned ? str(req.body.reason, 200) : "";
  user.tokenVersion += 1;
  await user.save();
  res.json({ message: user.banned ? "User banned" : "User unbanned", data: presentUser(user) });
};

// { days: 3, reason } suspends; { days: 0 } lifts it.
const setSuspended = async (req, res) => {
  const user = await loadPerson(req.params.id);
  const days = Number(req.body.days);
  if (!Number.isFinite(days) || days < 0 || days > 365) throw new HttpError(400, "Days must be between 0 and 365");
  if (days === 0) {
    user.suspendedUntil = undefined;
    user.suspendedReason = "";
  } else {
    user.suspendedUntil = new Date(Date.now() + days * 24 * 3600 * 1000);
    user.suspendedReason = str(req.body.reason, 200);
    user.tokenVersion += 1;
  }
  await user.save();
  res.json({ message: days === 0 ? "Suspension lifted" : "User suspended", data: presentUser(user) });
};

module.exports = {
  dashboard,
  listOrders,
  getOrder,
  setQuote,
  handover,
  setStatus,
  markRefunded,
  clearAttention,
  listCustomers,
  setBanned,
  setSuspended,
};
