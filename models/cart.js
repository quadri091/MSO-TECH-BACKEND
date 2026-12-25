const mongoose = require("mongoose");

// The customer's basket, kept on the server so it follows them across devices.
// Prices are NOT stored here: they are always read from the products when needed.
const cartSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "user", required: true, unique: true },
    items: [
      {
        _id: false,
        product: { type: mongoose.Schema.Types.ObjectId, ref: "product", required: true },
        quantity: { type: Number, required: true, min: 1 },
      },
    ],
  },
  { timestamps: true },
);

module.exports = mongoose.model("cart", cartSchema);
