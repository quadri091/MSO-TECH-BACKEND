const mongoose = require("mongoose");

// A delivery address a customer saved, or a map pin they used at checkout.
// Coordinates are [lng, lat].
const locationSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "user", required: true, index: true },
    label: { type: String, default: "", trim: true }, // "Home", "Office"
    address: { type: String, required: true, trim: true },
    coordinates: {
      type: [Number],
      required: true,
      validate: { validator: (v) => v.length === 2, message: "Coordinates must be [lng, lat]" },
    },
    recipientName: { type: String, default: "", trim: true },
    isDefault: { type: Boolean, default: false },
    lastUsedAt: { type: Date },
  },
  { timestamps: true },
);

locationSchema.index({ userId: 1, address: 1 }, { unique: true });

module.exports = mongoose.model("location", locationSchema);
