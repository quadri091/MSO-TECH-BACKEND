const Notification = require("../models/notification");
const { presentNotification } = require("../utils/serialize");
const { HttpError } = require("../utils/errors");
const { isObjectId, parsePage } = require("../utils/validate");

// The signed-in person's notifications (customer or staff), newest first.
// meta.unread drives the badge.
const list = async (req, res) => {
  const { page, limit, skip } = parsePage(req.query, { defaultLimit: 50, maxLimit: 100 });
  const filter = { recipient: req.user._id };
  const [data, total, unread] = await Promise.all([
    Notification.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
    Notification.countDocuments(filter),
    Notification.countDocuments({ ...filter, read: false }),
  ]);
  res.json({ message: "Notifications", data: data.map(presentNotification), meta: { page, limit, total, unread } });
};

const markRead = async (req, res) => {
  if (!isObjectId(req.params.id)) throw new HttpError(400, "Invalid id");
  const n = await Notification.findOneAndUpdate(
    { _id: req.params.id, recipient: req.user._id },
    { $set: { read: true } },
    { returnDocument: "after" },
  );
  if (!n) throw new HttpError(404, "Notification not found");
  res.json({ message: "Marked as read", data: presentNotification(n) });
};

const markAllRead = async (req, res) => {
  await Notification.updateMany({ recipient: req.user._id, read: false }, { $set: { read: true } });
  res.json({ message: "All marked as read" });
};

const remove = async (req, res) => {
  if (!isObjectId(req.params.id)) throw new HttpError(400, "Invalid id");
  const r = await Notification.deleteOne({ _id: req.params.id, recipient: req.user._id });
  if (r.deletedCount === 0) throw new HttpError(404, "Notification not found");
  res.json({ message: "Deleted" });
};

const clear = async (req, res) => {
  await Notification.deleteMany({ recipient: req.user._id });
  res.json({ message: "Notifications cleared" });
};

module.exports = { list, markRead, markAllRead, remove, clear };
