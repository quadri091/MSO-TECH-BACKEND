const Product = require("../models/product");
const { readDiscount, currentPrice } = require("../utils/pricing");
const { presentProduct } = require("../utils/serialize");
const { uploadImages } = require("../utils/cloudinary");
const { HttpError } = require("../utils/errors");
const { isObjectId, str, escapeRegex, parsePage } = require("../utils/validate");

const loadProduct = async (id) => {
  if (!isObjectId(id)) throw new HttpError(400, "Invalid product id");
  const p = await Product.findById(id);
  if (!p) throw new HttpError(404, "Product not found");
  return p;
};

// A filter for "has a discount that is running right now".
const onDealFilter = () => {
  const now = new Date();
  return {
    "discount.type": { $in: ["percent", "amount"] },
    "discount.value": { $gt: 0 },
    $and: [
      { $or: [{ "discount.startsAt": null }, { "discount.startsAt": { $lte: now } }] },
      { $or: [{ "discount.endsAt": null }, { "discount.endsAt": { $gt: now } }] },
    ],
  };
};

// Filter for the public shop. ?category= ?q= ?deals=1 ?inStock=1
const publicFilter = (req, { dealsOnly = false } = {}) => {
  const filter = { isActive: true };
  const category = str(req.query.category);
  const q = str(req.query.q, 60);
  if (category) filter.category = category;
  if (q) filter.name = { $regex: escapeRegex(q), $options: "i" };
  if (dealsOnly || req.query.deals === "1" || req.query.deals === "true") Object.assign(filter, onDealFilter());
  if (req.query.inStock === "1") filter.stock = { $gt: 0 };
  return filter;
};

// Public shop list. Also ?sort=price_asc|price_desc|newest|name ?page= ?limit=
const listProducts = (req, res) => sendList(req, res, publicFilter(req));
const listDeals = (req, res) => sendList(req, res, publicFilter(req, { dealsOnly: true }));

const sendList = async (req, res, filter) => {
  const { page, limit, skip } = parsePage(req.query, { defaultLimit: 100, maxLimit: 200 });
  const sort = req.query.sort;
  const total = await Product.countDocuments(filter);
  const now = new Date();
  let docs;

  if (sort === "price_asc" || sort === "price_desc") {
    // Sort by what the customer actually pays (so discounts count), then page in memory.
    const all = await Product.find(filter);
    all.sort((a, b) => currentPrice(a, now) - currentPrice(b, now));
    if (sort === "price_desc") all.reverse();
    docs = all.slice(skip, skip + limit);
  } else {
    const order = sort === "name" ? { name: 1 } : { createdAt: sort === "newest" ? -1 : 1 };
    docs = await Product.find(filter).sort(order).skip(skip).limit(limit);
  }
  res.json({
    message: "Products fetched",
    data: docs.map((d) => presentProduct(d, now)),
    meta: { page, limit, total },
  });
};

const listCategories = async (req, res) => {
  const categories = await Product.distinct("category", { isActive: true });
  res.json({ message: "Categories fetched", data: categories.sort() });
};

const getProduct = async (req, res) => {
  const p = await loadProduct(req.params.id);
  if (!p.isActive && !(req.auth && ["admin", "superadmin"].includes(req.auth.role))) {
    throw new HttpError(404, "Product not found");
  }
  res.json({ message: "Product fetched", data: presentProduct(p) });
};

// ---------- Staff ----------

// Everything including hidden products, for the admin dashboard.
const adminList = async (req, res) => {
  const filter = {};
  const q = str(req.query.q, 60);
  if (q) filter.name = { $regex: escapeRegex(q), $options: "i" };
  if (req.query.category) filter.category = str(req.query.category);
  if (req.query.lowStock === "1") filter.stock = { $lte: 5 };
  return sendList(req, res, filter);
};

const numberOr = (v, fallback) => (v === undefined ? fallback : Number(v));

const createProduct = async (req, res) => {
  const b = req.body;
  const basePrice = Number(b.basePrice ?? b.price);
  const name = str(b.name, 120);
  const category = str(b.category, 40);
  if (!name) throw new HttpError(400, "Product name is required");
  if (!category) throw new HttpError(400, "Category is required");
  if (!Number.isFinite(basePrice) || basePrice < 0) throw new HttpError(400, "Price must be a valid number");
  const stock = numberOr(b.stock, 0);
  if (!Number.isInteger(stock) || stock < 0) throw new HttpError(400, "Stock must be a whole number");

  const product = new Product({
    name,
    names: str(b.names, 120),
    text: str(b.text ?? b.description, 2000),
    category,
    basePrice: Math.round(basePrice),
    stock,
    isActive: b.isActive !== false,
    images: await uploadImages(b.images ?? (b.image ? [b.image] : []), "mso-tech/products"),
    createdBy: req.user._id,
  });
  if (b.discount) product.discount = readDiscount(b.discount, product.basePrice);

  await product.save();
  req.app.get("io")?.to("admins").emit("product:created", presentProduct(product));
  res.status(201).json({ message: "Product created", data: presentProduct(product) });
};

// Send only the fields you want to change. `discount: null` removes the discount.
const updateProduct = async (req, res) => {
  const p = await loadProduct(req.params.id);
  const b = req.body;

  if (b.name !== undefined) p.name = str(b.name, 120);
  if (b.names !== undefined) p.names = str(b.names, 120);
  if (b.text !== undefined || b.description !== undefined) p.text = str(b.text ?? b.description, 2000);
  if (b.category !== undefined) p.category = str(b.category, 40);
  if (b.isActive !== undefined) p.isActive = b.isActive === true || b.isActive === "true";
  if (b.basePrice !== undefined || b.price !== undefined) {
    const price = Number(b.basePrice ?? b.price);
    if (!Number.isFinite(price) || price < 0) throw new HttpError(400, "Price must be a valid number");
    p.basePrice = Math.round(price);
  }
  if (b.stock !== undefined) {
    const stock = Number(b.stock);
    if (!Number.isInteger(stock) || stock < 0) throw new HttpError(400, "Stock must be a whole number");
    p.stock = stock;
  }
  if (b.images !== undefined) p.images = await uploadImages(b.images, "mso-tech/products");
  if (b.discount === null) p.discount = undefined;
  else if (b.discount) p.discount = readDiscount(b.discount, p.basePrice);
  else if (p.discount && p.discount.type === "amount" && p.discount.value >= p.basePrice) {
    throw new HttpError(400, "The price is now below the existing discount amount. Update the discount too.");
  }

  await p.save();
  res.json({ message: "Product updated", data: presentProduct(p) });
};

const setDiscount = async (req, res) => {
  const p = await loadProduct(req.params.id);
  p.discount = readDiscount(req.body, p.basePrice);
  await p.save();
  res.json({ message: "Discount saved", data: presentProduct(p) });
};

const clearDiscount = async (req, res) => {
  const p = await loadProduct(req.params.id);
  p.discount = undefined;
  await p.save();
  res.json({ message: "Discount removed", data: presentProduct(p) });
};

// { stock: 40 } sets it, { delta: -2 } or { delta: 10 } adjusts it.
const setStock = async (req, res) => {
  const p = await loadProduct(req.params.id);
  if (req.body.stock !== undefined) {
    const stock = Number(req.body.stock);
    if (!Number.isInteger(stock) || stock < 0) throw new HttpError(400, "Stock must be a whole number");
    p.stock = stock;
  } else if (req.body.delta !== undefined) {
    const next = p.stock + Number(req.body.delta);
    if (!Number.isInteger(next) || next < 0) throw new HttpError(400, "Stock can't go below 0");
    p.stock = next;
  } else {
    throw new HttpError(400, "Send stock or delta");
  }
  await p.save();
  res.json({ message: "Stock updated", data: presentProduct(p) });
};

const deleteProduct = async (req, res) => {
  const p = await loadProduct(req.params.id);
  await p.deleteOne(); // past orders keep their own copy of the name and price
  res.json({ message: "Product deleted" });
};

module.exports = {
  listProducts,
  listDeals,
  listCategories,
  getProduct,
  adminList,
  createProduct,
  updateProduct,
  setDiscount,
  clearDiscount,
  setStock,
  deleteProduct,
};
