const mongoose = require("mongoose");
const { DISPUTE_REASONS } = require("../config/constants");

// A customer raises a dispute about an order against the shop (staff handle it).
const partySchema = (roles, needsId) => ({
  id: { type: mongoose.Schema.Types.ObjectId, required: needsId },
  name: { type: String, required: true },
  role: { type: String, enum: roles, required: true },
});

const disputeSchema = new mongoose.Schema(
  {
    order: {
      id: { type: mongoose.Schema.Types.ObjectId, ref: "order", required: true },
      orderNumber: { type: String, required: true, index: true },
      total: Number,
      address: { type: String, default: "" },
    },
    raisedBy: partySchema(["customer"], true),
    against: partySchema(["store"], false),
    reason: { type: String, required: true, enum: DISPUTE_REASONS },
    description: { type: String, required: true },
    evidence: [
      {
        imageUrl: { type: String, required: true },
        sender: {
          id: { type: mongoose.Schema.Types.ObjectId, required: true },
          name: { type: String, required: true },
          role: { type: String, required: true },
        },
        uploadedAt: { type: Date, default: Date.now },
      },
    ],
    comments: [
      {
        sender: {
          id: { type: mongoose.Schema.Types.ObjectId, required: true },
          name: { type: String, required: true },
          role: { type: String, required: true },
          profileImage: { type: String, default: "" },
        },
        message: { type: String, required: true },
        sentAt: { type: Date, default: Date.now },
      },
    ],
    // Every status change, with the note both sides can read.
    history: [
      {
        status: { type: String, required: true },
        note: { type: String, default: "" },
        by: { type: String, default: "" },
        byRole: { type: String, default: "" },
        at: { type: Date, default: Date.now },
      },
    ],
    resolution: {
      note: { type: String, default: "" },
      resolvedBy: { type: mongoose.Schema.Types.ObjectId, default: null },
      resolvedAt: { type: Date, default: null },
    },
    status: {
      type: String,
      enum: ["Open", "Under Review", "Escalated", "Resolved", "Rejected"],
      default: "Open",
    },
  },
  { timestamps: true, toJSON: { virtuals: true } }, // adds `id` next to `_id`, like orders and users
);

module.exports = mongoose.model("dispute", disputeSchema);
