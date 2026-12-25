const Cart = require("../models/cart");
const Product = require("../models/product");
const { currentPrice } = require("../utils/pricing");
const { presentProduct } = require("../utils/serialize");
const { HttpError } = require("../utils/errors");
const { isObjectId } = require("../utils/validate");
const { MAX_QTY_PER_LINE, MAX_LINES_PER_ORDER } = require("../config/constants");

// The cart as the app shows it: live prices, live stock, totals.
const view = async (userId) => {
  const cart = await Cart.findOne({ user: userId });
  const ids = (cart?.items || []).map((i) => i.product);
  const products = await Product.find({ _id: { $in: ids } });
  const byId = new Map(products.map((p) => [p.id, p]));
  const now = new Date();

  const items = [];
  let subtotal = 0;
  let discountTotal = 0;
  for (const line of cart?.items || []) {
    const p = byId.get(String(line.product));
    if (!p) continue; // product was deleted
    const unitPrice = currentPrice(p, now);
    const available = p.isActive && p.stock >= line.quantity;
    items.push({
      product: presentProduct(p, now),
      quantity: line.quantity,
      unitPrice,
      lineTotal: unitPrice * line.quantity,
      available,
      note: !p.isActive ? "No longer available" : p.stock < line.quantity ? `Only ${p.stock} left` : "",
    });
    if (available) {
      subtotal += unitPrice * line.quantity;
      discountTotal += (p.basePrice - unitPrice) * line.quantity;
    }
  }
  return { items, subtotal, discountTotal, count: items.reduce((n, i) => n + i.quantity, 0) };
};

const getCart = async (req, res) => {
  res.json({ message: "Cart fetched", data: await view(req.user._id) });
};

const readQty = (v) => {
  const q = Math.floor(Number(v));
  if (!Number.isFinite(q) || q < 0 || q > MAX_QTY_PER_LINE) {
    throw new HttpError(400, `Quantity must be between 0 and ${MAX_QTY_PER_LINE}`);
  }
  return q;
};

const checkProduct = async (productId) => {
  if (!isObjectId(String(productId))) throw new HttpError(400, "Invalid product id");
  const p = await Product.findById(productId);
  if (!p || !p.isActive) throw new HttpError(404, "That product is not available");
  return p;
};

// Adds to what's already in the cart.
const addItem = async (req, res) => {
  const p = await checkProduct(req.body.productId);
  const add = readQty(req.body.quantity ?? 1);
  if (add < 1) throw new HttpError(400, "Quantity must be at least 1");

  const cart = (await Cart.findOne({ user: req.user._id })) || new Cart({ user: req.user._id, items: [] });
  const line = cart.items.find((i) => String(i.product) === p.id);
  const next = Math.min(MAX_QTY_PER_LINE, (line?.quantity || 0) + add);
  if (next > p.stock) throw new HttpError(409, p.stock > 0 ? `Only ${p.stock} of ${p.name} left` : `${p.name} is out of stock`);

  if (line) line.quantity = next;
  else {
    if (cart.items.length >= MAX_LINES_PER_ORDER) throw new HttpError(400, "Your cart is full");
    cart.items.push({ product: p._id, quantity: next });
  }
  await cart.save();
  res.json({ message: "Added to cart", data: await view(req.user._id) });
};

// Sets the quantity. 0 removes the item.
const setQuantity = async (req, res) => {
  const { productId } = req.params;
  const qty = readQty(req.body.quantity);
  const cart = await Cart.findOne({ user: req.user._id });
  if (!cart) return res.json({ message: "Cart updated", data: await view(req.user._id) });

  if (qty === 0) {
    cart.items = cart.items.filter((i) => String(i.product) !== productId);
  } else {
    const p = await checkProduct(productId);
    if (qty > p.stock) throw new HttpError(409, p.stock > 0 ? `Only ${p.stock} of ${p.name} left` : `${p.name} is out of stock`);
    const line = cart.items.find((i) => String(i.product) === productId);
    if (line) line.quantity = qty;
    else cart.items.push({ product: p._id, quantity: qty });
  }
  await cart.save();
  res.json({ message: "Cart updated", data: await view(req.user._id) });
};

const removeItem = async (req, res) => {
  await Cart.updateOne({ user: req.user._id }, { $pull: { items: { product: req.params.productId } } });
  res.json({ message: "Removed", data: await view(req.user._id) });
};

const clearCart = async (req, res) => {
  await Cart.updateOne({ user: req.user._id }, { $set: { items: [] } });
  res.json({ message: "Cart cleared", data: await view(req.user._id) });
};

module.exports = { getCart, addItem, setQuantity, removeItem, clearCart };
