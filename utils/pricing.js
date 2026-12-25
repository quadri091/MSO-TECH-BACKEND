const { HttpError } = require("./errors");

// A discount lives on the product: { type: "percent"|"amount", value, startsAt?, endsAt? }.
// It is "active" only between startsAt and endsAt (either can be empty).
const activeDiscount = (product, now = new Date()) => {
  const d = product && product.discount;
  if (!d || !d.type || !(Number(d.value) > 0)) return null;
  if (d.startsAt && new Date(d.startsAt) > now) return null;
  if (d.endsAt && new Date(d.endsAt) <= now) return null;
  return d;
};

// What the customer pays for one unit right now, in whole Naira.
const currentPrice = (product, now = new Date()) => {
  const base = Number(product.basePrice) || 0;
  const d = activeDiscount(product, now);
  if (!d) return base;
  const price = d.type === "percent" ? base * (1 - Math.min(d.value, 100) / 100) : base - d.value;
  return Math.max(0, Math.round(price));
};

const discountPercent = (product, now = new Date()) => {
  const base = Number(product.basePrice) || 0;
  const cur = currentPrice(product, now);
  return base > 0 && cur < base ? Math.round((1 - cur / base) * 100) : 0;
};

// Checks a discount sent by an admin and returns the clean object to store.
const readDiscount = (input, basePrice) => {
  const type = input && input.type;
  const value = Number(input && input.value);
  if (type !== "percent" && type !== "amount") {
    throw new HttpError(400, "Discount type must be 'percent' or 'amount'");
  }
  if (!Number.isFinite(value) || value <= 0) {
    throw new HttpError(400, "Discount value must be more than 0");
  }
  if (type === "percent" && value > 95) {
    throw new HttpError(400, "A percentage discount can't be more than 95%");
  }
  if (type === "amount" && value >= basePrice) {
    throw new HttpError(400, "A discount amount must be less than the price");
  }
  const startsAt = input.startsAt ? new Date(input.startsAt) : undefined;
  const endsAt = input.endsAt ? new Date(input.endsAt) : undefined;
  if ((startsAt && isNaN(startsAt)) || (endsAt && isNaN(endsAt))) {
    throw new HttpError(400, "Discount dates are not valid");
  }
  if (startsAt && endsAt && endsAt <= startsAt) {
    throw new HttpError(400, "Discount end must be after its start");
  }
  const label = typeof input.label === "string" ? input.label.trim().slice(0, 40) : "";
  return { type, value, startsAt, endsAt, label };
};

module.exports = { activeDiscount, currentPrice, discountPercent, readDiscount };
