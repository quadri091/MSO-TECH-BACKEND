const mongoose = require("mongoose");

// A line in someone's notification list (customers and staff). Also pushed live as `notification:new`.
const notificationSchema = new mongoose.Schema(
  {
    recipient: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    title: { type: String, required: true },
    body: { type: String, default: "" },
    type: { type: String, default: "" }, // e.g. order_quoted, order_on_the_way
    orderId: { type: mongoose.Schema.Types.ObjectId, ref: "order" },
    read: { type: Boolean, default: false },
  },
  { timestamps: true },
);

notificationSchema.index({ recipient: 1, createdAt: -1 });

module.exports = mongoose.model("notification", notificationSchema);
