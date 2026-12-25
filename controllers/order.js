const Order = require("../models/order");
const orders = require("../services/orders");
const paystack = require("../utils/paystack");
const { presentOrder } = require("../utils/serialize");
const { HttpError } = require("../utils/errors");
const { isObjectId, parsePage } = require("../utils/validate");
const { ORDER_STATUS: S, PAYMENT_STATUS: P } = require("../config/constants");

const loadMine = async (req) => {
  const { id } = req.params;
  if (!isObjectId(id)) throw new HttpError(400, "Invalid order id");
  const order = await Order.findOne({ _id: id, "customer.id": req.user._id });
  if (!order) throw new HttpError(404, "Order not found");
  return order;
};

// Step 1. The cart (or the items sent) goes to the shop as a request. No payment yet: an admin
// works out the delivery price and the customer is notified to pay.
const request = async (req, res) => {
  const order = await orders.requestOrder(req.user, req.body, req.app.get("io"));
  res.status(201).json({
    message: "Request sent. We will set your delivery price and notify you.",
    data: presentOrder(order),
  });
};

// Step 3. Once the order is `awaiting_payment`, the customer starts the Paystack payment.
// The app opens `payment.authorizationUrl`, then calls verify-payment.
const pay = async (req, res) => {
  const order = await loadMine(req);
  const payment = await orders.startPayment(order);
  res.json({ message: "Complete the payment", data: { order: presentOrder(order), payment } });
};

// The app calls this after the Paystack screen closes. (The webhook does the same job if the
// app never gets the chance.)
const verifyPayment = async (req, res) => {
  const order = await loadMine(req);
  const done = await orders.verifyAndConfirm(order, req.app.get("io"));
  res.json({ message: "Payment confirmed", data: presentOrder(done) });
};

const myOrders = async (req, res) => {
  const { page, limit, skip } = parsePage(req.query);
  const filter = { "customer.id": req.user._id };
  if (req.query.status) filter.status = String(req.query.status);
  const [data, total] = await Promise.all([
    Order.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
    Order.countDocuments(filter),
  ]);
  res.json({ message: "Orders fetched", data: data.map(presentOrder), meta: { page, limit, total } });
};

const getOrder = async (req, res) => {
  res.json({ message: "Order fetched", data: presentOrder(await loadMine(req)) });
};

const cancel = async (req, res) => {
  const order = await loadMine(req);
  const cancellable = [S.AWAITING_QUOTE, S.AWAITING_PAYMENT, S.PAID, S.PROCESSING];
  if (!cancellable.includes(order.status)) {
    throw new HttpError(400, "This order is already on its way and can't be cancelled here. Message us from the order.");
  }
  const done = await orders.cancelOrder(order, { by: "customer", reason: "Cancelled by customer", byCustomer: true }, req.app.get("io"));
  res.json({
    message: done.payment.status === P.REFUND_PENDING ? "Order cancelled. Your refund is being processed." : "Order cancelled",
    data: presentOrder(done),
  });
};

// "I received it": the customer collected the item at the park. This closes the order.
const received = async (req, res) => {
  const order = await loadMine(req);
  const done = await orders.markReceived(order, req.app.get("io"));
  res.json({ message: "Thank you. Enjoy your order!", data: presentOrder(done) });
};

// Paystack calls this when a payment succeeds, even if the customer closed the app.
// It must see the RAW body to check the signature, so app.js keeps it in req.rawBody.
const paystackWebhook = async (req, res) => {
  if (!paystack.validSignature(req.rawBody, req.headers["x-paystack-signature"])) {
    return res.status(401).json({ message: "Invalid signature" });
  }
  const event = req.body || {};
  if (event.event === "charge.success" && event.data?.reference) {
    const reference = event.data.reference;
    const order = await Order.findOne({ "payment.attempts": reference });
    if (order && order.payment.status === P.PENDING) {
      try {
        // Don't trust the webhook body for the amount: ask Paystack directly.
        await orders.verifyAndConfirm(order, req.app.get("io"), reference);
      } catch (error) {
        console.error("Webhook could not confirm", reference, error.message);
      }
    }
  }
  res.sendStatus(200);
};

module.exports = { request, pay, verifyPayment, myOrders, getOrder, cancel, received, paystackWebhook };
