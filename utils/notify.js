const Notification = require("../models/notification");
const Staff = require("../models/staff");
const { sendNoticeEmail } = require("./email");
const { presentNotification } = require("./serialize");

// Emails someone in the background. A failed email is logged and never breaks the request.
const mail = (to, subject, body, name) => {
  if (!to) return;
  Promise.resolve(sendNoticeEmail(to, subject, body, name)).catch((error) =>
    console.warn("Notice email failed:", error.message),
  );
};

// An in-app notification for one person (customer or staff), pushed live when they are online.
const notifyPerson = async (io, personId, { title, body = "", type = "", orderId }) => {
  try {
    const n = await Notification.create({ recipient: personId, title, body, type, orderId });
    io?.to(`user:${personId}`).emit("notification:new", presentNotification(n));
    return n;
  } catch (error) {
    console.warn("Notification failed:", error.message);
    return null;
  }
};

// The same for every active staff member. `email: true` also emails them.
const notifyStaff = async (io, payload, { email = false } = {}) => {
  try {
    const staff = await Staff.find({ active: true }).select("_id email userName");
    await Promise.all(staff.map((s) => notifyPerson(io, s._id, payload)));
    if (email) staff.forEach((s) => mail(s.email, payload.title, payload.body, s.userName));
  } catch (error) {
    console.warn("Staff notification failed:", error.message);
  }
};

module.exports = { mail, notifyPerson, notifyStaff };
