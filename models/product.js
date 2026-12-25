const mongoose = require("mongoose");

// One product, one row. A sale is a `discount` on the product itself, so a discounted
// product keeps the same id, stock and images as the normal one.
const discountSchema = new mongoose.Schema(
  {
    type: { type: String, enum: ["percent", "amount"], required: true },
    value: { type: Number, required: true, min: 0 },
    startsAt: Date,
    endsAt: Date,
    label: { type: String, default: "" },
  },
  { _id: false },
);

const productSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, unique: true },
    names: { type: String, default: "" }, // optional two-line label for tiles, e.g. "IPhone 16 \nPlus"
    text: { type: String, default: "" }, // description
    category: { type: String, required: true, trim: true, index: true },
    basePrice: { type: Number, required: true, min: 0 }, // the normal price, whole Naira
    images: { type: [String], default: [] }, // Cloudinary URLs (or app asset paths for now)
    stock: { type: Number, default: 0, min: 0 },
    isActive: { type: Boolean, default: true },
    discount: { type: discountSchema, default: undefined },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "staff" },
  },
  { timestamps: true },
);

productSchema.index({ isActive: 1, category: 1 });

// Indexes for the shop listing, deals and low-stock alerts.
productSchema.index({ isActive: 1, createdAt: -1 });
productSchema.index({ isActive: 1, stock: 1 });
productSchema.index({ "discount.endsAt": 1 });

module.exports = mongoose.model("product", productSchema);
