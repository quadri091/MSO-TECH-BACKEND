const { currentPrice, discountPercent, activeDiscount } = require("./pricing");

const id = (doc) => String(doc._id || doc.id);

// What the apps see for a product. `price` is what the customer pays right now;
// `oldPrice` is the normal price when a discount is active (0 otherwise).
const presentProduct = (p, now = new Date()) => {
  const o = typeof p.toObject === "function" ? p.toObject() : p;
  const price = currentPrice(o, now);
  const d = activeDiscount(o, now);
  return {
    id: id(o),
    name: o.name,
    names: o.names || "",
    text: o.text || "",
    category: o.category,
    images: o.images || [],
    image: (o.images && o.images[0]) || "",
    basePrice: o.basePrice,
    price,
    oldPrice: price < o.basePrice ? o.basePrice : 0,
    onDeal: price < o.basePrice,
    discountPercent: discountPercent(o, now),
    discount: d
      ? { type: d.type, value: d.value, startsAt: d.startsAt || null, endsAt: d.endsAt || null, label: d.label || "" }
      : null,
    stock: o.stock,
    inStock: o.stock > 0,
    isActive: o.isActive,
    createdAt: o.createdAt,
    updatedAt: o.updatedAt,
  };
};

const presentUser = (u) => {
  const o = typeof u.toObject === "function" ? u.toObject() : u;
  const out = {
    id: id(o),
    email: o.email,
    userName: o.userName,
    role: o.role,
    verified: Boolean(o.verified),
    profileImage: o.profileImage || "",
    providers: { google: Boolean(o.googleSub), apple: Boolean(o.appleSub) },
    banned: Boolean(o.banned),
    suspendedUntil: o.suspendedUntil || null,
    createdAt: o.createdAt,
  };
  return out;
};

const presentStaff = (s) => {
  const o = typeof s.toObject === "function" ? s.toObject() : s;
  return {
    id: id(o),
    email: o.email,
    userName: o.userName,
    number: o.number,
    role: o.role,
    active: o.active,
    profileImage: o.profileImage || "",
    createdAt: o.createdAt,
  };
};

const presentLocation = (l) => {
  const o = typeof l.toObject === "function" ? l.toObject() : l;
  return {
    id: id(o),
    label: o.label || "",
    address: o.address,
    lng: o.coordinates[0],
    lat: o.coordinates[1],
    coordinates: o.coordinates,
    recipientName: o.recipientName || "",
    isDefault: Boolean(o.isDefault),
    lastUsedAt: o.lastUsedAt || null,
  };
};

const presentOrder = (order) => {
  const o = typeof order.toObject === "function" ? order.toObject() : { ...order };
  o.id = id(o);
  delete o._id;
  delete o.__v;
  if (!o.handover || !o.handover.transportName) delete o.handover;
  if (!o.quote || !o.quote.by) delete o.quote;
  return o;
};

const presentNotification = (n) => {
  const o = typeof n.toObject === "function" ? n.toObject() : { ...n };
  return {
    id: id(o),
    title: o.title,
    body: o.body || "",
    type: o.type || "",
    orderId: o.orderId ? String(o.orderId) : null,
    read: Boolean(o.read),
    createdAt: o.createdAt,
  };
};

module.exports = { presentProduct, presentUser, presentStaff, presentLocation, presentOrder, presentNotification };
