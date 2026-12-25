// One place for role and status names. Change a value here and it changes everywhere.
const ROLES = {
  CUSTOMER: "customer",
  ADMIN: "admin",
  SUPERADMIN: "superadmin",
};

// An order's life:
//   awaiting_quote   the customer sent the request; an admin works out the delivery price
//   awaiting_payment the admin set the price; the customer pays
//   paid -> processing   the shop packs it
//   out_for_delivery     an admin handed it to a bus/car at a park (handover details are saved)
//   delivered            the customer confirmed they received it
const ORDER_STATUS = {
  AWAITING_QUOTE: "awaiting_quote",
  AWAITING_PAYMENT: "awaiting_payment",
  PAID: "paid",
  PROCESSING: "processing",
  OUT_FOR_DELIVERY: "out_for_delivery",
  DELIVERED: "delivered",
  CANCELLED: "cancelled",
};

const PAYMENT_STATUS = {
  PENDING: "pending",
  PAID: "paid",
  MISMATCH: "mismatch",
  REFUND_PENDING: "refund_pending",
  REFUNDED: "refunded",
};

const DISPUTE_REASONS = [
  "Item not received",
  "Item damaged",
  "Wrong item",
  "Missing items",
  "Bus driver unreachable",
  "Delivery took too long",
  "Other",
];

module.exports = {
  ROLES,
  DISPUTE_REASONS,
  ORDER_STATUS,
  PAYMENT_STATUS,
  OTP_TTL_MS: 10 * 60 * 1000,
  OTP_RESEND_MS: 60 * 1000,
  OTP_MAX_ATTEMPTS: 5,
  MAX_LOCATIONS_PER_USER: 20,
  MAX_QTY_PER_LINE: 20,
  MAX_LINES_PER_ORDER: 50,
};
