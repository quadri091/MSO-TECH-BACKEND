const mongoose = require("mongoose");

// One chat line about an order. The customer and staff can read it.
const messageSchema = new mongoose.Schema(
  {
    order: { type: mongoose.Schema.Types.ObjectId, ref: "order", required: true, index: true },
    sender: {
      id: { type: mongoose.Schema.Types.ObjectId, required: true },
      name: { type: String, default: "" },
      role: { type: String, enum: ["customer", "admin", "superadmin"], required: true },
    },
    content: { type: String, default: "", maxlength: 1000 },
    // A photo sent in the chat (stored on Cloudinary).
    imageUrl: { type: String, default: "" },
    // Everyone who has opened this message. The sender counts as having read it.
    readBy: [{ type: mongoose.Schema.Types.ObjectId }],
  },
  { timestamps: true, toJSON: { virtuals: true } }, // adds `id` next to `_id`, like orders and users
);

messageSchema.index({ order: 1, createdAt: 1 });

module.exports = mongoose.model("message", messageSchema);
