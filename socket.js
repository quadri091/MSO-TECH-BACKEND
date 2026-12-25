const { loadAuth } = require("./middleware/auth");
const Order = require("./models/order");

// Rooms: user:<id> (everyone), admins, super, order:<id> (one order)
const setupSocket = (io) => {
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token || socket.handshake.query?.token;
      if (!token || typeof token !== "string") return next(new Error("Token is required"));
      const { doc, kind } = await loadAuth(token);
      socket.data = { id: doc.id, role: doc.role, kind };
      next();
    } catch (error) {
      next(new Error(error.message || "Unauthorized"));
    }
  });

  io.on("connection", (socket) => {
    const { id, role } = socket.data;
    socket.join(`user:${id}`);
    if (role === "admin" || role === "superadmin") socket.join("admins");
    if (role === "superadmin") socket.join("super");

    // Follow one order live (its customer, or staff).
    socket.on("joinOrder", async (orderId, ack) => {
      try {
        const order = await Order.findById(orderId).select("customer.id");
        const allowed =
          order &&
          (["admin", "superadmin"].includes(role) ||
            String(order.customer.id) === id);
        if (!allowed) return ack?.({ ok: false });
        socket.join(`order:${orderId}`);
        ack?.({ ok: true });
      } catch (error) {
        ack?.({ ok: false });
      }
    });
  });
};

const emitToUser = (io, userId, event, payload) => {
  if (io && userId) io.to(`user:${userId}`).emit(event, payload);
};

// Tell everyone who cares that an order changed.
const notifyOrder = (io, order, event = "order:updated", extra = {}) => {
  if (!io) return;
  const payload = { id: String(order._id), orderNumber: order.orderNumber, status: order.status, ...extra };
  io.to(`user:${order.customer.id}`).emit(event, payload);
  io.to("admins").emit(event, payload);
  io.to(`order:${order._id}`).emit(event, payload);
};

module.exports = { setupSocket, emitToUser, notifyOrder };
