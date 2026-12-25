const mongoose = require("mongoose");

// A support request from a customer. Admins read it in the dashboard and reply here.
const supportSchema = new mongoose.Schema(
  {
    user: {
      id: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
      name: { type: String, default: "" },
      email: { type: String, default: "" },
      role: { type: String, default: "" },
    },
    message: { type: String, required: true, maxlength: 2000 },
    status: { type: String, enum: ["open", "replied", "resolved"], default: "open", index: true },
    replies: [
      {
        by: { type: String, default: "" },
        text: { type: String, required: true, maxlength: 2000 },
        at: { type: Date, default: Date.now },
      },
    ],
  },
  { timestamps: true, toJSON: { virtuals: true } }, // adds `id` next to `_id`, like orders and users
);

module.exports = mongoose.model("support", supportSchema);
