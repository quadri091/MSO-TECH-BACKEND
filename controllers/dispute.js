const Dispute = require("../models/dispute");
const Order = require("../models/order");
const { uploadImages } = require("../utils/cloudinary");
const { emitToUser } = require("../socket");
const { notifyPerson, notifyStaff } = require("../utils/notify");
const { HttpError } = require("../utils/errors");
const { parsePage } = require("../utils/validate");
const { ORDER_STATUS, DISPUTE_REASONS } = require("../config/constants");

const MIN_DESCRIPTION = 10;
const MAX_EVIDENCE_PER_ADD = 5;
const CLOSED = ["Resolved", "Rejected"];

const isStaff = (user) => user.role === "admin" || user.role === "superadmin";
const isClosed = (dispute) => CLOSED.includes(dispute.status);
const nameOf = (user) => user.userName || user.name || "Admin";

// Role of this user in a dispute: only the customer who raised it. Staff are not a party.
const roleInDispute = (dispute, user) =>
  String(dispute.raisedBy.id) === String(user.id) ? dispute.raisedBy.role : null;

const toEvidence = async (images, user, role) => {
  const urls = await uploadImages(images, "mso-tech/disputes", MAX_EVIDENCE_PER_ADD);
  return urls.map((imageUrl) => ({ imageUrl, sender: { id: user.id, name: nameOf(user), role } }));
};

// Sends an update to the customer and to every admin in real time.
const notifyParties = (req, dispute, event) => {
  const io = req.app.get("io");
  if (!io) return;
  emitToUser(io, String(dispute.raisedBy.id), event, dispute);
  io.to("admins").emit(event, dispute);
};

// The customer who raised it, or any staff member, may read and reply.
const findForParty = async (orderNumber, user) => {
  const dispute = await Dispute.findOne({ "order.orderNumber": orderNumber });
  if (!dispute) throw new HttpError(404, "No dispute for this order");
  if (!roleInDispute(dispute, user) && !isStaff(user)) {
    throw new HttpError(403, "You are not part of this dispute");
  }
  return dispute;
};

// The customer opens a dispute once the order is on its way or delivered.
const createDispute = async (req, res) => {
  const { orderNumber, reason, description, images = [] } = req.body;
  if (!orderNumber || !reason || !description) throw new HttpError(400, "All fields are required");
  if (!DISPUTE_REASONS.includes(reason)) throw new HttpError(400, "Pick a reason from the list");
  const text = String(description).trim();
  if (text.length < MIN_DESCRIPTION) {
    throw new HttpError(400, `Describe what happened in at least ${MIN_DESCRIPTION} characters`);
  }

  const order = await Order.findOne({ orderNumber });
  if (!order) throw new HttpError(404, "Order not found");
  if (String(order.customer.id) !== String(req.user.id)) throw new HttpError(403, "You are not part of this order");
  if (![ORDER_STATUS.OUT_FOR_DELIVERY, ORDER_STATUS.DELIVERED].includes(order.status)) {
    throw new HttpError(400, "You can report a problem once the order is on its way");
  }
  if (await Dispute.exists({ "order.orderNumber": orderNumber })) {
    throw new HttpError(409, "A dispute already exists for this order");
  }

  const evidence = await toEvidence(images, req.user, "customer");
  const dispute = await Dispute.create({
    order: {
      id: order.id,
      orderNumber,
      total: order.total,
      address: (order.address && order.address.address) || "",
    },
    raisedBy: { id: req.user.id, name: order.customer.name || nameOf(req.user), role: "customer" },
    against: { name: "MSO TECH", role: "store" },
    reason,
    description: text,
    evidence,
    history: [{ status: "Open", note: "", by: nameOf(req.user), byRole: "customer", at: new Date() }],
  });

  notifyParties(req, dispute, "dispute:created");
  await notifyStaff(req.app.get("io"), {
    title: "New dispute",
    body: `${order.customer.name} reported a problem with ${orderNumber}: ${reason}.`,
    type: "dispute_created",
    orderId: order._id,
  });
  res.status(201).json({ message: "Dispute created", data: dispute });
};

// Every dispute this customer raised, newest first.
const myDisputes = async (req, res) => {
  const data = await Dispute.find({ "raisedBy.id": req.user.id }).sort({ createdAt: -1 });
  res.json({ message: "Disputes fetched", data });
};

const getDispute = async (req, res) => {
  const dispute = await findForParty(req.params.orderNumber, req.user);
  res.json({ message: "Dispute fetched", data: dispute });
};

const addComment = async (req, res) => {
  const message = String(req.body.message || "").trim();
  if (!message) throw new HttpError(400, "Write a message first");
  const dispute = await findForParty(req.params.orderNumber, req.user);
  dispute.comments.push({
    sender: {
      id: req.user.id,
      name: nameOf(req.user),
      role: roleInDispute(dispute, req.user) || req.user.role,
      profileImage: req.user.profileImage || "",
    },
    message: message.slice(0, 1000),
  });
  await dispute.save();
  notifyParties(req, dispute, "dispute:updated");
  res.json({ message: "Comment added", data: dispute });
};

const addEvidence = async (req, res) => {
  const images = Array.isArray(req.body.images) ? req.body.images : [];
  if (images.length === 0) throw new HttpError(400, "Add at least one photo");
  const dispute = await findForParty(req.params.orderNumber, req.user);
  const role = roleInDispute(dispute, req.user) || req.user.role;
  dispute.evidence.push(...(await toEvidence(images, req.user, role)));
  await dispute.save();
  notifyParties(req, dispute, "dispute:updated");
  res.json({ message: "Photos added", data: dispute });
};

// ---- Staff: review, escalate, resolve, delete (same rules as the web admin) ----

// Staff list of every dispute, newest first, 20 per page.
const allDisputes = async (req, res) => {
  const { page, limit, skip } = parsePage(req.query, { defaultLimit: 20, maxLimit: 50 });
  const [data, total] = await Promise.all([
    Dispute.find({}).sort({ createdAt: -1 }).skip(skip).limit(limit),
    Dispute.countDocuments({}),
  ]);
  res.json({ message: "Disputes fetched", data, meta: { page, limit, total } });
};

const noteFrom = (req) => {
  const note = String(req.body.note || "").trim();
  if (!note) throw new HttpError(400, "Add a note both sides will see");
  return note.slice(0, 1000);
};

const openForStaff = async (req) => {
  const dispute = await Dispute.findOne({ "order.orderNumber": req.params.orderNumber });
  if (!dispute) throw new HttpError(404, "No dispute for this order");
  if (isClosed(dispute)) throw new HttpError(409, "This dispute is already closed");
  return dispute;
};

const logStep = (dispute, status, note, user) => {
  dispute.status = status;
  dispute.history.push({ status, note, by: nameOf(user), byRole: user.role, at: new Date() });
};

// Tells the customer their report moved.
const tellCustomer = (req, dispute, text) =>
  notifyPerson(req.app.get("io"), dispute.raisedBy.id, {
    title: `Dispute ${dispute.status.toLowerCase()}`,
    body: `${dispute.order.orderNumber}: ${text}`,
    type: "dispute_updated",
    orderId: dispute.order.id,
  });

const reviewDispute = async (req, res) => {
  const note = noteFrom(req);
  const dispute = await openForStaff(req);
  if (dispute.status !== "Open") throw new HttpError(400, "Only open disputes can be marked under review");
  logStep(dispute, "Under Review", note, req.user);
  await dispute.save();
  notifyParties(req, dispute, "dispute:updated");
  await tellCustomer(req, dispute, note);
  res.json({ message: "Dispute is now under review", data: dispute });
};

const escalateDispute = async (req, res) => {
  const note = noteFrom(req);
  const dispute = await openForStaff(req);
  logStep(dispute, "Escalated", note, req.user);
  await dispute.save();
  notifyParties(req, dispute, "dispute:updated");
  res.json({ message: "Dispute escalated to super admin", data: dispute });
};

const resolveDispute = async (req, res) => {
  const status = req.body.status;
  if (status !== "Resolved" && status !== "Rejected") throw new HttpError(400, "Choose Resolved or Rejected");
  const note = noteFrom(req);
  const dispute = await openForStaff(req);
  logStep(dispute, status, note, req.user);
  dispute.resolution = { note, resolvedBy: req.user.id, resolvedAt: new Date() };
  await dispute.save();
  notifyParties(req, dispute, "dispute:updated");
  await tellCustomer(req, dispute, note);
  res.json({ message: status === "Resolved" ? "Dispute resolved" : "Dispute rejected", data: dispute });
};

const deleteDispute = async (req, res) => {
  const dispute = await Dispute.findOneAndDelete({ "order.orderNumber": req.params.orderNumber });
  if (!dispute) throw new HttpError(404, "No dispute for this order");
  notifyParties(req, dispute, "dispute:deleted");
  res.json({ message: "Dispute deleted" });
};

module.exports = {
  createDispute,
  myDisputes,
  getDispute,
  addComment,
  addEvidence,
  allDisputes,
  reviewDispute,
  escalateDispute,
  resolveDispute,
  deleteDispute,
};
