const Support = require("../models/support");
const { HttpError } = require("../utils/errors");
const { parsePage } = require("../utils/validate");

const isStaff = (user) => user.role === "admin" || user.role === "superadmin";
const nameOf = (user) => user.userName || user.name || "Support";

// What the app shows on the Help screen: the email and WhatsApp number from the server .env.
const contact = async (req, res) => {
  const email = (process.env.SUPPORT_MAIL || process.env.SUPPORT_EMAIL || "").trim();
  const whatsapp = (process.env.WHATSAPP_NUMBER || "").trim();
  const digits = whatsapp.replace(/\D/g, "");
  res.json({
    message: "Support contact",
    data: {
      email, // "" when not set: hide the Email button
      mailto: email ? `mailto:${email}` : "",
      whatsapp, // "" when not set: hide the WhatsApp button
      whatsappUrl: digits ? `https://wa.me/${digits}` : "",
      inApp: true, // message the admins inside the app: POST /support
    },
  });
};

// A customer sends a message. It is saved for admins to read.
const createTicket = async (req, res) => {
  const message = String(req.body.message || "").trim();
  if (message.length < 5) throw new HttpError(400, "Write at least 5 characters");
  if (message.length > 2000) throw new HttpError(400, "Keep your message under 2000 characters");
  const ticket = await Support.create({
    user: { id: req.user.id, name: nameOf(req.user), email: req.user.email || "", role: req.user.role },
    message,
  });
  res.status(201).json({ message: "Message sent to support", data: ticket });
};

// The person's own messages and the replies they got.
const myTickets = async (req, res) => {
  const data = await Support.find({ "user.id": req.user.id }).sort({ createdAt: -1 });
  res.json({ message: "Support messages", data });
};

// Staff: every message, newest first, paged. ?status=open shows only unanswered ones.
const listTickets = async (req, res) => {
  const { page, limit, skip } = parsePage(req.query, { defaultLimit: 20, maxLimit: 50 });
  const filter = {};
  if (req.query.status) filter.status = req.query.status;
  const [data, total] = await Promise.all([
    Support.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
    Support.countDocuments(filter),
  ]);
  res.json({ message: "Support messages", data, meta: { page, limit, total } });
};

// Staff reply to a message. The customer sees it in their support list.
const replyTicket = async (req, res) => {
  const text = String(req.body.text || "").trim();
  if (!text) throw new HttpError(400, "Write a reply first");
  const ticket = await Support.findById(req.params.id);
  if (!ticket) throw new HttpError(404, "Message not found");
  ticket.replies.push({ by: nameOf(req.user), text: text.slice(0, 2000) });
  ticket.status = "replied";
  await ticket.save();
  res.json({ message: "Reply sent", data: ticket });
};

// Staff mark a message as resolved.
const resolveTicket = async (req, res) => {
  const ticket = await Support.findByIdAndUpdate(req.params.id, { $set: { status: "resolved" } }, { returnDocument: "after" });
  if (!ticket) throw new HttpError(404, "Message not found");
  res.json({ message: "Marked as resolved", data: ticket });
};

module.exports = { contact, createTicket, myTickets, listTickets, replyTicket, resolveTicket, isStaff };
