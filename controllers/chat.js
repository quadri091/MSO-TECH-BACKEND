const Order = require("../models/order");
const Message = require("../models/message");
const User = require("../models/user");
const { HttpError } = require("../utils/errors");
const { isObjectId } = require("../utils/validate");
const { uploadImage } = require("../utils/cloudinary");
const { notifyOrder } = require("../socket");
const { ROLES } = require("../config/constants");

const isStaff = (user) => user.role === ROLES.ADMIN || user.role === ROLES.SUPERADMIN;

// Chat is per order. Only the customer and staff can open it.
const loadChatOrder = async (req) => {
  if (!isObjectId(req.params.id)) throw new HttpError(400, "Invalid order id");
  const order = await Order.findById(req.params.id);
  if (!order) throw new HttpError(404, "Order not found");
  const me = String(req.user.id);
  const allowed = isStaff(req.user) || String(order.customer?.id) === me;
  if (!allowed) throw new HttpError(403, "You can only open chats for your own orders");
  return order;
};

// One page of chat history, oldest first. ?limit= (default 50, max 100). To load older
// messages, pass ?before= with the createdAt of the oldest message you already have.
const listMessages = async (req, res) => {
  const order = await loadChatOrder(req);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 50));
  const filter = { order: order._id };
  if (req.query.before) {
    const before = new Date(String(req.query.before));
    if (Number.isNaN(before.getTime())) throw new HttpError(400, "Invalid 'before' date");
    filter.createdAt = { $lt: before };
  }
  const rows = await Message.find(filter).sort({ createdAt: -1 }).limit(limit + 1);
  const hasMore = rows.length > limit;
  const data = rows.slice(0, limit).reverse();
  res.json({
    message: "Messages fetched",
    data,
    meta: { hasMore, oldest: data[0] ? data[0].createdAt : null },
  });
};

const sendMessage = async (req, res) => {
  const order = await loadChatOrder(req);
  const content = String(req.body.content || "").trim();
  const photo = typeof req.body.image === "string" ? req.body.image : "";
  if (!content && !photo) throw new HttpError(400, "Write a message or send a photo first");
  if (content.length > 1000) throw new HttpError(400, "Keep messages under 1000 characters");
  const imageUrl = photo ? await uploadImage(photo, "chat") : "";
  const message = await Message.create({
    order: order._id,
    sender: { id: req.user.id, name: req.user.userName || req.user.name || "Support", role: req.user.role },
    content,
    imageUrl,
    readBy: [req.user._id],
  });
  // Everyone on the order hears about it. The app fetches the text from the chat endpoint.
  // The payload carries the message itself, so the app can show it and bump the unread badge at once.
  notifyOrder(req.app.get("io"), order, "chat:message", { orderId: String(order._id), message });
  res.status(201).json({ message: "Sent", data: message });
};

// Phone numbers for calling: only the bus driver, once the item is on a bus.
const contacts = async (req, res) => {
  const order = await loadChatOrder(req);
  const h = order.handover || {};
  const busDriver = h.driverPhone
    ? { name: h.driverName || "", number: h.driverPhone, transport: h.transportName || "", plate: h.plateNumber || "" }
    : null;
  const data = { busDriver };
  res.json({ message: "Contacts fetched", data });
};

// Unread messages from other people: the total, and how many in each order.
// Customers see their own orders. Staff see every order.
const unread = async (req, res) => {
  const me = req.user._id;
  const match = { "sender.id": { $ne: me }, readBy: { $ne: me } };
  if (!isStaff(req.user)) {
    const mine = await Order.find({ "customer.id": me }).select("_id");
    match.order = { $in: mine.map((o) => o._id) };
  }
  const rows = await Message.aggregate([
    { $match: match },
    { $group: { _id: "$order", count: { $sum: 1 } } },
  ]);
  const orders = rows.map((r) => ({ orderId: String(r._id), count: r.count }));
  const total = orders.reduce((n, r) => n + r.count, 0);
  res.json({ message: "Unread counts", data: { total, orders } });
};

// Marks every message on this order as read by the signed-in person.
const markRead = async (req, res) => {
  const order = await loadChatOrder(req);
  await Message.updateMany(
    { order: order._id, readBy: { $ne: req.user._id } },
    { $addToSet: { readBy: req.user._id } },
  );
  res.json({ message: "Marked as read" });
};

module.exports = { listMessages, sendMessage, contacts, unread, markRead };
