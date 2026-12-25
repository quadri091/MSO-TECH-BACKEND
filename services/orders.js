const crypto = require("crypto");
const Product = require("../models/product");
const Cart = require("../models/cart");
const Location = require("../models/location");
const Order = require("../models/order");
const Counter = require("../models/counter");
const paystack = require("../utils/paystack");
const { currentPrice } = require("../utils/pricing");
const { HttpError } = require("../utils/errors");
const { isObjectId, isCoords, normPhone, str } = require("../utils/validate");
const { notifyOrder } = require("../socket");
const { mail, notifyPerson, notifyStaff } = require("../utils/notify");
const { uploadImages } = require("../utils/cloudinary");
const {
  ORDER_STATUS: S,
  PAYMENT_STATUS: P,
  MAX_LOCATIONS_PER_USER,
  MAX_QTY_PER_LINE,
  MAX_LINES_PER_ORDER,
} = require("../config/constants");

// ---------- Pricing the basket (always from the database, never from the app) ----------

const readLines = (raw) => {
  const merged = new Map();
  for (const l of Array.isArray(raw) ? raw : []) {
    const productId = String(l.productId || l.product || l.id || "");
    const quantity = Math.floor(Number(l.quantity ?? l.qty));
    if (!isObjectId(productId)) throw new HttpError(400, "One of the items is not valid");
    if (!Number.isFinite(quantity) || quantity < 1) throw new HttpError(400, "Quantity must be at least 1");
    merged.set(productId, (merged.get(productId) || 0) + quantity);
  }
  return merged;
};

const priceLines = async (raw) => {
  const lines = readLines(raw);
  if (lines.size === 0) throw new HttpError(400, "Your cart is empty");
  if (lines.size > MAX_LINES_PER_ORDER) throw new HttpError(400, "Too many different items in one order");

  const products = await Product.find({ _id: { $in: [...lines.keys()] } });
  const byId = new Map(products.map((p) => [p.id, p]));
  const now = new Date();
  const items = [];
  const problems = [];

  for (const [productId, quantity] of lines) {
    const p = byId.get(productId);
    if (!p || !p.isActive) {
      problems.push("An item in your cart is no longer available");
      continue;
    }
    if (quantity > MAX_QTY_PER_LINE) {
      problems.push(`You can order at most ${MAX_QTY_PER_LINE} of ${p.name}`);
      continue;
    }
    if (p.stock < quantity) {
      problems.push(p.stock > 0 ? `${p.name}: only ${p.stock} left` : `${p.name} is out of stock`);
      continue;
    }
    const unitPrice = currentPrice(p, now);
    items.push({
      product: p._id,
      name: p.name,
      image: p.images[0] || "",
      basePrice: p.basePrice,
      unitPrice,
      quantity,
      lineTotal: unitPrice * quantity,
    });
  }
  if (problems.length) throw new HttpError(409, problems[0], { problems });

  const subtotal = items.reduce((s, i) => s + i.lineTotal, 0);
  const discountTotal = items.reduce((s, i) => s + (i.basePrice - i.unitPrice) * i.quantity, 0);
  return { items, subtotal, discountTotal };
};

// Lines for checkout: the ones sent by the app, otherwise the server-side cart.
const linesFor = async (userId, body) => {
  if (Array.isArray(body.items) && body.items.length) return body.items;
  const cart = await Cart.findOne({ user: userId });
  return (cart?.items || []).map((i) => ({ productId: String(i.product), quantity: i.quantity }));
};

// ---------- Where it's going: a saved location, or a new pin (which gets saved) ----------

const resolveDestination = async (userId, body, { save }) => {
  if (body.locationId) {
    if (!isObjectId(String(body.locationId))) throw new HttpError(400, "Invalid location");
    const saved = await Location.findOne({ _id: body.locationId, userId });
    if (!saved) throw new HttpError(404, "Saved location not found");
    if (save) await Location.updateOne({ _id: saved._id }, { $set: { lastUsedAt: new Date() } });
    return {
      locationId: saved._id,
      lng: saved.coordinates[0],
      lat: saved.coordinates[1],
      address: saved.address,
      label: saved.label,
      recipientName: saved.recipientName,
    };
  }

  const pin = body.newLocation || {};
  const address = str(pin.address, 300);
  const lng = Number(pin.lng);
  const lat = Number(pin.lat);
  if (!address) throw new HttpError(400, "Choose a saved location or pick a place on the map");
  if (!isCoords(lng, lat)) throw new HttpError(400, "That map location is not valid");

  const dest = {
    lng,
    lat,
    address,
    label: str(pin.label, 40),
    recipientName: str(pin.recipientName, 80),
  };

  if (!save) return dest;

  let existing = await Location.findOne({ userId, address });
  const savedCount = existing ? 1 : await Location.countDocuments({ userId });
  if (!existing && savedCount < MAX_LOCATIONS_PER_USER) {
    existing = await Location.create({
      userId,
      isDefault: savedCount === 0,
      address,
      label: dest.label,
      coordinates: [lng, lat],
      recipientName: dest.recipientName,
      lastUsedAt: new Date(),
    });
  } else if (existing) {
    await Location.updateOne({ _id: existing._id }, { $set: { lastUsedAt: new Date() } });
  }
  if (existing) dest.locationId = existing._id;
  return dest;
};

// ---------- Step 1: the customer sends a request (no payment yet) ----------

const naira = (n) => `₦${Number(n).toLocaleString("en-NG")}`;
const itemCount = (items) => items.reduce((n, i) => n + i.quantity, 0);

// The cart (or the items sent) becomes an order that waits for an admin to set the delivery price.
const requestOrder = async (user, body, io) => {
  const priced = await priceLines(await linesFor(user.id, body));
  const dest = await resolveDestination(user.id, body, { save: true });

  const seq = await Counter.next("order");
  const orderNumber = `MSO-${1000 + seq}`;

  const order = await Order.create({
    orderNumber,
    customer: { id: user._id, name: user.userName, email: user.email },
    items: priced.items,
    subtotal: priced.subtotal,
    discountTotal: priced.discountTotal,
    deliveryFee: 0,
    total: priced.subtotal,
    address: {
      locationId: dest.locationId,
      label: dest.label,
      address: dest.address,
      coordinates: [dest.lng, dest.lat],
      recipientName: dest.recipientName || user.userName,
    },
    note: str(body.note, 300),
    payment: { status: P.PENDING },
    status: S.AWAITING_QUOTE,
    history: [{ status: S.AWAITING_QUOTE, note: "Request sent. Waiting for the delivery price", by: "customer" }],
  });

  await Cart.updateOne({ user: user._id }, { $set: { items: [] } });

  notifyOrder(io, order, "order:requested");
  await notifyStaff(
    io,
    {
      title: "New delivery request",
      body: `${user.userName} sent ${orderNumber}: ${itemCount(order.items)} item(s), ${naira(order.subtotal)}, to ${dest.address}. Set the delivery price.`,
      type: "order_requested",
      orderId: order._id,
    },
    { email: true },
  );
  return order;
};

// ---------- Step 2: an admin sets the delivery price ----------

const setQuote = async (order, { fee, note, by }, io) => {
  if (![S.AWAITING_QUOTE, S.AWAITING_PAYMENT].includes(order.status) || order.payment.status !== P.PENDING) {
    throw new HttpError(400, "The delivery price can only be set before the customer pays");
  }
  const amount = Number(fee);
  if (!Number.isFinite(amount) || amount < 0 || amount > 5000000 || Math.round(amount) !== amount) {
    throw new HttpError(400, "Enter the delivery price in whole Naira (0 or more)");
  }

  // Do not quote what the shop can no longer sell.
  for (const it of order.items) {
    const p = await Product.findById(it.product);
    if (!p || !p.isActive || p.stock < it.quantity) {
      throw new HttpError(409, `${it.name} is no longer available in that quantity. Cancel this order or contact the customer.`);
    }
  }

  order.deliveryFee = amount;
  order.total = order.subtotal + amount;
  order.quote = { by, at: new Date(), note: str(note, 300) };
  order.status = S.AWAITING_PAYMENT;
  order.history.push({
    status: S.AWAITING_PAYMENT,
    note: `Delivery price set: ${naira(amount)}${order.quote.note ? ` (${order.quote.note})` : ""}`,
    by,
  });
  await order.save();

  notifyOrder(io, order, "order:quoted");
  const text = `${order.orderNumber}: delivery is ${naira(amount)}, so the total is ${naira(order.total)}.${order.quote.note ? ` ${order.quote.note}.` : ""} Open the order to pay.`;
  await notifyPerson(io, order.customer.id, { title: "Delivery price ready", body: text, type: "order_quoted", orderId: order._id });
  mail(order.customer.email, "Your delivery price is ready", text, order.customer.name);
  return order;
};

// ---------- Step 3: the customer pays (Paystack) ----------

const startPayment = async (order) => {
  if (!paystack.configured()) throw new HttpError(500, "Payments are not configured on the server");
  if (order.status === S.AWAITING_QUOTE) throw new HttpError(400, "We are still working out your delivery price. You will be notified.");
  if (order.status !== S.AWAITING_PAYMENT) throw new HttpError(400, "This order can't be paid right now");

  const reference = `${order.orderNumber}-${crypto.randomBytes(4).toString("hex")}`;
  let init;
  try {
    init = await paystack.initialize({
      email: order.customer.email,
      amountNaira: order.total,
      reference,
      metadata: { orderId: String(order._id), orderNumber: order.orderNumber },
    });
  } catch (error) {
    throw new HttpError(502, "Could not start the payment. Please try again.");
  }
  order.payment.reference = reference;
  order.payment.attempts.push(reference);
  await order.save();
  return { ...init, publicKey: process.env.PAYSTACK_PUBLIC_KEY || "", amountNaira: order.total };
};

// ---------- Payment confirmed (by the app calling verify, or by Paystack's webhook) ----------

const restock = async (items) => {
  for (const it of items) {
    await Product.updateOne({ _id: it.product }, { $inc: { stock: it.quantity } });
  }
};

// Safe to call many times for the same order: only the first call changes anything.
const confirmPayment = async (orderId, tx, io) => {
  const order = await Order.findOneAndUpdate(
    { _id: orderId, "payment.status": P.PENDING, status: S.AWAITING_PAYMENT },
    {
      $set: {
        "payment.status": P.PAID,
        "payment.paidAt": new Date(),
        "payment.amount": tx.amountKobo / 100,
        status: S.PAID,
      },
      $push: { history: { status: S.PAID, note: "Payment confirmed", by: "paystack" } },
    },
    { returnDocument: "after" },
  );
  if (!order) return Order.findById(orderId); // already handled

  // Take the stock. If something sold out while the customer was paying, give back what we
  // took and flag the order so an admin can refund it.
  const taken = [];
  let problem = "";
  for (const it of order.items) {
    const r = await Product.updateOne(
      { _id: it.product, stock: { $gte: it.quantity } },
      { $inc: { stock: -it.quantity } },
    );
    if (r.modifiedCount === 1) taken.push(it);
    else {
      problem = `${it.name} ran out of stock while the customer was paying`;
      break;
    }
  }
  if (problem) {
    await restock(taken);
    order.needsAttention = `${problem}. Refund or contact the customer.`;
    order.history.push({ status: S.PAID, note: order.needsAttention, by: "system" });
    await order.save();
  }

  notifyOrder(io, order, "order:paid");
  await notifyPerson(io, order.customer.id, {
    title: "Payment received",
    body: `${order.orderNumber} is paid. We are packing it and will hand it to a bus soon.`,
    type: "order_paid",
    orderId: order._id,
  });
  await notifyStaff(io, {
    title: problem ? "Paid order needs attention" : "Order paid",
    body: problem ? order.needsAttention : `${order.orderNumber} (${naira(order.total)}) is paid. Pack it and hand it to a bus.`,
    type: "order_paid",
    orderId: order._id,
  });
  return order;
};

// Confirms with Paystack itself, and checks the money matches our order.
const verifyAndConfirm = async (order, io, reference = order.payment.reference) => {
  if (order.payment.status === P.PAID) return order;
  if (!reference) throw new HttpError(400, "No payment has been started for this order");
  const tx = await paystack.verify(reference);
  if (!tx.ok) throw new HttpError(402, tx.message || "Payment was not successful");

  // Paid after the order was cancelled: the money is with us, so flag it for a refund.
  if (order.status === S.CANCELLED) {
    await Order.updateOne(
      { _id: order._id, "payment.status": P.PENDING },
      {
        $set: {
          "payment.status": P.REFUND_PENDING,
          "payment.amount": tx.amountKobo / 100,
          needsAttention: "The customer paid after this order was cancelled. Refund them.",
        },
        $push: { history: { status: order.status, note: "Paid after cancellation", by: "system" } },
      },
    );
    io?.to("admins").emit("order:attention", { id: String(order._id), orderNumber: order.orderNumber });
    throw new HttpError(400, "This order was cancelled. Your payment will be refunded.");
  }

  const expectedKobo = Math.round(order.total * 100);
  if (tx.amountKobo !== expectedKobo || tx.currency !== "NGN") {
    await Order.updateOne(
      { _id: order._id },
      {
        $set: {
          "payment.status": P.MISMATCH,
          needsAttention: `Paid ${tx.amountKobo / 100} ${tx.currency} but the order total is ${order.total} NGN. Review in Paystack.`,
        },
        $push: { history: { status: order.status, note: "Payment amount mismatch", by: "system" } },
      },
    );
    io?.to("admins").emit("order:attention", { id: String(order._id), orderNumber: order.orderNumber });
    throw new HttpError(409, "The amount paid does not match this order. Our team will review it.");
  }
  return confirmPayment(order._id, tx, io);
};

// ---------- Handing the item to a bus ----------

// Admin at the park: which bus took it, who to call, when it left. Can be sent again to correct it.
const recordHandover = async (order, body, by, io) => {
  if (![S.PAID, S.PROCESSING, S.OUT_FOR_DELIVERY].includes(order.status)) {
    throw new HttpError(400, "Only a paid order can be handed to a bus");
  }
  const transportName = str(body.transportName, 80);
  const plateNumber = str(body.plateNumber, 20).toUpperCase();
  const driverName = str(body.driverName, 80);
  const driverPhone = normPhone(body.driverPhone);
  const destinationPark = str(body.destinationPark, 120);
  const fromPark = str(body.fromPark, 120);
  if (!transportName) throw new HttpError(400, "Enter the bus or transport company");
  if (!plateNumber) throw new HttpError(400, "Enter the plate number");
  if (!driverPhone) throw new HttpError(400, "Enter the bus driver's phone number");
  if (!destinationPark) throw new HttpError(400, "Enter the destination park");

  const departureAt = body.departureAt ? new Date(body.departureAt) : new Date();
  if (Number.isNaN(departureAt.getTime())) throw new HttpError(400, "The departure time is not valid");
  let travelHours;
  if (body.travelHours !== undefined && body.travelHours !== null && body.travelHours !== "") {
    travelHours = Number(body.travelHours);
    if (!Number.isFinite(travelHours) || travelHours <= 0 || travelHours > 72) {
      throw new HttpError(400, "Travel time must be between a few minutes and 72 hours");
    }
  }

  const added = await uploadImages(Array.isArray(body.photos) ? body.photos : [], "mso-tech/handovers", 6);
  const photos = [...(order.handover?.photos || []), ...added];
  if (photos.length === 0) throw new HttpError(400, "Add at least one photo: the item, the bus and its plate");

  const again = order.status === S.OUT_FOR_DELIVERY;
  order.handover = {
    transportName,
    plateNumber,
    driverName,
    driverPhone,
    fromPark,
    destinationPark,
    departureAt,
    travelHours,
    estimatedArrival: travelHours ? new Date(departureAt.getTime() + travelHours * 3600 * 1000) : undefined,
    photos,
    note: str(body.note, 300),
    by,
    at: new Date(),
  };
  order.status = S.OUT_FOR_DELIVERY;
  order.history.push({
    status: S.OUT_FOR_DELIVERY,
    note: `${again ? "Bus details updated" : "Handed to a bus"}: ${transportName} ${plateNumber} to ${destinationPark}`,
    by,
  });
  await order.save();

  notifyOrder(io, order, "order:out-for-delivery");
  const eta = order.handover.estimatedArrival
    ? ` Expected around ${order.handover.estimatedArrival.toLocaleString("en-NG", { timeZone: "Africa/Lagos", weekday: "short", hour: "numeric", minute: "2-digit" })} (an estimate).`
    : "";
  const text =
    `${order.orderNumber} ${again ? "has new bus details" : "is on its way"}: ${transportName} (${plateNumber}) from ${fromPark || "the park"} to ${destinationPark}. ` +
    `Bus driver${driverName ? ` ${driverName}` : ""}: ${driverPhone}.${eta} Open the order to see the photos and call the driver.`;
  await notifyPerson(io, order.customer.id, {
    title: again ? "Bus details updated" : "Your order is on its way",
    body: text,
    type: "order_on_the_way",
    orderId: order._id,
  });
  mail(order.customer.email, again ? "Bus details updated" : "Your order is on its way", text, order.customer.name);
  return order;
};

// The customer collected it. This closes the order.
const markReceived = async (order, io) => {
  if (order.status !== S.OUT_FOR_DELIVERY) throw new HttpError(400, "You can confirm receipt once the order is on its way");
  order.status = S.DELIVERED;
  order.receivedAt = new Date();
  order.history.push({ status: S.DELIVERED, note: "The customer confirmed they received it", by: "customer" });
  await order.save();
  notifyOrder(io, order, "order:delivered");
  await notifyStaff(io, {
    title: "Order received",
    body: `${order.customer.name} confirmed they received ${order.orderNumber}.`,
    type: "order_delivered",
    orderId: order._id,
  });
  return order;
};

// ---------- Cancelling ----------

const cancelOrder = async (order, { by, reason, byCustomer = false }, io) => {
  const wasPaid = order.payment.status === P.PAID;
  const stockWasTaken = wasPaid && !order.needsAttention.includes("ran out of stock");
  order.status = S.CANCELLED;
  if (wasPaid) order.payment.status = P.REFUND_PENDING;
  order.history.push({ status: S.CANCELLED, note: reason || "Cancelled", by });
  await order.save();
  if (stockWasTaken) await restock(order.items);
  notifyOrder(io, order, "order:cancelled");
  if (byCustomer) {
    await notifyStaff(io, { title: "Order cancelled", body: `${order.customer.name} cancelled ${order.orderNumber}.${wasPaid ? " Refund them." : ""}`, type: "order_cancelled", orderId: order._id });
  } else {
    await notifyPerson(io, order.customer.id, {
      title: "Order cancelled",
      body: `${order.orderNumber} was cancelled.${reason ? ` ${reason}.` : ""}${wasPaid ? " Your refund is being processed." : ""}`,
      type: "order_cancelled",
      orderId: order._id,
    });
  }
  return order;
};

module.exports = {
  priceLines,
  requestOrder,
  setQuote,
  startPayment,
  confirmPayment,
  verifyAndConfirm,
  recordHandover,
  markReceived,
  cancelOrder,
};
