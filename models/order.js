const mongoose = require("mongoose");
const { ORDER_STATUS, PAYMENT_STATUS } = require("../config/constants");

// Everything the customer bought is copied (snapshot) into the order, so later price
// changes, deleted products or edited addresses never change a past order.
const orderSchema = new mongoose.Schema(
  {
    orderNumber: { type: String, required: true, unique: true }, // MSO-1001
    customer: {
      id: { type: mongoose.Schema.Types.ObjectId, ref: "user", required: true, index: true },
      name: String,
      email: String,
    },
    items: [
      {
        _id: false,
        product: { type: mongoose.Schema.Types.ObjectId, ref: "product" },
        name: String,
        image: String,
        basePrice: Number, // normal price when ordered
        unitPrice: Number, // price actually charged per unit (after any discount)
        quantity: Number,
        lineTotal: Number,
      },
    ],
    subtotal: { type: Number, required: true }, // sum of lineTotal
    discountTotal: { type: Number, default: 0 }, // how much the customer saved
    // Set by an admin (bus fare + handling). 0 until the order is quoted.
    deliveryFee: { type: Number, default: 0 },
    total: { type: Number, required: true }, // subtotal + deliveryFee

    // Where it goes. The person collecting is the recipient: the bus driver calls them.
    address: {
      locationId: { type: mongoose.Schema.Types.ObjectId, ref: "location" },
      label: String,
      address: String,
      coordinates: [Number], // [lng, lat]
      recipientName: String,
    },
    note: { type: String, default: "" }, // the customer's comment

    // Who set the delivery price, and what it covers.
    quote: { by: String, at: Date, note: String },

    payment: {
      reference: { type: String, unique: true, sparse: true }, // the latest Paystack attempt
      attempts: [String], // every attempt, so a late payment on an older one is still found
      status: {
        type: String,
        enum: Object.values(PAYMENT_STATUS),
        default: PAYMENT_STATUS.PENDING,
      },
      amount: Number,
      paidAt: Date,
    },

    status: {
      type: String,
      enum: Object.values(ORDER_STATUS),
      default: ORDER_STATUS.AWAITING_QUOTE,
      index: true,
    },

    // Filled by an admin at the park: the bus the item went on.
    handover: {
      transportName: String, // the bus or transport company
      plateNumber: String,
      driverName: String,
      driverPhone: String, // the customer calls this number
      fromPark: String,
      destinationPark: String,
      departureAt: Date,
      travelHours: Number, // the usual travel time, for the estimate
      estimatedArrival: Date, // departureAt + travelHours. An estimate, not a position
      photos: [String], // item, bus and plate at handover
      note: String,
      by: String,
      at: Date,
    },
    receivedAt: Date, // the customer tapped "I received it"

    needsAttention: { type: String, default: "" }, // e.g. paid but out of stock -> refund
    history: [
      {
        _id: false,
        status: String,
        note: String,
        by: String,
        at: { type: Date, default: Date.now },
      },
    ],
  },
  { timestamps: true },
);

// Indexes for the admin dashboard and order lists, so they stay fast as orders grow.
// (The status field already has its own index on the field, so it is not repeated here.)
orderSchema.index({ createdAt: -1 });
orderSchema.index({ "payment.status": 1, "payment.paidAt": 1 });
orderSchema.index({ needsAttention: 1 });

module.exports = mongoose.model("order", orderSchema);
